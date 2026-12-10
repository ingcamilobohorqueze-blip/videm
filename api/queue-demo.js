const https = require('https');

const SUPABASE_URL = 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';

const DEMO_EMAIL = 'vip.8294@videm.tv';
const DEMO_PASS = 'Videm4K.8294**';
const DEMO_RD_TOKEN = '76N4SFYLKTKDADDLDIAGR6MDKCG7VQT2FMEGTQDQM3X5U2PFU6QQ';

function supabaseRequest(path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, SUPABASE_URL);
    const postData = body ? JSON.stringify(body) : null;
    const req = https.request(url, {
      method,
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
        ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {})
      }
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(data) }); }
        catch(e) { resolve({ status: res.statusCode, raw: data }); }
      });
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function getStremioAuthKey() {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASS });
    const req = https.request('https://api.strem.io/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(b);
          if (json.result?.authKey) resolve(json.result.authKey);
          else reject(new Error('Login falló en Stremio'));
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function linkStremioTvCode(code, authKey) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ authKey });
    const req = https.request(`https://link.stremio.com/api/write?code=${encodeURIComponent(code)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(b);
          if (parsed.success) resolve(parsed);
          else reject(new Error(parsed.error?.message || 'Código rechazado o expirado en TV'));
        } catch(e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

const VIDEM_MANIFEST = {
  id: 'tv.videm.cinema',
  version: '1.7.6',
  name: 'VIDEM 4K Cinema',
  description: 'Infraestructura privada VIDEM en ultra alta definición 4K Remux Dolby Atmos (Audio Latino, Subtítulos Sincronizados, Smart TV Friendly & Metadatos Actualizados)',
  resources: [
    'stream',
    'subtitles',
    { name: 'meta', types: ['series', 'movie'], idPrefixes: ['tt'] }
  ],
  types: ['movie', 'series', 'anime'],
  idPrefixes: ['tt', 'kitsu', 'tmdb:'],
  catalogs: [],
  background: 'https://videm.tv/assets/images/hero-home-theater.jpeg',
  logo: 'https://videm.tv/assets/icons/icon-192.png',
  behaviorHints: { configurable: false, configurationRequired: false }
};

function stremioApiPost(endpoint, payload) {
  return new Promise((resolve) => {
    const p = JSON.stringify(payload);
    const req = https.request(`https://api.strem.io/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p) }
    }, (r) => {
      let b = '';
      r.on('data', c => b += c);
      r.on('end', () => {
        try { resolve(JSON.parse(b)); }
        catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(6000, () => { req.destroy(); resolve(null); });
    req.write(p);
    req.end();
  });
}

// Limpieza exclusiva de historial/biblioteca para la cuenta Demo (doble candado por correo)
async function clearDemoLibrary(authKey) {
  try {
    const userRes = await stremioApiPost('getUser', { authKey });
    if (String(userRes?.result?.email || '').trim().toLowerCase() !== DEMO_EMAIL) return;
    const libRes = await stremioApiPost('datastoreGet', { authKey, collection: 'libraryItem', all: true });
    const items = Array.isArray(libRes?.result) ? libRes.result : [];
    const nowIso = new Date().toISOString();
    const toClear = items.filter(it =>
      it && it._id && (
        !it.removed || !it.temp ||
        (it.state && (it.state.timeOffset > 0 || it.state.video_id || it.state.lastWatched || it.state.timeWatched > 0 || it.state.flaggedWatched > 0))
      )
    );
    if (toClear.length === 0) return;
    const changes = toClear.map(it => ({
      ...it,
      removed: true,
      temp: true,
      _mtime: nowIso,
      state: {
        ...(it.state || {}),
        lastWatched: '',
        timeWatched: 0,
        timeOffset: 0,
        overallTimeWatched: 0,
        timesWatched: 0,
        flaggedWatched: 0,
        duration: 0,
        video_id: '',
        watched: '',
        noNotif: true
      }
    }));
    await stremioApiPost('datastorePut', { authKey, collection: 'libraryItem', changes });
  } catch (e) {
    console.warn('clearDemoLibrary warning:', e.message);
  }
}

async function purgeDemoRdDownloads() {
  try {
    const rdRes = await new Promise((resolve) => {
      https.get('https://api.real-debrid.com/rest/1.0/downloads', {
        headers: { 'Authorization': 'Bearer ' + DEMO_RD_TOKEN }
      }, (r) => {
        let d = '';
        r.on('data', c => d += c);
        r.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve([]); } });
      }).on('error', () => resolve([]));
    });
    if (Array.isArray(rdRes)) {
      for (const item of rdRes) {
        await new Promise((resolve) => {
          const dReq = https.request('https://api.real-debrid.com/rest/1.0/downloads/delete/' + item.id, {
            method: 'DELETE',
            headers: { 'Authorization': 'Bearer ' + DEMO_RD_TOKEN }
          }, resolve);
          dReq.on('error', resolve);
          dReq.end();
        });
      }
    }
  } catch (e) {}
}

const TMDB_URL = 'https://94c8cb9f702d-tmdb-addon.baby-beamup.club/manifest.json';
const STREAMCAT_URL = 'https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json';

function fetchRemoteJson(url) {
  return new Promise((resolve) => {
    const req = https.get(url, { timeout: 3500 }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        try { resolve(JSON.parse(b)); }
        catch(e) { resolve(null); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

async function ensureDemoAddons(authKey) {
  try {
    const existing = await new Promise((resolve) => {
      const p = JSON.stringify({ authKey, type: 'AddonCollectionGet' });
      const req = https.request('https://api.strem.io/api/addonCollectionGet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p) }
      }, (r) => {
        let b = '';
        r.on('data', c => b += c);
        r.on('end', () => {
          try { resolve(JSON.parse(b).result?.addons || []); }
          catch(e) { resolve([]); }
        });
      });
      req.on('error', () => resolve([]));
      req.write(p);
      req.end();
    });

    const hasVidem = existing.some(a => a.manifest?.id === 'tv.videm.cinema');
    const hasTmdb = existing.some(a => a.manifest?.id === 'tmdb-addon');
    const hasStreamCat = existing.some(a => a.manifest?.id === 'pw.ers.netflix-catalog');

    if (!hasVidem || !hasTmdb || !hasStreamCat) {
      let clean = existing.filter(a => 
        a.manifest?.id !== 'com.stremio.torrentio.addon' &&
        a.manifest?.id !== 'tv.videm.cinema' &&
        a.manifest?.id !== 'tmdb-addon' &&
        a.manifest?.id !== 'pw.ers.netflix-catalog'
      );

      clean.push({
        transportUrl: 'https://videm.tv/api/addon/manifest.json',
        transportName: 'http',
        manifest: VIDEM_MANIFEST
      });

      const tmdbM = await fetchRemoteJson(TMDB_URL);
      if (tmdbM) {
        clean.push({ transportUrl: TMDB_URL, transportName: 'http', manifest: tmdbM });
      }

      const streamM = await fetchRemoteJson(STREAMCAT_URL);
      if (streamM) {
        clean.push({ transportUrl: STREAMCAT_URL, transportName: 'http', manifest: streamM });
      }

      await new Promise((resolve) => {
        const p = JSON.stringify({ authKey, type: 'AddonCollectionSet', addons: clean });
        const req = https.request('https://api.strem.io/api/addonCollectionSet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p) }
        }, (r) => {
          let b = '';
          r.on('data', c => b += c);
          r.on('end', resolve);
        });
        req.on('error', resolve);
        req.write(p);
        req.end();
      });
    }
  } catch(e) {
    console.warn('ensureDemoAddons warning:', e.message);
  }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch(e) {}
    }
    const { phone, name, tv_code, tv_brand, duration_hours, is_vip_demo } = body || {};
    if (!phone || !tv_code) {
      res.status(400).json({ error: 'Faltan parámetros: phone y tv_code son requeridos' });
      return;
    }

    const demoHours = (is_vip_demo === true || Number(duration_hours) === 4) ? 4 : 2;
    const demoDurationMs = demoHours * 60 * 60 * 1000;

    const cleanCode = String(tv_code).trim().toUpperCase();
    const cleanPhone = String(phone).replace(/[^0-9]/g, '');

    function formatLocalTime(dateObj) {
      if (cleanPhone.startsWith('34')) {
        return dateObj.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }) + ' (hora España)';
      }
      if (cleanPhone.startsWith('1') && cleanPhone.length === 11) {
        return dateObj.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: true }) + ' ET';
      }
      return dateObj.toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: true });
    }

    // 1. Upsert Usuario en Supabase
    await supabaseRequest('/rest/v1/users', 'POST', {
      phone: cleanPhone,
      name: name || 'Cliente',
      tv_brand: tv_brand || null,
      last_interaction: new Date().toISOString()
    });

    const now = new Date();

    // 2. Verificar si este usuario ya disfrutó de una demo previa
    const userPrevRes = await supabaseRequest('/rest/v1/demo_sessions?user_phone=eq.' + cleanPhone + '&order=created_at.desc');
    const prevSessions = userPrevRes.data || [];
    const activePrev = prevSessions.find(s => s.status === 'active' && new Date(s.scheduled_end) > now);
    const pastCompleted = prevSessions.find(s => s.status === 'completed' || s.status === 'expired' || s.status === 'cut' || s.status === 'cancelled' || (s.status === 'active' && new Date(s.scheduled_end) <= now));

    if (activePrev) {
      const expHour = formatLocalTime(new Date(activePrev.scheduled_end));
      res.status(200).json({
        type: 'already_active',
        status: 'active',
        message: `Actualmente ya tienes una prueba activa vinculada a tu televisor hasta las ${expHour}. ¡Disfruta de tu contenido en 4K Remux!`,
        expiresAt: expHour,
        code: activePrev.tv_code
      });
      return;
    }

    if (pastCompleted) {
      res.status(200).json({
        type: 'already_used',
        status: 'already_used',
        message: 'Este número ya disfrutó previamente de su pase de cortesía de 2 horas. Los pases de prueba son únicos por cliente. Para continuar disfrutando de la experiencia 4K Remux sin cortes, te invitamos a activar tu membresía oficial desde $55.000 COP.',
        canUpgrade: true
      });
      return;
    }

    // 3. Verificar sesiones activas o en cola en el servidor
    const activeRes = await supabaseRequest('/rest/v1/demo_sessions?status=eq.active&scheduled_end=gt.' + now.toISOString() + '&order=scheduled_end.desc');
    const queuedRes = await supabaseRequest('/rest/v1/demo_sessions?status=eq.queued&order=scheduled_end.desc');

    const activeSessions = activeRes.data || [];
    const queuedSessions = queuedRes.data || [];

    // CASO A: Línea disponible de inmediato
    if (activeSessions.length === 0) {
      const scheduledStart = now;
      const scheduledEnd = new Date(now.getTime() + demoDurationMs); // 2h estándar o 4h DEMO VIP

      // Vincular TV en Stremio (asegurando addon VIDEM, limpiando historial Demo y purgando descargas previas en RD)
      const authKey = await getStremioAuthKey();
      await ensureDemoAddons(authKey);
      await clearDemoLibrary(authKey);
      await purgeDemoRdDownloads();
      await linkStremioTvCode(cleanCode, authKey);

      // Registrar sesión activa
      await supabaseRequest('/rest/v1/demo_sessions', 'POST', {
        user_phone: cleanPhone,
        tv_code: cleanCode,
        queue_position: 0,
        scheduled_start: scheduledStart.toISOString(),
        scheduled_end: scheduledEnd.toISOString(),
        status: 'active'
      });

      // Actualizar estado usuario
      await supabaseRequest(`/rest/v1/users?phone=eq.${cleanPhone}`, 'PATCH', {
        status: 'demo_active'
      });
      await supabaseRequest('/rest/v1/users?phone=eq.573015568904', 'PATCH', {
        status: 'demo_active'
      });

      const expHour = formatLocalTime(scheduledEnd);

      res.status(200).json({
        type: 'activated',
        status: 'active',
        durationHours: demoHours,
        isVipDemo: demoHours === 4,
        message: `¡Pantalla (${cleanCode}) vinculada con éxito! Tienes ${demoHours} horas de acceso VIP hasta las ${expHour}.`,
        expiresAt: expHour,
        code: cleanCode
      });
      return;
    }

    // CASO B: Hay una prueba en curso -> Encolar por turnos
    const lastEnd = queuedSessions.length > 0 
      ? new Date(queuedSessions[0].scheduled_end)
      : new Date(activeSessions[0].scheduled_end);

    const scheduledStart = lastEnd > now ? lastEnd : now;
    const scheduledEnd = new Date(scheduledStart.getTime() + demoDurationMs);
    const queuePosition = queuedSessions.length + 1;

    // Registrar en cola
    await supabaseRequest('/rest/v1/demo_sessions', 'POST', {
      user_phone: cleanPhone,
      tv_code: cleanCode,
      queue_position: queuePosition,
      scheduled_start: scheduledStart.toISOString(),
      scheduled_end: scheduledEnd.toISOString(),
      status: 'queued'
    });

    // Actualizar estado usuario
    await supabaseRequest(`/rest/v1/users?phone=eq.${cleanPhone}`, 'PATCH', {
      status: 'demo_queued'
    });

    const startHour = formatLocalTime(scheduledStart);
    const waitMin = Math.round((scheduledStart.getTime() - now.getTime()) / (1000 * 60));

    res.status(200).json({
      type: 'queued',
      status: 'queued',
      durationHours: demoHours,
      isVipDemo: demoHours === 4,
      queuePosition,
      startTime: startHour,
      waitMinutes: waitMin,
      message: `En este momento el servidor VIP está al 100% con otra pantalla en prueba. Tu turno es el #${queuePosition} y tu activación iniciará automáticamente a las ${startHour} (~${waitMin} min).`
    });

  } catch(err) {
    res.status(500).json({ error: err.message });
  }
};
