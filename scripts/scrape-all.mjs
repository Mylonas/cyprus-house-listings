#!/usr/bin/env node
/**
 * scrape-all.mjs
 * Runs all eleven source scrapers, merges and deduplicates the results, writes
 * src/data/listings.json, then rebuilds public/index.html via build-page.mjs.
 *
 * This is the script GitHub Actions runs on the update-listings.yml schedule.
 * It is intentionally resilient: if one source fails (site down, markup change),
 * the others still complete and the run does not fail outright — it exits
 * non-zero only if every source failed, so the watchdog workflow can catch it.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scrapeAltamira } from './scrape-altamira.mjs';
import { scrapeBazaraki } from './scrape-bazaraki.mjs';
import { scrapeEauction } from './scrape-eauction.mjs';
import { scrapeZyprus } from './scrape-zyprus.mjs';
import { scrapeBidx1 } from './scrape-bidx1.mjs';
import { scrapeBuySellCyprus } from './scrape-buysellcyprus.mjs';
import { scrapeFoxRealty } from './scrape-foxrealty.mjs';
import { scrapeRealting } from './scrape-realting.mjs';
import { scrapeAPITS } from './scrape-apits.mjs';
import { scrapeKadis } from './scrape-kadis.mjs';
import { estateBudSources } from './scrape-estatebud.mjs';
import { scrapeEstateBudWpHouses } from './scrape-estatebud-wp.mjs';
import { scrapeCyprusPropertiesHouses } from './scrape-cyprusproperties.mjs';
import { scrapeDom } from './scrape-dom.mjs';
import { scrapePafilia } from './scrape-pafilia.mjs';
import { scrapeGiovani } from './scrape-giovani.mjs';
import { scrapeCyprusRealEstate } from './scrape-cyprusrealestate.mjs';
import { aggregate } from './lib/aggregate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outPath = path.join(root, 'src/data/listings.json');
const statusPath = path.join(root, 'src/data/listings-status.json');

const sources = [
  ['Altamira', scrapeAltamira],
  ['Bazaraki', scrapeBazaraki],
  ['eAuction', scrapeEauction],
  ['Zyprus', scrapeZyprus],
  ['BidX1', scrapeBidx1],
  ['BuySellCyprus', scrapeBuySellCyprus],
  // home.cy is deliberately not requested (its terms ban scraping); its rows are
  // only ever carried over from the previous file.
  ['FOX Realty', scrapeFoxRealty],
  ['Realting', scrapeRealting],
  ['A Place in the Sun', scrapeAPITS],
  ['Kadis Estates', scrapeKadis],
  // Each EstateBud SPA agency is its own source (own timeout budget).
  ...estateBudSources('house'),
  ['Cyprus Properties', scrapeCyprusPropertiesHouses],
  ['EstateBud-WP agencies', scrapeEstateBudWpHouses],
  ['DOM real estate', scrapeDom],
  ['Pafilia', scrapePafilia],
  ['Giovani Homes', scrapeGiovani],
  ['Cyprus-Real.Estate', scrapeCyprusRealEstate],
];

const SOURCE_PRIORITY = [
  'Bazaraki', 'Zyprus', 'Altamira Real Estate', 'Altamira', 'eAuction Cyprus',
  'eAuction', 'BidX1', 'Kadis Estates', 'Pafilia', 'Giovani Homes',
  'Kazo Real Estate', 'Cyprus Properties', 'NCH Real Estate', 'DOM real estate',
  'home.cy', 'FOX Realty', 'BuySellCyprus', 'Realting',
  'A Place in the Sun', 'Cyprus-Real.Estate',
];

// Dedupe, carry-over, ONLY/SKIP and status tracking live in lib/aggregate.mjs
// (shared with scrape-flats.mjs). Carry-over matters: Bazaraki and Zyprus are
// blocked from CI and refreshed from a laptop, and a source that returns zero
// must keep its previous rows rather than vanish (9,069 Bazaraki houses lasted
// eleven hours before this existed, 2026-07-26).
const { rows, status, fresh, carried, successCount, total } = await aggregate(sources, {
  outPath,
  statusPath,
  priority: SOURCE_PRIORITY, residentialOnly: true, shrinkGuard: 0.4,
  // Save after every source so a long or interrupted run leaves usable data.
  checkpoint: (r) => { if (r.successCount > 0) { writeFileSync(outPath, JSON.stringify(r.rows, null, 1), 'utf-8'); writeFileSync(statusPath, JSON.stringify(r.status, null, 1), 'utf-8'); } },
  // Bazaraki's last real scrape (git: bd2d7b3 / 8eee5ef); the later commits only
  // reshuffled cross-source duplicates.
  seed: { Bazaraki: '2026-09-20T00:00:00.000Z' },
});

if (successCount === 0) {
  console.error('All sources failed — leaving listings.json untouched.');
  process.exit(1);
}

writeFileSync(outPath, JSON.stringify(rows, null, 1), 'utf-8');
writeFileSync(statusPath, JSON.stringify(status, null, 1), 'utf-8');
console.log(`Wrote ${rows.length} listings (${fresh.length} scraped, ${carried.length} carried over) to src/data/listings.json (${successCount}/${total} sources succeeded).`);

// Rebuild the static page from the fresh data
await import('./build-page.mjs');
// The zones FAQ counts listings per zone code, so it goes stale too.
await import('./build-faq-page.mjs');

// Scrapers that failed mid-navigation never reach their browser.close(),
// and the zombie Chromium keeps the event loop alive — exit explicitly so
// the CI step ends when the work ends.
process.exit(0);
