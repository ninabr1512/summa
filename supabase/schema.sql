-- Summa push subscriptions. Run once in Supabase: SQL Editor, New query, paste, Run.
-- Stores only what a phone needs to receive a notification: no names, no payments, no email.

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  endpoint   text not null unique,          -- the push address Apple or Google gave this phone
  p256dh     text not null,                 -- public key used to encrypt messages for it
  auth       text not null,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);

-- Row Level Security on and no policies: the public key can't read or write this table.
-- Only the two Edge Functions touch it, with the service role key Supabase gives them.
alter table public.push_subscriptions enable row level security;

-- The Edge Functions use the service role. Give it access explicitly, in case the project
-- doesn't grant API access to new tables automatically.
grant select, insert, update, delete on public.push_subscriptions to service_role;
