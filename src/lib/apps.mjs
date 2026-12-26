// The apps added in December 2026. Prices were read from each app's own code or project notes on 25 Dec 2026.
// Same rule as products.mjs: the writer may only say what is written here, so keep every line true.

const NEVER = [
  'Do not claim any customer count, testimonial, review, organisation name, award or endorsement.',
  'Do not say "AI".',
  'Do not promise a result, a pass, a score, time or money saved.',
];
const radar = (keywords, subreddits, competitors, extra = {}) => ({
  on: false, sources: { reddit: true, forums: true, x: false, linkedin: false, hn: false, bluesky: false },
  keywords, subreddits, forumDomains: ['quora.com'], competitors, voice: '', ...extra,
});
const rules = (extra = {}) => ({
  steps: 2, gaps: [0, 7], words: [90, 50], links: [1, 0], tracking: true, min_score: 2,
  reason_line: '', need_own_domain_email: true, rest_days: 90, find_owner: false, ...extra,
});
const app = p => ({ from_name: '', postal_address: '', rules: rules(p.rule), ...p, rule: undefined,
  pains: p.pains.join('\n'), proof: p.proof.join('\n'), never_say: [...NEVER, ...(p.never || [])].join('\n'), never: undefined });

export const NEW_APPS = [
  app({
    id: 'dispatch911', name: '911DispatcherTest', site: 'https://911dispatchertest.com',
    price: 'Free drills and a free 15-minute diagnostic. Sprint $29 for 7 days, Pass $49 for 90 days, Pass Plus $79 for 90 days. One payment, tax included.',
    buyer: 'People who train 911 dispatchers: community college programs, public safety academies and regional training centers in the US. Their students are the ones who buy.',
    pains: [
      'Applicants meet the hiring test cold: typing while listening, map reading, data entry and priority calls, all against the clock.',
      'Instructors teach the job, but rarely have a practice version of the hiring test to give students.',
    ],
    proof: [
      '16 timed drills covering skills used in dispatcher hiring tests, including typing, ten-key, data entry, decision rules, map reading and a multitasking simulator.',
      'Recorded human voices on the audio drills.',
      'Typing, decision rules and map reading are free without a limit at Standard level.',
      'A free 15-minute diagnostic shows an overall score and the weakest section.',
      'No account is needed for the free drills.',
    ],
    offer: 'Free full access for the instructor to try with students. A code is sent when they reply. In return, ask for honest feedback.',
    never: ['Do not suggest it is made by, approved by or affiliated with CritiCall or any agency. Say "independent practice" if CritiCall is mentioned.', 'Do not say it contains real test questions.'],
    angles: [
      { id: 'instructor', name: 'Free for the instructor', hook: 'Instructors can try the full set of drills with their students at no cost.' },
      { id: 'practice', name: 'Practice before the hiring test', hook: 'Students can practise typing while listening before an agency tests them on it.' },
    ],
    segments: [
      { id: 'colleges', name: 'Community college programs', ask: 'Would it help to try it with one class?', landing: 'https://911dispatchertest.com' },
      { id: 'academies', name: 'Public safety academies', ask: 'Would it help to try it with one class?', landing: 'https://911dispatchertest.com' },
    ],
    radar: radar(['criticall practice test', '911 dispatcher test help', 'failed criticall test', 'dispatcher typing test practice', 'criticall data entry tips', 'how to pass 911 dispatcher test', 'dispatcher hiring test what to expect'],
      ['911dispatchers'], ['JobTestPrep', 'PrepTerminal', 'free typing sites']),
  }),
  app({
    id: 'afoqt', name: 'AFOQT Practice Tests', site: 'https://afoqtpracticetests.com',
    price: 'Free quick test and drills. Prep Pass $14.99 for 7 days, $29.99 for 30 days, $49 for life. One payment.',
    buyer: 'Air Force ROTC detachments in the US, whose cadets take the AFOQT. Cadets and officer applicants are the ones who buy.',
    pains: [
      'Table Reading, Instrument Comprehension and Block Counting look like nothing cadets have practised before.',
      'A cadet gets two attempts, and a third needs a waiver, so walking in cold is expensive.',
    ],
    proof: [
      '1,230 original written practice questions, plus generated Table Reading, Instrument Comprehension, Block Counting and math questions.',
      'A test-day mode covering the 12 subtests, and a full-length simulation.',
      '798 flashcards and 98 short narrated lessons.',
      'Every explanation in the drills shows without an account.',
    ],
    offer: 'Free 30-day access for cadets preparing for the AFOQT. Invites are sent when they reply. In return, ask what is confusing or missing.',
    never: ['Do not suggest it is made by, approved by or affiliated with the U.S. Air Force. Say "independent practice".', 'Never ask anyone to share real test questions, and never say it contains them.'],
    angles: [
      { id: 'cadets', name: 'Free access for cadets', hook: 'Cadets preparing for the AFOQT can use it free for 30 days.' },
      { id: 'odd', name: 'The unusual subtests', hook: 'Practice for Table Reading, Instrument Comprehension and Block Counting.' },
    ],
    segments: [{ id: 'rotc', name: 'Air Force ROTC detachments', ask: 'Could I send invites for cadets testing this spring?', landing: 'https://afoqtpracticetests.com' }],
    radar: radar(['afoqt study tips', 'afoqt table reading practice', 'afoqt instrument comprehension help', 'afoqt block counting', 'retaking the afoqt', 'afoqt pilot score improve', 'best afoqt prep'],
      ['airforceots', 'AFROTC', 'AirForceRecruits', 'Militaryfaq'], ['Barron\'s', 'Trivium', 'Mometrix']),
  }),
  app({
    id: 'balanceextract', name: 'BalanceExtract', site: 'https://balanceextract.com',
    price: 'Free up to 6 pages per statement, as often as you like. Lifetime $79 once, no page limit. Refundable within 30 days if nothing was converted after buying.',
    buyer: 'US bookkeepers and small accounting firms who get client bank statements as PDFs, scans or photos.',
    pains: [
      'Clients send PDF statements, and someone types the transactions into a spreadsheet or QuickBooks.',
      'Online converters mean uploading a client\'s bank statement to someone else\'s server.',
      'Many converters charge every month, or per page.',
    ],
    proof: [
      'Turns bank statement PDFs, scans and photos into Excel or CSV. Lifetime adds QBO, QFX, OFX, QIF and IIF, for QuickBooks and Quicken.',
      'Statements are processed in the browser on the user\'s own computer. They are not uploaded.',
      'Checks the running balance and flags rows that do not add up.',
      'The free version converts real statements, up to 6 pages each, with no account.',
    ],
    offer: 'Try it free on one real statement of up to 6 pages, with no account.',
    never: ['Do not say it reads every bank or every statement correctly. The person checks the flagged rows.', 'US statements only: do not offer it for other countries.', 'Do not offer to look at a client\'s statement.'],
    angles: [
      { id: 'typing', name: 'Stop retyping statements', hook: 'A PDF statement becomes a spreadsheet or a QuickBooks file.' },
      { id: 'private', name: 'Client statements stay on your computer', hook: 'Most converters upload the statement; this one works in the browser.' },
      { id: 'cost', name: '$79 once', hook: 'One payment instead of a monthly converter subscription.' },
    ],
    segments: [
      { id: 'bookkeepers', name: 'Bookkeepers', ask: 'Would you try it on one statement and tell me if it gets a row wrong?', landing: 'https://balanceextract.com' },
      { id: 'cpas', name: 'Small CPA and tax firms', ask: 'Would you try it on one statement and tell me if it gets a row wrong?', landing: 'https://balanceextract.com' },
    ],
    rule: { find_owner: true },
    radar: radar(['convert bank statement pdf to excel', 'bank statement to qbo', 'import pdf bank statement into quickbooks', 'client sends pdf bank statements', 'scanned bank statement to csv', 'moneythumb alternative'],
      ['Bookkeeping', 'QuickBooks', 'Accounting', 'taxpros'], ['MoneyThumb', 'DocuClipper', 'typing it by hand']),
  }),
  app({
    id: 'tenkey', name: '10KeyTypingTest', site: 'https://10keytypingtest.com',
    price: 'Free tests, including the 5-minute one. Prep Pass $7.99 for 7 days, $14.99 for 30 days, $29 for life. Verified certificate $4.99.',
    buyer: 'US job centers, community colleges, adult schools and staffing agencies that help people into data entry jobs. Job seekers are the ones who buy.',
    pains: [
      'Data entry jobs ask for a 10-key speed in KPH, and applicants do not know theirs.',
      'Job centers point people at general typing sites that do not test the number pad.',
    ],
    proof: [
      'Free 10-key, KPH and data entry tests in the browser, with no account.',
      '10 guided lessons; the first 3 are free.',
      'The paid pass adds employer-style tests, saved history and a report of the slowest and most-missed keys.',
      'A $4.99 certificate comes from one verified 5-minute test.',
    ],
    offer: 'The free test, to list on a job-help or student resources page.',
    never: ['Do not say employers accept the certificate. Some, including some public agencies, refuse online certificates.'],
    angles: [{ id: 'resource', name: 'A free resource to list', hook: 'A free number-pad test that shows a job seeker their KPH, ready to link from a resources page.' }],
    segments: [
      { id: 'jobcenters', name: 'Job centers and libraries', ask: 'Would it be useful on your job-help page?', landing: 'https://10keytypingtest.com' },
      { id: 'colleges', name: 'Colleges and adult schools', ask: 'Would it be useful on your student resources page?', landing: 'https://10keytypingtest.com' },
      { id: 'staffing', name: 'Staffing agencies', ask: 'Would it be useful for candidates before a data entry test?', landing: 'https://10keytypingtest.com' },
    ],
    radar: radar(['10 key test for a job', 'what is a good kph 10 key', 'data entry test practice', 'how to get faster at 10 key', '10 key certification online'],
      ['dataentry', 'typing', 'WorkOnline', 'RemoteJobs'], ['TypingTest.com', 'Ratatype']),
  }),
  app({
    id: 'harvestmath', name: 'HarvestMath', site: 'https://harvestmath.com',
    price: 'Calculators are free. Single garden apps $12 to $19 once; HarvestMath Garden, with every app, $49 once. 14-day refund.',
    buyer: 'US garden clubs, extension and Master Gardener groups, garden centers and garden bloggers who can share the free calculators. Home gardeners are the ones who buy.',
    pains: [
      'Members and customers keep asking how much soil, mulch or seed they need, and when to plant.',
      'Garden sites want something useful on the page and cannot build calculators.',
    ],
    proof: [
      'Free garden calculators for soil, mulch, spacing, planting dates and more, with no account.',
      'Calculators can be embedded on another site at no cost.',
      'The paid apps are one-time purchases with a 14-day refund.',
    ],
    offer: 'Any calculator, free to link to or embed on their own site.',
    never: ['Do not say it is reviewed or endorsed by any university, extension office or Master Gardener program.'],
    angles: [{ id: 'embed', name: 'A free calculator for your site', hook: 'A soil or planting-date calculator they can put on their own page for free.' }],
    segments: [
      { id: 'clubs', name: 'Garden clubs and extension groups', ask: 'Would it be useful for your members this spring?', landing: 'https://harvestmath.com' },
      { id: 'centers', name: 'Garden centers', ask: 'Would a soil calculator be useful on your site?', landing: 'https://harvestmath.com' },
      { id: 'blogs', name: 'Garden blogs', ask: 'Would you like the code to embed one?', landing: 'https://harvestmath.com' },
    ],
    radar: radar(['how much soil for raised bed', 'when to start seeds indoors zone', 'how many bags of mulch do I need', 'plant spacing raised bed', 'garden planner app'],
      ['gardening', 'vegetablegardening', 'landscaping'], ['spreadsheets', 'Planter', 'GrowVeg']),
  }),
  app({
    id: 'canvascub', name: 'CanvasCub', site: 'https://canvascub-local.safeshield-api.workers.dev',
    price: '14-day trial. Indie $59 once (1 computer) or Agency $149 once (5 computers, 5 people), plus tax. Optional cloud rendering $19, $49 or $129 a month, plus tax.',
    buyer: 'US ecommerce sellers, marketing agencies and automation builders who make many images or videos from the same design.',
    pains: [
      'Making the same ad or product card for every item, one at a time.',
      'Image tools charge for every render, so the bill grows with the catalog.',
    ],
    proof: [
      'One design plus rows of data from a CSV, Google Sheet or store becomes images, videos and PDFs.',
      'Rendering happens on the customer\'s own computer, with no per-image charge.',
      'Works through a REST API and with n8n and Make.',
      'A 14-day trial with everything; trial files carry a small CanvasCub mark.',
    ],
    offer: 'The 14-day trial, and help setting up the first template.',
    never: ['Do not name or criticise any competitor.', 'Do not call it free.'],
    angles: [
      { id: 'catalog', name: 'One design, the whole catalog', hook: 'One template and a product list become a finished image for every item.' },
      { id: 'norender', name: 'No charge per image', hook: 'It renders on their own computer, so making more costs nothing extra.' },
    ],
    segments: [
      { id: 'ecommerce', name: 'Online stores', ask: 'Shall I make a sample from three of your products?', landing: 'https://canvascub-local.safeshield-api.workers.dev' },
      { id: 'agencies', name: 'Marketing agencies', ask: 'Shall I make a sample from one of your client templates?', landing: 'https://canvascub-local.safeshield-api.workers.dev' },
    ],
    rule: { find_owner: true },
    // Nothing goes out while the site is still on its temporary address.
    paused: true, paused_reason: 'canvascub.com is not connected yet, so emails would link to a temporary address. Change the website here once it is, then press Resume.',
    radar: radar(['bannerbear alternative', 'generate images from csv', 'bulk create product images from spreadsheet', 'automate social media images n8n', 'image generation api templates'],
      ['n8n', 'ecommerce', 'shopify', 'automation'], ['Bannerbear', 'Templated', 'Placid', 'Canva bulk create'], { sources: { reddit: true, forums: true, x: true, linkedin: false, hn: true, bluesky: false } }),
  }),
  app({
    id: 'commission', name: 'Commission Paycheck', site: 'https://commissionpaycheck.com',
    price: 'Free commission calculator. Spreadsheet $17 once, or the Kit (phone app, web app and spreadsheet) $27 once. 7-day refund.',
    buyer: 'US real estate brokers, team leads and agent coaches who look after newer agents. Agents are the ones who buy.',
    pains: [
      'Commission arrives in lumps and bills do not, so newer agents run short between closings.',
      'Agents see the gross commission and forget the split, fees, taxes and costs.',
    ],
    proof: [
      'A free calculator shows what an agent keeps after split, fees, tax set-aside and costs.',
      'The Kit turns uneven commission into the same planned paycheck each month. It does the math; the agent moves the money.',
      'A live demo with example data is on the site.',
    ],
    offer: 'The free commission calculator, to share with new agents.',
    never: ['It never pays, holds or moves money. Say it calculates.', 'Do not give tax or financial advice.', 'Do not present Marcus or Jess as real people.'],
    angles: [{ id: 'newagents', name: 'For your newer agents', hook: 'A free calculator that shows a new agent what a commission check really leaves them.' }],
    segments: [
      { id: 'brokers', name: 'Independent brokerages and teams', ask: 'Would it be useful for your newer agents?', landing: 'https://commissionpaycheck.com' },
      { id: 'coaches', name: 'Agent coaches and schools', ask: 'Would it be useful for your students?', landing: 'https://commissionpaycheck.com' },
    ],
    rule: { find_owner: true },
    radar: radar(['budgeting on commission income realtor', 'how much to set aside for taxes real estate agent', 'new real estate agent broke between closings', 'commission split calculator', 'irregular income budget agent'],
      ['realtors', 'RealEstate', 'personalfinance'], ['spreadsheets', 'YNAB']),
  }),
];
export const NEW_RADAR = Object.fromEntries(NEW_APPS.map(p => [p.id, p.radar]));
