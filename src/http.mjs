export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

export async function getText(url, { headers = {}, timeout = 12000, redirect = 'follow' } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      redirect,
      signal: ctrl.signal,
      headers: { 'user-agent': UA, 'accept-language': 'es-MX,es;q=0.9', ...headers },
    });
    const text = await res.text();
    return { status: res.status, url: res.url, headers: res.headers, text };
  } finally {
    clearTimeout(timer);
  }
}
