/**
 * photos.mjs
 * Picks the photo each ad shows, for both dev pages. Applied at build time so
 * photos survive every refresh of the listing data.
 *
 *  1. the ad's own image, unless it is a known placeholder (agency logo)
 *  2. src/data/eauction-photos.json: auction ref -> photo taken from its PDFs
 *  3. src/data/photo-cache.json: ad link -> photo found by enrich-photos.mjs
 *
 * Also owns isPastAuction: eAuction rows are carried over now that the site is
 * gated, so ads whose auction date has gone would otherwise stay up for ever.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => { try { return JSON.parse(readFileSync(path.join(root, 'src/data', f), 'utf-8')); } catch { return {}; } };
const auction = read('eauction-photos.json');
const found = read('photo-cache.json');

const PLACEHOLDER = /cyprusrealestate_320x320/i;
// Remote http(s), or one of our own extracted photos. No quotes or brackets:
// the plots template writes this straight into an attribute.
const OK = /^(https?:\/\/|\/(eauction-photos|ad-photos)\/)[^\s"'<>]+$/i;

const clean = (u) => {
  if (typeof u !== 'string') return null;
  let s = u.trim();
  if (/^(eauction-photos|ad-photos)\//.test(s)) s = '/' + s;
  if (!OK.test(s) || PLACEHOLDER.test(s)) return null;
  // A local photo that was pruned from disk would render as a broken image.
  return s[0] === '/' && !existsSync(path.join(root, 'public', s)) ? null : s;
};

// Set by replace-drawings.mjs. Holds only while the ad still leads with the same
// drawing; if the agency changes its first picture, theirs is shown again.
const better = (l) => { const f = found[l.link]; return f?.replaces && f.replaces === l.image ? clean(f.image) : null; };

export const photoFor = (l) =>
  better(l) ?? clean(l.image) ?? clean(l.source === 'eAuction Cyprus' ? auction[l.ref] : null) ?? clean(found[l.link]?.image);

export function isPastAuction(l) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(l.auctionDate || '');
  return !!m && Date.UTC(+m[3], m[2] - 1, +m[1]) + 86400e3 < Date.now();
}
