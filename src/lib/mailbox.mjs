// Ordinary mailboxes (Hostinger, Zoho): send through the mailbox's own server and look for replies in its inbox.
// The password is typed into the app by the owner, kept encrypted, and never returned by any action.
import { db } from './db.mjs';

const PROVIDERS = {
  hostinger: { label: 'Hostinger (cannot connect yet)', smtp: 'smtp.hostinger.com', imap: 'imap.hostinger.com' },
  zoho: { label: 'Zoho (your own domain)', smtp: 'smtppro.zoho.com', imap: 'imappro.zoho.com' },
  zoho_in: { label: 'Zoho India (your own domain)', smtp: 'smtppro.zoho.in', imap: 'imappro.zoho.in' },
  zoho_personal: { label: 'Zoho (@zohomail.com)', smtp: 'smtp.zoho.com', imap: 'imap.zoho.com' },
};
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;
const fail = (m, status = 400) => Object.assign(new Error(m), { status });
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

async function key() {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((process.env.APP_KEY || '') + ':mailbox'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(text)));
  return Buffer.concat([iv, ct]).toString('base64');
}
async function unseal(s) {
  const buf = Buffer.from(s, 'base64');
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, await key(), buf.subarray(12))); }
  catch { throw fail('The saved mailbox password can no longer be read. Remove the mailbox and add it again.'); }
}
const load = async () => (await db.one('settings', { key: 'scout.mailboxes' }))?.value?.list || [];
const store = (list) => db.upsert('settings', [{ key: 'scout.mailboxes', value: { list }, updated_at: new Date().toISOString() }], 'key');
const pub = (m) => ({ email: m.email, name: m.name, provider: m.provider, label: PROVIDERS[m.provider]?.label || m.provider });
async function find(email) {
  const m = (await load()).find((x) => x.email === String(email || '').toLowerCase());
  if (!m) throw fail('That mailbox is not connected.');
  return { ...m, pass: await unseal(m.enc), ...PROVIDERS[m.provider] };
}

// A line-by-line connection. Workers use cloudflare:sockets; plain Node (tests, local runs) uses node:tls.
export const net = {
  async open(hostname, port) {
    let cf = null;
    try { cf = await import('cloudflare:sockets'); } catch { /* not a Worker */ }
    if (cf) {
      const s = cf.connect({ hostname, port }, { secureTransport: 'on' }); await s.opened;
      const r = s.readable.getReader(), w = s.writable.getWriter(), dec = new TextDecoder(), enc = new TextEncoder();
      return { read: async () => { const { value, done } = await r.read(); return done ? null : dec.decode(value, { stream: true }); }, write: (t) => w.write(enc.encode(t)), close: () => s.close().catch(() => {}) };
    }
    const tls = await import('node:tls');
    const s = tls.connect({ host: hostname, port, servername: hostname }); s.setEncoding('utf8');
    await new Promise((ok, no) => { s.once('secureConnect', ok); s.once('error', no); });
    const it = s[Symbol.asyncIterator]();
    return { read: async () => { const { value, done } = await it.next(); return done ? null : value; }, write: (t) => new Promise((ok) => s.write(t, ok)), close: () => s.destroy() };
  },
};
async function lines(host, port) {
  // Hostinger keeps its mail servers behind Cloudflare, and a Cloudflare Worker may not open a mail connection to Cloudflare's own network.
  let c; try { c = await net.open(host, port); } catch { throw fail(/hostinger\.com$/.test(host) ? "Hostinger's mail servers can't be reached from where this app runs (a Cloudflare limit). Use a Zoho mailbox instead." : 'Could not reach the mail server ' + host, 502); }
  let buf = '';
  return {
    write: (t) => c.write(t), close: () => c.close(),
    async line() {
      for (;;) {
        const i = buf.indexOf('\n');
        if (i >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); return l; }
        const more = await c.read(); if (more === null) throw fail('The mail server closed the connection', 502);
        buf += more;
      }
    },
  };
}
const within = (ms, job, c) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(fail('The mail server took too long', 504)), ms))]).finally(() => c?.close());

async function smtp(m, to, mime) {
  const c = await lines(m.smtp, 465);
  return within(25_000, (async () => {
    const reply = async (want, why) => { let l; do { l = await c.line(); } while (/^\d{3}-/.test(l)); if (!want.includes(l.slice(0, 3))) throw fail(why || 'The mail server said: ' + l.slice(0, 200), 502); return l; };
    const cmd = async (t, want, why) => { await c.write(t + '\r\n'); return reply(want, why); };
    await reply(['220']); await cmd('EHLO client-engine.local', ['250']);
    await cmd('AUTH LOGIN', ['334']); await cmd(b64(m.email), ['334']);
    await cmd(b64(m.pass), ['235'], 'The mailbox did not accept that password. For Zoho, use an app-specific password.');
    if (!to) { await c.write('QUIT\r\n'); return { ok: true }; }
    await cmd(`MAIL FROM:<${m.email}>`, ['250']); await cmd(`RCPT TO:<${to}>`, ['250', '251'], 'The mail server refused that address: ' + to);
    await cmd('DATA', ['354']);
    await c.write(mime.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..').replace(/(\r\n)*$/, '\r\n') + '.\r\n');
    await reply(['250']); await c.write('QUIT\r\n');
    return { ok: true };
  })(), c);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const imapDate = (iso) => { const d = new Date(iso || Date.now() - 30 * 864e5); return `${d.getUTCDate()}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
const q = (s) => '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/[\r\n]/g, '') + '"';
async function imap(m, items) {
  const c = await lines(m.imap, 993);
  return within(40_000, (async () => {
    let n = 0;
    const cmd = async (t) => { const tag = 'a' + (++n), out = []; await c.write(`${tag} ${t}\r\n`);
      for (;;) { const l = await c.line(); if (l.startsWith(tag + ' ')) { if (!/^\S+ OK/i.test(l)) throw fail(/LOGIN/.test(t) ? 'The mailbox did not accept that password for reading mail.' : 'The mail server said: ' + l.slice(0, 200), 502); return out; } out.push(l); } };
    const hits = async (t) => (await cmd('SEARCH ' + t)).filter((l) => /^\* SEARCH/i.test(l)).join(' ').replace(/\* SEARCH/gi, '').trim().split(/\s+/).filter(Boolean).length;
    await c.line(); await cmd(`LOGIN ${q(m.email)} ${q(m.pass)}`);
    if (!items) { await c.write('a99 LOGOUT\r\n'); return { ok: true }; }
    await cmd('SELECT INBOX');
    const replied = [], bounced = [];
    for (const it of items) {
      const since = imapDate(it.since);
      if (await hits(`SINCE ${since} FROM ${q(it.to)}`)) replied.push(it.id);
      else if (await hits(`SINCE ${since} FROM "mailer-daemon" TEXT ${q(it.to)}`)) bounced.push(it.id);
    }
    await c.write('a99 LOGOUT\r\n');
    return { replied, bounced };
  })(), c);
}

export const mailboxActions = {
  async 'mailbox.list'() { return { mailboxes: (await load()).map(pub), providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label })) }; },
  async 'mailbox.save'({ email, name, provider, password }) {
    email = String(email || '').trim().toLowerCase(); name = String(name || '').trim().slice(0, 80);
    if (!EMAIL.test(email)) throw fail('Type the full email address of the mailbox');
    if (!PROVIDERS[provider]) throw fail('Pick who hosts this mailbox');
    if (!name) throw fail("Add the sender's name, as people should see it");
    if (!password) throw fail('Type the mailbox password');
    const m = { email, name, provider, pass: String(password), ...PROVIDERS[provider] };
    await smtp(m);                                             // refuses to save a mailbox that cannot sign in
    const list = (await load()).filter((x) => x.email !== email);
    list.push({ email, name, provider, enc: await seal(String(password)), added_at: new Date().toISOString() });
    await store(list);
    let reading = true; try { await imap(m); } catch { reading = false; }
    return { saved: pub(m), reading };
  },
  async 'mailbox.remove'({ email }) { const list = await load(); await store(list.filter((x) => x.email !== String(email || '').toLowerCase())); return { ok: true }; },
  async 'mailbox.send'({ email, to, raw }) {
    const m = await find(email); to = String(to || '').trim().toLowerCase();
    if (!EMAIL.test(to)) throw fail('That is not an email address: ' + to);
    if (/\.in$/.test(to)) throw fail('Indian address, and the rule is US only');
    if ((await db.select('suppression', { email: to, limit: '1' })).length) throw fail('They asked not to be contacted again');
    const mime = Buffer.from(String(raw || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
    const head = mime.split(/\r?\n\r?\n/)[0];
    if (mime.length < 80 || mime.length > 400_000) throw fail('Nothing to send');
    if (!new RegExp('^From:.*<' + m.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '>\\s*$', 'im').test(head)) throw fail('The email must be sent from ' + m.email);
    if (/^(Cc|Bcc):/im.test(head)) throw fail('One person per email');
    await smtp(m, to, mime);
    return { sent: true, from: m.email };
  },
  async 'mailbox.replies'({ email, items }) {
    const m = await find(email);
    items = (Array.isArray(items) ? items : []).filter((x) => x && x.id && EMAIL.test(String(x.to || ''))).slice(0, 80);
    if (!items.length) return { replied: [], bounced: [] };
    return imap(m, items);
  },
};
