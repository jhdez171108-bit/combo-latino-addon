import vm from 'node:vm';
import { getText, UA } from '../http.mjs';

function unpack(payload, base, words) {
  let p = payload.replace(/\\'/g, "'");
  for (let c = words.length - 1; c >= 0; c--) {
    if (words[c]) p = p.replace(new RegExp('\\b' + c.toString(base) + '\\b', 'g'), words[c]);
  }
  return p;
}

function makeEl(tag) {
  const store = { src: '', href: '', innerHTML: '', textContent: '' };
  return {
    tagName: String(tag || 'div').toUpperCase(),
    style: {},
    children: [],
    attributes: {},
    classList: { add() {}, remove() {}, contains() { return false }, toggle() {} },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { return c; },
    setAttribute(k, v) { this.attributes[k] = v; },
    getAttribute(k) { return this.attributes[k] ?? null; },
    removeAttribute(k) { delete this.attributes[k]; },
    addEventListener() {},
    removeEventListener() {},
    insertAdjacentHTML() {},
    insertBefore(c) { this.children.push(c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getElementsByTagName() { return []; },
    getContext() { return null; },
    focus() {},
    click() {},
    remove() {},
    contains() { return false; },
    get innerHTML() { return store.innerHTML; },
    set innerHTML(v) { store.innerHTML = v; },
    get textContent() { return store.textContent; },
    set textContent(v) { store.textContent = v; },
    get src() { return store.src; },
    set src(v) { store.src = v; },
    get href() { return store.href; },
    set href(v) { store.href = v; },
  };
}

async function runMainJs(embedUrl, html, referer) {
  const src = (html.match(/<script[^>]+src="([^"]+)"/) || [])[1];
  if (!src) return null;
  const jsRes = await getText(new URL(src, embedUrl).href, { timeout: 9000, headers: { referer: embedUrl } });
  if (jsRes.status !== 200) return null;
  let target = '';
  const loc = new URL(embedUrl);
  const locationProxy = new Proxy(loc, {
    set(t, k, v) {
      if (k === 'href') target = String(v);
      Reflect.set(t, k, v);
      return true;
    },
    get(t, k) {
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const doc = {
    body: makeEl('body'),
    head: makeEl('head'),
    documentElement: makeEl('html'),
    readyState: 'complete',
    referrer: referer || '',
    cookie: '',
    title: '',
    domain: loc.hostname,
    createElement: (t) => makeEl(t),
    createTextNode: (t) => ({ text: t }),
    getElementById: () => makeEl('div'),
    querySelector: () => makeEl('div'),
    querySelectorAll: () => [],
    getElementsByTagName: () => [makeEl('script')],
    getElementsByClassName: () => [],
    addEventListener() {},
    write() {},
    writeln() {},
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(Number(ms) || 0, 100)),
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    crypto: globalThis.crypto,
    document: doc,
    location: locationProxy,
    navigator: { userAgent: UA, language: 'es-MX', languages: ['es-MX'], platform: 'Win32' },
    addEventListener() {},
    screen: { width: 1920, height: 1080 },
    innerWidth: 1920,
    innerHeight: 1080,
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    localStorage: { getItem() { return null; }, setItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {} },
    performance: { now: () => Date.now() },
    history: { length: 1 },
    name: '',
    origin: loc.origin,
    hostname: loc.hostname,
    host: loc.host,
    pathname: loc.pathname,
    search: loc.search,
    hash: '',
    protocol: loc.protocol,
    fetch: async () => ({ ok: true, status: 200, text: async () => '', json: async () => ({}), headers: new Map() }),
    XMLHttpRequest: class {
      open() {}
      setRequestHeader() {}
      send() {}
      addEventListener() {}
      get responseText() { return ''; }
      get status() { return 200; }
    },
    Image: function () { return makeEl('img'); },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.parent = sandbox;
  sandbox.globalThis = sandbox;
  try {
    vm.runInContext(jsRes.text, vm.createContext(sandbox), { timeout: 3000 });
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 250));
  return target || null;
}

function pickPlaylist(unpacked, pageUrl) {
  const candidates = [];
  for (const m of unpacked.matchAll(/"(\w+)"\s*:\s*"([^"]+)"/g)) {
    const [, key, value] = m;
    if (/^hls\d*$/i.test(key) || /\.m3u8(\?|$)/i.test(value)) {
      try { candidates.push({ key, url: new URL(value, pageUrl).href }); } catch {}
    }
  }
  for (const m of unpacked.matchAll(/https?:\/\/[^"'\s,]+?\.m3u8[^"'\s,]*/g)) {
    candidates.push({ key: 'src', url: m[0] });
  }
  if (!candidates.length) return null;
  const score = (k) => (/^hls4$/i.test(k) ? 4 : /^hls3$/i.test(k) ? 3 : /^hls2$/i.test(k) ? 2 : 1);
  candidates.sort((a, b) => score(b.key) - score(a.key));
  return candidates[0].url;
}

export async function resolveStreamwish(embedUrl, referer) {
  let page = await getText(embedUrl, { timeout: 9000, headers: { referer: referer || embedUrl } });
  if (page.status !== 200) throw new Error(`streamwish embed ${page.status}`);
  let html = page.text;
  let pageUrl = page.url || embedUrl;
  const hop = html.match(/var url = '([^']+)'/);
  if (hop) {
    page = await getText(hop[1], { timeout: 9000, headers: { referer: pageUrl } });
    if (page.status !== 200) throw new Error(`streamwish embed ${page.status}`);
    html = page.text;
    pageUrl = page.url || hop[1];
  }

  if (!html.includes('eval(function(p,a,c,k,e,')) {
    const mirror = await runMainJs(pageUrl, html, referer);
    if (!mirror) throw new Error('streamwish: sin mirror');
    const mp = await getText(mirror, { timeout: 9000, headers: { referer: pageUrl } });
    if (mp.status !== 200) throw new Error(`streamwish mirror ${mp.status}`);
    html = mp.text;
    pageUrl = mp.url || mirror;
  }

  const m = html.match(/eval\(function\(p,a,c,k,e,(?:d|d\))\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/);
  if (!m) throw new Error('streamwish: pack no encontrado');
  const unpacked = unpack(m[1], Number(m[2]), m[4].split('|'));
  const url = pickPlaylist(unpacked, pageUrl);
  if (!url) throw new Error('streamwish: sin m3u8');
  return { url, referer: pageUrl, kind: 'hls' };
}
