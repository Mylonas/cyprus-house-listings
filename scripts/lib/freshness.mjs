/**
 * freshness.mjs
 * When was this ad last confirmed on its source site? Drives the "hide stale
 * ads" filter on both dev pages.
 *
 * A full scrape drops ads that have gone, so every row of a source is as fresh
 * as that source's last successful run in the same feed. Bazaraki is finer
 * grained: it is walked a district at a time and can stop half way, so a row's
 * own `seenAt`, or its district's last completed walk, wins when newer.
 *
 * Returns whole hours since the epoch (short to serialise), or null when the
 * source has never been refreshed since dates were recorded.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f, fallback) => { try { return JSON.parse(readFileSync(path.join(root, 'src/data', f), 'utf-8')); } catch { return fallback; } };
const walks = read('bazaraki-walk-state.json', {});

/** @param {'listings'|'flats'|'extra-houses'|'plots'} feed  @param {'house'|'flat'|'plot'} kind */
export function freshness(feed, kind) {
  const last = new Map(read(`${feed}-status.json`, []).map((s) => [s.source, s.lastSuccess]));
  return (l) => {
    const dates = [last.get(l.source), l.seenAt];
    if (l.source === 'Bazaraki') dates.push(walks[kind]?.[l.district]);
    const t = Math.max(...dates.map((d) => Date.parse(d ?? '') || 0));
    return t ? Math.floor(t / 3600e3) : null;
  };
}
