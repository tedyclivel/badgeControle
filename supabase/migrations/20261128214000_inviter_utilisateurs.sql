-- Invitations personnelles. Le jeton brut n'est retourné qu'à l'émission.
create table public.user_invitations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id),
  issued_by uuid not null,
  target_email text not null check (char_length(target_email) between 3 and 254),
  role public.user_role not null check (role in ('AGENT','PARENT')),
  student_id uuid,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  cancelled_at timestamptz,
  check ((role='PARENT' and student_id is not null) or (role='AGENT' and student_id is null)),
  foreign key (issued_by,school_id) references public.profiles(id,school_id),
  foreign key (student_id,school_id) references public.students(id,school_id)
);
alter table public.user_invitations enable row level security;
revoke all on public.user_invitations from public,anon,authenticated;
create index user_invitations_scope on public.user_invitations(school_id,target_email,student_id);

create function public.inviter_utilisateur(p_email text,p_role public.user_role,p_eleve uuid default null)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid := public.current_user_school_id();
  v_email text := lower(btrim(p_email));
  v_token text;
  v_id uuid;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if v_email is null or char_length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_role is null or p_role not in ('AGENT','PARENT')
    or (p_role='AGENT' and p_eleve is not null)
    or (p_role='PARENT' and p_eleve is null) then
    raise exception 'Invitation invalide' using errcode='22023';
  end if;
  if p_role='PARENT' and not exists(select 1 from public.students where id=p_eleve and school_id=v_school and active) then
    raise exception 'Élève non autorisé ou inexistant' using errcode='42501';
  end if;
  v_token := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.user_invitations(school_id,issued_by,target_email,role,student_id,token_hash,expires_at)
    values(v_school,auth.uid(),v_email,p_role,p_eleve,encode(extensions.digest(v_token,'sha256'),'hex'),now()+interval '24 hours')
    returning id into v_id;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'INVITATION_CREATED','invitation',v_id);
  return v_token;
end;
$fn$;

create function public.accepter_invitation(p_jeton text,p_nom text)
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
    if not v_profil.active or v_profil.school_id<>v_inv.school_id or v_profil.role<>v_inv.role then
      raise exception 'Compte incompatible avec cette invitation' using errcode='42501';
    end if;
  else
    insert into public.profiles(id,school_id,full_name,role) values(v_uid,v_inv.school_id,v_nom,v_inv.role);
  end if;
  if v_inv.role='PARENT' then
    insert into public.parent_students(school_id,parent_id,student_id)
      values(v_inv.school_id,v_uid,v_inv.student_id) on conflict(parent_id,student_id) do nothing;
  end if;
  update public.user_invitations set accepted_at=now() where id=v_inv.id;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_inv.school_id,v_uid,'INVITATION_ACCEPTED','invitation',v_inv.id);
  return v_inv.school_id;
end;
$fn$;

create function public.retirer_lien_parent(p_parent uuid,p_eleve uuid)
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
      and exists(select 1 from public.profiles where id=p_parent and school_id=v_school and role='PARENT');
  delete from public.parent_students where school_id=v_school and parent_id=p_parent and student_id=p_eleve;
  get diagnostics v_deleted=row_count;
  if v_deleted>0 then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'PARENT_LINK_REMOVED','student',p_eleve);
  end if;
  return v_deleted>0;
end;
$fn$;

revoke all on function public.inviter_utilisateur(text,public.user_role,uuid),public.accepter_invitation(text,text),public.retirer_lien_parent(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inviter_utilisateur(text,public.user_role,uuid),public.accepter_invitation(text,text),public.retirer_lien_parent(uuid,uuid) to authenticated;
