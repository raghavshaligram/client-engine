# Client Engine

One Cloudflare Worker with two parts:

1. **Emails** (what you use): five personal messages a day, weekdays only. The app keeps the list, opens each message ready in your own email or WhatsApp, and counts sent, replied and yes per offer. It never sends anything itself.
2. **Autopilot** (off until you switch it on in Settings): finds prospects, writes and checks emails, sends the ones you approved from Google Workspace inboxes, reads replies, and looks for people asking for help.

## Put it on Cloudflare (about 10 minutes, once)

1. Cloudflare dashboard → Workers & Pages → Create application → Import a repository → `client-engine`. Keep the name `client-engine`. Leave the build command empty and the deploy command as `npx wrangler deploy`. Save and Deploy.
   The database is created on this first deploy, and the app makes its own tables. Nothing to paste.
2. Open the Worker → Settings → Variables and Secrets → Add → type **Secret**, name `APP_KEY`, value a long password you make up (16 characters or more). Save and deploy.
3. Open the Worker's address, type that password. Done.

If the first deploy says it can't find the database: Storage & Databases → D1 → Create, name it `client-engine`, then put its ID in `wrangler.jsonc` as `"database_id"`.

**Every push to the connected branch redeploys.** The database and secrets stay.

## The 11 apps

PDFMacro, KeepHOA, RingSparrow and Nodstage are in `src/lib/products.mjs`; 911DispatcherTest, AFOQT Practice Tests, BalanceExtract, 10KeyTypingTest, HarvestMath, CanvasCub and Commission Paycheck are in `src/lib/apps.mjs`. They load into the database the first time the app opens. After that, change a price or a claim on the **Apps** screen: edits to these files don't reach a database that already has the app.

CanvasCub starts paused, because its site is still on a temporary address. Every app is US only: Indian phone numbers and `.in` addresses are refused.

## Emails (five a day)

- Add people one at a time, or a CSV with the columns `offer,name,contact,subject,message,send_from`. `contact` is an email, a web link (contact form, LinkedIn), or a phone number starting with `+`. `send_from` is optional, like `2027-01-04`.
- The same person can't be added twice, and anyone who said no thanks for good can't be added again.
- "Under every email" holds your name, postal address and how to say no. US law asks for all three on business emails.
- One reminder is suggested a week after sending, once.
- An offer with 30 messages sent and no reply gets a red note: change the message, not the people.

## The autopilot, when you want it

All of it stays off until Settings → Automatic work is on. Warm-up (your inboxes emailing each other) has its own switch, off by default, because Google's rules discourage it.

| What | Schedule (`src/jobs.mjs`) |
|---|---|
| Read websites, write and check drafts | Every 10 minutes |
| Send approved emails, read replies | Every 10 minutes; sends weekdays 8am to 5pm US Central |
| Conversations: find people asking for help | Hourly check, scans every 6 hours. You post the replies yourself |
| Morning summary | 9:00am India time |
| KeepHOA: Virginia association list | Mondays |
| Google Maps and Texas searches | Your computer, nightly (see the scraper section) |

After you approve 50 first emails for a product with few edits, drafts scored 8+ send without you. Set the product's autopilot to Off if you want to approve every one.

Extra secrets it needs, added the same way as `APP_KEY`:

| Secret | For |
|---|---|
| `OPENAI_API_KEY` | Writes and checks the emails, reads the replies |
| `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY` | Sending from your Workspace inboxes (below) |
| `DIGEST_TO` | Your address, for the 9am summary and hot replies |
| `PURCHASE_SECRET` | Lets your products report signups and sales |
| `XAI_API_KEY` | Conversations |
| `BSKY_HANDLE`, `BSKY_APP_PASSWORD`, `OPENAI_MODEL`, `GOOGLE_CLIENT_ID`, `TRACK_DOMAIN` | Optional |

### 2. Google Workspace (sending on its own)
Use **one Workspace account per product** (for example getpdfmacro.com, getkeephoa.com, getringsparrow.co), each with one or two inboxes in your own name. Separate accounts matter for two reasons: warm-up emails between them travel the normal way, so they build real reputation (mail inside one Workspace account barely counts), and a problem on one product's domain can't hurt the others.

For each sending domain:
- Point the website at the product's real site (a redirect at your registrar or on Cloudflare), so anyone who checks the domain sees who you are.
- Add the DNS records Workspace asks for, then use **Settings → Sending domains → Check DNS** in the app. It lists anything missing (MX, SPF, DKIM, DMARC) with the exact record to add.

1. Google Cloud console → new project → APIs & Services → Library → enable **Gmail API**.
2. IAM & Admin → Service accounts → Create. Open it → Keys → Add key → JSON. Keep the file safe.
3. On the service account's Details tab, copy its **Unique ID** (a long number).
4. In **each** Workspace account's Admin console (admin.google.com) → Security → Access and data control → API controls → **Manage domain-wide delegation** → Add new. Client ID: the Unique ID. Scopes (all three, one line):
   `https://www.googleapis.com/auth/gmail.send,https://www.googleapis.com/auth/gmail.readonly,https://www.googleapis.com/auth/gmail.modify`

   `gmail.modify` lets warm-up move its own emails out of spam and archive them. The same service account works for all three accounts.
5. From the JSON key file you need `client_email` (→ `GOOGLE_SA_EMAIL`) and `private_key` (→ `GOOGLE_SA_KEY`, paste it exactly as it appears in the file, including the `\n`s).

This lets the app send as your inboxes with no sign-in that expires and no Google app review. It can only act for users in your own Workspace.

*Optional, only for inboxes set to "From this browser":* create an OAuth client ID (Web application, your Worker's address as an authorised JavaScript origin) and set `GOOGLE_CLIENT_ID`.

### 4. In the app
1. **Apps**: add your name and postal address to each product (every email must carry them), and read each product file. The writer may only say what's written there.
2. **Settings → Sending inboxes**: add each inbox, which product it sends for, an optional segment (RingSparrow: one inbox for trades, one for agencies) and a maximum a day (25 is safe). Warm-up runs only if you switch it on under Automatic work. Tick "Already warmed elsewhere" only for inboxes that have been sending normally for weeks.

### 5. The nightly scraper (PDFMacro and RingSparrow)
1. Install Docker Desktop. In its settings, turn on **Start Docker Desktop when you sign in**.
2. Keep the `scraper` folder somewhere permanent, for example `Documents\client-engine-scraper`.
3. Copy `config.example.json` to `config.json` and fill in your Worker's address and app key.
4. Right-click `install-schedule.ps1` → Run with PowerShell. It runs every night at 1:30am, and catches up when the computer is next on if it was off.
5. In the app, Find people → pick a segment, list business types and cities → **Add these to the nightly plan**.

Each night it asks the app which searches are due, runs them, and uploads the results. Logs are in `scraper\logs`. To run it now: `Start-ScheduledTask -TaskName "Client Engine scraper"`.

KeepHOA finds its own leads from two state lists. Only addresses that look like a volunteer's (Gmail, Yahoo, Outlook and similar) become prospects; management-company addresses are skipped.
- **Virginia** (DPOR association list, about 7,150 associations, about 1,960 with a volunteer's address): the server downloads it every Monday. If Virginia refuses the server, the nightly job downloads it from your computer instead. Associations registered in the last year score higher (a new board is the best time to set up books).
- **Texas** (TREC HOA management certificates, about 17,400): the nightly job reads 200 certificates a night with OCR in Docker. Nearly all Texas certificates are filed by management companies, so expect only a few volunteers per 100 read. Change `texasPerNight` in `config.json` (0 turns it off). The OCR image builds itself on the first run.

Other states' files can still be imported by hand on the Find people screen.

### 6. Purchases (so the learner knows what sells)
In each product's licence server, after a successful payment, add:
```js
await fetch('https://YOUR-CLIENT-ENGINE-ADDRESS/api', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-purchase-secret': process.env.CLIENT_ENGINE_PURCHASE_SECRET },
  body: JSON.stringify({ action: 'purchase.record', email: buyerEmail, product: 'pdfmacro' }), // or 'keephoa' / 'ringsparrow'
}).catch(() => {}); // never let this block a sale
```
That secret can only mark purchases; it opens nothing else.

The scraper is [gosom/google-maps-scraper](https://github.com/gosom/google-maps-scraper) (MIT). Scraping Google Maps breaks Google's terms; the practical risk is Google blocking your IP for a while, so keep runs small.

## Email link tracking (clicks, signups, sales)
Every person gets one short code. When an email carries a link (KeepHOA: email 3, and answers to interested replies), the link is theirs:
- **With `TRACK_DOMAIN` set** (e.g. `go.getkeephoa.com`): `https://go.getkeephoa.com/go/<code>` counts the click, then sends them to the product with `?ref=ce_<code>`.
- **Without it:** the link goes straight to the product with `?ref=ce_<code>`. Clicks aren't counted, but signups and sales are still credited.
- Links in emails never use the shared `workers.dev` address: spam filters distrust it, and it would hurt delivery for everyone.
- **Not people:** security scanners (Microsoft Safe Links, Mimecast, Proofpoint) open every link the moment an email arrives. Clicks in the first 2 minutes after sending, HEAD requests and known bots are ignored.
- **No open tracking.** Tracking pixels push cold email toward spam, and Apple Mail fakes opens anyway.
- **When someone signs up,** their follow-ups stop (status "Signed up"). When they buy, they're a customer.
- **Results** shows clicks and signups by angle, segment and score, which email the clicks came after, and a list of people who clicked. Someone who clicked but didn't reply is worth a personal note.

**Setting up the tracking domain (5 minutes, after you buy the sending domains):**
1. In Cloudflare, open the Worker → Settings → Domains & Routes → Add → Custom domain → `go.getkeephoa.com` (the domain must be in your Cloudflare account).
2. Add a variable `TRACK_DOMAIN` = `go.getkeephoa.com`.

Use a sending domain, never keephoa.com itself, so cold email can never affect your main domain. Signups are reported with the `signup.record` snippet under Conversations below. Send `ref`, `email` or both; matching by email works even when the ref was lost.

## Email checks (Reacher, nightly on your computer)
Before anyone gets a first email, the nightly job asks [Reacher](https://github.com/reacherhq/check-if-email-exists) (MIT, in Docker on your computer) whether the mailbox exists. Nothing is sent to them.
- **Doesn't exist:** skipped, so it never bounces and never counts against your bounce brake.
- **Confirmed:** +1 score. **Risky** (may not take mail): -2.
- **Yahoo, AOL, Verizon and Microsoft addresses can't be checked from a home connection**, so they're marked "couldn't check" and emailed as normal. Gmail and most private domains give clear answers. Tested on 22 Oct 2026 from this computer.
- Once checks have run, first emails only go to addresses that have been through a check. 300 a night by default (`verifyPerNight` in `config.json`, 0 turns it off). The job starts the `reacher` container itself.

## Conversations (merged from Launch Radar)
Finds people who are asking for help right now and drafts a reply for you to post yourself. It never posts, so your accounts stay safe.
- **Per product**, under Products → Conversations: switch it on, choose where to look, the phrases people would type, subreddits, forum sites and your voice. KeepHOA starts on, with Reddit (r/HOA, r/condo and others) and Quora. PDFMacro and RingSparrow start off.
- **Replies come from the product file**, so they can't claim more than it does, and the Never say list applies. On Reddit and Hacker News they help first and leave the link out unless someone asks for a tool.
- **Conversations screen:** copy the reply and open the post (on X it opens a pre-filled reply), post it, tap "Yes, posted". Skip with a reason, or ask for a rewrite ("shorter", "no link"). A daily limit per site (10) keeps you from looking spammy.
- **Tracked links:** `{{LINK}}` becomes `your-site/go/<code>`, which counts real clicks (not link-preview bots) and sends people to the product with `?ref=ce_<code>`.
- **Costs:** Grok bills X search per post read and web search per call. Settings → Conversations has hard monthly caps; at the defaults expect roughly $15 a month with X on, less without it.

**Counting signups and sales from a conversation.** On your product's landing page, keep the ref; send it with the signup or purchase:
```js
// landing page
const ref = new URLSearchParams(location.search).get('ref');
if (ref?.startsWith('ce_')) localStorage.setItem('ce_ref', ref);

// your server, after a signup
await fetch('https://YOUR-CLIENT-ENGINE-ADDRESS/api', { method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-purchase-secret': process.env.CLIENT_ENGINE_PURCHASE_SECRET },
  body: JSON.stringify({ action: 'signup.record', ref: user.ceRef }) }).catch(() => {});
// after a purchase: add the ref to the purchase.record call from step 6
//   body: JSON.stringify({ action: 'purchase.record', email, product: 'keephoa', ref: user.ceRef })
```
Results shows clicks, signups and sales by site, and the replies that worked.

## Warm-up, in detail
- Day 1 to 14: each inbox writes 3 emails a day, rising to 15, to inboxes on your other domains, during US business hours. Plain, varied notes with no links and no product talk.
- Every warm-up email gets a reply 20 to 120 minutes later. If one landed in spam, the receiving inbox moves it to the inbox and marks it important first. Both sides are then marked read and archived, so your inboxes stay clean.
- From day 15: cold email starts at 5 a day, adding 2 every 3 days up to your maximum. Warm-up continues at 8 a day.
- Settings shows each inbox's day, today's cap and how many warm-up emails were rescued from spam. A rising spam count means hold off raising the maximum.

## Your part
- **First weeks:** approve drafts in the Queue (edit freely; edits teach it your voice). After 50 approvals per product with few edits, autopilot switches on by itself. Today → Autopilot lets you force it on or off.
- **Every day:** answer the replies in your 9am email (answers are drafted). Hot leads also email you the moment they reply.
- **When sending pauses** (a complaint, or bounces over 3%): you get an email. Read it, fix the cause, press Resume on Today.

## What the brain enforces
- Drafts never send until you approve them. Every email has your name, postal address and a one-line opt-out.
- Opt-outs, bounces and complaints go on one do-not-contact list shared by all products, for ever.
- Sending pauses by itself if bounces pass 3% or anyone complains, until you resume it.
- Cold email can't be sent from pdfmacro.com, keephoa.com or ringsparrow.com.
- Sequences: PDFMacro 3 emails (days 0, 3, 7), then a 90-day rest. KeepHOA 1 email plus 1 follow-up (day 7), then stop. RingSparrow 3 emails (days 0, 4, 9), then stop. Any reply ends the sequence. Edit these under Products → Rules.
- EU/UK addresses, chains and franchises, no-reply and placeholder addresses are dropped on import. RingSparrow also requires an email on the business's own domain.
- RingSparrow emails carry no tracking. KeepHOA links carry a `utm_campaign` tag per state, as in its plan.

## Tests
```
npm test                              # server: email engine, autopilot, warm-up, state sources, Conversations
python3 test/browser_test.py /tmp     # clicks through the whole app with Google and Gmail mocked
```
