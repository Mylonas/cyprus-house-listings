/**
 * enrich-photos.mjs
 * Finds real photos for ads that have none (image null/empty, or the
 * Cyprus-Real.Estate agency-logo placeholder), by reading each ad's own detail
 * page - og:image, JSON-LD, gallery markup - and, failing that, PDFs/brochures
 * linked from the ad. Result goes to src/data/photo-cache.json:
 *   { "<ad link>": { image: "<https url | ad-photos/x.jpg>" | null, checkedAt } }
 * Build scripts can overlay it; this script never edits the data JSONs.
 *
 * Politeness: one request per second per host, hosts in parallel. A host is
 * abandoned for the run on 403/429/503 or a challenge page; nothing is bypassed.
 * Excluded hosts: Bazaraki, eAuction, Zyprus (fine already), home.cy, Realting,
 * BuySellCyprus, REMU.
 *
 * Env: PHOTO_LIMIT=<n> caps the number of ads fetched this run.
 * Incremental: cached hits are skipped; null results are retried after 14 days.
 * Always exits 0.
 *
 * The photo-vs-map/logo discriminator (analyze/isPhoto) and the pdf.js image
 * walk mirror scripts/harvest-eauction.mjs, which does not export them.
 */
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILES = ['listings', 'extra-houses', 'flats', 'plots'].map(f => path.join(ROOT, 'src/data', f + '.json'));
const CACHE_FILE = path.join(ROOT, 'src/data/photo-cache.json');
const PHOTO_DIR = path.join(ROOT, 'public/ad-photos');
const RETRY_MS = 14 * 86400e3;
const DELAY_MS = 1000;
const LIMIT = Number(process.env.PHOTO_LIMIT) || Infinity;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const PLACEHOLDER_RE = /cyprusrealestate_320x320/;
const EXCLUDED_HOSTS = /(^|\.)(bazaraki|eauction-cy|zyprus|home|realting|buysellcyprus|remu)\./i;
const ALLOWED_HOSTS = new Set([
  'cyprus-real.estate', 'giovani.cy', 'www.aplaceinthesun.com', 'www.danos.com.cy',
  'galaxiaestates.com', 'www.cyprusproperties.com.cy', 'nchrealestate.com',
]);
const BAD_IMG = /logo|favicon|icon|avatar|sprite|placeholder|no-?image|noimg|social-share|banner|badge|watermark|\.svg(\?|$)|\.gif(\?|$)|\/themes\/|\/plugins\/|gravatar|map[-_.]|flag|screenshot|eservices|cadastr|dls[_.-]/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha12 = buf => createHash('sha1').update(buf).digest('hex').slice(0, 12);

// ---- Photo discriminator (same thresholds as harvest-eauction.mjs) ---------
function analyze(rgba, w, h) {
  let satSum = 0, white = 0, n = 0;
  const step = Math.max(1, Math.floor((w * h) / 20000));
  for (let i = 0; i < w * h; i += step) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx === 0 ? 0 : (mx - mn) / mx * 100;
    if (mx > 235 && (mx - mn) < 15) white++;
    n++;
  }
  return { sat: satSum / n, white: white / n };
}
const isPhoto = (s, w, h) => s.sat >= 12 && s.white <= 0.5 && w >= 200 && h >= 200;

function toRgba(img) {
  const { width: w, height: h, kind, data } = img;
  if (kind === 3) return data;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    if (kind === 2) { rgba[p * 4] = data[p * 3]; rgba[p * 4 + 1] = data[p * 3 + 1]; rgba[p * 4 + 2] = data[p * 3 + 2]; }
    else { const v = data[p] || 0; rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = v; }
    rgba[p * 4 + 3] = 255;
  }
  return rgba;
}

function getPdfImage(page, name) {
  return new Promise(res => {
    let done = false;
    const cb = o => { if (!done) { done = true; res(o); } };
    setTimeout(() => cb(null), 4000);
    try { page.objs.get(name, cb); } catch { cb(null); }
  });
}

/** First real photo inside a PDF buffer, as {rgba,width,height} or null. */
async function pdfPhoto(buffer) {
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const deadline = Date.now() + 40000;
  let scanned = 0;
  for (let pn = 1; pn <= Math.min(doc.numPages, 12); pn++) {
    const page = await doc.getPage(pn);
    const ops = await page.getOperatorList();
    const seen = new Set();
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (scanned >= 25 || Date.now() > deadline) return null;
      const fn = ops.fnArray[i];
      if (fn !== OPS.paintImageXObject && fn !== OPS.paintJpegXObject) continue;
      const name = ops.argsArray[i][0];
      if (typeof name !== 'string' || seen.has(name)) continue;
      seen.add(name); scanned++;
      const img = await getPdfImage(page, name);
      if (!img || !img.data) continue;
      const rgba = toRgba(img);
      if (isPhoto(analyze(rgba, img.width, img.height), img.width, img.height)) return { rgba, width: img.width, height: img.height };
    }
  }
  return null;
}

// ---- HTTP -----------------------------------------------------------------
class Blocked extends Error {}

async function get(url, host, { binary = false, maxBytes = 20e6 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: binary ? '*/*' : 'text/html,*/*' }, redirect: 'follow', signal: ctl.signal });
    if ([403, 429, 503].includes(res.status)) throw new Blocked(`${host} HTTP ${res.status}`);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) return null;
    if (binary) return buf;
    const body = buf.toString('utf8');
    if (/Just a moment\.\.\.|cf-chl-|challenge-platform|Attention Required/i.test(body.slice(0, 6000)) && body.length < 60000) throw new Blocked(`${host} challenge page`);
    return body;
  } catch (e) {
    if (e instanceof Blocked) throw e;
    return null;
  } finally { clearTimeout(t); }
}

// ---- HTML helpers ----------------------------------------------------------
const decode = s => s.replace(/&amp;/g, '&').replace(/&#038;/g, '&').replace(/&quot;/g, '"');
const abs = (u, base) => { try { return new URL(decode(u.trim()), base).href; } catch { return null; } };

function metaImages(html) {
  const out = [];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/gi)) {
    const c = m[0].match(/content=["']([^"']*)["']/i);
    if (c && c[1]) out.push(c[1]);
  }
  for (const m of html.matchAll(/<script[^>]+ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const im of m[1].matchAll(/"image"\s*:\s*(\[[^\]]*\]|"[^"]*"|\{[^}]*\})/g)) {
      for (const u of im[1].matchAll(/https?:\\?\/\\?\/[^"\\]+(?:\\\/[^"\\]*)*/g)) out.push(u[0].replace(/\\\//g, '/'));
    }
  }
  return out;
}

/** Candidates in document order: gallery anchors/lazy imgs inside `scope`. */
function galleryImages(scope) {
  const out = [];
  for (const m of scope.matchAll(/<a[^>]+href=["']([^"']+\.(?:jpe?g|png|webp)(?:\?[^"']*)?)["']/gi)) out.push(m[1]);
  for (const m of scope.matchAll(/<img[^>]+>/gi)) {
    const t = m[0];
    const u = (t.match(/\b(?:data-src|data-lazy-src|data-original)=["']([^"']+)["']/i) || t.match(/\bsrc=["']([^"']+)["']/i) || [])[1];
    if (u && !/^data:/.test(u)) out.push(u);
  }
  return out;
}

const pdfLinks = (html, base) => [...new Set([...html.matchAll(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)]
  .map(m => abs(m[1], base)).filter(u => u && !/privacy|terms|cookie|policy|gdpr|price-?list-?form/i.test(u)))];

// ---- Per-source extraction -------------------------------------------------
/** Returns ordered candidate image URLs for the ad's own photos. */
function candidates(host, link, html) {
  const meta = metaImages(html).map(u => abs(u, link)).filter(Boolean);
  const num = (link.match(/(\d{4,7})(?:\/|$)/) || [])[1];
  switch (host) {
    case 'cyprus-real.estate':
      // Related-ad / area-guide / agent images all live elsewhere in the page;
      // only the head metadata is trustworthy. logo-sm.jpg = no photo published.
      return meta.filter(u => !/\/img\/logos\//.test(u));
    case 'giovani.cy':
      return meta.filter(u => /\/wp-content\/uploads\//.test(u));
    case 'www.aplaceinthesun.com': {
      const ref = (html.match(/\/property\/media\/images\/\d+\/(AL\d+)\//) || [])[1];
      const own = [...meta, ...galleryImages(html)].map(u => abs(u, link)).filter(Boolean);
      const idFromLink = (link.match(/\/ap(\d+)\//i) || [])[1];
      return own.filter(u => /\/property\/media\/images\/\d+\/AL\d+\//.test(u) && (idFromLink ? u.includes('AL' + idFromLink) : true));
    }
    case 'nchrealestate.com':
      return meta.filter(u => num && new RegExp('/' + num + '/').test(u));
    case 'galaxiaestates.com': {
      const gal = [...html.matchAll(/<a[^>]+href=["']([^"']+\.(?:jpe?g|png|webp))["'][^>]*class=["'][^"']*prettygalery/gi)].map(m => abs(m[1], link));
      return gal.filter(Boolean);
    }
    case 'www.cyprusproperties.com.cy': {
      const i = html.indexOf('gallery-container');
      const j = html.indexOf('property-head', i);
      if (i < 0) return [];
      const scope = html.slice(i, j > i ? j : i + 4000);
      return [...scope.matchAll(/(?:src|href)=["'](https?:[^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi)].map(m => abs(m[1], link));
    }
    case 'www.danos.com.cy': {
      const ok = u => /\/wp-content\/uploads\/20\d\d\//.test(u) && !/logo|icon|1024x1024|\d{9,}_n/i.test(u);
      const ogs = meta.filter(ok);
      if (ogs.length) return ogs;
      const fl = [...html.matchAll(/<img[^>]*class=["'][^"']*img-fluid[^"']*["'][^>]*src=["']([^"']+)["']/gi)].map(m => abs(m[1], link)).filter(Boolean);
      return fl.filter(ok);
    }
    default: return [];
  }
}

async function verifyRemote(url, host) {
  if (BAD_IMG.test(url.replace(/^https?:\/\/[^/]+/, '').split('/').pop())) return false;
  const buf = await get(url, host, { binary: true, maxBytes: 15e6 });
  if (!buf) return false;
  try {
    const { data, info } = await sharp(buf).resize({ width: 400, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const meta = await sharp(buf).metadata();
    if ((meta.width || 0) < 300 || (meta.height || 0) < 200) return false;
    const st = analyze(data, info.width, info.height);
    return st.white <= 0.6 && st.sat >= 3; // very grey + white = logo/plan, reject
  } catch { return false; }
}

async function pdfFallback(link, html, host, state) {
  for (const pdf of pdfLinks(html, link).slice(0, 2)) {
    await sleep(DELAY_MS);
    const buf = await get(pdf, host, { binary: true, maxBytes: 25e6 });
    if (!buf || buf.slice(0, 4).toString() !== '%PDF') continue;
    let ph;
    try { ph = await pdfPhoto(buf); } catch { ph = null; }
    if (!ph) continue;
    const jpeg = await sharp(Buffer.from(ph.rgba.buffer, ph.rgba.byteOffset, ph.rgba.byteLength), { raw: { width: ph.width, height: ph.height, channels: 4 } })
      .removeAlpha().resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
    mkdirSync(PHOTO_DIR, { recursive: true });
    const name = `${sha12(jpeg)}.jpg`;
    const file = path.join(PHOTO_DIR, name);
    if (!existsSync(file)) writeFileSync(file, jpeg);
    state.fromPdf++;
    return `ad-photos/${name}`;
  }
  return null;
}

// ---- Main -------------------------------------------------------------------
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : {};
const save = () => writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1));

const needed = new Map(); // link -> host
for (const f of DATA_FILES) {
  if (!existsSync(f)) continue;
  for (const ad of JSON.parse(readFileSync(f, 'utf8'))) {
    if (!ad.link) continue;
    const bad = !ad.image || PLACEHOLDER_RE.test(ad.image);
    if (!bad) continue;
    let host; try { host = new URL(ad.link).host; } catch { continue; }
    if (EXCLUDED_HOSTS.test(host) || !ALLOWED_HOSTS.has(host)) continue;
    needed.set(ad.link, host);
  }
}

const now = Date.now();
const todo = [];
const stats = {};
for (const [link, host] of needed) {
  const s = (stats[host] ||= { needed: 0, found: 0, none: 0, fromPdf: 0, rejected: 0, blocked: false });
  s.needed++;
  const c = cache[link];
  if (c && c.image) { s.found++; continue; }
  if (c && now - Date.parse(c.checkedAt) < RETRY_MS) { s.none++; continue; }
  todo.push([link, host]);
}
todo.length = Math.min(todo.length, LIMIT);
console.log(`needing photos: ${needed.size}; to fetch now: ${todo.length}`);

const byHost = {};
for (const [l, h] of todo) (byHost[h] ||= []).push(l);

let processed = 0;
async function worker(host, links) {
  const s = stats[host];
  for (const link of links) {
    if (s.blocked) break;
    let image = null;
    try {
      const html = await get(link, host);
      await sleep(DELAY_MS);
      if (html) {
        const cands = candidates(host, link, html);
        for (const u of cands.slice(0, 3)) {
          if (await verifyRemote(u, host)) { image = u; break; }
          s.rejected++;
          await sleep(DELAY_MS);
        }
        if (!image) { image = await pdfFallback(link, html, host, s); }
      } else {
        continue; // transient failure: leave uncached
      }
    } catch (e) {
      if (e instanceof Blocked) { s.blocked = true; console.log('BLOCKED:', e.message); break; }
    }
    cache[link] = { image, checkedAt: new Date().toISOString() };
    if (image) s.found++; else s.none++;
    if (++processed % 25 === 0) save();
  }
}

try {
  await Promise.all(Object.entries(byHost).map(([h, l]) => worker(h, l)));
} catch (e) { console.log('error:', e.message); }
save();
console.log(JSON.stringify(stats, null, 1));
process.exit(0);
