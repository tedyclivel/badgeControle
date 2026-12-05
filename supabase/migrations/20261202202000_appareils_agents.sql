-- Correction de la garde de session de l'inscription et maintien des lieux par défaut.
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
  perform public.creer_point_controle('Entrée principale','ENTRY');
  perform public.creer_point_controle('Sortie principale','EXIT');
  return v_ecole.id;
end;
$fn$;

-- Une installation inconnue ne s'autorise jamais elle-même.
alter table public.devices add column installation_id uuid, add column approval_pending boolean not null default false;
alter table public.devices add constraint device_pending_inactive check(not approval_pending or not active);
create unique index devices_installation_unique on public.devices(agent_id,school_id,installation_id) where installation_id is not null;

create function public.demander_appareil_agent(p_installation uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_agent uuid:=auth.uid();d public.devices%rowtype;
begin
 if not public.current_user_has_role_in_school('AGENT',v_school) then raise exception 'Action réservée à un agent actif' using errcode='42501';end if;
 if p_installation is null then raise exception 'Installation invalide' using errcode='22023';end if;
 -- Sérialise les demandes d'un agent et borne les demandes simultanées.
 perform 1 from public.profiles where id=v_agent and school_id=v_school and active and role='AGENT' for update;
 if not found then raise exception 'Agent inactif' using errcode='42501';end if;
 select * into d from public.devices where school_id=v_school and agent_id=v_agent and installation_id=p_installation;
 if not found then
   if (select count(*) from public.devices where school_id=v_school and agent_id=v_agent and approval_pending)>=5 then raise exception 'Trop de demandes en attente' using errcode='22023';end if;
   insert into public.devices(school_id,agent_id,label,active,installation_id,approval_pending)
     values(v_school,v_agent,'Appareil · '||substr(gen_random_uuid()::text,1,8),false,p_installation,true) returning * into d;
   insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,v_agent,'DEVICE_APPROVAL_REQUESTED','device',d.id);
 end if;
 return jsonb_build_object('id',d.id,'label',d.label,'status',case when d.active then 'APPROVED' when d.approval_pending then 'PENDING' else 'REVOKED' end);
end;
$fn$;

create function public.decider_appareil_agent(p_device uuid,p_allow boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();d public.devices%rowtype;v_agent uuid;
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if p_allow is null then raise exception 'Décision invalide' using errcode='22023';end if;
 select agent_id into v_agent from public.devices where id=p_device and school_id=v_school;
 if not found then raise exception 'Appareil non autorisé' using errcode='42501';end if;
 perform 1 from public.profiles where id=v_agent and school_id=v_school and role='AGENT' and active for update;
 if p_allow and not found then raise exception 'Agent inactif' using errcode='42501';end if;
 select * into d from public.devices where id=p_device and school_id=v_school for update;
 if p_allow and not d.approval_pending then
   if d.active then return false;end if;
   raise exception 'Appareil révoqué' using errcode='22023';
 end if;
 if not p_allow and not d.active and not d.approval_pending then return false;end if;
 update public.devices set active=p_allow,approval_pending=false where id=d.id;
 insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),case when p_allow then 'DEVICE_APPROVED' else 'DEVICE_REVOKED' end,'device',d.id);
 return true;
end;
$fn$;
revoke all on function public.demander_appareil_agent(uuid),public.decider_appareil_agent(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.demander_appareil_agent(uuid),public.decider_appareil_agent(uuid,boolean) to authenticated;
