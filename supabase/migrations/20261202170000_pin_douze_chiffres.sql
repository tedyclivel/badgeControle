-- Nouveaux PIN de 12 chiffres ; les PIN de 16 chiffres non expirés restent compatibles.
-- Unicité, expiration, usage unique et limitation persistante préservés.
create or replace function public.generer_activations_badges(p_eleves uuid[], p_reemission boolean default false)
returns table(student_id uuid, badge_id uuid, activation_pin text, expires_at timestamptz)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id(); v_student uuid; v_badge uuid; v_old uuid;
  v_pin text; v_random bytea; v_expires timestamptz; v_hash text; v_num numeric; v_try integer; i integer;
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
    -- 12 chiffres aléatoires, capacité autonome, sans autre secret à remettre.
    for v_try in 1..20 loop
      v_random:=extensions.gen_random_bytes(8); v_num:=0;
      for i in 0..7 loop v_num:=v_num*256+get_byte(v_random,i);end loop;
      v_pin:=lpad(mod(v_num,1000000000000)::text,12,'0');
      v_hash:=encode(extensions.digest('passage-pin-v2:'||v_pin,'sha256'),'hex');
      v_expires:=now()+interval '24 hours';
      insert into public.student_badge_activations(school_id,badge_id,issued_by,token_hash,expires_at)
        values(v_school,v_badge,auth.uid(),v_hash,v_expires)
        on conflict(token_hash) do nothing;
      exit when found;
      if v_try=20 then raise exception 'Impossible de générer un PIN' using errcode='55000';end if;
    end loop;
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'STUDENT_BADGE_ACTIVATION_ISSUED','badge',v_badge);
    student_id:=v_student;badge_id:=v_badge;activation_pin:=v_pin;expires_at:=v_expires;return next;
  end loop;
end;
$fn$;

create or replace function public.activer_acces_eleve(p_pin text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.student_badge_activations%rowtype; b public.badges%rowtype;
  v_hash text; v_token text; v_expires timestamptz; v_window timestamptz;
begin
  if p_pin is null or p_pin !~ '^([0-9]{12}|[0-9]{16}) then return null;end if;
  v_window:=date_trunc('minute',clock_timestamp());
  insert into public.student_pin_rate_limit as lim(id,window_start,attempts)
    values(true,v_window,1)
    on conflict(id) do update set window_start=excluded.window_start,
      attempts=case when lim.window_start<excluded.window_start then 1 else lim.attempts+1 end
    where lim.window_start<excluded.window_start or (lim.window_start=excluded.window_start and lim.attempts<300);
  if not found then return jsonb_build_object('rateLimited',true);end if;
  v_hash:=encode(extensions.digest('passage-pin-v2:'||p_pin,'sha256'),'hex');
  select * into a from public.student_badge_activations where token_hash=v_hash and pin_hash is null;
  if not found then return null;end if;
  -- Même ordre de verrouillage que la génération/révocation : badge, puis fiche.
  select * into b from public.badges where id=a.badge_id for update;
  select * into a from public.student_badge_activations where id=a.id for update;
  if a.used_at is not null or a.revoked_at is not null or a.expires_at<=now() or b.status<>'ACTIVE'
    or not exists(select 1 from public.students where id=b.student_id and school_id=b.school_id and active)
    or not exists(select 1 from public.profiles where id=a.issued_by and school_id=a.school_id and role='MANAGER' and active)
    then return null;end if;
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
 then return null;end if;
  v_window:=date_trunc('minute',clock_timestamp());
  insert into public.student_pin_rate_limit as lim(id,window_start,attempts)
    values(true,v_window,1)
    on conflict(id) do update set window_start=excluded.window_start,
      attempts=case when lim.window_start<excluded.window_start then 1 else lim.attempts+1 end
    where lim.window_start<excluded.window_start or (lim.window_start=excluded.window_start and lim.attempts<300);
  if not found then return jsonb_build_object('rateLimited',true);end if;
  v_hash:=encode(extensions.digest('passage-pin-v2:'||p_pin,'sha256'),'hex');
  select * into a from public.student_badge_activations where token_hash=v_hash and pin_hash is null;
  if not found then return null;end if;
  -- Même ordre de verrouillage que la génération/révocation : badge, puis fiche.
  select * into b from public.badges where id=a.badge_id for update;
  select * into a from public.student_badge_activations where id=a.id for update;
  if a.used_at is not null or a.revoked_at is not null or a.expires_at<=now() or b.status<>'ACTIVE'
    or not exists(select 1 from public.students where id=b.student_id and school_id=b.school_id and active)
    or not exists(select 1 from public.profiles where id=a.issued_by and school_id=a.school_id and role='MANAGER' and active)
    then return null;end if;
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

