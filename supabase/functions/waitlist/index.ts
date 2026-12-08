// Summa: waitlist for accounts and sync.
// POST { email, device, name? } to join, POST { email, device, remove: true } to leave.
// device: a random id the phone makes when it joins and keeps to itself. Only the same phone can remove its entry,
// so nobody can unsubscribe someone else's email. The same email from two phones is two rows.
// Deploy with "Verify JWT" turned OFF: the app has no login.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://ninabr1512.github.io').split(',').map((s) => s.trim());
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DEVICE = /^[A-Za-z0-9-]{16,64}$/;

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'method' }, 405);
  const origin = req.headers.get('origin') ?? '';
  if (!ALLOWED.includes(origin)) return json(req, { error: 'origin' }, 403);

  let b: any;
  try { b = await req.json(); } catch { return json(req, { error: 'bad_json' }, 400); }
  const email = typeof b?.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) return json(req, { error: 'email' }, 400);
  const device = typeof b?.device === 'string' && DEVICE.test(b.device) ? b.device : '';
  if (!device) return json(req, { error: 'device' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (b?.remove === true) {
    const del = await db.from('waitlist').delete().eq('email', email).eq('device', device);
    return del.error ? json(req, { error: 'save_failed' }, 500) : json(req, { ok: true });
  }
  const name = typeof b?.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : null;
  const { error } = await db.from('waitlist').upsert({ email, device, name, origin }, { onConflict: 'email,device' });
  return error ? json(req, { error: 'save_failed' }, 500) : json(req, { ok: true });
});
