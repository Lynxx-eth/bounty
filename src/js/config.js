/* ============================================================
   BOUNTY (BNTY) site configuration.
   Everything that must be VERIFIED before launch lives here.
   Leave a value as null / '' until it is confirmed. The UI shows
   "pending verification" instead of inventing a value.
   ============================================================ */

export const CONFIG = {
  project: 'BOUNTY',
  ticker: 'BNTY',
  tagline: 'Work gets rewarded. Contributions get paid.',

  /* Token. Fill in only after the token exists and is verified on the explorer. */
  token: {
    created: false,            // flip to true after mainnet creation is verified
    tokenId: null,             // e.g. the verified token / mint address
    decimals: null,            // confirm against the Xeris token standard
    maxSupply: 1_000_000_000,  // proposed maximum supply
  },

  /* Network. The wallet reports its own RPC URL. When expectedRpcIncludes is set,
     any other network is shown as "wrong network". */
  network: {
    name: 'Xeris',
    expectedRpcIncludes: null, // e.g. 'mainnet' once the official mainnet RPC is confirmed
    explorerTxUrl: null,       // e.g. 'https://explorer.example/tx/{sig}' once confirmed
    lamportsPerXrs: 1_000_000_000, // from the official xeris-sdk (9 decimals)
  },

  /* Official Xeris Wallet listing (publisher: Xeris Technologies LLC). Re-check before launch. */
  walletInstallUrl: 'https://chromewebstore.google.com/detail/ccmlhjdbcnifeenckdfdmjnnfkhlahjm',

  /* Community links. Leave '' until the handle is owned and verified.
     Blank links render as "Not yet verified" and are never clickable. */
  links: {
    x: '',
    telegram: '',
    discord: '',
    github: '',
    email: '',      // support / dispute contact
  },
};

/* Live / Pilot / Planned status for every feature (blueprint section 4). */
export const STATUS = {
  website:      { label: 'Website and docs',                       status: 'live' },
  wallet:       { label: 'Xeris Wallet sign-in (signed message)',  status: 'pilot' },
  board:        { label: 'Bounty marketplace: post, apply, review', status: 'pilot' },
  moderation:   { label: 'Admin moderation, disputes, audit log',  status: 'pilot' },
  security:     { label: 'Private security reports',               status: 'pilot' },
  manualPay:    { label: 'Manually verified payments (not escrow)', status: 'pilot' },
  testPay:      { label: 'Test payments (no real value)',          status: 'pilot' },
  xerisPay:     { label: 'Pay with Xeris Wallet, confirmed on-chain', status: 'pilot' },
  token:        { label: 'BNTY token',                             status: 'planned' },
  bntyRewards:  { label: 'Rewards paid in BNTY',                   status: 'planned' },
  listingFees:  { label: 'BNTY listing fees',                      status: 'planned' },
  featured:     { label: 'Featured placement',                     status: 'planned' },
  escrow:       { label: 'Automated escrow',                       status: 'planned' },
  reputation:   { label: 'Reputation history',                     status: 'planned' },
  governance:   { label: 'Governance',                             status: 'planned' },
  api:          { label: 'Developer API',                          status: 'planned' },
};

export const STATUS_TEXT = { live: 'Live', pilot: 'Pilot', planned: 'Planned' };
