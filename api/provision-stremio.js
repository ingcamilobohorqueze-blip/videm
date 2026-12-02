const https = require('https');

function fetchManifestJson(url, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => {
      let b = '';
      r.on('data', c => b += c);
      r.on('end', () => {
        try { resolve(JSON.parse(b)); } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve(null); });
  });
}

module.exports = async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  try {
    const { email, password, rdToken, region, phone } = req.body || {};
    if (!email || !password || !rdToken) {
      res.status(400).json({ success: false, error: 'Se requieren email, password y rdToken' });
      return;
    }

    const isSpain = region ? region === 'es' : Boolean(phone && /^(\+?34)/.test(String(phone).trim()));
    const tokenPath = isSpain ? `es_${rdToken}` : rdToken;

    // 1. Iniciar sesión en Stremio (si la cuenta no existe todavía, auto-registrarla en Stremio Cloud)
    const callStremioApi = (endpoint, payload) => new Promise((resolve, reject) => {
      const data = JSON.stringify(payload);
      const lReq = https.request(`https://api.strem.io/api/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
      }, (lRes) => {
        let lBody = '';
        lRes.on('data', c => lBody += c);
        lRes.on('end', () => {
          try { resolve(JSON.parse(lBody)); }
          catch (e) { reject(e); }
        });
      });
      lReq.on('error', reject);
      lReq.write(data);
      lReq.end();
    });

    let authKey = null;
    const loginJson = await callStremioApi('login', { email, password });
    if (loginJson.result?.authKey) {
      authKey = loginJson.result.authKey;
    } else if (loginJson.error?.code === 2 || String(loginJson.error?.message || '').toLowerCase().includes('not found')) {
      // Auto-registrar la cuenta limpia en Stremio Cloud automáticamente
      const regJson = await callStremioApi('register', {
        type: 'Register',
        email,
        password,
        gdpr_consent: { tos: true, privacy: true, marketing: false, from: 'web' }
      });
      if (regJson.result?.authKey) {
        authKey = regJson.result.authKey;
      } else {
        throw new Error(regJson.error?.message || 'No se pudo auto-registrar la cuenta en Stremio');
      }
    } else {
      throw new Error(loginJson.error?.message || 'Login falló en Stremio');
    }

    // 2. Manifiesto Oficial VIDEM 4K Cinema (Marca Blanca con Token Dedicado y Región)
    const manifestUrl = `https://videm.tv/api/addon/${encodeURIComponent(tokenPath)}/manifest.json`;
    const videmManifest = {
      id: 'tv.videm.cinema',
      version: '1.8.0',
      name: isSpain ? 'VIDEM 4K Cinema (España)' : 'VIDEM 4K Cinema',
      description: isSpain
        ? 'Infraestructura privada VIDEM en ultra alta definición 4K Remux Dolby Atmos (Castellano, Búsqueda por Actor/Director, VOSE & Subtítulos Sincronizados)'
        : 'Infraestructura privada VIDEM en ultra alta definición 4K Remux Dolby Atmos (Audio Latino, Búsqueda por Actor/Director, Subtítulos Sincronizados & Smart TV Friendly)',
      resources: [
        'catalog',
        'stream',
        'subtitles',
        { name: 'meta', types: ['series', 'movie'], idPrefixes: ['tt'] }
      ],
      types: ['movie', 'series', 'anime'],
      idPrefixes: ['tt', 'kitsu', 'tmdb:'],
      catalogs: [
        { type: 'movie', id: 'videm-person-movies', name: '✦ VIDEM • Por Actor / Director', extra: [{ name: 'search', isRequired: true }] },
        { type: 'series', id: 'videm-person-series', name: '✦ VIDEM • Por Actor / Director', extra: [{ name: 'search', isRequired: true }] }
      ],
      background: 'https://videm.tv/assets/images/hero-home-theater.jpeg',
      logo: 'https://videm.tv/assets/icons/icon-192.png',
      behaviorHints: { configurable: false, configurationRequired: false }
    };

    // 3. AddonCollectionGet
    const existingAddons = await new Promise((resolve, reject) => {
      const p = JSON.stringify({ authKey, type: 'AddonCollectionGet' });
      const req = https.request('https://api.strem.io/api/addonCollectionGet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p) }
      }, (r) => {
        let b = '';
        r.on('data', c => b += c);
        r.on('end', () => {
          try {
            const json = JSON.parse(b);
            resolve(json.result?.addons || []);
          } catch(e) { reject(e); }
        });
      });
      req.on('error', reject);
      req.write(p);
      req.end();
    });

    // 4. Purga de addons innecesarios/conflictivos e inyección del Stack Maestro VIDEM:
    //    Cinemeta (#0 para búsqueda principal por título) -> VIDEM 4K Cinema (#1: streams + búsqueda secundaria por Actor/Director)
    const purgeIds = new Set([
      'com.stremio.torrentio.addon',
      'tv.videm.cinema',
      'org.stremio.watchhub',
      'org.stremio.pubdomainmovies'
    ]);
    const cleanAddons = existingAddons.filter(a => !purgeIds.has(a.manifest?.id) && !/halloween/i.test(a.manifest?.name || ''));
    const videmEntry = {
      transportUrl: manifestUrl,
      transportName: 'http',
      manifest: videmManifest
    };
    const cinemetaIdx = cleanAddons.findIndex(a => a.manifest?.id === 'com.linvo.cinemeta');
    if (cinemetaIdx >= 0) {
      cleanAddons.splice(cinemetaIdx + 1, 0, videmEntry);
    } else {
      cleanAddons.unshift(videmEntry);
    }

    const streamingCatalogUrl = 'https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json';
    const tmdbLang = isSpain ? 'es-ES' : 'es-MX';
    const tmdbUrl = `https://tmdb.elfhosted.com/${encodeURIComponent(JSON.stringify({ language: tmdbLang }))}/manifest.json`;

    const hasStreamingCat = cleanAddons.some(a => a.manifest?.id === 'pw.ers.netflix-catalog');
    const hasTmdb = cleanAddons.some(a => a.manifest?.id === 'tmdb-addon');

    const [streamingManifest, tmdbManifest] = await Promise.all([
      hasStreamingCat ? Promise.resolve(null) : fetchManifestJson(streamingCatalogUrl),
      hasTmdb ? Promise.resolve(null) : fetchManifestJson(tmdbUrl)
    ]);

    if (streamingManifest) {
      cleanAddons.push({ transportUrl: streamingCatalogUrl, transportName: 'http', manifest: streamingManifest });
    }
    if (tmdbManifest) {
      cleanAddons.push({ transportUrl: tmdbUrl, transportName: 'http', manifest: tmdbManifest });
    }

    // 5. AddonCollectionSet
    await new Promise((resolve, reject) => {
      const p = JSON.stringify({ authKey, type: 'AddonCollectionSet', addons: cleanAddons });
      const req = https.request('https://api.strem.io/api/addonCollectionSet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p) }
      }, (r) => {
        let b = '';
        r.on('data', c => b += c);
        r.on('end', () => resolve(b));
      });
      req.on('error', reject);
      req.write(p);
      req.end();
    });

    res.status(200).json({
      success: true,
      email,
      message: 'Torrentio RD 4K Remux aprovisionado con éxito en Stremio Cloud'
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
};
