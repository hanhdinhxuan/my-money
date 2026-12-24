// Presentation preference only. The ledger, calculations and exports keep their original values.
const key = 'tien-cua-toi:hide-amounts';
function readPreference() {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

let hidden = readPreference();
const listeners = new Set<() => void>();
export const amountsHidden = () => hidden;

function update(value: boolean) {
  if (hidden === value) return;
  hidden = value;
  listeners.forEach((listener) => listener());
}

function sync(event: StorageEvent) {
  if (event.key === key || event.key === null) update(readPreference());
}

export function subscribeAmountPrivacy(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', sync);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', sync);
  };
}

export function toggleAmountPrivacy() {
  const next = !hidden;
  try {
    localStorage.setItem(key, next ? '1' : '0');
  } catch {
    /* Storage may be unavailable. Still mask this session. */
  }
  update(next);
}
