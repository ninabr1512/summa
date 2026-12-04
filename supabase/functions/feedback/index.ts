// Summa: in-app feedback. POST { rating, topic, message, version, device, standalone }
// Anonymous: nothing that identifies the person is stored (no IP, no email).
// Deploy with "Verify JWT" turned OFF: the app has no login.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://ninabr1512.github.io').split(',').map((s) => s.trim());
const TOPICS = ['feature', 'broken', 'find', 'review'];
const DEVICES = ['ios', 'android', 'desktop'];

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
  const rating = Number.isInteger(b?.rating) && b.rating >= 1 && b.rating <= 5 ? b.rating : null;
  const topic = TOPICS.includes(b?.topic) ? b.topic : null;
  const message = typeof b?.message === 'string' ? b.message.trim().slice(0, 1000) : '';
  if (!rating && !message) return json(req, { error: 'empty' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await db.from('feedback').insert({
    origin, rating, topic, message,
    app_version: typeof b?.version === 'string' ? b.version.slice(0, 20) : null,
    device: DEVICES.includes(b?.device) ? b.device : null,
    standalone: b?.standalone === true,
  });
  return error ? json(req, { error: 'save_failed' }, 500) : json(req, { ok: true });
});
