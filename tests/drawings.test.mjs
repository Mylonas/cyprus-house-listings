import test from 'node:test';
import assert from 'node:assert/strict';
import { galleryOf, looksDrawn, clearPhoto } from '../scripts/lib/drawings.mjs';

test('an ad never takes the picture of a related ad', () => {
  const html = '<img src="https://estbd.io/1:aa/25206/thumb/a.jpg">"https:\\/\\/estbd.io\\/1:aa\\/25206\\/small\\/b.jpg"<img src="https://estbd.io/1:aa/99999/thumb/c.jpg">';
  assert.deepEqual(galleryOf('https://kazo.com.cy/properties/x-25206', 'https://estbd.io/1:aa/25206/thumb/a.jpg', html), ['https://estbd.io/1:aa/25206/thumb/b.jpg']);
});
test('dom.com.cy: only the ad gallery counts, not cards or banners', () => {
  const html = '"/img/2/full/1600/1/OWN" "/img/2/card/640/1/OTHER" "/img/2/photo/640/5e50/BANNER"';
  assert.deepEqual(galleryOf('https://dom.com.cy/en/catalog/sale/1/', 'x', html), ['https://dom.com.cy/img/2/card/640/1/OWN']);
});
test('a land sketch is a drawing; a pale real room is not', () => {
  assert.equal(looksDrawn({ ent: 2.3, white: 0.85, sat: 9 }), true);
  assert.equal(looksDrawn({ ent: 7.0, white: 0.06, sat: 3.4 }), false);
  assert.equal(clearPhoto({ w: 398, h: 224, ent: 2.3, white: 0.85, sat: 9 }), false);
});
