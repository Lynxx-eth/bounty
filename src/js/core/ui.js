/* Shared markup builders. */
import { CATEGORIES } from '../data.js';
import { STATUS, STATUS_TEXT } from '../config.js';
import { icon } from './icons.js';
import { esc, hourglass, avatars, likeButton } from './fx.js';
import { store } from './store.js';

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const catOf = (id, cats) => (cats && cats.find((c) => c.id === id)) || CAT[id] || { id, name: id, hue: '#2f8cff', icon: 'grid' };
export const chip = (status, text) => `<span class="chip ${status}">${esc(text || STATUS_TEXT[status] || status)}</span>`;
export const statusChip = (key) => chip(STATUS[key].status);

export const STATE_LABEL = {
  draft: 'Draft', awaiting_funding: 'Awaiting funding', open: 'Open', in_progress: 'In progress', under_review: 'Under review', completed: 'Completed',
  paused: 'Paused', cancelled: 'Cancelled', disputed: 'Disputed', pending: 'Pending', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn',
  submitted: 'Submitted', revision_requested: 'Revision requested', approved: 'Approved', unfunded: 'Unfunded', funding_pending: 'Funding pending', funded: 'Funded',
  payout_pending: 'Payout pending', paid: 'Paid', failed: 'Failed', refunded: 'Refunded', triaging: 'Triaging', needs_info: 'Needs info', duplicate: 'Duplicate',
  out_of_scope: 'Out of scope', resolved: 'Resolved',
};
export const pill = (s) => `<span class="status-pill ${esc(s)}">${esc(STATE_LABEL[s] || String(s).replace(/_/g, ' '))}</span>`;
export const money = (m) => (m ? `${Number(m.display).toLocaleString('en-US', { maximumFractionDigits: 9 })} ${esc(m.currency)}` : '—');
export const testChip = () => '<span class="chip test" title="Test transaction — no real value">Test · no real value</span>';
export const initials = (name) => String(name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export const ava = (name) => `<span class="ava" aria-hidden="true">${esc(initials(name))}</span>`;
export const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export function daysLeft(deadline) {
  const n = Math.ceil((new Date(deadline).getTime() - Date.now()) / 864e5);
  return n < 0 ? 'Deadline passed' : n === 0 ? 'Due today' : `${n} day${n === 1 ? '' : 's'} left`;
}
export const fmtBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const bountyUrl = (ref) => `./bounty.html?id=${encodeURIComponent(ref)}`;

/* bounty card for API bounty views */
export function bountyCard(b, { cats } = {}) {
  const c = catOf(b.category, cats);
  const n = b.applicants || 0;
  const appl = Array.from({ length: Math.min(n, 4) }, (_, i) => ({ i: String.fromCharCode(65 + ((i * 7 + (b.ref || 'x').length) % 26)), tip: `Applicant ${i + 1}` }));
  return `<article class="bcard" data-tilt="5" data-id="${esc(b.ref)}" tabindex="0" role="button" aria-label="${esc(b.title)}. Open details" style="--c:${c.hue}">
    <div class="top">
      <span class="cat"><i></i>${esc(c.name)}</span>
      ${pill(b.status)}
      ${b.security ? '<span class="chip sec">Private reports</span>' : ''}
      ${b.sample ? '<span class="chip sample">Sample</span>' : b.isTest ? '<span class="chip test" title="Test transaction — no real value">Test</span>' : ''}
      <span class="reward">${Number(b.perPosition.reward.display).toLocaleString('en-US')}<small>${esc(b.currency)}</small></span>
    </div>
    <h3>${esc(b.title)}</h3>
    <div class="meta"><span>${icon('users')}${esc(b.sponsorName)}</span><span>${hourglass()}${daysLeft(b.deadline)}</span>${b.positions > 1 ? `<span>${icon('layers')}${b.positions} positions</span>` : ''}</div>
    <div class="foot">${appl.length ? avatars(appl, 4) : ''}<small class="muted">${b.security ? 'Security program' : `${n} applicant${n === 1 ? '' : 's'}`}</small>${likeButton(store.isSaved(b.ref))}</div>
  </article>`;
}

export function statusBoard(keys) {
  return keys.map((k) => `<div class="row"><span>${esc(STATUS[k].label)}</span>${statusChip(k)}</div>`).join('');
}

/* small helpers for rendering API errors next to a form */
export function errText(e) { return e && e.message ? e.message : 'Something went wrong.'; }
