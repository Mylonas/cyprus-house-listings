// Danos Real Estate (danos.com.cy) — WordPress + Houzez; `properties` REST route exposes property_meta.
import { get, sleep, decode, districtOf, num, kindFromText, plotTypeFromText, finish, row, fmtDate } from './_util.mjs';

const ORIGIN = 'https://www.danos.com.cy/wp-json/wp/v2';
const SALE = 25, RENT = 24, TYPE_HOUSE = 95, TYPE_FLAT = 61, TYPE_PLOT = 57;

// The price field is free text and can carry the rent too:
// "€465,000 For Sale, €2750 For Rent", "Sale Price: €300,000 or Rental Price: €1,500 per month".
// Only the sale figure is read; anything ambiguous or absurd is dropped.
export function salePrice(raw) {
  const s = String(raw ?? '');
  const amounts = s.match(/\d[\d.,]*/g) || [];
  let amount = amounts[0];
  if (amounts.length > 1) {
    amount = s.match(/sale\s*price\s*:?\s*€?\s*(\d[\d.,]*)/i)?.[1]
      ?? s.match(/(\d[\d.,]*)\s*€?\s*for\s+sale/i)?.[1];
  }
  const price = num(amount);
  return price && price < 100_000_000 ? price : null;
}

let postsCache; // one fetch serves all kinds; the server is slow on big pages, so 40 per page
async function fetchAll() {
  const posts = [];
  for (let page = 1; page <= 20; page++) {
    try {
      const batch = await get(`${ORIGIN}/properties?per_page=40&page=${page}&_embed=wp:featuredmedia,wp:term`, { json: true, tries: 4 });
      posts.push(...batch);
      if (batch.length < 40) break;
    } catch (e) {
      if (page > 1 && /HTTP 400/.test(e.message)) break; // past the last page
      throw new Error(`Danos: page ${page} failed (${e.message})`); // keep the previous rows, not a partial list
    }
    await sleep(300);
  }
  return posts;
}

export async function scrapeDanos(kind) {
  const rows = [];
  {
    const batch = await (postsCache ??= fetchAll());
    for (const p of batch) {
      const m = Object.fromEntries(Object.entries(p.property_meta || {}).map(([k, v]) => [k, v[0]]));
      const title = decode(p.title.rendered);
      if ((p.property_status || []).includes(RENT) || /\bfor rent\b|\bto rent\b/i.test(title)) continue;
      const types = p.property_type || [];
      let k = types.includes(TYPE_PLOT) ? 'plot' : types.includes(TYPE_HOUSE) ? 'house' : types.includes(TYPE_FLAT) ? 'flat' : types.length ? null : kindFromText(title);
      if (k !== kind) continue;
      const price = salePrice(m.fave_property_price);
      if (!price || price < (kind === 'plot' ? 1000 : 20000)) continue;
      const terms = (p._embedded?.['wp:term'] || []).flat();
      const city = terms.find(t => t.taxonomy === 'property_city')?.name;
      const area = terms.find(t => t.taxonomy === 'property_area')?.name;
      const location = decode([area, city].filter(Boolean).join(', ')) || decode(m.fave_property_map_address);
      rows.push(row({
        source: 'Danos', kind, title, price, location,
        district: districtOf(city, m.fave_property_map_address, title),
        image: p._embedded?.['wp:featuredmedia']?.[0]?.source_url,
        link: p.link, houseSqm: kind === 'plot' ? null : num(m.fave_property_size),
        plotSqm: kind === 'plot' ? num(m.fave_property_size) : num(m.fave_property_land),
        plotType: kind === 'plot' ? plotTypeFromText(title + ' ' + terms.map(t => t.name).join(' ')) : undefined, beds: num(m.fave_property_bedrooms), baths: num(m.fave_property_bathrooms),
        posted: fmtDate(p.date), buildYear: num(m.fave_property_year), ref: m.fave_property_id || p.id,
      }));
    }
  }
  return finish(rows);
}
