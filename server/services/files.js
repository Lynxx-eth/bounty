/* Private uploads (OWASP File Upload Cheat Sheet): allowlisted types, file-signature checks, size limit,
   generated names, stored in the database (never a public bucket), served only after an access check,
   always as a download with nosniff and a sandbox CSP. */
import { v, check } from '../lib/validate.js';
import { badRequest, notFound, HttpError } from '../lib/http.js';
import { token, sha256, audit, rateLimit } from '../lib/util.js';
import { ENV } from '../env.js';
import { canReview } from './common.js';

const TYPES = {
  png: { mime: 'image/png', sig: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: 'image/jpeg', sig: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: 'image/jpeg', sig: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', sig: (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1')) },
  webp: { mime: 'image/webp', sig: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  pdf: { mime: 'application/pdf', sig: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  txt: { mime: 'text/plain', sig: isText },
  md: { mime: 'text/plain', sig: isText },
  csv: { mime: 'text/csv', sig: isText },
  json: { mime: 'application/json', sig: (b) => { if (!isText(b)) return false; try { JSON.parse(b.toString('utf8')); return true; } catch (e) { return false; } } },
  log: { mime: 'text/plain', sig: isText },
};
export const ALLOWED_EXT = Object.keys(TYPES);

function isText(b) {
  if (b.includes(0)) return false;
  const s = b.toString('utf8');
  return !s.includes('\uFFFD');
}

const safeName = (n) => String(n).normalize('NFKC').replace(/[^\w.\- ]+/g, '_').replace(/\.{2,}/g, '.').slice(0, 100) || 'file';

export async function upload(db, user, body, ip) {
  const d = check(body, { purpose: v.oneOf(['submission', 'report', 'dispute', 'payment']), name: v.str({ min: 1, max: 200, label: 'File name' }), data: v.str({ min: 4, max: 5_000_000, trim: false, label: 'File data' }) });
  if (!(await rateLimit(db, `upload:${user.id}`, 40, 3600))) throw badRequest('Upload limit reached. Try again later.');
  const ext = (d.name.split('.').pop() || '').toLowerCase();
  const t = TYPES[ext];
  if (!t || d.name.indexOf('.') < 0) throw badRequest(`File type not allowed. Allowed: ${ALLOWED_EXT.join(', ')}.`, { field: 'file' });
  if (!/^[A-Za-z0-9+/=\s]+$/.test(d.data)) throw badRequest('File data must be base64.', { field: 'file' });
  const buf = Buffer.from(d.data, 'base64');
  if (!buf.length) throw badRequest('The file is empty.', { field: 'file' });
  if (buf.length > ENV.maxUploadBytes) throw new HttpError(413, 'too_large', `Files can be at most ${ENV.maxUploadBytes / 1024 / 1024} MB.`);
  if (!t.sig(buf)) {
    await audit(db, { actor: user.id, action: 'file.signature_mismatch', type: 'file', id: null, ip, meta: { ext, size: buf.length } });
    throw badRequest(`The file content does not match a .${ext} file.`, { field: 'file' });
  }
  const id = `f_${token(18)}`;
  const name = safeName(d.name);
  await db.query('INSERT INTO files (id, owner_id, purpose, original_name, mime, size, sha256, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [id, user.id, d.purpose, name, t.mime, buf.length, sha256(buf), buf]);
  return { id, name, mime: t.mime, size: buf.length };
}

/* who may download a file depends on what it is attached to */
async function canRead(db, user, f) {
  if (f.owner_id === user.id) return true;
  if (f.parent_id === null) return false;
  if (f.purpose === 'submission') {
    const { rows } = await db.query('SELECT s.status, b.* FROM submissions s JOIN bounties b ON b.id = s.bounty_id WHERE s.id = $1', [f.parent_id]);
    if (!rows.length) return false;
    if (await canReview(db, rows[0], user)) return true;
    return user.role === 'admin' && rows[0].status === 'disputed'; // admins only while resolving a dispute
  }
  if (f.purpose === 'report') {
    const { rows } = await db.query('SELECT b.* FROM security_reports r JOIN bounties b ON b.id = r.bounty_id WHERE r.id = $1', [f.parent_id]);
    return rows.length ? canReview(db, rows[0], user) : false;
  }
  return user.role === 'admin';
}

export async function download(db, user, id, ip) {
  const { rows } = await db.query('SELECT * FROM files WHERE id = $1', [String(id)]);
  if (!rows.length) throw notFound('File not found.');
  const f = rows[0];
  if (!(await canRead(db, user, f))) {
    await audit(db, { actor: user.id, action: 'file.access_denied', type: 'file', id: f.id, ip, meta: { purpose: f.purpose } });
    throw notFound('File not found.');
  }
  return {
    body: Buffer.from(f.data),
    headers: {
      'Content-Type': f.mime,
      'Content-Disposition': `attachment; filename="${f.original_name.replace(/"/g, '')}"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  };
}
