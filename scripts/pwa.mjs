import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
const files = (await readdir('dist/assets')).map((f) => './assets/' + f);
const hash = createHash('sha256')
  .update(await readFile('dist/index.html'))
  .digest('hex')
  .slice(0, 12);
await writeFile(
  'dist/sw.js',
  `const CACHE='money-shell-${hash}';const FILES=${JSON.stringify(['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon.svg', ...files])};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('money-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('message',e=>{if(e.data?.type==='ACTIVATE')self.skipWaiting()});self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(e.request,{ignoreVary:true});if(hit)return hit;try{return await fetch(e.request)}catch(err){if(e.request.mode==='navigate')return await c.match('./index.html');throw err}}))});`,
);
// Deterministic raster app icons, generated locally without external media.
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(name, buf) {
  const n = Buffer.from(name),
    size = Buffer.alloc(4),
    checksum = Buffer.alloc(4);
  size.writeUInt32BE(buf.length);
  checksum.writeUInt32BE(crc(Buffer.concat([n, buf])));
  return Buffer.concat([size, n, buf, checksum]);
}
for (const size of [192, 512]) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      const edge = x > size * 0.23 && x < size * 0.77 && y > size * 0.31 && y < size * 0.69;
      const inner = x > size * 0.29 && x < size * 0.71 && y > size * 0.38 && y < size * 0.62;
      const clasp = x > size * 0.6 && x < size * 0.81 && y > size * 0.46 && y < size * 0.56;
      const ink = (edge && !inner) || clasp;
      rows.set(ink ? [255, 255, 255, 255] : [22, 87, 64, 255], i);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  await writeFile(
    'dist/icon-' + size + '.png',
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
await writeFile(
  'dist/build.json',
  JSON.stringify({ version: hash, builtAt: new Date().toISOString() }),
);
console.log('PWA shell built:', hash);
