# BOUNTY repository audit (spec section 13)

Date: 20 December 2026. Audited against *BOUNTY Marketplace Build Specification v1.0* before the marketplace upgrade.

## 1. Frontend framework and build tooling
- Vite 8 multi-page app (no framework, vanilla ES modules). Rolldown bundler.
- three.js 0.187 (one 3D scene per page), GSAP 3.15 (ScrollTrigger, SplitText, ScrambleText, MotionPath), Lenis smooth scroll.
- A custom Vite plugin (`vite.config.js`) injects shared partials from `site.partials.js`: `<!-- @head -->`, `<!-- @chrome -->`, `<!-- @footer -->`, `<!-- @pager:id -->`, `{{icon:name}}`, `{{logo}}`.

## 2. Page and component structure
| Page | Script | 3D scene | Transition |
|---|---|---|---|
| index.html | pages/home.js | three/home.js (live 3D logo) | portal |
| bounties.html | pages/bounties.js | three/radar.js (globe) | blinds |
| post.html | pages/post.js | three/prism.js | pixel |
| dashboard.html | pages/dashboard.js | three/holo.js | shatter |
| tokenomics.html | pages/tokenomics.js | three/donut.js | split |
| roadmap.html | pages/roadmap.js | three/helix.js | push |
| docs.html | pages/docs.js | three/layers.js | curl |
| community.html | pages/community.js | three/constellation.js | kaleido |

Shared modules: `core/site.js` (boot, nav, cursor, reveals), `core/fx.js` (micro-interactions), `core/transitions.js`, `core/wallet.js`, `core/store.js`, `core/ui.js`, `core/canvasfx.js`; CSS in `src/css/{base,fx,pages}.css`.

## 3. Backend/API architecture
**None.** The site is fully static. There is no API, no server code and no serverless function.

## 4. Database and data persistence
**None.** `core/store.js` saves drafts, claims, submissions and payment references to `localStorage` on the visitor's device.

## 5. Authentication and wallet integration
- `core/wallet.js` follows the official `xeris-sdk` `XerisDApp` flow: `window.xeris` (or `window.solana` only when `isXeris`), `connect()`, `getRpcUrl()`, `disconnect`/`accountChanged` events.
- XRS balance through JSON-RPC `getBalance` on the explorer port (50008), 1 XRS = 1e9 lamports.
- No server sessions and no signature-based sign-in. The connected address is trusted only in the browser.
- `xeris-sdk` 4.0.0 exposes `provider.signMessage(Uint8Array) → { signature }`, and addresses are base58 ed25519 public keys. That supports server-verified sign-in.

## 6. Existing working features
- All eight pages, transitions, 3D scenes and effects.
- Wallet connect, disconnect and the "remember me" reconnect.
- Wallet panel states: unavailable, disconnected, connecting, connected, wrong network, balance loading/ok/unavailable.
- Bounty board filters, search and sort, plus the detail drawer.
- Five-step post form with validation.
- Dashboard tabs.
- The docs checklist (local only).

## 7. Demo data, local-only state and nonfunctional controls
- `data.js` `SAMPLE_BOUNTIES` are hard-coded and labelled "Sample".
- Claims, submissions, drafts and payment references are local-only and visible to nobody else.
- "Verify" in payments checks only that the explorer returns *a* record. It does not check sender, recipient, amount or asset.
- The post form cannot publish. It only saves locally or copies text.
- No sponsor review, no admin moderation, no disputes and no security reports.

## 8. Hosting and deployment configuration
- GitHub `Lynxx-eth/bounty` (main) is deployed by Vercel as a static Vite build (`npm run build` → `dist`). There was no `vercel.json`.

## 9. Missing capabilities required by the spec
Every backend item:
- Persistent users with server-verified wallet sessions; roles and an admin allowlist.
- Bounty CRUD with server-validated state machines (bounty, application, submission, payment).
- Funding and payment ledger with integer money, fee snapshots, idempotency and duplicate-hash protection.
- Private file storage with allowlisted types and signature checks.
- Private security reports and a reviewer workspace.
- Disputes, notifications, audit logs and rate limits.
- Sponsor, contributor and admin dashboards backed by real data.

## 10. Implementation plan using the existing stack
Keep Vite plus vanilla JS, and keep every page, scene and transition. Add:
- **One Vercel Node function**, `api/index.js`, routed by `vercel.json` (Hobby plans allow 12 functions, so one router keeps this within limits). The same handler is mounted into the Vite dev server, so `npm run dev` runs the full stack.
- **Postgres** through `DATABASE_URL` (Neon, Supabase or Vercel Postgres) in production. **PGlite** (Postgres compiled to WASM) runs locally and in tests, so the same SQL, constraints and transactions run everywhere. Without `DATABASE_URL`, the deployment runs in clearly labelled *preview mode* on an in-memory database that resets.
- Wallet sign-in by signed nonce (ed25519 verified on the server) with httpOnly session cookies.
- New pages: `bounty.html` (detail and workflow), `report.html` (private security reports), `admin.html` (moderation, finance, audit). Each gets its own 3D scene and transition.
- Phases 1–6 as in spec section 11, each tested with `node --test` before moving on.

## 11. Database changes and migration risks
- New schema, so there is no legacy data to migrate. Migrations are numbered SQL files in `server/migrations`, applied in order and recorded in `schema_migrations`.
- Risks:
  - Cold-start migrations on serverless. Mitigation: a Postgres advisory lock plus idempotent SQL. `npm run db:migrate` can be run before deploy.
  - Preview mode is not persistent. It is labelled in the UI on every page.
  - Uploads are stored in Postgres (`bytea`, max 3 MB). This is private by construction, but a large volume needs object storage later.

## 12. Xeris wallet/payment limitations that must be verified
- Mainnet status, official RPC host, chain identifier, token standard, BNTY token id and decimals: **unverified**.
- Transaction format and confirmation/finality rules: `/v2/tx/{sig}` on the explorer returns a record, but its schema (sender, recipient, amount, confirmation) is not documented in the SDK.
- Result: **Xeris on-chain payment verification ships disabled.** Any Xeris-reported payment stays *Pending until independently confirmed*. Manual (admin-verified) and Test (no real value) modes work today.
- `signMessage` is used only for sign-in. The message states that it authorises no transaction.
