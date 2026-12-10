/**
 * photo-in-file.mjs
 * Finds the first real photo inside a PDF or Word file (.docx, .doc, .rtf), and
 * tells photos from maps, plans and logos.
 */
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { readDocument } from './documents.mjs';

// ---- Photo discriminator (same thresholds as harvest-eauction.mjs) ---------
export function analyze(rgba, w, h) {
  let satSum = 0, white = 0, n = 0;
  const step = Math.max(1, Math.floor((w * h) / 20000));
  for (let i = 0; i < w * h; i += step) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx === 0 ? 0 : (mx - mn) / mx * 100;
    if (mx > 235 && (mx - mn) < 15) white++;
    n++;
  }
  return { sat: satSum / n, white: white / n };
}
const isPhoto = (s, w, h) => s.sat >= 12 && s.white <= 0.5 && w >= 200 && h >= 200;

function toRgba(img) {
  const { width: w, height: h, kind, data } = img;
  if (kind === 3) return data;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    if (kind === 2) { rgba[p * 4] = data[p * 3]; rgba[p * 4 + 1] = data[p * 3 + 1]; rgba[p * 4 + 2] = data[p * 3 + 2]; }
    else { const v = data[p] || 0; rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = v; }
    rgba[p * 4 + 3] = 255;
  }
  return rgba;
}

function getPdfImage(page, name) {
  return new Promise(res => {
    let done = false;
    const cb = o => { if (!done) { done = true; res(o); } };
    setTimeout(() => cb(null), 4000);
    try { page.objs.get(name, cb); } catch { cb(null); }
  });
}

/** First real photo inside a PDF buffer, as {rgba,width,height} or null. */
async function pdfPhoto(buffer) {
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const deadline = Date.now() + 40000;
  let scanned = 0;
  for (let pn = 1; pn <= Math.min(doc.numPages, 12); pn++) {
    const page = await doc.getPage(pn);
    const ops = await page.getOperatorList();
    const seen = new Set();
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (scanned >= 25 || Date.now() > deadline) return null;
      const fn = ops.fnArray[i];
      if (fn !== OPS.paintImageXObject && fn !== OPS.paintJpegXObject) continue;
      const name = ops.argsArray[i][0];
      if (typeof name !== 'string' || seen.has(name)) continue;
      seen.add(name); scanned++;
      const img = await getPdfImage(page, name);
      if (!img || !img.data) continue;
      const rgba = toRgba(img);
      if (isPhoto(analyze(rgba, img.width, img.height), img.width, img.height)) return { rgba, width: img.width, height: img.height };
    }
  }
  return null;
}

/** First real photo in a PDF or Word file, as a sharp image, or null. */
export async function photoInFile(buf) {
  try {
    if (buf.subarray(0, 4).toString('latin1') === '%PDF') {
      const ph = await pdfPhoto(buf);
      return ph && sharp(Buffer.from(ph.rgba.buffer, ph.rgba.byteOffset, ph.rgba.byteLength), { raw: { width: ph.width, height: ph.height, channels: 4 } });
    }
    for (const im of readDocument(buf).images) {
      try {
        const { data, info } = await sharp(im.data).resize({ width: 1000, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        if (isPhoto(analyze(data, info.width, info.height), info.width, info.height)) return sharp(im.data);
      } catch { /* unreadable picture, try the next */ }
    }
  } catch { /* unreadable file */ }
  return null;
}
