/* Shared interactive pieces for the marketplace pages: busy buttons, uploads, file links,
   dispute and note modals, field errors. Every rule is still enforced by the server. */
import { post, fileToBase64, ApiError } from './api.js';
import { withStepUp, formModal, session } from './session.js';
import { $, $$, esc, toast, shake } from './fx.js';
import { icon } from './icons.js';
import { fmtBytes } from './ui.js';

/* run an API action from a button: busy state, step-up retry, toast */
export async function act(btn, fn, okMsg) {
  if (btn && btn.getAttribute('aria-busy') === 'true') return undefined;
  if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
  try {
    const r = await withStepUp(fn);
    if (okMsg) toast(okMsg, 'ok');
    return r ?? true;
  } catch (e) {
    if (e.message !== 'Cancelled.') { toast(e.message, 'bad', 6000); btn && shake(btn); }
    return undefined;
  } finally {
    if (btn && btn.isConnected) { btn.removeAttribute('aria-busy'); btn.disabled = false; }
  }
}

/* show a server validation error on the matching field (data-f="name") */
export function fieldError(form, e) {
  $$('.field.invalid', form).forEach((f) => f.classList.remove('invalid'));
  if (!(e instanceof ApiError) || !e.field) return false;
  const f = form.querySelector(`[data-f="${e.field}"]`)?.closest('.field');
  if (!f) return false;
  f.classList.add('invalid');
  const er = f.querySelector('.err'); if (er) er.textContent = e.message;
  shake(f); f.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}

/* file links: downloads go through the API, which checks access every time */
export function fileLinks(files = []) {
  if (!files.length) return '';
  return `<div class="files">${files.map((f) => `<a class="file-chip" href="/api/files/${encodeURIComponent(f.id)}" target="_blank" rel="noopener" download="${esc(f.name)}">${icon('doc')}${esc(f.name)}<small class="muted">${fmtBytes(f.size)}</small></a>`).join('')}</div>`;
}

/* drag-and-drop uploader. Files upload immediately and are attached by id on submit. */
export function uploader(host, purpose, { max = 5 } = {}) {
  const cfg = session().config || {};
  const exts = (cfg.allowedUploads || ['png', 'jpg', 'pdf', 'txt', 'md']).map((x) => `.${x}`).join(',');
  const maxMb = cfg.maxUploadMb || 3;
  const items = [];
  host.innerHTML = `<label class="dropzone" tabindex="0">${icon('upload')}<span><b>Drop files</b> or click to choose</span><small>${esc(exts.replace(/,/g, ' '))} · up to ${maxMb} MB each · ${max} files</small><input type="file" multiple accept="${esc(exts)}" hidden></label><div class="files" style="margin-top:8px"></div>`;
  const dz = $('.dropzone', host), input = $('input', host), list = $('.files', host);
  const draw = () => {
    list.innerHTML = items.map((it, i) => `<span class="file-chip">${it.state === 'up' ? '<span class="loading-line" style="width:30px"></span>' : icon(it.state === 'ok' ? 'check' : 'alert')}${esc(it.name)}<small class="muted">${fmtBytes(it.size)}</small><button type="button" aria-label="Remove ${esc(it.name)}" data-rm="${i}">${icon('close')}</button></span>`).join('');
    $$('[data-rm]', list).forEach((b) => { b.onclick = () => { items.splice(+b.dataset.rm, 1); draw(); }; });
  };
  async function add(files) {
    for (const f of files) {
      if (items.length >= max) { toast(`You can attach up to ${max} files.`, 'bad'); break; }
      if (f.size > maxMb * 1048576) { toast(`${f.name} is larger than ${maxMb} MB.`, 'bad'); continue; }
      const it = { name: f.name, size: f.size, state: 'up', id: null };
      items.push(it); draw();
      try {
        const r = await post('/files', { purpose, name: f.name, data: await fileToBase64(f) });
        it.id = r.file.id; it.state = 'ok';
      } catch (e) { it.state = 'bad'; toast(`${f.name}: ${e.message}`, 'bad', 6000); items.splice(items.indexOf(it), 1); }
      draw();
    }
  }
  input.onchange = () => { add([...input.files]); input.value = ''; };
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => add([...(e.dataTransfer?.files || [])]));
  return {
    ids: () => items.filter((i) => i.state === 'ok').map((i) => i.id),
    busy: () => items.some((i) => i.state === 'up'),
    reset: () => { items.length = 0; draw(); },
  };
}

/* a modal with a form; resolves with the FormData-like object or null */
export function modalForm({ title, intro = '', fields, cta = 'Submit', danger = false, ic = 'pen', submit }) {
  return new Promise((resolve) => {
    const bg = formModal(`<div class="m-ic${danger ? ' danger' : ''}">${icon(ic)}</div><h3>${esc(title)}</h3>${intro ? `<p class="muted">${intro}</p>` : ''}
      <form class="inline-form" novalidate>${fields}<p class="m-err" role="alert"></p>
      <div class="m-actions"><button class="btn btn-ghost" type="button" data-no>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="submit">${esc(cta)}</button></div></form>`);
    const form = $('form', bg), err = $('.m-err', bg), go = $('button[type="submit"]', bg);
    bg.__cancel = () => { bg.__close(); resolve(null); };
    $('[data-no]', bg).onclick = () => bg.__cancel();
    form.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = '';
      const data = Object.fromEntries([...form.querySelectorAll('[name]')].map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value.trim()]));
      if (!submit) { bg.__close(); resolve(data); return; }
      go.setAttribute('aria-busy', 'true'); go.disabled = true;
      try { const r = await withStepUp(() => submit(data, form)); bg.__close(); resolve(r ?? data); }
      catch (ex) { if (ex.message !== 'Cancelled.') { if (!fieldError(form, ex)) err.textContent = ex.message; shake(go); } }
      finally { go.removeAttribute('aria-busy'); go.disabled = false; }
    };
    bg.__form = form;
  });
}

export const field = (name, label, { type = 'text', ph = '', help = '', area = false, req = false, value = '', min = 0, attrs = '' } = {}) => `
  <div class="field"><label for="mf-${name}">${esc(label)}${req ? '' : ' <span class="muted" style="font-weight:500">(optional)</span>'}</label>
  <div class="input">${area ? `<textarea id="mf-${name}" name="${name}" data-f="${name}" placeholder="${esc(ph)}" ${min ? `minlength="${min}"` : ''} ${attrs}>${esc(value)}</textarea>` : `<input id="mf-${name}" name="${name}" data-f="${name}" type="${type}" placeholder="${esc(ph)}" value="${esc(value)}" ${attrs}>`}</div>
  ${help ? `<span class="help">${help}</span>` : ''}<span class="err"></span></div>`;

/* dispute: any party can raise one on a bounty, a submission or a payment */
export function disputeModal({ bounty, submissionId = null, payment = '' }) {
  return modalForm({
    title: 'Open a dispute', ic: 'flag', cta: 'Open dispute',
    intro: 'An administrator reviews the evidence from both sides and decides. While a dispute is open the related work or payment is frozen. Every step is logged.',
    fields: field('reason', 'What went wrong?', { area: true, req: true, ph: 'Describe the problem, what you expected, and link any evidence (at least 20 characters).' }),
    submit: (d) => post('/disputes', { bounty, ...(submissionId ? { submissionId } : {}), payment, reason: d.reason }),
  }).then((r) => { if (r) toast('Dispute opened. An administrator will review it.', 'ok'); return r; });
}

/* a short note prompt (reject reasons, revision requests) */
export function noteModal({ title, label, cta, danger = false, min = 0, ph = '', ic = 'pen', intro = '' }) {
  return modalForm({ title, intro, ic, cta, danger, fields: field('note', label, { area: true, req: min > 0, ph }) })
    .then((d) => {
      if (!d) return null;
      if (d.note.length < min) { toast(`${label} must be at least ${min} characters.`, 'bad'); return null; }
      return d.note;
    });
}

export const shortAddr = (a) => (a ? `${a.slice(0, 5)}…${a.slice(-4)}` : '');
export const eventsList = (events = []) => events.length
  ? `<ul class="events">${events.map((e) => `<li><span><b>${esc((e.to_status || '').replace(/_/g, ' '))}</b>${e.note ? ` · ${esc(e.note)}` : ''} <span class="mono-s">${new Date(e.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span></li>`).join('')}</ul>`
  : '';
