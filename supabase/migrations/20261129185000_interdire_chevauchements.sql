create or replace function public.verifier_ordre_fenetres()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
begin
  perform 1 from public.itineraries where id=new.itinerary_id and school_id=new.school_id for update;
  if exists(select 1 from public.time_windows w
    where w.itinerary_id=new.itinerary_id and w.school_id=new.school_id
      and w.id<>new.id and w.weekdays && new.weekdays
      and ((w.position<new.position and w.starts_at>new.starts_at)
        or (w.position>new.position and w.starts_at<new.starts_at))) then
    raise exception 'Ordre chronologique des fenêtres invalide' using errcode='22023';
  end if;
  if exists(select 1 from public.time_windows w
    where w.itinerary_id=new.itinerary_id and w.school_id=new.school_id
      and w.id<>new.id and w.weekdays && new.weekdays
      and w.starts_at<new.ends_at and new.starts_at<w.ends_at) then
    raise exception 'Chevauchement des fenêtres de contrôle' using errcode='22023';
  end if;
  return new;
end;
$fn$;
