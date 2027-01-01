import test from 'node:test';
import assert from 'node:assert/strict';
import { landType } from '../scripts/lib/land-type.mjs';
import { landArea } from '../scripts/scrape-cyprusrealestate.mjs';
import { scrapeDom, PACE } from '../scripts/scrape-dom.mjs';

test('plot type comes only from an explicit word', () => {
  assert.equal(landType('Residential Plot in Timi, Paphos'), 'Residential');
  assert.equal(landType('Field (Share) - Neo Chorio, Paphos'), 'Agricultural');
  assert.equal(landType('Land in Limassol'), null);
});
test('land area reads space-separated thousands', () => {
  assert.equal(landArea('<p class="p2 ">Land area</p></span><div><p  class="p2 medium-font">5 352 sq.m.</p></div>'), 5352);
  assert.equal(landArea('<p class="p2 ">Square</p>\n</span>\n<div class="list-info__mean"><p class="p2 medium-font">593 sq.m.</p></div>'), 593);
  assert.equal(landArea('<p>Covered area</p><p>120 sq.m.</p>'), null);
});
test('DOM land walks type-land and keeps the area as plot area', async (t) => {
  PACE.ms = 0;
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url);
    return new Response(asked.length > 1 ? '' : '<div class="w-full property-card"><a href="/en/catalog/sale/7/"></a><h3 class="card-title">Land in Limassol</h3><dt class="spec-key">Plot</dt><dd class="spec-val">1,443</dd><span class="price-amount">€2,200,000</span></div>');
  });
  const [r] = await scrapeDom('plot');
  assert.match(asked[0], /type-land/);
  assert.equal(r.kind, 'plot');
  assert.equal(r.plotSqm, 1443);
  assert.equal(r.houseSqm, null);
});
