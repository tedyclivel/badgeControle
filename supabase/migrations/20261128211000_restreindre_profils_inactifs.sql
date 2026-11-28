-- Les profils désactivés ne conservent pas de droits métier résiduels.
drop policy "agents lisent leurs appareils actifs" on public.devices;
create policy "agents lisent leurs appareils actifs" on public.devices
for select to authenticated using (
  agent_id = auth.uid() and active
  and public.current_user_has_role_in_school('AGENT', school_id)
);
drop policy "parents lisent uniquement leurs rattachements" on public.parent_students;
create policy "parents lisent uniquement leurs rattachements" on public.parent_students
for select to authenticated using (
  parent_id = auth.uid()
  and public.current_user_has_role_in_school('PARENT', school_id)
);
