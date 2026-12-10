/**
 * bazaraki-rubric.mjs
 * Finds the numeric category ("rubric") Bazaraki uses for apartments for sale.
 *
 * It was never known, because Bazaraki was refusing us when the flats feed was
 * written. It is read off the newest ads across all categories: an ad titled as
 * a flat at a sale price names its own category, which is then confirmed with
 * one request. Only the JSON API is used: the normal category pages sit behind
 * a bot check, and a refusal there would close Bazaraki for a week.
 *
 * Costs at most 3 requests a day until found, then none (the id is saved).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/data/bazaraki-rubric.json');
const FLAT = /apartment|flat|studio|penthouse/i;
const priceOf = (r) => Number(String(r.price ?? '').replace(/[^\d.]/g, '')) || 0;
const rubricOf = (r) => Number(r.rubric?.id ?? r.rubric ?? r.rubric_id ?? r.category?.id ?? r.category) || 0;

/** Categories of ads that read like flats for sale, most frequent first. */
export function candidates(results) {
  const n = new Map();
  for (const r of results ?? []) {
    const id = rubricOf(r);
    if (id && id !== 678 && id !== 141 && priceOf(r) >= 40000 && FLAT.test(`${r.title} ${r.slug}`)) n.set(id, (n.get(id) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Mostly flats by title, at sale prices: rentals share the same wording. */
export function looksLikeFlatsForSale(results) {
  if (!Array.isArray(results) || results.length < 5) return false;
  const prices = results.map(priceOf).filter(Boolean).sort((a, b) => a - b);
  return results.filter((r) => FLAT.test(`${r.title} ${r.slug}`)).length / results.length >= 0.8 && prices[prices.length >> 1] >= 40000;
}

export function savedFlatsRubric(file = FILE) {
  try { return JSON.parse(readFileSync(file, 'utf-8')).flats || 0; } catch { return 0; }
}

/** @param {(query:string)=>Promise<any>} getPage paced request for /api/items/ */
export async function findFlatsRubric(getPage, file = FILE) {
  for (let page = 1; page <= 2; page++) {
    const [id] = candidates((await getPage(`page=${page}&ordering=-created_dt`))?.results);
    if (!id) continue;
    if (!looksLikeFlatsForSale((await getPage(`rubric=${id}&page=1&ordering=-created_dt`))?.results)) return 0;
    writeFileSync(file, JSON.stringify({ flats: id, foundAt: new Date().toISOString() }, null, 1));
    return id;
  }
  return 0;
}
