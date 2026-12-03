// Summa: a phone registers for notifications here.
//   GET     returns the public VAPID key the app needs to subscribe
//   POST    { subscription } saves or refreshes it
//   DELETE  { endpoint } removes it
// Deploy with "Verify JWT" turned OFF: the app has no login.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://ninabr1512.github.io').split(',').map((s) => s.trim());

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  if (req.method === 'GET') return json(req, { publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '' });

  // Each phone is stored with the site it subscribed from (dev or prod), so the admin
  // on one site never sends to phones of the other.
  const origin = req.headers.get('origin') ?? '';
  if (!ALLOWED.includes(origin)) return json(req, { error: 'origin' }, 403);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let body: any;
  try { body = await req.json(); } catch { return json(req, { error: 'bad_json' }, 400); }

  if (req.method === 'DELETE') {
    if (typeof body?.endpoint !== 'string') return json(req, { error: 'no_endpoint' }, 400);
    await db.from('push_subscriptions').delete().eq('endpoint', body.endpoint);
    return json(req, { ok: true });
  }

  if (req.method === 'POST') {
    const s = body?.subscription;
    const ok = s && typeof s.endpoint === 'string' && s.endpoint.startsWith('https://') && s.endpoint.length < 1000 &&
      typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string';
    if (!ok) return json(req, { error: 'bad_subscription' }, 400);
    const { error } = await db.from('push_subscriptions').upsert(
      { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, origin, last_seen: new Date().toISOString() },
      { onConflict: 'endpoint' },
    );
    return error ? json(req, { error: 'save_failed' }, 500) : json(req, { ok: true });
  }
  return json(req, { error: 'method' }, 405);
});
