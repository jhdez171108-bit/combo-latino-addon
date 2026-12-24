import { getText } from '../http.mjs';

const RND = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export async function resolveDoodstream(embedUrl, referer) {
  const page = await getText(embedUrl, { timeout: 9000, headers: { referer: referer || embedUrl } });
  if (page.status !== 200) throw new Error(`dood embed ${page.status}`);
  let finalUrl = page.url || embedUrl;
  let html = page.text;
  const hop = html.match(/var url = '([^']+)'/);
  if (hop) {
    const embed = await getText(hop[1], { timeout: 9000, headers: { referer: finalUrl } });
    if (embed.status !== 200) throw new Error(`dood embed ${embed.status}`);
    finalUrl = embed.url || hop[1];
    html = embed.text;
  }
  const pm = html.match(/\/pass_md5\/[^'"\s)]+/);
  if (!pm) throw new Error('dood: pass_md5 no encontrado');
  const r = await getText(new URL(finalUrl).origin + pm[0], { timeout: 9000, headers: { referer: finalUrl } });
  const base = r.text.trim();
  if (!/^https?:\/\//.test(base)) throw new Error('dood: base invalida');
  const hash = pm[0].split('/').pop();
  let rnd = '';
  for (let i = 0; i < 10; i++) rnd += RND[Math.floor(Math.random() * RND.length)];
  return { url: `${base}${rnd}?token=${hash}&expiry=${Date.now()}`, referer: finalUrl, kind: 'mp4' };
}
