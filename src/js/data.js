/* Content data shared by several pages. */

export const CATEGORIES = [
  { id: 'development', name: 'Development', hue: '#2f8cff', tint: '#061a3d', icon: 'code',
    blurb: 'Websites, frontend, backend, full-stack apps, APIs, smart contracts and bug fixing.',
    examples: ['Wallet adapter fixes', 'Indexer scripts', 'Full-stack dApps'] },
  { id: 'security', name: 'Security', hue: '#22d3c5', tint: '#032a2a', icon: 'shield',
    blurb: 'Authorized vulnerability research, bug reports, code review and testnet testing. Only on assets whose owner gave written permission.',
    examples: ['Private vulnerability reports', 'Smart contract review', 'Testnet test passes'] },
  { id: 'design', name: 'Design', hue: '#8b7bff', tint: '#140f3d', icon: 'pen',
    blurb: 'Logos, branding, UI/UX, website design, graphics and marketing assets.',
    examples: ['Landing page mockups', 'Brand kits', 'Explainer motion'] },
  { id: 'research', name: 'Research', hue: '#7fd4ff', tint: '#062436', icon: 'flask',
    blurb: 'Ecosystem and technical research, documentation, tutorials and market research.',
    examples: ['Ecosystem maps', 'How-to guides', 'Technical deep dives'] },
  { id: 'community', name: 'Community', hue: '#5b8cff', tint: '#0b1640', icon: 'users',
    blurb: 'Content creation, community management, education and social campaigns.',
    examples: ['AMA recaps', 'Moderation shifts', 'Workshops'] },
];

/* Shown on the home page only if the marketplace API cannot be reached. Labelled as a sample. */
export const SAMPLE_BOUNTY = {
  ref: '', title: 'Test the wallet connect flow on 5 browsers', category: 'development', status: 'open', sponsorName: 'Sample sponsor',
  perPosition: { reward: { display: '225', currency: 'XRS' } }, currency: 'XRS', deadline: new Date(Date.now() + 6 * 864e5).toISOString(), applicants: 3, isTest: true, sample: true,
};

export const ALLOCATIONS = [
  { name: 'Community & contributor rewards', share: 30, tokens: 300_000_000, color: '#2f8cff',
    note: 'Campaigns and ecosystem contributions. Released against published budgets and verified work.' },
  { name: 'Public launch & liquidity', share: 25, tokens: 250_000_000, color: '#7fd4ff',
    note: 'Public distribution and liquidity. Launch method, parameters, fees and LP custody are disclosed.' },
  { name: 'Treasury', share: 15, tokens: 150_000_000, color: '#c4d3ea',
    note: 'Operations, security, hosting, support and grants. Multisig where supported, with public reports.' },
  { name: 'Development team', share: 10, tokens: 100_000_000, color: '#5b5bff',
    note: '12-month cliff, then 36-month linear vesting. Allocation wallet and vesting record disclosed.' },
  { name: 'Ecosystem partners', share: 10, tokens: 100_000_000, color: '#22d3c5',
    note: 'Documented integrations. Proposed 6-month cliff, then 18-month linear vesting.' },
  { name: 'Developer grants', share: 10, tokens: 100_000_000, color: '#a78bfa',
    note: 'Milestone-based grants. Criteria, recipients and disbursements are published.' },
];

export const ROADMAP = [
  { phase: 'Phase 1', when: 'Week 1', focus: 'Public presence',
    items: ['Website, docs and risk page', 'Xeris Wallet connection', 'Token details once verified', 'Support channel', 'Public bounty directory', 'First moderated pilot tasks'] },
  { phase: 'Phase 2', when: 'Weeks 2–4', focus: 'Workflow',
    items: ['Create, claim, submit and review', 'Sponsor and contributor profiles', 'Payment references', 'Notifications', 'Basic analytics'] },
  { phase: 'Phase 3', when: 'Months 2–3', focus: 'Trust',
    items: ['Payment automation where supported', 'Escrow after review', 'Dispute process', 'Reputation history', 'Sponsor tools'] },
  { phase: 'Phase 4', when: '3+ months', focus: 'Expansion',
    items: ['Developer API', 'Partner campaigns', 'Grants', 'Integrations', 'Advanced analytics', 'Governance, subject to review'] },
];

export const WORKFLOW = [
  { t: 'Post & fund', d: 'A sponsor scopes the task, sees the fee breakdown, funds the reward and publishes.' },
  { t: 'Review', d: 'An admin checks it for spam, misleading claims and prohibited tasks.' },
  { t: 'Claim', d: 'A contributor applies or claims. The chosen contributor is recorded.' },
  { t: 'Submit', d: 'The contributor submits evidence and deliverables.' },
  { t: 'Accept', d: 'The sponsor accepts, or requests changes with a written reason.' },
  { t: 'Pay', d: 'The approved reward is paid and independently verified. Nothing shows as paid until it is.' },
  { t: 'Complete', d: 'The bounty is marked complete and the outcome is public.' },
];
