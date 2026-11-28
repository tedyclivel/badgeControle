-- Un accès élève est une capacité limitée au badge, pas un rôle scolaire.
-- Les badges non activés n'ont pas de clé de possession inventée.
alter table public.badges alter column public_key drop not null;
alter table public.badges alter column key_fingerprint drop not null;
alter table public.badges add constraint badges_key_pair_present
  check((public_key is null)=(key_fingerprint is null));

create table public.student_badge_activations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  badge_id uuid not null,
  issued_by uuid not null,
  token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  foreign key(badge_id,school_id) references public.badges(id,school_id),
  foreign key(issued_by,school_id) references public.profiles(id,school_id)
);
create table public.student_badge_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  badge_id uuid not null,
  token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  foreign key(badge_id,school_id) references public.badges(id,school_id)
);
create unique index student_badge_one_session on public.student_badge_sessions(badge_id) where revoked_at is null;
alter table public.student_badge_activations enable row level security;
alter table public.student_badge_sessions enable row level security;
revoke all on public.student_badge_activations,public.student_badge_sessions from public,anon,authenticated;

-- Lot borné, atomique. Réémission explicite si un badge est perdu/suspendu.
create function public.generer_activations_badges(p_eleves uuid[],p_reemission boolean default false)
returns table(student_id uuid,badge_id uuid,activation_token text,expires_at timestamptz)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id(); v_student uuid; v_badge uuid; v_old uuid; v_token text; v_expires timestamptz;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501'; end if;
  if p_eleves is null or cardinality(p_eleves) not between 1 and 100 or p_reemission is null
    or cardinality(p_eleves)<>(select count(distinct x) from unnest(p_eleves) x) then
    raise exception 'Lot invalide' using errcode='22023'; end if;
  if (select count(*) from public.students s where s.school_id=v_school and s.active and s.id=any(p_eleves))<>cardinality(p_eleves) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501'; end if;
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform 1 from public.students s where s.id=v_student and s.school_id=v_school and s.active for update;
    if not found then raise exception 'Élève non autorisé ou inactif' using errcode='42501'; end if;
    v_badge:=null;v_old:=null;
    select b.id into v_badge from public.badges b where b.student_id=v_student and b.status='ACTIVE' for update;
    if p_reemission or v_badge is null then
      select b.id into v_old from public.badges b where b.student_id=v_student and b.status<>'REVOKED' order by b.issued_at desc,b.id desc limit 1 for update;
      if v_old is not null and not p_reemission then
        raise exception 'Réémission explicite requise' using errcode='22023'; end if;
      update public.badges b set status='REVOKED',revoked_at=coalesce(b.revoked_at,now()),updated_at=now()
        where b.student_id=v_student and b.status<>'REVOKED';
      insert into public.badges(school_id,student_id,public_key,key_fingerprint,replaces_badge_id)
        values(v_school,v_student,null,null,v_old) returning id into v_badge;
    end if;
    -- Récupération / nouvelle distribution : l'ancien accès cesse immédiatement.
    update public.student_badge_activations a set revoked_at=now() where a.badge_id=v_badge and a.used_at is null and a.revoked_at is null;
    update public.student_badge_sessions s set revoked_at=now() where s.badge_id=v_badge and s.revoked_at is null;
    if found then update public.qr_codes q set status='CANCELLED' where q.badge_id=v_badge and q.status='PREPARED'; end if;
    v_token:=encode(extensions.gen_random_bytes(32),'hex');v_expires:=now()+interval '24 hours';
    insert into public.student_badge_activations(school_id,badge_id,issued_by,token_hash,expires_at)
      values(v_school,v_badge,auth.uid(),encode(extensions.digest(v_token,'sha256'),'hex'),v_expires);
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'STUDENT_BADGE_ACTIVATION_ISSUED','badge',v_badge);
    student_id:=v_student;badge_id:=v_badge;activation_token:=v_token;expires_at:=v_expires;return next;
  end loop;
end;
$fn$;

create function public.activer_acces_eleve(p_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.student_badge_activations%rowtype;b public.badges%rowtype;v_token text;v_expires timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Activation non disponible' using errcode='42501';end if;
  select * into a from public.student_badge_activations where token_hash=encode(extensions.digest(p_token,'sha256'),'hex');
  if not found then raise exception 'Activation non disponible' using errcode='42501';end if;
  select * into b from public.badges where id=a.badge_id for update;
  select * into a from public.student_badge_activations where id=a.id for update;
  if a.used_at is not null or a.revoked_at is not null or a.expires_at<=now() or b.status<>'ACTIVE'
    or not exists(select 1 from public.students where id=b.student_id and school_id=b.school_id and active)
    or not exists(select 1 from public.profiles where id=a.issued_by and school_id=a.school_id and role='MANAGER' and active) then
    raise exception 'Activation non disponible' using errcode='42501';end if;
  update public.student_badge_activations set used_at=now() where id=a.id;
  update public.student_badge_sessions set revoked_at=now() where badge_id=b.id and revoked_at is null;
  v_token:=encode(extensions.gen_random_bytes(32),'hex');v_expires:=now()+interval '30 days';
  insert into public.student_badge_sessions(school_id,badge_id,token_hash,expires_at)
    values(b.school_id,b.id,encode(extensions.digest(v_token,'sha256'),'hex'),v_expires);
  insert into public.audit_logs(school_id,action,resource_type,resource_id)
    values(b.school_id,'STUDENT_BADGE_ACTIVATED','badge',b.id);
  return jsonb_build_object('sessionToken',v_token,'expiresAt',v_expires);
end;
$fn$;

create function public.lire_badge_eleve_session(p_token text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_badge uuid;v_school uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Accès badge indisponible' using errcode='42501';end if;
  select b.id,b.school_id into v_badge,v_school from public.student_badge_sessions s
    join public.badges b on b.id=s.badge_id and b.school_id=s.school_id
    join public.students st on st.id=b.student_id and st.school_id=b.school_id
    where s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and s.revoked_at is null
      and s.expires_at>now() and b.status='ACTIVE' and st.active;
  if not found then raise exception 'Accès badge indisponible' using errcode='42501';end if;
  return jsonb_build_object('id',v_badge,'school_id',v_school);
end;
$fn$;

create function public.fermer_acces_eleve(p_token text)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    update public.student_badge_sessions set revoked_at=now()
      where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null;
  end if;
end;
$fn$;
create function public.revoquer_acces_eleve(p_eleve uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();b record;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  perform 1 from public.students where id=p_eleve and school_id=v_school for update;
  if not found then raise exception 'Élève non autorisé ou inexistant' using errcode='42501';end if;
  for b in select id from public.badges where student_id=p_eleve and school_id=v_school for update loop
    update public.student_badge_activations set revoked_at=now() where badge_id=b.id and used_at is null and revoked_at is null;
    update public.student_badge_sessions set revoked_at=now() where badge_id=b.id and revoked_at is null;
    update public.qr_codes set status='CANCELLED' where badge_id=b.id and status='PREPARED';
  end loop;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'STUDENT_BADGE_ACCESS_REVOKED','student',p_eleve);
end;
$fn$;
revoke all on function public.generer_activations_badges(uuid[],boolean),public.revoquer_acces_eleve(uuid),
  public.activer_acces_eleve(text),public.lire_badge_eleve_session(text),public.fermer_acces_eleve(text)
  from public,anon,authenticated,service_role;
grant execute on function public.generer_activations_badges(uuid[],boolean),public.revoquer_acces_eleve(uuid) to authenticated;
grant execute on function public.activer_acces_eleve(text),public.lire_badge_eleve_session(text),public.fermer_acces_eleve(text) to service_role;
