const store = new Map();
const pending = new Map();

export function get(key) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (entry.exp < Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
}

export function set(key, value, ttlMs) {
  if (store.size > 3000) {
    const now = Date.now();
    for (const [k, e] of store) if (e.exp < now) store.delete(k);
  }
  store.set(key, { value, exp: Date.now() + ttlMs });
  return value;
}

export async function memo(key, ttlMs, fn) {
  const hit = get(key);
  if (hit !== undefined) return hit;
  if (pending.has(key)) return pending.get(key);
  const promise = (async () => {
    try {
      const value = await fn();
      return set(key, value, ttlMs);
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, promise);
  return promise;
}
