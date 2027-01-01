import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneTokens, plotRows } from '../scripts/lib/plot-rows.mjs';

test('zone text becomes codes, or a *Group when it only names a use', () => {
  assert.deepEqual(zoneTokens('Η2'), ['Η2']);
  assert.deepEqual(zoneTokens('Residential'), ['*Residential']);
  assert.equal(zoneTokens(null), null);
});
test('past auctions are left out and the refresh time is added', () => {
  const rows = plotRows([{ source: 'A', title: 'x', zone: 'Η2' }, { source: 'eAuction Cyprus', title: 'y', auctionDate: '01/01/2020' }], () => 7);
  assert.deepEqual(rows.map((r) => [r.source, r.upd, r.z]), [['A', 7, ['Η2']]]);
});
