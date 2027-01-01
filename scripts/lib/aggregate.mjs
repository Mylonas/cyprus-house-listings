/**
 * aggregate.mjs
 * The run/carry-over/dedupe/status machinery shared by scrape-all.mjs (houses)
 * and scrape-flats.mjs (flats), extracted so both behave the same way.
 *
 * Status files (src/data/listings-status.json, flats-status.json) are an array
 * of {source, count, status:'fresh'|'carried'|'failed', lastSuccess, error},
 * keyed by the ROW `source` name (what the listings carry), not the scraper
 * name. lastSuccess is only ever set to "now" for sources that really scraped
 * rows this run; carried-over rows keep whatever it was (possibly null).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveDistrict } from './districts.mjs';

export const SOURCE_TIMEOUT_MS = 60 * 60 * 1000;

export const withTimeout = (promise, ms = SOURCE_TIMEOUT_MS) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`timed out after ${ms / 60000} min`)), ms).unref();
    }),
  ]);

// Offices, shops, land, whole buildings etc. leak into house/flat feeds from
// agency "all property" lists. A row is dropped when its title names a
// non-residential kind and no dwelling noun (apartment, villa, house, ...).
const NON_RESIDENTIAL = /\b(office|offices|shop|shops|warehouse|commercial|land|plot|plots|field|hotel|business|parking|store|retail|restaurant|mezzanine|medical|building|buildings|development opportunity)\b/i;
const DWELLING = /\b(apartment|apartments|flat|villa|house|maisonette|townhouse|penthouse|studio|duplex|bungalow|residence)\b/i;
export const isResidential = (l) => {
  const t = l.title || '';
  return !(NON_RESIDENTIAL.test(t) && !DWELLING.test(t));
};

export const normalizeDistrict = (l) => {
  l.district = resolveDistrict(l);
  return l;
};

// Two listings are the same property only when a size confirms it. Matching on
// bedrooms + price + district alone is a coincidence detector at scale (asking
// prices cluster on round numbers) and once deleted 84% of Zyprus. No size on
// either side means no decision: a duplicate shown twice is a visible
// annoyance, a real listing silently deleted is invisible data loss.
export function sameProperty(a, b) {
  if (a.beds == null || a.price == null) return false;
  if (a.beds !== b.beds || a.price !== b.price) return false;
  const close = (x, y) => Math.abs(x - y) / Math.max(x, y) <= 0.05;
  if (a.houseSqm != null && b.houseSqm != null) return close(a.houseSqm, b.houseSqm);
  if (a.plotSqm != null && b.plotSqm != null) return close(a.plotSqm, b.plotSqm);
  return false;
}

export function dedupe(listings, priority) {
  const rank = (s) => {
    const i = priority.indexOf(s);
    return i === -1 ? priority.length : i;
  };
  const ordered = [...listings].sort((a, b) => rank(a.source) - rank(b.source));

  const kept = [];
  const byLink = new Set();
  const byBedsPrice = new Map();
  let linkDupes = 0;
  let crossDupes = 0;

  for (const l of ordered) {
    const linkKey = (l.link || '').toLowerCase().replace(/\/+$/, '');
    if (linkKey && byLink.has(linkKey)) { linkDupes++; continue; }

    const sig = `${l.beds}|${l.price}`;
    const bucket = byBedsPrice.get(sig);
    if (bucket?.find((k) => k.source !== l.source && sameProperty(k, l))) { crossDupes++; continue; }

    kept.push(l);
    if (linkKey) byLink.add(linkKey);
    if (!byBedsPrice.has(sig)) byBedsPrice.set(sig, []);
    byBedsPrice.get(sig).push(l);
  }

  if (linkDupes || crossDupes) {
    console.log(`Deduplication: removed ${linkDupes} same-link and ${crossDupes} cross-source duplicates.`);
  }
  return kept;
}

/**
 * Joins the two house files. They are deduped separately, so an agency's ad in
 * one and the same home from a classifieds site or co-agent in the other would
 * both be shown.
 */
const REPOSTERS = new Set(['Offer.com.cy', 'Chris Michael']);
export function withoutReposts(main, extra) {
  const byKey = new Map();
  const key = (l) => `${l.beds}|${l.price}`;
  for (const l of [...main, ...extra.filter((e) => !REPOSTERS.has(e.source))]) {
    if (!byKey.has(key(l))) byKey.set(key(l), []);
    byKey.get(key(l)).push(l);
  }
  const kept = extra.filter((l) => !REPOSTERS.has(l.source) || !byKey.get(key(l))?.some((k) => sameProperty(k, l)));
  return [...main, ...kept];
}

/**
 * A walk that stopped early (blocked, error) has only fresh rows for the
 * districts it finished. Rows are replaced only for districts whose walk
 * reached its natural end; for the others the fresh rows are unioned over the
 * old ones by link (fresh wins), so a partial run can never delete listings.
 * Returns the rows to keep for this source.
 */
export function mergePartial(oldRows, freshRows, meta) {
  const linkKey = (l) => (l.link || '').toLowerCase().replace(/\/+$/, '');
  const freshLinks = new Set(freshRows.map(linkKey));
  const keep = oldRows.filter(
    (l) => !meta.complete?.[l.district] && !freshLinks.has(linkKey(l)),
  );
  return [...freshRows, ...keep];
}

export function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf-8')); } catch { return fallback; }
}

/** ONLY=a,b / SKIP=c,d (case-insensitive scraper names) -> predicate. */
export function sourceSelector(env = process.env) {
  const list = (v) => (v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const only = list(env.ONLY);
  const skip = list(env.SKIP);
  return (name) => {
    const n = name.toLowerCase();
    if (only.length && !only.includes(n)) return false;
    return !skip.includes(n);
  };
}

const sameName = (a, b) => {
  a = a.toLowerCase(); b = b.toLowerCase();
  return a === b || a.startsWith(b) || b.startsWith(a);
};

/**
 * Runs the scrapers, carries over what produced nothing, applies the shrink
 * guard, dedupes, and computes the status entries. Writes nothing itself.
 *
 * @param {Array<[string, Function]>} sources
 * @param {object} o
 * @param {string} o.outPath      existing data file (read for carry-over)
 * @param {string} o.statusPath   existing status file (read for lastSuccess)
 * @param {string[]} o.priority   cross-source dedupe order
 * @param {number} [o.shrinkGuard] keep previous rows if a source returns under
 *                                this fraction of its previous count (0 = off)
 * @param {Record<string,string>} [o.seed] lastSuccess to assume for a source
 *                                with no recorded status yet
 */
export async function aggregate(sources, { outPath, statusPath, priority, shrinkGuard = 0, seed = {}, label = 'listings', dedupeFn = null, checkpoint = null, residentialOnly = false }) {
  const selected = sourceSelector();
  const previous = readJson(outPath, []);
  const prevStatus = new Map(readJson(statusPath, []).map((s) => [s.source, s]));
  const prevCount = {};
  for (const l of previous) if (l.source) prevCount[l.source] = (prevCount[l.source] ?? 0) + 1;
  const ran = [];
  const partials = new Map(); // row source -> walk meta
  const results = [];
  let successCount = 0;

  for (const [name, fn, opts = {}] of sources) {
    if (!selected(name)) { console.log(`Skipping ${name} (ONLY/SKIP)`); continue; }
    const rec = { name, count: 0, error: null };
    try {
      console.log(`Scraping ${name}...`);
      const data = await withTimeout(fn(), opts.timeoutMs);
      if (data.meta?.partial) {
        partials.set(data.meta.source, data.meta);
        rec.error = `partial walk${data.meta.blocked ? ' (blocked: HTTP 403/429, stopped)' : ''}; complete districts: ` +
          (Object.entries(data.meta.complete).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none');
      }
      rec.count = data.length;
      console.log(`  -> ${data.length} ${label}`);
      results.push(...data);
      // An empty array has not succeeded: it has been blocked or its markup
      // changed. Counting it as success hid Bazaraki/Zyprus being dead for weeks.
      if (data.length > 0) successCount++;
      else if (!rec.error) { rec.error = 'returned no listings'; console.error(`  !! ${name} returned no listings — treating as a failure.`); }
    } catch (err) {
      rec.error = err.message;
      console.error(`  !! ${name} failed:`, err.message);
    }
    ran.push(rec);
    if (checkpoint) checkpoint(build()); // save progress after every source
  }


  function build() {
    // Shrink guard: a source that suddenly returns a sliver of what it had is far
    // more likely half-blocked than half-sold. Keep its previous rows instead.
    const freshCount = {};
    for (const l of results) freshCount[l.source] = (freshCount[l.source] ?? 0) + 1;
    const guarded = new Map();
    if (shrinkGuard > 0) {
      for (const [src, n] of Object.entries(freshCount)) {
        const prev = prevCount[src] ?? 0;
        if (prev > 0 && n < prev * shrinkGuard) {
          guarded.set(src, `shrink guard: scraped ${n} < ${Math.round(shrinkGuard * 100)}% of previous ${prev}; kept previous rows`);
          console.error(`  !! ${src}: ${guarded.get(src)}`);
        }
      }
    }
    // Partial walks: the guard does not apply (a short walk is expected).
    for (const src of partials.keys()) guarded.delete(src);
    const fresh = results.filter((l) => !guarded.has(l.source));
    const scrapedSources = new Set(fresh.map((l) => l.source));
    const carried = previous.filter((l) => l.source && !scrapedSources.has(l.source));
    const partialRows = new Map();
    for (const [src, meta] of partials) {
      if (!scrapedSources.has(src)) continue; // nothing fetched: plain carry-over
      const merged = mergePartial(previous.filter((l) => l.source === src), fresh.filter((l) => l.source === src), meta);
      partialRows.set(src, merged);
    }
    // Replace that source's fresh rows with the merged set.
    const finalFresh = fresh.filter((l) => !partialRows.has(l.source)).concat([...partialRows.values()].flat());

    const now = new Date().toISOString();
    const status = [];
    const count = (rows) => { const c = {}; for (const l of rows) c[l.source] = (c[l.source] ?? 0) + 1; return c; };
    for (const [source, n] of Object.entries(count(finalFresh))) {
      if (partialRows.has(source)) {
        // Incomplete walk: must not advance lastSuccess.
        const rec = ran.find((r) => sameName(r.name, source));
        status.push({ source, count: n, status: 'partial', lastSuccess: prevStatus.get(source)?.lastSuccess ?? seed[source] ?? null, error: rec?.error ?? 'partial walk' });
      } else status.push({ source, count: n, status: 'fresh', lastSuccess: now, error: null });
    }
    for (const [source, n] of Object.entries(count(carried))) {
      const p = prevStatus.get(source);
      const rec = ran.find((r) => sameName(r.name, source));
      // Deselected this run (ONLY/SKIP): keep the status its last real run left.
      if (!rec && p && sources.some(([nm]) => sameName(nm, source) && !selected(nm))) {
        status.push({ ...p, count: n });
        continue;
      }
      status.push({
        source, count: n, status: 'carried',
        lastSuccess: p?.lastSuccess ?? seed[source] ?? null,
        error: guarded.get(source) ?? (rec ? rec.error : p?.error ?? null),
      });
    }
    // Scrapers that produced nothing and have no rows anywhere: failed outright.
    for (const rec of ran) {
      if (rec.count > 0) continue;
      if (status.some((s) => sameName(s.source, rec.name))) continue;
      const p = prevStatus.get(rec.name);
      status.push({ source: rec.name, count: 0, status: 'failed', lastSuccess: p?.lastSuccess ?? null, error: rec.error });
    }

    const candidates = [...finalFresh, ...carried].map(normalizeDistrict);
    const kept = residentialOnly ? candidates.filter(isResidential) : candidates;
    const rows = (dedupeFn || ((r) => dedupe(r, priority)))(kept);

    return { rows, status, fresh: finalFresh, carried, successCount, total: sources.length };
  }
  return build();
}

/** Merge entries into a status file by source name (refresh-local uses this). */
export function mergeStatus(statusPath, entries, seed = {}) {
  const cur = new Map(readJson(statusPath, []).map((s) => [s.source, s]));
  for (const [src, iso] of Object.entries(seed)) {
    if (!cur.has(src)) cur.set(src, { source: src, count: 0, status: 'carried', lastSuccess: iso, error: null });
  }
  for (const e of entries) cur.set(e.source, { ...cur.get(e.source), ...e });
  const out = [...cur.values()].sort((a, b) => a.source.localeCompare(b.source));
  writeFileSync(statusPath, JSON.stringify(out, null, 1), 'utf-8');
}
