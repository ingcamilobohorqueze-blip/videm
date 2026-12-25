const https = require('https');
const http = require('http');

const SUPABASE_URL = 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const DEMO_RD_TOKEN = '4T5U2JWW7BQHTEVAVXOVFXQEZ3BTO4PHWLBVEFJGVEV2ZPRT7NIA';
const DEMO_PHONE = '573015568904';
const ADDON_LATAM_BASE = 'https://addonlatam.duckdns.org/FaIqffOcY0y_S5WfVLrsXq6s';

// Caché en memoria para respuesta ultra rápida (<20ms)
let cachedStatus = 'demo_active';
let lastCheckTime = 0;
const latamCache = new Map(); // Caché de 20 min para Addon Latam (evita timeouts repetidos de duckdns)
const LATAM_CACHE_TTL = 20 * 60 * 1000;
const movieMetaCache = new Map(); // Caché de 24h para año/título oficial de películas (evita infiltrados de remakes como Batman 1989 en 2022)
const MOVIE_META_CACHE_TTL = 24 * 60 * 60 * 1000;

const TMDB_API_KEY = '8265bd1679663a7ea12ac168da84d2e8';
const personSearchCache = new Map(); // Caché de 6h para búsquedas por Actor/Director
const PERSON_CACHE_TTL = 6 * 60 * 60 * 1000;
const platformCatalogCache = new Map(); // Caché de 30 min para catálogos por plataforma/género/página
const PLATFORM_CACHE_TTL = 30 * 60 * 1000;

const VIDEM_GENRES_LIST = [
  'Tendencias',
  'Mejor Calificadas ⭐',
  'Acción',
  'Comedia',
  'Terror',
  'Drama',
  'Ciencia Ficción',
  'Animación',
  'Suspenso',
  'Romance',
  'Familia',
  'Documental'
];

// 11 Plataformas globales VIDEM:
// - Las 5 principales (home: true) aparecen en Home y en Explorar
// - Las 6 especializadas (home: false) aparecen SOLO en Explorar para no saturar el Home
const VIDEM_PLATFORMS = [
  { id: 'netflix', name: 'Netflix', providers: '8', watchRegion: 'auto', home: true },
  { id: 'disney', name: 'Disney+', providers: '337', watchRegion: 'auto', home: true },
  { id: 'prime', name: 'Prime Video', providers: '119|9', watchRegion: 'auto', home: true },
  { id: 'max', name: 'Max / HBO', providers: '1899|384', watchRegion: 'auto', home: true },
  { id: 'apple', name: 'Apple TV+', providers: '350', watchRegion: 'auto', home: true },
  { id: 'paramount', name: 'Paramount+', providers: '531', watchRegion: 'auto', home: false },
  { id: 'hulu', name: 'Hulu', providers: '15', watchRegion: 'US', home: false },
  { id: 'crunchyroll', name: 'Crunchyroll', providers: '283', watchRegion: 'US', home: false },
  { id: 'peacock', name: 'Peacock', providers: '386|387', watchRegion: 'US', home: false },
  { id: 'starz', name: 'Starz / MGM+', providers: '43|34|583|636', watchRegion: 'US', home: false },
  { id: 'filmin', name: 'Filmin / SkyShowtime', providers: '63|1773', watchRegion: 'ES', home: false }
];

const VIDEM_CATALOGS = [
  {
    type: "movie",
    id: "videm-person-movies",
    name: "✦ VIDEM • Por Actor / Director",
    extra: [{ name: "search", isRequired: true }]
  },
  {
    type: "series",
    id: "videm-person-series",
    name: "✦ VIDEM • Por Actor / Director",
    extra: [{ name: "search", isRequired: true }]
  },
  ...VIDEM_PLATFORMS.flatMap(p => ([
    {
      type: "movie",
      id: `videm-plat-${p.id}`,
      name: p.name,
      extra: [
        { name: "genre", options: VIDEM_GENRES_LIST, isRequired: !p.home },
        { name: "skip" }
      ]
    },
    {
      type: "series",
      id: `videm-plat-${p.id}`,
      name: p.name,
      extra: [
        { name: "genre", options: VIDEM_GENRES_LIST, isRequired: !p.home },
        { name: "skip" }
      ]
    }
  ]))
];

const MANIFEST = {
  id: "tv.videm.cinema",
  version: "2.1.3",
  name: "VIDEM 4K Cinema",
  description: "Infraestructura privada VIDEM en ultra alta definición 4K Remux Dolby Atmos (11 Plataformas con Scroll Infinito, Audio Latino, Búsqueda por Actor/Director & Subtítulos Sincronizados)",
  resources: [
    "catalog",
    "stream",
    "subtitles",
    {
      name: "meta",
      types: ["series", "movie"],
      idPrefixes: ["tt"]
    }
  ],
  types: ["movie", "series", "anime"],
  idPrefixes: ["tt", "kitsu", "tmdb:"],
  catalogs: VIDEM_CATALOGS,
  background: "https://videm.tv/assets/images/hero-home-theater.jpeg",
  logo: "https://videm.tv/assets/icons/icon-192.png",
  behaviorHints: {
    configurable: false,
    configurationRequired: false
  }
};

// Caché de tokens VIP autorizados en Supabase (crm_clients) — 0 ms de latencia y bloqueo inmediato de tokens no autorizados o vencidos
let activeTokensCache = null;
let activeTokensLastCheck = 0;
const ACTIVE_TOKENS_TTL = 2 * 60 * 1000; // 2 minutos

async function isClientTokenAuthorized(token) {
  if (!token) return false;
  const now = Date.now();
  if (activeTokensCache && (now - activeTokensLastCheck) < ACTIVE_TOKENS_TTL) {
    return activeTokensCache.has(token);
  }
  try {
    const res = await new Promise((resolve) => {
      const url = `${SUPABASE_URL}/rest/v1/crm_clients?select=rd_token,status`;
      const req = https.get(url, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY
        }
      }, (r) => {
        let d = '';
        r.on('data', c => d += c);
        r.on('end', () => {
          try { resolve(JSON.parse(d)); } catch (e) { resolve(null); }
        });
      });
      req.on('error', () => resolve(null));
      req.setTimeout(3500, () => { req.destroy(); resolve(null); });
    });

    if (Array.isArray(res) && res.length > 0) {
      const nextSet = new Set();
      for (const row of res) {
        if (row.rd_token && /^activo$/i.test(String(row.status || '').trim())) {
          nextSet.add(String(row.rd_token).trim());
        }
      }
      activeTokensCache = nextSet;
      activeTokensLastCheck = now;
      return activeTokensCache.has(token);
    }
    // Fail-open solo si Supabase no respondió, para no afectar clientes pagos por caída temporal
    return activeTokensCache ? activeTokensCache.has(token) : true;
  } catch (e) {
    return activeTokensCache ? activeTokensCache.has(token) : true;
  }
}

async function isDemoActive() {
  const now = Date.now();
  // Validar cada 3 segundos contra Supabase para no saturar y mantener corte en tiempo real
  if (now - lastCheckTime < 3000) {
    return cachedStatus === 'demo_active';
  }

  const supabaseGet = (path) => new Promise((resolve) => {
    https.get(`${SUPABASE_URL}${path}`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY
      }
    }, (r) => {
      let d = '';
      r.on('data', c => d += c);
      r.on('end', () => {
        try { resolve(JSON.parse(d)); }
        catch (e) { resolve(null); }
      });
    }).on('error', () => resolve(null));
  });

  try {
    const [masterRows, activeSessions] = await Promise.all([
      supabaseGet(`/rest/v1/users?phone=eq.${DEMO_PHONE}&select=status`),
      supabaseGet(`/rest/v1/demo_sessions?status=eq.active&order=scheduled_end.desc&limit=1&select=scheduled_end`)
    ]);

    const masterStatus = Array.isArray(masterRows) ? (masterRows[0]?.status || 'demo_active') : cachedStatus;
    let effectiveStatus = masterStatus;

    // Corte exacto al segundo: si existe una sesión Demo 'active' cuyo cronómetro de 2h ya venció, cortar de inmediato
    if (effectiveStatus === 'demo_active' && Array.isArray(activeSessions) && activeSessions.length > 0) {
      const endTs = new Date(activeSessions[0].scheduled_end).getTime();
      if (Number.isFinite(endTs) && endTs <= now) {
        effectiveStatus = 'demo_expired';
      }
    }

    cachedStatus = effectiveStatus;
    lastCheckTime = now;
    return cachedStatus === 'demo_active';
  } catch (err) {
    return cachedStatus === 'demo_active';
  }
}

function fetchRawJson(url, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json'
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
  });
}

function queryJsonUrl(url, timeoutMs = 5500) {
  return fetchRawJson(url, timeoutMs).then(parsed =>
    parsed && Array.isArray(parsed.streams) ? parsed : { streams: [] }
  );
}

// Health-check relámpago (HEAD con seguimiento de 302) para descartar espejos confirmados como caídos (403/404/502/HTML/JSON)
// sin descartar falsamente servidores válidos que solo tardan en responder HEAD o devuelven 405 Method Not Allowed
function checkWebStreamAlive(url, timeoutMs = 2000, hops = 0) {
  return new Promise((resolve) => {
    try {
      const mod = url.startsWith('https') ? https : http;
      const req = mod.request(url, {
        method: 'HEAD',
        headers: { 'User-Agent': 'ExoPlayerLib/2.18' }
      }, (res) => {
        const code = res.statusCode || 0;
        const loc = res.headers.location;
        const ct = String(res.headers['content-type'] || '').toLowerCase();
        res.resume();

        if (code >= 300 && code < 400 && loc && hops < 2) {
          const nextUrl = loc.startsWith('http') ? loc : new URL(loc, url).href;
          return resolve(checkWebStreamAlive(nextUrl, timeoutMs, hops + 1));
        }
        // 405 = el servidor no soporta HEAD pero sí GET (no descartar)
        if (code === 405) return resolve(true);
        // Rechazar errores HTTP claros (403, 404, 410, 5xx) y páginas HTML/JSON de error
        if (code < 200 || code >= 400) return resolve(false);
        if (ct.includes('text/html') || ct.includes('application/json')) return resolve(false);
        resolve(true);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        // Si tarda más de 2.5s en responder HEAD (ej. vibuxer.com colgado detrás de /px/), descartar para no entregar enlaces muertos
        resolve(false);
      });
      req.end();
    } catch (e) {
      resolve(false);
    }
  });
}

// Filtro anti-pantalla rosada de Peerflix ("❌ Fichero borrado / Copyright"):
// Verifica con HEAD (sin seguir redirect) si Peerflix redirige a /videos/deleted_file.mp4 o error antes de mostrarlo al cliente.
const peerflixHealthCache = new Map();
const PEERFLIX_HEALTH_TTL = 30 * 60 * 1000;

function checkPeerflixNotDeleted(url, timeoutMs = 2200) {
  return new Promise((resolve) => {
    try {
      const hashMatch = String(url || '').match(/\/([a-f0-9]{40})\//i);
      const cacheKey = hashMatch ? hashMatch[1].toLowerCase() : url;
      const hit = peerflixHealthCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < PEERFLIX_HEALTH_TTL) {
        return resolve(hit.alive);
      }

      const saveAndResolve = (alive) => {
        peerflixHealthCache.set(cacheKey, { ts: Date.now(), alive });
        if (peerflixHealthCache.size > 400) {
          const firstKey = peerflixHealthCache.keys().next().value;
          peerflixHealthCache.delete(firstKey);
        }
        resolve(alive);
      };

      const req = https.request(url, {
        method: 'HEAD',
        headers: { 'User-Agent': 'ExoPlayerLib/2.18' }
      }, (res) => {
        const code = res.statusCode || 0;
        const loc = String(res.headers.location || '');
        res.resume();

        // Peerflix sirve videos propios en /videos/deleted_file.mp4, /videos/downloading.mp4, etc. cuando el archivo fue borrado o no está listo
        if (/addon\.peerflix\.mov\/videos\/|deleted_file|copyright|infring|not_found|error\.mp4|downloading\.mp4/i.test(loc)) {
          return saveAndResolve(false);
        }
        if (code >= 400) return saveAndResolve(false);
        return saveAndResolve(true);
      });
      req.on('error', () => resolve(true));
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        resolve(true);
      });
      req.end();
    } catch (e) {
      resolve(true);
    }
  });
}

// Traducir IDs "tmdb:12345" o "tmdb:12345:1:1" a su "tt..." (IMDb ID) para que Torrentio/Peerflix encuentren todos los enlaces
async function resolveImdbIdIfNeeded(type, rawId) {
  const cleanId = rawId.replace(/\.json$/i, '');
  if (!cleanId.startsWith('tmdb:')) return rawId;

  const parts = cleanId.split(':'); // ["tmdb", "12345", "1", "1"]
  const baseTmdbId = `${parts[0]}:${parts[1]}`;
  const suffix = parts.length > 2 ? `:${parts.slice(2).join(':')}` : '';

  try {
    const tmdbMetaUrl = `https://tmdb.elfhosted.com/%7B%22language%22%3A%22es-MX%22%7D/meta/${type}/${baseTmdbId}.json`;
    const data = await fetchRawJson(tmdbMetaUrl, 3500);
    const imdbId = data?.meta?.imdb_id || data?.meta?.links?.find(l => /imdb\.com\/title\/(tt\d+)/i.test(l.url || ''))?.url?.match(/(tt\d+)/i)?.[1];
    if (imdbId && imdbId.startsWith('tt')) {
      return `${imdbId}${suffix}.json`;
    }
  } catch (e) { }
  return rawId;
}

function buildCometConfigBase64(token, region = 'latam') {
  // Configuración compacta para mantener URLs de Comet cortas (<900 chars) y 100% compatibles con Stremio Android TV / Desktop
  const cometConfigObj = {
    debridService: "realdebrid",
    debridApiKey: token,
    cachedOnly: true,
    removeTrash: true
  };
  return Buffer.from(JSON.stringify(cometConfigObj)).toString('base64');
}

async function fetchMultiEngineStreams(type, rawId, rdToken, region = 'latam', isDemo = false) {
  const token = rdToken || DEMO_RD_TOKEN;
  const id = await resolveImdbIdIfNeeded(type, rawId);
  const cometB64 = buildCometConfigBase64(token, region);

  // 1. Torrentio Prioritario según región (En Demo Universal consultamos Latino + Castellano en paralelo)
  const urlTorrentioPrimary = (!isDemo && region === 'es')
    ? `https://torrentio.strem.fun/language=spanish,latino%7Cqualityfilter=cam,scr%7Cdebridoptions=nodownloadlinks%7Crealdebrid=${token}/stream/${type}/${id}`
    : `https://torrentio.strem.fun/language=latino%7Cqualityfilter=cam,scr%7Cdebridoptions=nodownloadlinks%7Crealdebrid=${token}/stream/${type}/${id}`;

  // 2. Torrentio Global / Multi-Audio / Remux 4K + respaldo hispano
  const urlTorrentioSecondary = (!isDemo && region === 'es')
    ? `https://torrentio.strem.fun/qualityfilter=cam,scr%7Cdebridoptions=nodownloadlinks%7Crealdebrid=${token}/stream/${type}/${id}`
    : `https://torrentio.strem.fun/language=spanish,latino%7Cqualityfilter=cam,scr%7Cdebridoptions=nodownloadlinks%7Crealdebrid=${token}/stream/${type}/${id}`;

  // 3. Peerflix RD: En Demo Universal o España consultamos es-419,es-ES; en LATAM VIP solo es-419
  const urlPeerflix = (isDemo || region === 'es')
    ? `https://addon.peerflix.mov/language=es-419,es-ES%7Crealdebrid=${token}/stream/${type}/${id}`
    : `https://addon.peerflix.mov/language=es-419%7Crealdebrid=${token}/stream/${type}/${id}`;

  // 4. Comet RD / DMM (Debrid Media Manager & StremThru: ideal para K-Dramas Netflix Multi-Audio y Remux Asiático)
  const urlCometDmm = `https://comet.elfhosted.com/${cometB64}/stream/${type}/${id}`;
  // 5. TorrentsDB RD (Trackers asiáticos 1lou, Knaben, ilCorSaRoNeRo, EZTV)
  const urlTorrentsDb = `https://torrentsdb.com/realdebrid=${token}/stream/${type}/${id}`;
  // 6. Addon Latam (caché 20 min + timeout de 5.0s: margen óptimo para rescatar Audio Latino sin pasar de 5s totales)
  const urlAddonLatam = `${ADDON_LATAM_BASE}/stream/${type}/${id}`;
  const queryAddonLatamCached = async () => {
    const cacheKey = `${type}:${id}`;
    const hit = latamCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < LATAM_CACHE_TTL) return hit.data;
    const data = await queryJsonUrl(urlAddonLatam, 5000);
    if (data && Array.isArray(data.streams) && data.streams.length > 0) {
      latamCache.set(cacheKey, { ts: Date.now(), data });
      if (latamCache.size > 200) {
        const firstKey = latamCache.keys().next().value;
        latamCache.delete(firstKey);
      }
    }
    return data;
  };

  // 7. Torrentio Global en paralelo (0ms de espera extra; garantiza siempre copias 4K/1080p Real-Debrid sin riesgo de timeout)
  const urlTorrentioGlobal = `https://torrentio.strem.fun/qualityfilter=cam,scr%7Cdebridoptions=nodownloadlinks%7Crealdebrid=${token}/stream/${type}/${id}`;

  // 8. Metadatos oficiales de película en paralelo (año + ventana inteligente de estrenos en cines vs Digital TMDB)
  const queryMovieMetaCached = async () => {
    if (type !== 'movie') return null;
    const cleanMovieId = id.replace(/\.json$/i, '');
    if (!cleanMovieId.startsWith('tt')) return null;
    const hit = movieMetaCache.get(cleanMovieId);
    if (hit && Date.now() - hit.ts < MOVIE_META_CACHE_TTL) return hit.data;
    const data = await fetchRawJson(`https://v3-cinemeta.strem.io/meta/movie/${cleanMovieId}.json`, 2500);
    const meta = data?.meta;
    if (meta) {
      const yearMatch = String(meta.year || meta.releaseInfo || '').match(/(19\d{2}|20[0-3]\d)/);
      const yearNum = yearMatch ? parseInt(yearMatch[1], 10) : null;
      const parsed = {
        name: String(meta.name || ''),
        year: yearNum,
        isTheatricalLocked: false,
        theatricalDate: null,
        digitalDate: null
      };

      // Ventana Inteligente de Estrenos (TMDB Release Gate):
      // Solo consultamos TMDB release_dates para películas del año actual o anterior (0ms de costo en catálogo clásico).
      // Si la película estrenó en Cines (tipo 2/3) hace < 45 días y TMDB NO reporta estreno Digital/Físico (tipo 4/5) aún,
      // se bloquean copias públicas (casi siempre CAM/SemiClean/MD/fakes) y se muestra la tarjeta "⏳ EN CINES (AVISARME)".
      // Las copias subidas manualmente en Bóveda 4K siempre tienen pase VIP.
      const currentYear = new Date().getFullYear();
      if (!yearNum || yearNum >= currentYear - 1) {
        try {
          const findRes = await fetchRawJson(`https://api.themoviedb.org/3/find/${encodeURIComponent(cleanMovieId)}?external_source=imdb_id&api_key=${TMDB_API_KEY}`, 2000);
          const tmdbMovie = findRes?.movie_results?.[0];
          if (tmdbMovie?.id) {
            const rdRes = await fetchRawJson(`https://api.themoviedb.org/3/movie/${tmdbMovie.id}/release_dates?api_key=${TMDB_API_KEY}`, 2000);
            const allDates = [];
            for (const c of (rdRes?.results || [])) {
              for (const r of (c.release_dates || [])) {
                if (r.release_date) allDates.push({ type: r.type, date: String(r.release_date).slice(0, 10) });
              }
            }
            const theatrical = allDates.filter(d => d.type === 2 || d.type === 3).map(d => d.date).sort()[0] || null;
            const digital = allDates.filter(d => d.type === 4 || d.type === 5).map(d => d.date).sort()[0] || null;
            parsed.theatricalDate = theatrical;
            parsed.digitalDate = digital;

            const nowMs = Date.now();
            const digitalReleased = digital && new Date(digital + 'T00:00:00Z').getTime() <= nowMs;
            if (!digitalReleased && theatrical) {
              const daysSinceTheatrical = (nowMs - new Date(theatrical + 'T00:00:00Z').getTime()) / (24 * 60 * 60 * 1000);
              if (daysSinceTheatrical < 60) {
                parsed.isTheatricalLocked = true;
              }
            }
          }
        } catch (e) { /* fail-open si TMDB no responde */ }
      }

      movieMetaCache.set(cleanMovieId, { ts: Date.now(), data: parsed });
      if (movieMetaCache.size > 500) {
        const firstKey = movieMetaCache.keys().next().value;
        movieMetaCache.delete(firstKey);
      }
      return parsed;
    }
    return null;
  };

  // 9. Bóveda Compartida VIDEM en Supabase (magnets validados por admin/concierge disponibles para TODOS los clientes)
  const querySharedVaultStreams = async () => {
    const cleanFull = id.replace(/\.json$/i, '');
    const parts = cleanFull.split(':');
    const baseImdb = parts[0];
    if (!baseImdb || !baseImdb.startsWith('tt')) return [];
    const reqSeason = parts[1] ? parseInt(parts[1], 10) : null;
    const reqEp = parts[2] ? parseInt(parts[2], 10) : null;

    return new Promise((resolve) => {
      const url = `${SUPABASE_URL}/rest/v1/videm_vault_magnets?imdb_id=eq.${encodeURIComponent(baseImdb)}&active=eq.true&select=*`;
      const req = https.get(url, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY
        }
      }, (r) => {
        let d = '';
        r.on('data', c => d += c);
        r.on('end', () => {
          try {
            const rows = JSON.parse(d);
            if (!Array.isArray(rows)) return resolve([]);
            const matched = rows.filter(row => {
              if (type === 'series' && reqSeason !== null) {
                if (row.season !== null && Number(row.season) !== reqSeason) return false;
                if (row.episode !== null && reqEp !== null && Number(row.episode) !== reqEp) return false;
              }
              return row.info_hash && /^[a-f0-9]{40}$/i.test(row.info_hash);
            });
            const streams = matched.map(row => {
              const hash = row.info_hash.toLowerCase();
              const fname = row.filename || `${row.title || baseImdb}.mkv`;
              const fidx = row.file_idx !== null && row.file_idx !== undefined ? row.file_idx : 'null';
              const langLabel = row.audio_region === 'latam'
                ? 'Audio Latino Dual-Lat 🇲🇽 (Bóveda VIDEM)'
                : row.audio_region === 'es'
                  ? 'Castellano España 🇪🇸 (Bóveda VIDEM)'
                  : 'Audio Original (Bóveda VIDEM)';
              return {
                name: `[RD+] VIDEM Bóveda ${row.quality || '1080p'}`,
                title: `${fname}\n${langLabel}`,
                url: `https://torrentio.strem.fun/resolve/realdebrid/${token}/${hash}/null/${fidx}/${encodeURIComponent(fname)}`,
                behaviorHints: {
                  bingeGroup: `videm-vault|${hash}`,
                  filename: fname
                }
              };
            });
            resolve(streams);
          } catch (e) { resolve([]); }
        });
      });
      req.on('error', () => resolve([]));
      req.setTimeout(1800, () => { req.destroy(); resolve([]); });
    });
  };

  const [resTPrimary, resTSecondary, resPeerflix, resComet, resTdb, resLatam, resTGlobal, movieMeta, vaultStreams] = await Promise.all([
    queryJsonUrl(urlTorrentioPrimary, 4000),
    queryJsonUrl(urlTorrentioSecondary, 4000),
    queryJsonUrl(urlPeerflix, 4000),
    queryJsonUrl(urlCometDmm, 5200),
    queryJsonUrl(urlTorrentsDb, 3800),
    (isDemo || region === 'latam') ? queryAddonLatamCached() : Promise.resolve({ streams: [] }),
    (isDemo || region === 'latam') ? queryJsonUrl(urlTorrentioGlobal, 4000) : Promise.resolve({ streams: [] }),
    queryMovieMetaCached(),
    querySharedVaultStreams()
  ]);

  // Extraer hashes confirmados en caché Real-Debrid desde Comet (cachedOnly: true)
  // CRÍTICO: Nunca devolvemos URLs crudas de comet.elfhosted.com/playback/... porque ElfHosted bloquea por IP
  // ("Opened on a different connection: Expected IP = IP de Vercel"). Usamos Comet solo como verificador de caché RD para Peerflix.
  const cometCachedHashes = new Set();
  for (const cs of (resComet.streams || [])) {
    const bgMatch = String(cs?.behaviorHints?.bingeGroup || '').match(/([a-fA-F0-9]{40})/);
    if (bgMatch) {
      cometCachedHashes.add(bgMatch[1].toLowerCase());
    }
  }

  // Enriquecer Peerflix: Peerflix etiqueta todo como "[RD download]" desde que RD quitó instantAvailability,
  // aunque el torrent esté 100% cacheado (y resuelve directo a *.download.real-debrid.com sin bloqueo de IP).
  const normalizedPeerflixStreams = (resPeerflix.streams || []).map(ps => {
    const hashMatch = String(ps?.url || '').match(/\/([a-fA-F0-9]{40})\//);
    const isCachedInComet = hashMatch && cometCachedHashes.has(hashMatch[1].toLowerCase());
    if (isCachedInComet && /\[rd\s*download\]/i.test(ps.name || '')) {
      return {
        ...ps,
        name: ps.name.replace(/\[rd\s*download\]/i, '[RD+]')
      };
    }
    return ps;
  });

  let combined = [
    ...(vaultStreams || []),
    ...(resTPrimary.streams || []),
    ...(normalizedPeerflixStreams),
    ...(resLatam.streams || []),
    ...(resTSecondary.streams || []),
    ...(resTdb.streams || []),
    ...(resTGlobal.streams || [])
  ];

  // Deduplicar enlaces equivalentes y filtrar contaminación de packs de series cuando se consulta una película
  const seenKeys = new Set();
  const uniqueStreams = [];

  for (const s of combined) {
    // Exigir URL HTTP directa en caché CDN (descartar torrents P2P crudos, enlaces IP-locked de ElfHosted Comet,
    // y [RD download] de Torrentio sin caché, pero permitir Peerflix /realdebrid/ ya que Peerflix etiqueta todos sus enlaces RD como [RD download])
    const isPeerflixRd = /addon\.peerflix\.mov\/realdebrid\//i.test(s?.url || '');
    if (!s || !s.url || /comet\.elfhosted\.com\/playback\//i.test(s.url) || (!isPeerflixRd && /\[rd\s*download\]/i.test(s.name || ''))) continue;

    // Limpiar colas HTML malformadas en enlaces directos y descartar mirrors rotos (okcdn.ru atados a IP, Rumble con audio mutilado, y proxies playnixes/vibuxer que fallan en ExoPlayer)
    s.url = String(s.url).split(/&quot;|"|'/)[0].trim();
    if (/okcdn\.ru\/.*\/srcIp\/|cdn\.rumble\.cloud|1a-1791\.com|playnixes|vibuxer|cGxheW5peGVz|dmlidXhlcg|aHR0cHM6Ly9wbGF5bml4ZXM|aHR0cHM6Ly92aWJ1eGVy/i.test(s.url)) continue;

    const fullText = `${s.name || ''} ${s.title || ''} ${s.description || ''} ${s.behaviorHints?.filename || ''}`;
    const isFromSharedVault = String(s?.behaviorHints?.bingeGroup || '').startsWith('videm-vault|');

    // VENTANA INTELIGENTE DE ESTRENOS EN CINE (45 DÍAS):
    // Si la película estrenó en cines hace < 45 días y aún no tiene estreno Digital oficial en TMDB,
    // bloqueamos fuentes públicas (evita CAMs, SemiClean, 1xbet y fakes de día 0) y dejamos solo Bóveda 4K aprobada manualmente.
    if (type === 'movie' && movieMeta?.isTheatricalLocked && !isFromSharedVault) {
      continue;
    }

    // ESCUDO ANTI-CAM, ANTI-FAKE Y ANTI-BANNERS CHINOS (v2.1):
    if (!isFromSharedVault) {
      // 1. CAMs disfrazados de 1080p (incluye HdTScr/TScr) + falsos 8K/4320p AI Upscale que traban TVs LG/Samsung
      if (/\b(hdcam|camrip|hdts|hdtscr|tscr|tsrip|telesync|telecine|dcp[\s._-]*rip|semiclean|clean[\s._-]*cam|workprint|r5|dvdscr|screener|1xbet|betwinner|melbet|linebet|4320p|8k|aiup)\b|ai[\s._-]*upscale|\bmd[\s._-]*(ddp|ac3|aac|dts|audio|ita|eng)|\b(ita|eng)[\s._-]*md\b/i.test(fullText)) {
        continue;
      }
      // 2. Fakes de día 0 (readme/readme.mkv, sample.mkv, intro.mkv) o películas HD falsas < 500 MB
      if (/(?:^|\/|\\|\s)(readme|sample|trailer|intro)\.(mkv|mp4|avi)\b/i.test(fullText)) {
        continue;
      }
      if (type === 'movie') {
        const mbMatch = fullText.match(/💾\s*([\d.]+)\s*MB\b/i);
        if (mbMatch && parseFloat(mbMatch[1]) < 500) continue;
      }
      // 3. Banners chinos/coreanos/ucranianos quemados en la imagen (CHS&SPA, xingfan.tv, caracteres CJK en archivo, HC, Ukr Dub)
      const firstLinesText = `${(s.title || s.description || '').split('\n').slice(0, 2).join(' ')} ${s.behaviorHints?.filename || ''}`;
      if (/[\u4e00-\u9fff]|chs&spa|\bchs\b|\bcht\b|xingfan|dygangs|1lou|qqhdtv|korsub|(?:\bhc\b|hardsub|burned[\s._-]*sub)|\[\s*ukr\s*dub\s*\]|\bukr[\s._-]*dub\b/i.test(firstLinesText)) {
        continue;
      }
    }

    // Si estamos consultando una película, descartar packs de series infiltrados por palabra clave (ej. "DRAGON BALL Z: Complete 1989-2019 Series" en "Red Dragon")
    if (type === 'movie' && /complete\s+\d{4}-\d{4}\s+series|dragon\s*ball\s*z|\bs\d{2}e\d{2}\b/i.test(fullText)) {
      continue;
    }
    // Si estamos consultando una película con año oficial conocido, descartar remakes/versiones de otro año (ej. Batman 1989 en 2022)
    // Excluir nuestra Bóveda Compartida VIDEM (ya validada por IMDb ID exacto) y dar tolerancia de ±2 años (ej. Cinema Paradiso 1988 vs estreno US 1990 en Cinemeta)
    if (type === 'movie' && movieMeta?.year && !isFromSharedVault) {
      const releaseHeader = `${(s.title || s.description || '').split('\n')[0] || ''} ${s.behaviorHints?.filename || ''}`;
      const yearMatches = releaseHeader.match(/\b(19\d{2}|20[0-3]\d)\b/g);
      if (yearMatches && yearMatches.length > 0) {
        const titleYears = new Set((movieMeta.name.match(/\b(19\d{2}|20[0-3]\d)\b/g) || []).map(Number));
        const candidateYears = yearMatches.map(Number).filter(y => !titleYears.has(y));
        if (candidateYears.length > 0) {
          const hasMatchingYear = candidateYears.some(y => Math.abs(y - movieMeta.year) <= 2);
          if (!hasMatchingYear) continue;
        }
      }
      // Validación de título para releases no traducidos al español (o con idiomas CZ/PL infiltrados)
      if (movieMeta.name) {
        const headerLower = releaseHeader.toLowerCase();
        const isSpanishNamed = /latino|dual[\s._-]*lat|castellano|español|mejortorrent|wolfmax|dontorrent|cinecalidad|pelisenhd|hackstore/i.test(fullText) || (s.name || '') === 'Addon Latam';
        const hasCentralEuroTag = /\b(cz|sk|pl)\b|chlapec|lektor|polski|sktorrent/i.test(headerLower);
        if (!isSpanishNamed || hasCentralEuroTag) {
          const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'del', 'los', 'las', 'una', 'con', 'por', 'para']);
          const titleTokens = movieMeta.name
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(w => w.length >= 3 && !stopWords.has(w) && !/^\d{4}$/.test(w));
          if (titleTokens.length > 0) {
            const normHeader = headerLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const matchesAnyToken = titleTokens.some(tok => normHeader.includes(tok));
            if (!matchesAnyToken) continue;
          }
        }
      }
    }
    // Descartar enlaces de aviso o "Idioma sin confirmar" de baja confianza si ya hay opciones confirmadas
    if (/acceso no es válido|acceso no autorizado|solicitar contenido/i.test(fullText)) {
      continue;
    }

    const isFromLatamWeb = (s.name || '') === 'Addon Latam';
    const hashMatch = (s.url || '').match(/\/([a-fA-F0-9]{40})(?:\/|\?|$)/);
    const effectiveHash = s._cometHash || (hashMatch ? hashMatch[1].toLowerCase() : null);
    const rawFirstLine = ((s.title || s.description || '').split('\n')[0] || '').replace(/^📄\s*/, '').trim();
    const normalizeReleaseKey = (str) => String(str || '')
      .toLowerCase()
      .replace(/\.(mkv|mp4|avi|mov|m4v|ts)$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const firstLineTitle = normalizeReleaseKey(rawFirstLine);
    const fileHint = normalizeReleaseKey(s.behaviorHints?.filename || rawFirstLine);
    const dedupKey = isFromLatamWeb
      ? s.url
      : (effectiveHash || fileHint || s.url || s.infoHash);

    if (seenKeys.has(dedupKey) || (!isFromLatamWeb && firstLineTitle.length > 12 && seenKeys.has(firstLineTitle)) || (!isFromLatamWeb && fileHint.length > 12 && seenKeys.has(fileHint))) continue;
    seenKeys.add(dedupKey);
    if (!isFromLatamWeb && firstLineTitle.length > 12) seenKeys.add(firstLineTitle);
    if (!isFromLatamWeb && fileHint.length > 12) seenKeys.add(fileHint);
    uniqueStreams.push(s);
  }

  return uniqueStreams;
}

module.exports = async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const rawUrl = req.url || '';
  let urlPath = req.query?.path || rawUrl.replace(/^\/api\/addon\/?/, '');
  urlPath = urlPath.split('?')[0];

  const sendJson = (status, payload) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    let cacheControl = 'no-cache, no-store, must-revalidate';
    if (status === 200) {
      if (urlPath.endsWith('manifest.json')) {
        cacheControl = 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600';
      } else if (urlPath.includes('catalog/')) {
        cacheControl = 'public, max-age=120, s-maxage=300, stale-while-revalidate=1800';
      } else if (urlPath.includes('subtitles/')) {
        cacheControl = 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600';
      }
    }
    res.setHeader('Cache-Control', cacheControl);
    if (res.status && res.json) return res.status(status).json(payload);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  };

  // Ruta delegada para alertas WhatsApp desde tarjeta Smart TV (mantiene <=12 Serverless Functions en Vercel Hobby)
  if (urlPath === 'notify-audio-request' || rawUrl.startsWith('/api/notify-audio-request')) {
    return require('../lib/notify-audio-request')(req, res);
  }

  // Ruta directa para servir archivos .srt sincronizados desde nuestra Bóveda VIDEM (/api/addon/vault-sub/:id.srt)
  const vaultSubMatch = urlPath.match(/^vault-sub\/([a-f0-9-]+)(?:\.srt)?$/i);
  if (vaultSubMatch) {
    const subId = vaultSubMatch[1];
    try {
      const srtRow = await new Promise((resolve) => {
        const reqSb = https.get(`${SUPABASE_URL}/rest/v1/videm_vault_subtitles?id=eq.${encodeURIComponent(subId)}&active=eq.true&select=srt_content&limit=1`, {
          headers: { 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + SUPABASE_KEY }
        }, (r) => {
          let d = ''; r.on('data', c => d += c);
          r.on('end', () => { try { const j = JSON.parse(d); resolve(Array.isArray(j) ? j[0] : null); } catch (e) { resolve(null); } });
        });
        reqSb.on('error', () => resolve(null));
        reqSb.setTimeout(3000, () => { reqSb.destroy(); resolve(null); });
      });
      if (!srtRow?.srt_content) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Subtitle not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
      });
      res.end(srtRow.srt_content);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error loading subtitle');
    }
    return;
  }

  let clientToken = req.query?.token || null;
  let region = (req.query?.region || '').toLowerCase() === 'es' ? 'es' : 'latam';
  let isDemo = false;

  // Soporte de prefijo regional explícito: "/api/addon/es/..." o "/api/addon/es_:token/..."
  if (urlPath.startsWith('es/')) {
    region = 'es';
    urlPath = urlPath.slice(3);
  }

  // Si urlPath viene con token dedicado al inicio: ":token/manifest.json" o "es_:token/stream/..."
  const tokenPrefixMatch = urlPath.match(/^([a-zA-Z0-9_-]{20,})\/(.*)/);
  if (tokenPrefixMatch) {
    let rawToken = tokenPrefixMatch[1];
    if (rawToken.startsWith('es_')) {
      region = 'es';
      rawToken = rawToken.slice(3);
    } else if (rawToken.startsWith('latam_')) {
      region = 'latam';
      rawToken = rawToken.slice(6);
    }
    clientToken = rawToken;
    urlPath = tokenPrefixMatch[2];
  }

  if (!clientToken || clientToken === 'demo' || clientToken === DEMO_RD_TOKEN || clientToken === '76N4SFYLKTKDADDLDIAGR6MDKCG7VQT2FMEGTQDQM3X5U2PFU6QQ') {
    clientToken = DEMO_RD_TOKEN;
    isDemo = true;
  }

  // 1. Manifiesto Stremio (adaptado según región)
  if (urlPath === 'manifest.json' || urlPath.endsWith('/manifest.json')) {
    if (region === 'es') {
      sendJson(200, {
        ...MANIFEST,
        name: "VIDEM 4K Cinema (España)",
        description: "Infraestructura privada VIDEM en ultra alta definición 4K Remux Dolby Atmos (Castellano, VOSE, Multi-Audio & Global)"
      });
    } else {
      sendJson(200, MANIFEST);
    }
    return;
  }

  // 1.2. Endpoint de Catálogos VIDEM:
  //   A) Catálogos por Plataforma (11 plataformas con filtro de Género + Scroll Infinito via skip)
  //   B) Búsqueda inteligente por Actor o Director (/catalog/:type/videm-person-*/search=:query.json)
  const catalogMatch = urlPath.match(/catalog\/([^\/]+)\/([^\/]+)(?:\/(.+))?/) || rawUrl.match(/catalog\/([^\/]+)\/([^\/]+)(?:\/(.+))?/);
  if (catalogMatch) {
    const type = catalogMatch[1];
    const catalogId = catalogMatch[2].replace(/\.json$/i, '');
    const extraRaw = (catalogMatch[3] || '').replace(/\.json$/i, '');
    const tmdbLang = region === 'es' ? 'es-ES' : 'es-MX';

    // A) CATÁLOGOS POR PLATAFORMA (Netflix, Disney+, Prime, Max/HBO, Apple TV+, Paramount+, Hulu, Crunchyroll, Peacock, Starz/MGM+, Filmin/SkyShowtime)
    if (catalogId.startsWith('videm-plat-')) {
      const platSlug = catalogId.replace('videm-plat-', '');
      const plat = VIDEM_PLATFORMS.find(p => p.id === platSlug);
      if (!plat) {
        sendJson(200, { metas: [] });
        return;
      }

      const genreMatch = extraRaw.match(/genre=([^&]+)/i);
      const skipMatch = extraRaw.match(/skip=(\d+)/i);
      const genreName = genreMatch ? decodeURIComponent(genreMatch[1]).trim() : (req.query?.genre || 'Tendencias');
      const skip = parseInt(skipMatch ? skipMatch[1] : (req.query?.skip || '0'), 10) || 0;
      const page = Math.floor(skip / 20) + 1;
      const watchRegion = plat.watchRegion === 'auto' ? (region === 'es' ? 'ES' : 'CO') : plat.watchRegion;

      const cacheKey = `plat:${type}:${platSlug}:${watchRegion}:${tmdbLang}:${genreName}:${page}`;
      const hit = platformCatalogCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < PLATFORM_CACHE_TTL) {
        sendJson(200, { metas: hit.metas });
        return;
      }

      try {
        const tmdbType = type === 'series' ? 'tv' : 'movie';
        const genreMapMovie = {
          'Acción': '28', 'Comedia': '35', 'Terror': '27', 'Drama': '18',
          'Ciencia Ficción': '878', 'Animación': '16', 'Suspenso': '53',
          'Romance': '10749', 'Familia': '10751', 'Documental': '99'
        };
        const genreMapSeries = {
          'Acción': '10759', 'Comedia': '35', 'Terror': '9648', 'Drama': '18',
          'Ciencia Ficción': '10765', 'Animación': '16', 'Suspenso': '80',
          'Romance': '10749', 'Familia': '10751', 'Documental': '99'
        };
        const genreId = (tmdbType === 'tv' ? genreMapSeries : genreMapMovie)[genreName] || '';
        const isTopRated = /mejor calificadas/i.test(genreName);
        const sortBy = isTopRated ? 'vote_average.desc&vote_count.gte=200' : 'popularity.desc';

        const discoverUrl = `https://api.themoviedb.org/3/discover/${tmdbType}?api_key=${TMDB_API_KEY}&language=${tmdbLang}&watch_region=${watchRegion}&with_watch_providers=${encodeURIComponent(plat.providers)}&sort_by=${sortBy}&page=${page}&include_adult=false${genreId ? `&with_genres=${genreId}` : ''}`;
        const data = await fetchRawJson(discoverUrl, 4500);
        const results = (data?.results || []).filter(item => item && item.id && item.poster_path);

        const metas = results.map(item => {
          const year = (item.release_date || item.first_air_date || '').slice(0, 4);
          return {
            id: `tmdb:${item.id}`,
            type,
            name: item.title || item.name || item.original_title || item.original_name || '',
            poster: `https://image.tmdb.org/t/p/w500${item.poster_path}`,
            ...(item.backdrop_path ? { background: `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` } : {}),
            ...(year ? { releaseInfo: year } : {}),
            ...(item.vote_average ? { imdbRating: Number(item.vote_average).toFixed(1) } : {}),
            description: item.overview || `${plat.name} • Catálogo VIP VIDEM`
          };
        });

        platformCatalogCache.set(cacheKey, { ts: Date.now(), metas });
        if (platformCatalogCache.size > 300) {
          const firstKey = platformCatalogCache.keys().next().value;
          platformCatalogCache.delete(firstKey);
        }

        sendJson(200, { metas });
      } catch (e) {
        sendJson(200, { metas: [] });
      }
      return;
    }

    // B) BÚSQUEDA POR ACTOR / DIRECTOR
    const searchMatch = extraRaw.match(/search=([^&]+)/i);
    const query = searchMatch ? decodeURIComponent(searchMatch[1]).trim() : '';

    if (!query || query.length < 3 || !catalogId.startsWith('videm-person-')) {
      sendJson(200, { metas: [] });
      return;
    }

    const cacheKey = `${type}:${tmdbLang}:${query.toLowerCase()}`;
    const cached = personSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < PERSON_CACHE_TTL) {
      sendJson(200, { metas: cached.metas });
      return;
    }

    try {
      const searchUrl = `https://api.themoviedb.org/3/search/person?query=${encodeURIComponent(query)}&language=${tmdbLang}&page=1&include_adult=false&api_key=${TMDB_API_KEY}`;
      const personRes = await fetchRawJson(searchUrl, 4000);
      const topPerson = (personRes?.results || [])[0];

      // Evitar ruido cuando el usuario busca el título de una película (ej. "Matrix") y no un actor/director real
      if (!topPerson || !topPerson.id) {
        sendJson(200, { metas: [] });
        return;
      }

      const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').trim();
      const qTokens = norm(query).split(/\s+/).filter(w => w.length >= 2);
      const pNameNorm = norm(topPerson.name);
      const tokenMatches = qTokens.filter(t => pNameNorm.includes(t)).length;
      if (tokenMatches === 0 || (qTokens.length >= 2 && tokenMatches < 1) || (topPerson.popularity || 0) < 1.5) {
        sendJson(200, { metas: [] });
        return;
      }

      const creditsUrl = `https://api.themoviedb.org/3/person/${topPerson.id}/combined_credits?language=${tmdbLang}&api_key=${TMDB_API_KEY}`;
      const creditsRes = await fetchRawJson(creditsUrl, 4500);
      const targetMediaType = type === 'series' ? 'tv' : 'movie';

      const castItems = (creditsRes?.cast || []).filter(item => {
        if (item.media_type !== targetMediaType || !item.poster_path) return false;
        const genres = item.genre_ids || [];
        // Excluir talk shows, noticias y apariciones como "Self / Himself" en entrevistas
        if (genres.includes(10767) || genres.includes(10763)) return false;
        if (/^(self|himself|herself|archive footage|uncredited)/i.test(String(item.character || '').trim())) return false;
        return true;
      });

      const crewItems = (creditsRes?.crew || []).filter(item => {
        if (item.media_type !== targetMediaType || !item.poster_path) return false;
        const job = String(item.job || '').toLowerCase();
        return job === 'director' || job === 'creator' || (topPerson.known_for_department === 'Directing' && job.includes('director'));
      });

      const seenIds = new Set();
      const merged = [];
      for (const item of [...crewItems, ...castItems]) {
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        merged.push(item);
      }

      // Ordenar por relevancia real (películas/series icónicas primero)
      merged.sort((a, b) => {
        const scoreA = (a.vote_count || 0) * 0.5 + (a.popularity || 0) * 12 + ((a.vote_average || 0) >= 7 ? 150 : 0);
        const scoreB = (b.vote_count || 0) * 0.5 + (b.popularity || 0) * 12 + ((b.vote_average || 0) >= 7 ? 150 : 0);
        return scoreB - scoreA;
      });

      const metas = merged.slice(0, 24).map(item => {
        const year = (item.release_date || item.first_air_date || '').slice(0, 4);
        const roleLabel = item.job ? `🎬 ${item.job}: ${topPerson.name}` : `⭐ ${topPerson.name}${item.character ? ` (${item.character})` : ''}`;
        return {
          id: `tmdb:${item.id}`,
          type,
          name: item.title || item.name || item.original_title || item.original_name || '',
          poster: `https://image.tmdb.org/t/p/w500${item.poster_path}`,
          ...(item.backdrop_path ? { background: `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` } : {}),
          ...(year ? { releaseInfo: year } : {}),
          ...(item.vote_average ? { imdbRating: Number(item.vote_average).toFixed(1) } : {}),
          description: `${roleLabel}\n${item.overview || ''}`.trim()
        };
      });

      personSearchCache.set(cacheKey, { ts: Date.now(), metas });
      if (personSearchCache.size > 200) {
        const firstKey = personSearchCache.keys().next().value;
        personSearchCache.delete(firstKey);
      }

      sendJson(200, { metas });
    } catch (e) {
      sendJson(200, { metas: [] });
    }
    return;
  }

  // 1.5. Endpoint de Metadatos Actualizados (/meta/:type/:id) para corregir carátulas congeladas y series antológicas (ej. Monster)
  const metaMatch = urlPath.match(/meta\/([^\/]+)\/([^\/]+)/) || rawUrl.match(/meta\/([^\/]+)\/([^\/]+)/);
  if (metaMatch) {
    const type = metaMatch[1];
    let id = metaMatch[2];
    if (!id.endsWith('.json')) id += '.json';
    const cleanId = id.replace(/\.json$/i, '');

    try {
      const cinemetaData = await fetchRawJson(`https://v3-cinemeta.strem.io/meta/${type}/${id}`, 4000);
      const meta = cinemetaData?.meta;
      if (!meta) {
        sendJson(200, { meta: {} });
        return;
      }

      // Curaduría especial para series antológicas donde cada temporada cambia de historia/protagonista (ej. Monster: tt13207736)
      if (cleanId === 'tt13207736') {
        const monsterSeasonMap = {
          1: 'T1: Jeffrey Dahmer',
          2: 'T2: Hnos. Menéndez',
          3: 'T3: Ed Gein',
          4: 'T4: Lizzie Borden'
        };
        meta.name = 'Monstruos (Antología: Dahmer • Menéndez • Ed Gein • Lizzie Borden)';
        meta.poster = 'https://image.tmdb.org/t/p/w500/fBshLiEJcjdfrU3qQBIINcePSsm.jpg';
        meta.description = 'Serie antológica de crímenes reales creada por Ryan Murphy:\n• Temporada 1: La historia de Jeffrey Dahmer (2022)\n• Temporada 2: La historia de Lyle y Erik Menéndez (2024)\n• Temporada 3: La historia de Ed Gein (2025)\n• Temporada 4: La historia de Lizzie Borden (2026)';
        if (Array.isArray(meta.videos)) {
          meta.videos = meta.videos.map(v => {
            const sLabel = monsterSeasonMap[v.season] || `Temporada ${v.season}`;
            const epTitle = v.name || v.title || `Episodio ${v.number || v.episode || ''}`;
            return {
              ...v,
              name: `[${sLabel}] ${epTitle}`,
              title: `[${sLabel}] ${epTitle}`
            };
          });
        }
      }

      sendJson(200, { meta });
    } catch (e) {
      sendJson(200, { meta: {} });
    }
    return;
  }

  // 1.8. Endpoint de Subtítulos Sincronizados (/subtitles/:type/:id/:extra?.json)
  // Prioriza coincidencia exacta por videoHash + coincidencia de fuente (BluRay vs WEB-DL) y grupo de release para evitar desfases
  const subMatch = urlPath.match(/subtitles\/([^\/]+)\/([^\/]+)(?:\/(.+))?/) || rawUrl.match(/subtitles\/([^\/]+)\/([^\/]+)(?:\/(.+))?/);
  if (subMatch) {
    const type = subMatch[1];
    let decodedSubId = subMatch[2];
    try { decodedSubId = decodeURIComponent(subMatch[2]); } catch (e) { }
    const rawSubId = decodedSubId.replace(/\.json$/i, '');
    const rawExtra = subMatch[3] ? subMatch[3].replace(/\.json$/i, '') : '';
    // Reconstruir filename aunque Vercel haya separado los parámetros & en req.query
    const extraFilename = decodeURIComponent(
      (rawExtra.match(/filename=([^&]+)/i)?.[1]) ||
      req.query?.filename ||
      ''
    ).toLowerCase();
    try {
      const resolvedId = (await resolveImdbIdIfNeeded(type, rawSubId)).replace(/\.json$/i, '');
      const hashUrl = rawExtra
        ? `https://opensubtitles-v3.strem.io/subtitles/${type}/${resolvedId}/${rawExtra}.json`
        : `https://opensubtitles-v3.strem.io/subtitles/${type}/${resolvedId}.json`;
      const baseUrl = `https://opensubtitles-v3.strem.io/subtitles/${type}/${resolvedId}.json`;

      const [resHash, resBase, vaultSubs] = await Promise.all([
        fetchRawJson(hashUrl, 4500),
        rawExtra ? fetchRawJson(baseUrl, 4500) : Promise.resolve(null),
        new Promise((resolve) => {
          const parts = resolvedId.split(':');
          const baseImdb = parts[0];
          if (!baseImdb || !baseImdb.startsWith('tt')) return resolve([]);
          const reqS = parts[1] ? parseInt(parts[1], 10) : null;
          const reqE = parts[2] ? parseInt(parts[2], 10) : null;
          const reqSb = https.get(`${SUPABASE_URL}/rest/v1/videm_vault_subtitles?imdb_id=eq.${encodeURIComponent(baseImdb)}&active=eq.true&select=id,season,episode,lang,label`, {
            headers: { 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + SUPABASE_KEY }
          }, (r) => {
            let d = ''; r.on('data', c => d += c);
            r.on('end', () => {
              try {
                const rows = JSON.parse(d);
                if (!Array.isArray(rows)) return resolve([]);
                const matched = rows.filter(row => {
                  if (type === 'series' && reqS !== null) {
                    if (row.season !== null && Number(row.season) !== reqS) return false;
                    if (row.episode !== null && reqE !== null && Number(row.episode) !== reqE) return false;
                  }
                  return Boolean(row.id);
                });
                resolve(matched.map(row => ({
                  id: `videm-vault-sub-${row.id}`,
                  url: `https://videm.tv/api/addon/vault-sub/${row.id}.srt`,
                  lang: row.lang || 'spa',
                  _isVaultSub: true
                })));
              } catch (e) { resolve([]); }
            });
          });
          reqSb.on('error', () => resolve([]));
          reqSb.setTimeout(1800, () => { reqSb.destroy(); resolve([]); });
        })
      ]);

      const hashSubUrls = new Set((resHash?.subtitles || []).map(s => s?.url).filter(Boolean));
      const combinedSubs = [
        ...(resHash?.subtitles || []),
        ...(resBase?.subtitles || [])
      ];

      // Extraer características del archivo reproducido para emparejar el subtítulo más sincronizado (evitar BluRay 23.976 vs WEB-DL 24fps)
      const videoIsBluray = /bluray|blu-ray|bdrip|brrip|remux/i.test(extraFilename);
      const videoIsWeb = /web-dl|webdl|webrip|nf\.web|amzn|dsnp|atvp/i.test(extraFilename);
      const videoIsDirectorsCut = /director'?s?[\s._-]*cut|\bdc\b|extended|unrated|redux|final[\s._-]*cut|ultimate[\s._-]*edition/i.test(extraFilename);
      const videoIsTheatrical = /theatrical/i.test(extraFilename);
      const videoRes = extraFilename.match(/(2160p|1080p|720p)/i)?.[1]?.toLowerCase() || '';
      const releaseGroupMatch = extraFilename.replace(/\.(mkv|mp4|avi)$/i, '').match(/[-.]([a-z0-9]{2,14})$/i);
      const videoGroup = releaseGroupMatch ? releaseGroupMatch[1].toLowerCase() : '';

      const scoreSubSync = (sub) => {
        let score = 0;
        const subName = `${sub.subtitleFileName || ''} ${sub.movieReleaseName || ''}`.toLowerCase();
        // 1. Coincidencia exacta por videoHash (sincronía al milisegundo)
        if (sub.m === 'h' || (rawExtra && hashSubUrls.has(sub.url) && sub.m !== 'i')) score += 200;
        // 1.5. Coincidencia de edición/corte (Director's Cut / Extended vs Theatrical — evita desfases de varios minutos)
        const subIsDirectorsCut = /director'?s?[\s._-]*cut|\bdc\b|extended|unrated|redux|final[\s._-]*cut|ultimate[\s._-]*edition/i.test(subName);
        const subIsTheatrical = /theatrical/i.test(subName);
        if (videoIsDirectorsCut && subIsDirectorsCut) score += 90;
        else if (videoIsDirectorsCut && subIsTheatrical) score -= 85;
        else if (videoIsTheatrical && subIsDirectorsCut) score -= 85;
        else if (videoIsTheatrical && subIsTheatrical) score += 60;
        // 2. Coincidencia de grupo de release (ej. QxR, SM737, YTS, RARBG, Criterion, FraMeSToR)
        if (videoGroup && videoGroup.length >= 3 && subName.includes(videoGroup)) score += 65;
        // 3. Coincidencia de fuente (BluRay vs WEB-DL) y penalización fuerte a DivX/DVDRip antiguos en videos HD/4K
        const subIsBluray = /bluray|blu-ray|bdrip|brrip|remux|criterion/i.test(subName);
        const subIsWeb = /web-dl|webdl|webrip|nf\.web|amzn|dsnp|atvp/i.test(subName);
        const subIsLegacyDvd = /divx|xvid|dvdrip|\bdvd\b|vhs/i.test(subName);
        if (videoIsBluray && subIsBluray) score += 45;
        else if (videoIsWeb && subIsWeb) score += 45;
        else if ((videoIsBluray && subIsWeb) || (videoIsWeb && subIsBluray)) score -= 25;
        if ((videoIsBluray || videoIsWeb || videoRes === '2160p' || videoRes === '1080p') && subIsLegacyDvd) score -= 90;
        // 4. Coincidencia de resolución
        if (videoRes && subName.includes(videoRes)) score += 15;
        // 5. Preferir subtítulos en Español Latino para región LATAM y Castellano para España
        if (region === 'es' && /esp|castellano|spain|es-es/i.test(subName)) score += 10;
        if (region === 'latam' && /lat|latino|es-419|mex|arg/i.test(subName)) score += 10;
        return score;
      };

      const seenSubUrls = new Set();
      const seenSubNames = new Set();
      const spanishSubs = [];
      const englishSubs = [];

      // 0. Prioridad absoluta: Si nuestra Bóveda VIDEM tiene subtítulos sincronizados para este título/episodio,
      // devolverlos EXCLUSIVAMENTE en Español (sin ruido de OpenSubtitles desfasados debajo) + 1 en Inglés de respaldo.
      const vaultSpanish = [];
      for (const vs of (vaultSubs || [])) {
        seenSubUrls.add(vs.url);
        const { _isVaultSub, ...cleanVs } = vs;
        if (cleanVs.lang === 'eng' || cleanVs.lang === 'en') {
          englishSubs.unshift(cleanVs);
        } else {
          vaultSpanish.push({ ...cleanVs, lang: 'spa' });
        }
      }

      if (vaultSpanish.length > 0) {
        sendJson(200, { subtitles: [...vaultSpanish, ...englishSubs.slice(0, 1)] });
        return;
      }

      for (const sub of combinedSubs) {
        if (!sub || !sub.url || seenSubUrls.has(sub.url)) continue;
        const rawSubName = `${sub.subtitleFileName || ''} ${sub.movieReleaseName || ''}`.trim();
        // Descartar subtítulos partidos en CD1 / CD2 (solo duran la mitad de la película y siempre desfasan)
        if (/\bcd\s*[12]\b|\bdisc\s*[12]\b|\bpart\s*[12]\b/i.test(rawSubName)) continue;
        const normNameKey = rawSubName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (normNameKey.length > 6 && seenSubNames.has(normNameKey)) continue;
        seenSubUrls.add(sub.url);
        if (normNameKey.length > 6) seenSubNames.add(normNameKey);
        const lang = String(sub.lang || '').toLowerCase();
        if (lang === 'spa' || lang === 'es' || lang === 'es-419' || lang === 'es-es' || lang.includes('spanish')) {
          spanishSubs.push({ sub: { ...sub, lang: 'spa' }, score: scoreSubSync(sub) });
        } else if (lang === 'eng' || lang === 'en') {
          englishSubs.push(sub);
        }
      }

      spanishSubs.sort((a, b) => b.score - a.score);

      // Curaduría limpia: máximo 4 subtítulos en Español (los mejor sincronizados, cero listas eternas de 12 opciones) + 1 en Inglés de respaldo
      sendJson(200, { subtitles: [...spanishSubs.slice(0, 4).map(x => x.sub), ...englishSubs.slice(0, 1)] });
    } catch (e) {
      sendJson(200, { subtitles: [] });
    }
    return;
  }

  // 2. Endpoint de Streams: /stream/:type/:id
  const streamMatch = urlPath.match(/stream\/([^\/]+)\/([^\/]+)/) || rawUrl.match(/stream\/([^\/]+)\/([^\/]+)/);

  if (streamMatch) {
    const type = streamMatch[1];
    let id = streamMatch[2];
    try { id = decodeURIComponent(streamMatch[2]); } catch (e) { }
    if (!id.endsWith('.json')) id += '.json';

    // SI ES LA CUENTA DEMO Y ESTÁ CORTADA: Retornar aviso de corte en 0.0s
    if (isDemo) {
      const active = await isDemoActive();
      if (!active) {
        const waContact = region === 'es' ? '+34 746 05 77 76' : '+57 301 556 8904';
        const waNum = region === 'es' ? '34746057776' : '573015568904';
        sendJson(200, {
          streams: [
            {
              name: "⛔ VIDEM 4K",
              title: `🔒 PASE DEMO FINALIZADO\nTu prueba de cortesía ha terminado.\n💬 Escríbenos a WhatsApp (${waContact}) para activar tu Membresía VIP 4K.`,
              externalUrl: `https://wa.me/${waNum}?text=${encodeURIComponent('Hola VIDEM, quiero activar mi Membresía VIP 4K')}`
            }
          ]
        });
        return;
      }
    } else {
      // SEGURIDAD ANTI-EVASIÓN: Validar que el token pertenece a un cliente VIP Activo en Supabase (crm_clients)
      const authorized = await isClientTokenAuthorized(clientToken);
      if (!authorized) {
        const waContact = region === 'es' ? '+34 746 05 77 76' : '+57 301 556 8904';
        const waNum = region === 'es' ? '34746057776' : '573015568904';
        sendJson(200, {
          streams: [
            {
              name: "🔒 VIDEM VIP",
              title: `⛔ MEMBRESÍA VIDEM INACTIVA O NO AUTORIZADA\nTu acceso requiere una membresía VIDEM vigente.\n💬 Escríbenos a WhatsApp (${waContact}) o renueva en videm.tv para reactivar al instante.`,
              externalUrl: `https://wa.me/${waNum}?text=${encodeURIComponent('Hola VIDEM, quiero renovar o activar mi Membresía VIP 4K')}`
            }
          ]
        });
        return;
      }
    }

    // SI ES CLIENTE VIP O DEMO ACTIVA: Resolver en Multi-Engine con perfil regional (LATAM vs ESPAÑA)
    // Detección automática de dispositivo vía User-Agent para priorizar el formato ideal (Smart TV LG/Samsung vs MiniPC/TV Box/Android TV)
    const uaHeader = String(req.headers?.['user-agent'] || '');
    const chPlatform = String(req.headers?.['sec-ch-ua-platform'] || '');
    const uaFull = `${uaHeader} ${chPlatform}`;
    const isSmartTvNative = /web0s|webos|netcast|tizen|smart-?tv|lg\s*browser|samsungbrowser|vidaa|hisense/i.test(uaFull);
    const isPowerfulDevice = !isSmartTvNative && /windows|win64|macintosh|macos|x11;\s*linux|android|aft[a-z0-9]|fire\s*tv|shield|chromecast|apple\s*tv|electron|qtwebengine/i.test(uaFull);
    const deviceProfile = isSmartTvNative ? 'smarttv' : (isPowerfulDevice ? 'powerful' : 'balanced');

    try {
      const rawStreamsAll = await fetchMultiEngineStreams(type, id, clientToken, region, isDemo);

      // Lista negra de copias defectuosas verificadas por QA VIDEM (audio desfasado de origen o archivo corrupto)
      const BLOCKED_STREAM_HASHES = new Set([
        '7cfe9961af910a4da19b97c2636d4a20e138c8c3' // tt0098635 When Harry Met Sally BEN.THE.MEN (audio Latino DTS desfasado)
      ]);
      const rawStreams = rawStreamsAll.filter(s => {
        const h = String(s.infoHash || '').toLowerCase();
        const u = String(s.url || '').toLowerCase();
        if (h && BLOCKED_STREAM_HASHES.has(h)) return false;
        for (const bh of BLOCKED_STREAM_HASHES) {
          if (u.includes(bh)) return false;
        }
        return true;
      });

      function detectLanguageAndBadge(stream) {
        const displayTitle = stream.title || stream.description || '';
        const filenameRaw = stream.behaviorHints?.filename || '';
        const streamUrl = stream.url || '';
        const text = `${stream.name || ''} ${displayTitle} ${filenameRaw}`;
        const lower = text.toLowerCase();
        const filenameLower = `${filenameRaw} ${(displayTitle.split('\n')[0] || '')}`.toLowerCase();

        // 0. Detectar idiomas extranjeros específicos, grupos rusos/asiáticos, hardsubs y enlaces web HLS dudosos
        // Si un WEB-DL global (Netflix/Prime/Disney+) trae 5+ banderas de idioma juntas, son subtítulos multi-idioma (NO audio extranjero exclusivo)
        const flagCount = (displayTitle.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu) || []).length;
        const isGlobalMultiSubWeb = flagCount >= 5;

        const hasCyrillicOrRusStudio = /[а-яА-ЯёЁ]|rutracker|rutor|softbox|dublik|gears\s*media|ideafilm|newstudio|baibako|lostfilm|hdrezka|coldfilm/i.test(text);
        const hasRussian = hasCyrillicOrRusStudio || /\brus\b/i.test(text) || (!isGlobalMultiSubWeb && displayTitle.includes('🇷🇺'));
        const hasChineseHardsub = /[\u4e00-\u9fff]|中字|chs&spa|xingfan|dygangs|1lou|qqhdtv|国英韩/i.test(text);
        const hasHardsubs = hasChineseHardsub || /(?:\bhc\b|hardsub|korsub|engsub|burned[\s._-]*sub)/i.test(lower);

        const isFromLatamWeb = (stream.name || '') === 'Addon Latam';
        const isWebHlsM3u8 = (/\.m3u8(\?|$)|vimeos\.(net|zip)\/hls/i.test(streamUrl)) && !/addonlatam\.duckdns\.org\/px\//i.test(streamUrl);
        const isUnreliableWebMirror = isFromLatamWeb && isWebHlsM3u8;
        const isLatamWebCastellanoUrl = isFromLatamWeb && /[-_.]cast[-_.]/i.test(streamUrl);

        // 1. Detección previa de idiomas extranjeros para evitar falsos positivos
        const hasFrench = /french|français|\bfr\b|\bvfi\b|\bvfq\b|\bvff\b|torrent9|vostfr|truefrench/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇫🇷'));
        const hasPolish = /polish|lektor|polski|\bpl\b|besttorrents|\bcz\b|sktorrent|-colo\b/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇵🇱'));
        const hasItalian = /italian|\bita\b|mircrew|corsarone|avvocata|\bdlmux\b|licdom/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇮🇹'));
        const hasPortuguese = /portugu|dublado|dual[\s.-]*pt|\bpt-br\b|\bpor\b|o\.grande\.mestre|bludv|comandotorrents|guyzo|ricksz/i.test(lower) || (!isGlobalMultiSubWeb && (displayTitle.includes('🇧🇷') || displayTitle.includes('🇵🇹')));
        const hasTurkish = /\bturkish\b|\btur\b/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇹🇷'));
        const hasHindi = /hindi|tamil|telugu/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇮🇳'));
        const hasGerman = /german|deutsch|\bger\b/i.test(lower) || (!isGlobalMultiSubWeb && displayTitle.includes('🇩🇪'));

        // 2. Detección estricta de Audio Español Latino vs Falsos Latinos (Solo subtítulos o Multi-Audio extranjero)
        const isLatamWebSubtitled = isFromLatamWeb && /\bsubtitulado\b/i.test(displayTitle);
        const isLatamWebUnconfirmed = isFromLatamWeb && /idioma sin confirmar/i.test(displayTitle);

        // Tags explícitos de audio latino real / confirmado (Doblaje, Dual Lat, DDP Latino, trackers especializados)
        // OJO: si el stream proviene de nuestra Bóveda Compartida VIDEM (curado manualmente por Admin), siempre se confía en su etiqueta y tiene prioridad máxima
        const isFromSharedVault = String(stream.behaviorHints?.bingeGroup || '').startsWith('videm-vault|');
        const isYtsRelease = !isFromSharedVault && (/\byts\b|yts\.mx|yify/i.test(filenameLower) || /\[yts\.mx\]/i.test(lower));
        const hasFilenameExplicitLatino = isFromSharedVault
          ? /audio latino|dual-lat|🇲🇽/i.test(displayTitle)
          : /audio[\s:._-]*lat|latino[\s:._-]*audio|dual[\s:._-]*(?:audio[\s:._-]*)?lat|multi[\s:._-]*(?:audio[\s:._-]*)?lat|doblaje[\s:._-]*lat|\blatino\b/i.test(filenameLower);
        const hasExplicitAudioLatinoTrack = !isFromLatamWeb && (!isYtsRelease || hasFilenameExplicitLatino) && (
          (isFromSharedVault && hasFilenameExplicitLatino) ||
          /audio[\s:._-]*lat|latino[\s:._-]*audio|dual[\s:._-]*(?:audio[\s:._-]*)?lat|multi[\s:._-]*(?:audio[\s:._-]*)?lat|doblaje[\s:._-]*lat|latino[\s:._-]*ddp|latino[\s:._-]*ac3|latino[\s:._-]*5\.1|latino[\s:._-]*eac3|cinecalidad|pelisenhd|hackstore|mega1080p|compucalitv|yaske|pedrop/i.test(lower) ||
          (/dual[\s:._-]*lat/i.test(lower) && !/sub/i.test(lower))
        );

        // Detección de Falso Latino: cuando el release tiene 'latino' pero solo en los subtítulos
        const isOnlySubtitledLatino = (
          /(?:sub(?:s|title|titles|titul(?:o|os|ado|ada))?(?:[\s._-]|al)*latino|latino(?:[\s._-]|al)*sub(?:s|title|titles|titul(?:o|os|ado))?|sub(?:s|title|titles)?[\s:._-]*es-?419|vose[\s._-]*latino|softsub[\s._-]*lat|sub[\s._-]*spa|\[sub[\s._-]*lat\]|\.lat\.sub|\blat[\s._-]*sub\b|lat-eng\s*sub)/i.test(lower) ||
          (lower.includes('subtitul') && lower.includes('latino') && !hasExplicitAudioLatinoTrack) ||
          (lower.includes('softsub') && lower.includes('latino') && !hasExplicitAudioLatinoTrack) ||
          lower.includes('latino.sub') ||
          lower.includes('latino-sub') ||
          isLatamWebSubtitled
        ) && !hasExplicitAudioLatinoTrack;

        const hasLatinoFlag = !isYtsRelease && (displayTitle.includes('🇲🇽') || displayTitle.includes('🇨🇴') || displayTitle.includes('🇦🇷') || displayTitle.includes('🇨🇱') || displayTitle.includes('🇵🇪') || displayTitle.includes('💃'));
        const hasExplicitLatinoWord = (!isYtsRelease || hasFilenameExplicitLatino) && /latino|audio[\s.-]*lat|dual[\s.-]*lat|es-419|es-la|latin[\s.-]*america|\blat\b|cinecalidad|pelisenhd|hackstore|latinoamerica|mega1080p/i.test(lower);
        const hasForeignAudioConflict = (hasFrench || hasItalian || hasGerman || hasPortuguese || hasRussian || hasPolish || hasHindi) && !hasFilenameExplicitLatino;

        // Solo es audio latino si NO es subtitulado, NO tiene conflicto extranjero, NO es una URL castellana disfrazada y está confirmado
        const isLatinoAny = !hasCyrillicOrRusStudio && !isOnlySubtitledLatino && !hasForeignAudioConflict && !isLatamWebCastellanoUrl && (hasExplicitAudioLatinoTrack || hasLatinoFlag || hasExplicitLatinoWord);

        const isNativeLatino = isLatinoAny && !hasRussian && !hasPolish && !hasItalian && !hasGerman && !hasFrench && !hasPortuguese;
        const isMultiTrackLatino = isLatinoAny && !isNativeLatino;

        // 3. Detección de Español de España / Castellano
        // Evitar falso positivo en Remux internacionales (ej. Criterion, CiNEPHiLES, FraMeSToR) donde Torrentio pone bandera 🇪🇸 solo por subtítulos
        const hasSpainFlag = displayTitle.includes('🇪🇸');
        const hasSpainTrackerOrTag = /castellano|\bcast\b|es-es|\bspa\b|\besp\b|\[es\]|mejortorrent|estrenosdtl|wolfmax|newpct|dontorrent|grantorrent|elitetorrent|sinsitio|zonapelis|maxitorrent|atomohd|atomixhq|pctmix|descargas2020/i.test(lower);
        const hasSpanishWordInFilename = /castellano|\bcast\b|spanish|español|\besp\b|\bspa\b|es-es|dual|multi/i.test(filenameLower);
        const isInternationalSceneRemux = /criterion|cinephiles|framestor|epsilon|bluranium|playbd|wildcat|sm737|sphd/i.test(filenameLower);
        const isLikelySubOnlySpainFlag = hasSpainFlag && !hasSpainTrackerOrTag && !hasSpanishWordInFilename && (isInternationalSceneRemux || isGlobalMultiSubWeb || /remux|uhd[\s._-]*bluray/i.test(filenameLower));

        const isOnlySubtitledCastellano = !hasFrench && !hasRussian && !hasGerman && !hasItalian && !hasPolish && (
          (/vose|sub[\s._-]*castellano|castellano[\s._-]*sub/i.test(lower) && !/dual|multi|audio[\s:._-]*castellano|doblaje[\s:._-]*castellano/i.test(lower)) ||
          isLikelySubOnlySpainFlag
        );
        const isCastellano = !hasCyrillicOrRusStudio && !hasPolish && !isLatinoAny && !isOnlySubtitledLatino && !isOnlySubtitledCastellano && (
          isLatamWebCastellanoUrl || hasSpainFlag || hasSpainTrackerOrTag || /spanish|español/i.test(lower)
        );

        // 4. Detección de Multi-Audio / MultiLang en Real-Debrid (Netflix, Amazon, Paramount+, Apple TV+ o releases MultiLang)
        const isStreamingMulti = !isFromLatamWeb && (
          (/multilang|multi[\s._-]*lang|multi[\s._-]*audio/i.test(lower)) ||
          (/nf\.web|amzn\.web|atvp\.web|dsnp\.web|pmtp\.web/i.test(lower) && (/multi|dual/i.test(lower) || displayTitle.includes('🌎')))
        ) && !isLatinoAny && !isCastellano && !hasRussian && !hasPolish && !hasItalian && !hasFrench && !hasGerman && !hasPortuguese && !hasHindi && !hasChineseHardsub;

        let langTag = '';
        let priority = 0;
        let bucket = 'other';
        let customNote = '';

        if (isUnreliableWebMirror) {
          // Enlaces HLS .m3u8 de servidores web (ej. vimeos.net): alta probabilidad de película distinta o baja calidad.
          // Nunca desplazan a Real-Debrid; solo quedan como alternativa de respaldo claramente advertida.
          langTag = '⚡ CALIDAD MEDIA (WEB)';
          priority = 60;
          bucket = 'fallback_web';
          customNote = '⚠️ Alternativa Web de Calidad Media • Usar solo si las opciones VIDEM principales no están dobladas';
        } else if (isNativeLatino) {
          if (hasExplicitAudioLatinoTrack) {
            langTag = '🇲🇽 AUDIO LATINO';
            priority = region === 'es' ? 100 : 380;
            bucket = 'latino';
            customNote = '🇲🇽 Audio en Español Latino Confirmado (Reproducción Directa)';
          } else if (isFromLatamWeb) {
            langTag = '🇲🇽 AUDIO LATINO (WEB)';
            priority = region === 'es' ? 85 : 220;
            bucket = 'latino';
            customNote = '🇲🇽 Audio en Español Latino (Servidor Web Alternativo • Calidad Media)';
          } else {
            langTag = '🇲🇽 AUDIO LATINO';
            priority = region === 'es' ? 95 : 300;
            bucket = 'latino';
            customNote = '🇲🇽 Audio en Español Latino';
          }
          if (/la\.casa\.de\.la\.pradera/i.test(lower)) {
            langTag = '🇲🇽 OTRO TÍTULO';
            priority = 20;
            bucket = 'other';
          }
        } else if (isMultiTrackLatino) {
          langTag = '🇲🇽 LATINO (MULTI-PISTA)';
          priority = region === 'es' ? 90 : 255;
          bucket = 'latino';
          customNote = '🔊 Incluye Español Latino (Si inicia en inglés, elige Español Latino en el ícono de audio)';
        } else if (isOnlySubtitledLatino) {
          langTag = '🇺🇸 ORIGINAL (SUBTITULADA LATINO)';
          priority = 160;
          bucket = 'original';
          customNote = '💬 Audio Original • Incluye Subtítulos en Español Latino';
        } else if (isOnlySubtitledCastellano) {
          langTag = '🇪🇸 VOSE (SUBTITULADA)';
          priority = region === 'es' ? 220 : 155;
          bucket = 'original';
          customNote = '💬 Versión Original con Subtítulos en Español (VOSE)';
        } else if (isCastellano) {
          langTag = (isDemo || region === 'es') ? '🇪🇸 CASTELLANO' : '⚠️ AUDIO ESPAÑA';
          priority = (isDemo || region === 'es') ? 300 : 75;
          bucket = 'spain';
          customNote = (isDemo || region === 'es')
            ? '🇪🇸 Audio en Castellano (España)'
            : '⚠️ Doblaje Español de España (Castellano Ibérico)';
          if (/the grandmaster/i.test(lower)) {
            langTag = '🇪🇸 THE GRANDMASTER (2013)';
            priority = 30;
            bucket = 'other';
          } else if (/el juego del asesino|squid game[\s.-]*the challenge|el desafio/i.test(lower)) {
            langTag = '🇪🇸 SPIN-OFF / ALT';
            priority = 25;
            bucket = 'other';
          }
        } else if (isStreamingMulti) {
          langTag = '🌎 MULTI-AUDIO (10 Gbps)';
          priority = 275; // Por encima de servidores web (WEB) para garantizar apertura instantánea al primer clic
          bucket = 'multilang';
          customNote = '🌎 Multi-Audio VIDEM 10 Gbps (Si inicia en inglés, elige Español en el ícono de Audio 🔊)';
        } else if (!hasRussian && !hasFrench && !hasPolish && !hasGerman && !hasHindi && !hasChineseHardsub) {
          bucket = 'original';
          customNote = '💬 Audio Original • Activa Subtítulos en Español en el reproductor';
          if (hasItalian) {
            langTag = '🇮🇹 ORIGINAL (SUBTITULADA)';
            priority = 135;
          } else if (displayTitle.includes('🇰🇷') || /\bkorean\b|\bkor\b|k-drama|boys[\s.-]*over[\s.-]*flowers/i.test(lower)) {
            langTag = '🇰🇷 ORIGINAL (SUBTITULADA)';
            priority = 150;
          } else if (displayTitle.includes('🇯🇵') || /\bjapanese\b|\bjpn\b/i.test(lower)) {
            langTag = '🇯🇵 ORIGINAL (SUBTITULADA)';
            priority = 150;
          } else if (displayTitle.includes('🇨🇳') || /\bchinese\b|\bchi\b/i.test(lower)) {
            langTag = '🇨🇳 ORIGINAL (SUBTITULADA)';
            priority = 150;
          } else if (hasTurkish) {
            langTag = '🇹🇷 ORIGINAL (SUBTITULADA)';
            priority = 148;
          } else if (hasPortuguese) {
            langTag = '🇧🇷 PORTUGUÉS (ORIGINAL)';
            priority = 138;
          } else {
            langTag = region === 'es' ? '🇺🇸 VOSE (SUBTITULADA)' : '🇺🇸 ORIGINAL (SUBTITULADA)';
            priority = 145;
          }
        } else {
          langTag = '🌐 OTRO IDIOMA';
          priority = 20;
          bucket = 'other';
        }

        // 5. Detección precisa de Resolución (corrigiendo falso 4K en "UHD BluRay 1080p" y tracker 'Wolfmax4k')
        const lowerClean = lower.replace(/wolfmax4k/g, '');
        let resBadge = '1080p';
        if (/2160p|uhdremux/i.test(lowerClean)) resBadge = '4K';
        else if (/1080p/i.test(lowerClean)) resBadge = '1080p';
        else if (/\b4k\b|\buhd\b/i.test(lowerClean)) resBadge = '4K';
        else if (/720p/i.test(lowerClean)) resBadge = '720p';
        else if (/480p|\bxvid\b|\bavi\b|\bsd\b/i.test(lowerClean)) resBadge = 'SD/720p';

        if (resBadge === '4K') priority += (deviceProfile === 'powerful' ? 20 : 10);
        else if (resBadge === '1080p') priority += 8;
        else if (resBadge === '720p') priority += 2;
        else priority -= 5;

        // 6. Análisis de Compatibilidad Smart TV (LG webOS / Samsung Tizen) vs Cine Puro (Remux)
        const videoSizeBytes = Number(stream.behaviorHints?.videoSize || 0);
        const isRemux = /remux/i.test(lowerClean);
        const isHeavyFile = videoSizeBytes > 32 * 1024 * 1024 * 1024; // >32 GB
        const hasDolbyVision = /\bdv\b|dovi|dolby[\s._-]*vision/i.test(lowerClean);
        const hasHdr10Fallback = /hdr10|hdr\b/i.test(lowerClean);
        const isDolbyVisionMkvOnly = hasDolbyVision && !/\.mp4\b/i.test(lowerClean) && !hasHdr10Fallback;
        const isDtsOrTrueHdOnly = /dts-hd|dts\.hd|dts:x|\bdts\b|truehd/i.test(lowerClean) && !/ddp|eac3|ac3|aac|dd5\.1|dd\+5\.1/i.test(lowerClean);
        const isAv1 = /\bav1\b|svt-av1/i.test(lowerClean);
        const isCometProxy = /comet\.elfhosted\.com\/playback\//i.test(streamUrl);
        const isDirectRdResolver = /torrentio\.strem\.fun\/resolve\/realdebrid|torrentsdb\.com|peerflix\.mov/i.test(streamUrl);
        const isWebDlOrBluray = /web-dl|webdl|bluray|blu-ray|bdremux|nf\.web|amzn\.web/i.test(lowerClean);

        const isAviLegacy = /\.avi\b|\bxvid\b|\bdivx\b/i.test(lowerClean);
        const isSmartTvFriendly = !isRemux && !isHeavyFile && !isDtsOrTrueHdOnly && !isDolbyVisionMkvOnly && !isAv1 && !isAviLegacy && !hasHardsubs && !isWebHlsM3u8;
        const isCompatLight = (resBadge === '1080p' || resBadge === '720p' || resBadge === 'SD/720p') && isSmartTvFriendly && (!videoSizeBytes || videoSizeBytes <= 8 * 1024 * 1024 * 1024);

        if (deviceProfile === 'smarttv') {
          if (isSmartTvFriendly) priority += 26;
          if (isCompatLight) priority += 12;
          if (isRemux || isHeavyFile) priority -= 25;
          if (isDtsOrTrueHdOnly) priority -= 25;
          if (isDolbyVisionMkvOnly) priority -= 20;
          if (isAv1) priority -= 28;
        } else if (deviceProfile === 'powerful') {
          // MiniPC / TV Box / Android TV / Apple TV: reproducen 4K Remux, DTS-HD, TrueHD y Atmos sin límite
          if (isSmartTvFriendly) priority += 6;
          if (isRemux && resBadge === '4K') priority += 12;
        } else {
          if (isSmartTvFriendly) priority += 18;
          if (isDtsOrTrueHdOnly) priority -= 12;
          if (isDolbyVisionMkvOnly) priority -= 10;
          if (isAv1) priority -= 18;
        }
        if (isDirectRdResolver) priority += 12;
        if (isCometProxy) priority -= 50; // Nunca preferir proxy IP-locked de Comet
        if (isWebDlOrBluray) priority += 4;
        if (hasHardsubs) {
          priority -= 85;
          customNote = `${customNote ? customNote + ' • ' : ''}⚠️ Puede incluir subtítulos incrustados en el video`;
        }

        const hasAtmosOrLossless = /atmos|truehd|dts-hd|dts:x|flac/i.test(lowerClean);
        const hasSurround51 = /ddp\s*5\.1|dd\+\s*5\.1|eac3\s*5\.1|ac3\s*5\.1|\b5\.1\b|\b7\.1\b/i.test(lowerClean);
        let audioBadge = '';

        if (hasAtmosOrLossless) {
          priority += (deviceProfile === 'powerful' ? 10 : 2);
          audioBadge = ' • ATMOS';
        } else if (hasSurround51) {
          priority += 4;
          audioBadge = ' • 5.1';
        }

        const isInstantCached = /\[rd\+\]|\[rd⚡\]/i.test(stream.name || '');
        if (isInstantCached) priority += 15;
        if (isFromSharedVault) priority += 120; // Curaduría manual del Admin en Bóveda VIDEM siempre prevalece sobre scrapers públicos
        if (/addon\.peerflix\.mov/i.test(streamUrl)) priority -= 12; // Peerflix no verifica DMCA en RD (evitar pantalla "Fichero borrado")
        if (isFromLatamWeb) {
          // Priorizar MP4/MKV directos estables (workers.dev, cdn.vids.st, vidcache.net, sendvid) sobre proxies /px/ (vibuxer/StreamWish)
          if (/workers\.dev|cdn\.vids\.st|vidcache\.net|sendvid\.com/i.test(streamUrl)) priority += 35;
          else if (/addonlatam\.duckdns\.org\/px\/|pluto\.tv/i.test(streamUrl)) priority += 12;
        }
        if (isLatamWebUnconfirmed) priority -= 25;

        // Añadir indicador transparente cuando el archivo es Remux/exigente, redirect web externo o alta compatibilidad
        const isLatamWebRedirect = isFromLatamWeb && /addonlatam\.duckdns\.org\/(redirect|px)\//i.test(streamUrl);
        let compatTag = '';
        if (isRemux || isDtsOrTrueHdOnly || isHeavyFile) {
          compatTag = ' • CINE PURO';
          customNote = `${customNote ? customNote + '\n' : ''}💎 Alto Bitrate / Remux (Ideal para Fire TV 4K, TV Box, Apple TV o PC; en Smart TVs LG/Samsung prueba la opción Calidad Media si no abre)`;
        } else if (isAv1) {
          customNote = `${customNote ? customNote + '\n' : ''}ℹ️ Códec AV1 (Requiere TV moderno o TV Box/PC)`;
        } else if (isLatamWebRedirect) {
          if (deviceProfile === 'smarttv') priority -= 35;
          compatTag = ' • TV BOX / PC';
          customNote = `${customNote ? customNote + '\n' : ''}ℹ️ Servidor Web Alternativo (Ideal para Fire TV / TV Box / PC; si tu Smart TV LG/Samsung muestra Format Error, usa la Opción #1 VIDEM 10 Gbps)`;
        } else if (isCompatLight && bucket !== 'fallback_web') {
          compatTag = ' • COMPATIBLE';
        }

        const lines = displayTitle.split('\n').map(l => l.trim()).filter(Boolean);
        const cleanFirstLine = isFromLatamWeb
          ? `${lines[1] || lines[0] || ''} (${lines[0] || 'Servidor Web'})`
          : (lines[0] || '').replace(/^📄\s*/, '').trim();
        const enhancedTitle = customNote
          ? `${customNote}\n🎬 ${cleanFirstLine}`
          : displayTitle;

        return {
          ...stream,
          name: `✦ VIDEM ${resBadge} • ${langTag}${audioBadge}${compatTag}`,
          title: enhancedTitle,
          _priority: priority,
          _bucket: bucket,
          _res: resBadge,
          _smartTvFriendly: isSmartTvFriendly,
          _compatLight: isCompatLight,
          _isRemuxOrHeavy: isRemux || isHeavyFile || isDtsOrTrueHdOnly,
          _isAviLegacy: isAviLegacy
        };
      }

      const scoredStreams = rawStreams
        .map(detectLanguageAndBadge)
        .filter(s => s._bucket !== 'other')
        .sort((a, b) => b._priority - a._priority);

      // =========================================================================
      // CURADURÍA CONCIERGE VIP: Máximo 5 opciones balanceadas (Smart TV + Cine Puro + Calidad Media)
      // =========================================================================
      const latinoList = scoredStreams.filter(s => s._bucket === 'latino');
      const multiLangList = scoredStreams.filter(s => s._bucket === 'multilang');
      const spainList = scoredStreams.filter(s => s._bucket === 'spain');
      const originalList = scoredStreams.filter(s => s._bucket === 'original');
      const fallbackWebList = scoredStreams.filter(s => s._bucket === 'fallback_web');

      // Seleccionar balance óptimo:
      // 1) Mejor opción Smart TV Friendly (4K o 1080p limpio para LG/Samsung)
      // 2) Alternativa Calidad Media / Alta Compatibilidad (1080p/720p ligero con disclaimer)
      // 3) Opción 4K Remux / Cine Puro si existe (para Fire TV / TV Box / PC)
      function pickDiverseResolutions(list, maxCount) {
        if (list.length <= maxCount) return list;
        const picked = [];
        const best4k = list.find(s => s._res === '4K');
        const bestSmartTv = list.find(s => s._smartTvFriendly);
        const bestCompatLight = list.find(s => s._compatLight && s !== bestSmartTv && s !== best4k);

        if (deviceProfile === 'powerful') {
          // MiniPC / TV Box / Android TV / Apple TV: #1 Máxima calidad 4K / Cine Puro, #2 Smart TV, #3 Calidad Media
          if (best4k) picked.push(best4k);
          if (bestSmartTv && !picked.includes(bestSmartTv) && picked.length < maxCount) picked.push(bestSmartTv);
          if (bestCompatLight && !picked.includes(bestCompatLight) && picked.length < maxCount) picked.push(bestCompatLight);
        } else {
          // Smart TV LG/Samsung o perfil balanceado: #1 Máxima compatibilidad Smart TV, #2 Calidad Media, #3 4K
          if (bestSmartTv) picked.push(bestSmartTv);
          if (bestCompatLight && !picked.includes(bestCompatLight) && picked.length < maxCount) picked.push(bestCompatLight);
          if (best4k && !picked.includes(best4k) && picked.length < maxCount) picked.push(best4k);
        }

        for (const item of list) {
          if (picked.length >= maxCount) break;
          if (!picked.includes(item)) picked.push(item);
        }
        return picked;
      }

      let curated = [];
      if (isDemo) {
        // MODO DEMO UNIVERSAL: 2 Audio Latino + 2 Castellano (España) + 1 Original Subtitulada
        // Sirve automáticamente para clientes latinos (CO/US/ES) y españoles sin cambiar la configuración de la Demo
        const debridLatino = latinoList.filter(s => (s.name || '').indexOf('(WEB)') === -1);
        const webLatinoRaw = latinoList.filter(s => (s.name || '').indexOf('(WEB)') !== -1);
        const nonPeerflixDebrid = debridLatino.filter(s => !/addon\.peerflix\.mov/i.test(s.url || ''));
        const peerflixDebrid = debridLatino.filter(s => /addon\.peerflix\.mov/i.test(s.url || ''));

        let webLatino = webLatinoRaw;
        if (nonPeerflixDebrid.length === 0 && webLatinoRaw.length > 0) {
          const toProbe = webLatinoRaw.slice(0, 6);
          const probeResults = await Promise.all(toProbe.map(s => checkWebStreamAlive(s.url, 2500)));
          const aliveWeb = toProbe.filter((_, idx) => probeResults[idx]);
          webLatino = aliveWeb.length > 0 ? aliveWeb : [];
        }

        const pickedLatino = nonPeerflixDebrid.length > 0
          ? [...pickDiverseResolutions(nonPeerflixDebrid, 2)]
          : (peerflixDebrid.length > 0
            ? [...peerflixDebrid.slice(0, 1), ...webLatino.slice(0, 1)]
            : [...webLatino.slice(0, 2)]);
        const pickedSpain = pickDiverseResolutions(spainList, 2);
        const origSlots = Math.max(1, 5 - pickedLatino.length - pickedSpain.length);
        const pickedOrig = pickDiverseResolutions(originalList, origSlots);

        curated = [...pickedLatino, ...pickedSpain, ...pickedOrig];
      } else if (region === 'es') {
        // Perfil España: Hasta 3 en Castellano + 2 en VOSE Original
        curated = [
          ...pickDiverseResolutions(spainList, 3),
          ...pickDiverseResolutions(originalList, 2),
          ...(spainList.length === 0 ? latinoList.slice(0, 1) : [])
        ];
      } else {
        // Perfil Latinoamérica:
        // Si hay Español Latino verificado (Debrid o MKV directo): Hasta 3 en Latino + 2 en Original
        // Si NO hay Latino verificado: 3 en Original (Smart TV + Calidad Media + 4K) + máximo 1 en Castellano advertido + máximo 1 fallback web si existe
        if (latinoList.length > 0 || multiLangList.length > 0) {
          // Separar Debrid confiable (Torrentio/Comet) vs Peerflix (DMCA) vs MultiLang Real-Debrid vs Web Latino (Addon Latam)
          const debridLatino = latinoList.filter(s => (s.name || '').indexOf('(WEB)') === -1);
          const webLatinoRaw = latinoList.filter(s => (s.name || '').indexOf('(WEB)') !== -1);
          const nonPeerflixDebrid = debridLatino.filter(s => !/addon\.peerflix\.mov/i.test(s.url || ''));
          const peerflixDebrid = debridLatino.filter(s => /addon\.peerflix\.mov/i.test(s.url || ''));

          // Validar en paralelo (max 2.5s) los primeros 8 espejos Web Latino siguiendo 302 para descartar 403/404/502/HTML antes de llegar al TV
          let webLatino = webLatinoRaw;
          if (nonPeerflixDebrid.length === 0 && webLatinoRaw.length > 0) {
            const toProbe = webLatinoRaw.slice(0, 8);
            const probeResults = await Promise.all(toProbe.map(s => checkWebStreamAlive(s.url, 2500)));
            const aliveWeb = toProbe.filter((_, idx) => probeResults[idx]);
            webLatino = aliveWeb.length > 0 ? aliveWeb : [];
          }

          if (nonPeerflixDebrid.length > 0) {
            curated = [
              ...pickDiverseResolutions(nonPeerflixDebrid, 2),
              ...multiLangList.slice(0, 1),
              ...peerflixDebrid.slice(0, 1),
              ...pickDiverseResolutions(originalList, 2)
            ].slice(0, 5);
          } else if (multiLangList.length > 0) {
            // MultiLang Real-Debrid (10 Gbps) SIEMPRE en #1 (cero fallos al primer clic), seguido de respaldo Latino Web vivo y Original
            curated = [
              ...pickDiverseResolutions(multiLangList, 2),
              ...webLatino.slice(0, 1),
              ...pickDiverseResolutions(originalList, 2)
            ].slice(0, 5);
          } else if (peerflixDebrid.length > 0) {
            // Limitar Peerflix a 1 opción y garantizar SIEMPRE respaldo Latino Web VIVO (sin 403) + Original Real-Debrid + Bóveda/Castellano si no hay Original
            curated = [
              ...peerflixDebrid.slice(0, 1),
              ...webLatino.slice(0, 1),
              ...pickDiverseResolutions(originalList, 3),
              ...(originalList.length === 0 ? spainList.slice(0, 1) : [])
            ];
          } else {
            // Solo hay Audio Latino en servidores web gratuitos (pueden cortarse a mitad de capítulo):
            // #1 Real-Debrid 10 Gbps (cero cortes garantizado) + #2 Audio Latino (Web Alterno) + #3 Real-Debrid + #4 segundo Web + #5 Audio España Real-Debrid
            curated = [
              ...pickDiverseResolutions(originalList, 1),
              ...webLatino.slice(0, 1),
              ...pickDiverseResolutions(originalList, 2).slice(1),
              ...webLatino.slice(1, 2),
              ...spainList.slice(0, 1)
            ].slice(0, 5);
          }
        } else {
          curated = [
            ...pickDiverseResolutions(originalList, 3),
            ...spainList.slice(0, 1)
          ];
        }
      }

      // Si existe al menos una copia moderna (.mkv/.mp4), remover automáticamente archivos legacy .avi/XviD/DivX que dan "Video is not supported"
      if (curated.some(s => !s._isAviLegacy)) {
        curated = curated.filter(s => !s._isAviLegacy);
      }

      // Filtro anti-pantalla "Fichero borrado / Copyright": validar en paralelo cualquier enlace de Peerflix antes de enviarlo al TV
      const peerflixCandidates = curated.filter(s => /addon\.peerflix\.mov/i.test(s.url || ''));
      if (peerflixCandidates.length > 0) {
        const pfResults = await Promise.all(peerflixCandidates.map(s => checkPeerflixNotDeleted(s.url, 2200)));
        const deadPfUrls = new Set(peerflixCandidates.filter((_, idx) => !pfResults[idx]).map(s => s.url));
        if (deadPfUrls.size > 0) {
          curated = curated.filter(s => !deadPfUrls.has(s.url));
          // Red de seguridad: si el descarte de Peerflix dejó curated vacío pero existen copias válidas (ej. Bóveda 4K / Castellano / Original), rescatarlas
          if (curated.length === 0) {
            curated = scoredStreams.filter(s => !deadPfUrls.has(s.url)).slice(0, 3);
          }
        }
      }

      // Etiquetar explícitamente la opción de Calidad Media / Alta Compatibilidad cuando convive con opciones 4K/Remux
      const hasHeavyOption = curated.some(s => s._isRemuxOrHeavy || s._res === '4K');
      if (hasHeavyOption) {
        const compatOption = curated.find(s => s._compatLight && !s._isRemuxOrHeavy && s._res !== '4K');
        if (compatOption && !/CALIDAD MEDIA/i.test(compatOption.title || '')) {
          compatOption.title = `⚡ Calidad Media / Alta Compatibilidad (Recomendada para Smart TVs LG/Samsung o Wi-Fi estable)\n${compatOption.title}`;
        }
      }

      // Si aún no hay copias verificadas en HD/4K (este aviso desaparece automáticamente en cuanto exista al menos 1 opción verificada)
      // Al presionar esta tarjeta, activa el Radar de Estrenos VIDEM y avisa al cliente por WhatsApp el mismo día que salga en 1080p/4K oficial.
      if (curated.length === 0) {
        const cleanEmptyId = String(id || '').replace(/\.json$/i, '');
        const baseEmptyImdb = cleanEmptyId.split(':')[0];
        const emptyTitle = movieMetaCache.get(baseEmptyImdb)?.data?.name || cleanEmptyId;
        const radarUrl = isDemo
          ? 'https://videm.tv/assets/concierge-confirmacion-1080p.mp4'
          : `https://videm.tv/api/notify-audio-request?id=${encodeURIComponent(cleanEmptyId)}&type=${encodeURIComponent(type)}&token=${encodeURIComponent(clientToken)}&title=${encodeURIComponent(emptyTitle)}&reason=watching_release`;
        sendJson(200, {
          streams: [
            {
              name: "⏳ VIDEM • EN CINES (AVISARME)",
              title: isDemo
                ? "🎬 ESTADO: ESTRENO EN CINES (SIN COPIA DIGITAL 4K AÚN)\nEn VIDEM bloqueamos grabaciones de cámara (CAM) para proteger tu experiencia 4K.\n✨ Activa tu Membresía VIP para recibir alertas automáticas el día del estreno digital."
                : "🎬 ESTADO: ESTRENO EN CINES (SIN COPIA DIGITAL 4K AÚN)\nBloqueamos grabaciones de cámara (CAM) para proteger tu calidad 4K.\n📡 Presiona aquí para activar el Radar VIDEM: te avisaremos por WhatsApp el mismo día que salga en 1080p/4K oficial.",
              url: radarUrl
            }
          ]
        });
        return;
      }

      // =========================================================================
      // CONCIERGE VIDEM v2.0: 3 Fichas finales obligatorias (Video, Audio, Subtítulos)
      // Al presionar cualquiera, el cliente recibe confirmación automática por WhatsApp,
      // se crea un Ticket en Bóveda 4K y se le avisa automáticamente cuando queda resuelto.
      // =========================================================================
      const cleanReqId = String(id || '').replace(/\.json$/i, '');
      const baseImdbId = cleanReqId.split(':')[0];
      const cachedMetaName = movieMetaCache.get(baseImdbId)?.data?.name || '';
      const fallbackTitle = (curated[0]?.title || '').split('\n').pop()?.replace(/^🎬\s*/, '').slice(0, 80) || cleanReqId;
      const alertTitle = cachedMetaName || fallbackTitle;

      if (!isDemo) {
        const baseNotify = `https://videm.tv/api/notify-audio-request?id=${encodeURIComponent(cleanReqId)}&type=${encodeURIComponent(type)}&token=${encodeURIComponent(clientToken)}&title=${encodeURIComponent(alertTitle)}`;
        const audioCardName = region === 'es' ? '🎙️ VIDEM • SOLICITAR CASTELLANO' : '🎙️ VIDEM • SOLICITAR AUDIO LATINO';
        const audioCardReason = region === 'es' ? 'audio_es' : 'audio_latino';
        const audioCardLabel = region === 'es' ? 'Castellano (España)' : 'Español Latino';

        curated.push(
          {
            name: '🛠️ VIDEM • AJUSTAR VIDEO',
            title: 'ℹ️ ¿EL VIDEO NO ABRE O MUESTRA ERROR EN TU TV?\nPresiona aquí para reportar el formato automáticamente.\n💬 Te confirmaremos por WhatsApp y te avisaremos en cuanto quede optimizado.',
            url: `${baseNotify}&reason=video`
          },
          {
            name: audioCardName,
            title: `ℹ️ ¿NO ENCUENTRAS AUDIO EN ${audioCardLabel.toUpperCase()}?\nPresiona aquí para solicitar la pista en ${audioCardLabel}.\n💬 Te avisaremos por WhatsApp automáticamente apenas quede disponible.`,
            url: `${baseNotify}&reason=${audioCardReason}`
          },
          {
            name: '💬 VIDEM • AJUSTAR SUBTÍTULOS',
            title: 'ℹ️ ¿FALTAN SUBTÍTULOS O ESTÁN DESFASADOS?\nPresiona aquí para solicitar subtítulos en Español sincronizados.\n💬 Te avisaremos por WhatsApp en cuanto queden listos en tu televisor.',
            url: `${baseNotify}&reason=subtitles`
          }
        );
      }

      // Filtro Marca Blanca 100% VIDEM: jamás exponer "Real-Debrid", "RD+", "Torrentio", "Peerflix", "Comet" ni "Addon Latam" al cliente
      const sanitizeWhiteLabel = (str) => String(str || '')
        .replace(/real[\s._-]*debrid/gi, 'VIDEM 10 Gbps')
        .replace(/\[rd[+⚡\s]*\]/gi, '')
        .replace(/\b(torrentio|peerflix|torrentsdb|addon\s*latam|debrid)\b/gi, 'VIDEM')
        .replace(/\s{2,}/g, ' ')
        .trim();

      const brandedStreams = curated.map(({ _priority, _bucket, _res, _smartTvFriendly, _compatLight, _isRemuxOrHeavy, _isAviLegacy, _cometHash, description, ...s }) => ({
        ...s,
        name: sanitizeWhiteLabel(s.name),
        title: sanitizeWhiteLabel(s.title)
      }));

      sendJson(200, { streams: brandedStreams });
    } catch (err) {
      sendJson(200, { streams: [] });
    }
    return;
  }

  // Ruta por defecto si entra al root del addon
  sendJson(200, MANIFEST);
};

module.exports.MANIFEST = MANIFEST;
module.exports.VIDEM_CATALOGS = VIDEM_CATALOGS;
