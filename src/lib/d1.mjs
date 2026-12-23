// The same small database API db.mjs offers, on Cloudflare D1.
import { TABLES, SCHEMA } from './schema.mjs';

const ident = s => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error('Bad column: ' + s); return `"${s}"`; };
const meta = t => { if (!TABLES[t]) throw new Error('Unknown table: ' + t); return TABLES[t]; };

export function d1Driver(d1) {
  // Create the tables once. "if not exists" makes running it again harmless.
  let ready;
  const init = () => (ready ||= d1.batch(SCHEMA.map(s => d1.prepare(s))).catch(e => { ready = null; throw e; }));

  async function run(sql, params, what) {
    await init();
    try { return (await d1.prepare(sql).bind(...params).all()).results || []; }
    catch (e) { throw new Error(`Database ${what}: ${String(e.message).replace(/^D1_ERROR:\s*/, '')}`); }
  }

  const store = (t, col, v) => {
    if (v === undefined) return null;
    if (meta(t).json.includes(col)) return JSON.stringify(v);
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.toISOString();
    if (v !== null && typeof v === 'object') return JSON.stringify(v);
    return v;
  };
  const load = (t, row) => {
    const m = meta(t), out = { ...row };
    for (const c of m.json) if (typeof out[c] === 'string') out[c] = JSON.parse(out[c]);
    for (const c of m.bool) if (out[c] != null) out[c] = !!out[c];
    return out;
  };

  const OPS = { lt: '<', lte: '<=', gt: '>', gte: '>=', neq: '<>', eq: '=' };
  function where(t, filters = {}) {
    const parts = [], params = [];
    for (const [col, v] of Object.entries(filters)) {
      if (v === undefined) continue;
      const c = ident(col);
      if (v === null) parts.push(`${c} is null`);
      else if (Array.isArray(v)) {
        const [op, val] = v;
        // One JSON parameter however long the list is: D1 allows 100 parameters per query.
        if (op === 'in') { parts.push(`${c} in (select value from json_each(?))`); params.push(JSON.stringify(val.map(x => store(t, col, x)))); }
        else if (op === 'is' || op === 'not.is') {
          const not = op === 'not.is' ? 'not ' : '';
          if (val === null) parts.push(`${c} is ${not}null`);
          else { parts.push(`${c} is ${not}?`); params.push(store(t, col, val)); }
        }
        else if (OPS[op]) { parts.push(`${c} ${OPS[op]} ?`); params.push(store(t, col, val)); }
        else throw new Error('Unknown filter: ' + op);
      } else { parts.push(`${c} = ?`); params.push(store(t, col, v)); }
    }
    return { sql: parts.length ? ' where ' + parts.join(' and ') : '', params };
  }

  const cols = s => (!s || s === '*' ? '*' : s.split(',').map(x => ident(x.trim())).join(', '));
  // Empty dates sort last going up and first going down, as they did in Postgres.
  const orderBy = o => !o ? '' : ' order by ' + o.split(',').map(x => {
    const [c, dir, nulls] = x.trim().split('.');
    const desc = dir === 'desc', first = nulls ? nulls === 'nullsfirst' : desc;
    return `${ident(c)} ${desc ? 'desc' : 'asc'} nulls ${first ? 'first' : 'last'}`;
  }).join(', ');

  async function select(t, { select: s, filters, order, limit, offset } = {}) {
    meta(t);
    const w = where(t, filters);
    const page = limit || offset ? ` limit ${Number(limit) || -1}${offset ? ` offset ${Number(offset)}` : ''}` : '';
    return (await run(`select ${cols(s)} from ${ident(t)}${w.sql}${orderBy(order)}${page}`, w.params, `reading ${t}`)).map(r => load(t, r));
  }

  // All rows travel as one JSON parameter, so an import of 500 people is a single query.
  async function insert(t, rows, conflict = '', onConflict) {
    const m = meta(t), list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return [];
    const given = [...new Set(list.flatMap(Object.keys))].filter(k => list.some(r => r[k] !== undefined));
    const all = [...new Set([...given, ...Object.keys(m.defaults)])];
    const data = list.map(r => Object.fromEntries(all.map(c => [c, store(t, c, r[c] === undefined ? m.defaults[c]?.() : r[c])])));
    let clash = '';
    if (conflict) {
      const target = onConflict.split(',').map(ident).join(', ');
      const set = given.filter(c => !onConflict.split(',').includes(c)).map(c => `${ident(c)} = excluded.${ident(c)}`).join(', ');
      clash = ` on conflict (${target}) do ${conflict === 'merge' && set ? 'update set ' + set : 'nothing'}`;
    }
    const pick = all.map(c => { ident(c); return `json_extract(value, '$.${c}')`; }).join(', ');
    const sql = `insert into ${ident(t)} (${all.map(ident).join(', ')}) select ${pick} from json_each(?) where true${clash} returning *`;
    return (await run(sql, [JSON.stringify(data)], `saving ${t}`)).map(r => load(t, r));
  }

  return {
    select,
    one: async (t, filters) => (await select(t, { filters, limit: 1 }))[0] || null,
    insert: (t, rows) => insert(t, rows),
    insertIgnore: (t, rows, on) => insert(t, rows, 'ignore', on),
    upsert: (t, rows, on) => insert(t, rows, 'merge', on),
    update: async (t, filters, patch) => {
      const set = Object.entries(patch).filter(([, v]) => v !== undefined), w = where(t, filters);
      if (!set.length) return select(t, { filters });
      const sql = `update ${ident(t)} set ${set.map(([c]) => `${ident(c)} = ?`).join(', ')}${w.sql} returning *`;
      return (await run(sql, [...set.map(([c, v]) => store(t, c, v)), ...w.params], `updating ${t}`)).map(r => load(t, r));
    },
    remove: async (t, filters) => { const w = where(t, filters); await run(`delete from ${ident(t)}${w.sql}`, w.params, `deleting from ${t}`); return null; },
    count: async (t, filters) => { const w = where(t, filters); return (await run(`select count(*) as n from ${ident(t)}${w.sql}`, w.params, `counting ${t}`))[0].n; },
  };
}
