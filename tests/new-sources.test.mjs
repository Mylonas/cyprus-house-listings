import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOfferCards } from '../scripts/sources-new/offer.mjs';
import { parseMyreCards } from '../scripts/sources-new/myrealestate.mjs';

import { withoutReposts } from '../scripts/lib/aggregate.mjs';

test('a repost of an agency house is dropped, a different one is kept', () => {
  const h = (source, houseSqm) => ({ source, beds: 3, price: 450000, houseSqm });
  const out = withoutReposts([h('FOX Realty', 177)], [h('Offer.com.cy', 178), h('Offer.com.cy', 250), h('Galaxia Estates', 177)]);
  assert.deepEqual(out.map((l) => [l.source, l.houseSqm]), [['FOX Realty', 177], ['Offer.com.cy', 250], ['Galaxia Estates', 177]]);
});

test('Offer card: dotted price, plot and covered area, place', () => {
  const [c] = parseOfferCards(`<article class="list-item"> <img src="/web_images/a.jpg" class="b_r_6 img-responsive js-gallery-img" />
    <span class="cat-name"> Location: Agios Tychonas, Limassol district</span>
    <h3 class="cls-title title-a"> <a href="/en/new-villa/21-864017/" aria-label="x"> New Villa </a> </h3>
    <li class="beds" title="Bedrooms">3</li> <li class="plot" title="Plot Area">650 <span>m²</span></li>
    <li class="covered" title="Covered Area">230 <span>m²</span></li><p class="price mf_s_d">&euro;1.790.000</p></article>`);
  assert.deepEqual([c.ref, c.price, c.plot, c.covered, c.beds, c.place], ['864017', 1790000, 650, 230, 3, 'Agios Tychonas, Limassol']);
});
const myre = (status) => `<div class='qobrix-property property-status-${status} property-item'> <a href='https://myrealestatecyprus.com/property/field-in-anafotida/1852/' class="x">
  <img src="data:x" title="Field in Anafotida, Larnaca" data-lazy-src="https://x/featured_photo/large"><noscript><img title="y"></noscript>
  <div class="et_pb_text_inner">€235,000</div><div class="et_pb_text_inner"><p>Field in Anafotida, Larnaca</p></div><div class="et_pb_text_inner"><p>Larnaca, Anafotida</p></div>
  <span class='feature-image'><img alt="land_type" data-lazy-src="/a.png"><noscript><img alt="land_type"></noscript> </span> <span class='feature-value'> Field </span>
  <span class='feature-image'><img alt="plot_area_amount" data-lazy-src="/a.png"> </span> <span class='feature-value'> 16,389m² </span></div>`;
test('My Real Estate card: land is told by its land_type field', () => {
  const [c] = parseMyreCards(myre('available'));
  assert.deepEqual([c.kind, c.price, c.place, c.field.plot_area_amount, c.ref], ['plot', 235000, 'Larnaca, Anafotida', '16,389m²', '1852']);
});
test('My Real Estate card: sold ads are left out', () => assert.equal(parseMyreCards(myre('sold')).length, 0));

import { kindOf, toRow } from '../scripts/sources-new/chrismichael.mjs';
const ad = { title: { rendered: 'Field in Dora &#8211; Limassol' }, link: 'https://x/1', property_category: [246, 249], property_city: [131], property_price: '5000.0', property_lot_size: '10703', property_size: '', property_address: 'Dora', 'property-density': '6', 'property-plot-type': 'Agricultural' };
test('Chris Michael: land fields', () => {
  const r = toRow(ad, kindOf(ad));
  assert.deepEqual([r.kind, r.price, r.plotSqm, r.houseSqm, r.plotType, r.density, r.location, r.district], ['plot', 5000, 10703, null, 'Agricultural', 6, 'Dora, Limassol', 'Limassol']);
});
test('Chris Michael: kinds come from the category', () => {
  assert.equal(kindOf({ property_category: [18, 50] }), 'house');
  assert.equal(kindOf({ property_category: [27, 73] }), 'flat');
  assert.equal(kindOf({ property_category: [60, 54] }), null);
});
