import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGate, isBazaraki, BazarakiClosed, DAILY_LIMIT } from '../scripts/lib/bazaraki-gate.mjs';
import { collectNew, PAGES } from '../scripts/refresh-bazaraki.mjs';
import { findFlatsRubric } from '../scripts/lib/bazaraki-rubric.mjs';

const tmp = () => path.join(mkdtempSync(path.join(tmpdir(), 'baz-')), 'f.json');
const at = (iso) => () => new Date(iso);

test('paused, then limited, then reset the next day', () => {
  const file = tmp();
  assert.throws(() => createGate({ file, now: at('2026-12-16T21:00:00'), ci: false }).spend(true), /paused/);
  const g = createGate({ file, now: at('2026-12-17T06:30:00'), ci: false });
  for (let i = 0; i < DAILY_LIMIT; i++) g.spend(true);
  assert.throws(() => g.spend(true), /used up/);
  createGate({ file, now: at('2026-12-18T06:30:00'), ci: false }).spend(true);
});
test('full loads, CI and an unreadable count are refused', () => {
  const file = tmp(), now = at('2026-12-20T10:00:00');
  assert.throws(() => createGate({ file, now, ci: false }).spend(false), /full loads/);
  assert.throws(() => createGate({ file, now, ci: true }).spend(true), BazarakiClosed);
  writeFileSync(file, '{broken');
  assert.throws(() => createGate({ file, now, ci: false }).spend(true), /cannot read/);
});
test('one refusal closes it for a week', () => {
  const file = tmp();
  const g = createGate({ file, now: at('2026-12-17T06:30:00'), ci: false });
  g.spend(true); g.refused('403');
  assert.throws(() => g.spend(true), /refused us/);
  assert.throws(() => createGate({ file, now: at('2026-12-23T11:00:00'), ci: false }).check(), /refused us/);
  createGate({ file, now: at('2026-12-24T11:00:00'), ci: false }).check();
});
test('only bazaraki.com is gated', () => {
  assert.ok(isBazaraki('https://www.bazaraki.com/api/items/'));
  assert.ok(!isBazaraki('https://www.zyprus.com/?u=bazaraki.com'));
});

const page = (ids) => ({ next: 'x', results: ids.map((id) => ({ id, city: 11 })) });
const map = (r, d) => ({ id: r.id, d });
test('stops at the first page with nothing new', async () => {
  const pages = [page([5, 4]), page([3, 2]), page([2, 1]), page([0])];
  let n = 0;
  const r = await collectNew({ rubric: 1, maxPages: 10, known: new Set(['1', '2']), map, getPage: async () => pages[n++] });
  assert.deepEqual([r.added, r.pages, r.caughtUp, r.rows[0].d], [3, 3, true, 'Nicosia']);
});
test('keeps what it has at the cap or on a refusal', async () => {
  let n = 0;
  const o = { rubric: 1, known: new Set(), map };
  assert.equal((await collectNew({ ...o, maxPages: 4, getPage: async () => page([n++]) })).pages, 4);
  n = 0;
  const r = await collectNew({ ...o, maxPages: 4, getPage: async () => { if (n === 2) throw new Error('HTTP 403 for x'); return page([n++]); } });
  assert.equal(r.rows.length, 2);
  assert.match(r.error.message, /403/);
});
test('a day of homes fits in 30 requests', () => assert.equal(PAGES.house + PAGES.plot + PAGES.flat + 3, 30));
test('flats category is taken from sale ads, not rentals', async () => {
  const file = tmp();
  const flat = (rubric, price) => ({ title: '2-bedroom apartment', price, rubric });
  const id = await findFlatsRubric(async (q) => ({ results: q.startsWith('rubric=') ? Array(10).fill(flat(99, '200000')) : [flat(7, '900'), flat(7, '800'), flat(99, '150000.00')] }), file);
  assert.equal(id, 99);
  assert.equal(JSON.parse(readFileSync(file, 'utf-8')).flats, 99);
});
