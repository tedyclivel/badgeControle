-- Invalider les anciennes fiches et sessions qui ont pu être émises avec un PIN seul.
update public.student_badge_activations set revoked_at=now() where used_at is null and revoked_at is null;
update public.qr_codes set status='CANCELLED' where status='PREPARED' and badge_id in
  (select badge_id from public.student_badge_sessions where revoked_at is null);
update public.student_badge_sessions set revoked_at=now() where revoked_at is null;
-- Le PIN complète une capacité aléatoire de 256 bits ; jamais un accès autonome.
drop function public.activer_acces_eleve(text);
drop function public.generer_activations_badges(uuid[], boolean);
create function public.generer_activations_badges(p_eleves uuid[], p_reemission boolean default false)
returns table(student_id uuid, badge_id uuid, activation_token text, activation_pin text, expires_at timestamptz)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id(); v_student uuid; v_badge uuid; v_old uuid;
  v_token text; v_pin text; v_random bytea; v_expires timestamptz;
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
    update public.student_badge_activations a set revoked_at=now()
      where a.badge_id=v_badge and a.used_at is null and a.revoked_at is null;
    update public.student_badge_sessions s set revoked_at=now() where s.badge_id=v_badge and s.revoked_at is null;
    if found then update public.qr_codes q set status='CANCELLED' where q.badge_id=v_badge and q.status='PREPARED'; end if;
    v_token:=encode(extensions.gen_random_bytes(32),'hex');
    v_random:=extensions.gen_random_bytes(4);
    v_pin:=lpad(((get_byte(v_random,0)::bigint*16777216 + get_byte(v_random,1)*65536
      + get_byte(v_random,2)*256 + get_byte(v_random,3)) % 10000)::text,4,'0');
    v_expires:=now()+interval '24 hours';
    insert into public.student_badge_activations(school_id,badge_id,issued_by,token_hash,pin_hash,expires_at)
      values(v_school,v_badge,auth.uid(),encode(extensions.digest(v_token,'sha256'),'hex'),
        encode(extensions.digest(v_token||':'||v_pin,'sha256'),'hex'),v_expires);
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'STUDENT_BADGE_ACTIVATION_ISSUED','badge',v_badge);
    student_id:=v_student;badge_id:=v_badge;activation_token:=v_token;activation_pin:=v_pin;expires_at:=v_expires;return next;
  end loop;
end;
$fn$;

create or replace function public.activer_acces_eleve(p_token text, p_pin text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.student_badge_activations%rowtype; b public.badges%rowtype; v_token text; v_expires timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_pin is null or p_pin !~ '^[0-9]{4}$' then return null; end if;
  select * into a from public.student_badge_activations
    where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or a.pin_hash is null or a.used_at is not null or a.revoked_at is not null
    or a.expires_at<=now() or a.failed_attempts>=5 then return null; end if;
  if a.pin_hash<>encode(extensions.digest(p_token||':'||p_pin,'sha256'),'hex') then
    update public.student_badge_activations set failed_attempts=failed_attempts+1 where id=a.id;
    return null;
  end if;
  select * into b from public.badges where id=a.badge_id for update;
  if b.status<>'ACTIVE'
    or not exists(select 1 from public.students where id=b.student_id and school_id=b.school_id and active)
    or not exists(select 1 from public.profiles where id=a.issued_by and school_id=a.school_id and role='MANAGER' and active) then return null; end if;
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

revoke all on function public.generer_activations_badges(uuid[],boolean),public.activer_acces_eleve(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.generer_activations_badges(uuid[],boolean) to authenticated;
grant execute on function public.activer_acces_eleve(text,text) to service_role;
