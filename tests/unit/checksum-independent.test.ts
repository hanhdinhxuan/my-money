import { it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { sha256Hex, exportJSON, parseBackupWithMeta } from '../../src/infrastructure/backup';
import { fixture, clock } from '../fixture';
it.each([
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
])('REG-0047 SHA256 published vector %s', (input, expected) =>
  expect(sha256Hex(input)).toBe(expected),
);
it.each([55, 56, 63, 64, 65, 127, 128, 100000])(
  'REG-0047 SHA256 independent Nodecrypto Unicode repeat count %s',
  (length) => {
    const text = 'Tiền của tôi 🪙 \u0000'.repeat(length);
    expect(sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
  },
);
it('REG-0047 backup data checksum matches independent crypto and valid digest does not bypass semantics', () => {
  const s = fixture();
  const e = JSON.parse(exportJSON(s, clock.now()));
  expect(e.checksum).toBe(createHash('sha256').update(JSON.stringify(e.data)).digest('hex'));
  const independent = { ...e, data: { ...e.data, transactions: [{ id: 'invalid' }] } };
  independent.checksum = createHash('sha256')
    .update(JSON.stringify(independent.data))
    .digest('hex');
  expect(() => parseBackupWithMeta(JSON.stringify(independent), '2026-11-30')).toThrow();
  const olderMetadata = { ...e, exportedAt: '2026-01-01T00:00:00.000Z' };
  expect(parseBackupWithMeta(JSON.stringify(olderMetadata), '2026-11-30').checksumVerified).toBe(
    true,
  );
});

it.each([55, 56, 63, 64, 65, 127, 128])(
  'REG-0047 SHA256 exact ASCII byte boundary %s',
  (length) => {
    const text = 'a'.repeat(length);
    expect(new TextEncoder().encode(text).length).toBe(length);
    expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'));
  },
);
