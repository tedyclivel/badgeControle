alter table public.outgoing_messages add column read_at timestamptz;
create function public.marquer_notification_lue(p_message uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  update public.outgoing_messages m set read_at=coalesce(m.read_at,now())
    where m.id=p_message and m.parent_id=auth.uid()
      and public.current_user_is_parent_of(m.student_id)
      and m.status='SIMULATED';
  return found;
end;
$fn$;
revoke all on function public.marquer_notification_lue(uuid) from public,anon,authenticated;
grant execute on function public.marquer_notification_lue(uuid) to authenticated;
