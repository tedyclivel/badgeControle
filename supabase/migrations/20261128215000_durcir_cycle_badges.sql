-- Réémission atomique et états terminaux ; aucun QR préparé ne survit
-- à une suspension, une perte ou une révocation.
create or replace function public.emettre_badge(identifiant_eleve uuid, nouvelle_cle_publique jsonb, nouvelle_empreinte_cle text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_ecole uuid; v_ancien uuid; v_nouveau uuid;
begin
  select school_id into v_ecole from public.students where id=identifiant_eleve and active;
  if v_ecole is null or not public.current_user_has_role_in_school('MANAGER',v_ecole) then
    raise exception 'Action réservée au responsable de l''établissement' using errcode='42501';
  end if;
  perform 1 from public.students where id=identifiant_eleve and active for update;
  if not found then raise exception 'Élève inactif' using errcode='22023'; end if;
  if nouvelle_cle_publique is null or jsonb_typeof(nouvelle_cle_publique)<>'object'
    or nouvelle_cle_publique ?| array['d','k','p','q','dp','dq','qi','oth']
    or nouvelle_empreinte_cle is null or nouvelle_empreinte_cle !~ '^[0-9a-f]{64}$' then
    raise exception 'Matériel public de badge invalide' using errcode='22023';
  end if;
  select id into v_ancien from public.badges
    where student_id=identifiant_eleve and status<>'REVOKED'
    order by issued_at desc,id desc limit 1 for update;
  update public.badges set status='REVOKED',revoked_at=coalesce(revoked_at,now()),updated_at=now()
    where student_id=identifiant_eleve and status<>'REVOKED';
  insert into public.badges(school_id,student_id,public_key,key_fingerprint,replaces_badge_id)
    values(v_ecole,identifiant_eleve,nouvelle_cle_publique,nouvelle_empreinte_cle,v_ancien) returning id into v_nouveau;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_ecole,auth.uid(),'BADGE_ISSUED','badge',v_nouveau);
  return v_nouveau;
end;
$fn$;

create or replace function public.modifier_etat_badge(identifiant_badge uuid,nouvel_etat public.badge_status)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_badge public.badges%rowtype;
begin
  select * into v_badge from public.badges where id=identifiant_badge;
  if not found or not public.current_user_has_role_in_school('MANAGER',v_badge.school_id) then
    raise exception 'Action réservée au responsable de l''établissement' using errcode='42501';
  end if;
  -- Même ordre de verrouillage que la réémission.
  perform 1 from public.students where id=v_badge.student_id for update;
  select * into v_badge from public.badges where id=identifiant_badge for update;
  if nouvel_etat is null then raise exception 'Transition de badge interdite' using errcode='22023'; end if;
  if v_badge.status=nouvel_etat then return; end if;
  if v_badge.status='REVOKED' or (v_badge.status='LOST' and nouvel_etat<>'REVOKED')
    or (nouvel_etat='ACTIVE' and not exists(select 1 from public.students where id=v_badge.student_id and active))
    then raise exception 'Transition de badge interdite' using errcode='22023'; end if;
  update public.badges set status=nouvel_etat,
    revoked_at=case when nouvel_etat='REVOKED' then coalesce(revoked_at,now()) else revoked_at end,
    updated_at=now() where id=identifiant_badge;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_badge.school_id,auth.uid(),'BADGE_STATUS_CHANGED','badge',identifiant_badge,
      jsonb_build_object('from',v_badge.status,'to',nouvel_etat));
end;
$fn$;

create function public.annuler_qr_badge_inactif()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
begin
  if new.status<>'ACTIVE' and old.status is distinct from new.status then
    update public.qr_codes set status='CANCELLED' where badge_id=new.id and status='PREPARED';
  end if;
  return new;
end;
$fn$;
create trigger badges_annuler_qr after update of status on public.badges
  for each row execute function public.annuler_qr_badge_inactif();

create function public.verifier_badge_preparation_qr()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
declare v_status public.badge_status;
begin
  if new.status='PREPARED' then
    select status into v_status from public.badges
      where id=new.badge_id and school_id=new.school_id for update;
    if v_status is distinct from 'ACTIVE'::public.badge_status then
      raise exception 'Badge inactif' using errcode='23514';
    end if;
  end if;
  return new;
end;
$fn$;
create trigger qr_verifier_badge_actif before insert on public.qr_codes
  for each row execute function public.verifier_badge_preparation_qr();

update public.qr_codes q set status='CANCELLED' from public.badges b
  where q.badge_id=b.id and b.status<>'ACTIVE' and q.status='PREPARED';

revoke execute on function public.annuler_qr_badge_inactif(),public.verifier_badge_preparation_qr() from public,anon,authenticated;
revoke execute on function public.emettre_badge(uuid,jsonb,text),public.modifier_etat_badge(uuid,public.badge_status) from public,anon;
grant execute on function public.emettre_badge(uuid,jsonb,text),public.modifier_etat_badge(uuid,public.badge_status) to authenticated;

-- Respecte le verrou badge puis QR et refuse aussi les QR annulés.
-- Les autres défauts de synchronisation restent traités dans L5.
create or replace function public.synchroniser_passage_serveur(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer default null) returns public.sync_result language plpgsql security definer set search_path=public as $$
declare c public.qr_codes%rowtype; b public.badges%rowtype; r public.sync_result; s public.passage_validation_status;
begin
 if exists(select 1 from passages where device_id=p_device_id and local_event_id=p_local_event_id) then return 'ALREADY_SYNCED'; end if;
 select * into c from qr_codes where id=p_qr_code_id; if c.id is null then return 'QR_NOT_FOUND'; end if;
 if not exists(select 1 from devices where id=p_device_id and school_id=c.school_id and agent_id=p_agent_id and active) then return 'DEVICE_UNAUTHORIZED'; end if;
 if not exists(select 1 from checkpoints where id=p_checkpoint_id and school_id=c.school_id and active) then return 'CHECKPOINT_INVALID'; end if;
 select * into b from badges where id=c.badge_id for update;
 select * into c from qr_codes where id=p_qr_code_id for update;
 if b.status<>'ACTIVE' or c.status='CANCELLED' then r:='BADGE_INACTIVE';s:='REJECTED'; elsif c.status='CONSUMED' then r:='QR_ALREADY_CONSUMED';s:='REJECTED'; elsif p_local_time<c.valid_from or p_local_time>=c.valid_until then r:='QR_EXPIRED';s:='REVIEW'; else update qr_codes set status='CONSUMED',consumed_at=now(),consumer_device_id=p_device_id,consumer_checkpoint_id=p_checkpoint_id where id=c.id;r:='ACCEPTED';s:='ACCEPTED';end if;
 insert into passages(school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,local_event_id,challenge_id,local_time,effective_time,clock_status,validation_status,sync_status,payload_hash) values(c.school_id,b.student_id,b.id,c.id,p_checkpoint_id,p_device_id,p_agent_id,p_local_event_id,p_qr_code_id,p_local_time,case when p_clock_offset_seconds is null then p_local_time else p_local_time-make_interval(secs=>p_clock_offset_seconds) end,case when p_clock_offset_seconds is null then 'UNRELIABLE'::public.clock_status else 'CORRECTED'::public.clock_status end,s,'PROCESSED',repeat('0',64)); return r;
end;$$;
