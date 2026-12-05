-- Modèles permanents de classe. Les itinéraires matériels restent la source
-- des scans, anomalies et historiques; aucune réécriture des anciennes versions.
create table public.class_schedule_templates(
 class_id uuid primary key,
 school_id uuid not null,
 version uuid not null default gen_random_uuid(),
 windows jsonb not null check(jsonb_typeof(windows)='array' and jsonb_array_length(windows) between 1 and 20),
 updated_at timestamptz not null default now(),
 foreign key(class_id,school_id) references public.classes(id,school_id) on delete cascade
);
alter table public.class_schedule_templates enable row level security;
revoke all on public.class_schedule_templates from public,anon,authenticated,service_role;
grant select on public.class_schedule_templates to authenticated;
create policy "responsable lit les horaires de ses classes" on public.class_schedule_templates for select to authenticated
 using(public.current_user_has_role_in_school('MANAGER',school_id));
alter table public.itineraries add column inherited_class_id uuid,add column inherited_template_version uuid;
alter table public.itineraries add constraint itinerary_template_pair check((inherited_class_id is null)=(inherited_template_version is null));
alter table public.itineraries add foreign key(inherited_class_id,school_id) references public.classes(id,school_id) on delete restrict;

-- Validation également pour une classe vide, sans élève fictif.
create function public.valider_modele_classe(p_school uuid,p_windows jsonb)
returns void language plpgsql set search_path=pg_catalog as $fn$
declare w jsonb;other jsonb;v_i integer;v_j integer;v_days smallint[];other_days smallint[];
begin
 if p_windows is null or jsonb_typeof(p_windows)<>'array' then raise exception 'Itinéraire invalide' using errcode='22023';end if;
 if jsonb_array_length(p_windows) not between 1 and 20 then raise exception 'Itinéraire invalide' using errcode='22023';end if;
 for v_i in 0..jsonb_array_length(p_windows)-1 loop
  w:=p_windows->v_i;
  if jsonb_typeof(w)<>'object' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
  if (select count(*) from jsonb_object_keys(w))<>4
    or jsonb_typeof(w->'pointId') is distinct from 'string' or (w->>'pointId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or jsonb_typeof(w->'start') is distinct from 'string' or (w->>'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or jsonb_typeof(w->'end') is distinct from 'string' or (w->>'end') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or jsonb_typeof(w->'weekdays') is distinct from 'array' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
  if (w->>'start')::time >= (w->>'end')::time or jsonb_array_length(w->'weekdays') not between 1 and 7
    or exists(select 1 from jsonb_array_elements(w->'weekdays') d where jsonb_typeof(d)<>'number' or d::text !~ '^[1-7]$')
    then raise exception 'Fenêtre invalide' using errcode='22023';end if;
  select array_agg(d::text::smallint) into v_days from jsonb_array_elements(w->'weekdays') d;
  if cardinality(v_days)<>(select count(distinct x) from unnest(v_days) x) then raise exception 'Jours invalides' using errcode='22023';end if;
  if not exists(select 1 from public.checkpoints where id=(w->>'pointId')::uuid and school_id=p_school and active) then raise exception 'Point non autorisé ou inactif' using errcode='42501';end if;
  if v_i>0 then
   for v_j in 0..v_i-1 loop
    other:=p_windows->v_j;
    select array_agg(d::text::smallint) into other_days from jsonb_array_elements(other->'weekdays') d;
    if v_days&&other_days and ((other->>'start')::time>(w->>'start')::time
      or (other->>'end')::time>(w->>'start')::time
      or (other->>'pointId')=(w->>'pointId') and (other->>'end')::time=(w->>'start')::time)
      then raise exception 'Ordre chronologique ou chevauchement des fenêtres invalide' using errcode='22023';end if;
   end loop;
  end if;
 end loop;
end;
$fn$;

-- Appel interne uniquement. Verrouille l'élève, ferme les versions héritées
-- devenues obsolètes, conserve les itinéraires manuels actuels/futurs.
create function public.appliquer_modele_classe(p_student uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare st public.students%rowtype;m public.class_schedule_templates%rowtype;v_day date;v_route uuid;
begin
 select * into st from public.students where id=p_student for update;
 if not found or not st.active then return 'INACTIVE';end if;
 select * into m from public.class_schedule_templates where class_id=st.class_id and school_id=st.school_id for share;
 select (clock_timestamp() at time zone timezone)::date into v_day from public.schools where id=st.school_id;
 update public.itineraries set active=false where student_id=st.id and school_id=st.school_id and active and inherited_class_id is not null
   and (inherited_class_id is distinct from m.class_id or inherited_template_version is distinct from m.version);
 if m.class_id is null then return 'NO_TEMPLATE';end if;
 if exists(select 1 from public.itineraries where student_id=st.id and school_id=st.school_id and active and inherited_class_id is null and coalesce(valid_until,'infinity'::date)>=v_day) then return 'CUSTOM';end if;
 if exists(select 1 from public.itineraries where student_id=st.id and school_id=st.school_id and active and inherited_class_id=m.class_id and inherited_template_version=m.version) then return 'UNCHANGED';end if;
 -- La même RPC individuelle valide les fenêtres et produit l'audit.
 v_route:=public.configurer_itineraire(st.id,v_day,null,m.windows);
 update public.itineraries set inherited_class_id=m.class_id,inherited_template_version=m.version where id=v_route;
 return 'APPLIED';
end;
$fn$;
create function public.heriter_horaires_classe()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
 if tg_op='INSERT' then perform public.appliquer_modele_classe(new.id);
 elsif new.class_id is distinct from old.class_id then perform public.appliquer_modele_classe(new.id);end if;
 return new;
end;
$fn$;
create trigger students_inherit_schedule after insert or update of class_id on public.students
for each row execute function public.heriter_horaires_classe();

create function public.configurer_horaires_classe(p_class uuid,p_windows jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;v_result text;v_applied integer:=0;v_custom integer:=0;v_unchanged integer:=0;
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if not exists(select 1 from public.classes where id=p_class and school_id=v_school) then raise exception 'Classe non autorisée ou inexistante' using errcode='42501';end if;
 perform public.valider_modele_classe(v_school,p_windows);
 insert into public.class_schedule_templates as t(class_id,school_id,windows) values(p_class,v_school,p_windows)
 on conflict(class_id) do update set windows=excluded.windows,version=gen_random_uuid(),updated_at=clock_timestamp() where t.windows is distinct from excluded.windows;
 for v_id in select id from public.students where school_id=v_school and class_id=p_class and active order by id loop
   v_result:=public.appliquer_modele_classe(v_id);
   if v_result='APPLIED' then v_applied:=v_applied+1;elsif v_result='CUSTOM' then v_custom:=v_custom+1;elsif v_result='UNCHANGED' then v_unchanged:=v_unchanged+1;end if;
 end loop;
 insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
 values(v_school,auth.uid(),'CLASS_SCHEDULE_CONFIGURED','class',p_class,jsonb_build_object('applied',v_applied,'custom',v_custom,'unchanged',v_unchanged));
 return jsonb_build_object('applied',v_applied,'custom',v_custom,'unchanged',v_unchanged);
end;
$fn$;
revoke all on function public.valider_modele_classe(uuid,jsonb),public.appliquer_modele_classe(uuid),public.heriter_horaires_classe(),public.configurer_horaires_classe(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.configurer_horaires_classe(uuid,jsonb) to authenticated;
