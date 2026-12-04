-- Summa, 4 Dec: in-app feedback. Run once in Supabase: SQL Editor, New snippet, paste, Run.
-- Anonymous: stars, topic, message, app version, device type and which site (prod or dev). No names, emails or IPs.
create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  origin      text not null,                                   -- https://yoursumma.app (prod) or the dev site
  rating      smallint check (rating between 1 and 5),
  topic       text check (topic in ('feature', 'broken', 'find', 'review')),
  message     text not null default '' check (char_length(message) <= 1000),
  app_version text,
  device      text check (device in ('ios', 'android', 'desktop')),
  standalone  boolean                                           -- opened from the home screen
);

-- Row Level Security on and no policies: nobody can read or write it with the public key.
-- Only the feedback Edge Function writes, with the service role.
alter table public.feedback enable row level security;
grant select, insert on public.feedback to service_role;
grant usage, select on all sequences in schema public to service_role;

-- To read it later: select * from public.feedback where origin = 'https://yoursumma.app' order by created_at desc;
