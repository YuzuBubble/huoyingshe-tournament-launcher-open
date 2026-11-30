// localStorage can throw in private windows or when the WebView blocks site data, so every access is guarded.
export function stored(key: string, fallback = '') {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function store(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* The value only lives for this session. */ }
}

export function forget(key: string) {
  try { localStorage.removeItem(key); } catch { /* Nothing was persisted. */ }
}

export function storedJson<T extends object>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(stored(key, 'null'));
    return value && typeof value === 'object' ? { ...fallback, ...value } : fallback;
  } catch { return fallback; }
}
