/* Shared markup builders. */
import { CATEGORIES } from '../data.js';
import { STATUS, STATUS_TEXT } from '../config.js';
import { icon } from './icons.js';
import { esc, hourglass, avatars, likeButton } from './fx.js';
import { store } from './store.js';

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const chip = (status, text) => `<span class="chip ${status}">${esc(text || STATUS_TEXT[status] || status)}</span>`;
export const statusChip = (key) => chip(STATUS[key].status);
const BSTATUS = { open: 'Open', claimed: 'Claimed', review: 'In review', complete: 'Complete' };

export function bountyCard(b, { sample = true } = {}) {
  const c = CAT[b.category] || CATEGORIES[0];
  const appl = Array.from({ length: b.applicants }, (_, i) => ({ i: String.fromCharCode(65 + ((i * 7 + b.id.length) % 26)) + String.fromCharCode(65 + ((i * 3 + 11) % 26)), tip: `Sample applicant ${i + 1}` }));
  return `<article class="bcard" data-tilt="5" data-id="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.title)}. Open details" style="--c:${c.hue}">
    <div class="top">
      <span class="cat"><i></i>${esc(c.name)}</span>
      <span class="status-pill ${b.status}">${BSTATUS[b.status] || b.status}</span>
      ${sample ? '<span class="chip sample">Sample</span>' : ''}
      <span class="reward">${b.reward.toLocaleString('en-US')}<small>${esc(b.asset)}</small></span>
    </div>
    <h3>${esc(b.title)}</h3>
    <div class="meta"><span>${icon('users')}${esc(b.sponsor)}</span><span>${hourglass()}${b.daysLeft} day${b.daysLeft === 1 ? '' : 's'} left</span></div>
    <div class="foot">${avatars(appl, 4)}<small class="muted">${b.applicants} applicant${b.applicants === 1 ? '' : 's'}</small>${likeButton(store.isSaved(b.id))}</div>
  </article>`;
}

export function statusBoard(keys) {
  return keys.map((k) => `<div class="row"><span>${esc(STATUS[k].label)}</span>${statusChip(k)}</div>`).join('');
}
