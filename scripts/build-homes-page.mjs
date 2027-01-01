#!/usr/bin/env node
/**
 * build-homes-page.mjs
 * Combined houses, flats and plots page (dev only).
 *
 * Reads src/data/listings.json (houses; rows whose title clearly says
 * apartment/flat/studio/penthouse are reclassified as flats) and the optional
 * src/data/flats.json (flats) and src/data/plots.json (plots). Dedupes by link, writes the page shell to
 * public/homes.html and the data to public/data/homes.json, fetched at runtime.
 * If the JSON would approach Cloudflare Pages' 25 MB per-file limit it is split
 * into public/data/homes-N.json parts, with homes.json acting as a manifest.
 *
 * Optional src/data/flats-status.json (array or map of
 * {source,count,status,lastSuccess}) feeds the Sources panel. A source with no
 * date is shown as "unknown"; nothing is invented.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { slim } from './lib/payload.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf-8'));
const opt = (p) => (existsSync(path.join(root, p)) ? rd(p) : null);

const FIELDS = [
  'source', 'title', 'link', 'image', 'location', 'district', 'ref',
  'price', 'priceDisplay', 'beds', 'baths', 'houseSqm', 'plotSqm',
  'buildYear', 'propertyType', 'share', 'auctionDate',
  'posted', 'postedTs', 'lat', 'lng', 'kind', 'upd',
  'plotType', 'zone', 'z', 'density', 'coverage', // plots only
];
const PART_LIMIT = 20 * 1024 * 1024; // stay well under 25 MB per file
const FLAT_RE = /\b(apartments?|flats?|studios?|penthouses?)\b/i;

// Last line of defence: only homes for SALE. Some feeds mix in monthly rentals
// (a 2-bed at 2,600), land and offices. Auction lots and undivided shares are
// legitimately cheap, so those sellers are exempt from the price floor.
const HOME_RE = /\b(house|home|villa|apartment|flat|studio|penthouse|maisonette|townhouse|bungalow|duplex|triplex|residence|bed(room)?s?|bdr|\d+\s*rooms?)\b/i;
const NON_HOME_RE = /\b(land|plots?|fields?|offices?|shops?|warehouse|commercial|hotel|cafe|building)\b/i;
// "206m2 Office in X", "2 Bed Commercial for sale", "2 bedrooms Office in X"
const NON_HOME_TYPE_RE = /^(?:[\d.,]+\s*m2|\d+\s*(?:bed(?:room)?s?|rooms?)|studio)?\s*(land|plot|office|shop|warehouse|commercial|hotel|cafe|building)\b/i;
const CHEAP_OK = new Set(['eAuction Cyprus', 'BidX1', 'Altamira Real Estate']);
const MIN_SALE_PRICE = 20000;
const dropped = { rent: 0, nonHome: 0 };
const isHomeForSale = (l) => {
  const t = l.title || '';
  const floor = l.source === 'Cyprus-Real.Estate' ? 45000 : MIN_SALE_PRICE; // its luxury rentals reach 30k a month
  if (l.price && l.price < floor && !CHEAP_OK.has(l.source)) { dropped.rent++; return false; }
  if (NON_HOME_TYPE_RE.test(t) || (NON_HOME_RE.test(t) && !HOME_RE.test(t))) { dropped.nonHome++; return false; }
  return true;
};

import { photoFor, isPastAuction } from './lib/photos.mjs';
import { freshness } from './lib/freshness.mjs';
import { homeArea } from './lib/area.mjs';
import { withoutReposts } from './lib/aggregate.mjs';
import { plotRows } from './lib/plot-rows.mjs';

// Untrusted scrape output: only http(s) URLs survive.
const httpUrl = (u) => (typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim()) ? u.trim() : null);

// `upd`: when the ad was last confirmed on its source (hours since epoch).
const dated = (feed, kind) => { const upd = freshness(feed, kind); return (opt(`src/data/${feed}.json`) ?? []).map((l) => ({ ...l, upd: upd(l) })); };
const houses = withoutReposts(dated('listings', 'house'), dated('extra-houses', 'house'));
const flatsRaw = dated('flats', 'flat');
if (!flatsRaw.length) console.warn('src/data/flats.json missing or empty: building houses only.');

// Cyprus Properties titles arrive with literal \uXXXX sequences.
const unescapeU = (t) => (typeof t === 'string' ? t.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : t);

const MAX_YEAR = new Date().getFullYear() + 6; // next year + 5, for off-plan
const saneYear = (y) => (y >= 1800 && y <= MAX_YEAR ? y : null);

const seen = new Set();
const all = [];
const add = (l, kind) => {
  const link = httpUrl(l.link);
  if (!link || seen.has(link) || isPastAuction(l) || !isHomeForSale(l)) return;
  seen.add(link);
  all.push({ ...l, title: unescapeU(l.title), link, image: photoFor(l), houseSqm: homeArea(l, kind), buildYear: saneYear(l.buildYear), kind });
};
// Flats first so an explicit flat record wins a link clash with a house row.
for (const l of flatsRaw) add(l, 'flat');
for (const l of houses) add(l, FLAT_RE.test(l.title || '') ? 'flat' : 'house');
for (const l of plotRows(opt('src/data/plots.json') ?? [], freshness('plots', 'plot'))) {
  const link = httpUrl(l.link);
  if (!link || seen.has(link)) continue;
  seen.add(link);
  all.push({ ...l, title: unescapeU(l.title), link, kind: 'plot' });
}
const items = slim(all, FIELDS);
console.log(`Dropped ${dropped.rent} rentals/implausible prices and ${dropped.nonHome} non-homes.`);

// Sources panel
// A source can have a feed per kind of property; show the oldest date of them
// so a stale half is never hidden behind a fresh one.
const status = new Map();
for (const file of ['listings', 'extra-houses', 'flats', 'plots']) {
  const raw = opt(`src/data/${file}-status.json`);
  if (!raw || typeof raw !== 'object') continue;
  const rows = Array.isArray(raw) ? raw : Object.entries(raw).map(([k, v]) => ({ source: k, ...v }));
  for (const r of rows) {
    if (!r?.source || !r.count) continue;
    const prev = status.get(r.source);
    if (!prev) { status.set(r.source, r); continue; }
    const t = (x) => Date.parse(x.lastSuccess ?? '') || Infinity; // a feed with no date never hides one with a date
    if (t(r) < t(prev)) status.set(r.source, r);
  }
}
const bySource = new Map();
for (const l of items) {
  const r = bySource.get(l.source) ?? { source: l.source, houses: 0, flats: 0, plots: 0 };
  r[l.kind + 's']++;
  bySource.set(l.source, r);
}
for (const [name, s] of status) if (!bySource.has(name)) bySource.set(name, { source: name, houses: 0, flats: 0, plots: 0 });
const validDate = (d) => (typeof d === 'string' && !isNaN(Date.parse(d)) ? d : null);
const sources = [...bySource.values()].map((r) => {
  const s = status.get(r.source);
  const out = { ...r };
  if (s) {
    const d = validDate(s.lastSuccess);
    if (d) out.lastRefreshed = d;
    if (typeof s.status === 'string') out.status = s.status.slice(0, 40);
  }
  return out;
}).sort((a, b) => (b.houses + b.flats + b.plots) - (a.houses + a.flats + a.plots));

const dataDir = path.join(root, 'public/data');
mkdirSync(dataDir, { recursive: true });
for (const f of readdirSync(dataDir)) if (/^homes(-\d+)?\.json$/.test(f)) unlinkSync(path.join(dataDir, f));

const generated = new Date().toISOString();
const esc = (s) => JSON.stringify(s).replace(/</g, '\u003c');
const single = esc({ generated, sources, items });
const sizes = [];
if (Buffer.byteLength(single) <= PART_LIMIT) {
  writeFileSync(path.join(dataDir, 'homes.json'), single);
  sizes.push(Buffer.byteLength(single));
} else {
  const parts = [];
  let cur = [], curBytes = 0;
  const flush = () => {
    if (!cur.length) return;
    const name = `homes-${parts.length + 1}.json`;
    const body = esc(cur);
    writeFileSync(path.join(dataDir, name), body);
    sizes.push(Buffer.byteLength(body));
    parts.push(name); cur = []; curBytes = 0;
  };
  for (const it of items) {
    const n = Buffer.byteLength(JSON.stringify(it)) + 1;
    if (curBytes + n > PART_LIMIT) flush();
    cur.push(it); curBytes += n;
  }
  flush();
  const manifest = esc({ generated, sources, parts });
  writeFileSync(path.join(dataDir, 'homes.json'), manifest);
  sizes.push(Buffer.byteLength(manifest));
}

writeFileSync(path.join(root, 'public/homes.html'), readFileSync(path.join(root, 'src/template/homes.html'), 'utf-8'));

const mb = sizes.map((b) => (b / 1048576).toFixed(1)).join(' + ');
const count = (k) => items.filter((i) => i.kind === k).length;
console.log(`Built public/homes.html: ${items.length} listings (${count('house')} houses, ${count('flat')} flats, ${count('plot')} plots); data ${mb} MB in ${sizes.length} file(s).`);
