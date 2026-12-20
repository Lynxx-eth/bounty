/* Schema validation for request bodies. Unknown fields are dropped; every value is checked. */
import { badRequest } from './http.js';

const isStr = (v) => typeof v === 'string';

export const v = {
  str: ({ min = 0, max = 2000, optional = false, pattern, trim = true, label } = {}) => (val, key) => {
    if (val === undefined || val === null || val === '') { if (optional) return min ? undefined : ''; if (min === 0) return ''; throw fieldErr(key, `${label || key} is required.`); }
    if (!isStr(val)) throw fieldErr(key, `${label || key} must be text.`);
    const s = trim ? val.trim() : val;
    if (s.length < min) throw fieldErr(key, `${label || key} must be at least ${min} characters.`);
    if (s.length > max) throw fieldErr(key, `${label || key} must be at most ${max} characters.`);
    if (pattern && !pattern.test(s)) throw fieldErr(key, `${label || key} is not in the expected format.`);
    // strip control characters except newline and tab
    return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  },
  int: ({ min = -Infinity, max = Infinity, optional = false, label } = {}) => (val, key) => {
    if (val === undefined || val === null || val === '') { if (optional) return undefined; throw fieldErr(key, `${label || key} is required.`); }
    const n = typeof val === 'number' ? val : Number(val);
    if (!Number.isInteger(n)) throw fieldErr(key, `${label || key} must be a whole number.`);
    if (n < min || n > max) throw fieldErr(key, `${label || key} must be between ${min} and ${max}.`);
    return n;
  },
  bool: ({ optional = false } = {}) => (val, key) => {
    if (val === undefined || val === null) { if (optional) return undefined; return false; }
    if (typeof val !== 'boolean') throw fieldErr(key, `${key} must be true or false.`);
    return val;
  },
  oneOf: (list, { optional = false, label } = {}) => (val, key) => {
    if ((val === undefined || val === null || val === '') && optional) return undefined;
    if (!list.includes(val)) throw fieldErr(key, `${label || key} must be one of: ${list.join(', ')}.`);
    return val;
  },
  arr: (item, { min = 0, max = 30, label } = {}) => (val, key) => {
    if (val === undefined || val === null) val = [];
    if (!Array.isArray(val)) throw fieldErr(key, `${label || key} must be a list.`);
    const out = val.map((x, i) => item(x, `${key}[${i}]`)).filter((x) => x !== '' && x !== undefined);
    if (out.length < min) throw fieldErr(key, `${label || key} needs at least ${min} item${min === 1 ? '' : 's'}.`);
    if (out.length > max) throw fieldErr(key, `${label || key} allows at most ${max} items.`);
    return out;
  },
  url: ({ optional = false, label } = {}) => (val, key) => {
    if ((val === undefined || val === null || val === '') && optional) return '';
    if (!isStr(val) || val.length > 500) throw fieldErr(key, `${label || key} must be a link.`);
    let u; try { u = new URL(val.trim()); } catch (e) { throw fieldErr(key, `${label || key} must be a full link starting with https://`); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw fieldErr(key, `${label || key} must use https://`);
    return u.toString();
  },
  obj: (spec, { optional = false } = {}) => (val, key) => {
    if ((val === undefined || val === null) && optional) return undefined;
    if (!val || typeof val !== 'object' || Array.isArray(val)) throw fieldErr(key, `${key} must be an object.`);
    return check(val, spec, `${key}.`);
  },
};

function fieldErr(key, msg) { return badRequest(msg, { field: key }); }

export function check(body, spec, prefix = '') {
  if (!body || typeof body !== 'object') throw badRequest('Expected a JSON object.');
  const out = {};
  for (const [k, fn] of Object.entries(spec)) {
    const r = fn(body[k], prefix + k);
    if (r !== undefined) out[k] = r;
  }
  return out;
}

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const TXHASH = /^([1-9A-HJ-NP-Za-km-z]{32,100}|[0-9a-fA-F]{64})$/;
