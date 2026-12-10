/**
 * bazaraki-gate.mjs
 * Every request to bazaraki.com passes through here (called by curl-fetch.mjs).
 *
 * Bazaraki blocked this connection on 2026-12-09 after a fast full load. The
 * agreed rules since then:
 *   - no requests at all before PAUSED_UNTIL;
 *   - afterwards at most DAILY_LIMIT requests a day, shared by every project on
 *     this machine (the count lives in the home folder, not in a repo);
 *   - new ads only: a caller must ask for `bazarakiBatch`, so the old full
 *     loads are refused;
 *   - the first 403/429 stops everything for BACKOFF_DAYS;
 *   - never from GitHub Actions, where it has never worked.
 *
 * An unreadable count means no requests, never a fresh allowance.
 * Keep in sync by hand: cyprus-house-listings and deals-blog both have a copy.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const PAUSED_UNTIL = '2026-12-17';
export const DAILY_LIMIT = 40;
export const BACKOFF_DAYS = 7;

export class BazarakiClosed extends Error {}

export const isBazaraki = (url) => {
  try { return /(^|\.)bazaraki\.com$/i.test(new URL(url).hostname); } catch { return false; }
};
// Local calendar date, YYYY-MM-DD.
const day = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function createGate({
  file = path.join(homedir(), '.bazaraki-requests.json'),
  now = () => new Date(),
  ci = !!process.env.GITHUB_ACTIONS,
} = {}) {
  const read = () => {
    if (!existsSync(file)) return {};
    try { return JSON.parse(readFileSync(file, 'utf-8')) ?? {}; } catch { throw new BazarakiClosed(`Bazaraki: cannot read ${file}, so no requests are made.`); }
  };
  const write = (s) => writeFileSync(file, JSON.stringify(s, null, 1));
  const usedToday = (s) => (s.day === day(now()) ? s.used : 0);

  /** Throws BazarakiClosed when no request may be made right now. */
  const check = () => {
    if (ci) throw new BazarakiClosed('Bazaraki: not contacted from GitHub Actions.');
    const today = day(now());
    if (today < PAUSED_UNTIL) throw new BazarakiClosed(`Bazaraki: paused until ${PAUSED_UNTIL}.`);
    const s = read();
    if (s.closedUntil && today < s.closedUntil) throw new BazarakiClosed(`Bazaraki: refused us on ${s.refusedOn}, not trying again before ${s.closedUntil}.`);
    if (usedToday(s) >= DAILY_LIMIT) throw new BazarakiClosed(`Bazaraki: today's ${DAILY_LIMIT} requests are used up.`);
    return s;
  };
  return {
    check,
    /** Counts one request, before it is sent. */
    spend(batch) {
      if (!batch) throw new BazarakiClosed('Bazaraki: full loads are switched off, only small batches of new ads are allowed.');
      const s = check();
      write({ ...s, day: day(now()), used: usedToday(s) + 1 });
    },
    refused(status) {
      const until = new Date(now().getTime() + BACKOFF_DAYS * 864e5);
      write({ ...read(), refusedOn: day(now()), status, closedUntil: day(until) });
    },
  };
}
export const gate = createGate();
