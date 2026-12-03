-- Summa, 3 Dec: remember which site (dev or prod) each phone subscribed from.
-- Run once in Supabase: SQL Editor, New query, paste, Run. Run it BEFORE updating the two functions.
alter table public.push_subscriptions add column if not exists origin text;
-- Phones that subscribed before today did it on GitHub Pages, which is now the dev site.
update public.push_subscriptions set origin = 'https://ninabr1512.github.io' where origin is null;
create index if not exists push_subscriptions_origin on public.push_subscriptions (origin);
