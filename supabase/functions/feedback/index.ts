// Summa: in-app feedback. POST { rating, topic, message, version, device, standalone, screenshot }
// screenshot: optional data URL of an image (the app sends a JPEG up to 1600px); saved to the private bucket "feedback".
// Anonymous: nothing that identifies the person is stored (no IP, no email).
// Deploy with "Verify JWT" turned OFF: the app has no login.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://ninabr1512.github.io').split(',').map((s) => s.trim());
const TOPICS = ['feature', 'broken', 'find', 'review', 'other', 'reminders', 'onestop', 'import', 'look'];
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
  const shot = typeof b?.screenshot === 'string' ? b.screenshot : '';
  if (!rating && !message && !shot) return json(req, { error: 'empty' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  let screenshot: string | null = null;
  const m = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(shot);
  if (m) {
    const bytes = Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0));
    if (bytes.length > 3 * 1024 * 1024) return json(req, { error: 'too_big' }, 413);
    const path = new Date().toISOString().slice(0, 10) + '/' + crypto.randomUUID() + '.' + (m[2] === 'jpeg' ? 'jpg' : m[2]);
    const up = await db.storage.from('feedback').upload(path, bytes, { contentType: m[1] });
    if (!up.error) screenshot = path;
  }
  const { error } = await db.from('feedback').insert({
    origin, rating, topic, message,
    app_version: typeof b?.version === 'string' ? b.version.slice(0, 20) : null,
    device: DEVICES.includes(b?.device) ? b.device : null,
    standalone: b?.standalone === true,
    screenshot,
  });
  return error ? json(req, { error: 'save_failed' }, 500) : json(req, { ok: true });
});
