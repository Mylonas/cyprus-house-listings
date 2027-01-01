// My Real Estate Cyprus (myrealestatecyprus.com) — WordPress + Qobrix. The for-sale
// archive is server-rendered, 12 cards a page. Its type filters are accepted but ignored
// (same cards come back), so the whole list is walked and each card sorted by its own
// fields: every value sits next to an icon whose alt text names the field.
import { parseArea } from '../lib/area.mjs';
import { fetchPage, httpAttempt } from '../lib/fetch-page.mjs';
import { landType } from '../lib/land-type.mjs';
import { UA, sleep, decode, districtOf, num, finish, row, kindFromText } from './_util.mjs';

const ORIGIN = 'https://myrealestatecyprus.com/properties/for_sale/';
const MAX_PAGES = Number(process.env.MYRE_MAX_PAGES ?? 400);
const PRICE_FLOOR = { house: 20000, flat: 20000, plot: 1000 };
export const PACE = { ms: 500 }; // tests set this to 0
let cache;

export function parseMyreCards(html) {
  const out = [];
  for (const b of html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').split(/<div class='qobrix-property /).slice(1)) {
    const link = (b.match(/<a href='([^']+\/property\/[^']+)'/) || [])[1];
    if (!link || !/property-status-available/.test(b.slice(0, 300))) continue;
    const field = {};
    for (const m of b.matchAll(/alt="([a-z_]+)"[^>]*>\s*<\/span>\s*<span class='feature-value'>\s*([^<]*)/g)) field[m[1]] = decode(m[2]);
    const text = [...b.matchAll(/class="et_pb_text_inner">\s*(?:<p>)?\s*([^<]+)/g)].map((m) => decode(m[1]));
    const at = text.findIndex((t) => /^€\s*[\d.,]+/.test(t));
    const title = decode((b.match(/<img[^>]+title="([^"]+)"/) || [])[1]) || text[at + 1] || '';
    const ref = (link.match(/\/(\d+)\/?$/) || [])[1];
    const image = (b.match(/data-lazy-src="(https:[^"]+featured_photo[^"]*)"/) || [])[1];
    out.push({
      link, ref, title, image, field,
      price: at < 0 ? null : num(text[at].replace(/[.,]/g, '')),
      place: text.slice(at + 1).find((t) => t !== title && /^(Nicosia|Limassol|Larnaca|Paphos|Pafos|Famagusta)\b/.test(t)) || '',
      kind: field.land_type ? 'plot' : kindFromText(title) ?? kindFromText(link.replace(/-/g, ' ')),
    });
  }
  return out;
}

async function walk() {
  const all = [];
  const seen = new Set();
  for (let p = 1; p <= MAX_PAGES; p++) {
    const html = await fetchPage({
      source: 'My Real Estate Cyprus', page: p,
      attempt: httpAttempt(p > 1 ? `${ORIGIN}page/${p}/` : ORIGIN, () => ({ headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(45000) })),
    });
    const cards = parseMyreCards(html ?? '');
    if (!/qobrix-property /.test(html ?? '')) break; // past the last page
    for (const c of cards) if (!seen.has(c.link)) { seen.add(c.link); all.push(c); }
    await sleep(PACE.ms);
  }
  return all;
}

export async function scrapeMyRealEstate(kind) {
  const rows = [];
  for (const c of await (cache ??= walk())) {
    if (c.kind !== kind || !c.price || c.price < PRICE_FLOOR[kind]) continue;
    const f = c.field;
    const plot = kind === 'plot';
    rows.push(row({
      source: 'My Real Estate Cyprus', kind, title: c.title, price: c.price, location: c.place, district: districtOf(c.place, c.title),
      image: c.image, link: c.link, ref: c.ref,
      houseSqm: plot ? null : parseArea(f.internal_area_amount ?? f.covered_area_amount ?? f.total_area_amount),
      plotSqm: kind === 'flat' ? null : parseArea(f.plot_area_amount),
      plotType: plot ? landType(`${f.town_planning_zone ?? ''} ${c.title} ${f.land_type}`) : undefined,
      beds: plot ? null : num(f.bedrooms), baths: plot ? null : num(f.bathrooms),
    }));
  }
  return finish(rows);
}
