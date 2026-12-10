/**
 * bazaraki-rubric.mjs
 * Finds the numeric category ("rubric") Bazaraki uses for apartments for sale.
 *
 * The id was never known when the flats feed was written because Bazaraki was
 * refusing us, so it is looked up on the first run that gets through: candidate
 * ids come from the public category page, and one is accepted only when the API
 * returns rows for it that really are flats for sale. The answer is saved, so
 * this costs a handful of requests once.
 *
 * Throws on HTTP 403/429 so the caller stops, like every other Bazaraki call.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { curlFetch, curlFetchJson } from './curl-fetch.mjs';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/data/bazaraki-rubric.json');
const PAGE = 'https://www.bazaraki.com/real-estate-for-sale/apartments-flats/';
const MAX_TRIES = 6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ids named as a rubric/category in the page, most frequent first. */
export function candidates(html) {
  const n = new Map();
  for (const m of html.matchAll(/(?:rubric|category)(?:[-_]?id)?["'\]\s]*[=:]\s*["']?(\d{1,6})\b/gi)) n.set(+m[1], (n.get(+m[1]) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id).filter((id) => id > 0 && id !== 678 && id !== 141);
}

/** Mostly flats by title, at sale prices: rentals share the same wording. */
export function looksLikeFlatsForSale(results) {
  if (!Array.isArray(results) || results.length < 5) return false;
  const flat = results.filter((r) => /apartment|flat|studio|penthouse/i.test(`${r.title} ${r.slug}`)).length;
  const prices = results.map((r) => Number(String(r.price ?? '').replace(/[^\d.]/g, ''))).filter(Boolean).sort((a, b) => a - b);
  return flat / results.length >= 0.8 && prices[prices.length >> 1] >= 40000;
}

export async function flatsRubric() {
  if (process.env.BAZARAKI_FLATS_RUBRIC) return Number(process.env.BAZARAKI_FLATS_RUBRIC);
  try { const id = JSON.parse(readFileSync(FILE, 'utf-8')).flats; if (id) return id; } catch { /* not found yet */ }

  for (const id of candidates(await curlFetch(PAGE)).slice(0, MAX_TRIES)) {
    await sleep(2500);
    const d = await curlFetchJson(`https://www.bazaraki.com/api/items/?rubric=${id}&city=12&page=1&ordering=-created_dt`);
    if (!looksLikeFlatsForSale(d?.results)) continue;
    writeFileSync(FILE, JSON.stringify({ flats: id, foundAt: new Date().toISOString() }, null, 1));
    console.log(`Bazaraki flats rubric is ${id}.`);
    return id;
  }
  return 0;
}
