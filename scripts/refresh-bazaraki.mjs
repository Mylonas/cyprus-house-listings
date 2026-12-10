#!/usr/bin/env node
/**
 * refresh-bazaraki.mjs
 * Collects Bazaraki's NEW ads in one small daily batch: newest first across the
 * whole island, stopping as soon as a page holds nothing new. There is no full
 * load any more; see lib/bazaraki-gate.mjs for the pause and the daily limit.
 *
 * Ads already on file stay there untouched. Nothing here can tell whether an
 * old ad was sold, so the source's lastSuccess is not advanced and the page's
 * stale-ads filter goes by each ad's own `seenAt`.
 *
 * Exit codes: 0 done, or nothing allowed today; 3 refused by Bazaraki.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mapItem as mapHome } from './scrape-bazaraki.mjs';
import { mapItem as mapPlot } from './scrape-bazaraki-plots.mjs';
import { DISTRICTS } from './lib/bazaraki-walk.mjs';
import { findFlatsRubric, savedFlatsRubric } from './lib/bazaraki-rubric.mjs';
import { curlFetchJson } from './lib/curl-fetch.mjs';
import { BazarakiClosed, gate } from './lib/bazaraki-gate.mjs';
import { mergePartial, mergeStatus, readJson } from './lib/aggregate.mjs';

// 30 requests at most (flats add up to 3 until their category is known), which
// leaves 10 of the shared daily 40 for the deals-blog cars job.
export const PAGES = { house: 10, plot: 7, flat: 10 };
const cityName = new Map(DISTRICTS.map((d) => [d.city, d.name]));
const adId = (link) => (String(link).match(/\/adv\/(\d+)_/) || [])[1];

/** Newest-first pages until one has no unknown ad, or the page cap. */
export async function collectNew({ rubric, maxPages, known, map, getPage }) {
  const rows = [];
  const seen = new Set();
  let added = 0, pages = 0, caughtUp = false, error = null;
  while (pages < maxPages && !caughtUp) {
    let data;
    try { data = await getPage(`rubric=${rubric}&page=${pages + 1}&ordering=-created_dt`); } catch (err) { error = err; break; }
    pages++;
    const results = Array.isArray(data?.results) ? data.results : [];
    let fresh = 0;
    for (const raw of results) {
      const id = String(raw.id);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!known.has(id)) fresh++;
      rows.push(map(raw, cityName.get(Number(raw.city)) ?? null));
    }
    added += fresh;
    caughtUp = !fresh || !data.next;
  }
  return { rows, added, pages, caughtUp, error };
}

async function main() {
  try { gate.check(); } catch (err) {
    if (err instanceof BazarakiClosed) { console.log(err.message); return 0; }
    throw err;
  }
  const data = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data');
  let first = true;
  const getPage = async (query) => {
    if (!first) await new Promise((r) => setTimeout(r, 8000 + Math.random() * 7000));
    first = false;
    return curlFetchJson(`https://www.bazaraki.com/api/items/?${query}`, { bazarakiBatch: true });
  };
  const stop = (err) => {
    console.error(err.message);
    return /HTTP (403|429)\b/.test(err.message) ? 3 : err instanceof BazarakiClosed ? 0 : null;
  };

  for (const { kind, file, map } of [
    { kind: 'house', file: 'listings', map: mapHome },
    { kind: 'plot', file: 'plots', map: mapPlot },
    { kind: 'flat', file: 'flats', map: (r, d) => ({ ...mapHome(r, d), kind: 'flat' }) },
  ]) {
    let rubric = { house: 678, plot: 141 }[kind] ?? savedFlatsRubric();
    if (!rubric) {
      try { rubric = await findFlatsRubric(getPage); } catch (err) { const code = stop(err); if (code !== null) return code; }
      if (!rubric) { console.error('Flats category not found today, trying again tomorrow.'); continue; }
    }
    const dataPath = path.join(data, `${file}.json`);
    const all = readJson(dataPath, []);
    const old = all.filter((l) => l.source === 'Bazaraki');
    const r = await collectNew({ rubric, maxPages: PAGES[kind], known: new Set(old.map((l) => adId(l.link))), map, getPage });
    if (r.rows.length) {
      const merged = mergePartial(old, r.rows, { complete: {} });
      writeFileSync(dataPath, JSON.stringify([...all.filter((l) => l.source !== 'Bazaraki'), ...merged], null, 1));
      mergeStatus(path.join(data, `${file}-status.json`), [{ source: 'Bazaraki', count: merged.length, status: 'partial', error: 'new ads only, older ads are not re-checked' }]);
    }
    console.log(`${kind}: ${r.added} new ads in ${r.pages} requests${r.caughtUp ? '' : ' (stopped before catching up)'}`);
    if (r.error) { const code = stop(r.error); if (code !== null) return code; }
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main());
