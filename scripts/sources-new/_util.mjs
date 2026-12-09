// Shared helpers for the sources-new scrapers.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
const DISTRICTS = ['Nicosia', 'Limassol', 'Larnaca', 'Paphos', 'Famagusta'];
const ALIAS = { pafos: 'Paphos', lefkosia: 'Nicosia', ammochostos: 'Famagusta', germasogeia: 'Limassol' };

export async function get(url, { json = false, method = 'GET', body, tries = 3 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        method, body: body && JSON.stringify(body),
        headers: { 'User-Agent': UA, ...(json ? { Accept: 'application/json' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return json ? await res.json() : await res.text();
    } catch (e) { err = e; if (/HTTP 4/.test(e.message)) break; await sleep(1000 * (i + 1)); }
  }
  throw err;
}

export const decode = s => String(s ?? '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#8211;|&ndash;/g, '–').replace(/\s+/g, ' ').trim();

export function districtOf(...texts) {
  const s = texts.filter(Boolean).join(' ').toLowerCase();
  for (const [k, v] of Object.entries(ALIAS)) if (s.includes(k)) return v;
  for (const d of DISTRICTS) if (s.includes(d.toLowerCase())) return d;
  return null;
}

export const num = v => {
  if (v == null) return null;
  const n = Math.round(Number(String(v).replace(/[^\d.]/g, '')));
  return n > 0 ? n : null;
};
export const eur = n => (n ? `€${n.toLocaleString('en-US')}` : 'Price on request');

/** Classify free text into 'house' | 'flat' | null (other: plot, land, commercial...). */
export function kindFromText(s) {
  s = (s || '').toLowerCase();
  if (/\b(plot|land|field|office|shop|warehouse|commercial|hotel|building|investment|restaurant|showroom|farm)\b/.test(s)
    && !/\b(villa|house|apartment|flat|penthouse|maisonette|bungalow|townhouse)\b/.test(s)) return null;
  if (/\b(apartment|flat|penthouse|studio|duplex|maisonette)s?\b/.test(s)) return 'flat';
  if (/\b(house|villa|bungalow|townhouse|cottage|detached|semi-detached|residence)s?\b/.test(s)) return 'house';
  return null;
}

/** Dedupe by link, sale rows only with sane fields. */
export function finish(rows) {
  const seen = new Set();
  return rows.filter(r => r.link && !seen.has(r.link) && seen.add(r.link));
}

export function plotTypeFromText(s) {
  s = (s || '').toLowerCase();
  if (/touris|hotel/.test(s)) return 'Tourist';
  if (/industri/.test(s)) return 'Industrial';
  if (/commerc/.test(s)) return 'Commercial';
  if (/residential/.test(s)) return 'Residential';
  if (/agricultur|farm|orchard|field|land/.test(s)) return 'Agricultural';
  if (/plot/.test(s)) return 'Residential';
  return null;
}

export function row(o) {
  const plot = o.kind === 'plot' ? {
    plotType: o.plotType ?? null, zone: o.zone ?? null, density: o.density ?? null, coverage: o.coverage ?? null,
    images: o.images ?? (o.image ? [o.image] : []), lat: o.lat ?? null, lng: o.lng ?? null,
  } : {};
  return {...plot,
    source: o.source, kind: o.kind, title: o.title, price: o.price ?? null, priceDisplay: eur(o.price),
    location: o.location || 'Cyprus', district: o.district ?? null, image: o.image || null, link: o.link,
    houseSqm: o.houseSqm ?? null, plotSqm: o.plotSqm ?? null, beds: o.beds ?? null, baths: o.baths ?? null,
    posted: o.posted ?? null, buildYear: o.buildYear ?? null, ref: o.ref != null ? String(o.ref) : null,
  };
}
export const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
