import { boot, gsap, ScrollTrigger } from '../core/site.js';
import { $, $$, RM, esc, toast } from '../core/fx.js';
import { layersScene } from '../three/layers.js';

const TITLES = ['How it works', 'Listing rules', 'Payments', 'Security', 'Risks', 'FAQ', 'Checklist'];
const st = layersScene($('#layers-stage'), TITLES);

/* ---- FAQ ---- */
const FAQ = [
  ['Is BNTY live?', 'No. BNTY is proposed and has not been created. The token ID, decimals and authority settings will be published here only after creation and verification. Anyone selling BNTY before then is not us.'],
  ['Do I need BNTY to use the board?', 'No. Pilot bounties are paid in XRS by sponsors. BNTY utility such as listing fees, featured slots and rewards is Planned and will only be switched on once it works.'],
  ['Which wallet should I use?', 'Use the official Xeris Wallet browser extension. You sign in by signing a short message, which is not a transaction. The site never asks for your seed phrase or private key.'],
  ['Who holds the reward?', 'The sponsor funds the full budget to the BOUNTY treasury before the bounty is published. Approved rewards are sent from the treasury and marked paid only after the transfer is verified. This is manual verification, not automated escrow.'],
  ['What happens if something goes wrong?', 'Open a dispute from the bounty or your dashboard. The related work or payment is frozen while an administrator who is not involved reviews both sides and records the outcome. Every step is in the audit log.'],
  ['What does the fee pay for?', 'During the pilot the platform fee is 10% of the budget, deducted from it: a 100 XRS budget pays 90 XRS to the contributor. You see the exact amounts before you confirm, and the rate is fixed for that bounty.'],
  ['Can I try it without real money?', 'Yes. Preview deployments offer demo accounts and test payments, clearly labelled "Test transaction — no real value". Test amounts never count as real earnings.'],
  ['Is this an official Xeris project?', 'No. BOUNTY is an independent community project built for the Xeris ecosystem. It is not made, endorsed or operated by Xeris Technologies.'],
  ['Will BNTY be listed on exchanges?', 'No listing, liquidity or price is promised. Any launch route will be disclosed before it happens and only if every launch gate passes.'],
  ['Why is a social link missing?', 'Links are only published after the team confirms it controls the account. Until then they are shown as not yet verified, so nobody is sent to an impostor.'],
];
$('#faq-list').innerHTML = FAQ.map(([q, a]) => `<details><summary>${esc(q)}<span class="pm" aria-hidden="true"></span></summary><div class="ans"><p>${esc(a)}</p></div></details>`).join('');

/* smooth open/close: animate height instead of snapping */
$$('#faq-list details').forEach((d) => {
  const sum = d.querySelector('summary'), ans = d.querySelector('.ans');
  sum.addEventListener('click', (e) => {
    if (RM) return;
    e.preventDefault();
    if (d.open) {
      gsap.to(ans, { height: 0, opacity: 0, duration: .35, ease: 'power2.in', onComplete: () => { d.open = false; gsap.set(ans, { clearProps: 'all' }); ScrollTrigger.refresh(); } });
    } else {
      d.open = true;
      gsap.fromTo(ans, { height: 0, opacity: 0 }, { height: 'auto', opacity: 1, duration: .5, ease: 'power3.out', onComplete: () => { gsap.set(ans, { clearProps: 'all' }); ScrollTrigger.refresh(); } });
    }
  });
});

/* ---- checklist (local, never claims official progress) ---- */
const CK = [
  ['Name and ticker conflict check', 'Search for existing BOUNTY or BNTY tokens and trademarks.'],
  ['Domain and social handles secured', 'Only verified handles are linked from this site.'],
  ['Xeris network confirmed', 'The target network, RPC and explorer are live and stable.'],
  ['Official wallet connection tested', 'Connect, disconnect, account change and wrong network states.'],
  ['Token created on testnet', 'Creation path rehearsed end to end.'],
  ['Transfers verified on the explorer', 'Sent, received and indexed correctly.'],
  ['Decimals and metadata confirmed', 'Matches the Xeris token standard.'],
  ['Mint and admin authorities disclosed', 'Published on the tokenomics page before launch.'],
  ['Liquidity or launch route disclosed', 'How, where and with what amounts, or no launch.'],
  ['Risk page and terms published', 'Plain-language risks visible from every page.'],
  ['Legal review completed', 'Required review for the launch jurisdiction.'],
];
const KEY = 'bnty-docs-checklist';
let ticked = new Set();
try { ticked = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { /* ignore */ }
$('#checklist-list').innerHTML = CK.map(([t, d], i) => `<label class="check"><input type="checkbox" data-i="${i}" ${ticked.has(i) ? 'checked' : ''}><span class="box"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span class="txt"><b>${esc(t)}</b>${esc(d)}</span></label>`).join('');
const count = () => { $('#ck-count').textContent = ticked.size; };
$('#ck-total').textContent = CK.length; count();
$('#checklist-list').addEventListener('change', (e) => {
  const i = +e.target.dataset.i;
  e.target.checked ? ticked.add(i) : ticked.delete(i);
  try { localStorage.setItem(KEY, JSON.stringify([...ticked])); } catch (err) { /* ignore */ }
  count();
  if (ticked.size === CK.length) toast('All ticked in your copy. Official status stays on the roadmap.', 'info');
});

boot().then(() => {
  /* explode the stack as the hero scrolls away */
  ScrollTrigger.create({ trigger: '#hero', start: 'top top', end: 'bottom top', onUpdate: (s) => st?.setExplode(0.25 + s.progress * 0.75) });
  st?.setExplode(0.25);

  /* toc scroll spy drives the active layer */
  const links = $$('#toc a');
  $$('.doc-sec').forEach((sec, i) => {
    ScrollTrigger.create({
      trigger: sec, start: 'top 55%', end: 'bottom 55%',
      onToggle: (s) => { if (!s.isActive) return; links.forEach((l, j) => l.classList.toggle('on', j === i)); st?.setActive(i); },
    });
  });
});
