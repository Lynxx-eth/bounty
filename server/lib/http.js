/* Minimal HTTP plumbing shared by the Vercel function and the Vite dev middleware. */
export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
export const badRequest = (msg, extra) => new HttpError(400, 'bad_request', msg, extra);
export const unauthorized = (msg = 'Sign in to continue.') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'You do not have permission to do that.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, 'not_found', msg);
export const conflict = (msg, extra) => new HttpError(409, 'conflict', msg, extra);
export const tooMany = (msg = 'Too many requests. Wait a minute and try again.') => new HttpError(429, 'rate_limited', msg);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
};

export function send(res, status, body, headers = {}) {
  if (res.headersSent) return;
  const isBuf = Buffer.isBuffer(body);
  res.statusCode = status;
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...headers })) res.setHeader(k, v);
  if (isBuf) { res.end(body); return; }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

export async function readJson(req, limit = 6 * 1024 * 1024) {
  // Vercel may have parsed the body already.
  if (req.body !== undefined && req.body !== null && !(req.body instanceof Uint8Array)) {
    if (typeof req.body === 'string') { if (!req.body) return {}; try { return JSON.parse(req.body); } catch (e) { throw badRequest('Request body is not valid JSON.'); } }
    if (typeof req.body === 'object') return req.body;
  }
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'too_large', 'Request body is too large.');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { throw badRequest('Request body is not valid JSON.'); }
}

export function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('='); if (i < 0) return;
    const k = p.slice(0, i).trim(); if (!k) return;
    try { out[k] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* ignore bad cookie */ }
  });
  return out;
}

export function cookie(name, value, { maxAge, secure } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax`;
  if (maxAge !== undefined) c += `; Max-Age=${Math.floor(maxAge)}`;
  if (secure) c += '; Secure';
  return c;
}

export function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket?.remoteAddress || '';
}

/* Router: route('GET', '/bounties/:ref', handler) */
export function router() {
  const routes = [];
  const add = (method, path, handler) => {
    const keys = [];
    const re = new RegExp(`^${path.replace(/\/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; })}/?$`);
    routes.push({ method, re, keys, handler });
  };
  const match = (method, path) => {
    let pathMatched = false;
    for (const r of routes) {
      const m = r.re.exec(path); if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handler: r.handler, params };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  };
  return { get: (p, h) => add('GET', p, h), post: (p, h) => add('POST', p, h), patch: (p, h) => add('PATCH', p, h), del: (p, h) => add('DELETE', p, h), match };
}
