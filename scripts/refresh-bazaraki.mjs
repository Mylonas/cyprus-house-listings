#!/usr/bin/env node
/**
 * refresh-bazaraki.mjs
 * Slow, resumable Bazaraki walk for flats, plots and houses, saving to disk
 * after every district so partial progress is always deployable.
 *
 * Order: flats, plots, then houses (Larnaca, Paphos, Famagusta, Nicosia,
 * Limassol). Each district is walked on its own (~2s/page, see
 * lib/bazaraki-walk.mjs). Rows for a district that reached its natural end
 * replace the old ones; an incomplete district is unioned over the old rows by
 * link. The Bazaraki status entry stays 'partial' (lastSuccess untouched) until
 * every district of that kind has completed since SINCE.
 *
 * On HTTP 403/429 the whole run stops at once with exit code 3. Nothing is
 * rotated or worked around: wait, then rerun with the same SINCE — districts
 * already completed since then are skipped, so it resumes where it stopped.
 *
 * Env:  SINCE=ISO  campaign start (default: 6h ago)
 *       ONLY_KINDS=flat,plot,house
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { scrapeBazaraki } from './scrape-bazaraki.mjs';
import { flatsRubric } from './lib/bazaraki-rubric.mjs';
import { scrapeBazarakiPlots } from './scrape-bazaraki-plots.mjs';
import { readWalkState } from './lib/bazaraki-walk.mjs';
import { mergePartial, mergeStatus, readJson } from './lib/aggregate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SINCE = process.env.SINCE || new Date(Date.now() - 6 * 3600e3).toISOString();
const ALL = ['Limassol', 'Nicosia', 'Larnaca', 'Paphos', 'Famagusta'];
const JOBS = [
  { kind: 'flat', file: 'flats', order: ALL, scrape: (d) => scrapeBazaraki('flat', d) },
  { kind: 'plot', file: 'plots', order: ALL, scrape: (d) => scrapeBazarakiPlots(d) },
  { kind: 'house', file: 'listings', order: ['Larnaca', 'Paphos', 'Famagusta', 'Nicosia', 'Limassol'], scrape: (d) => scrapeBazaraki('house', d) },
].filter((j) => !process.env.ONLY_KINDS || process.env.ONLY_KINDS.split(',').includes(j.kind));

const done = (kind, d) => (readWalkState()[kind]?.[d] || '') >= SINCE;
let blocked = false;
let haveFlats = false;
if (JOBS.some((j) => j.kind === 'flat')) {
  try {
    haveFlats = !!(await flatsRubric());
    if (!haveFlats) console.error('Flats category id not found on the page: skipping flats.');
  } catch (err) {
    console.error(`Flats category lookup: ${err.message}`);
    // Refused: stop here instead of sending more requests.
    if (/HTTP (403|429)\b/.test(err.message)) { console.error('BLOCKED: stopped before walking anything.'); process.exit(3); }
  }
}

for (const job of JOBS) {
  if (job.kind === 'flat' && !haveFlats) continue;
  const dataPath = path.join(root, `src/data/${job.file}.json`);
  const statusPath = path.join(root, `src/data/${job.file === 'listings' ? 'listings' : job.file}-status.json`);
  for (const d of job.order) {
    if (done(job.kind, d)) { console.log(`${job.kind} ${d}: already complete since ${SINCE}, skipping`); continue; }
    console.log(`${job.kind} ${d}: walking...`);
    const fresh = await job.scrape([d]);
    const rows = readJson(dataPath, []);
    const old = rows.filter((l) => l.source === 'Bazaraki');
    const others = rows.filter((l) => l.source !== 'Bazaraki');
    const merged = mergePartial(old, fresh, fresh.meta);
    writeFileSync(dataPath, JSON.stringify([...others, ...merged], null, 1), 'utf-8');
    const allDone = ALL.every((x) => done(job.kind, x));
    mergeStatus(statusPath, [{
      source: 'Bazaraki', count: merged.length,
      status: allDone ? 'fresh' : 'partial',
      ...(allDone ? { lastSuccess: new Date().toISOString(), error: null } : { error: `partial: ${ALL.filter((x) => !done(job.kind, x)).join(', ')} not yet complete${fresh.meta.blocked ? ' (blocked HTTP 403/429)' : ''}` }),
    }]);
    console.log(`  ${job.kind} ${d}: ${fresh.length} fetched (${fresh.meta.complete[d] ? 'complete' : 'INCOMPLETE'}); Bazaraki ${job.kind} rows now ${merged.length}`);
    if (fresh.meta.blocked) { blocked = true; break; }
  }
  if (blocked) break;
}

if (blocked) { console.error('BLOCKED (403/429): stopped, progress saved. Wait 60+ min and rerun with the same SINCE.'); process.exit(3); }
console.log('Bazaraki walk finished.');
process.exit(0);
