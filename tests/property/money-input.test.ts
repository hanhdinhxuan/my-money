import { it, expect } from 'vitest';
import fc from 'fast-check';
import { formatMoneyInput, parseMoneyInput } from '../../src/shared/money-input';
it('REG-0063 grouped integer money round-trips exactly for1000 signed VND values with independent Intl oracle', () => {
  const formatter = new Intl.NumberFormat('vi-VN');
  fc.assert(
    fc.property(fc.integer({ min: -1e12, max: 1e12 }), (value) => {
      const raw = String(value),
        formatted = formatMoneyInput(raw);
      expect(formatted).toBe(formatter.format(value));
      expect(parseMoneyInput(formatted)).toBe(raw);
    }),
    { numRuns: 1000, seed: 630003 },
  );
});
it('REG-0063 one/two-digit fractional input never silently becomes whole VND1000 runs', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 1e9 }),
      fc.integer({ min: 0, max: 99 }),
      fc.constantFrom('.', ','),
      (whole, fraction, separator) => {
        const text = whole + separator + String(fraction).padStart(2, '0');
        expect(parseMoneyInput(text)).toBe(text);
      },
    ),
    { numRuns: 1000, seed: 630004 },
  );
});
