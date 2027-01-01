// Altia (altia.com.cy) — bank-owned asset manager on the EstateBud platform. No robots.txt (404);
// terms contain no scraping ban. The list endpoint returns {html} fragments, 10 cards per page:
//   /properties/buy/residential?p=N  (houses + apartments, split by title)   /properties/buy/land?p=N
import { sleep, UA, decode, districtOf, num, kindFromText, plotTypeFromText, finish, row } from './_util.mjs';
import { fetchPage, httpAttempt } from '../lib/fetch-page.mjs';

const ORIGIN = 'https://www.altia.com.cy';
const cache = {};

async function walk(path) {
  const cards = [];
  const seen = new Set();
  for (let p = 1; p <= 80; p++) {
    const html = await fetchPage({
      source: `Altia (${path})`, page: p, parse: b => JSON.parse(b).html || '',
      attempt: httpAttempt(`${ORIGIN}/properties/buy/${path}?p=${p}`, () => ({ headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(45000) })),
    });
    if (html === null) break;
    const items = html.split('<div class="item">').slice(1).filter(b => b.includes('class="whole"'));
    let added = 0;
    for (const b of items) {
      const href = (b.match(/class="whole" href="([^"]+)"/) || [])[1];
      if (!href || seen.has(href)) continue;
      seen.add(href); added++;
      const spec = lbl => { const i = b.indexOf(lbl); if (i < 0) return null; const m = b.slice(i).match(/<\/span>\s*([\d.,]+)/); return m ? num(m[1].replace(/[.,]/g, '')) : null; };
      cards.push({
        href, ref: (href.match(/property\/(\d+)/) || [])[1],
        title: decode((b.match(/<h3>([^<]*)/) || [])[1]),
        priceTxt: (b.match(/class="amount">\s*€\s*([\d.,]+)/) || [])[1],
        location: decode((b.match(/class="location">\s*([^<]*)/) || [])[1]),
        image: (b.match(/<img[^>]+src="(https:[^"]+)"/) || [])[1],
        area: spec('fa-draw-square') ?? spec('fa-square-dashed'),
        beds: spec('fa-bed'), baths: spec('fa-shower') ?? spec('fa-bath'),
      });
    }
    if (!added) break;
    await sleep(4000); // shares a server with Kazo, which stops answering fast walks
  }
  return cards;
}

export async function scrapeAltia(kind) {
  const path = kind === 'plot' ? 'land' : 'residential';
  const cards = await (cache[path] ??= walk(path));
  const rows = [];
  for (const c of cards) {
    if (kind !== 'plot' && kindFromText(c.title) !== kind) continue;
    const price = num((c.priceTxt || '').replace(/[.,]/g, ''));
    if (!price || price < (kind === 'plot' ? 1000 : 20000)) continue;
    rows.push(row({
      source: 'Altia', kind, title: c.title, price, location: c.location, district: districtOf(c.location, c.title),
      image: c.image, link: ORIGIN + c.href,
      houseSqm: kind === 'plot' ? null : c.area, plotSqm: kind === 'plot' ? c.area : null,
      plotType: kind === 'plot' ? plotTypeFromText(c.title) : undefined,
      beds: c.beds, baths: c.baths, ref: c.ref,
    }));
  }
  return finish(rows);
}
