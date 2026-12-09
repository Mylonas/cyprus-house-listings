#!/usr/bin/env node
/**
 * scrape-flats.mjs
 * The flats (apartments for sale) counterpart of scrape-all.mjs: runs every
 * source's flat pass, merges, dedupes, and writes src/data/flats.json plus a
 * per-source src/data/flats-status.json.
 *
 * Shared machinery (per-source timeout, carry-over of sources that return
 * zero, cross-source dedupe, district resolution, ONLY/SKIP, status tracking)
 * lives in lib/aggregate.mjs. Flats add a shrink guard: a source returning
 * under 40% of its previous count keeps its previous rows.
 *
 * Env:
 *   ONLY=name1,name2   run just these sources (case-insensitive scraper names)
 *   SKIP=name1,...     run everything except these
 *
 * Sources that are blocked from CI (Bazaraki, Zyprus) only work from a
 * residential connection; run this from the laptop.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { aggregate } from './lib/aggregate.mjs';
import { scrapeAltamira } from './scrape-altamira.mjs';
import { scrapeBazaraki } from './scrape-bazaraki.mjs';
import { scrapeEauction } from './scrape-eauction.mjs';
import { scrapeZyprus } from './scrape-zyprus.mjs';
import { scrapeBidx1 } from './scrape-bidx1.mjs';
import { scrapeFoxRealty } from './scrape-foxrealty.mjs';
import { scrapeAPITS } from './scrape-apits.mjs';
import { scrapeKadis } from './scrape-kadis.mjs';
import { estateBudSources } from './scrape-estatebud.mjs';
import { scrapeEstateBudWp } from './scrape-estatebud-wp.mjs';
import { scrapeCyprusProperties } from './scrape-cyprusproperties.mjs';
import { scrapeDom } from './scrape-dom.mjs';
import { scrapePafilia } from './scrape-pafilia.mjs';
import { scrapeGiovani } from './scrape-giovani.mjs';
import { scrapeCyprusRealEstate } from './scrape-cyprusrealestate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outPath = path.join(root, 'src/data/flats.json');
const statusPath = path.join(root, 'src/data/flats-status.json');

// eAuction has no apartment subtype in its list contract; apartments are
// Residence ads whose harvested detail says so. Reuse the house scraper and
// keep those (rows without a harvested type stay out rather than guessing).
const scrapeEauctionFlats = async () =>
  (await scrapeEauction())
    .filter((l) => /apartment|flat/i.test(l.propertyType || ''))
    .map((l) => ({ ...l, kind: 'flat', title: l.title.replace(/^Residence/, 'Apartment') }));

// Sources written by another agent live in sources-new/; the file may not exist.
let newSources = [];
try {
  const mod = await import('./sources-new/index.mjs');
  newSources = (await mod.scrapeNewSources('flat')) || [];
} catch (err) {
  if (err.code !== 'ERR_MODULE_NOT_FOUND') console.error(`  !! sources-new failed to load: ${err.message}`);
}

const sources = [
  // Full catalogue walk at ~2s/page: give it far more than the default 15 min.
  ['Bazaraki', () => scrapeBazaraki('flat'), { timeoutMs: 150 * 60 * 1000 }],
  ['Zyprus', () => scrapeZyprus('flat')],
  ['Altamira', () => scrapeAltamira('flat')],
  ['eAuction', scrapeEauctionFlats],
  ['BidX1', () => scrapeBidx1('flat')],
  ['FOX Realty', () => scrapeFoxRealty('flat')],
  ['A Place in the Sun', () => scrapeAPITS('flat')],
  ['Kadis Estates', () => scrapeKadis('flat')],
  ...estateBudSources('flat'),
  ['Cyprus Properties', () => scrapeCyprusProperties('flat')],
  ['EstateBud-WP agencies', () => scrapeEstateBudWp('flat')],
  ['DOM real estate', () => scrapeDom('flat')],
  ['Pafilia', () => scrapePafilia('flat')],
  ['Giovani Homes', () => scrapeGiovani('flat')],
  ['Cyprus-Real.Estate', () => scrapeCyprusRealEstate('flat')],
  ...newSources,
];

const PRIORITY = [
  'Bazaraki', 'Zyprus', 'Altamira Real Estate', 'eAuction Cyprus', 'BidX1',
  'Kadis Estates', 'Pafilia', 'Giovani Homes', 'Kazo Real Estate',
  'Cyprus Properties', 'NCH Real Estate', 'DOM real estate', 'FOX Realty',
  'A Place in the Sun', 'Cyprus-Real.Estate',
];

const { rows, status, fresh, carried, successCount, total } = await aggregate(sources, {
  outPath, statusPath, priority: PRIORITY, shrinkGuard: 0.4, label: 'flats', residentialOnly: true,
  // Save after every source so partial progress can be deployed.
  checkpoint: (r) => {
    if (r.rows.length === 0) return;
    writeFileSync(outPath, JSON.stringify(r.rows.map((l) => ({ ...l, kind: 'flat' })), null, 1), 'utf-8');
    writeFileSync(statusPath, JSON.stringify(r.status, null, 1), 'utf-8');
  },
});

// Unlike scrape-all this may legitimately run with ONLY=<one source>, so a run
// with no success is only fatal when nothing at all exists to keep.
if (successCount === 0 && rows.length === 0) {
  console.error('All sources failed and nothing to carry — not writing flats.json.');
  process.exit(1);
}

const flats = rows.map((l) => ({ ...l, kind: 'flat' }));
writeFileSync(outPath, JSON.stringify(flats, null, 1), 'utf-8');
writeFileSync(statusPath, JSON.stringify(status, null, 1), 'utf-8');
console.log(`Wrote ${flats.length} flats (${fresh.length} scraped, ${carried.length} carried over) to src/data/flats.json (${successCount}/${total} sources succeeded).`);
for (const s of status) console.log(`  ${s.source}: ${s.count} ${s.status}${s.error ? ' — ' + s.error : ''}`);
// New-source HOUSES go to a side file so the live houses page is unaffected.
let newHouseSources = [];
try {
  const mod = await import('./sources-new/index.mjs');
  newHouseSources = (await mod.scrapeNewSources('house')) || [];
} catch { /* sources-new missing: nothing to do */ }
if (newHouseSources.length) {
  const extraPath = path.join(root, 'src/data/extra-houses.json');
  const extra = await aggregate(newHouseSources, {
    outPath: extraPath, statusPath: path.join(root, 'src/data/extra-houses-status.json'),
    priority: PRIORITY, shrinkGuard: 0.4, label: 'extra houses', residentialOnly: true,
  });
  if (extra.rows.length) {
    writeFileSync(extraPath, JSON.stringify(extra.rows, null, 1), 'utf-8');
    writeFileSync(path.join(root, 'src/data/extra-houses-status.json'), JSON.stringify(extra.status, null, 1), 'utf-8');
    console.log(`Wrote ${extra.rows.length} new-source houses to src/data/extra-houses.json`);
  }
}
process.exit(0);
