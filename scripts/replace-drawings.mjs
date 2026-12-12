/**
 * replace-drawings.mjs
 * Some ads lead with an architect's drawing, a land-registry sketch or a blank
 * card although their own page also has real photos. Takes the measurements made
 * by audit-photos.mjs (argv[2]), opens the page of each ad whose picture looks
 * like a drawing, and stores the first real photo of that same ad (or of a PDF /
 * Word file it links to) in src/data/photo-cache.json:
 *   { "<ad link>": { image, replaces: "<drawing url>", checkedAt } }
 * lib/photos.mjs then shows the photo instead of the drawing.
 * One request a second per host; a host is dropped on 403/429/503.
 * Checked ads are remembered next to the measurements for 30 days.
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { photoInFile } from './lib/photo-in-file.mjs';
import { measure, looksDrawn, clearPhoto, galleryOf } from './lib/drawings.mjs';

const IN = process.argv[2];
if (!IN) { console.error('usage: node scripts/replace-drawings.mjs <audit.jsonl>'); process.exit(1); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'src/data/photo-cache.json');
const SEEN = IN + '.pages.json';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const load = f => existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
const cache = load(CACHE), seen = load(SEEN);
const save = () => { writeFileSync(CACHE, JSON.stringify(cache, null, 1)); writeFileSync(SEEN, JSON.stringify(seen)); };

const drawn = new Set(readFileSync(IN, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(looksDrawn).map(x => x.u));
const todo = {};
for (const f of ['listings', 'extra-houses', 'flats', 'plots']) {
  for (const a of JSON.parse(readFileSync(path.join(ROOT, 'src/data', f + '.json'), 'utf8'))) {
    if (!a.link || !drawn.has(a.image)) continue;
    const s = seen[a.link];
    if (s && s.image === a.image && Date.now() - s.at < 30 * 86400e3) continue;
    (todo[new URL(a.link).host] ??= new Map()).set(a.link, a.image);
  }
}

class Blocked extends Error {}
async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
  if ([403, 429, 503].includes(res.status)) throw new Blocked(res.status);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

async function find(link, image, stat) {
  const page = await get(link);
  await sleep(1000);
  if (!page) return undefined;
  const html = page.toString('utf8');
  for (const u of galleryOf(link, image, html).slice(0, 12)) {
    const buf = await get(u).catch(e => { if (e instanceof Blocked) throw e; return null; });
    await sleep(300);
    if (buf && clearPhoto(await measure(buf))) return u;
  }
  const files = [...new Set([...html.matchAll(/href=["']([^"']+\.(?:pdf|docx?|rtf)(?:\?[^"']*)?)["']/gi)].map(m => new URL(m[1].replace(/&amp;/g, '&'), link).href))]
    .filter(u => !/privacy|terms|cookie|policy|gdpr/i.test(u));
  for (const u of files.slice(0, 4)) {
    stat.files++;
    const buf = await get(u).catch(() => null);
    await sleep(1000);
    const photo = buf && await photoInFile(buf).catch(() => null);
    if (!photo) continue;
    const jpeg = await photo.rotate().removeAlpha().resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
    const name = createHash('sha1').update(jpeg).digest('hex').slice(0, 12) + '.jpg';
    mkdirSync(path.join(ROOT, 'public/ad-photos'), { recursive: true });
    writeFileSync(path.join(ROOT, 'public/ad-photos', name), jpeg);
    stat.fromFile++;
    return 'ad-photos/' + name;
  }
  return null;
}

await Promise.all(Object.entries(todo).map(async ([host, ads]) => {
  const stat = { ads: ads.size, replaced: 0, onlyDrawings: 0, failed: 0, files: 0, fromFile: 0 };
  for (const [link, image] of ads) {
    let found;
    try { found = await find(link, image, stat); } catch (e) {
      if (e instanceof Blocked) { stat.stopped = 'HTTP ' + e.message; break; }
    }
    if (found === undefined) { stat.failed++; continue; }
    seen[link] = { image, at: Date.now() };
    if (found) { cache[link] = { image: found, replaces: image, checkedAt: new Date().toISOString() }; stat.replaced++; } else stat.onlyDrawings++;
    if ((stat.replaced + stat.onlyDrawings) % 25 === 0) save();
  }
  save();
  console.log(host, JSON.stringify(stat));
}));
