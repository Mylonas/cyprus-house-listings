import test from 'node:test';
import assert from 'node:assert/strict';
import { salePrice } from '../scripts/sources-new/danos.mjs';

test('only the sale price is read', () => {
  assert.equal(salePrice('€465,000 For Sale, €2750 For Rent'), 465000);
  assert.equal(salePrice('€98,000 for Sale, €600 for Rent'), 98000);
  assert.equal(salePrice('Sale Price: €300,000 or Rental Price: €1,500 per month'), 300000);
  assert.equal(salePrice('255,000'), 255000);
  assert.equal(salePrice('340000'), 340000);
});
test('impossible or ambiguous prices are skipped', () => {
  assert.equal(salePrice('4650002750'), null);
  assert.equal(salePrice('100000000'), null);
  assert.equal(salePrice('465000 / 2750'), null);
  assert.equal(salePrice(''), null);
});
