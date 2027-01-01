#!/usr/bin/env node
/**
 * sources-new/index.mjs — aggregates the newly added sale sources.
 * scrapeNewSources(kind) -> [[name, fn], ...]; each fn() resolves to rows
 * {source,kind,title,price,priceDisplay,location,district,image,link,houseSqm,plotSqm,beds,baths,posted,buildYear,ref}
 * CLI: node scripts/sources-new/index.mjs house|flat|plot
 */
import { pathToFileURL } from 'node:url';
import { scrapeDanos } from './danos.mjs';
import { scrapeCyprusEstateAgency } from './cyprusestateagency.mjs';
import { scrapeGalaxia } from './galaxia.mjs';
import { scrapeGordian } from './gordian.mjs';
import { scrapeAltia } from './altia.mjs';
import { scrapeMyRealEstate } from './myrealestate.mjs';
import { scrapeChrisMichael } from './chrismichael.mjs';
import { scrapeOffer } from './offer.mjs';

// kinds each source supports ('plot' = land/plots, rows carry plotType/zone/etc. like plots.json)
const SOURCES = [
  ['Danos', scrapeDanos, ['house', 'flat', 'plot']],
  ['Cyprus Estate Agency', scrapeCyprusEstateAgency, ['house', 'flat', 'plot']],
  ['Galaxia Estates', scrapeGalaxia, ['house', 'flat', 'plot']],
  ['Gordian', scrapeGordian, ['house', 'flat', 'plot']],
  ['Altia', scrapeAltia, ['house', 'flat', 'plot']],
  ['My Real Estate Cyprus', scrapeMyRealEstate, ['house', 'flat', 'plot']],
  ['Chris Michael', scrapeChrisMichael, ['house', 'flat', 'plot']],
  ['Offer.com.cy', scrapeOffer, ['house', 'flat', 'plot']], // last: reposts agencies' own ads
];

export async function scrapeNewSources(kind) {
  if (!['house', 'flat', 'plot'].includes(kind)) throw new Error(`kind must be 'house', 'flat' or 'plot', got ${kind}`);
  return SOURCES.filter(([, , kinds]) => kinds.includes(kind)).map(([name, fn]) => [name, () => fn(kind)]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kind = process.argv[2] || 'house';
  for (const [name, fn] of await scrapeNewSources(kind)) {
    try {
      const rows = await fn();
      console.log(`${name} [${kind}]: ${rows.length} rows`);
      if (rows[0]) console.log(JSON.stringify(rows[Math.floor(rows.length / 2)]));
    } catch (e) { console.log(`${name} [${kind}]: FAILED ${e.message}`); }
  }
  process.exit(0);
}
