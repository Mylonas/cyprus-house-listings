#!/usr/bin/env node
/**
 * scrape-dom.mjs
 * DOM real estate (dom.com.cy) — the Prime Property Group portal, one of the
 * largest inventories on the island (~30k objects across all categories). The
 * catalog is server-rendered Bitrix with clean pagination:
 *   /en/catalog/sale/type-house/?page=N   (20 cards per page; type-apartment for flats,
 *   type-land for plots)
 * so a plain fetch walks the whole house inventory — no browser needed.
 *
 * Each card is a schema.org/Product block holding the detail link
 * (/en/catalog/sale/<id>/), title ("Villa in Limassol / Potamos Germasogeias"),
 * slider images, Total area / Bedrooms / Plot Size features and a machine-
 * readable price meta. No posted date is published on cards.
 *
 * Env:
 *   DOM_MAX_PAGES - hard page cap (default 400; the walk stops early when a
 *                   page has no cards or no ad not already seen)
 */
import { pathToFileURL } from 'node:url';
import { fetchPage, httpAttempt } from './lib/fetch-page.mjs';
import { landType } from './lib/land-type.mjs';

const MAX_PAGES = Number(process.env.DOM_MAX_PAGES ?? 1000);
const ORIGIN = 'https://dom.com.cy';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
// One page at a time with a pause: three at once with none got us refused
// (HTTP 429) part way through the 845 pages of flats.
const CONCURRENCY = 1;
export const PACE = { ms: 500 }; // tests set this to 0

const DISTRICTS = ['Nicosia', 'Limassol', 'Larnaca', 'Paphos', 'Famagusta'];

function districtFrom(loc) {
  const s = loc || '';
  for (const d of DISTRICTS) if (new RegExp(`\\b${d}\\b`, 'i').test(s)) return d;
  return null;
}

// The portal was rebuilt on Nuxt in 2026: cards are <div class="property-card">
// blocks, the pager is ?page=N (the old Bitrix ?page=page-N now returns nothing).
function parseCards(html) {
  const blocks = html.split('class="w-full property-card').slice(1);
  const out = [];
  for (const raw of blocks) {
    const b = raw.replace(/ data-v-[a-z0-9]+/g, '');
    const id = (b.match(/href="\/en\/catalog\/sale\/(\d+)\/"/) || [])[1];
    if (!id) continue;
    const title = (b.match(/<h3 class="card-title"[^>]*>([^<]+)</) || [])[1]?.trim() || null;
    const price = Number((b.match(/class="price-amount">[^\d<]*([\d,]+)/) || [])[1]?.replace(/,/g, '')) || null;
    const images = [...new Set(
      [...b.matchAll(/<img[^>]+src="(\/img\/[^"]+)"/g)].map(m => ORIGIN + m[1]),
    )];
    const spec = label => (b.match(new RegExp(`spec-key">${label}</dt><dd class="spec-val">([\\d\\s.,]+)`)) || [])[1];
    const num = v => (v ? Math.round(Number(v.replace(/[^\d.]/g, ''))) || null : null);
    // Title reads "New 4-bedroom house in Nicosia / Latsia"; the place line
    // reads "Latsia · Nicosia".
    const place = (b.match(/class="place-text"[^>]*>([^<]+)</) || [])[1]?.trim();
    const locM = title && title.match(/\bin\s+(.+)$/i);
    const location = place ? place.replace(/\s*·\s*/g, ', ') : locM ? locM[1].replace(/\s*\/\s*/g, ', ') : null;
    out.push({
      id, title, price, images, location,
      houseSqm: num(spec('Area')),
      plotSqm: num(spec('Plot')),
      beds: num(spec('Bedrooms')),
      baths: num(spec('Bathrooms')),
    });
  }
  return out;
}

export async function scrapeDom(kind = 'house') {
  const type = { flat: 'type-apartment', plot: 'type-land' }[kind] ?? 'type-house';
  const all = [];
  const seen = new Set();
  let done = false;
  for (let start = 1; start <= MAX_PAGES && !done; start += CONCURRENCY) {
    const batch = [];
    for (let p = start; p < start + CONCURRENCY && p <= MAX_PAGES; p++) {
      const url = `${ORIGIN}/en/catalog/sale/${type}/${p === 1 ? '' : `?page=${p}`}`;
      batch.push(
        fetchPage({ source: 'DOM real estate', page: p, attempt: httpAttempt(url, { headers: { 'User-Agent': UA } }) })
          .then(html => parseCards(html ?? '')),
      );
    }
    for (const cards of await Promise.all(batch)) {
      if (cards.length === 0) { done = true; break; }
      let added = 0;
      for (const c of cards) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        added++; // any new ad is progress: whole pages can be price-on-request
        if (c.price == null) continue; // price-on-request
        all.push({
          source: 'DOM real estate',
          ...(kind === 'house' ? {} : { kind }),
          ...(kind === 'plot' ? { plotType: landType(c.title), zone: null } : {}),
          title: c.title || { flat: 'Apartment for sale', plot: 'Land for sale' }[kind] || 'House for sale',
          price: c.price,
          priceDisplay: `€${c.price.toLocaleString('en-US')}`,
          location: c.location || 'Cyprus',
          district: districtFrom(c.location || c.title),
          image: c.images[0] || null,
          images: c.images,
          link: `${ORIGIN}/en/catalog/sale/${c.id}/`,
          houseSqm: kind === 'plot' ? null : c.houseSqm,
          plotSqm: kind === 'plot' ? c.plotSqm ?? c.houseSqm : c.plotSqm,
          beds: c.beds,
          baths: c.baths,
          posted: null, postedTs: null, buildYear: null,
          ref: c.id,
        });
      }
      if (added === 0) done = true; // pager past the end repeats content
    }
    if (!done) await new Promise((r) => setTimeout(r, PACE.ms));
  }
  return all;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await scrapeDom(process.argv[2] || 'house');
  console.log(JSON.stringify(data, null, 1));
  console.error(`Scraped ${data.length} DOM real estate listings.`);
}
