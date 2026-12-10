// Galaxia Estates (galaxiaestates.com) — WP Residence. The sale archive
// (/property_action_category/for-sale/page/N) is server-rendered with price, area, city,
// category and baths on each card; beds come from the title ("3-Bedroom ...").
import { parseArea } from '../lib/area.mjs';
import { get, sleep, decode, districtOf, num, finish, row, plotTypeFromText } from './_util.mjs';

const ORIGIN = 'https://galaxiaestates.com/property_category/';
const CAT = { house: ['houses-villas'], flat: ['apartments'], plot: ['plots', 'land'] };
const MAX_PAGES = Number(process.env.GALAXIA_MAX_PAGES ?? 450);
const PAR = 3; // pages are ~500 KB and slow (1-5 s); 3 in flight, staggered
const cache = {};
const PRICE_FLOOR = { house: 20000, flat: 20000, plot: 1000 };

function parseCards(html) {
  const out = [];
  for (const b of html.split('class="property_listing ').slice(1)) {
    const link = (b.match(/data-link="([^"]+)"/) || [])[1];
    if (!link || !/property_action_category\/for-sale\//.test(b)) continue; // sale-side only
    const priceTxt = (b.match(/listing_unit_price_wrapper">\s*([^<]*)</) || [])[1] || '';
    const title = decode((b.match(/<img[^>]+alt="([^"]*)"/) || [])[1]);
    const area = decode((b.match(/property_area_type1">\s*<a[^>]*>([^<]*)</) || [])[1]);
    const city = decode((b.match(/property_city_type1">\s*<a[^>]*>([^<]*)</) || [])[1]);
    const image = (b.match(/data-original="([^"]+)"/) || [])[1];
    const baths = num((b.match(/type1_value">(\d+)<\/span> Baths?/) || [])[1]);
    const beds = num((b.match(/type1_value">(\d+)<\/span> Beds?/) || [])[1]) ?? num((title.match(/(\d+)[- ]bed/i) || [])[1]);
    const sqm = parseArea((b.match(/type1_size"><span[^>]*>Size <span>([\d.,]+)/) || [])[1]);
    const ref = (link.match(/property\/(\d+)/) || [])[1];
    out.push({ link, priceTxt, title, area, city, image, baths, beds, ref, sqm });
  }
  return out;
}

async function walkCat(cat) {
  const cards = [];
  for (let start = 1; start <= MAX_PAGES; start += PAR) {
    const batch = await Promise.all(Array.from({ length: PAR }, async (_, i) => {
      await sleep(i * 300);
      const page = start + i;
      try { return parseCards(await get(`${ORIGIN}${cat}/${page > 1 ? `page/${page}/` : ''}`)); }
      catch { return null; }
    }));
    if (batch.every(b => !b)) break;            // 404 past the last page
    for (const b of batch) if (b) cards.push(...b);
  }
  return cards;
}

async function walk(kind) {
  const all = [];
  for (const c of CAT[kind]) all.push(...await walkCat(c));
  return all;
}

export async function scrapeGalaxia(kind) {
  const cards = await (cache[kind] ??= walk(kind));
  const rows = [];
  for (const c of cards) {
    if (/rent/i.test(c.title) && !/for sale/i.test(c.title)) continue;
    const price = num(c.priceTxt.replace(/[.,]/g, ''));
    if (!price || price < PRICE_FLOOR[kind]) continue;
    rows.push(row({
      source: 'Galaxia Estates', kind, title: c.title, price,
      location: [c.area, c.city].filter(Boolean).join(', '), district: districtOf(c.title.split(/[–-]/).pop()) || districtOf(c.city, c.area),
      image: c.image, link: c.link, houseSqm: kind === 'plot' ? null : c.sqm, plotSqm: kind === 'plot' ? c.sqm : null,
      plotType: kind === 'plot' ? plotTypeFromText(c.title) : undefined, beds: c.beds, baths: c.baths, ref: c.ref,
    }));
  }
  return finish(rows);
}
