import { getText } from './http.mjs';
import { memo } from './cache.mjs';

const BASE = 'https://v3-cinemeta.strem.io';
const DAY = 24 * 3600e3;

export async function meta(type, id) {
  return memo(`meta:${type}:${id}`, DAY, async () => {
    const r = await getText(`${BASE}/meta/${type}/${encodeURIComponent(id)}.json`, { timeout: 8000 });
    if (r.status !== 200) throw new Error(`cinemeta meta ${r.status}`);
    return JSON.parse(r.text).meta;
  });
}

export async function catalog(type, { search = '', skip = 0 } = {}) {
  const extra = [];
  if (search) extra.push(`search=${encodeURIComponent(search)}`);
  if (skip) extra.push(`skip=${skip}`);
  const path = `${BASE}/catalog/${type}/top${extra.length ? '/' + extra.join('&') : ''}.json`;
  const ttl = search ? 3600e3 : 6 * 3600e3;
  return memo(`catalog:${type}:${search}:${skip}`, ttl, async () => {
    const r = await getText(path, { timeout: 9000 });
    if (r.status !== 200) throw new Error(`cinemeta catalog ${r.status}`);
    const metas = JSON.parse(r.text).metas || [];
    return metas.map((m) => ({
      id: m.id,
      type: m.type || type,
      name: m.name,
      poster: m.poster,
      posterShape: m.posterShape || 'poster',
      releaseInfo: m.releaseInfo || m.year,
      imdbRating: m.imdbRating,
      description: m.description,
    }));
  });
}
