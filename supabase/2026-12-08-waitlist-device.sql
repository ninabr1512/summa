-- Summa, 8 Dec (2): tie each waitlist entry to the device it came from.
-- Each phone makes a random secret id when it joins; only that phone can remove its entry.
-- The same email from two phones = two rows. When sending the launch email, use distinct emails.
alter table public.waitlist add column if not exists device text;
update public.waitlist set device = gen_random_uuid()::text where device is null;   -- old test rows
alter table public.waitlist alter column device set not null;
alter table public.waitlist drop constraint if exists waitlist_email_key;
alter table public.waitlist drop constraint if exists waitlist_email_device_key;
alter table public.waitlist add constraint waitlist_email_device_key unique (email, device);
grant select, insert, update, delete on public.waitlist to service_role;

-- Launch email list: select distinct email from public.waitlist where origin = 'https://yoursumma.app';
