-- Summa, 8 Dec. Run once in Supabase: SQL Editor, New snippet, paste, Run.

-- 1) Feedback: allow the new chips (Reminders, Simple to use, How it looks, Adding from files).
--    Without this, feedback with one of these chips fails to save.
alter table public.feedback drop constraint if exists feedback_topic_check;
alter table public.feedback add constraint feedback_topic_check
  check (topic in ('feature', 'broken', 'find', 'review', 'reminders', 'simple', 'look', 'import'));

-- 2) Waitlist: people who asked for an email when accounts and sync are ready.
--    The only personal data Summa keeps: an email and, if given, a name. Used for that one email only.
create table if not exists public.waitlist (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  email       text not null unique check (char_length(email) <= 254),   -- stored in lower case
  name        text check (char_length(name) <= 60),
  origin      text not null                                              -- prod or the dev site
);

-- Row Level Security on and no policies: the public key can't read or write it.
-- Only the waitlist Edge Function writes, with the service role.
alter table public.waitlist enable row level security;
grant select, insert, update, delete on public.waitlist to service_role;
grant usage, select on all sequences in schema public to service_role;

-- To read it: select email, name, created_at from public.waitlist where origin = 'https://yoursumma.app' order by created_at;
-- To delete someone who asked: delete from public.waitlist where email = 'their@email.com';
