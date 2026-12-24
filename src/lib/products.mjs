import { NEW_APPS, NEW_RADAR } from './apps.mjs';

// What Conversations listens for, per product. Merged into a product the first time it lacks it.
export const RADAR_DEFAULTS = {
  keephoa: {
    on: true,
    sources: { reddit: true, forums: true, x: false, linkedin: false, hn: false, bluesky: false },
    keywords: [
      'hoa treasurer spreadsheet', 'new hoa treasurer help', 'self managed hoa accounting', 'hoa accounting software',
      'hoa bookkeeping quickbooks', 'taking over as hoa treasurer', 'tracking hoa dues', 'hoa reserve fund tracking',
      'condo association bookkeeping', 'hoa financial report template', 'small hoa software', 'payhoa alternative',
      'hoa treasurer handoff', 'hoa owes dues tracking', 'volunteer treasurer hoa',
    ],
    subreddits: ['HOA', 'condo', 'homeowners', 'RealEstate', 'Bookkeeping'],
    forumDomains: ['quora.com'],
    competitors: ['spreadsheets', 'QuickBooks', 'PayHOA', 'MoneyMinder', 'a management company'],
    voice: '',
  },
  pdfmacro: {
    on: false,
    sources: { reddit: true, forums: true, x: true, linkedin: false, hn: true, bluesky: false },
    keywords: [
      'redact pdf without uploading', 'pdf redaction not working', 'redacted text still visible pdf', 'acrobat subscription too expensive',
      'offline pdf editor', 'pdf editor no subscription', 'merge pdf without uploading', 'pdf tool for law firm',
    ],
    subreddits: ['Lawyertalk', 'paralegal', 'LawFirm', 'pdf', 'smallbusiness'],
    forumDomains: ['quora.com', 'stackexchange.com'],
    competitors: ['Adobe Acrobat', 'Smallpdf', 'iLovePDF', 'Foxit'],
    voice: '',
  },
  ringsparrow: {
    on: false,
    sources: { reddit: true, forums: false, x: true, linkedin: false, hn: false, bluesky: false },
    keywords: [
      'missed calls losing customers', 'missed call text back', 'gohighlevel too expensive', 'business texting app',
      'podium alternative', 'text customers from business number', 'crm for small contractor',
    ],
    subreddits: ['smallbusiness', 'HVAC', 'Plumbing', 'Contractor', 'msp', 'gohighlevel'],
    forumDomains: [],
    competitors: ['GoHighLevel', 'Podium', 'SimpleTexting', 'Textline'],
    voice: '',
  },
  nodstage: {
    on: false,
    sources: { reddit: true, forums: true, x: true, linkedin: true, hn: false, bluesky: false },
    keywords: [
      'client feedback tool for designers', 'clients send feedback everywhere', 'too many revision rounds', 'scope creep revisions client',
      'client portal for agency', 'client portal for design studio', 'change order template design', 'how to charge for extra revisions',
      'proofing tool for agency', 'agency project management tool', 'too many tools agency', 'all in one tool for creative agency',
      'invoice extra work client', 'client approval workflow design', 'video review tool for clients',
    ],
    subreddits: ['graphic_design', 'web_design', 'agency', 'freelance', 'videography', 'editors', 'branding', 'smallbusiness'],
    forumDomains: ['quora.com'],
    competitors: ['email threads', 'spreadsheets', 'separate proofing, project and invoicing tools'],
    voice: '',
  },
  ...NEW_RADAR,
};

// Starting product files. Loaded into the database the first time the app opens.
// After that, edit them on the Products screen; these defaults are never re-applied.
// Every sentence the writer produces must trace back to these fields, so keep them true.

export const SEED_PRODUCTS = [
  {
    id: 'pdfmacro',
    name: 'PDFMacro',
    site: 'https://pdfmacro.com',
    price: '$79 once for one person, $149 once for three, plus tax. No subscription. The first 5 files are free with no account. 30-day refund.',
    buyer: 'Solo and small law firms. Start with family law, then immigration, personal injury, estate planning and bankruptcy.',
    pains: [
      'Filings must have account numbers, birth dates and minors\' names blacked out, and a black box drawn over text can leave the text underneath copyable.',
      'Uploading client files to online PDF tools sits badly with the duty of confidentiality.',
      'Acrobat costs a subscription every month for features a small firm uses a few times a week.',
    ].join('\n'),
    proof: [
      'Finds numbers across a whole folder of PDFs. You check each page, then save. Confirmed redactions remove the text under the box.',
      'Files are processed in the browser on the user\'s own computer. Nothing is uploaded.',
      'Works offline after loading.',
      'Stamps and renames a whole folder of PDFs in one go.',
    ].join('\n'),
    offer: '$79 once. Try 5 files free first, with no account.',
    never_say: [
      'Do not claim any customer count, testimonial, firm name, award or endorsement.',
      'Do not state what any ethics rule or court rule requires beyond: many courts require personal identifiers to be redacted from filings.',
      'Do not say it is "certified", "court-approved" or "compliant".',
      'Never say redaction is automatic, complete or guaranteed. The person checks every page before saving.',
      'Do not say "AI".',
    ].join('\n'),
    angles: [
      { id: 'leak', name: 'Redaction that removes the text', hook: 'Black boxes that leave the text underneath are a known embarrassment; PDFMacro removes the text itself.' },
      { id: 'local', name: 'Client files never uploaded', hook: 'Online PDF tools upload client files; PDFMacro works entirely on their own computer.' },
      { id: 'cost', name: 'One price instead of a subscription', hook: 'Acrobat is a monthly bill; PDFMacro is $79 once.' },
    ],
    segments: [
      { id: 'family', name: 'Family law', ask: 'Worth a 2-minute video showing it on a sample filing?', landing: 'https://pdfmacro.com' },
      { id: 'immigration', name: 'Immigration', ask: 'Worth a 2-minute video showing it on a sample filing?', landing: 'https://pdfmacro.com' },
      { id: 'pi', name: 'Personal injury', ask: 'Worth a 2-minute video showing it on a sample filing?', landing: 'https://pdfmacro.com' },
    ],
    rules: {
      steps: 3, gaps: [0, 3, 7], words: [120, 70, 50],
      links: [0, 0, 1], tracking: false, min_score: 3,
      reason_line: '', need_own_domain_email: false, rest_days: 90,
    },
    from_name: '',
    postal_address: '',
    radar: RADAR_DEFAULTS.pdfmacro,
  },
  {
    id: 'keephoa',
    name: 'KeepHOA',
    site: 'https://keephoa.com',
    price: '$149 once for the first 100 associations, then $199. No per-unit fees.',
    buyer: 'Volunteer treasurers of self-managed HOAs and condo associations.',
    pains: [
      'Dues tracked in spreadsheets, with no clear record of what each home owes.',
      'When the treasurer changes, the books and history get lost or arrive as a pile of files.',
      'HOA software is usually a monthly subscription priced per unit.',
    ].join('\n'),
    proof: [
      'Double-entry books with separate operating and reserve funds.',
      'Books live in the HOA\'s own Google Drive or on the treasurer\'s computer. Nothing is stored on KeepHOA\'s servers.',
      'A single handoff file the next treasurer opens with no account.',
      'Owner statements, late letters, board packet and year-end reports as PDFs.',
    ].join('\n'),
    offer: '$149 once (first 100 associations), then $199.',
    never_say: [
      'Do not claim any customer count, testimonial or endorsement.',
      'Do not say it processes payments or autopay: it does not.',
      'Do not say it is reserve-study software.',
      'Outside Colorado, do not assume the HOA is self-managed: say "if your board handles the books yourselves".',
    ].join('\n'),
    angles: [
      { id: 'handoff', name: 'Clean treasurer handoff', hook: 'When the treasurer changes, the next one opens one file with the whole history.' },
      { id: 'spreadsheet', name: 'Out of the spreadsheet', hook: 'Who owes what, per home, without a spreadsheet.' },
      { id: 'once', name: 'Bought once, no per-unit fee', hook: 'One price for the association instead of a monthly per-unit fee.' },
    ],
    segments: [
      { id: 'colorado', name: 'Colorado registry', ask: 'Want to see what the year-end handoff looks like?', landing: 'https://keephoa.com' },
      { id: 'virginia', name: 'Virginia registry', ask: 'Want to see what the year-end handoff looks like?', landing: 'https://keephoa.com' },
      { id: 'managers', name: 'Management companies', ask: 'Would this be useful for the self-managed boards you advise?', landing: 'https://keephoa.com' },
    ],
    rules: {
      steps: 2, gaps: [0, 7], words: [110, 60],
      links: [1, 1], tracking: true, min_score: 0,
      reason_line: 'I found this address on the {state} public HOA registry.',
      need_own_domain_email: false, rest_days: 0,
    },
    from_name: '',
    postal_address: '',
    radar: RADAR_DEFAULTS.keephoa,
  },
  {
    id: 'ringsparrow',
    name: 'RingSparrow',
    site: 'https://ringsparrow.com',
    price: '$79 once for one business. Agency $158 (3 client workspaces). Agency Pro $237 (10 workspaces, white label). Free level: 100 sends a month.',
    buyer: 'Trades and local businesses that live on phone calls; marketing agencies that resell a CRM to clients.',
    pains: [
      'Trades: calls land while their hands are full, and the caller rings the next company.',
      'Agencies: they pay $97 a month or more for a CRM they resell, for ever.',
    ].join('\n'),
    proof: [
      'Missed-call text-back sends their own message the moment a call goes unanswered.',
      'AI replies to texts and website chat, booking page with Google Calendar sync, campaigns, workflows, review requests.',
      'Customer list stays on their computer or in their own Google Drive. No monthly fee.',
      'Bring your own Twilio, SignalWire, Telnyx or Plivo account; a guide walks through US carrier approval (A2P).',
      'Team members unlimited. Agency licences add client workspaces; Agency Pro adds white label.',
    ].join('\n'),
    offer: 'Free level of 100 sends a month to try it. $79 once for one business; Agency $158; Agency Pro $237.',
    never_say: [
      'Do not claim any customer count, testimonial or endorsement.',
      'Never say "I called you and you did not answer" unless the prospect record says a test call was made.',
      'Do not say texting is free: they pay their carrier\'s rates.',
      'Do not say it builds websites or funnels.',
    ].join('\n'),
    angles: [
      { id: 'missed', name: 'Missed call, instant text', hook: 'The caller gets a text before they ring the next company.' },
      { id: 'nomonthly', name: 'No monthly fee', hook: 'Pay once instead of a monthly inbox tool.' },
      { id: 'resell', name: 'Resell without the monthly bill', hook: 'Client workspaces and white label on a one-time licence, instead of $97+ a month.' },
    ],
    segments: [
      { id: 'trades', name: 'Trades', ask: 'Want me to send a 2-minute walkthrough?', landing: 'https://ringsparrow.com/#calls' },
      { id: 'agencies', name: 'Agencies', ask: 'Want me to send a 2-minute walkthrough of the agency side?', landing: 'https://ringsparrow.com/#compare' },
    ],
    rules: {
      steps: 3, gaps: [0, 4, 9], words: [90, 60, 40],
      links: [0, 0, 1], tracking: false, min_score: 4,
      reason_line: '', need_own_domain_email: true, rest_days: 0,
    },
    from_name: '',
    postal_address: '',
    radar: RADAR_DEFAULTS.ringsparrow,
  },
  {
    id: 'nodstage',
    name: 'Nodstage',
    site: 'https://nodstage.com',
    price: 'Free plan for 1 person. Freelancer $15/mo or $144/yr (1 person), Studio $69/mo or $660/yr (5 people), Agency $179/mo or $1,716/yr (25 people). Extra seats $9/mo billed yearly. Clients are always free. 14-day trial.',
    buyer: 'Owners of creative studios with 1 to 10 people: branding and design studios, web agencies, video and motion studios.',
    pains: [
      'Client feedback arrives in emails, voice notes, screenshots and chat, and someone has to turn it into a list of changes.',
      'Extra rounds and extra work slip in without being priced, because nothing connects the request to the invoice.',
      'The studio runs on separate tools for leads, proposals, projects, proofing and invoices, and copies information between them.',
    ].join('\n'),
    proof: [
      'A branded client portal where clients review work and leave feedback by comment, voice, video or drawing on the file, without creating an account.',
      'Client comments become tasks for the team.',
      'Change orders: extra work is priced, approved by the client and lands on the invoice.',
      'Pipeline, booking, proposals, projects and tasks, invoices and payments, testimonials, reports and automations in one workspace.',
      'Free to sign up. Proposals, contracts, the pipeline and booking are on the Studio and Agency plans.',
    ].join('\n'),
    offer: 'Free to sign up.',
    never_say: [
      'Do not claim any customer count, studio name, testimonial, review or endorsement.',
      'Do not name or criticise any competitor.',
      'Do not say "AI".',
      'Do not promise time or money saved as a number.',
      'Do not say it integrates with a specific tool unless the product file lists it.',
    ].join('\n'),
    angles: [
      { id: 'feedback', name: 'Feedback in one place', hook: 'Client feedback lands on the work itself, as comments, voice or drawings, and becomes tasks; clients never make an account.' },
      { id: 'rounds', name: 'Extra rounds get paid', hook: 'Extra work becomes a change order the client approves, and it lands on the invoice.' },
      { id: 'connected', name: 'The whole studio connected', hook: 'Lead, proposal, project, feedback and invoice in one workspace instead of five tools.' },
    ],
    segments: [
      { id: 'design', name: 'Design and branding studios', ask: 'Worth a 2-minute video of a client leaving feedback on a logo round?', landing: 'https://nodstage.com' },
      { id: 'web', name: 'Web agencies', ask: 'Worth a 2-minute video of a client marking up a page and it becoming tasks?', landing: 'https://nodstage.com' },
      { id: 'video', name: 'Video and motion studios', ask: 'Worth a 2-minute video of a client leaving notes on a cut?', landing: 'https://nodstage.com' },
    ],
    rules: {
      steps: 3, gaps: [0, 4, 9], words: [90, 60, 40],
      links: [0, 0, 1], tracking: true, min_score: 3,
      reason_line: '', need_own_domain_email: true, rest_days: 90, find_owner: true,
    },
    from_name: '',
    postal_address: '',
    radar: RADAR_DEFAULTS.nodstage,
  },
  ...NEW_APPS,
];
