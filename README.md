# BOUNTY ($BNTY) website

Multi-page site for BOUNTY, a utility token and bounty board for the Xeris ecosystem.
Built with Vite, three.js, GSAP and Lenis. No framework and no backend.

## Run

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # static output in dist/
npm run preview   # serve the built site
```

`dist/` is plain static files and can go on any static host (Vercel, Netlify, Cloudflare Pages, S3).
Serve it over HTTPS.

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

The sample bounties in `src/js/data.js` are labelled as samples on the site. Replace them with
real, moderated listings when they exist.

## Wallet integration

`src/js/core/wallet.js` follows the official `xeris-sdk` provider interface:

- The provider is `window.xeris` (or `window.solana` only when it reports `isXeris`).
- The site only reads the public address and the XRS balance. It never asks for a seed phrase or
  private key, and it never sends a transaction.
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
