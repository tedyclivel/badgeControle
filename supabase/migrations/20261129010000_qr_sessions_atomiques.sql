-- Les codes annulés restent traçables mais ne bloquent plus une nouvelle
-- distribution du même créneau. Un code préparé ou consommé reste unique.
alter table public.qr_codes drop constraint qr_codes_badge_id_sequence_number_key;
create unique index qr_codes_one_live_sequence on public.qr_codes(badge_id,sequence_number)
  where status<>'CANCELLED'::public.qr_code_status;

-- Seule la fonction Edge authentifiée prépare et signe le lot. Le verrou
-- badge sérialise génération, activation, révocation et consommation.
create function public.enregistrer_lot_qr(p_badge uuid,p_school uuid,p_codes jsonb,p_token text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;v_rows jsonb;
begin
  if p_codes is null or jsonb_typeof(p_codes)<>'array' then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  v_count:=jsonb_array_length(p_codes);
  if v_count not between 1 and (case when p_token is null then 288 else 12 end) then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  perform 1 from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
    where b.id=p_badge and b.school_id=p_school and b.status='ACTIVE' and s.active for update of b;
  if not found then raise exception 'Badge indisponible' using errcode='42501';end if;
  if p_token is not null then
    if p_token !~ '^[0-9a-f]{64}$' then raise exception 'Accès badge indisponible' using errcode='42501';end if;
    perform 1 from public.student_badge_sessions s where s.badge_id=p_badge and s.school_id=p_school
      and s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
      and s.revoked_at is null and s.expires_at>now() for update;
    if not found then raise exception 'Accès badge indisponible' using errcode='42501';end if;
  end if;
  if (select count(distinct c.sequence_number) from jsonb_to_recordset(p_codes) as c(sequence_number integer))<>v_count then
    raise exception 'Séquences invalides' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_codes) as c(id uuid,school_id uuid,badge_id uuid,sequence_number integer,
      signed_payload jsonb,signature_base64 text,valid_from timestamptz,valid_until timestamptz)
    where c.id is null or c.school_id is distinct from p_school or c.badge_id is distinct from p_badge
      or c.sequence_number is null or c.sequence_number<=0
      or c.signature_base64 is null or c.signature_base64 !~ '^[A-Za-z0-9_-]{86}$'
      or c.valid_from is null or c.valid_until is null or not isfinite(c.valid_from) or not isfinite(c.valid_until)
      or c.valid_until<>c.valid_from+interval '5 minutes'
      or extract(epoch from c.valid_from)<>c.sequence_number::bigint*300
      or c.signed_payload is null or jsonb_typeof(c.signed_payload)<>'object'
      or c.signed_payload->>'version' is distinct from '1'
      or c.signed_payload->>'identifiantCodeQr' is distinct from c.id::text
      or c.signed_payload->>'identifiantBadge' is distinct from p_badge::text
      or c.signed_payload->>'identifiantEcole' is distinct from p_school::text
      or c.signed_payload->>'numeroSequence' is distinct from c.sequence_number::text
      or (c.signed_payload->>'valableDepuis')::timestamptz is distinct from c.valid_from
      or (c.signed_payload->>'valableJusqua')::timestamptz is distinct from c.valid_until) then
    raise exception 'Lot incohérent' using errcode='22023';
  end if;
  insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
    select c.id,c.school_id,c.badge_id,c.sequence_number,c.signed_payload,c.signature_base64,c.valid_from,c.valid_until
    from jsonb_to_recordset(p_codes) as c(id uuid,school_id uuid,badge_id uuid,sequence_number integer,
      signed_payload jsonb,signature_base64 text,valid_from timestamptz,valid_until timestamptz)
    on conflict(badge_id,sequence_number) where status<>'CANCELLED'::public.qr_code_status do nothing;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'donnees_signees',q.signed_payload,
    'signature_base64',q.signature_base64,'valable_depuis',q.valid_from,'valable_jusqu_a',q.valid_until,
    'status',q.status) order by q.sequence_number),'[]'::jsonb) into v_rows
    from public.qr_codes q where q.badge_id=p_badge and q.school_id=p_school and q.status<>'CANCELLED'
    and q.sequence_number in(select c.sequence_number from jsonb_to_recordset(p_codes) as c(sequence_number integer));
  return v_rows;
end;
$fn$;
revoke all on function public.enregistrer_lot_qr(uuid,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.enregistrer_lot_qr(uuid,uuid,jsonb,text) to service_role;

-- Fermeture idempotente. Un ancien jeton ne peut pas annuler les codes
-- d'une nouvelle session. Un QR déjà consommé conserve son historique.
create or replace function public.fermer_acces_eleve(p_token text)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_hash text;v_badge uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return;end if;
  v_hash:=encode(extensions.digest(p_token,'sha256'),'hex');
  select badge_id into v_badge from public.student_badge_sessions where token_hash=v_hash;
  if not found then return;end if;
  perform 1 from public.badges where id=v_badge for update;
  if not found then return;end if;
  update public.student_badge_sessions set revoked_at=now()
    where token_hash=v_hash and badge_id=v_badge and revoked_at is null;
  if found then
    update public.qr_codes set status='CANCELLED' where badge_id=v_badge and status='PREPARED';
  end if;
end;
$fn$;
