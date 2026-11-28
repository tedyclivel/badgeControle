-- Projections minimales destinées exclusivement aux parents autorisés.
create view public.parent_enfants with(security_invoker=false) as
select st.id,st.full_name,s.name as school_name,s.timezone,c.name as class_name
from public.students st join public.schools s on s.id=st.school_id
left join public.classes c on c.id=st.class_id and c.school_id=st.school_id
where st.active and public.current_user_is_parent_of(st.id);
create view public.parent_passages_detail with(security_invoker=false) as
select p.id,p.student_id,c.label as checkpoint_label,c.type as checkpoint_type,
p.effective_time,p.server_received_at,p.clock_status,p.validation_status,p.control_mode
from public.passages p join public.checkpoints c on c.id=p.checkpoint_id and c.school_id=p.school_id
where public.current_user_is_parent_of(p.student_id);
revoke all on public.parent_enfants,public.parent_passages_detail from public,anon,authenticated;
grant select on public.parent_enfants,public.parent_passages_detail to authenticated;
