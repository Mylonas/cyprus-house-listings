// Cyprus Estate Agency (cyprusestateagency.com) — WP MyHome theme; POST /myhome/v1/estates returns price + attributes.
import { parseArea } from '../lib/area.mjs';
import { fetchPage, httpAttempt } from '../lib/fetch-page.mjs';
import { UA, sleep, decode, districtOf, num, finish, row, plotTypeFromText } from './_util.mjs';

const API = 'https://cyprusestateagency.com/wp-json/myhome/v1/estates';
const TYPES = { house: ['Houses - Villas'], flat: ['Apartments - Flats'], plot: ['Land and Building Plots', 'Agricultural'] };

export async function scrapeCyprusEstateAgency(kind) {
  const rows = [];
  const limit = 50;
  for (let page = 1; page <= 30; page++) {
    const r = await fetchPage({
      source: 'Cyprus Estate Agency', page, parse: JSON.parse,
      attempt: httpAttempt(API, () => ({
        method: 'POST', body: JSON.stringify({ limit, page, 'offer-type': ['sale'] }),
        headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(45000),
      })),
    });
    if (!r?.results?.length) break;
    for (const e of r.results) {
      const a = Object.fromEntries(e.attributes.map(x => [x.slug, x.values.map(v => decode(v.value)).join(', ')]));
      if (!TYPES[kind].includes(a['property-type'])) continue;
      if (!/for sale/i.test(a['offer-type'] || '')) continue;
      if (/sold|reserved|rented/i.test(JSON.stringify(e.status || '')) ) continue;
      const price = num(String(e.price?.[0]?.price ?? '').replace(/[.,]/g, ''));
      if (!price || price < (kind === 'plot' ? 1000 : 20000)) continue;
      const yr = num((a['year-built'] || '').match(/\d{4}/)?.[0]);
      rows.push(row({
        source: 'Cyprus Estate Agency', kind, title: decode(e.name), price,
        location: decode([a.neighborhood, a.city].filter(Boolean).join(', ')),
        district: districtOf(a.city), image: e.image, link: e.link,
        houseSqm: kind === 'plot' ? null : parseArea(a['attribute_20']) ?? parseArea(a['property-size']), plotSqm: parseArea(a['lot-size']),
        plotType: kind === 'plot' ? (a['property-type'] === 'Agricultural' ? 'Agricultural' : plotTypeFromText(e.name) || 'Residential') : undefined,
        zone: kind === 'plot' ? a['attribute_24'] || null : undefined, density: kind === 'plot' ? a['attribute_25'] || null : undefined,
        coverage: kind === 'plot' ? a['attribute_34'] || null : undefined,
        beds: num((a.bedrooms || '').match(/\d+/)?.[0]), baths: num((a.bathrooms || '').match(/\d+/)?.[0]),
        posted: null, buildYear: yr && yr > 1900 ? yr : null, ref: a['property-id'] || e.id,
      }));
    }
    if (r.results.length < limit) break;
    await sleep(300);
  }
  return finish(rows);
}
