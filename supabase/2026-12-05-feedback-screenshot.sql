-- Summa, 5 Dec: a screenshot can be attached to feedback.
-- Run once in Supabase: SQL Editor, New snippet, paste, Run. Then update the feedback Edge Function.
alter table public.feedback add column if not exists screenshot text;   -- path of the file in the "feedback" storage bucket

-- Private bucket: files open only in the Supabase dashboard (Storage) or with the service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
