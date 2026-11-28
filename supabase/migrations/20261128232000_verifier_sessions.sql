-- Supabase conserve la validité cryptographique du JWT jusqu'à exp.
-- Vérifier aussi la session Auth, supprimée lors d'une déconnexion serveur.
-- Référence : https://supabase.com/docs/guides/auth/sessions
create function public.session_est_active()
returns boolean language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_uid uuid:=auth.uid();v_session text:=auth.jwt()->>'session_id';
begin
  if v_uid is null or v_session is null
    or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false;end if;
  return exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid
    and s.created_at>=now()-interval '24 hours' and (s.not_after is null or s.not_after>now()));
end;
$fn$;
revoke all on function public.session_est_active() from public,anon,authenticated,service_role;
grant execute on function public.session_est_active() to authenticated;

create or replace function public.current_user_school_id()
returns uuid language sql stable security definer set search_path=pg_catalog as $fn$
  select school_id from public.profiles where id=auth.uid() and active and public.session_est_active() limit 1;
$fn$;
create or replace function public.current_user_has_role_in_school(required_role public.user_role,required_school_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $fn$
  select public.session_est_active() and exists(select 1 from public.profiles where id=auth.uid()
    and school_id=required_school_id and role=required_role and active);
$fn$;
create or replace function public.current_user_is_parent_of(required_student_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $fn$
  select public.session_est_active() and exists(select 1 from public.profiles p join public.parent_students l on l.parent_id=p.id
    where p.id=auth.uid() and p.role='PARENT' and p.active and l.student_id=required_student_id);
$fn$;

drop policy "utilisateurs lisent leur profil" on public.profiles;
create policy "utilisateurs lisent leur profil" on public.profiles for select to authenticated
  using(id=auth.uid() and public.session_est_active());

create or replace function public.creer_etablissement(p_nom text, p_responsable text, p_timezone text default 'Africa/Douala')
returns uuid language plpgsql security definer set search_path = pg_catalog as $fn$
declare
  v_utilisateur uuid := auth.uid();
  v_courriel text;
  v_confirme timestamptz;
  v_profil public.profiles%rowtype;
  v_ecole public.schools%rowtype;
  v_nom text := btrim(p_nom);
  v_responsable text := btrim(p_responsable);
begin
  if v_utilisateur is null or not public.session_est_active() then
    raise exception 'Authentification requise' using errcode='42501';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 160
    or v_responsable is null or char_length(v_responsable) not between 2 and 160
    or p_timezone is null or char_length(p_timezone)>100
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone)
  then raise exception 'Informations invalides' using errcode='22023'; end if;

  -- Sérialise les demandes pour un compte, y compris les retries concurrents.
  select email, email_confirmed_at into v_courriel,v_confirme
    from auth.users where id=v_utilisateur for update;
  if v_courriel is null or v_confirme is null then
    raise exception 'Adresse électronique non vérifiée' using errcode='42501';
  end if;

  select * into v_profil from public.profiles where id=v_utilisateur;
  if found then
    select * into v_ecole from public.schools
      where id=v_profil.school_id and onboarded_by=v_utilisateur;
    if not found or v_profil.role<>'MANAGER' or not v_profil.active then
      raise exception 'Ce compte est déjà rattaché' using errcode='42501';
    end if;
    if v_ecole.name<>v_nom or v_profil.full_name<>v_responsable or v_ecole.timezone<>p_timezone then
      raise exception 'Inscription déjà réalisée avec des informations différentes' using errcode='22023';
    end if;
    return v_ecole.id;
  end if;

  insert into public.schools(name,timezone,onboarded_by)
    values(v_nom,p_timezone,v_utilisateur) returning * into v_ecole;
  insert into public.profiles(id,school_id,full_name,role)
    values(v_utilisateur,v_ecole.id,v_responsable,'MANAGER');
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_ecole.id,v_utilisateur,'SCHOOL_CREATED','school',v_ecole.id);
  return v_ecole.id;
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
begin
  if not public.session_est_active() then raise exception 'Authentification requise' using errcode='42501'; end if;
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
