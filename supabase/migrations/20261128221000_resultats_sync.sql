alter type public.sync_result add value if not exists 'EVENT_CONFLICT';
alter type public.sync_result add value if not exists 'CLOCK_UNRELIABLE';
