// Ordinary mailboxes (Hostinger, Zoho): send through the mailbox's own server and look for replies in its inbox.
// The password is typed into the app by the owner, kept encrypted, and never returned by any action.
import { db } from './db.mjs';
import * as wire from '../../relay/mailwire.mjs';
export const net = wire.net;

const PROVIDERS = {
  hostinger: { label: 'Hostinger', smtp: 'smtp.hostinger.com', imap: 'imap.hostinger.com' },
  zoho: { label: 'Zoho (your own domain)', smtp: 'smtppro.zoho.com', imap: 'imappro.zoho.com' },
  zoho_in: { label: 'Zoho India (your own domain)', smtp: 'smtppro.zoho.in', imap: 'imappro.zoho.in' },
  zoho_personal: { label: 'Zoho (@zohomail.com)', smtp: 'smtp.zoho.com', imap: 'imap.zoho.com' },
};
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;
const fail = (m, status = 400) => Object.assign(new Error(m), { status });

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

// Hostinger keeps its mail servers on Cloudflare's network, and a Worker may not open a mail connection into that network.
// Those mailboxes go through a small relay hosted elsewhere (see relay/), which does the same conversation and stores nothing.
const RELAYED = /(^|\.)hostinger\.com$/;
async function relay(op, m, extra) {
  const url = process.env.RELAY_URL, key = process.env.RELAY_KEY;
  if (!url || !key) throw fail("Hostinger mailboxes need the small relay, and it isn't set up yet.", 502);
  let r; try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-relay-key': key }, body: JSON.stringify({ op, smtp: m.smtp, imap: m.imap, email: m.email, pass: m.pass, ...extra }), signal: AbortSignal.timeout(55_000) }); }
  catch { throw fail('The relay did not answer', 502); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(d.error || 'The relay failed (' + r.status + ')', 502);
  return d;
}
const smtp = (m, to, mime) => (RELAYED.test(m.smtp) ? relay('smtp', m, { to, mime }) : wire.smtp(m, to, mime));
async function imap(m, items) {
  if (!RELAYED.test(m.imap)) return wire.imap(m, items);
  if (!items) return relay('imap', m, {});
  const out = { replied: [], bounced: [] };                    // small batches keep each relay call short
  for (let i = 0; i < items.length; i += 15) { const d = await relay('imap', m, { items: items.slice(i, i + 15) }); out.replied.push(...d.replied); out.bounced.push(...d.bounced); }
  return out;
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
