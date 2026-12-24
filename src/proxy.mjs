import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { UA } from './http.mjs';

const TTL = 3 * 3600e3;
const MAX = 5000;
const store = new Map();

function prune() {
  const now = Date.now();
  for (const [k, v] of store) if (v.exp < now) store.delete(k);
  while (store.size >= MAX) store.delete(store.keys().next().value);
}

export function registerUpstream(url, headers = {}) {
  if (store.size >= MAX) prune();
  const token = crypto.randomBytes(12).toString('hex');
  store.set(token, { url, headers, exp: Date.now() + TTL });
  return token;
}

function lookup(token) {
  const entry = store.get(token);
  if (!entry) return null;
  if (entry.exp < Date.now()) {
    store.delete(token);
    return null;
  }
  return entry;
}

function upstreamHeaders(entry) {
  const out = { 'user-agent': UA, 'accept-language': 'es-MX,es;q=0.9' };
  for (const [k, v] of Object.entries(entry.headers || {})) {
    if (v !== undefined && v !== null) out[k.toLowerCase()] = String(v);
  }
  return out;
}

function rewritePlaylist(text, playlistUrl, entry) {
  const isMaster = /#EXT-X-STREAM-INF/i.test(text);
  const proxify = (ref, asPlaylist) => {
    const abs = new URL(ref, playlistUrl).href;
    const token = registerUpstream(abs, entry.headers);
    return asPlaylist ? `/hls/${token}.m3u8` : `/file/${token}`;
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_, ref) => `URI="${proxify(ref, isMaster)}"`);
      }
      return proxify(trimmed, isMaster);
    })
    .join('\n');
}

function plain(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(text);
}

export async function servePlaylist(req, res, token) {
  const entry = lookup(token);
  if (!entry) return plain(res, 404, 'token expirado');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(entry.url, { signal: ctrl.signal, headers: upstreamHeaders(entry) });
    const ct = r.headers.get('content-type') || '';
    const body = await r.text();
    if (!/mpegurl/i.test(ct) && !body.trimStart().startsWith('#EXTM3U')) {
      res.writeHead(r.status, { 'content-type': ct || 'text/plain', 'access-control-allow-origin': '*' });
      return res.end(body);
    }
    const out = rewritePlaylist(body, r.url || entry.url, entry);
    res.writeHead(200, {
      'content-type': 'application/vnd.apple.mpegurl',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    });
    res.end(out);
  } catch {
    plain(res, 502, 'error upstream');
  } finally {
    clearTimeout(timer);
  }
}

export async function serveFile(req, res, token) {
  const entry = lookup(token);
  if (!entry) return plain(res, 404, 'token expirado');
  const headers = upstreamHeaders(entry);
  if (req.headers.range) headers.range = req.headers.range;
  if (req.headers['if-range']) headers['if-range'] = req.headers['if-range'];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let up;
  try {
    up = await fetch(entry.url, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      signal: ctrl.signal,
      redirect: 'follow',
    });
  } catch {
    clearTimeout(timer);
    return plain(res, 502, 'error upstream');
  }
  clearTimeout(timer);
  const outHeaders = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes' };
  for (const k of ['content-type', 'content-length', 'content-range', 'last-modified', 'etag']) {
    const v = up.headers.get(k);
    if (v) outHeaders[k] = v;
  }
  if (!outHeaders['content-type']) outHeaders['content-type'] = 'video/mp4';
  res.writeHead(up.status, outHeaders);
  if (req.method === 'HEAD' || !up.body) return res.end();
  const stream = Readable.fromWeb(up.body);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  res.on('close', () => stream.destroy());
}
