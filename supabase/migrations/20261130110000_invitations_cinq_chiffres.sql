-- Les nouveaux codes sont courts, liés à l'adresse invitée et limités en essais.
-- Les anciennes invitations de 64 caractères restent valables jusqu'à expiration.
create table public.invitation_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 100)
);
alter table public.invitation_attempts enable row level security;
revoke all on public.invitation_attempts from public,anon,authenticated;

create or replace function public.inviter_utilisateur(p_email text,p_role public.user_role,p_eleve uuid default null)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid := public.current_user_school_id();
  v_email text := lower(btrim(p_email));
  v_code text;
  v_hash text;
  v_id uuid;
  v_essai integer;
  v_bytes bytea;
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
  for v_essai in 1..30 loop
    v_bytes := extensions.gen_random_bytes(4);
    v_code := lpad(((get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)*65536+get_byte(v_bytes,2)*256+get_byte(v_bytes,3))%100000)::text,5,'0');
    v_hash := encode(extensions.digest(v_email || ':' || v_code,'sha256'),'hex');
    if not exists(select 1 from public.user_invitations where token_hash=v_hash) then
      insert into public.user_invitations(school_id,issued_by,target_email,role,student_id,token_hash,expires_at)
        values(v_school,auth.uid(),v_email,p_role,p_eleve,v_hash,now()+interval '24 hours')
        returning id into v_id;
      exit;
    end if;
  end loop;
  if v_id is null then raise exception 'Aucun code disponible, réessayez' using errcode='P0001'; end if;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'INVITATION_CREATED','invitation',v_id);
  return v_code;
end;
$fn$;

create or replace function public.accepter_invitation(p_jeton text,p_nom text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmation timestamptz;
  v_inv public.user_invitations%rowtype;
  v_profil public.profiles%rowtype;
  v_nom text := btrim(p_nom);
  v_attempts integer;
  v_short boolean := p_jeton ~ '^[0-9]{5}$';
  v_hash text;
begin
  if not public.session_est_active() then raise exception 'Authentification requise' using errcode='42501'; end if;
  if v_uid is null or p_jeton is null or (not v_short and p_jeton !~ '^[0-9a-f]{64}$')
    or v_nom is null or char_length(v_nom) not between 2 and 160 then
    raise exception 'Invitation invalide' using errcode='22023';
  end if;
  select lower(email),email_confirmed_at into v_email,v_confirmation from auth.users where id=v_uid for update;
  if v_short then
    insert into public.invitation_attempts(user_id,window_started_at,attempts)
      values(v_uid,now(),1)
      on conflict(user_id) do update set
        window_started_at=case when invitation_attempts.window_started_at<now()-interval '15 minutes' then now() else invitation_attempts.window_started_at end,
        attempts=case when invitation_attempts.window_started_at<now()-interval '15 minutes' then 1 else least(invitation_attempts.attempts+1,100) end
      returning attempts into v_attempts;
    if v_attempts>5 then return null; end if;
    v_hash := encode(extensions.digest(v_email || ':' || p_jeton,'sha256'),'hex');
  else
    v_hash := encode(extensions.digest(p_jeton,'sha256'),'hex');
  end if;
  select * into v_inv from public.user_invitations where token_hash=v_hash for update;
  if not found or v_inv.accepted_at is not null or v_inv.cancelled_at is not null
    or v_inv.expires_at<=now() or v_email is null or v_confirmation is null or v_email<>v_inv.target_email
    or not exists(select 1 from public.profiles where id=v_inv.issued_by and school_id=v_inv.school_id and role='MANAGER' and active)
    or (v_inv.role='PARENT' and not exists(select 1 from public.students where id=v_inv.student_id and school_id=v_inv.school_id and active)) then
    if v_short then return null; end if;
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
  if v_short then delete from public.invitation_attempts where user_id=v_uid; end if;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_inv.school_id,v_uid,'INVITATION_ACCEPTED','invitation',v_inv.id);
  return v_inv.school_id;
end;
$fn$;
