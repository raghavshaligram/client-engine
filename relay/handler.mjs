// Client Engine mail relay. One job: carry a mail conversation to Hostinger for the Client Engine app, which cannot
// reach Hostinger from Cloudflare. It keeps nothing: no passwords, no emails, no logs of either.
import { smtp, imap } from './mailwire.mjs';

const HOSTS = new Set(['smtp.hostinger.com', 'imap.hostinger.com']);
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export async function handle(req, env = process.env) {
  if (req.method !== 'POST') return json({ ok: true, what: 'Client Engine mail relay' });
  const key = env.RELAY_KEY || '';
  if (key.length < 24 || !same(req.headers.get('x-relay-key') || '', key)) return json({ error: 'Not allowed' }, 401);
  let b; try { b = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (!HOSTS.has(b.smtp) || !HOSTS.has(b.imap) || typeof b.email !== 'string' || typeof b.pass !== 'string') return json({ error: 'Bad request' }, 400);
  const m = { smtp: b.smtp, imap: b.imap, email: b.email, pass: b.pass };
  try {
    if (b.op === 'smtp') return json(await smtp(m, b.to || undefined, typeof b.mime === 'string' ? b.mime : ''));
    if (b.op === 'imap') return json(await imap(m, Array.isArray(b.items) ? b.items.slice(0, 20) : undefined));
    return json({ error: 'Bad request' }, 400);
  } catch (e) { return json({ error: e.status ? e.message : 'The relay could not finish' }, e.status || 500); }
}
