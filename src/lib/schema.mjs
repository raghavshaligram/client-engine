// The database (Cloudflare D1, which is SQLite). Created by itself the first time the app runs.
// bool and json list the columns SQLite stores as 0/1 and as text; db.mjs turns them back.
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

export const TABLES = {
  products: {
    pk: 'id', json: ['angles', 'segments', 'rules', 'radar'], bool: ['paused'],
    defaults: { angles: () => [], segments: () => [], rules: () => ({}), radar: () => ({}), paused: () => false, updated_at: now },
  },
  prospects: {
    pk: 'id', json: ['extra', 'signals'], bool: ['self_managed'],
    defaults: { id, extra: () => ({}), signals: () => ({}), score: () => 0, status: () => 'new', step: () => 0, clicks: () => 0, created_at: now },
  },
  messages: {
    pk: 'id', json: [], bool: ['edited', 'auto_approved'],
    defaults: { id, status: () => 'draft', edited: () => false, auto_approved: () => false, created_at: now },
  },
  replies: { pk: 'id', json: [], bool: ['handled'], defaults: { id, handled: () => false, created_at: now } },
  suppression: { pk: 'email', json: [], bool: [], defaults: { created_at: now } },
  settings: { pk: 'key', json: ['value'], bool: [], defaults: { updated_at: now } },
  scrape_queries: { pk: 'id', json: [], bool: [], defaults: { id, created_at: now } },
  warmup: { pk: 'id', json: [], bool: ['landed_spam', 'cleaned'], defaults: { id, sent_at: now, cleaned: () => false } },
  conversations: {
    pk: 'id', json: [], bool: ['link_included'],
    defaults: { score: () => 0, status: () => 'new', link_included: () => false, clicks: () => 0, signups: () => 0, purchases: () => 0, created_at: now },
  },
  radar_seen: { pk: 'url', json: [], bool: [], defaults: { created_at: now } },
  link_events: { pk: 'id', json: [], bool: [], defaults: { id, created_at: now } },
  outreach: { pk: 'id', json: [], bool: [], defaults: { id, status: () => 'ready', created_at: now } },
};

export const SCHEMA = [
  `create table if not exists products (id text primary key, name text not null, site text, price text, buyer text, pains text, proof text,
    offer text, never_say text, angles text not null, segments text not null, rules text not null, radar text not null,
    from_name text, postal_address text, paused integer not null default 0, paused_reason text, updated_at text not null)`,
  `create table if not exists prospects (id text primary key, product_id text not null references products(id) on delete cascade,
    segment text, source text, source_file text, name text, email text not null, website text, phone text, category text, city text, state text,
    rating real, reviews integer, units integer, self_managed integer, extra text not null, signals text not null, site_text text, detail text,
    score integer not null default 0, score_why text, status text not null default 'new', skip_reason text, step integer not null default 0,
    angle text, sender text, thread_id text, last_message_id text, last_sent_at text, next_due_at text, rest_until text, replies_checked_at text,
    verified text, verified_at text, link_slug text unique, clicks integer not null default 0, first_click_at text, signed_up_at text,
    created_at text not null, unique (product_id, email))`,
  `create index if not exists prospects_status on prospects(product_id, status)`,
  `create table if not exists messages (id text primary key, prospect_id text not null references prospects(id) on delete cascade,
    product_id text not null, step integer not null, angle text, subject text, body text, status text not null default 'draft',
    check_score integer, check_notes text, edited integer not null default 0, auto_approved integer not null default 0, approved_at text,
    sender text, gmail_id text, thread_id text, error text, sent_at text, created_at text not null)`,
  `create index if not exists messages_status on messages(product_id, status)`,
  `create index if not exists messages_prospect on messages(prospect_id)`,
  `create table if not exists replies (id text primary key, prospect_id text references prospects(id) on delete cascade, product_id text,
    gmail_id text unique, from_addr text, subject text, body text, label text, answer text, handled integer not null default 0,
    received_at text, created_at text not null)`,
  `create index if not exists replies_prospect on replies(prospect_id)`,
  `create table if not exists suppression (email text primary key, reason text, created_at text not null)`,
  `create table if not exists settings (key text primary key, value text not null, updated_at text not null)`,
  `create table if not exists scrape_queries (id text primary key, product_id text not null references products(id) on delete cascade,
    segment text, query text not null, last_run_at text, created_at text not null, unique (product_id, query))`,
  `create table if not exists warmup (id text primary key, from_addr text not null, to_addr text not null, subject text, message_id text,
    thread_id text, sent_at text not null, reply_after text, replied_at text, landed_spam integer, cleaned integer not null default 0, error text)`,
  `create index if not exists warmup_from on warmup(from_addr, sent_at)`,
  `create table if not exists conversations (id text primary key, product_id text not null references products(id) on delete cascade,
    platform text not null, url text not null, author text, text text, posted_at text, score integer not null default 0, reason text,
    status text not null default 'new', draft text, link_included integer not null default 0, slug text unique, target text, skip_reason text,
    clicks integer not null default 0, signups integer not null default 0, purchases integer not null default 0, created_at text not null, sent_at text)`,
  `create index if not exists conversations_queue on conversations(product_id, status, score desc)`,
  `create table if not exists radar_seen (url text primary key, product_id text, created_at text not null)`,
  `create table if not exists link_events (id text primary key, kind text not null, product_id text,
    prospect_id text references prospects(id) on delete cascade, step integer, angle text, segment text, created_at text not null)`,
  `create index if not exists link_events_product on link_events(product_id, kind, created_at desc)`,
  // Daily five: messages you send yourself, from your own email or phone.
  `create table if not exists outreach (id text primary key, offer text not null, name text not null, contact text not null unique, subject text,
    body text not null, status text not null default 'ready', send_from text, note text, sent_at text, followed_up_at text, replied_at text,
    closed_at text, created_at text not null)`,
  `create index if not exists outreach_status on outreach(status, send_from)`,
];
