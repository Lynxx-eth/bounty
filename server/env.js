/* Server configuration from environment variables. See README "Environment variables". */
const e = process.env;
/* tolerate copy-paste noise in the Vercel dashboard: spaces and surrounding quotes */
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim().replace(/^(['"])(.*)\1$/, '$2').trim());
const flag = (v, dflt) => { const c = clean(v); return c === '' ? dflt : /^(1|true|yes|on|enabled)$/i.test(c); };

const databaseUrl = e.DATABASE_URL || e.POSTGRES_URL || '';
const demo = flag(e.BNTY_DEMO, !databaseUrl);

export const ENV = {
  databaseUrl,
  isServerless: !!(e.VERCEL || e.AWS_LAMBDA_FUNCTION_NAME),
  production: e.NODE_ENV === 'production' || !!e.VERCEL,
  pgliteDir: e.BNTY_PGLITE_DIR || null,
  /* Demo mode: seeded test accounts and sample data, one-click demo sign-in. Never real value. */
  demo,
  /* Test payments: simulated transactions labelled "Test transaction — no real value". */
  testPayments: flag(e.BNTY_TEST_PAYMENTS, demo),
  /* Admin bootstrap allowlist (comma separated wallet addresses). Only controlled by whoever deploys. */
  adminWallets: clean(e.ADMIN_WALLETS).split(/[\s,]+/).map((s) => clean(s)).filter(Boolean),
  /* Default treasury wallet for manual / Xeris funding. Admins can change it in settings. */
  treasuryWallet: clean(e.TREASURY_WALLET),
  /* Xeris on-chain verification stays OFF until the network details are verified (spec section 14). */
  xeris: {
    enabled: flag(e.XERIS_PAYMENTS_ENABLED, false),
    explorerUrl: clean(e.XERIS_EXPLORER_URL).replace(/\/+$/, ''),
    /* node that accepts signed transfers (POST /submit); derived from the explorer when unset */
    rpcUrl: clean(e.XERIS_RPC_URL).replace(/\/+$/, ''),
    network: e.XERIS_NETWORK || 'xeris',
    minConfirmations: Math.max(1, Number(clean(e.XERIS_MIN_CONFIRMATIONS)) || 1),
  },
  sessionDays: Number(e.BNTY_SESSION_DAYS || 7),
  maxUploadBytes: 3 * 1024 * 1024,
};
