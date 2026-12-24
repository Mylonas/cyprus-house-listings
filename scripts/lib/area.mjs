/**
 * area.mjs
 * Reading floor areas out of advert text, and refusing the ones that cannot be
 * right. Stripping every separator turned Kazo's "196.10 m2" into 19,610 and a
 * "350 - 356" range into 350,356, which wrecks any price-per-m2 comparison.
 */

/** "1,234" -> 1234, "196.10" -> 196, "81,5" -> 82, "350 - 356" -> 350. */
export function parseArea(text) {
  const m = String(text ?? '').match(/\d[\d.,]*/);
  if (!m) return null;
  let s = m[0].replace(/[.,]+$/, '');
  const dec = s.match(/[.,](\d{1,2})$/);
  s = dec ? `${s.slice(0, -dec[0].length).replace(/[.,]/g, '')}.${dec[1]}` : s.replace(/[.,]/g, '');
  const n = Math.round(Number(s));
  return n > 0 ? n : null;
}

// Auction lots and undivided shares are priced for a fraction of the property.
const CHEAP_OK = new Set(['eAuction Cyprus', 'BidX1', 'Altamira Real Estate']);
// Feeds known to have lost decimal points; their older rows need a firmer check.
const LOST_DECIMALS = new Set(['Kazo Real Estate', 'Cyprus-Real.Estate', 'Cyprus Estate Agency', 'Galaxia Estates']);

/** The home's covered area, or null when the figure is not believable. */
export function homeArea(l, kind) {
  const a = l.houseSqm;
  if (!(a >= 15) || a > 2000) return null;
  if (l.beds && l.beds <= 3 && a > 600) return null;
  if (l.price && !CHEAP_OK.has(l.source)) {
    const floor = kind === 'flat' || LOST_DECIMALS.has(l.source) ? 600 : 150;
    if (l.price / a < floor) return null;
  }
  return a;
}
