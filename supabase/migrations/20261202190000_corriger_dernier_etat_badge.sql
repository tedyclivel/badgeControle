-- Privilégier la fiche non consommée et non annulée, y compris lorsque deux
-- générations ont lieu dans la même transaction (created_at identique).
-- Projection sans PIN, sans empreinte et sans jeton de session.
create or replace function public.lire_etats_activation_badges(p_ecole uuid)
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
    order by (x.used_at is null and x.revoked_at is null) desc, x.created_at desc,x.id desc limit 1
  ) a on true
  left join lateral (
    select x.id,x.expires_at,x.revoked_at from public.student_badge_sessions x
    where x.badge_id=b.id and x.school_id=b.school_id
    order by (x.revoked_at is null) desc,x.created_at desc,x.id desc limit 1
  ) ses on true
  where b.school_id=p_ecole
  order by b.id;
end;
$fn$;
