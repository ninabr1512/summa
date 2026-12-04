# Reminders from a server: setup

Summa keeps payments on the phone. For reminders, a small Supabase project stores only each phone's
push address, and an admin page sends notifications. The phone builds the text itself from its own data.

## 1. Supabase project
1. supabase.com, sign up, New project. Any name, region in Europe. Save the database password somewhere.
2. Project Settings, API (or API Keys): copy the **Project URL** and the **publishable (anon) key**.
   Both are public. Put them into `app/config.js` (`url` and `key`), or send them to Claude.

## 2. Table
SQL Editor, New query, paste `supabase/schema.sql`, Run.

## 3. Keys for notifications
Open `https://ninabr1512.github.io/summa/admin/`, at the bottom "Make a key pair for notifications", Make keys.
Keep the page open for the next step.

## 4. Secrets
Edge Functions, Secrets (or Project Settings, Edge Functions), add:

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | public key from step 3 |
| `VAPID_PRIVATE_KEY` | private key from step 3 (never share it) |
| `VAPID_SUBJECT` | `mailto:` plus your email, e.g. `mailto:you@example.com` |
| `ADMIN_EMAIL` | your email, the only one allowed to send |
| `ALLOWED_ORIGINS` | `https://yoursumma.app,https://ninabr1512.github.io` (prod and dev; each phone is stored with the site it subscribed from) |

## 5. Functions
Edge Functions, Deploy a new function, Via editor:
1. Name `subscribe`, paste `supabase/functions/subscribe/index.ts`, Deploy.
2. Name `send`, paste `supabase/functions/send/index.ts`, Deploy.
3. In each function's settings turn **Verify JWT off**. `send` checks the admin itself.

## 6. Admin sign-in
1. Authentication, Users, Add user, Create new user: your admin email (any password, it isn't used).
2. Authentication, URL Configuration: Site URL `https://ninabr1512.github.io/summa/admin/`,
   and add the same address to Redirect URLs.
3. Authentication, Sign In / Providers, Email: turn off "Allow new users to sign up",
   so nobody else can create an account.

## 7. Try it
1. On the phone, open Summa from the home screen, Settings (gear), Turn on reminders, allow.
   "Reminder server: this phone is registered" should appear.
2. On the computer, open the admin page, sign in with the email link, Send to all phones.


## Dev and prod (3 Dec)

Run `supabase/2026-12-03-origin.sql` once, then redeploy `subscribe` and `send`. Each phone is saved with its site; the admin page on a site counts and sends only to phones of that site.


## Feedback (4 Dec)

Run `supabase/2026-12-04-feedback.sql` once, then create the Edge Function `feedback` (name set in app/config.js as feedbackFn) from `supabase/functions/feedback/index.ts` with Verify JWT off. Read the answers in the SQL Editor:

    select * from public.feedback where origin = 'https://yoursumma.app' order by created_at desc;

Screenshots (5 Dec): run `supabase/2026-12-05-feedback-screenshot.sql`, then update the feedback function. Files are in Storage, bucket `feedback` (private); the table keeps the path.
