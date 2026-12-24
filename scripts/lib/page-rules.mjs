/**
 * page-rules.mjs
 * What the built pages leave out or blank. src/data/*.json is never changed.
 */
import { homeArea } from './area.mjs';

/** True once the auction day (dd/mm/yyyy) is over. No auctionDate: false. */
export function isPastAuction(l, now = Date.now()) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(l.auctionDate || '');
  return !!m && Date.UTC(+m[3], m[2] - 1, +m[1]) + 86400e3 < now;
}

// The houses page drops flats, unless the title also names a house
// ("House with studio", "Villa with two apartments").
const FLAT_RE = /\b(apartments?|flats?|studios?|penthouses?)\b/i;
const HOUSE_RE = /\b(house|villa|bungalow|maisonette|townhouse)s?\b/i;
export const isFlatOnly = (l) => FLAT_RE.test(l.title || '') && !HOUSE_RE.test(l.title || '');

/** Placeholder years such as 300 are not build years. */
export const badBuildYear = (y, now = new Date()) =>
  y != null && !(y >= 1800 && y <= now.getFullYear() + 6);

/** 100 million euro or more is a typing mistake, not a plot price. */
export const isAbsurdPrice = (l) => l.price >= 100e6;

// Drops and blanks, counting what each rule touched. A row dropped by one rule
// is not counted again by a later one.
function apply(rows, drop, blank, now) {
  const left = Object.fromEntries([...Object.keys(drop), ...Object.keys(blank)].map((k) => [k, 0]));
  const kept = [];
  for (const row of rows) {
    const why = Object.keys(drop).find((k) => drop[k](row, now));
    if (why) { left[why]++; continue; }
    const out = { ...row };
    for (const [k, [field, bad]] of Object.entries(blank)) {
      if (bad(row, now)) { out[field] = null; left[k]++; }
    }
    kept.push(out);
  }
  return { kept, left };
}

const year = ['buildYear', (l, now) => badBuildYear(l.buildYear, new Date(now))];

export const houseRules = (rows, now = Date.now()) => apply(
  rows,
  { 'passed auction': isPastAuction, 'flat, not a house': isFlatOnly },
  {
    'build year blanked': year,
    'house size blanked': ['houseSqm', (l) => Boolean(l.houseSqm) && homeArea(l, 'house') == null],
  },
  now,
);

export const plotRules = (rows, now = Date.now()) => apply(
  rows,
  { 'passed auction': isPastAuction, 'price of 100M or more': isAbsurdPrice },
  { 'build year blanked': year },
  now,
);

export const describe = (left) => Object.entries(left).map(([k, n]) => `${k}: ${n}`).join(', ');
