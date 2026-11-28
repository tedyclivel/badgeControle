-- Un compte parent reste globalement PARENT ; ses autorisations scolaires
-- sont portées par des appartenances et surtout par les liens enfant par enfant.
create table public.parent_school_memberships (
  parent_id uuid not null references public.profiles(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(parent_id,school_id)
);
alter table public.parent_school_memberships enable row level security;
revoke all on public.parent_school_memberships from public,anon,authenticated;
insert into public.parent_school_memberships(parent_id,school_id)
  select id,school_id from public.profiles where role='PARENT' on conflict do nothing;

create function public.creer_appartenance_parent_principale()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
begin
  if new.role='PARENT' then insert into public.parent_school_memberships(parent_id,school_id) values(new.id,new.school_id) on conflict do nothing;end if;
  return new;
end;
$fn$;
create trigger profiles_parent_membership after insert or update of role,school_id on public.profiles
  for each row execute function public.creer_appartenance_parent_principale();

alter table public.parent_students drop constraint parent_students_parent_id_school_id_fkey;
alter table public.parent_students add constraint parent_students_membership_fkey
  foreign key(parent_id,school_id) references public.parent_school_memberships(parent_id,school_id) on delete cascade;
alter table public.outgoing_messages drop constraint outgoing_messages_parent_id_school_id_fkey;
alter table public.outgoing_messages add constraint outgoing_messages_membership_fkey
  foreign key(parent_id,school_id) references public.parent_school_memberships(parent_id,school_id);

create or replace function public.verifier_lien_parent_eleve()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
begin
  if not exists(select 1 from public.profiles p join public.parent_school_memberships m on m.parent_id=p.id
    where p.id=new.parent_id and m.school_id=new.school_id and p.role='PARENT' and p.active) then
    raise exception 'Le rattachement exige un profil parent actif' using errcode='23514';end if;
  return new;
end;
$fn$;

drop policy "parents lisent uniquement leurs rattachements" on public.parent_students;
create policy "parents lisent uniquement leurs rattachements" on public.parent_students for select to authenticated
  using(parent_id=auth.uid() and public.current_user_is_parent_of(student_id));

-- Le responsable secondaire ne voit ni l'école principale ni les autres liens.
create view public.responsable_parents with(security_invoker=false) as
  select distinct m.school_id,p.id as parent_id,p.full_name,p.active
  from public.parent_school_memberships m join public.profiles p on p.id=m.parent_id
  where p.role='PARENT' and public.current_user_has_role_in_school('MANAGER',m.school_id)
    and exists(select 1 from public.parent_students l where l.school_id=m.school_id and l.parent_id=m.parent_id);
revoke all on public.responsable_parents from public,anon,authenticated;
grant select on public.responsable_parents to authenticated;
revoke execute on function public.creer_appartenance_parent_principale() from public,anon,authenticated;

create or replace function public.accepter_invitation(p_jeton text,p_nom text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmation timestamptz;
  v_inv public.user_invitations%rowtype;
  v_profil public.profiles%rowtype;
  v_nom text := btrim(p_nom);
begin
  if v_uid is null or p_jeton is null or p_jeton !~ '^[0-9a-f]{64}$'
    or v_nom is null or char_length(v_nom) not between 2 and 160 then
    raise exception 'Invitation invalide' using errcode='22023';
  end if;
  select lower(email),email_confirmed_at into v_email,v_confirmation from auth.users where id=v_uid for update;
  select * into v_inv from public.user_invitations where token_hash=encode(extensions.digest(p_jeton,'sha256'),'hex') for update;
  if not found or v_inv.accepted_at is not null or v_inv.cancelled_at is not null
    or v_inv.expires_at<=now() or v_email is null or v_confirmation is null or v_email<>v_inv.target_email
    or not exists(select 1 from public.profiles where id=v_inv.issued_by and school_id=v_inv.school_id and role='MANAGER' and active)
    or (v_inv.role='PARENT' and not exists(select 1 from public.students where id=v_inv.student_id and school_id=v_inv.school_id and active)) then
    raise exception 'Invitation non disponible' using errcode='42501';
  end if;
  select * into v_profil from public.profiles where id=v_uid;
  if found then
    if not v_profil.active or v_profil.role<>v_inv.role or (v_inv.role='AGENT' and v_profil.school_id<>v_inv.school_id) then
      raise exception 'Compte incompatible avec cette invitation' using errcode='42501';
    end if;
  else
    insert into public.profiles(id,school_id,full_name,role) values(v_uid,v_inv.school_id,v_nom,v_inv.role);
  end if;
  if v_inv.role='PARENT' then
    insert into public.parent_school_memberships(parent_id,school_id) values(v_uid,v_inv.school_id) on conflict do nothing;
    insert into public.parent_students(school_id,parent_id,student_id)
      values(v_inv.school_id,v_uid,v_inv.student_id) on conflict(parent_id,student_id) do nothing;
  end if;
  update public.user_invitations set accepted_at=now() where id=v_inv.id;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_inv.school_id,v_uid,'INVITATION_ACCEPTED','invitation',v_inv.id);
  return v_inv.school_id;
end;
$fn$;

create or replace function public.retirer_lien_parent(p_parent uuid,p_eleve uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid := public.current_user_school_id(); v_deleted integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  -- Annule les invitations non utilisées avant de retirer la relation.
  update public.user_invitations set cancelled_at=now()
    where school_id=v_school and student_id=p_eleve and accepted_at is null and cancelled_at is null
      and target_email=(select lower(email) from auth.users where id=p_parent)
      and exists(select 1 from public.parent_school_memberships where parent_id=p_parent and school_id=v_school);
  delete from public.parent_students where school_id=v_school and parent_id=p_parent and student_id=p_eleve;
  get diagnostics v_deleted=row_count;
  if v_deleted>0 then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'PARENT_LINK_REMOVED','student',p_eleve);
  end if;
  return v_deleted>0;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='RECTIFICATION' and (a.type<>'MISSING' or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status in ('PENDING','SIMULATED')))
    order by ps.parent_id
  loop
    if exists(select 1 from public.outgoing_messages where anomaly_id=a.id and parent_id=v_parent.parent_id and kind=p_kind) then continue; end if;
    select count(*) into v_total from public.outgoing_messages
      where school_id=a.school_id and student_id=a.student_id and day=v_day
        and status in ('PENDING','SIMULATED','FAILED');
    insert into public.outgoing_messages(school_id,student_id,parent_id,anomaly_id,day,kind,text,status,suppression_reason)
      values(a.school_id,a.student_id,v_parent.parent_id,a.id,v_day,p_kind,
        case when p_kind='RECTIFICATION' then 'Une situation précédemment signalée a été rectifiée. Consultez votre espace ou contactez l’établissement.'
          else 'Une situation nécessite votre attention. Veuillez contacter l’établissement.' end,
        case when v_total<v_limit then 'PENDING'::public.outgoing_message_status else 'SUPPRESSED'::public.outgoing_message_status end,
        case when v_total<v_limit then null else 'Plafond quotidien atteint' end)
      on conflict(anomaly_id,parent_id,kind) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.reserver_notifications(p_school uuid,p_limit integer default 20)
returns table(message_id uuid,recipient_id uuid,claim_id uuid,message_text text)
language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Destinataire non autorisé',claim_token=null,claimed_at=null
    where m.school_id=p_school and m.status='PENDING' and not exists(
      select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT');
  return query with candidates as (
    select m.id from public.outgoing_messages m where m.school_id=p_school and m.status='PENDING'
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes')
      order by m.created_at,m.id limit p_limit for update skip locked
  )
  update public.outgoing_messages m set claim_token=gen_random_uuid(),claimed_at=now()
    from candidates c where m.id=c.id
    returning m.id,m.parent_id,m.claim_token,m.text;
end;
$fn$;

create or replace function public.terminer_notification(p_school uuid,p_message uuid,p_claim uuid,p_succes boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;
begin
  if p_succes is null then raise exception 'Résultat invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set
    status=case when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;
