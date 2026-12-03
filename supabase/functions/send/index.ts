// Summa admin: send a notification to every phone registered on the same site as the admin page
// (dev admin -> dev phones, prod admin -> prod phones).
//   GET   returns { count } of registered phones
//   POST  { mode: 'text', title, body }  everyone gets this text
//         { mode: 'check' }              each phone shows its own overdue or due-today payments
// Only the signed-in user whose email equals ADMIN_EMAIL may call it.
// Deploy with "Verify JWT" turned OFF: this function checks the signed-in user itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://ninabr1512.github.io').split(',').map((s) => s.trim());
function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });

  const origin = req.headers.get('origin') ?? '';
  if (!ALLOWED.includes(origin)) return json(req, { error: 'origin' }, 403);

  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Who is calling? The admin page sends the signed-in user's token.
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await db.auth.getUser(token);
  const admin = (Deno.env.get('ADMIN_EMAIL') ?? '').toLowerCase();
  if (!who?.user?.email || who.user.email.toLowerCase() !== admin) return json(req, { error: 'not_admin' }, 403);

  if (req.method === 'GET') {
    const { count } = await db.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('origin', origin);
    return json(req, { count: count ?? 0 });
  }
  if (req.method !== 'POST') return json(req, { error: 'method' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json(req, { error: 'bad_json' }, 400); }
  let payload: Record<string, string>;
  if (body?.mode === 'text') {
    const title = String(body.title ?? '').trim().slice(0, 80);
    const text = String(body.body ?? '').trim().slice(0, 200);
    if (!title) return json(req, { error: 'no_title' }, 400);
    payload = { mode: 'text', title, body: text };
  } else {
    payload = { mode: 'check' };
  }

  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:' + admin,
    Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('origin', origin);
  if (error) return json(req, { error: 'read_failed' }, 500);

  let sent = 0, failed = 0;
  const gone: string[] = [];
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e: any) {
      failed++;
      if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.id);   // phone unsubscribed or app removed
    }
  }));
  if (gone.length) await db.from('push_subscriptions').delete().in('id', gone);
  return json(req, { sent, failed, removed: gone.length });
});
