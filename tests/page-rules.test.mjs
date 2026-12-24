import test from 'node:test';
import assert from 'node:assert/strict';
import { isPastAuction, isFlatOnly, badBuildYear, isAbsurdPrice, houseRules } from '../scripts/lib/page-rules.mjs';
import { parseArea } from '../scripts/lib/area.mjs';

const now = Date.UTC(2026, 11, 24, 9, 0);

test('auctions: yesterday is past, later today and tomorrow are not', () => {
  assert.equal(isPastAuction({ auctionDate: '23/12/2026' }, now), true);
  assert.equal(isPastAuction({ auctionDate: '24/12/2026' }, now), false);
  assert.equal(isPastAuction({ auctionDate: '25/12/2026' }, now), false);
  assert.equal(isPastAuction({ posted: '01/01/2020' }, now), false);
});

test('flats go, houses that mention a studio or apartment stay', () => {
  for (const title of ['2 bedroom apartment for sale', 'Studio flat for sale', 'Luxury penthouse']) {
    assert.equal(isFlatOnly({ title }), true, title);
  }
  for (const title of [
    'Studio detached house for sale',
    'Studio villa for sale',
    'Large Three Bedroom House with a Seperate Apartment for Rent',
    'Studio-Bedroom Detached House in Dali, Nicosia',
  ]) assert.equal(isFlatOnly({ title }), false, title);
});

test('build year and price limits', () => {
  const at = new Date(now);
  assert.equal(badBuildYear(300, at), true);
  assert.equal(badBuildYear(1800, at), false);
  assert.equal(badBuildYear(2032, at), false);
  assert.equal(badBuildYear(2033, at), true);
  assert.equal(badBuildYear(null, at), false);
  assert.equal(isAbsurdPrice({ price: 850000000 }), true);
  assert.equal(isAbsurdPrice({ price: 17990000 }), false);
});

test('areas keep their decimal point, unbelievable saved sizes are blanked', () => {
  assert.equal(parseArea('86.70'), 87);
  assert.equal(parseArea('1,234'), 1234);
  const row = { source: 'Kazo Real Estate', title: 'House', price: 163000, beds: 1, houseSqm: 5050, buildYear: 300 };
  const { kept, left } = houseRules([row], now);
  assert.equal(kept[0].houseSqm, null);
  assert.equal(kept[0].buildYear, null);
  assert.equal(left['house size blanked'], 1);
  assert.equal(row.houseSqm, 5050);
});
