# BOUNTY ($BNTY) website

Multi-page site for BOUNTY, a utility token and bounty board for the Xeris ecosystem.
Built with Vite, three.js, GSAP and Lenis, with a marketplace API (Node, Postgres) for posting,
funding, applying, submitting, reviewing and paying bounties, plus private security reports.

## Run

```bash
npm install
npm run dev       # http://localhost:5173 (site + API)
npm test          # API tests: permissions, money, state machines, abuse cases
npm run build     # static output in dist/
npm run preview   # serve the built site + API
```

Locally the API uses an embedded Postgres (PGlite) stored in `.data/pglite` (git-ignored). Delete
that folder to reset the demo data. The first start seeds demo data and can take a minute.

## Deploy on Vercel

The site is static; the API is one Vercel function (`api/index.js`, routed by `vercel.json`).

**For real use, add a Postgres database.** In Vercel: Storage → Marketplace → Neon (Postgres) →
connect to this project. That sets `DATABASE_URL`. Then run the migrations once:

```bash
DATABASE_URL=... npm run db:migrate
```

Without `DATABASE_URL` the API runs in **preview mode**: an in-memory database with demo accounts
and test payments. Preview data is not saved and can reset at any time, and each server instance
has its own copy. Never use preview mode for real money.

### Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | Postgres connection string | unset → preview mode |
| `BNTY_DEMO` | `1` shows demo accounts and seeds demo data | on in preview, off with a database |
| `BNTY_TEST_PAYMENTS` | `1` allows test payments (labelled "no real value") | follows `BNTY_DEMO` |
| `ADMIN_WALLETS` | Comma-separated bootstrap admins, promoted when they sign in (logged). Keep it short; add other admins by invitation. To revoke a listed admin, remove them from this list too. | empty |
| `TREASURY_WALLET` | Treasury address for real funding and payouts (can also be set in Admin → Settings) | empty → real funding closed |
| `XERIS_PAYMENTS_ENABLED` | `1` turns on "Pay with Xeris Wallet" and automatic on-chain confirmation | off |
| `XERIS_EXPLORER_URL` | Explorer **API** base used to confirm transfers. Mainnet: `https://explorer-api.xerisweb.com` (the API behind explorer.xerisweb.com). Testnet, trials only: `http://138.197.116.81:50008` | empty |
| `XERIS_NETWORK`, `XERIS_MIN_CONFIRMATIONS` | Network name and confirmations | `xeris`, `1` |

### Xeris wallet payments and automatic confirmation

- **Paying:** sponsors fund, and admins send payouts, with one click. The official Xeris Wallet pops up
  and the user approves the transfer there. The site builds the same native-transfer transaction as
  `xeris-sdk` 4.0.0 (`src/js/core/xeristx.js`, checked byte-for-byte against the SDK). The server
  never holds a key and never sends money by itself.
- **Confirming:** the server reads the recipient's history on the explorer
  (`/v2/account/{address}/transactions`) and moves a payment to funded or paid only when the
  signature, sender, recipient, exact amount (integer base units), native-transfer type, confirmed status
  and confirmation depth all match. Anything else stays pending and is noted in the payment history;
  a mismatch or failure alerts the admins. Pages re-check pending transfers on their own.
- **Network guard:** a wallet whose RPC host belongs to the other Xeris network is stopped before sending.
  The server check is the real guard: a transfer on the wrong network never appears in the verifying
  explorer, so it is never marked paid.
- **Safety nets:** a sent-but-unrecorded signature is kept in the browser so it is recorded, not sent
  twice. Admins cannot send a payout they receive. Automated escrow remains Planned.

## Pages

| Page | File | 3D element | Arrival transition |
|---|---|---|---|
| Home | `index.html` | Live 3D BOUNTY coin with the B mark, planet, orbit debris | Logo portal |
| Bounties | `bounties.html` | Dotted globe radar of open bounties | Blinds |
| Post a bounty | `post.html` | Prism crystal that fills as you complete steps | Pixelate |
| Dashboard | `dashboard.html` | Holographic wallet card that reacts to wallet state | Shatter |
| Tokenomics | `tokenomics.html` | 3D allocation donut | Split screen |
| Roadmap | `roadmap.html` | Helix the camera flies along as you scroll | Push |
| Docs | `docs.html` | Exploded layer stack, one layer per section | Page curl |
| Community | `community.html` | Particle constellation that forms the B | Kaleidoscope |
| Bounty detail | `bounty.html?id=` | Contract seal whose ring lights up with the lifecycle | Iris |
| Security reports | `report.html` | Glass shield tinted by severity | Scanlines |
| Admin console | `admin.html` | Control grid; amber bars need attention | Tile grid |

## Marketplace

- **Flow:** draft → confirm terms and fee → fund (test, manual or Xeris) → funding verified → publish
  → apply or claim → submit (receipt) → review (approve, revise, reject) → payout obligation → paid
  once verified → complete. Disputes freeze the item until an admin resolves them.
- **Fees:** fixed per bounty when terms are confirmed. Default 10% deducted: a 100 XRS budget pays
  90 XRS to the contributor and 10 XRS to the platform. Money is stored as integers in base units.
- **Payment labels:** test "Test transaction — no real value.", manual "Manually verified — not
  automated escrow.", Xeris "Pending until independently confirmed." (confirmed automatically on an exact on-chain match)
- **Security programs:** need verified written authorization before publishing; reports are private
  to the researcher, the owner and named reviewers. Admins see metadata only.
- **Security model:** sign-in by signed message (no transaction), httpOnly session cookie, CSRF
  header, fresh signature for sensitive admin actions, all rules enforced on the server, audit log.
  See `docs/AUDIT.md`.

## Before launch: things to fill in or verify

Everything is in `src/js/config.js`.

- **`token.created`, `token.tokenId`, `token.decimals`**: leave as is until the token exists and
  is verified on the explorer. The site shows "Not created" / "To be confirmed" until then.
- **`network.expectedRpcIncludes`**: set to a substring of the mainnet RPC URL once confirmed, so the
  dashboard can flag the wrong network. `null` means any network the wallet reports is accepted.
- **`network.explorerTxUrl`**: explorer link template for transactions, e.g. `https://…/tx/{sig}`.
- **`walletInstallUrl`**: the Chrome Web Store listing for the official Xeris Wallet
  (publisher: Xeris Technologies LLC). Re-check it before launch.
- **`links`**: X, Telegram, Discord, GitHub and support email. Leave each one `''` until the team
  controls the account. Blank links show as "Not yet verified" and are never clickable.
- **`STATUS`**: the Live / Pilot / Planned label for every feature. Change a label only when the
  feature actually works.

Bounties now come from the API. The single sample card on the home page (`src/js/data.js`) is
labelled as a sample and is replaced by the top open bounty when one exists.

## Wallet integration

`src/js/core/wallet.js` follows the official `xeris-sdk` provider interface:

- The provider is `window.xeris` (or `window.solana` only when it reports `isXeris`).
- The site reads the public address and XRS balance, and asks the wallet to sign a plain text
  message to sign in. It never asks for a seed phrase or private key and never sends a transaction.
- The balance is read with `getBalance` from the explorer endpoint derived from the wallet's RPC
  URL. If that endpoint is plain HTTP and the site is on HTTPS, the browser blocks it and the
  dashboard shows "Unavailable" instead of a wrong number.

## Rules the content follows

From the project blueprint: every feature is labelled Live, Pilot or Planned; no escrow, profit,
listing or liquidity claims; no implied Xeris endorsement; no unverified links published.
Keep to these when editing copy.

## Debug switches

- `?nobloom` on any URL turns off bloom post-processing (it is off by default anyway).
- `window.__bntyLenis` exposes the smooth-scroll instance in the console.
