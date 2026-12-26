// Daily five: personal messages you send yourself, from your own email or phone. The app only keeps the list,
// opens the message ready to send, and counts what came back. It never sends anything here.
import { db } from './db.mjs';

export const PER_DAY = 5;
const DAY = 86_400_000, IST = 5.5 * 3600_000;
const iso = d => new Date(d).toISOString();
const text = (v, max) => String(v ?? '').trim().slice(0, max);

// India time, because that's where the day starts and ends for you.
export const istDay = (t = Date.now()) => new Date(Number(t) + IST).toISOString().slice(0, 10);
const startOf = day => iso(Date.parse(day + 'T00:00:00Z') - IST);
const weekday = day => new Date(day + 'T00:00:00Z').getUTCDay();
export const isWeekend = day => [0, 6].includes(weekday(day));
const mondayOf = day => new Date(Date.parse(day + 'T00:00:00Z') - ((weekday(day) + 6) % 7) * DAY).toISOString().slice(0, 10);

export function channelOf(contact) {
  if (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(contact)) return 'email';
  if (/^https?:\/\/\S+$/i.test(contact)) return 'link';
  if (/^\+\d[\d\s()-]{7,17}$/.test(contact)) return 'phone';
  return '';
}
// US customers only, never India: the owner's standing rule for every app.
const INDIAN = /^\+91\d{10}$|@[^@]+\.in$|^https?:\/\/[^/]+\.in(\/|$)/i;
const normal = c => { const s = text(c, 300), k = channelOf(s); return k === 'email' ? s.toLowerCase() : k === 'phone' ? '+' + s.replace(/\D/g, '') : s; };

export function numbers(rows, since) {
  const out = {};
  for (const r of rows) {
    if (!r.sent_at || (since && r.sent_at < since)) continue;
    const o = out[r.offer] ||= { offer: r.offer, sent: 0, replied: 0, yes: 0 };
    o.sent++; if (r.replied_at) o.replied++; if (r.status === 'yes') o.yes++;
  }
  // 30 messages with no answer means the message is wrong, not the people.
  return Object.values(out).map(o => ({ ...o, change: o.sent >= 30 && !o.replied })).sort((a, b) => b.sent - a.sent);
}

const one = async id => { const r = await db.one('outreach', { id }); if (!r) throw new Error('That message is no longer in the list'); return r; };
const save = async (id, patch) => (await db.update('outreach', { id }, patch))[0];

export const fiveActions = {
  async 'five.list'(_, now = Date.now()) {
    const day = istDay(now), rows = await db.select('outreach', { order: 'created_at.asc' });
    const sentToday = rows.filter(r => r.sent_at && r.sent_at >= startOf(day)).length;
    const ready = rows.filter(r => r.status === 'ready');
    const due = ready.filter(r => !r.send_from || r.send_from <= day);
    const footer = (await db.one('settings', { key: 'five.footer' }))?.value || '';
    return {
      day, weekend: isWeekend(day), perDay: PER_DAY, sentToday, footer,
      today: isWeekend(day) ? [] : due.slice(0, Math.max(0, PER_DAY - sentToday)),
      waiting: ready.length, later: ready.filter(r => r.send_from > day).map(r => r.send_from).sort()[0] || '',
      // One gentle reminder a week later, once.
      followUp: isWeekend(day) ? [] : rows.filter(r => r.status === 'sent' && !r.followed_up_at && r.sent_at <= iso(now - 7 * DAY)).slice(0, PER_DAY),
      open: rows.filter(r => ['sent', 'replied'].includes(r.status)).sort((a, b) => (a.sent_at < b.sent_at ? 1 : -1)),
      upcoming: ready, rows, week: numbers(rows, startOf(mondayOf(day))), all: numbers(rows),
    };
  },

  async 'five.add'({ rows }) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw new Error('Add between 1 and 200 people at a time');
    const problems = [], good = [], seen = new Set();
    rows.forEach((r, i) => {
      const x = { offer: text(r.offer, 60), name: text(r.name, 120), contact: normal(r.contact), subject: text(r.subject, 150), body: text(r.body ?? r.message, 4000), send_from: text(r.send_from, 10) || null };
      const bad = !x.offer ? 'no offer' : !x.name ? 'no name' : !channelOf(x.contact) ? 'contact must be an email, a web link, or a phone number starting with +'
        : INDIAN.test(x.contact) ? 'Indian contact, and your rule is US only'
        : !x.body ? 'no message' : channelOf(x.contact) === 'email' && !x.subject ? 'no subject'
        : /\{\{|\}\}|\[[^\]]*\]|\bTODO\b/.test(x.body + x.subject) ? 'a blank is still unfilled'
        : x.send_from && !/^\d{4}-\d\d-\d\d$/.test(x.send_from) ? 'date must look like 2027-01-04' : seen.has(x.contact) ? 'same contact twice' : '';
      if (bad) problems.push(`${x.name || 'Row ' + (i + 1)}: ${bad}`); else { seen.add(x.contact); good.push(x); }
    });
    const blocked = good.length ? new Set((await db.select('suppression', { select: 'email', filters: { email: ['in', good.map(x => x.contact)] } })).map(r => r.email)) : new Set();
    const fresh = good.filter(x => !blocked.has(x.contact) || (problems.push(`${x.name}: asked not to be contacted`), false));
    const added = fresh.length ? await db.insertIgnore('outreach', fresh, 'contact') : [];
    const got = new Set(added.map(r => r.contact));
    for (const x of fresh) if (!got.has(x.contact)) problems.push(`${x.name}: already in your list`);
    return { added: added.length, problems };
  },

  async 'five.edit'({ id, subject, body, note, send_from }) {
    const patch = {};
    if (subject !== undefined) patch.subject = text(subject, 150);
    if (body !== undefined) { patch.body = text(body, 4000); if (!patch.body) throw new Error('The message is empty'); }
    if (note !== undefined) patch.note = text(note, 1000);
    if (send_from !== undefined) patch.send_from = text(send_from, 10) || null;
    await one(id);
    return { row: await save(id, patch) };
  },

  // what: sent | unsent | followed | replied | yes | no | stop | skip
  async 'five.mark'({ id, what }) {
    const r = await one(id), at = iso(Date.now());
    const patch = {
      sent: { status: 'sent', sent_at: r.sent_at || at }, unsent: { status: 'ready', sent_at: null, followed_up_at: null, replied_at: null, closed_at: null },
      followed: { followed_up_at: at }, replied: { status: 'replied', replied_at: r.replied_at || at },
      yes: { status: 'yes', replied_at: r.replied_at || at, closed_at: at }, no: { status: 'no', replied_at: r.replied_at || at, closed_at: at },
      stop: { status: 'no', replied_at: r.replied_at || at, closed_at: at }, skip: { status: 'skipped', closed_at: at },
    }[what];
    if (!patch) throw new Error('Unknown mark: ' + what);
    if (['followed', 'replied', 'yes', 'no', 'stop'].includes(what) && !r.sent_at) throw new Error('Mark it sent first');
    if (what === 'stop') await db.upsert('suppression', [{ email: r.contact, reason: 'asked not to be contacted' }], 'email');
    return { row: await save(id, patch) };
  },

  async 'five.footer'({ footer }) {
    const value = text(footer, 400);
    await db.upsert('settings', [{ key: 'five.footer', value, updated_at: iso(Date.now()) }], 'key');
    return { footer: value };
  },
};
