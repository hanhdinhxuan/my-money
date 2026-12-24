import { it, expect } from 'vitest';
function luminance(hex: string) {
  const rgb = hex
    .match(/[a-f0-9]{2}/gi)!
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
it('UX-030 exact WCAG AA text token contrast on actual backgrounds', () => {
  for (const [fg, bg] of [
    ['17251e', 'f5f7f5'],
    ['52635a', 'ffffff'],
    ['ffffff', '165740'],
    ['b42318', 'fff0ee'],
    ['784400', 'fff2dd'],
    ['165740', 'e6eee8'],
    ['52635a', 'f5f7f5'],
  ])
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
});
