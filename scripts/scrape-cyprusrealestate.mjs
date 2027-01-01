#!/usr/bin/env node
/**
 * scrape-cyprusrealestate.mjs
 * Scrapes Cyprus house listings from cyprus-real.estate — a large international
 * aggregator (~13k sale listings from 100+ agencies). Server-rendered HTML
 * with pagination at /property/page/N/. No browser needed.
 *
 * Listing cards carry price, beds, baths, covered area, property type,
 * location, and image — no detail-page fetch required.
 *
 * Env:
 *   CRE_MAX_PAGES - max result pages to walk, ~20 listings/page (default 100)
 */
import { readFileSync } from 'node:fs';
import { parseArea } from './lib/area.mjs';
import { landType } from './lib/land-type.mjs';

const MAX_PAGES = Number(process.env.CRE_MAX_PAGES ?? 700);
const BASE = 'https://cyprus-real.estate';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const DISTRICTS = ['Nicosia', 'Limassol', 'Larnaca', 'Paphos', 'Famagusta'];
const DISTRICT_ALIASES = {
  Lefkosia: 'Nicosia', Lefkosa: 'Nicosia', Strovolos: 'Nicosia',
  Latsia: 'Nicosia', Lakatameia: 'Nicosia', Egkomi: 'Nicosia',
  Aglantzia: 'Nicosia', Geri: 'Nicosia', Tseri: 'Nicosia',
  Dali: 'Nicosia', Deftera: 'Nicosia', Kokkinotrimithia: 'Nicosia',

  Lemesos: 'Limassol', 'Agios Athanasios': 'Limassol',
  'Agios Tychonas': 'Limassol', Germasogeia: 'Limassol',
  Erimi: 'Limassol', Parekklisia: 'Limassol', Ypsonas: 'Limassol',
  Palodeia: 'Limassol', Pyrgos: 'Limassol', Souni: 'Limassol',
  Mouttagiaka: 'Limassol', Pissouri: 'Limassol', Kolossi: 'Limassol',
  Monagroulli: 'Limassol', Zakaki: 'Limassol',

  Larnaka: 'Larnaca', Dromolaxia: 'Larnaca', Oroklini: 'Larnaca',
  Kiti: 'Larnaca', Pervolia: 'Larnaca', Pyla: 'Larnaca',
  Livadia: 'Larnaca', Aradippou: 'Larnaca', Mazotos: 'Larnaca',
  Tersefanou: 'Larnaca',

  Pafos: 'Paphos', Peyia: 'Paphos', Pegeia: 'Paphos',
  Yeroskipou: 'Paphos', Geroskipou: 'Paphos', Kouklia: 'Paphos',
  Tala: 'Paphos', Polis: 'Paphos', Kissonerga: 'Paphos',
  Chloraka: 'Paphos', Konia: 'Paphos', Mesogi: 'Paphos',
  Emba: 'Paphos', Tremithousa: 'Paphos',

  Ammochostos: 'Famagusta', Paralimni: 'Famagusta',
  'Ayia Napa': 'Famagusta', 'Agia Napa': 'Famagusta',
  Sotira: 'Famagusta', Frenaros: 'Famagusta', Protaras: 'Famagusta',
  Deryneia: 'Famagusta', Liopetri: 'Famagusta',
};

function districtFrom(text) {
  if (!text) return null;
  const direct = DISTRICTS.find(d => text.includes(d));
  if (direct) return direct;
  for (const [alias, canon] of Object.entries(DISTRICT_ALIASES)) {
    if (text.includes(alias)) return canon;
  }
  return null;
}

function parsePrice(html) {
  const m = html.match(/good-item__price[^>]*>.*?€.*?([\d\s]+)/s);
  if (!m) return null;
  const n = parseInt(m[1].replace(/\s/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseCard(card, kind = 'house') {
  const linkMatch = card.match(/href="https:\/\/cyprus-real\.estate\/property\/o(\d+)\/"/);
  if (!linkMatch) return null;
  const id = linkMatch[1];

  const price = parsePrice(card);
  if (!price) return null;

  const titleMatch = card.match(/title="([^"]+)"/);
  const title = titleMatch ? titleMatch[1] : 'Property for sale';

  const bedsMatch = card.match(/(\d+)\s*Bedroom/i);
  const bathsMatch = card.match(/(\d+)\s*Bathroom/i);
  const areaMatch = card.match(/([\d,.]+)\s*sq\.?\s*m/i);
  const imgMatch = card.match(/src="(https:\/\/(?:s3|storage1)\.cyprus-real\.estate\/p\/[^"]+?(?:_\d+x\d+)?\.(?:jpe?g|webp|png))"/);
  const typeMatch = card.match(/bold-font text-secondary-300">([^<]+)</);

  const location = title.replace(/^\d+\s*bedrooms?\s*/i, '')
    .replace(/^(Land|Apartment|Villa|Duplex|Penthouse|Townhouse|House|Maisonette)\s+in\s+/i, '')
    .replace(/\s*No\.\s*\d+$/, '')
    .trim();

  return {
    source: 'Cyprus-Real.Estate',
    ...(kind === 'house' ? {} : { kind }),
    ...(kind === 'plot' ? { plotType: landType(title), zone: null } : {}),
    title,
    price,
    priceDisplay: `€${price.toLocaleString('en-US')}`,
    location: location || 'Cyprus',
    district: districtFrom(title),
    image: imgMatch ? imgMatch[1] : null,
    link: `${BASE}/property/o${id}/`,
    houseSqm: kind !== 'plot' && areaMatch ? parseArea(areaMatch[1]) : null,
    plotSqm: null,
    beds: bedsMatch ? parseInt(bedsMatch[1], 10) : null,
    baths: bathsMatch ? parseInt(bathsMatch[1], 10) : null,
    posted: null,
    buildYear: null,
    ref: `cre-${id}`,
  };
}

// /property/ mixes everything the agency lists: sales, monthly rentals, offices,
// shops and land. So each kind walks only the site's own type categories, and a
// card is dropped as a rental when it carries the site's "per month" period
// marker (a price threshold alone cannot tell a 3,000/month office from a
// 3,000 plot share). Bungalows have no category of their own and are missed.
const SECTIONS = {
  house: ['villas', 'townhouses', 'maisonettes', 'duplexes'],
  flat: ['apartments', 'penthouses'],
  plot: ['land'],
};

export async function scrapeCyprusRealEstate(kind = 'house') {
  const all = [];
  const seen = new Set();

  for (const section of SECTIONS[kind] ?? SECTIONS.house) {
    const root = `${BASE}/property/${section}`;
    let emptyStreak = 0;
    // Walks until three pages in a row bring no unseen card (past the last page
    // the site repeats earlier content); MAX_PAGES is only a safety limit.
    for (let p = 1; p <= MAX_PAGES; p++) {
      const url = p === 1 ? `${root}/` : `${root}/page/${p}/`;
      let html;
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA } });
        if (!res.ok) { emptyStreak++; if (emptyStreak >= 3) break; continue; }
        html = await res.text();
      } catch { emptyStreak++; if (emptyStreak >= 3) break; continue; }

      let unseen = 0;
      for (const card of html.split(/class="good-item\b/).slice(1)) {
        const id = (card.match(/\/property\/o(\d+)\//) || [])[1];
        if (!id || seen.has(`cre-${id}`)) continue;
        seen.add(`cre-${id}`);
        unseen++;
        if (/good-item__period/.test(card)) continue; // "per month" -> rental
        const listing = parseCard(card, kind);
        if (listing) all.push(listing);
      }

      if (unseen === 0) { emptyStreak++; if (emptyStreak >= 3) break; }
      else emptyStreak = 0;
      if (p % 50 === 0) console.log(`  … ${section} page ${p}, ${all.length} listings so far`);
      await new Promise(r => setTimeout(r, 300));
    }
  }

  if (kind === 'plot') await addLandAreas(all);
  return all;
}

/**
 * Land cards carry no area; only the ad's own page does ("Land area" or
 * "Square", then "5 352 sq.m."). Areas already in plots.json are reused, so after the first run only
 * new ads are opened. Stops at the first refusal and keeps what it has.
 */
const AREA_MAX = Number(process.env.CRE_AREA_MAX ?? 1500);
export const landArea = (html) =>
  parseArea((html.match(/(?:Land area|Square)\s*<\/p>\s*<\/span>[\s\S]{0,200}?<p[^>]*>\s*([\d\s.,]+?)\s*sq/i)?.[1] || '').replace(/\s/g, ''));

async function addLandAreas(rows) {
  const known = new Map();
  try {
    for (const p of JSON.parse(readFileSync(new URL('../src/data/plots.json', import.meta.url), 'utf-8'))) {
      if (p.source === 'Cyprus-Real.Estate' && p.plotSqm) known.set(p.link, p.plotSqm);
    }
  } catch { /* first run */ }
  let opened = 0;
  for (const r of rows) {
    if ((r.plotSqm = known.get(r.link) ?? null) || opened >= AREA_MAX) continue;
    opened++;
    try {
      const res = await fetch(r.link, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (res.status === 403 || res.status === 429) { console.log(`  Cyprus-Real.Estate refused (HTTP ${res.status}); areas stop here`); break; }
      if (res.ok) r.plotSqm = landArea(await res.text());
    } catch { /* leave this one without an area */ }
    await new Promise((done) => setTimeout(done, 300));
  }
  // rows after a refusal still get the areas we already knew
  for (const r of rows) r.plotSqm ??= known.get(r.link) ?? null;
}

import { pathToFileURL } from 'node:url';
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await scrapeCyprusRealEstate(process.argv[2] || 'house');
  console.log(JSON.stringify(data, null, 1));
  console.error(`Scraped ${data.length} Cyprus-Real.Estate listings.`);
}
