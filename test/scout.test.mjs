// Leads added from outside the app land in Prospects, once, and only US business addresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb, fakeOpenAI, installFetch } from './fakes.mjs';
Object.assign(process.env, { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_SERVICE_KEY: 'svc', APP_KEY: 'k', ALLOW_PRIVATE: '1' });
const db = fakeDb(); installFetch({ db, ai: fakeOpenAI() });
const { default: scout } = await import('../src/lib/scout.mjs');
const call = async (b, key = 'k') => { const r = await scout(new Request('http://x/lsapi', { method: 'POST', headers: { 'x-app-key': key }, body: JSON.stringify(b) })); return { status: r.status, ...(await r.json()) }; };
const lead = (o = {}) => ({ app: 'PDFMacro', name: 'Smith Family Law (Denver, CO)', contact: 'office@smithlaw.example.com', url: 'https://smithlaw.example.com/contact', subject: 'Redacting filings', body: 'Hello,\n\nWe made PDFMacro.\n\nNatalio Pabon', ...o });

test('the list is saved, read back, and guarded against two devices overwriting each other', async () => {
  assert.equal((await call({ action: 'state.get' }, 'wrong')).status, 401);
  assert.equal((await call({ action: 'leads.add', rows: [lead()] })).status, 400, 'no list yet');
  const big = JSON.stringify({ projects: [{ id: 'p1', name: 'PDFMacro', domain: 'pdfmacro.com', keywords: [] }], prospects: [], pad: 'x'.repeat(1_600_000) });
  assert.equal((await call({ action: 'state.put', state: big, baseRev: 0 })).rev, 1);
  assert.equal((await call({ action: 'state.put', state: big, baseRev: 0 })).conflict, true);
  const got = await call({ action: 'state.get' });
  assert.equal(got.rev, 1); assert.equal(got.state, big, 'long lists survive being stored in parts');
});

test('leads are added once; bad ones are refused with the reason', async () => {
  db.T.suppression.push({ email: 'stop@firm.example.com' });
  const r = await call({ action: 'leads.add', rows: [lead(), lead(), lead({ contact: 'a@firm.co.in', name: 'Indian firm' }), lead({ contact: 'stop@firm.example.com', name: 'Stopped' }),
    lead({ contact: 'b@other.example.com', name: 'Blank', body: 'Hi [name]' }), lead({ contact: 'c@third.example.com', app: 'Nope', name: 'Wrong app' }), lead({ contact: 'other@smithlaw.example.com', name: 'Same firm' })] });
  assert.equal(r.added, 1);
  assert.deepEqual(r.problems.map(x => x.split(': ')[1]), ['already in the list', 'Indian address, and the rule is US only', 'asked not to be contacted', 'the message has an unfilled blank or a long dash', 'no app with that name', 'that organisation is already in the list for this app']);
  const S = JSON.parse((await call({ action: 'state.get' })).state);
  assert.equal(S.prospects.length, 1); assert.equal(S.prospects[0].draft.to, 'office@smithlaw.example.com'); assert.equal(S.prospects[0].status, 'new');
  const have = await call({ action: 'leads.have' });
  assert.deepEqual(have.apps[0].emails, ['office@smithlaw.example.com']); assert.equal(have.apps[0].notContacted, 1);
});
