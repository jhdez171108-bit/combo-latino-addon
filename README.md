# Combo Latino - Addon de Stremio

Addon propio (sin tokens que caducan) con catalogo, busqueda y streams en
espanol latino. Entrega **enlaces directos MP4/HLS** resueltos en el momento,
listos para **Roku (Stroku / Tavo TV)** y para Stremio.

- Sin dependencias npm: solo Node.js 20+ (fetch nativo).
- Sin base de datos: cache en memoria (TTL) + tokens de proxy firmados en memoria.
- Sin API keys: catalogos y metadatos desde Cinemeta (publico); streaming desde
  PoseidonHD (Doodstream) resuelto a MP4 directo.

## Endpoints

| Ruta | Que hace |
|---|---|
| `/manifest.json` | Manifest del addon |
| `/catalog/{movie\|series}/cl_trending.json` | Catalogo (tendencias) |
| `/catalog/{movie\|series}/cl_trending/search=foo.json` | Busqueda |
| `/catalog/{movie\|series}/cl_trending/skip=50.json` | Paginacion |
| `/meta/{movie\|series}/tt....json` | Metadatos (Cinemeta) |
| `/stream/{movie\|series}/tt....json` | Streams (pelicula o `tt..:T:E`) |
| `/file/{token}.mp4` | Proxy del video (soporta Range) |
| `/hls/{token}.m3u8` | Proxy de listas HLS (reescribe segmentos) |
| `/health` | Estado |

## Correr local (solo para probar)

```bash
cd combo-addon
node src/server.mjs
# http://127.0.0.1:7000/manifest.json
```

Variables: `PORT` (7000), `PUBLIC_URL` (ej. `https://miaddon.duckdns.org`).

## Desplegar gratis 24/7 en Oracle Cloud Always Free

1. Crear cuenta en Oracle Cloud (Always Free). La tarjeta solo se usa para
   verificar identidad; la instancia Always Free no cobra.
2. Compute -> Instances -> Create. Shape **VM.Standard.A1.Flex** (Ampere, ARM):
   1 OCPU / 6 GB sobra. Imagen **Ubuntu 24.04**. Guardar la llave SSH.
3. En la instancia, abrir los puertos 80 y 443: Networking -> VCN ->
   Security List -> Add Ingress Rules: `0.0.0.0/0`, TCP, `80` y `443`.
4. Crear subdominio gratis en DuckDNS (ej. `miaddon.duckdns.org`) apuntando a
   la IP publica de la instancia.
5. Subir el proyecto y ejecutar el instalador:

```bash
scp -r combo-addon ubuntu@IP_PUBLICA:~
ssh ubuntu@IP_PUBLICA
DOMAIN=miaddon.duckdns.org bash ~/combo-addon/deploy/install.sh
```

El script instala Docker, construye la imagen, la deja corriendo con
`--restart unless-stopped` y pone Caddy delante para HTTPS automatico.
Al terminar, el manifest es `https://miaddon.duckdns.org/manifest.json`.

6. Instalar en Stremio / Stroku / Tavo TV pegando la URL del manifest.

## Probar en Roku sin desplegar

```bash
cloudflared tunnel --url http://127.0.0.1:7000
# usar la URL https://xxxx.trycloudflare.com/manifest.json
```

## Agregar mas fuentes

- `src/providers/<sitio>.mjs`: devuelve `[{ lang, cyberlocker, quality, embedUrl, referer }]`.
- `src/resolvers/<servidor>.mjs`: convierte un embed en URL directa.
- `src/streams.mjs`: filtra `cyberlocker` y arma los objetos `streams`.

Hoy solo Doodstream esta resuelto (MP4 directo). StreamWish (JS ofuscado) y
Voe (captcha) quedan como siguientes resolvers.

## Notas

- Si PoseidonHD cambia de dominio, solo editar `BASE` en
  `src/providers/poseidonhd.mjs`.
- Los tokens de proxy viven en memoria (TTL 3 h): al reiniciar, Stremio vuelve a
  pedir `/stream/...` y se regeneran; no hay nada que caduque de forma permanente.

## Proveedores Nuvio (repack LATAM)

El addon carga como proveedores los scripts de
https://github.com/pirs02/Nuvio-Repack-Latam (82 scrapers). Cada script se ejecuta
aislado en el servidor con `module.exports.getStreams(tmdbId, "movie"|"tv", season, episode)`;
sus resultados `{name,title,url,quality,headers}` pasan por el proxy del addon
(con sus cabeceras y reescritura HLS) y se devuelven como `streams` de Stremio, asi
que el reproductor (Roku/Stroku/Tavo TV/Stremio) no necesita saber nada de Nuvio.

- El manifest del repack y los scripts se descargan de GitHub y se cachean (6 h).
- `NUVIO_PROVIDERS=cuevana,hackstore,pelishax` limita que proveedores usar.
- `NUVIO_DEADLINE_MS` (7000) y `NUVIO_CONCURRENCY` (12) controlan tiempo y paralelismo.
- Si un script falla o tarda, se ignora y siguen los demas.
- Proveedores solo para +18: hentaijk y hentaila (quitarlos con NUVIO_PROVIDERS).
- Sitios con Cloudflare pueden dar 403 desde IP de datacenter (VPS).

## Opcion A: GitHub + Render (gratis, sin tarjeta, sin PC)

GitHub solo guarda el codigo; Render ejecuta el contenedor (Dockerfile) 24/7.

1. Crear un repo vacio en GitHub y subir esta carpeta (`git init`, `git add .`, `git commit`, `git push`).
2. En render.com: New -> Web Service -> conectar el repo -> Runtime: Docker -> Plan: Free -> Create.
3. URL: `https://<nombre>.onrender.com/manifest.json`.
4. El plan free se duerme tras 15 min sin trafico (el primer request tarda ~30-60 s).
   Para evitarlo: crear un monitor gratuito (cron-job.org o UptimeRobot) que llame
   a `https://<nombre>.onrender.com/health` cada 5 minutos.

## Opcion B: GitHub + Oracle Always Free (recomendado para muchos usuarios)

En la instancia (ver seccion Oracle): `git clone <repo> && DOMAIN=miaddon.duckdns.org bash combo-addon/deploy/install.sh`.
Para actualizar: `git pull` y volver a correr el script (reconstruye la imagen).
