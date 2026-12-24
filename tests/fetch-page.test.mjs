import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPage, RETRY } from '../scripts/lib/fetch-page.mjs';

RETRY.delays = [0, 0];
const run = (page, ...answers) => {
  let calls = 0;
  const attempt = async () => {
    const a = answers[Math.min(calls++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return a;
  };
  return { result: fetchPage({ source: 'X', page, attempt }), calls: () => calls };
};

test('a failed page is retried twice, then thrown with source, page and status', async () => {
  const r = run(3, { status: 500 });
  await assert.rejects(r.result, /X: page 3 failed \(HTTP 500\)/);
  assert.equal(r.calls(), 3);
});
test('a retry that succeeds returns the body', async () => {
  const r = run(2, new Error('reset'), { status: 502 }, { status: 200, body: 'ok' });
  assert.equal(await r.result, 'ok');
});
test('403, 429 and bot challenges are not retried', async () => {
  for (const answer of [{ status: 403 }, { status: 429 }, { status: 503, body: '<title>Just a moment...</title>' }]) {
    const r = run(2, answer);
    await assert.rejects(r.result, /page 2 failed/);
    assert.equal(r.calls(), 1);
  }
});
test('400 and 404 end the walk from page 2 on, but not on page 1', async () => {
  assert.equal(await run(2, { status: 404 }).result, null);
  assert.equal(await run(9, { status: 400 }).result, null);
  await assert.rejects(run(1, { status: 404 }).result, /page 1 failed \(HTTP 404\)/);
});
