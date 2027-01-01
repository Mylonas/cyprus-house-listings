// Chris Michael Property Group (chris-michael.com.cy) — WordPress + WP Residence. Its
// public REST API returns every field, 100 ads a request, and can be asked for
// "For sale" only (most of the site's 6,000 ads are sold or rented).
import { fetchPage, httpAttempt } from '../lib/fetch-page.mjs';
import { landType } from '../lib/land-type.mjs';
import { UA, sleep, decode, districtOf, num, finish, row, fmtDate } from './_util.mjs';

const API = 'https://chris-michael.com.cy/wp-json/wp/v2/estate_property';
const FOR_SALE = 29;
const FIELDS = 'id,date,link,title,property_category,property_city,property_price,property_size,property_lot_size,property_bedrooms,property_bathrooms,property_address,property-year,property-coverage,property-density,property-plot-type,property_latitude,property_longitude,propertycode,yoast_head_json.og_image';
const PER_PAGE = 100;
const PRICE_FLOOR = { house: 20000, flat: 20000, plot: 1000 };
export const PACE = { ms: 1000 }; // tests set this to 0

// Term ids of the site's own categories and cities.
const LAND = { 70: '', 246: '', 249: 'Agricultural', 253: 'Agricultural', 247: 'Commercial', 245: 'Commercial', 248: 'Residential', 252: 'Residential', 250: 'Industrial', 254: 'Industrial', 251: 'Tourist', 255: 'Tourist' };
const HOUSE = new Set([18, 50, 86]);
const FLAT = new Set([27, 73, 84, 87, 88]);
const CITY = { 131: 'Limassol', 224: 'Limassol', 135: 'Famagusta', 158: 'Famagusta', 138: 'Larnaca', 281: 'Larnaca', 227: 'Larnaca', 144: 'Nicosia', 226: 'Nicosia', 244: 'Nicosia', 280: 'Nicosia', 140: 'Paphos' };

/** The ad's kind, or null for offices, shops and other commercial property. */
export function kindOf(ad) {
  const cats = ad.property_category ?? [];
  const beds = num(ad.property_bedrooms);
  if (cats.some((c) => c in LAND) && !beds) return 'plot';
  if (cats.some((c) => HOUSE.has(c))) return 'house';
  if (cats.some((c) => FLAT.has(c))) return 'flat';
  return null;
}

export function toRow(ad, kind) {
  const plot = kind === 'plot';
  const title = decode(ad.title?.rendered);
  const district = (ad.property_city ?? []).map((c) => CITY[c]).find(Boolean) ?? districtOf(title);
  const area = decode(ad.property_address);
  const cats = (ad.property_category ?? []).map((c) => LAND[c]).filter(Boolean).join(' ');
  const coord = (v) => (Number(v) > 0 ? Number(v) : null);
  return row({
    source: 'Chris Michael', kind, title, price: num(ad.property_price), link: ad.link, district,
    location: [area, district].filter((t, i, a) => t && a.indexOf(t) === i).join(', '),
    image: ad.yoast_head_json?.og_image?.[0]?.url, ref: ad.propertycode || ad.id, posted: fmtDate(ad.date),
    houseSqm: plot ? null : num(ad.property_size),
    // some plots have their size in the building-size field
    plotSqm: kind === 'flat' ? null : num(ad.property_lot_size) ?? (plot ? num(ad.property_size) : null),
    beds: plot ? null : num(ad.property_bedrooms), baths: plot ? null : num(ad.property_bathrooms),
    buildYear: plot ? null : num(ad['property-year']),
    plotType: plot ? landType(ad['property-plot-type']) ?? landType(cats) ?? landType(title) : undefined,
    density: num(ad['property-density']), coverage: num(ad['property-coverage']),
    lat: coord(ad.property_latitude), lng: coord(ad.property_longitude),
  });
}

let cache;
async function walk() {
  const all = [];
  for (let p = 1; p <= 100; p++) {
    const ads = await fetchPage({
      source: 'Chris Michael', page: p, parse: (b) => JSON.parse(b),
      attempt: httpAttempt(`${API}?property_action_category=${FOR_SALE}&per_page=${PER_PAGE}&page=${p}&_fields=${FIELDS}`, () => ({ headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(45000) })),
    });
    if (!Array.isArray(ads)) break;
    all.push(...ads);
    if (ads.length < PER_PAGE) break;
    await sleep(PACE.ms);
  }
  return all;
}

export async function scrapeChrisMichael(kind) {
  const ads = await (cache ??= walk());
  return finish(ads.filter((ad) => kindOf(ad) === kind).map((ad) => toRow(ad, kind)).filter((r) => r.price >= PRICE_FLOOR[kind]));
}
