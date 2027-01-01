// Plots as the pages show them: shared by the plots page and the combined page.
import { photoFor, isPastAuction } from './photos.mjs';
import { zoneCodes, wordGroups } from './zones.mjs';

/**
 * `z` is the zone filter's index: the canonical codes a plot's free-text zone
 * resolves to, plus `*Group` tokens for entries that name a use in words but
 * carry no code (`Residential`, `αγροτικη`). Resolving here rather than in the
 * browser keeps the homoglyph tables out of the payload and off the main
 * thread. Plots whose zone resolves to nothing get no field at all.
 */
export function zoneTokens(zone) {
  if (!zone) return null;
  const codes = [...zoneCodes(zone)];
  const tokens = codes.length ? codes : [...wordGroups(zone)].map((g) => '*' + g);
  return tokens.length ? tokens : null;
}

export function plotRows(listings, upd) {
  return listings.filter((l) => !isPastAuction(l)).map((l) => {
    const z = zoneTokens(l.zone);
    return { ...l, image: photoFor(l), upd: upd(l), ...(z ? { z } : {}) };
  });
}
