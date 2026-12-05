-- Projection sans PIN, sans empreinte et sans jeton de session.
create function public.lire_etats_activation_badges(p_ecole uuid)
returns table(badge_id uuid,activation_status text,pin_expires_at timestamptz,activated_at timestamptz,session_expires_at timestamptz)
language plpgsql stable security definer set search_path=pg_catalog as $fn$
begin
  if p_ecole is distinct from public.current_user_school_id()
    or not public.current_user_has_role_in_school('MANAGER',p_ecole) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  return query
  select b.id,
    case
      when b.status<>'ACTIVE' or not st.active then 'BLOCKED'
      when ses.id is not null and ses.revoked_at is null and ses.expires_at>now() then 'ACTIVATED'
      when a.id is null then 'NOT_ISSUED'
      when a.revoked_at is not null then 'CANCELLED'
      when a.used_at is not null then 'SESSION_CLOSED'
      when a.expires_at<=now() then 'EXPIRED'
      when a.pin_hash is not null then 'CANCELLED'
      when not exists(select 1 from public.profiles p where p.id=a.issued_by and p.school_id=b.school_id and p.role='MANAGER' and p.active) then 'CANCELLED'
      else 'PENDING'
    end,
    a.expires_at,a.used_at,ses.expires_at
  from public.badges b
  join public.students st on st.id=b.student_id and st.school_id=b.school_id
  left join lateral (
    select x.id,x.expires_at,x.used_at,x.revoked_at,x.pin_hash,x.issued_by
    from public.student_badge_activations x where x.badge_id=b.id and x.school_id=b.school_id
    order by x.created_at desc,x.id desc limit 1
  ) a on true
  left join lateral (
    select x.id,x.expires_at,x.revoked_at from public.student_badge_sessions x
    where x.badge_id=b.id and x.school_id=b.school_id
    order by x.created_at desc,x.id desc limit 1
  ) ses on true
  where b.school_id=p_ecole
  order by b.id;
end;
$fn$;
-- Une récupération ne recrée pas un badge révoqué ou suspendu.
create function public.renouveler_pin_badge(p_badge uuid)
returns table(student_id uuid,badge_id uuid,activation_pin text,expires_at timestamptz)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id(); v_student uuid;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  select b.student_id into v_student from public.badges b
    where b.id=p_badge and b.school_id=v_school;
  if not found then raise exception 'Badge indisponible' using errcode='42501';end if;
  perform 1 from public.students st where st.id=v_student and st.school_id=v_school and st.active for update;
  if not found then raise exception 'Élève inactif' using errcode='22023';end if;
  perform 1 from public.badges b where b.id=p_badge and b.school_id=v_school and b.status='ACTIVE' for update;
  if not found then raise exception 'Badge non actif' using errcode='22023';end if;
  return query select g.student_id,g.badge_id,g.activation_pin,g.expires_at
    from public.generer_activations_badges(array[v_student],false) g;
end;
$fn$;
revoke all on function public.lire_etats_activation_badges(uuid),public.renouveler_pin_badge(uuid) from public,anon,authenticated,service_role;
grant execute on function public.lire_etats_activation_badges(uuid),public.renouveler_pin_badge(uuid) to authenticated;
