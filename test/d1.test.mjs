// The new database gives the same answers as the old one, then the Daily five and the off switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlite-d1.mjs';
import { fakeDb, fakeOpenAI, installFetch } from './fakes.mjs';
Object.assign(process.env, { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_SERVICE_KEY: 'svc', APP_KEY: 'a-long-enough-test-key', OPENAI_API_KEY: 'sk' });
installFetch({ db: fakeDb(), ai: fakeOpenAI() });
const { db, useD1 } = await import('../src/lib/db.mjs');
const { d1Driver } = await import('../src/lib/d1.mjs');
const { actions: A } = await import('../src/lib/actions.mjs');
const F = await import('../src/lib/five.mjs');
const { runJob } = await import('../src/jobs.mjs');
const { default: worker } = await import('../src/worker.mjs');

test('D1 answers every kind of query the way the old database did', async () => {
  const d1 = d1Driver(sqliteD1()), old = db;
  const both = async (what, fn) => {
    const strip = rows => JSON.parse(JSON.stringify(rows, (k, v) => (['created_at', 'updated_at'].includes(k) || v === null ? undefined : v)));
    const [a, b] = [strip(await fn(old) ?? 0), strip(await fn(d1) ?? 0)];
    assert.deepEqual(b, a, what);
  };
  const id = n => `00000000-0000-4000-8000-00000000000${n}`;
  await both('insert', d => d.insert('products', [{ id: 'p', name: 'P', angles: [{ id: 'a' }], rules: { steps: 2, on: true } }]).then(r => r.map(x => [x.id, x.angles, x.rules, x.paused])));
  const people = [1, 2, 3, 4].map(n => ({ id: id(n), product_id: 'p', email: `u${n}@x.com`, name: `It's "${n}"`, score: n % 3, status: n > 2 ? 'scanned' : 'new', extra: { n, tags: ['a', 'b'] }, last_sent_at: n === 2 ? null : `2026-10-0${n}T10:00:00.000Z` }));
  await both('insert many', d => d.insertIgnore('prospects', people, 'product_id,email').then(r => r.length));
  await both('duplicates skipped', d => d.insertIgnore('prospects', [{ ...people[0], id: id(9) }], 'product_id,email'));
  await both('upsert keeps the rest', async d => { await d.upsert('prospects', [{ id: id(1), product_id: 'p', email: 'u1@x.com', score: 7, score_why: 'w' }], 'id'); const r = await d.one('prospects', { id: id(1) }); return [r.score, r.score_why, r.name, r.extra, r.status]; });
  const pick = r => r.map(x => x.email);
  for (const [what, opts] of Object.entries({
    in: { filters: { status: ['in', ['new', 'scanned']] }, order: 'score.desc,email.asc' }, lte: { filters: { last_sent_at: ['lte', '2026-10-03T10:00:00.000Z'] }, order: 'email' },
    gte: { filters: { score: ['gte', 1] }, order: 'email.desc' }, null: { filters: { last_sent_at: null } }, notnull: { filters: { last_sent_at: ['not.is', null] }, order: 'email' },
    neq: { filters: { status: ['neq', 'new'] }, order: 'email' }, page: { order: 'email', limit: 2, offset: 1 }, nullsUp: { order: 'last_sent_at.asc' }, nullsDown: { order: 'last_sent_at.desc' },
    nullsFirst: { order: 'last_sent_at.asc.nullsfirst' }, skipUndefined: { filters: { status: undefined }, order: 'email' }, emptyIn: { filters: { status: ['in', []] } },
  })) await both(what, d => d.select('prospects', opts).then(pick));
  await both('count', d => d.count('prospects', { status: 'scanned' }));
  await both('update', d => d.update('prospects', { id: ['in', [id(3), id(4)]] }, { self_managed: true, signals: { chat: false }, name: null }).then(r => r.map(x => [x.self_managed, x.signals, x.name])));
  await both('booleans', async d => { await d.insert('messages', [{ prospect_id: id(1), product_id: 'p', step: 1, edited: true }, { prospect_id: id(1), product_id: 'p', step: 2 }]); return (await d.select('messages', { filters: { edited: false } })).map(m => [m.step, m.edited, m.auto_approved ?? false]); });
  await both('settings hold any value', async d => { for (const v of [true, 'x', [1, { a: null }], { deep: [1] }]) await d.upsert('settings', [{ key: 'k', value: v }], 'key'); return (await d.one('settings', { key: 'k' })).value; });
  await both('delete', async d => { await d.remove('prospects', { id: id(2) }); return d.count('prospects', {}); });
  assert.equal((await d1.select('prospects', { filters: { email: ['in', Array.from({ length: 900 }, (_, i) => `u${i}@x.com`)] } })).length, 3, 'long lists fit in one query');
  await assert.rejects(d1.select('prospects', { filters: { 'x"; drop': 1 } }), /Bad column/);
});

const MON = Date.parse('2027-01-04T06:00:00Z'); // 11:30 am in India
const person = (n, x = {}) => ({ offer: 'Dispatcher colleges', name: 'College ' + n, contact: `Dean${n}@college.edu`, subject: 'Practice test', message: 'Hello there', ...x });

test('daily five: checks the list, hands out five on weekdays, counts answers', async () => {
  useD1(sqliteD1());
  const add = await A['five.add']({ rows: [...Array.from({ length: 7 }, (_, n) => person(n)), person(0), person(8, { contact: 'not an address' }), person(9, { message: 'Hi [name]' }), person(10, { send_from: '2027-01-11' }), person(11, { contact: '+91 98765 43210', subject: '' })] });
  assert.equal(add.added, 9); assert.equal(add.problems.length, 3, add.problems.join());
  assert.equal((await A['five.add']({ rows: [person(1)] })).added, 0, 'nobody twice');
  let l = await F.fiveActions['five.list']({}, MON);
  assert.equal(l.today.length, 5); assert.equal(l.today[0].contact, 'dean0@college.edu');
  assert.ok(!l.today.some(r => r.send_from), 'later people wait');
  assert.equal((await F.fiveActions['five.list']({}, MON - 86_400_000)).today.length, 0, 'nothing on a Sunday');
  assert.equal((await F.fiveActions['five.list']({}, Date.parse('2027-01-03T19:00:00Z'))).day, '2027-01-04', 'the day turns at midnight in India');
  await assert.rejects(A['five.mark']({ id: l.today[0].id, what: 'yes' }), /sent first/);
  const setSent = (id, at) => db.update('outreach', { id }, { status: 'sent', sent_at: new Date(at).toISOString() });
  for (const r of l.today.slice(0, 3)) await setSent(r.id, MON);
  l = await F.fiveActions['five.list']({}, MON + 3600_000);
  assert.equal(l.sentToday, 3); assert.equal(l.today.length, 2);
  await A['five.mark']({ id: l.open[0].id, what: 'yes' }); await A['five.mark']({ id: l.open[1].id, what: 'stop' });
  l = await F.fiveActions['five.list']({}, MON + 8 * 86_400_000);
  assert.deepEqual(l.all, [{ offer: 'Dispatcher colleges', sent: 3, replied: 2, yes: 1, change: false }]);
  assert.deepEqual(l.week, [], 'last week is not this week'); assert.equal(l.followUp.length, 1);
  await A['five.mark']({ id: l.followUp[0].id, what: 'followed' });
  assert.equal((await F.fiveActions['five.list']({}, MON + 8 * 86_400_000)).followUp.length, 0, 'one reminder only');
  const stopped = (await db.select('suppression'))[0].email; await db.remove('outreach', { contact: stopped });
  assert.match((await A['five.add']({ rows: [person(1, { contact: stopped })] })).problems[0], /asked not to be contacted/);
  assert.equal(F.numbers(Array.from({ length: 30 }, () => ({ offer: 'x', sent_at: '2027', status: 'sent' })))[0].change, true);
});

test('nothing runs on a schedule until you switch it on', async () => {
  useD1(sqliteD1());
  assert.deepEqual(await runJob('*/10 * * * *'), ['automatic work is off']);
  await A['automation.set']({ on: true });
  assert.notDeepEqual(await runJob('*/10 * * * *'), ['automatic work is off']);
  assert.equal((await A['automation.get']()).warmup, false);
});

test('the Worker refuses a missing or short password, and serves the screens', async () => {
  const env = { DB: sqliteD1(), APP_KEY: 'a-long-enough-test-key', ASSETS: { fetch: () => new Response('page') } };
  const ask = (key, e = env) => worker.fetch(new Request('https://x/api', { method: 'POST', headers: { 'x-app-key': key }, body: '{"action":"five.list"}' }), e);
  assert.equal((await ask('wrong')).status, 401); assert.equal((await ask('a-long-enough-test-key')).status, 200);
  assert.match((await (await ask('short', { ...env, APP_KEY: 'short' })).json()).error, /too short/);
  assert.equal(await (await worker.fetch(new Request('https://x/'), env)).text(), 'page');
});
