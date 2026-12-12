/**
 * auction-drop.mjs
 * eAuction's files sit behind a bot check we don't get past, so the user saves
 * them by hand. This keeps one folder per upcoming auction ad without a photo
 * under Documents\Auction photo drop (soonest first, each with a shortcut to
 * the ad), reads any PDF / Word / picture saved there, and stores the first real
 * photo in public/ad-photos + src/data/photo-cache.json (keyed by the ad link,
 * which lib/photos.mjs already uses for ads without a picture).
 * Folders of past auctions and of ads that now have a photo are removed only if
 * they are empty; anything the user saved is never deleted.
 * Env: AUCTION_DROP=<folder> to use another place.
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { photoInFile } from './lib/photo-in-file.mjs';
import { photoFor, isPastAuction } from './lib/photos.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DROP = process.env.AUCTION_DROP || path.join(os.homedir(), 'Documents', 'Auction photo drop');
const CACHE = path.join(ROOT, 'src/data/photo-cache.json');
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const FILE = /\.(pdf|docx?|rtf|jpe?g|png|webp)$/i;

const ads = new Map();
for (const f of ['listings', 'extra-houses', 'flats', 'plots']) {
  const p = path.join(ROOT, 'src/data', f + '.json');
  if (!existsSync(p)) continue;
  for (const a of JSON.parse(readFileSync(p, 'utf8'))) if (a.source === 'eAuction Cyprus' && a.ref && a.link) ads.set(a.ref, a);
}
const dmy = d => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d || ''); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '0000-00-00'; };
const safe = s => s.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);
const refOf = name => (name.match(/\[([A-Z0-9-]+)\]$/) || [])[1];

mkdirSync(DROP, { recursive: true });
const existing = new Map(readdirSync(DROP).filter(n => refOf(n)).map(n => [refOf(n), n]));

// 1. Read what the user saved.
let added = 0;
for (const [ref, name] of existing) {
  const ad = ads.get(ref), dir = path.join(DROP, name);
  if (!ad || cache[ad.link]?.from === 'drop') continue;
  const files = readdirSync(dir).filter(n => FILE.test(n)).sort((a, b) => statSync(path.join(dir, a)).mtimeMs - statSync(path.join(dir, b)).mtimeMs);
  for (const n of files) {
    const buf = readFileSync(path.join(dir, n));
    const img = /\.(jpe?g|png|webp)$/i.test(n) ? sharp(buf) : await photoInFile(buf).catch(() => null);
    if (!img) continue;
    const jpeg = await img.rotate().removeAlpha().resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer().catch(() => null);
    if (!jpeg) continue;
    const out = createHash('sha1').update(jpeg).digest('hex').slice(0, 12) + '.jpg';
    mkdirSync(path.join(ROOT, 'public/ad-photos'), { recursive: true });
    writeFileSync(path.join(ROOT, 'public/ad-photos', out), jpeg);
    cache[ad.link] = { image: 'ad-photos/' + out, from: 'drop', file: n, checkedAt: new Date().toISOString() };
    added++;
    console.log(`photo for ${ref} from ${n}`);
    break;
  }
}
if (added) writeFileSync(CACHE, JSON.stringify(cache, null, 1));

// 2. Folders: one per upcoming ad still without a photo; tidy empty ones.
const want = [...ads.values()].filter(a => !isPastAuction(a) && !photoFor(a) && cache[a.link]?.from !== 'drop');
for (const [ref, name] of existing) {
  if (want.some(a => a.ref === ref)) continue;
  const dir = path.join(DROP, name);
  if (readdirSync(dir).every(n => /\.url$/i.test(n))) rmSync(dir, { recursive: true, force: true });
}
for (const a of want) {
  const name = existing.get(a.ref) || safe(`${dmy(a.auctionDate)} ${(a.location || a.title || '').split(',').slice(0, 2).join(' ')}`) + ` [${a.ref}]`;
  const dir = path.join(DROP, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'Open the auction ad.url'), `[InternetShortcut]\r\nURL=${a.link}\r\n`);
}
writeFileSync(path.join(DROP, 'READ ME.txt'), [
  'One folder per auction ad that has no photo on the site, soonest auction first.',
  'Open the shortcut in a folder, download the files the ad offers (PDF or Word),',
  'and save them in that same folder. A photo or screenshot works too.',
  'The daily 11:00 job pulls out the first real photo and puts it on the site;',
  'you can also run:  npm run auction:drop   in the cyprus-house-listings folder.',
  'Folders disappear by themselves once the ad has a photo or the auction is over,',
  'but only if you saved nothing in them.', '',
].join('\r\n'));
console.log(`${added} new photo(s); ${want.length} ad folder(s) waiting in ${DROP}`);
