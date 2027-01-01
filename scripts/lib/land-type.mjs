/**
 * Plot type from a title. Only an explicit word counts: a bare "Land in X"
 * says nothing about its zone, so it stays null rather than being guessed.
 */
export function landType(text) {
  const s = (text || '').toLowerCase();
  if (/touris/.test(s)) return 'Tourist';
  if (/industri/.test(s)) return 'Industrial';
  if (/commerc/.test(s)) return 'Commercial';
  if (/residential/.test(s)) return 'Residential';
  if (/agricultur|\bfield\b/.test(s)) return 'Agricultural';
  return null;
}
