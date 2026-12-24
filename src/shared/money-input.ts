/** Display separators never enter the ledger or draft. Invalid text stays invalid. */
export function formatMoneyInput(raw: string) {
  return /^-?\d+$/.test(raw) ? raw.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : raw;
}
export function parseMoneyInput(text: string) {
  const trimmed = text
    .trim()
    .replace(/\s*(?:₫|đ|VND)$/i, '')
    .trim();
  if (/^-?\d*$/.test(trimmed)) return trimmed;
  if (/^-?\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(trimmed))
    return trimmed.replace(/[., \u00a0\u202f]/g, '');
  return text;
}
