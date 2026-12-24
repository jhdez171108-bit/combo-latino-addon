import * as cinemeta from './cinemeta.mjs';
import * as poseidon from './providers/poseidonhd.mjs';
import * as nuvio from './providers/nuvio.mjs';
import { resolveDoodstream } from './resolvers/doodstream.mjs';
import { resolveStreamwish } from './resolvers/streamwish.mjs';
import { registerUpstream } from './proxy.mjs';
import { memo } from './cache.mjs';

const LANG_LABEL = { latino: 'Latino', spanish: 'Español', english: 'Inglés' };
const QUALITY_RANK = { '4K': 5, '2160p': 5, '1080p': 4, 'HD': 4, '720p': 3, '480p': 2, 'SD': 2, 'CAM': 1 };
const RESOLVERS = {
  doodstream: resolveDoodstream,
  streamwish: resolveStreamwish,
};
const SERVER_LABEL = { doodstream: 'Doodstream - MP4 directo', streamwish: 'StreamWish - HLS' };

function rank(q) {
  return QUALITY_RANK[q] || QUALITY_RANK[String(q).toUpperCase()] || 0;
}

function baseName(name) {
  return String(name || 'video').replace(/[^\w.\- ]+/g, '').trim() || 'video';
}

function isHlsUrl(url) {
  return /\.m3u8(\?|$)/i.test(url) || /m3u8/i.test(url) || /master\.txt(\?|$)/i.test(url);
}

function langRank(text) {
  const t = String(text || '').toLowerCase();
  if (/latino|latin|doblaje/.test(t)) return 100;
  if (/espa|spanish|castellano|es[-_ ]/.test(t)) return 60;
  return 0;
}

export async function getStreams(type, id, base) {
  const [imdb, season, episode] = id.split(':');
  const meta = await cinemeta.meta(type, imdb).catch(() => null);
  const tmdb = meta && meta.moviedb_id;
  if (!tmdb) return [];
  const year = String(meta.year || '').slice(0, 4);
  const sNum = Number(season) || 1;
  const eNum = Number(episode) || 1;

  const [items, nuvioItems] = await Promise.all([
    memo(
      `streams:${type}:${imdb}:${season || 0}:${episode || 0}`,
      10 * 60e3,
      () => poseidon.videos(type, { tmdb, season: sNum, episode: eNum })
    ).catch(() => []),
    nuvio.getStreams({ tmdb, type, season: sNum, episode: eNum }).catch(() => []),
  ]);

  const resolved = await Promise.all(
    items
      .filter((it) => RESOLVERS[it.cyberlocker])
      .map(async (it) => {
        try {
          const resolver = RESOLVERS[it.cyberlocker];
          const direct = await memo(`res:${it.cyberlocker}:${it.embedUrl}`, 10 * 60e3, () => resolver(it.embedUrl, it.referer));
          return { ...it, direct };
        } catch {
          return null;
        }
      })
  );

  const seen = new Set();
  const streams = [];
  for (const it of resolved) {
    if (!it || !it.direct || seen.has(it.direct.url)) continue;
    seen.add(it.direct.url);
    const token = registerUpstream(it.direct.url, { referer: it.direct.referer });
    const lang = LANG_LABEL[it.lang] || it.lang;
    const quality = it.quality || 'HD';
    const isHls = it.direct.kind === 'hls';
    const file = baseName(`${meta.name} ${year} ${lang} ${quality}`);
    streams.push({
      _rank: (it.lang === 'latino' ? 100 : it.lang === 'spanish' ? 50 : 0) + rank(quality),
      name: `PoseidonHD - ${lang}`,
      title: `${meta.name}${year ? ` (${year})` : ''}\n${lang} - ${quality}\n${SERVER_LABEL[it.cyberlocker] || it.cyberlocker}`,
      url: isHls ? `${base}/hls/${token}.m3u8` : `${base}/file/${token}.mp4`,
      behaviorHints: {
        filename: `${file}.${isHls ? 'm3u8' : 'mp4'}`,
        bingeGroup: `poseidonhd-${it.cyberlocker}-${it.lang}-${quality}`,
      },
    });
  }

  for (const it of nuvioItems) {
    if (!it || !it.url || seen.has(it.url)) continue;
    seen.add(it.url);
    const token = registerUpstream(it.url, it.headers || {});
    const isHls = isHlsUrl(it.url);
    const ext = isHls ? 'm3u8' : /\.ts(\?|$)/i.test(it.url) ? 'ts' : 'mp4';
    const label = [it.quality, it.title].filter(Boolean).join(' · ').slice(0, 90) || 'Stream';
    const file = baseName(`${meta.name} ${year} ${it.provider} ${it.quality}`);
    streams.push({
      _rank: 20 + langRank(`${it.title} ${it.quality}`) + rank(it.quality),
      name: it.provider,
      title: `${meta.name}${year ? ` (${year})` : ''}\n${label}`,
      url: isHls ? `${base}/hls/${token}.m3u8` : `${base}/file/${token}.${ext}`,
      behaviorHints: {
        filename: `${file}.${ext}`,
        bingeGroup: `nuvio-${it.providerId}`,
      },
    });
  }

  streams.sort((a, b) => b._rank - a._rank);
  for (const s of streams) delete s._rank;
  return streams;
}
