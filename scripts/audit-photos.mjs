/**
 * audit-photos.mjs
 * Looks at the picture each ad already has and records which are dead, tiny, or
 * look like a logo / map / plan / blank card. Read-only on the data; writes the
 * measurements to the JSONL file given as argv[2], and resumes from it.
 * Politeness: at most 4 requests a second per host; a host is dropped on
 * 403/429/503. Sites that refuse automated reads are not touched.
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { analyze } from './lib/photo-in-file.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node scripts/audit-photos.mjs <out.jsonl>'); process.exit(1); }
const SKIP = /(^|\.)(bazaraki\.com|eauction-cy\.com|cdn\.cy|home\.cy|realting\.com|buysellcyprus\.com|remu\.com\.cy|aplaceinthesun\.com|cyprus-real\.estate)$/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const done = new Set(existsSync(OUT) ? readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).u) : []);

const hosts = {};
for (const f of ['listings', 'extra-houses', 'flats', 'plots']) {
  for (const a of JSON.parse(readFileSync(new URL(`../src/data/${f}.json`, import.meta.url), 'utf8'))) {
    if (!/^https?:/.test(a.image || '')) continue;
    const h = new URL(a.image).host;
    if (!SKIP.test(h) && !done.has(a.image)) (hosts[h] ??= new Set()).add(a.image);
  }
}

async function look(u) {
  const res = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { Accept: 'image/*' } });
  if ([403, 429, 503].includes(res.status)) return { u, blocked: res.status };
  if (!res.ok) return { u, bad: 'http ' + res.status };
  const buf = Buffer.from(await res.arrayBuffer());
  try {
    const meta = await sharp(buf).metadata();
    const { data, info } = await sharp(buf).resize({ width: 300, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { entropy } = await sharp(buf).removeAlpha().stats();
    const g = await sharp(buf).removeAlpha().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let d = '';
    for (let y = 0; y < 8; y++) { let b = 0; for (let x = 0; x < 8; x++) b = b * 2 + (g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0); d += b.toString(16).padStart(2, '0'); }
    const s = analyze(data, info.width, info.height);
    return { u, w: meta.width, h: meta.height, kb: Math.round(buf.length / 1024), sat: +s.sat.toFixed(1), white: +s.white.toFixed(2), ent: +entropy.toFixed(2), d, sha: createHash('sha1').update(buf).digest('hex').slice(0, 12) };
  } catch { return { u, bad: 'not an image' }; }
}

await Promise.all(Object.entries(hosts).map(async ([h, set]) => {
  let stop = false, n = 0, strikes = 0;
  const jobs = new Set();
  for (const u of set) {
    if (stop) break;
    while (jobs.size >= 6) await Promise.race(jobs);
    const p = look(u).catch(() => ({ u, err: 1 })).then(r => {
      if (r.blocked) { if (++strikes >= 3) stop = true; return; }
      if (r.err) return;
      n++; appendFileSync(OUT, JSON.stringify(r) + '\n');
    }).finally(() => jobs.delete(p));
    jobs.add(p);
    await sleep(250);
  }
  await Promise.all(jobs);
  console.log(h, 'checked', n, 'of', set.size, stop ? 'STOPPED: refused' : '');
}));
