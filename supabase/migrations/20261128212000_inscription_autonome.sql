-- Inscription autonome : une nouvelle école, jamais une prise de contrôle
-- par nom. La confirmation d'adresse ne prouve pas la qualité de directeur.
alter table public.schools add column onboarded_by uuid
  references auth.users(id) on delete set null;
create unique index schools_onboarded_by_unique
  on public.schools(onboarded_by) where onboarded_by is not null;

create function public.creer_etablissement(p_nom text, p_responsable text, p_timezone text default 'Africa/Douala')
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
  if v_utilisateur is null then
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

revoke all on function public.creer_etablissement(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.creer_etablissement(text,text,text) to authenticated;
