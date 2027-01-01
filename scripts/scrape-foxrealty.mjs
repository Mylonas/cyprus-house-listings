#!/usr/bin/env node
/**
 * scrape-foxrealty.mjs
 * Scrapes house listings directly from FOX Smart Estate Agency's own site
 * (foxrealty.com.cy) — the single largest agency/developer presence found
 * on home.cy. Walks one page per Cyprus district (their own pagination is
 * AJAX-driven with no stable URL, so this captures page 1 per district,
 * ~12 listings each).
 */
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { parseArea } from './lib/area.mjs';
import { landType } from './lib/land-type.mjs';

// The site was rebuilt as a React SPA in late 2026: the old
// /for_sale-residential/type-houses/<district> URLs 301 to
// /for-sale/houses/<district>/ and the old `div.listing-item` markup is gone.
// Cards are now `[data-imp-id]` blocks, 24 per page, paged with ?page=N, with
// the card's innerText reading
//   "#L82940 | Apartment in Agia Zoni, Limassol | € 290.000 | 2 | 1 | 76 m² | 6 m²"
// i.e. ref, title, price, beds, baths, covered m², then a second area (plot for
// houses, veranda/garden for apartments).
const BASE = 'https://foxrealty.com.cy';
const DISTRICTS = ['nicosia', 'limassol', 'larnaca', 'paphos', 'famagusta'];
const MAX_PAGES = Number(process.env.FOX_MAX_PAGES ?? 80);

export async function scrapeFoxRealty(kind = 'house') {
  const section = { flat: 'apartments', plot: 'land' }[kind] ?? 'houses';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const all = [];
  const seen = new Set();

  for (const d of DISTRICTS) {
    for (let pg = 1; pg <= MAX_PAGES; pg++) {
      const url = `${BASE}/for-sale/${section}/${d}/${pg > 1 ? `?page=${pg}` : ''}`;
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-imp-id]', { timeout: 20000 });
      } catch {
        break; // no cards -> past the last page (or nothing in this district)
      }
      await page.waitForTimeout(300);

      const items = await page.evaluate(() =>
        [...document.querySelectorAll('[data-imp-id]')].map(card => {
          const a = card.querySelector('a[href*="/property/"]');
          const img = card.querySelector('img');
          return {
            href: a ? a.href : null,
            image: img ? img.src : null,
            lines: (card.innerText || '').split('\n').map(x => x.trim()).filter(Boolean),
          };
        }));

      let added = 0;
      for (const it of items) {
        const L = it.lines;
        const ref = (L.find(x => /^#[A-Z]*\d+$/.test(x)) || '').slice(1);
        if (!ref || seen.has(ref)) continue;
        seen.add(ref);
        added++;
        const i = L.findIndex(x => x === '#' + ref);
        const title = L[i + 1] || null;
        const priceTxt = L[i + 2] || '';
        const price = /\d/.test(priceTxt) ? parseInt(priceTxt.replace(/\D/g, ''), 10) : null;
        if (!price) continue; // price on request
        const nums = L.slice(i + 3);
        // Land cards read "#P83107 | Residential Plot in Timi, Paphos | € 260.000 | 1,034 m² | 60% | 35%":
        // the plot area, then building density and coverage when the zone has them.
        const pct = nums.filter(x => /^\d+(\.\d+)?%$/.test(x)).map(parseFloat);
        const land = kind === 'plot' ? {
          plotType: landType(title), zone: null,
          density: pct[0] ?? null,
          coverage: pct[1] ?? null,
        } : {};
        const num = x => (x != null && /^\d+$/.test(x) ? parseInt(x, 10) : null);
        const sqm = nums.filter(x => /m²$/.test(x)).map(x => Math.round(parseFloat(x.replace(/[^\d.]/g, ''))));
        const locParts = (title || '').replace(/^.*? in /, '').split(',').map(x => x.trim());
        all.push({
          source: 'FOX Realty',
          ...(kind === 'house' ? {} : { kind }),
          ...land,
          title,
          price,
          priceDisplay: `€${price.toLocaleString('en-US')}`,
          location: locParts.join(', ') || null,
          district: d[0].toUpperCase() + d.slice(1),
          image: it.image,
          images: it.image ? [it.image] : [],
          link: it.href,
          houseSqm: kind === 'plot' ? null : sqm[0] || null,
          // For houses the second area is the plot; for apartments it is a
          // veranda/garden, which is not a plot.
          plotSqm: kind === 'flat' ? null
            : kind === 'plot' ? parseArea((nums.find(x => /m²$/.test(x)) || '').replace(/[^\d.,]/g, ''))
              : sqm[1] || null,
          beds: kind === 'plot' ? null : num(nums[0]),
          baths: kind === 'plot' ? null : num(nums[1]),
          posted: null,
          postedTs: null,
          buildYear: null,
          ref,
        });
      }
      if (added === 0) break;
    }
  }

  await browser.close();
  return all;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await scrapeFoxRealty(process.argv[2] || 'house');
  console.log(JSON.stringify(data, null, 1));
  console.error(`Scraped ${data.length} FOX Realty listings.`);
}
