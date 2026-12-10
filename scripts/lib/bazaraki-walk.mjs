/**
 * bazaraki-walk.mjs
 * The one place that walks Bazaraki's /api/items/ for houses, plots and flats.
 *
 * Why this exists: a fast walk (400ms/page) got HTTP 403 after ~250 pages and
 * the old per-scraper loops treated that as "end of district" — three of five
 * districts came back empty and the caller replaced the source's rows with the
 * partial set. So the walk now
 *   - paces itself at ~2s + jitter per request,
 *   - stops the WHOLE source at the first 403/429 and returns what it has. It
 *     never retries, rotates IPs, user agents or fingerprints: a block is a
 *     "come back later", not an obstacle,
 *   - reports per-district completeness (a district is complete only if its
 *     walk reached the natural last page), so callers replace rows only for
 *     complete districts and union the rest over the old rows by link,
 *   - persists when each district last completed (src/data/bazaraki-walk-state.json)
 *     and walks the oldest-refreshed district first, so repeated short runs
 *     rotate through the whole island.
 *
 * The returned array carries `.meta = {source, kind, complete:{district:bool},
 * partial, blocked}`; lib/aggregate.mjs reads it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { curlFetchJson } from './curl-fetch.mjs';
import { BazarakiClosed } from './bazaraki-gate.mjs';

export const DISTRICTS = [
  { city: 12, name: 'Limassol' },
  { city: 11, name: 'Nicosia' },
  { city: 10, name: 'Larnaca' },
  { city: 13, name: 'Paphos' },
  { city: 8, name: 'Famagusta' },
];

const STATE_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/data/bazaraki-walk-state.json');
const PACE_MS = Number(process.env.BAZARAKI_PACE_MS ?? 2000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// BazarakiClosed: the gate refuses full loads, so this walk stops before it starts.
const isBlock = (err) => /HTTP (403|429)\b/.test(err.message) || err instanceof BazarakiClosed;

export function readWalkState() { return readState(); }
function readState() {
  try { return JSON.parse(readFileSync(STATE_PATH, 'utf-8')); } catch { return {}; }
}
function markComplete(kind, district) {
  if (process.env.BAZARAKI_NO_STATE) return;
  const st = readState();
  st[kind] = { ...(st[kind] || {}), [district]: new Date().toISOString() };
  writeFileSync(STATE_PATH, JSON.stringify(st, null, 1), 'utf-8');
}

/**
 * @param {{rubric:number, kind:'house'|'plot'|'flat', label:string, maxPages:number, mapItem:Function}} o
 */
export async function walkBazaraki({ rubric, kind, label, maxPages = Infinity, mapItem, districts = null }) {
  const last = readState()[kind] || {};
  // `districts` (names, in the caller's order) pins the order and subset;
  // otherwise oldest-refreshed first.
  const order = districts
    ? districts.map((n) => DISTRICTS.find((d) => d.name === n)).filter(Boolean)
    : [...DISTRICTS].sort((a, b) => (last[a.name] || '').localeCompare(last[b.name] || ''));
  const all = [];
  const seen = new Set();
  const complete = {};
  let blocked = false;

  for (const district of order) {
    complete[district.name] = false;
    let reachedEnd = false;
    for (let pg = 1; pg <= maxPages; pg++) {
      const url =
        `https://www.bazaraki.com/api/items/?rubric=${rubric}&city=${district.city}` +
        `&page=${pg}&ordering=-created_dt`;
      let payload;
      try {
        payload = await curlFetchJson(url);
      } catch (err) {
        console.error(`  ${label} ${district.name} p${pg}: ${err.message}`);
        if (isBlock(err)) { blocked = true; console.error(`  !! ${label}: blocked — stopping the whole source and keeping what was fetched.`); }
        break;
      }
      if (!payload || !Array.isArray(payload.results)) break;
      for (const raw of payload.results) {
        if (seen.has(raw.id)) continue;
        seen.add(raw.id);
        all.push(mapItem(raw, district.name));
      }
      if (payload.results.length < 10 || !payload.next) { reachedEnd = true; break; }
      await sleep(PACE_MS + Math.random() * PACE_MS * 0.5);
    }
    // A capped walk (BAZARAKI_PAGES) is a sample, never a complete district.
    if (reachedEnd && maxPages === Infinity) { complete[district.name] = true; markComplete(kind, district.name); }
    console.error(`  ${label} ${district.name}: ${all.length} so far (${complete[district.name] ? 'complete' : 'incomplete'})`);
    if (blocked) break;
  }

  all.meta = {
    source: 'Bazaraki', kind, complete, blocked,
    partial: blocked || order.length < DISTRICTS.length || order.some((d) => !complete[d.name]),
  };
  return all;
}
