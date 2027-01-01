#!/usr/bin/env node
/**
 * scrape-plots.mjs
 * The plots/land counterpart of scrape-all.mjs. Runs every plot-source scraper,
 * merges and deduplicates the results, writes src/data/plots.json, then rebuilds
 * public/plots.html via build-plots-page.mjs.
 *
 * Resilient by design: a single source failing does not fail the run; it exits
 * non-zero only if every source failed.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scrapeBazarakiPlots } from './scrape-bazaraki-plots.mjs';
import { scrapeKadisPlots } from './scrape-kadis-plots.mjs';
import { estateBudSources } from './scrape-estatebud.mjs';
import { scrapeEstateBudWpPlots } from './scrape-estatebud-wp.mjs';
import { scrapeCyprusPropertiesPlots } from './scrape-cyprusproperties.mjs';
import { scrapeEauctionPlots } from './scrape-eauction-plots.mjs';
import { scrapeAltamira } from './scrape-altamira.mjs';
import { scrapeDom } from './scrape-dom.mjs';
import { scrapeFoxRealty } from './scrape-foxrealty.mjs';
import { scrapeCyprusRealEstate } from './scrape-cyprusrealestate.mjs';
import { aggregate } from './lib/aggregate.mjs';

// eAuction was long excluded here on the belief that it exposes no biddable
// land subtype. It exposes four (Plot, Plot with building, Land, Land with
// building) and they are the bulk of its inventory — ~347 of ~420 live ads.
// Reseller plot stock (Realting/APITS) is still a future add.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outPath = path.join(root, 'src/data/plots.json');
const statusPath = path.join(root, 'src/data/plots-status.json');

// Sources written in sources-new/ (file may be absent).
let newSources = [];
try {
  newSources = (await (await import('./sources-new/index.mjs')).scrapeNewSources('plot')) || [];
} catch (err) {
  if (err.code !== 'ERR_MODULE_NOT_FOUND') console.error(`  !! sources-new failed to load: ${err.message}`);
}

const sources = [
  ['Bazaraki', scrapeBazarakiPlots],
  ['eAuction Cyprus', scrapeEauctionPlots],
  ['Kadis Estates', scrapeKadisPlots],
  ...estateBudSources('plot'),
  ['Cyprus Properties', scrapeCyprusPropertiesPlots],
  ['EstateBud-WP agencies', scrapeEstateBudWpPlots],
  ['Altamira Real Estate', () => scrapeAltamira('plot')],
  ['FOX Realty', () => scrapeFoxRealty('plot')],
  ['DOM real estate', () => scrapeDom('plot')],
  ['Cyprus-Real.Estate', () => scrapeCyprusRealEstate('plot')],
  ...newSources,
];

const SOURCE_PRIORITY = ['Bazaraki', 'eAuction Cyprus', 'Kadis Estates', 'Kazo Real Estate', 'Cyprus Properties', 'NCH Real Estate', 'Altamira Real Estate', 'FOX Realty', 'DOM real estate', 'Cyprus-Real.Estate', 'Realting', 'A Place in the Sun'];

// Two plots are the same when price and plot area match closely in the same
// district — plots have no beds, so area+price+district is the signature.
function samePlot(a, b) {
  if (a.price == null || a.plotSqm == null || b.plotSqm == null) return false;
  if (a.price !== b.price) return false;
  if (a.district !== b.district) return false;
  return Math.abs(a.plotSqm - b.plotSqm) / Math.max(a.plotSqm, b.plotSqm) <= 0.03;
}

function dedupe(listings) {
  const rank = s => { const i = SOURCE_PRIORITY.indexOf(s); return i === -1 ? SOURCE_PRIORITY.length : i; };
  const ordered = [...listings].sort((a, b) => rank(a.source) - rank(b.source));
  const kept = [];
  const byLink = new Set();
  const byPrice = new Map();
  let linkDupes = 0, crossDupes = 0;
  for (const l of ordered) {
    const linkKey = (l.link || '').toLowerCase().replace(/\/+$/, '');
    if (linkKey && byLink.has(linkKey)) { linkDupes++; continue; }
    const bucket = byPrice.get(l.price);
    if (bucket?.find(k => k.source !== l.source && samePlot(k, l))) { crossDupes++; continue; }
    kept.push(l);
    if (linkKey) byLink.add(linkKey);
    if (!byPrice.has(l.price)) byPrice.set(l.price, []);
    byPrice.get(l.price).push(l);
  }
  if (linkDupes || crossDupes) console.log(`Deduplication: removed ${linkDupes} same-link and ${crossDupes} cross-source duplicates.`);
  return kept;
}

// Run/carry-over/ONLY+SKIP/status/completeness-guard live in lib/aggregate.mjs
// (shared with scrape-all and scrape-flats). A Bazaraki walk that stopped early
// only replaces the districts it finished; incomplete ones are unioned by link.
const { rows, status, fresh, carried, successCount, total } = await aggregate(sources, {
  outPath, statusPath, shrinkGuard: 0.4, label: 'plots',
  priority: SOURCE_PRIORITY,
  dedupeFn: dedupe,
  checkpoint: (r) => { if (r.successCount > 0) { writeFileSync(outPath, JSON.stringify(r.rows, null, 1), 'utf-8'); writeFileSync(statusPath, JSON.stringify(r.status, null, 1), 'utf-8'); } },
});

if (successCount === 0) {
  console.error('All plot sources failed — leaving plots.json untouched.');
  process.exit(1);
}
writeFileSync(outPath, JSON.stringify(rows, null, 1), 'utf-8');
writeFileSync(statusPath, JSON.stringify(status, null, 1), 'utf-8');
console.log(`Wrote ${rows.length} plots (${fresh.length} scraped, ${carried.length} carried over) to src/data/plots.json (${successCount}/${total} sources succeeded).`);

await import('./build-plots-page.mjs');
// The zones FAQ counts plots per zone code, so it goes stale too.
await import('./build-faq-page.mjs');
process.exit(0);
