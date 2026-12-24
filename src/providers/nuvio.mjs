import vm from 'node:vm';
import { getText } from '../http.mjs';
import { memo } from '../cache.mjs';

const REPO = 'https://raw.githubusercontent.com/pirs02/Nuvio-Repack-Latam/main/';
const MANIFEST_URL = REPO + 'manifest.json';
const MANIFEST_TTL = 6 * 3600e3;
const SOURCE_TTL = 6 * 3600e3;
const STREAM_TTL = 10 * 60e3;
const DEADLINE_MS = Number(process.env.NUVIO_DEADLINE_MS || 7000);
const CONCURRENCY = Number(process.env.NUVIO_CONCURRENCY || 12);

async function loadScrapers() {
  return memo('nuvio:manifest', MANIFEST_TTL, async () => {
    const r = await getText(MANIFEST_URL, { timeout: 9000 });
    if (r.status !== 200) throw new Error(`nuvio manifest ${r.status}`);
    const j = JSON.parse(r.text);
    return (j.scrapers || []).filter((s) => s && s.enabled !== false && s.filename);
  });
}

async function loadSource(filename) {
  return memo(`nuvio:src:${filename}`, SOURCE_TTL, async () => {
    const r = await getText(REPO + filename, { timeout: 9000 });
    if (r.status !== 200) throw new Error(`nuvio source ${r.status} ${filename}`);
    return r.text;
  });
}

function runProvider(source, filename, { tmdb, type, season, episode, timeout }) {
  return new Promise((resolve) => {
    const sandbox = {
      module: { exports: {} },
      exports: {},
      console: { log() {}, warn() {}, error() {} },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      fetch: (...args) => fetch(...args),
      Headers,
      Request,
      Response,
      AbortController,
      AbortSignal,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
      btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
      Buffer,
      crypto: globalThis.crypto,
      performance,
      process: { env: {}, platform: 'node', versions: {} },
    };
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;
    let done = false;
    const finish = (out) => {
      if (done) return;
      done = true;
      resolve(out);
    };
    const timer = setTimeout(() => finish([]), timeout);
    try {
      vm.runInContext(source, vm.createContext(sandbox), { filename, timeout: 2500 });
      const exp = sandbox.module.exports || {};
      const fn = exp.getStreams || (sandbox.exports && sandbox.exports.getStreams);
      if (typeof fn !== 'function') {
        clearTimeout(timer);
        return finish([]);
      }
      Promise.resolve(fn(tmdb, type === 'series' ? 'tv' : 'movie', season, episode))
        .then((list) => {
          clearTimeout(timer);
          finish(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          clearTimeout(timer);
          finish([]);
        });
    } catch {
      clearTimeout(timer);
      finish([]);
    }
  });
}

export async function getStreams({ tmdb, type, season = 1, episode = 1 }) {
  const key = `nuvio:streams:${tmdb}:${type}:${season}:${episode}`;
  return memo(key, STREAM_TTL, async () => {
    const mediaType = type === 'series' ? 'tv' : 'movie';
    let scrapers = await loadScrapers().catch(() => []);
    const want = (process.env.NUVIO_PROVIDERS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (want.length) scrapers = scrapers.filter((s) => want.includes(s.id));
    scrapers = scrapers.filter((s) => !s.supportedTypes || s.supportedTypes.includes(mediaType));

    const results = [];
    const deadline = Date.now() + DEADLINE_MS;
    let next = 0;
    async function worker() {
      while (next < scrapers.length) {
        const left = deadline - Date.now();
        if (left < 400) return;
        const s = scrapers[next++];
        try {
          const src = await loadSource(s.filename);
          const list = await runProvider(src, s.filename, {
            tmdb,
            type,
            season: Number(season) || 1,
            episode: Number(episode) || 1,
            timeout: left,
          });
          for (const it of list) {
            if (!it || !it.url) continue;
            results.push({
              providerId: s.id,
              provider: s.name || s.id,
              url: String(it.url),
              title: String(it.title || ''),
              quality: String(it.quality || ''),
              headers: it.headers && typeof it.headers === 'object' ? it.headers : {},
            });
          }
        } catch {}
      }
    }
    const workers = Math.min(CONCURRENCY, Math.max(1, scrapers.length));
    await Promise.all(Array.from({ length: workers }, () => worker()));
    return results;
  });
}
