import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createManifest } from './manifest.mjs';
import * as cinemeta from './cinemeta.mjs';
import { getStreams } from './streams.mjs';
import { servePlaylist, serveFile } from './proxy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 7000);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const LOGO_PATH = path.join(__dirname, '..', 'assets', 'logo.png');

function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function sendJson(res, status, obj, cacheSeconds = 0) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': cacheSeconds ? `public, max-age=${cacheSeconds}` : 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function plain(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(text);
}

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,HEAD,OPTIONS',
      });
      return res.end();
    }
    const u = new URL(req.url, 'http://localhost');
    let p;
    try {
      p = decodeURIComponent(u.pathname);
    } catch {
      p = u.pathname;
    }
    p = p.replace(/\/+$/, '') || '/';

    if (p === '/') {
      return plain(res, 200, `Combo Latino addon\nManifest: ${baseUrl(req)}/manifest.json\n`);
    }
    if (p === '/health') return plain(res, 200, 'ok');
    if (p === '/manifest.json') return sendJson(res, 200, createManifest(baseUrl(req)));

    if (p === '/logo.png') {
      try {
        const buf = fs.readFileSync(LOGO_PATH);
        res.writeHead(200, { 'content-type': 'image/png', 'content-length': buf.length, 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400' });
        return res.end(buf);
      } catch {
        return plain(res, 404, 'sin logo');
      }
    }

    let m = p.match(/^\/catalog\/(movie|series)\/([^/]+)(?:\/(.+?))?\.json$/);
    if (m) {
      const type = m[1];
      const extra = new URLSearchParams(m[3] || '');
      const search = extra.get('search') || u.searchParams.get('search') || '';
      const skip = Number(extra.get('skip') || u.searchParams.get('skip') || 0) || 0;
      try {
        const metas = await cinemeta.catalog(type, { search, skip });
        return sendJson(res, 200, { metas }, 120);
      } catch (e) {
        log('catalog error', e.message);
        return sendJson(res, 200, { metas: [] });
      }
    }

    m = p.match(/^\/meta\/(movie|series)\/([^/]+)\.json$/);
    if (m) {
      try {
        const meta = await cinemeta.meta(m[1], m[2]);
        return sendJson(res, 200, { meta }, 3600);
      } catch (e) {
        log('meta error', e.message);
        return sendJson(res, 404, { meta: null });
      }
    }

    m = p.match(/^\/stream\/(movie|series)\/([^/]+)\.json$/);
    if (m) {
      const t0 = Date.now();
      try {
        const streams = await getStreams(m[1], m[2], baseUrl(req));
        log('stream', m[1], m[2], '->', streams.length, `${Date.now() - t0}ms`);
        return sendJson(res, 200, { streams }, 60);
      } catch (e) {
        log('stream error', e.message);
        return sendJson(res, 200, { streams: [] });
      }
    }

    m = p.match(/^\/hls\/([a-f0-9]+)\.m3u8$/i);
    if (m) return servePlaylist(req, res, m[1]);

    m = p.match(/^\/file\/([a-f0-9]+)(?:\.[^/]*)?$/i);
    if (m) return serveFile(req, res, m[1]);

    return sendJson(res, 404, { error: 'not found', path: p });
  } catch (e) {
    log('fatal', e.stack || e.message);
    if (!res.headersSent) return sendJson(res, 500, { error: 'internal' });
    res.end();
  }
});

server.listen(PORT, () => {
  log(`Combo Latino addon escuchando en :${PORT} (PUBLIC_URL=${PUBLIC_URL || 'auto'})`);
});
