import { z } from 'zod';
import { Capacitor } from '@capacitor/core';
import { validate } from '../domain/validate';
import { MoneyError, type Snapshot } from '../domain/model';

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
const encoder = new TextEncoder();
export function sha256Hex(text: string) {
  const bytes = encoder.encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  let h0 = 0x6a09e667,
    h1 = 0xbb67ae85,
    h2 = 0x3c6ef372,
    h3 = 0xa54ff53a,
    h4 = 0x510e527f,
    h5 = 0x9b05688c,
    h6 = 0x1f83d9ab,
    h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0,
      b = h1,
      c = h2,
      d = h3,
      e = h4,
      f = h5,
      g = h6,
      h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

const envelope = z.discriminatedUnion('version', [
  z
    .object({
      format: z.literal('money-local'),
      version: z.literal(1),
      exportedAt: z.string().datetime(),
      data: z.unknown(),
    })
    .strict(),
  z
    .object({
      format: z.literal('money-local'),
      version: z.literal(2),
      exportedAt: z.string().datetime(),
      data: z.unknown(),
    })
    .strict(),
  z
    .object({
      format: z.literal('money-local'),
      version: z.literal(4),
      exportedAt: z.string().datetime(),
      checksum: z.string().regex(/^[a-f0-9]{64}$/),
      data: z.unknown(),
    })
    .strict(),
  z
    .object({
      format: z.literal('money-local'),
      version: z.literal(3),
      exportedAt: z.string().datetime(),
      checksum: z.string().regex(/^[a-f0-9]{64}$/),
      data: z.unknown(),
    })
    .strict(),
]);

export function exportJSON(data: Snapshot, now: Date) {
  const checksum = sha256Hex(JSON.stringify(data));
  return JSON.stringify(
    { format: 'money-local', version: 4, exportedAt: now.toISOString(), checksum, data },
    null,
    2,
  );
}

export function parseBackupWithMeta(raw: string, today: string) {
  const parsed: unknown = JSON.parse(raw, (key, value) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key))
      throw new MoneyError('validation', 'File chứa trường không an toàn');
    return value;
  });
  const e = envelope.parse(parsed);
  if (e.version === 3 || e.version === 4) {
    const actual = sha256Hex(JSON.stringify(e.data));
    if (actual !== e.checksum)
      throw new MoneyError(
        'validation',
        'Checksum file sao lưu không khớp. File có thể đã bị hỏng hoặc chỉnh sửa.',
      );
  }
  return {
    snapshot: validate(e.data, today),
    version: e.version,
    checksumVerified: e.version >= 3,
  };
}

export function parseBackup(raw: string, today: string) {
  return parseBackupWithMeta(raw, today).snapshot;
}

export function csvText(text: string) {
  let start = 0;
  while (start < text.length && (text.charCodeAt(start) <= 32 || /\s/.test(text[start]))) start++;
  const safe = /^[=+\-@]/.test(text.slice(start)) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function exportCSV(s: Snapshot) {
  return (
    '\uFEFF' +
    [
      'Ngày,Loại,Số tiền,Ví,Danh mục,Ghi chú,Danh mục con',
      ...s.transactions.map((t) =>
        [
          csvText(t.date),
          csvText(t.type),
          t.type === 'adjustment' ? t.amount * t.adjustmentSign : t.amount,
          csvText(s.wallets.find((w) => w.id === t.walletId)?.name ?? ''),
          csvText(
            'categoryId' in t ? (s.categories.find((c) => c.id === t.categoryId)?.name ?? '') : '',
          ),
          csvText(t.note ?? ''),
          csvText(
            'categoryId' in t
              ? (s.categories
                  .find((c) => c.id === t.categoryId)
                  ?.subcategories?.find((c) => c.id === t.subcategoryId)?.name ?? '')
              : '',
          ),
        ].join(','),
      ),
    ].join('\r\n')
  );
}
export async function download(text: string, name: string, type = 'application/json') {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const permission = await Filesystem.checkPermissions();
    if (permission.publicStorage !== 'granted') {
      const requested = await Filesystem.requestPermissions();
      if (requested.publicStorage !== 'granted')
        throw new MoneyError(
          'storage',
          'Cần cho phép lưu file backup vào Documents. Kiểm tra quyền lưu trữ rồi thử lại.',
        );
    }
    const dot = name.lastIndexOf('.'),
      id = crypto.randomUUID(),
      unique = dot > 0 ? name.slice(0, dot) + '-' + id + name.slice(dot) : name + '-' + id;
    const path = 'TienCuaToi/.' + unique + '.partial-' + crypto.randomUUID(),
      target = 'TienCuaToi/' + unique;
    try {
      let offset = 0;
      do {
        let end = Math.min(text.length, offset + 65536);
        if (
          end < text.length &&
          text.charCodeAt(end - 1) >= 0xd800 &&
          text.charCodeAt(end - 1) <= 0xdbff
        )
          end--;
        const data = text.slice(offset, end);
        if (offset === 0)
          await Filesystem.writeFile({
            path,
            directory: Directory.Documents,
            data,
            encoding: Encoding.UTF8,
            recursive: true,
          });
        else
          await Filesystem.appendFile({
            path,
            directory: Directory.Documents,
            data,
            encoding: Encoding.UTF8,
          });
        offset = end;
      } while (offset < text.length);
      await Filesystem.rename({
        from: path,
        to: target,
        directory: Directory.Documents,
        toDirectory: Directory.Documents,
      });
    } catch (error) {
      for (const failedPath of [path, target])
        try {
          await Filesystem.deleteFile({ path: failedPath, directory: Directory.Documents });
        } catch {
          /* Preserve the original export error; unique failed outputs are never successful backups. */
        }
      throw Object.assign(
        new MoneyError(
          'storage',
          'Chưa xuất được file backup. Kiểm tra dung lượng và quyền lưu trữ rồi thử lại. Dữ liệu trong app vẫn được giữ nguyên.',
        ),
        { cause: error },
      );
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
