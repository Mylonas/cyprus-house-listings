#!/usr/bin/env node
/**
 * build-homes-page.mjs
 * Combined "Houses & Flats" page (dev only).
 *
 * Reads src/data/listings.json (houses; rows whose title clearly says
 * apartment/flat/studio/penthouse are reclassified as flats) and the optional
 * src/data/flats.json (flats). Dedupes by link, writes the page shell to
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
  'posted', 'postedTs', 'lat', 'lng', 'kind',
];
const PART_LIMIT = 20 * 1024 * 1024; // stay well under 25 MB per file
const FLAT_RE = /\b(apartments?|flats?|studios?|penthouses?)\b/i;

// Untrusted scrape output: only http(s) URLs survive.
const httpUrl = (u) => (typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim()) ? u.trim() : null);

const houses = [...(opt('src/data/listings.json') ?? []), ...(opt('src/data/extra-houses.json') ?? [])];
const flatsRaw = opt('src/data/flats.json') ?? [];
if (!flatsRaw.length) console.warn('src/data/flats.json missing or empty: building houses only.');

const seen = new Set();
const all = [];
const add = (l, kind) => {
  const link = httpUrl(l.link);
  if (!link || seen.has(link)) return;
  seen.add(link);
  all.push({ ...l, link, image: httpUrl(l.image), kind });
};
// Flats first so an explicit flat record wins a link clash with a house row.
for (const l of flatsRaw) add(l, 'flat');
for (const l of houses) add(l, FLAT_RE.test(l.title || '') ? 'flat' : 'house');
const items = slim(all, FIELDS);

// Sources panel
// A source can have a houses feed and a flats feed; show the older date of the
// two so a stale half is never hidden behind a fresh one.
const status = new Map();
for (const file of ['listings', 'extra-houses', 'flats']) {
  const raw = opt(`src/data/${file}-status.json`);
  if (!raw || typeof raw !== 'object') continue;
  const rows = Array.isArray(raw) ? raw : Object.entries(raw).map(([k, v]) => ({ source: k, ...v }));
  for (const r of rows) {
    if (!r?.source || !r.count) continue;
    const prev = status.get(r.source);
    if (!prev) { status.set(r.source, r); continue; }
    const t = (x) => Date.parse(x.lastSuccess ?? '') || 0;
    if (t(r) < t(prev)) status.set(r.source, r);
  }
}
const bySource = new Map();
for (const l of items) {
  const r = bySource.get(l.source) ?? { source: l.source, houses: 0, flats: 0 };
  r[l.kind === 'flat' ? 'flats' : 'houses']++;
  bySource.set(l.source, r);
}
for (const [name, s] of status) if (!bySource.has(name)) bySource.set(name, { source: name, houses: 0, flats: 0 });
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
}).sort((a, b) => (b.houses + b.flats) - (a.houses + a.flats));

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
const nFlat = items.filter((i) => i.kind === 'flat').length;
console.log(`Built public/homes.html: ${items.length} listings (${items.length - nFlat} houses, ${nFlat} flats); data ${mb} MB in ${sizes.length} file(s).`);
