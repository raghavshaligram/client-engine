// LinkScout API: one Cloudflare Function, no npm dependencies.
// Actions: ping, search, scan, broken, verify, ai
// Env: APP_KEY (required), SERPER_API_KEY and/or BRAVE_API_KEY, OPENAI_API_KEY (optional)

import { db } from './db.mjs';
import { mailboxActions } from './mailbox.mjs';

// Ported from LinkScout to run in the Client Engine Worker. No Node dns/net here: addresses are
// checked by pattern, and host names are resolved over DNS-over-HTTPS before any page is fetched.
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const net = { isIPv4: s => V4.test(s) && s.split('.').every(n => +n < 256), isIP: s => (net.isIPv4(s) ? 4 : /^[0-9a-f:.]+$/i.test(s) && s.includes(':') ? 6 : 0) };
async function lookupAll(host) {
  if (process.env.ALLOW_PRIVATE === "1") return [];
  const out = [];
  for (const type of ['A', 'AAAA']) {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw fail("Could not look up " + host);
    for (const a of (await res.json()).Answer || []) if (a.type === 1 || a.type === 28) out.push({ address: a.data });
  }
  if (!out.length) throw fail("No such site: " + host);
  return out;
}

// The whole app state (apps, prospects, templates, outbox, log) is kept in the database so every device sees the same list.
const CHUNK = 700_000;
async function stateGet() {
  const meta = (await db.one('settings', { key: 'scout.meta' }))?.value;
  if (!meta) return { rev: 0, state: null };
  let s = '';
  for (let i = 0; i < meta.n; i++) s += (await db.one('settings', { key: 'scout.state.' + i }))?.value?.s || '';
  return { rev: meta.rev, state: s };
}
async function statePut({ state, baseRev = 0, force }) {
  if (typeof state !== 'string' || state.length < 2 || state.length > 12_000_000) throw fail('Nothing to save, or too much to save');
  const meta = (await db.one('settings', { key: 'scout.meta' }))?.value || { rev: 0, n: 0 };
  if (!force && meta.rev !== baseRev) return { conflict: true, rev: meta.rev };
  const at = new Date().toISOString(), rows = [];
  for (let i = 0; i * CHUNK < state.length; i++) rows.push({ key: 'scout.state.' + i, value: { s: state.slice(i * CHUNK, (i + 1) * CHUNK) }, updated_at: at });
  for (const row of rows) await db.upsert('settings', [row], 'key');
  const rev = meta.rev + 1;
  await db.upsert('settings', [{ key: 'scout.meta', value: { rev, n: rows.length, at }, updated_at: at }], 'key');
  return { rev };
}
// Leads found outside the app (by the scheduled search) are added here, straight into Prospects.
const EMAIL = /^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i;
async function leadsHave() {
  const { state } = await stateGet();
  if (!state) throw fail('Open Client Engine once first, so the list exists.');
  const S = JSON.parse(state);
  return { apps: S.projects.map((p) => { const mine = S.prospects.filter((x) => x.projectId === p.id);
    return { app: p.name, site: p.domain, description: p.description, offer: p.pitch || '', keywords: p.keywords, notContacted: mine.filter((x) => x.status === 'new').length, total: mine.length,
      domains: [...new Set(mine.map((x) => x.domain))], emails: mine.map((x) => x.draft?.to).filter(Boolean) }; }) };
}
async function leadsAdd({ rows }) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 40) throw fail('Send between 1 and 40 leads');
  const { state, rev } = await stateGet();
  if (!state) throw fail('Open Client Engine once first, so the list exists.');
  const S = JSON.parse(state), problems = [], at = new Date().toISOString(), text = (v, n) => String(v ?? '').trim().slice(0, n);
  const stopped = new Set((await db.select('suppression', { select: 'email' })).map((x) => x.email));
  let added = 0;
  for (const row of rows) {
    const x = { app: text(row.app, 60), name: text(row.name, 140), contact: text(row.contact, 200).toLowerCase(), url: text(row.url, 400), subject: text(row.subject, 150), body: text(row.body, 4000), note: text(row.note, 600) };
    const pr = S.projects.find((p) => p.name === x.app), dom = x.contact.split('@')[1] || '';
    const bad = !pr ? 'no app with that name' : !x.name ? 'no name' : !EMAIL.test(x.contact) ? 'contact must be an email address'
      : /\.in$/.test(dom) ? 'Indian address, and the rule is US only' : !x.subject || !x.body ? 'subject and message are both needed'
      : /\{\{|\}\}|\[[^\]]*\]|\bTODO\b|[\u2013\u2014]/.test(x.subject + x.body) ? 'the message has an unfilled blank or a long dash'
      : stopped.has(x.contact) ? 'asked not to be contacted'
      : S.prospects.some((p) => (p.draft?.to || '').toLowerCase() === x.contact) ? 'already in the list'
      : S.prospects.some((p) => p.projectId === pr.id && p.domain === dom) ? 'that organisation is already in the list for this app' : '';
    if (bad) { problems.push(`${x.name || x.contact}: ${bad}`); continue; }
    let url = 'https://' + dom + '/'; try { const u = new URL(x.url); if (/^https?:$/.test(u.protocol)) url = u.href; } catch {}
    S.prospects.push({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 12), projectId: pr.id, domain: dom, url, title: x.name, snippet: '', type: 'manual', queries: [], foundAt: at, status: 'new', scan: null, scanState: 'pending',
      notes: x.note, log: [{ at, text: 'Added by the scheduled lead search' }], followUpAt: null, draft: { to: x.contact, subject: x.subject, body: x.body, edited: true }, exchange: {}, won: {}, tier: 'unscanned' });
    added++;
  }
  if (added) { const out = await statePut({ state: JSON.stringify(S), baseRev: rev }); if (out.conflict) throw fail('The list changed while saving. Try again.', 409); }
  return { added, problems };
}

// The emails already written in the old Emails list, so they can be carried over once.
async function fiveExport() {
  const rows = await db.select('outreach', { order: 'created_at.asc' });
  return { rows, footer: (await db.one('settings', { key: 'five.footer' }))?.value || '' };
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36 ClientEngine/1.0";
const MAX_BYTES = 1_500_000;

/* ------------------------------------------------------------------ */
/* entry                                                              */
/* ------------------------------------------------------------------ */

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const appKey = process.env.APP_KEY;
  if (!appKey) return json({ error: "Server is missing settings: APP_KEY is not set in Cloudflare." }, 500);
  if ((req.headers.get("x-app-key") || "").trim() !== appKey.trim())
    return json({ error: "Wrong app key. Paste the same APP_KEY you set in Cloudflare into Settings." }, 401);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad request body" }, 400);
  }

  try {
    switch (body.action) {
      case "ping":
        return json({
          ok: true,
          has: {
            serper: !!process.env.SERPER_API_KEY,
            brave: !!process.env.BRAVE_API_KEY,
            openai: !!process.env.OPENAI_API_KEY,
          },
        });
      case "state.get":
        return json(await stateGet());
      case "state.put":
        return json(await statePut(body));
      case "mailbox.list": case "mailbox.save": case "mailbox.remove": case "mailbox.send": case "mailbox.replies":
        return json(await mailboxActions[body.action](body));
      case "leads.have":
        return json(await leadsHave());
      case "leads.add":
        return json(await leadsAdd(body));
      case "five.export":
        return json(await fiveExport());
      case "search":
        return json(await doSearch(body));
      case "scan":
        return json(await doScan(body));
      case "broken":
        return json(await doBroken(body));
      case "verify":
        return json(await doVerify(body));
      case "ai":
        return json(await doAI(body));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: e.publicMessage || e.message || String(e) }, e.status || 500);
  }
};


function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function fail(msg, status = 400) {
  const e = new Error(msg);
  e.publicMessage = msg;
  e.status = status;
  return e;
}

/* ------------------------------------------------------------------ */
/* search                                                             */
/* ------------------------------------------------------------------ */

// United States only, never India: the owner's rule for every app.
async function doSearch(body) {
  const out = await searchAny({ ...body, gl: "us" });
  out.results = out.results.filter((x) => { try { return !/\.in$/i.test(new URL(x.url).hostname); } catch { return false; } });
  return out;
}
async function searchAny({ q, provider, num = 10, gl = "us", page = 1 }) {
  if (!q || typeof q !== "string") throw fail("Missing query");
  num = Math.max(1, Math.min(20, Number(num) || 10));
  if (!process.env.SERPER_API_KEY && !process.env.BRAVE_API_KEY)
    throw fail("No search key set. Add SERPER_API_KEY (or BRAVE_API_KEY) in Cloudflare.");
  const want = provider === "brave" && process.env.BRAVE_API_KEY ? "brave"
    : provider === "serper" && process.env.SERPER_API_KEY ? "serper"
    : process.env.SERPER_API_KEY ? "serper" : "brave";

  if (want === "serper") {
    const key = process.env.SERPER_API_KEY;
    if (!key) throw fail("SERPER_API_KEY is not set in Cloudflare. Add it or switch provider to Brave in Settings.");
    const r = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify({ q, num, gl, page }),
      signal: AbortSignal.timeout(9000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw fail("Serper error: " + (data.message || r.status), 502);
    return {
      provider: "serper",
      results: (data.organic || []).map((o) => ({ title: o.title || "", url: o.link, snippet: o.snippet || "" })),
    };
  }

  if (want === "brave") {
    const key = process.env.BRAVE_API_KEY;
    if (!key) throw fail("BRAVE_API_KEY is not set in Cloudflare. Add it or switch provider to Serper in Settings.");
    const u = new URL("https://api.search.brave.com/res/v1/web/search");
    u.searchParams.set("q", q);
    u.searchParams.set("count", String(num));
    u.searchParams.set("offset", String(Math.max(0, page - 1)));
    if (gl) u.searchParams.set("country", gl.toUpperCase());
    const r = await fetch(u, {
      headers: { "X-Subscription-Token": key, Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw fail("Brave error: " + (data?.error?.detail || r.status), 502);
    return {
      provider: "brave",
      results: (data.web?.results || []).map((o) => ({
        title: stripTags(o.title || ""),
        url: o.url,
        snippet: stripTags(o.description || ""),
      })),
    };
  }
  throw fail("Unknown search provider");
}

/* ------------------------------------------------------------------ */
/* safe fetching                                                      */
/* ------------------------------------------------------------------ */

function isPrivateIp(ip) {
  if (process.env.ALLOW_PRIVATE === "1") return false; // local testing only
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb")) return true;
  const m = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (m) return isPrivateIp(m[1]);
  return false;
}

async function assertPublic(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw fail("Invalid URL: " + url);
  }
  if (!/^https?:$/.test(u.protocol)) throw fail("Only http and https URLs are allowed");
  if (u.port && !["80", "443"].includes(u.port) && process.env.ALLOW_PRIVATE !== "1") throw fail("Port not allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" && process.env.ALLOW_PRIVATE !== "1") throw fail("Host not allowed");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookupAll(host);
  for (const a of addrs) if (isPrivateIp(a.address)) throw fail("Host not allowed");
  return u;
}

// Fetch a page with manual redirects (each hop checked), size cap and timeout.
async function getPage(url, { timeout = 5000, method = "GET", maxBytes = MAX_BYTES } = {}) {
  const deadline = Date.now() + timeout;
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(current);
    const left = deadline - Date.now();
    if (left <= 0) throw fail("Timed out");
    const res = await fetch(current, {
      method,
      redirect: "manual",
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.8",
      },
      signal: AbortSignal.timeout(left),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current).href;
      try { await res.body?.cancel(); } catch {}
      continue;
    }
    const ctype = res.headers.get("content-type") || "";
    let html = "";
    if (method === "GET" && res.body && (!ctype || /html|xml|text/i.test(ctype))) {
      const reader = res.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        if (size > maxBytes) {
          try { await reader.cancel(); } catch {}
          break;
        }
      }
      const buf = Buffer.concat(chunks);
      const cs = (ctype.match(/charset=([\w-]+)/i) || [])[1] || "utf-8";
      try {
        html = new TextDecoder(cs).decode(buf);
      } catch {
        html = new TextDecoder("utf-8").decode(buf);
      }
    } else {
      try { await res.body?.cancel(); } catch {}
    }
    return { url: current, status: res.status, ok: res.ok, html, ctype };
  }
  throw fail("Too many redirects");
}

/* ------------------------------------------------------------------ */
/* html helpers                                                       */
/* ------------------------------------------------------------------ */

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'", "#64": "@", "#x40": "@", "#46": ".", "#x2e": "." };
function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? m);
}
function stripTags(s) {
  return decodeEntities(String(s).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
function pageText(html) {
  return stripTags(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
  );
}
function attr(tag, name) {
  const m = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? "") : null;
}
function meta(html, key) {
  const re = /<meta\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const t = m[0];
    const n = (attr(t, "name") || attr(t, "property") || "").toLowerCase();
    if (n === key) return attr(t, "content") || "";
  }
  return "";
}
function titleOf(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripTags(m[1]).slice(0, 200) : "";
}
function links(html, base) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = attr(m[1], "href");
    if (!href) continue;
    if (/^(javascript:|#|data:)/i.test(href)) continue;
    let abs = href;
    if (!/^mailto:|^tel:/i.test(href)) {
      try {
        abs = new URL(href, base).href;
      } catch {
        continue;
      }
    }
    out.push({ href: abs, text: stripTags(m[2]).slice(0, 120), rel: (attr(m[1], "rel") || "").toLowerCase() });
  }
  return out;
}
export function rootDomain(host) {
  host = String(host || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return host;
}
function hostOf(u) {
  try {
    return rootDomain(new URL(u).hostname);
  } catch {
    return "";
  }
}
function sameSite(a, b) {
  a = rootDomain(a);
  b = rootDomain(b);
  return !!a && !!b && (a === b || a.endsWith("." + b) || b.endsWith("." + a));
}

/* ------------------------------------------------------------------ */
/* emails                                                             */
/* ------------------------------------------------------------------ */

function cfDecode(hex) {
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    let s = "";
    for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    return s;
  } catch {
    return "";
  }
}

const JUNK_EMAIL = /(\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?)$)|(@(example|domain|yourdomain|yoursite|mysite|email|test|sentry|sentry-next)\.)|wixpress\.com|sentry\.io|@2x|^(your|name|user|you|someone|username|firstname|john\.?doe|jane\.?doe)@/i;
const ROLE_RANK = [
  [/^(editor|editors|editorial|content|submissions?|guest|contribute|writers?)@/, 1, "editorial"],
  [/^(partner|partners|partnerships|collab|collaborations?|marketing|pr|press|media|outreach|advertis\w*|ads|sponsor\w*|business|biz)@/, 2, "partnerships"],
  [/^(hello|hi|hey|contact|info|team|office|admin|mail|inquiries|enquiries|general)@/, 3, "general"],
  [/^(support|help|care|service|customerservice|billing|sales)@/, 5, "support"],
  [/^(no-?reply|donotreply|privacy|abuse|legal|dmca|security|postmaster|webmaster|gdpr|unsubscribe|jobs|careers|hr)@/, 9, "avoid"],
];

function extractEmails(html, siteHost, source) {
  const found = new Map();
  const add = (raw, how) => {
    let e = String(raw || "").trim().toLowerCase().replace(/^mailto:/, "").split("?")[0].replace(/[.,;:)]+$/, "");
    try { e = decodeURIComponent(e); } catch {}
    if (!/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]+\.[a-z]{2,24}$/.test(e)) return;
    if (JUNK_EMAIL.test(e)) return;
    if (!found.has(e)) found.set(e, { email: e, how, source });
  };

  // mailto links
  for (const m of html.matchAll(/href\s*=\s*["']?mailto:([^"'\s>]+)/gi)) add(decodeEntities(m[1]), "mailto");
  // Cloudflare email protection
  for (const m of html.matchAll(/data-cfemail\s*=\s*["']([0-9a-f]+)["']/gi)) add(cfDecode(m[1]), "cloudflare");
  for (const m of html.matchAll(/email-protection#([0-9a-f]+)/gi)) add(cfDecode(m[1]), "cloudflare");
  // plain text + raw html (json-ld etc.)
  const text = pageText(html);
  const scan = text + " " + html.replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/gi, " ");
  for (const m of decodeEntities(scan).matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi)) add(m[0], "text");
  // obfuscated: name [at] domain [dot] com
  const ob = /([a-z0-9._%+-]{2,40})\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\}|\s+at\s+)\s*([a-z0-9-]{2,40}(?:\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\s+dot\s+)\s*[a-z0-9-]{2,24})+)/gi;
  for (const m of text.matchAll(ob)) {
    const domain = m[2].replace(/\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\s+dot\s+)\s*/gi, ".");
    if (!/\.[a-z]{2,10}$/i.test(domain)) continue;
    add(m[1] + "@" + domain, "obfuscated");
  }

  return [...found.values()].map((x) => {
    const dom = x.email.split("@")[1];
    let rank = 4, kind = "person";
    for (const [re, r, k] of ROLE_RANK) if (re.test(x.email)) { rank = r; kind = k; break; }
    const onSite = sameSite(dom, siteHost);
    return { ...x, kind, rank: rank + (onSite ? 0 : /gmail|outlook|hotmail|yahoo|proton|icloud/.test(dom) ? 0.5 : 2), onSite };
  });
}

/* ------------------------------------------------------------------ */
/* forms                                                              */
/* ------------------------------------------------------------------ */

const FORM_PROVIDERS = [
  [/typeform\.com/i, "Typeform"],
  [/jotform/i, "Jotform"],
  [/docs\.google\.com\/forms|forms\.gle/i, "Google Forms"],
  [/hsforms|hubspot\.com\/.*forms|hbspt\.forms/i, "HubSpot"],
  [/tally\.so/i, "Tally"],
  [/formspree/i, "Formspree"],
  [/wpcf7|contact-form-7/i, "Contact Form 7"],
  [/wpforms/i, "WPForms"],
  [/gform_|gravityforms/i, "Gravity Forms"],
  [/ninja-forms|nf-form/i, "Ninja Forms"],
  [/formstack/i, "Formstack"],
  [/cognitoforms/i, "Cognito Forms"],
  [/forms\.zohopublic|zoho\.com\/forms/i, "Zoho Forms"],
  [/fluentform|ff-el-form/i, "Fluent Forms"],
  [/elementor-form/i, "Elementor"],
  [/wix-forms|wixforms/i, "Wix"],
  [/squarespace.*form|sqs-block-form/i, "Squarespace"],
  [/netlify["'\s]|data-netlify/i, "Cloudflare Forms"],
];

function detectForms(html) {
  const forms = [];
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const open = m[1], inner = m[2];
    const hasTextarea = /<textarea\b/i.test(inner);
    const hasEmail = /type\s*=\s*["']?email|name\s*=\s*["']?[^"'>]*e-?mail/i.test(inner);
    const isSearch = /role\s*=\s*["']?search|type\s*=\s*["']?search|name\s*=\s*["']?(q|s|search)["'\s>]/i.test(open + inner) && !hasTextarea;
    const fields = (inner.match(/<(input|textarea|select)\b/gi) || []).length;
    if (isSearch) continue;
    forms.push({ kind: hasTextarea ? "contact" : hasEmail ? "newsletter" : "other", fields });
  }
  const providers = [...new Set(FORM_PROVIDERS.filter(([re]) => re.test(html)).map(([, n]) => n))];
  const captcha = /recaptcha|hcaptcha|cf-turnstile|challenges\.cloudflare\.com\/turnstile/i.test(html);
  const embedded = /<iframe[^>]+(typeform|jotform|docs\.google\.com\/forms|tally\.so|hsforms|cognitoforms|formstack)/i.test(html);
  const hasContact = forms.some((f) => f.kind === "contact") || embedded;
  return { hasContact, forms: forms.slice(0, 6), providers, captcha, embedded };
}

/* ------------------------------------------------------------------ */
/* scan                                                               */
/* ------------------------------------------------------------------ */

const SUBPAGE_RULES = [
  ["write", /write-?for-?us|writeforus|guest-?post|guest-?blog|contribut|submission|submit-(a-|an-)?(guest|post|article|story)|become-a-(writer|contributor)|pitch-us|write for us|guest post/i],
  ["contact", /\bcontact|get-in-touch|reach-us|get in touch/i],
  ["advertise", /advertis|sponsor|media-kit|work-with-(us|me)|partner-with|partnerships?\b|collaborat/i],
  ["about", /\babout|\bteam\b|masthead|our-editors|editorial-team|who-we-are/i],
];

const SIGNALS = {
  exchange: /link exchange|exchange links|reciprocal link|link swap|link partner|links? partners?|swap links|trade links/i,
  guest: /write for us|guest (post|author|blog|contributor)|contributor guidelines|submission guidelines|submit (a |an |your )?(guest )?(post|article|story)|become a contributor|we accept guest|pitch (us|your)/i,
  sponsored: /sponsored (post|content|article)|paid (post|placement)|advertise with us|advertising opportunities|media kit|rate card|pricing for (posts|links)/i,
  resources: /useful (links|resources|sites)|helpful (links|resources)|recommended (resources|sites|links)|resource (page|list)|link list|blogroll|further reading|external resources/i,
  roundup: /round-?up|best .{0,40}(tools|blogs|sites|apps|calculators|resources)|top \d+ /i,
  directory: /submit (your )?(site|link|listing|business)|add (your )?(site|link|listing)|directory/i,
};

export async function doScan({ url, project = {} }) {
  if (!url) throw fail("Missing url");
  const t0 = Date.now();
  const budget = 8800;
  const startUrl = /^https?:\/\//i.test(url) ? url : "https://" + url;
  const u0 = new URL(startUrl);
  const homeUrl = u0.origin + "/";
  const siteHost = rootDomain(u0.hostname);

  const errors = [];
  const pages = {};

  const [landingR, homeR] = await Promise.allSettled([
    getPage(startUrl, { timeout: 5500 }),
    startUrl.replace(/\/$/, "") === homeUrl.replace(/\/$/, "") ? Promise.resolve(null) : getPage(homeUrl, { timeout: 5500 }),
  ]);
  const landing = landingR.status === "fulfilled" ? landingR.value : null;
  const home = homeR.status === "fulfilled" ? homeR.value || landing : null;
  if (!landing) errors.push("page: " + (landingR.reason?.message || "failed"));
  if (!home && homeR.status === "rejected") errors.push("home: " + (homeR.reason?.message || "failed"));
  if (landing) pages.landing = landing;
  if (home) pages.home = home;

  if (!landing && !home) {
    return { ok: false, url: startUrl, domain: siteHost, error: errors.join("; "), ms: Date.now() - t0 };
  }

  // candidate subpages
  const primary = landing || home;
  const allLinks = [...(landing ? links(landing.html, landing.url) : []), ...(home && home !== landing ? links(home.html, home.url) : [])];
  const internal = allLinks.filter((l) => /^https?:/i.test(l.href) && sameSite(hostOf(l.href), siteHost));
  const picked = {};
  for (const [kind, re] of SUBPAGE_RULES) {
    const hit = internal.find((l) => {
      const path = (() => { try { return new URL(l.href).pathname; } catch { return ""; } })();
      return (re.test(path) || re.test(l.text)) && path.length < 80;
    });
    if (hit) picked[kind] = hit.href.split("#")[0];
  }
  const subs = Object.entries(picked).filter(([, h]) => h !== primary.url && h !== home?.url);
  const hadContactLink = !!picked.contact;
  if (!hadContactLink) subs.push(["contact", u0.origin + "/contact"], ["contact", u0.origin + "/contact-us"]);
  const uniqueSubs = [];
  const seen = new Set();
  for (const s of subs) if (!seen.has(s[1])) { seen.add(s[1]); uniqueSubs.push(s); }

  const left = budget - (Date.now() - t0);
  const subResults = left > 800
    ? await Promise.allSettled(uniqueSubs.slice(0, 6).map(([kind, h]) => getPage(h, { timeout: Math.min(4500, left) }).then((r) => [kind, r])))
    : [];
  for (const r of subResults) {
    if (r.status !== "fulfilled") continue;
    const [kind, page] = r.value;
    if (!page.ok || !page.html) continue;
    if (!pages[kind]) pages[kind] = page;
  }
  if (!hadContactLink && pages.contact) picked.contact = pages.contact.url;

  // emails
  let emails = [];
  for (const [kind, p] of Object.entries(pages)) if (p?.html) emails.push(...extractEmails(p.html, siteHost, kind));
  const byEmail = new Map();
  for (const e of emails) {
    const cur = byEmail.get(e.email);
    if (!cur || e.rank < cur.rank) byEmail.set(e.email, { ...e, sources: [...new Set([...(cur?.sources || []), e.source])] });
    else cur.sources = [...new Set([...(cur.sources || []), e.source])];
  }
  emails = [...byEmail.values()].sort((a, b) => a.rank - b.rank).slice(0, 12).map(({ source, ...e }) => e);

  // forms
  let formInfo = { hasContact: false, providers: [], captcha: false };
  let formUrl = null;
  for (const kind of ["contact", "write", "advertise", "landing", "about", "home"]) {
    const p = pages[kind];
    if (!p?.html) continue;
    const f = detectForms(p.html);
    if (f.hasContact) { formInfo = f; formUrl = p.url; break; }
    if (!formInfo.providers.length && f.providers.length) formInfo = { ...f, hasContact: false };
  }

  // socials
  const socials = {};
  const socialRules = [
    ["x", /^https?:\/\/(www\.)?(twitter|x)\.com\/(?!share|intent|home|search|hashtag)[A-Za-z0-9_]{2,}\/?$/i],
    ["linkedin", /^https?:\/\/([a-z]+\.)?linkedin\.com\/(company|in)\/[^/?#]+/i],
    ["facebook", /^https?:\/\/(www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr)[^/?#]{2,}/i],
    ["instagram", /^https?:\/\/(www\.)?instagram\.com\/(?!p\/|explore|reel)[^/?#]{2,}/i],
    ["pinterest", /^https?:\/\/([a-z]+\.)?pinterest\.[a-z.]+\/(?!pin\/)[^/?#]{2,}\/?$/i],
    ["youtube", /^https?:\/\/(www\.)?youtube\.com\/(@|c\/|channel\/|user\/)[^/?#]+/i],
  ];
  for (const l of allLinks) for (const [k, re] of socialRules) if (!socials[k] && re.test(l.href)) socials[k] = l.href;

  // link analysis on the landing page
  const landLinks = landing ? links(landing.html, landing.url).filter((l) => /^https?:/i.test(l.href)) : [];
  const external = landLinks.filter((l) => !sameSite(hostOf(l.href), siteHost));
  const extDomains = [...new Set(external.map((l) => hostOf(l.href)))];
  const nofollow = external.filter((l) => /nofollow|ugc|sponsored/.test(l.rel)).length;
  const scanLinks = [...landLinks, ...(home && home !== landing ? links(home.html, home.url) : [])];

  const projDomain = rootDomain(project.domain || "");
  const linksToYou = projDomain ? scanLinks.filter((l) => sameSite(hostOf(l.href), projDomain)).map((l) => ({ href: l.href, text: l.text, rel: l.rel })).slice(0, 5) : [];
  const competitors = (project.competitors || []).map(rootDomain).filter(Boolean);
  const linksToCompetitors = [...new Set(scanLinks.map((l) => hostOf(l.href)).filter((h) => competitors.some((c) => sameSite(h, c))))];

  // text + signals
  const texts = Object.entries(pages).map(([k, p]) => [k, pageText(p.html || "")]);
  const allText = texts.map(([, t]) => t).join(" \n ");
  const landingText = texts.find(([k]) => k === "landing")?.[1] || texts[0]?.[1] || "";
  const title = titleOf(primary.html);
  const description = meta(primary.html, "description") || meta(primary.html, "og:description");
  const siteName = meta(home?.html || primary.html, "og:site_name") || titleOf(home?.html || "").split(/\s+[|\-–—:·]\s+|\s*\|\s*/)[0].trim() || siteHost;
  const author = meta(primary.html, "author");

  const signals = {};
  for (const [k, re] of Object.entries(SIGNALS)) {
    const m = allText.match(re) || (k === "roundup" ? title.match(re) : null);
    if (m) signals[k] = m[0].slice(0, 60);
  }
  if (picked.write) signals.guest = signals.guest || "write for us page";
  if (picked.advertise && !signals.sponsored) signals.advertise = "advertise/partner page";
  const pricey = /\$\s?\d{2,4}(\.\d\d)?\s*(per|\/)\s*(post|article|link)/i.exec(allText);
  if (pricey) signals.price = pricey[0];
  if (extDomains.length >= 20) signals.manyOutbound = extDomains.length + " sites linked";

  // relevance
  const hay = (title + " " + description + " " + landingText.slice(0, 20000)).toLowerCase();
  const kwHits = [];
  for (const kw of project.keywords || []) {
    const toks = String(kw).toLowerCase().split(/\s+/).filter((t) => t.length > 2);
    if (toks.length && toks.every((t) => hay.includes(t))) kwHits.push(kw);
  }
  const titleHit = (project.keywords || []).some((kw) => String(kw).toLowerCase().split(/\s+/).filter((t) => t.length > 2).some((t) => title.toLowerCase().includes(t)));

  // freshness
  const nowY = new Date().getFullYear();
  const years = [...landingText.matchAll(/\b(20[0-3]\d)\b/g)].map((m) => +m[1]).filter((y) => y <= nowY);
  const lastYear = years.length ? Math.max(...years) : null;

  const cmsHay = primary.html.slice(0, 400000) + (home?.html || "").slice(0, 400000);
  const cms = /wp-content|wp-includes/i.test(cmsHay) ? "WordPress"
    : /cdn\.shopify|shopify/i.test(cmsHay) ? "Shopify"
    : /squarespace/i.test(cmsHay) ? "Squarespace"
    : /wix\.com|wixstatic/i.test(cmsHay) ? "Wix"
    : /ghost\.io|ghost-/i.test(cmsHay) ? "Ghost"
    : /webflow/i.test(cmsHay) ? "Webflow"
    : "";

  const blocked = !!landing && (landing.status === 403 || landing.status === 429 || /cf-browser-verification|just a moment\.\.\.|attention required/i.test(landing.html.slice(0, 5000)));

  const contactMethod = emails.some((e) => e.rank < 9) ? "email" : formInfo.hasContact ? "form" : Object.keys(socials).length ? "social" : "none";

  return {
    ok: true,
    url: primary.url,
    domain: siteHost,
    status: landing?.status ?? home?.status,
    blocked,
    title,
    description: (description || "").slice(0, 300),
    siteName: (siteName || "").slice(0, 200),
    author: (author || "").slice(0, 80),
    cms,
    emails,
    contactMethod,
    form: formInfo.hasContact ? { url: formUrl, providers: formInfo.providers, captcha: formInfo.captcha } : null,
    pages: Object.fromEntries(Object.entries(picked).map(([k, v]) => [k, v])),
    socials,
    signals,
    outbound: { total: external.length, domains: extDomains.length, nofollowShare: external.length ? Math.round((nofollow / external.length) * 100) : 0 },
    linksToYou,
    linksToCompetitors,
    keywordHits: kwHits,
    titleHit,
    lastYear,
    errors,
    ms: Date.now() - t0,
  };
}

/* ------------------------------------------------------------------ */
/* broken outbound links on a page                                     */
/* ------------------------------------------------------------------ */

async function doBroken({ url }) {
  if (!url) throw fail("Missing url");
  const t0 = Date.now();
  const page = await getPage(url, { timeout: 4500 });
  const site = hostOf(page.url);
  const ext = [];
  const seen = new Set();
  for (const l of links(page.html, page.url)) {
    if (!/^https?:/i.test(l.href)) continue;
    if (sameSite(hostOf(l.href), site)) continue;
    if (/(facebook|twitter|x|instagram|pinterest|linkedin|youtube|tiktok|google|apple|amazon)\.com/i.test(hostOf(l.href))) continue;
    const k = l.href.split("#")[0];
    if (seen.has(k)) continue;
    seen.add(k);
    ext.push({ href: k, text: l.text });
    if (ext.length >= 60) break;
  }
  const results = [];
  let i = 0;
  const worker = async () => {
    while (i < ext.length && Date.now() - t0 < 8500) {
      const item = ext[i++];
      const left = Math.min(3500, 8800 - (Date.now() - t0));
      if (left < 500) break;
      try {
        let r = await getPage(item.href, { timeout: left, method: "HEAD" });
        if (r.status === 405 || r.status === 403 || r.status === 400) r = await getPage(item.href, { timeout: left, maxBytes: 20000 });
        results.push({ ...item, status: r.status });
      } catch (e) {
        const msg = e.cause?.code || e.message || "";
        results.push({ ...item, status: /ENOTFOUND|EAI_AGAIN/.test(msg) ? "dns" : "error", note: String(msg).slice(0, 60) });
      }
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  const broken = results.filter((r) => r.status === 404 || r.status === 410 || r.status === "dns");
  return { url: page.url, checked: results.length, total: ext.length, broken, ms: Date.now() - t0 };
}

/* ------------------------------------------------------------------ */
/* verify a backlink                                                   */
/* ------------------------------------------------------------------ */

async function doVerify({ page, target }) {
  if (!page || !target) throw fail("Missing page or target");
  const tgt = rootDomain(/^https?:/i.test(target) ? new URL(target).hostname : target.split("/")[0]);
  try {
    const p = await getPage(/^https?:/i.test(page) ? page : "https://" + page, { timeout: 7000 });
    const found = links(p.html, p.url)
      .filter((l) => /^https?:/i.test(l.href) && sameSite(hostOf(l.href), tgt))
      .map((l) => ({ href: l.href, text: l.text, rel: l.rel, follow: !/nofollow|ugc|sponsored/.test(l.rel) }));
    const noindex = /noindex/i.test(meta(p.html, "robots"));
    return { ok: true, status: p.status, url: p.url, found: found.slice(0, 10), live: found.length > 0 && p.ok, dofollow: found.some((f) => f.follow), noindex };
  } catch (e) {
    return { ok: false, error: e.message, live: false };
  }
}

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

async function doAI(body) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw fail("OPENAI_API_KEY is not set in Cloudflare. AI drafts are optional; templates still work.");
  if (body.op === "models") {
    const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(8000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail("OpenAI error: " + (d.error?.message || r.status), 502);
    const ids = (d.data || []).map((m) => m.id).filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !/(audio|realtime|transcribe|tts|image|search|embedding|moderation|instruct)/i.test(id));
    ids.sort();
    return { models: ids };
  }
  if (body.op === "draft") {
    if (!body.model) throw fail("Pick an AI model in Settings first.");
    const c = body.context || {};
    const channel = c.channel === "form" ? "a website contact form (no subject line needed, keep it under 90 words)" : "an email (include a short, plain subject line)";
    const system = [
      "You write link-building outreach messages for a small independent publisher.",
      "Rules: sound like one real person writing to another. Plain, warm, specific. No flattery clichés ('I stumbled upon', 'huge fan', 'hope this finds you well').",
      "Reference something concrete from their page. Make one clear, easy ask. Offer genuine value back.",
      "Never use em dashes. No emojis. No bullet lists unless offering 2 or 3 page options. Under 130 words for email.",
      "Never invent facts, statistics, prior relationships or promises the sender did not provide.",
      'Return JSON only: {"subject": string, "body": string}. Use a blank line between paragraphs. End with the sender name and signature provided.',
    ].join("\n");
    const user = `Write ${channel}.\n\nOpportunity type: ${c.type}\nGoal: ${c.goal || ""}\n\nTHEIR SITE\nName: ${c.siteName}\nPage: ${c.pageTitle} (${c.pageUrl})\nPage description: ${c.pageDescription || ""}\nContact name if known: ${c.contactName || "unknown"}\nWhat we noticed: ${c.observations || ""}\n\nOUR SITE\nName: ${c.myBrand} (${c.myDomain})\nWhat it is: ${c.myDescription}\nPage(s) we suggest: ${c.myPages || ""}\nWhat we can offer back: ${c.offer || ""}\n\nSender: ${c.senderName}\nSignature: ${c.signature || ""}\n\nExtra instructions: ${c.extra || "none"}`;
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: body.model, messages: [{ role: "system", content: system }, { role: "user", content: user }], response_format: { type: "json_object" } }),
      signal: AbortSignal.timeout(9500),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw fail("OpenAI error: " + (d.error?.message || r.status), 502);
    let out = {};
    try { out = JSON.parse(d.choices?.[0]?.message?.content || "{}"); } catch {}
    const clean = (s) => String(s || "").replace(/\s*[—–]\s*/g, ", ");
    return { subject: clean(out.subject), body: clean(out.body) };
  }
  throw fail("Unknown AI op");
}
