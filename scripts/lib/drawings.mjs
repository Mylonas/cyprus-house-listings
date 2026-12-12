/** drawings.mjs - tells photos from drawings, maps and blank cards; lists an ad's own pictures. */
import sharp from 'sharp';
import { analyze } from './photo-in-file.mjs';

export async function measure(buf) {
  try {
    const { width: w, height: h } = await sharp(buf).metadata();
    const { data, info } = await sharp(buf).resize({ width: 300, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { entropy } = await sharp(buf).removeAlpha().stats();
    const s = analyze(data, info.width, info.height);
    return { w, h, sat: s.sat, white: s.white, ent: entropy };
  } catch { return null; }
}

/** Mostly white, or very few different tones. A pale but real room scores above 6.2. */
export const looksDrawn = m => !!m && m.ent !== undefined && m.ent < 6.2 && (m.white > 0.38 || m.ent < 5.2);

/** Strict on purpose: only a clear photo may push the ad's own first picture aside. */
export const clearPhoto = m => !!m && m.w >= 300 && m.h >= 180 && m.ent >= 6.3 && m.white <= 0.35 && m.sat >= 6;

const uniq = a => [...new Set(a)];

/** The ad's own pictures found on its page, without its current one. Never those of related ads. */
export function galleryOf(link, image, html) {
  const page = html.replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const host = new URL(link).host;
  let out = [];
  const own = image.match(/^https:\/\/estbd\.io\/([^/]+)\/(\d+)\//);
  if (own) {
    const id = (link.match(/(?:property[-/]|-)(\d{4,7})(?:\/|$)/) || [])[1];
    const ids = uniq([own[2], id].filter(Boolean));
    out = [...page.matchAll(/https:\/\/estbd\.io\/([^/"'\s]+)\/(\d+)\/\w+\/([\w.-]+\.(?:jpe?g|png|webp))/gi)]
      .filter(m => m[1] === own[1] && ids.includes(m[2])).map(m => `https://estbd.io/${m[1]}/${m[2]}/thumb/${m[3]}`);
  } else if (host === 'dom.com.cy') {
    // "full" is used only by the ad's own gallery; cards and banners use other sizes.
    out = [...page.matchAll(/\/img\/2\/full\/1600\/1\/([\w-]+)/g)].map(m => `https://dom.com.cy/img/2/card/640/1/${m[1]}`);
  } else if (host === 'foxrealty.com.cy') {
    const dir = (image.match(/\/thumb\/w\d+\/(.+)\/[^/]+$/) || [])[1];
    if (dir) out = [...page.matchAll(/\/thumb\/w\d+\/([^"'\s)]+)\/([^/"'\s)]+\.(?:jpe?g|png|webp))/gi)]
      .filter(m => m[1] === dir).map(m => `https://foxrealty.com.cy/thumb/w640/${m[1]}/${m[2]}`);
  } else if (host === 'galaxiaestates.com') {
    out = [...page.matchAll(/<a[^>]+href=["']([^"']+\.(?:jpe?g|png|webp))["'][^>]*class=["'][^"']*prettygalery/gi)].map(m => m[1]);
  }
  return uniq(out).filter(u => u !== image);
}
