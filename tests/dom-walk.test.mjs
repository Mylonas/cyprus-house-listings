import test from 'node:test';
import assert from 'node:assert/strict';
import { scrapeDom, PACE } from '../scripts/scrape-dom.mjs';
import { RETRY } from '../scripts/lib/fetch-page.mjs';

RETRY.delays = [0, 0];
PACE.ms = 0;
const card = (id, price) => `<div class="w-full property-card"><a href="/en/catalog/sale/${id}/"></a>`
  + `<h3 class="card-title">House in Limassol</h3><span class="price-amount">${price ? '€ 100,000' : 'Price on request'}</span></div>`;

async function walk(t, pages, status = {}) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const p = Number(new URL(url).searchParams.get('page') ?? 1);
    asked.push(p);
    return new Response(pages[p - 1] ?? '', { status: status[p] ?? 200 });
  });
  return { rows: await scrapeDom(), asked };
}

test('a page with no priced ad does not end the walk', async (t) => {
  const { rows } = await walk(t, [card(1, true), card(2, false), card(3, false), card(4, false), card(5, true)]);
  assert.deepEqual(rows.map((r) => r.ref), ['1', '5']);
});
test('pages repeating old ads end the walk', async (t) => {
  const { rows, asked } = await walk(t, [card(1, true), card(2, true), card(3, true), card(3, true), card(3, true), card(3, true), card(9, true)]);
  assert.equal(rows.length, 3);
  assert.ok(Math.max(...asked) <= 6);
});
test('a 404 past the last page ends the walk', async (t) => {
  const { rows } = await walk(t, [card(1, true)], { 2: 404, 3: 404 });
  assert.equal(rows.length, 1);
});
test('a failing page throws instead of ending the walk', async (t) => {
  await assert.rejects(walk(t, [card(1, true), '', card(3, true)], { 2: 500 }), /DOM real estate: page 2 failed \(HTTP 500\)/);
});
