// The mail conversation itself: SMTP to send, IMAP to look for replies. No storage here.
// Used directly by the Worker (Zoho) and by the small relay (Hostinger), so it must run on Workers and on plain Node.
const fail = (m, status = 400) => Object.assign(new Error(m), { status });
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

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
  let c; try { c = await net.open(host, port); } catch { throw fail('Could not reach the mail server ' + host, 502); }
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

export async function smtp(m, to, mime) {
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
export async function imap(m, items) {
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
