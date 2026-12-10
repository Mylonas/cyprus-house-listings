import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { photoInFile } from '../scripts/lib/photo-in-file.mjs';

// A colourful, noisy picture passes as a photo; black on white passes as a plan.
const noise = (w, h) => { const b = Buffer.alloc(w * h * 3); for (let i = 0; i < b.length; i++) b[i] = [60, 130, 40][i % 3] + ((i * 7919) % 90); return sharp(b, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer(); };
const plan = () => sharp({ create: { width: 900, height: 700, channels: 3, background: '#fff' } }).composite([{ input: Buffer.from('<svg width="900" height="700"><path d="M50 50L800 90L700 600Z" fill="none" stroke="#000" stroke-width="4"/></svg>') }]).png({ compressionLevel: 0 }).toBuffer();

function zip(files) {
  const local = [], central = []; let off = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), z = deflateRawSync(data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(data), 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, n, z); central.push(c, n); off += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, e]);
}
const width = async (f) => { const p = await photoInFile(f); return p && (await p.metadata()).width; };
const docx = (...media) => zip([['word/document.xml', Buffer.from('<w:p/>')], ...media.map((m, i) => [`word/media/image${i}.png`, m])]);

test('.docx: skips the plan, finds the photo', async () => {
  assert.equal(await width(docx(await plan(), await noise(640, 480))), 640);
  assert.equal(await width(docx(await plan())), null);
});
test('legacy .doc: photo stored inside the file', async () => {
  const ole = Buffer.concat([Buffer.from('D0CF11E0A1B11AE1', 'hex'), Buffer.alloc(3000, 7), await noise(800, 600), Buffer.alloc(500)]);
  assert.equal(await width(ole), 800);
});
test('.pdf with a photo', async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<h1>Brochure</h1><img src="data:image/jpeg;base64,${(await noise(700, 500)).toString('base64')}">`);
  const pdf = await p.pdf(); await b.close();
  assert.equal(await width(pdf), 700);
});
test('damaged files give nothing', async () => {
  assert.equal(await photoInFile(Buffer.from('%PDF-1.4 broken')), null);
  assert.equal(await photoInFile(Buffer.from('<html>not a file</html>')), null);
});
