// Every app's file is complete, and Indian contacts are refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_PRODUCTS, RADAR_DEFAULTS } from '../src/lib/products.mjs';
import { score } from '../src/lib/score.mjs';
import { emailProblem } from '../src/lib/clean.mjs';
import { fiveActions } from '../src/lib/five.mjs';

test('all 11 apps have everything the writer and the screens need', () => {
  assert.equal(new Set(SEED_PRODUCTS.map(p => p.id)).size, 11);
  for (const p of SEED_PRODUCTS) {
    for (const k of ['name', 'site', 'price', 'buyer', 'pains', 'proof', 'offer', 'never_say']) assert.ok(typeof p[k] === 'string' && p[k].trim(), `${p.id} ${k}`);
    assert.match(p.site, /^https:\/\//); assert.ok(p.angles.length && p.segments.length, p.id);
    assert.ok(p.segments.every(s => s.id && s.name && s.ask.endsWith('?') && s.landing), p.id);
    const r = p.rules; assert.ok([r.gaps, r.words, r.links].every(a => a.length === r.steps), `${p.id} rules`);
    assert.ok(RADAR_DEFAULTS[p.id].keywords.length >= 5, p.id);
    assert.doesNotMatch(JSON.stringify(p), /—|undefined|\bNaN\b/, p.id);
  }
  assert.equal(SEED_PRODUCTS.find(p => p.id === 'canvascub').paused, true, 'no emails to a temporary address');
});

test('the right kind of place scores high enough to be written to', () => {
  const by = Object.fromEntries(SEED_PRODUCTS.map(p => [p.id, p]));
  const at = (id, name, category, extra = {}) => score({ name, category, site_text: 'x', signals: {}, extra: { generic_email: true, ...extra } }, by[id]).score;
  assert.ok(at('dispatch911', 'Elgin Community College', 'Community college') >= by.dispatch911.rules.min_score);
  assert.ok(at('afoqt', 'AFROTC Detachment 165', 'Military') >= by.afoqt.rules.min_score);
  assert.ok(at('balanceextract', 'Blue Oak Bookkeeping', 'Bookkeeping service') >= by.balanceextract.rules.min_score);
  assert.ok(at('balanceextract', 'Joe\'s Tacos', 'Restaurant') < by.balanceextract.rules.min_score);
});

test('Indian contacts are never added', async () => {
  const row = contact => ({ offer: 'PDFMacro', name: 'A', contact, subject: 's', body: 'b' });
  const r = await fiveActions['five.add']({ rows: ['+91 98765 43210', 'ravi@example.co.in', 'https://shop.example.in/contact'].map(row) });
  assert.equal(r.added, 0); assert.equal(r.problems.filter(p => /Indian/.test(p)).length, 3);
  assert.match(emailProblem('info@firm.in', 'https://firm.in', true), /Indian/);
  assert.equal(emailProblem('info@indianola.edu', 'https://indianola.edu', true), '');
});
