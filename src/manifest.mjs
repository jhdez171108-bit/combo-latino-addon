export function createManifest(publicUrl) {
  return {
    id: 'com.combolatino.addon',
    version: '1.0.0',
    name: 'Combo Latino',
    description: 'Catalogo, busqueda y streams en espanol latino. Enlaces directos MP4/HLS listos para Roku (Stroku/Tavo TV) y Stremio. Sin tokens que caducan.',
    logo: `${publicUrl}/logo.png`,
    resources: ['catalog', 'meta', 'stream'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: [
      {
        type: 'movie',
        id: 'cl_trending',
        name: 'Combo Latino - Peliculas',
        extra: [{ name: 'search', isRequired: false }, { name: 'skip', isRequired: false }],
      },
      {
        type: 'series',
        id: 'cl_trending',
        name: 'Combo Latino - Series',
        extra: [{ name: 'search', isRequired: false }, { name: 'skip', isRequired: false }],
      },
    ],
    behaviorHints: { configurable: false },
  };
}
