/* Server configuration from environment variables. See README "Environment variables". */
const e = process.env;
const flag = (v, dflt) => (v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(String(v)));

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
  adminWallets: String(e.ADMIN_WALLETS || '').split(',').map((s) => s.trim()).filter(Boolean),
  /* Default treasury wallet for manual / Xeris funding. Admins can change it in settings. */
  treasuryWallet: e.TREASURY_WALLET || '',
  /* Xeris on-chain verification stays OFF until the network details are verified (spec section 14). */
  xeris: {
    enabled: flag(e.XERIS_PAYMENTS_ENABLED, false),
    explorerUrl: (e.XERIS_EXPLORER_URL || '').replace(/\/$/, ''),
    network: e.XERIS_NETWORK || 'xeris',
    minConfirmations: Number(e.XERIS_MIN_CONFIRMATIONS || 1),
  },
  sessionDays: Number(e.BNTY_SESSION_DAYS || 7),
  maxUploadBytes: 3 * 1024 * 1024,
};
