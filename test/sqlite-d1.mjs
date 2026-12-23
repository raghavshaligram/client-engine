// A stand-in for Cloudflare D1 on Node's built-in SQLite, so the tests run real SQL.
import { DatabaseSync } from 'node:sqlite';
export function sqliteD1() {
  const raw = new DatabaseSync(':memory:'); raw.exec('pragma foreign_keys = on');
  const prepare = sql => { let args = []; const st = {
    bind(...a) { if (a.length > 100) throw new Error('D1 allows 100 parameters'); args = a; return st; },
    async all() { return { results: raw.prepare(sql).all(...args).map(r => ({ ...r })) }; } }; return st; };
  return { raw, prepare, batch: list => Promise.all(list.map(s => s.all())) };
}
