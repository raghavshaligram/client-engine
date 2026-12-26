// Hostinger and Zoho mailboxes: sign-in is checked before saving, the password never comes back, and sending is strict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb, fakeOpenAI, installFetch } from './fakes.mjs';
Object.assign(process.env, { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_SERVICE_KEY: 'svc', APP_KEY: 'k', ALLOW_PRIVATE: '1' });
const db = fakeDb(); installFetch({ db, ai: fakeOpenAI() });
const { default: scout } = await import('../src/lib/scout.mjs');
const { net } = await import('../src/lib/mailbox.mjs');
// Hostinger goes through the relay; here the relay is called in-process instead of over the internet.
const { handle } = await import('../relay/handler.mjs');
const RK = 'relay-key-relay-key-relay-key'; Object.assign(process.env, { RELAY_URL: 'http://relay.test/api/mail', RELAY_KEY: RK });
const baseFetch = globalThis.fetch; const relayCalls = [];
globalThis.fetch = (u, o) => String(u).startsWith('http://relay.test') ? (relayCalls.push(JSON.parse(o.body).op), handle(new Request(u, o), { RELAY_KEY: RK })) : baseFetch(u, o);
const call = async (b) => { const r = await scout(new Request('http://x/lsapi', { method: 'POST', headers: { 'x-app-key': 'k' }, body: JSON.stringify(b) })); return { status: r.status, ...(await r.json()) }; };

// A tiny mail server that speaks just enough SMTP and IMAP, and records what it was told.
const seen = { smtp: [], imap: [], data: '' }; const PASS = 'right horse';
net.open = async (host, port) => {
  const out = []; let wake = null, inData = false, step = 0;
  const say = (t) => { out.push(t + '\r\n'); wake?.(); };
  const b = (s) => Buffer.from(s, 'base64').toString();
  if (port === 465) say('220 hi'); else say('* OK ready');
  return { close() {}, async read() { while (!out.length) await new Promise((ok) => { wake = ok; }); return out.shift(); },
    async write(t) {
      if (port === 465) {
        if (inData) { seen.data += t; if (/\r\n\.\r\n$/.test(seen.data)) { inData = false; say('250 queued'); } return; }
        const l = t.trim(); seen.smtp.push(host + ' ' + l.slice(0, 60));
        if (/^EHLO/.test(l)) { say('250-hello'); say('250 AUTH LOGIN'); } else if (l === 'AUTH LOGIN') { step = 1; say('334 user'); }
        else if (step === 1) { step = 2; say('334 pass'); } else if (step === 2) { step = 0; say(b(l) === PASS ? '235 ok' : '535 bad'); }
        else if (/^MAIL FROM/.test(l)) say('250 ok'); else if (/^RCPT TO:<gone@/.test(l)) say('550 no such user'); else if (/^RCPT/.test(l)) say('250 ok');
        else if (l === 'DATA') { inData = true; seen.data = ''; say('354 go'); }
      } else {
        const [tag, ...rest] = t.trim().split(' '), c = rest.join(' '); seen.imap.push(c.replace(PASS, '***'));
        if (/^LOGIN/.test(c)) say(c.includes(PASS) ? tag + ' OK in' : tag + ' NO bad'); else if (/^SELECT/.test(c)) { say('* 3 EXISTS'); say(tag + ' OK'); }
        else if (/^SEARCH/.test(c)) { say(/FROM "yes@/.test(c) ? '* SEARCH 2 3' : /mailer-daemon.*"dead@/.test(c) ? '* SEARCH 1' : '* SEARCH'); say(tag + ' OK'); }
      }
    } };
};
const mime = (from, extra = '') => Buffer.from(`From: "Natalio" <${from}>\r\nTo: x@y.com\r\nSubject: Hi\r\n${extra}MIME-Version: 1.0\r\n\r\n.starts with a dot\r\nRegards, and thank you for reading this far.\r\n`).toString('base64url');

test('a mailbox is saved only if it can sign in, and its password is never returned', async () => {
  const bad = await call({ action: 'mailbox.save', email: 'hello@harvestmath.com', name: 'Raghav', provider: 'hostinger', password: 'wrong' });
  assert.equal(bad.status, 502); assert.match(bad.error, /did not accept that password/);
  assert.equal((await call({ action: 'mailbox.save', email: 'hello@harvestmath.com', name: 'Raghav', provider: 'gmail', password: PASS })).status, 400);
  const ok = await call({ action: 'mailbox.save', email: 'Hello@HarvestMath.com', name: 'Raghav', provider: 'hostinger', password: PASS });
  assert.equal(ok.saved.email, 'hello@harvestmath.com'); assert.equal(ok.reading, true);
  assert.ok(seen.smtp.some(l => l.startsWith('smtp.hostinger.com EHLO')));
  const list = await call({ action: 'mailbox.list' });
  assert.deepEqual(list.mailboxes, [{ email: 'hello@harvestmath.com', name: 'Raghav', provider: 'hostinger', label: 'Hostinger' }]);
  assert.ok(!JSON.stringify(list).includes(PASS) && !JSON.stringify(db.T.settings).includes(PASS), 'stored encrypted');
});

test('sending goes out as that mailbox only, to one US address, and never to someone who said no', async () => {
  const send = (o) => call({ action: 'mailbox.send', email: 'hello@harvestmath.com', to: 'club@garden.example.com', raw: mime('hello@harvestmath.com'), ...o });
  assert.equal((await send()).sent, true);
  assert.match(seen.data, /\r\n\.\.starts with a dot\r\n/); assert.match(seen.data, /\r\n\.\r\n$/);
  assert.match((await send({ raw: mime('someone@else.com') })).error, /must be sent from/);
  assert.match((await send({ raw: mime('hello@harvestmath.com', 'Bcc: a@b.com\r\n') })).error, /One person/);
  assert.match((await send({ to: 'a@firm.co.in' })).error, /US only/);
  assert.match((await send({ to: 'gone@garden.example.com' })).error, /refused that address/);
  db.T.suppression.push({ email: 'club@garden.example.com' });
  assert.match((await send()).error, /not to be contacted/);
  assert.match((await call({ action: 'mailbox.send', email: 'other@x.com', to: 'a@b.com', raw: mime('other@x.com') })).error, /not connected/);
});

test('replies and bounces are found in the inbox; removing a mailbox forgets it', async () => {
  const r = await call({ action: 'mailbox.replies', email: 'hello@harvestmath.com', items: [{ id: 'p1', to: 'yes@club.example.com', since: '2027-01-04T10:00:00Z' }, { id: 'p2', to: 'dead@club.example.com' }, { id: 'p3', to: 'quiet@club.example.com' }] });
  assert.deepEqual(r.replied, ['p1']); assert.deepEqual(r.bounced, ['p2']);
  assert.ok(seen.imap.some(c => c === 'SEARCH SINCE 4-Jan-2027 FROM "yes@club.example.com"'));
  await call({ action: 'mailbox.remove', email: 'hello@harvestmath.com' });
  assert.deepEqual((await call({ action: 'mailbox.list' })).mailboxes, []);
});

test('Hostinger goes through the relay, Zoho goes direct; the relay refuses strangers and other servers', async () => {
  assert.ok(relayCalls.includes('smtp') && relayCalls.includes('imap'));
  const n = relayCalls.length;
  const z = await call({ action: 'mailbox.save', email: 'me@zohoapp.example.com', name: 'Me', provider: 'zoho', password: PASS });
  assert.equal(z.saved.provider, 'zoho'); assert.equal(relayCalls.length, n, 'no relay for Zoho'); assert.ok(seen.smtp.some(l => l.startsWith('smtppro.zoho.com EHLO')));
  const post = (headers, body) => handle(new Request('http://relay.test/api/mail', { method: 'POST', headers, body: JSON.stringify(body) }), { RELAY_KEY: RK });
  const good = { op: 'smtp', smtp: 'smtp.hostinger.com', imap: 'imap.hostinger.com', email: 'a@b.com', pass: PASS };
  assert.equal((await post({ 'x-relay-key': 'wrong' }, good)).status, 401);
  assert.equal((await post({}, good)).status, 401);
  assert.equal((await post({ 'x-relay-key': RK }, { ...good, smtp: 'smtp.gmail.com' })).status, 400);
  assert.equal((await post({ 'x-relay-key': RK }, good)).status, 200);
  assert.equal((await handle(new Request('http://relay.test/api/mail', { method: 'POST', headers: { 'x-relay-key': '' }, body: '{}' }), { RELAY_KEY: '' })).status, 401, 'no key set means closed');
});
