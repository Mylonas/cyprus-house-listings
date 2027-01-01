// Offer.com.cy — classifieds. Server-rendered, 40 cards a page at
// /en/<section>/for-sale/?page=N; the pager links the last page. Mostly agency ads, so
// it ranks last in the cross-source dedupe. Cards carry price, size, rooms and place.
import { parseArea } from '../lib/area.mjs';
import { fetchPage, httpAttempt } from '../lib/fetch-page.mjs';
import { landType } from '../lib/land-type.mjs';
import { UA, sleep, decode, districtOf, num, finish, row } from './_util.mjs';

const ORIGIN = 'https://www.offer.com.cy';
const SECTION = { house: 'houses-villas', flat: 'apartments', plot: 'land-plots' };
const MAX_PAGES = Number(process.env.OFFER_MAX_PAGES ?? 600);
const PRICE_FLOOR = { house: 20000, flat: 20000, plot: 1000 };
export const PACE = { ms: 500 }; // tests set this to 0

export function parseOfferCards(html) {
  const out = [];
  for (const b of html.split('<article class="list-item"').slice(1)) {
    const a = b.match(/<h3 class="cls-title[^>]*>\s*<a href="([^"]+\/21-(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const spec = (k) => (b.match(new RegExp(`<li class="${k}"[^>]*>\\s*([\\d.,]+)`)) || [])[1];
    const img = (b.match(/<img src="([^"]+)"[^>]*js-gallery-img/) || [])[1];
    out.push({
      link: new URL(a[1], ORIGIN).href, ref: a[2], title: decode(a[3]),
      place: decode((b.match(/class="cat-name">\s*Location:\s*([^<]*)</) || [])[1]).replace(/ district$/i, ''),
      // "€1.790.000": dots are thousands separators
      price: num(((b.match(/class="price[^>]*>\s*(?:&euro;|€)\s*([\d.,]+)/) || [])[1] || '').replace(/,\d{2}$/, '').replace(/[.,]/g, '')),
      image: img && !/no[-_]?(image|photo)/i.test(img) ? new URL(img, ORIGIN).href : null,
      beds: num(spec('beds')), baths: num(spec('baths')), plot: parseArea(spec('plot')), covered: parseArea(spec('covered')),
    });
  }
  return out;
}

export async function scrapeOffer(kind) {
  const rows = [];
  const seen = new Set();
  for (let p = 1; p <= MAX_PAGES; p++) {
    const url = `${ORIGIN}/en/${SECTION[kind]}/for-sale/${p > 1 ? `?page=${p}` : ''}`;
    const html = await fetchPage({
      source: 'Offer.com.cy', page: p,
      attempt: httpAttempt(url, () => ({ headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(45000) })),
    });
    const cards = parseOfferCards(html ?? '');
    const fresh = cards.filter((c) => !seen.has(c.ref));
    if (!fresh.length) break; // past the last page
    for (const c of fresh) {
      seen.add(c.ref);
      if (!c.price || c.price < PRICE_FLOOR[kind] || /\b(for rent|to rent|wanted)\b/i.test(c.title)) continue;
      rows.push(row({
        source: 'Offer.com.cy', kind, title: c.title, price: c.price, location: c.place, district: districtOf(c.place),
        image: c.image, link: c.link, houseSqm: kind === 'plot' ? null : c.covered, plotSqm: kind === 'flat' ? null : c.plot,
        plotType: kind === 'plot' ? landType(c.title) : undefined,
        beds: kind === 'plot' ? null : c.beds, baths: kind === 'plot' ? null : c.baths, ref: c.ref,
      }));
    }
    await sleep(PACE.ms);
  }
  return finish(rows);
}
