/* Money in integer base units (BigInt). Never floating point. */
import { badRequest } from './http.js';

export const U = (x) => (x === null || x === undefined ? null : BigInt(String(x)));

/* "12.5" with 9 decimals -> 12500000000n */
export function toUnits(input, decimals, label = 'Amount') {
  const s = String(input ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,20}(\.\d+)?$/.test(s)) throw badRequest(`${label} must be a positive number.`, { field: 'amount' });
  const [whole, frac = ''] = s.split('.');
  if (frac.length > decimals) throw badRequest(`${label} allows at most ${decimals} decimal places.`, { field: 'amount' });
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (units <= 0n) throw badRequest(`${label} must be greater than zero.`, { field: 'amount' });
  return units;
}

/* 12500000000n with 9 decimals -> "12.5" */
export function fromUnits(units, decimals) {
  const u = U(units); if (u === null) return null;
  const neg = u < 0n; const a = neg ? -u : u;
  const base = 10n ** BigInt(decimals);
  const whole = a / base; let frac = (a % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/* Fee quote per position.
   deducted: sponsor budget B -> fee = floor(B * bps / 10000), reward = B - fee   (spec example: $100 -> $90 + $10)
   on_top:   reward R        -> fee = ceil(R * bps / 10000),  gross  = R + fee */
export function quote(amountUnits, bps, policy, positions = 1) {
  const a = U(amountUnits), b = BigInt(bps), n = BigInt(positions);
  let gross, reward, fee;
  if (policy === 'on_top') { reward = a; fee = (a * b + 9999n) / 10000n; gross = reward + fee; }
  else { gross = a; fee = (a * b) / 10000n; reward = gross - fee; }
  if (reward <= 0n) throw badRequest('The amount is too small to cover the platform fee.', { field: 'amount' });
  return { gross, reward, fee, positions: Number(positions), totalGross: gross * n, totalReward: reward * n, totalFee: fee * n };
}

export function moneyView(units, cur) {
  return { units: U(units)?.toString() ?? null, display: units === null || units === undefined ? null : fromUnits(units, cur.decimals), currency: cur.code };
}
