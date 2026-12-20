/* Browser client for the BOUNTY API. Same-origin cookies, a CSRF header on every request,
   and friendly errors. The server is the only authority on permissions, amounts and states. */
export class ApiError extends Error {
  constructor(status, data) { super(data?.message || `Request failed (${status})`); this.status = status; this.code = data?.error; this.field = data?.field; this.data = data; }
}

let slowShown = false;
export async function api(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const slow = setTimeout(() => {
    if (slowShown) return; slowShown = true;
    document.dispatchEvent(new CustomEvent('bnty:slow'));
  }, 3500);
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: { 'X-BNTY-CSRF': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new ApiError(0, { error: 'offline', message: 'Could not reach the BOUNTY server. Check your connection and try again.' });
  } finally { clearTimeout(slow); }
  if (raw) { if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({}))); return res; }
  let data = null;
  try { data = await res.json(); } catch (e) { data = { message: res.status === 404 ? 'The marketplace API is not available on this deployment.' : 'Unexpected server response.' }; }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
export const get = (p) => api(p);
export const post = (p, body = {}, headers) => api(p, { method: 'POST', body, headers });
export const patch = (p, body = {}) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

export const qs = (o) => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null && v !== 'all')).toString(); return s ? `?${s}` : ''; };

/* read a File into base64 for the upload endpoint */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Could not read the file.'));
    r.readAsDataURL(file);
  });
}

export const idemKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
