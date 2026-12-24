// Presentation preference only, stored apart from the hide-amounts preference so that
// leaving showcase mode returns to whatever privacy setting was active before.
const key = 'tien-cua-toi:showcase';
function read() {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
// Read synchronously before the first render: a cold start never paints private screens.
let active = read();
const listeners = new Set<() => void>();
export const showcaseActive = () => active;
export function subscribeShowcase(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function setShowcase(value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* Storage may be unavailable. Still applies to this session. */
  }
  if (active === value) return;
  active = value;
  listeners.forEach((listener) => listener());
}
