import { getText } from '../http.mjs';
import { memo } from '../cache.mjs';

const BASE = 'https://www.poseidonhd2.co';
const TTL = 30 * 60e3;
const LANGS = ['latino', 'spanish', 'english'];

function pageProps(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1])?.props?.pageProps ?? null;
  } catch {
    return null;
  }
}

export async function videos(type, { tmdb, season = 1, episode = 1 }) {
  const key = `poseidon:videos:${type}:${tmdb}:${season}:${episode}`;
  return memo(key, TTL, async () => {
    const path = type === 'movie'
      ? `/pelicula/${tmdb}/x`
      : `/serie/${tmdb}/x/temporada/${season}/episodio/${episode}`;
    const r = await getText(BASE + path, { timeout: 9000, headers: { referer: BASE + '/' } });
    if (r.status !== 200) throw new Error(`poseidon ${r.status} ${path}`);
    const pp = pageProps(r.text);
    const vids = pp?.thisMovie?.videos || pp?.episode?.videos || pp?.thisEpisode?.videos || pp?.thisSerie?.videos || {};
    const referer = r.url || BASE + path;
    const out = [];
    for (const lang of LANGS) {
      for (const v of vids[lang] || []) {
        if (!v || !v.result) continue;
        out.push({
          lang,
          cyberlocker: String(v.cyberlocker || '').toLowerCase(),
          quality: v.quality || '',
          embedUrl: v.result,
          referer,
        });
      }
    }
    return out;
  });
}
