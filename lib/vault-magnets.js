const https = require('https');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const TOKEN_SECRET = process.env.VIDEM_ADMIN_SECRET || 'videm_levanna_rbac_hmac_2026_secret_key';
// Cuenta maestra RD de Camilo para cachear torrents en la nube de Real-Debrid en 1 clic
const MASTER_RD_TOKEN = process.env.VIDEM_MASTER_RD_TOKEN || '5UUJR2B4K3EMRUUHAG3YCF2WCBYMTFUGFYUF7V4ZDCRV2CIYA3DQ';
const EVOLUTION_API_URL = 'https://evolution-api-production-8353.up.railway.app';
const EVOLUTION_API_KEY = 'levanna-wa-key-2024';

function sendClientWhatsApp(phone, text) {
  return new Promise((resolve) => {
    const cleanPhone = String(phone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 8) return resolve({ ok: false, skipped: true });
    const instance = cleanPhone.startsWith('34') ? 'VidemEsp' : 'VidemProd';
    const payload = JSON.stringify({ number: cleanPhone, text });
    const req = https.request(`${EVOLUTION_API_URL}/message/sendText/${instance}`, {
      method: 'POST',
      timeout: 7500,
      headers: {
        'apikey': EVOLUTION_API_KEY,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300 }));
    });
    req.on('error', () => resolve({ ok: false }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false }); });
    req.write(payload);
    req.end();
  });
}

async function resolveMatchingTicketsAndNotify({ imdbId, mediaType, season, episode, title, solvedType }) {
  try {
    const tRes = await sbRequest(`/rest/v1/videm_concierge_tickets?imdb_id=eq.${encodeURIComponent(imdbId)}&status=eq.open&select=*`, 'GET');
    if (tRes.status !== 200 || !Array.isArray(tRes.data) || tRes.data.length === 0) return 0;

    const matched = tRes.data.filter(t => {
      if (solvedType === 'subtitles' && t.reason !== 'subtitles') return false;
      if (solvedType === 'magnet' && t.reason === 'subtitles') return false;
      if (mediaType !== 'movie' && season !== null && season !== undefined) {
        if (t.season !== null && Number(t.season) !== Number(season)) return false;
        if (episode !== null && episode !== undefined && t.episode !== null && Number(t.episode) !== Number(episode)) return false;
      }
      return true;
    });
    if (matched.length === 0) return 0;

    const notifiedPhones = new Set();
    let notifiedCount = 0;
    const nowIso = new Date().toISOString();

    await Promise.all(matched.map(async (t) => {
      await sbRequest(`/rest/v1/videm_concierge_tickets?id=eq.${encodeURIComponent(t.id)}`, 'PATCH', {
        status: 'resolved',
        resolved_at: nowIso
      });
      const phone = String(t.client_phone || '').replace(/[^0-9]/g, '');
      if (phone.length >= 8 && !notifiedPhones.has(phone)) {
        notifiedPhones.add(phone);
        const epTag = t.season && t.episode ? ` (T${t.season}E${t.episode})` : (t.season ? ` (Temporada ${t.season})` : '');
        const actionHint = solvedType === 'subtitles'
          ? '3️⃣ Abre el ícono de subtítulos *CC* y selecciona el primer *Español — VIDEM 4K Cinema*.'
          : '3️⃣ Selecciona la *Opción #1* en la parte superior.';
        const msg = [
          '✦ *¡Tu solicitud VIDEM 4K ya está lista!* 🎬🍿',
          '',
          `Ya optimizamos *"${title || t.title}"${epTag}* en nuestra nube privada de alta velocidad.`,
          '',
          '📺 *Cómo verlo ahora mismo en tu televisor:*',
          '1️⃣ Si tenías la ficha abierta, pulsa *Atrás* para salir.',
          '2️⃣ Vuelve a entrar al título (espera 2 segundos).',
          actionHint,
          '',
          '¡Que disfrutes la función! 🍿'
        ].join('\n');
        const wa = await sendClientWhatsApp(phone, msg);
        if (wa.ok) notifiedCount++;
      }
    }));

    return notifiedCount;
  } catch (e) {
    return 0;
  }
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && parsed.exp < Date.now()) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

function base32ToHex(b32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of b32.toUpperCase().replace(/=+$/, '')) {
    const val = alphabet.indexOf(ch);
    if (val === -1) return null;
    bits += val.toString(2).padStart(5, '0');
  }
  let hex = '';
  for (let i = 0; i + 4 <= bits.length; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex.length === 40 ? hex.toLowerCase() : null;
}

function extractInfoHash(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  // Magnet link con hash hex de 40 chars
  const hexMatch = raw.match(/btih:([a-f0-9]{40})/i) || raw.match(/\b([a-f0-9]{40})\b/i);
  if (hexMatch) return hexMatch[1].toLowerCase();
  // Magnet link con hash base32 de 32 chars
  const b32Match = raw.match(/btih:([A-Z2-7]{32})\b/i);
  if (b32Match) return base32ToHex(b32Match[1]);
  return null;
}

function extractImdbId(input) {
  const m = String(input || '').trim().match(/(tt\d{5,10})/i);
  return m ? m[1].toLowerCase() : null;
}

function sbRequest(path, method = 'GET', body = null, extraHeaders = {}) {
  return new Promise((resolve) => {
    const url = new URL(SUPABASE_URL + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
      ...extraHeaders
    };
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const req = https.request(url, { method, headers, timeout: 6000 }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(data) }); }
        catch (e) { resolve({ status: res.statusCode, data }); }
      });
    });
    req.on('error', (e) => resolve({ status: 0, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
    if (payload) req.write(payload);
    req.end();
  });
}

function rdRequest(path, method = 'GET', formBody = null) {
  return new Promise((resolve) => {
    const url = new URL('https://api.real-debrid.com/rest/1.0' + path);
    const payload = formBody ? new URLSearchParams(formBody).toString() : null;
    const headers = {
      'Authorization': 'Bearer ' + MASTER_RD_TOKEN,
      'User-Agent': 'VIDEM-Vault/1.0'
    };
    if (payload) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = https.request(url, { method, headers, timeout: 7000 }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode === 204) return resolve({ status: 204, ok: true, data: null });
        try { resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, data: JSON.parse(data) }); }
        catch (e) { resolve({ status: res.statusCode, ok: false, data }); }
      });
    });
    req.on('error', (e) => resolve({ status: 0, ok: false, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, ok: false, error: 'timeout' }); });
    if (payload) req.write(payload);
    req.end();
  });
}

function fetchCinemetaTitle(mediaType, imdbId) {
  return new Promise((resolve) => {
    const req = https.get(`https://v3-cinemeta.strem.io/meta/${mediaType}/${imdbId}.json`, { timeout: 3000 }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(d);
          resolve(j?.meta?.name || null);
        } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function parseEpisodeFromPath(filePath, fallbackSeason = null) {
  const name = String(filePath || '');
  // S05E12 / s5e12
  let m = name.match(/s(\d{1,2})[\s._-]*e(\d{1,3})/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  // 5x12
  m = name.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  // Cap.512 / 512
  m = name.match(/cap\.?\s*(\d)(\d{2})\b/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  // Ep 12 / E12 con temporada conocida
  if (fallbackSeason) {
    m = name.match(/\b(?:ep?\.?|capitulo|cap\.?)\s*(\d{1,3})\b/i);
    if (m) return { season: fallbackSeason, episode: parseInt(m[1], 10) };
  }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const session = verifyToken(bearer);
  if (!session || !['superadmin', 'finance_ops'].includes(session.role)) {
    return res.status(401).json({ success: false, error: 'No autorizado (requiere Super Admin)' });
  }

  // =========================================================================
  // MODO TICKETS CONCIERGE: /api/vault-magnets?kind=tickets
  // =========================================================================
  if (req.query?.kind === 'tickets') {
    if (req.method === 'GET') {
      const sbRes = await sbRequest('/rest/v1/videm_concierge_tickets?status=eq.open&order=created_at.desc&limit=50', 'GET');
      const tableMissing = sbRes.status === 404 || (sbRes.data && sbRes.data.code === 'PGRST205');
      return res.status(200).json({
        success: true,
        tableMissing,
        items: Array.isArray(sbRes.data) ? sbRes.data : []
      });
    }
    if (req.method === 'PATCH') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = {}; }
      }
      body = body || {};
      const id = String(body.id || req.query?.id || '').trim();
      const mode = String(body.mode || 'resolved').trim();
      if (!id) return res.status(400).json({ success: false, error: 'Falta id' });

      const getRes = await sbRequest(`/rest/v1/videm_concierge_tickets?id=eq.${encodeURIComponent(id)}&limit=1`, 'GET');
      const ticket = Array.isArray(getRes.data) ? getRes.data[0] : null;
      if (!ticket) return res.status(404).json({ success: false, error: 'Ticket no encontrado' });

      const patchRes = await sbRequest(`/rest/v1/videm_concierge_tickets?id=eq.${encodeURIComponent(id)}`, 'PATCH', {
        status: 'resolved',
        resolved_at: new Date().toISOString()
      });

      let waNotified = false;
      const phone = String(ticket.client_phone || '').replace(/[^0-9]/g, '');
      if (phone.length >= 8) {
        const epTag = ticket.season && ticket.episode
          ? ` (T${ticket.season}E${ticket.episode})`
          : (ticket.season ? ` (Temporada ${ticket.season})` : '');
        const cleanTitle = ticket.title || ticket.imdb_id;
        let msg = '';
        if (mode === 'subtitled_only') {
          const langLabel = ticket.reason === 'audio_es' ? 'Español de España' : 'Español Latino';
          msg = [
            '✦ *Actualización de tu solicitud VIDEM 4K* 🎬',
            '',
            `Revisamos a fondo *"${cleanTitle}"${epTag}* en nuestra red privada para conseguirte el doblaje en *${langLabel}* con calidad 4K/1080p.`,
            '',
            `Por el momento *no existe una copia con audio ${langLabel} libre de fallas o desfases* para este título. Para proteger tu experiencia de cine, dejamos optimizada como mejor alternativa la versión *4K / 1080p en Audio Original con subtítulos en Español*.`,
            '',
            '📺 *Cómo verla ahora mismo:*',
            '1️⃣ Entra al título y selecciona la *Opción #1*.',
            '2️⃣ Activa los subtítulos en *Español* desde el ícono *CC*.',
            '',
            'Si más adelante sale una copia doblada certificada, la actualizaremos automáticamente. ¡Que disfrutes la función! 🍿'
          ].join('\n');
        } else {
          const actionHint = ticket.reason === 'subtitles'
            ? '3️⃣ Abre el ícono de subtítulos *CC* y selecciona el primer *Español — VIDEM 4K Cinema*.'
            : '3️⃣ Selecciona la *Opción #1* en la parte superior.';
          msg = [
            '✦ *¡Tu solicitud VIDEM 4K ya está lista!* 🎬🍿',
            '',
            `Ya optimizamos *"${cleanTitle}"${epTag}* en nuestra nube privada de alta velocidad.`,
            '',
            '📺 *Cómo verlo ahora mismo en tu televisor:*',
            '1️⃣ Si tenías la ficha abierta, pulsa *Atrás* para salir.',
            '2️⃣ Vuelve a entrar al título (espera 2 segundos).',
            actionHint,
            '',
            '¡Que disfrutes la función! 🍿'
          ].join('\n');
        }
        const wa = await sendClientWhatsApp(phone, msg);
        waNotified = !!wa.ok;
      }

      return res.status(200).json({
        success: patchRes.status >= 200 && patchRes.status < 300,
        waNotified,
        mode
      });
    }
    if (req.method === 'DELETE') {
      const id = String(req.query?.id || '').trim();
      if (!id) return res.status(400).json({ success: false, error: 'Falta id' });
      const patchRes = await sbRequest(`/rest/v1/videm_concierge_tickets?id=eq.${encodeURIComponent(id)}`, 'PATCH', {
        status: 'dismissed',
        resolved_at: new Date().toISOString()
      });
      return res.status(200).json({ success: patchRes.status >= 200 && patchRes.status < 300 });
    }
    return res.status(405).json({ success: false, error: 'Método no permitido' });
  }

  // =========================================================================
  // MODO SUBTÍTULOS SINCRONIZADOS (.srt): /api/vault-magnets?kind=subtitles
  // =========================================================================
  if (req.query?.kind === 'subtitles') {
    if (req.method === 'GET') {
      const sbRes = await sbRequest('/rest/v1/videm_vault_subtitles?active=eq.true&select=id,imdb_id,media_type,season,episode,title,lang,label,added_by,created_at&order=created_at.desc&limit=100', 'GET');
      const tableMissing = sbRes.status === 404 || (sbRes.data && sbRes.data.code === 'PGRST205');
      return res.status(200).json({
        success: true,
        tableMissing,
        items: Array.isArray(sbRes.data) ? sbRes.data : []
      });
    }

    if (req.method === 'DELETE') {
      const id = String(req.query?.id || '').trim();
      if (!id) return res.status(400).json({ success: false, error: 'Falta id' });
      const delRes = await sbRequest(`/rest/v1/videm_vault_subtitles?id=eq.${encodeURIComponent(id)}`, 'DELETE');
      return res.status(200).json({ success: delRes.status >= 200 && delRes.status < 300 });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = {}; }
      }
      body = body || {};

      const imdbId = extractImdbId(body.imdb_id);
      const mediaType = ['movie', 'series', 'anime'].includes(body.media_type) ? body.media_type : 'movie';
      const season = body.season !== '' && body.season !== null && body.season !== undefined ? parseInt(body.season, 10) : null;
      const episode = body.episode !== '' && body.episode !== null && body.episode !== undefined ? parseInt(body.episode, 10) : null;
      const lang = String(body.lang || 'spa').trim().toLowerCase();
      const label = String(body.label || 'VIDEM Sync 100%').trim().slice(0, 150);
      const srtContent = String(body.srt_content || '').replace(/^\uFEFF/, '').trim();
      let title = String(body.title || '').trim();

      if (!imdbId) {
        return res.status(400).json({ success: false, error: 'IMDb ID inválido (ej. tt0053779)' });
      }
      if (!srtContent || !srtContent.includes('-->')) {
        return res.status(400).json({ success: false, error: 'Archivo .srt inválido (debe contener marcas de tiempo -->)' });
      }
      if (srtContent.length > 1200000) {
        return res.status(400).json({ success: false, error: 'El archivo .srt supera 1.2 MB' });
      }
      if (!title) {
        title = (await fetchCinemetaTitle(mediaType === 'anime' ? 'series' : mediaType, imdbId)) || imdbId;
      }

      const sbRes = await sbRequest('/rest/v1/videm_vault_subtitles', 'POST', [{
        imdb_id: imdbId,
        media_type: mediaType,
        season: mediaType === 'movie' ? null : season,
        episode: mediaType === 'movie' ? null : episode,
        title,
        lang,
        label,
        srt_content: srtContent,
        added_by: session.username || 'admin',
        active: true
      }]);

      if (sbRes.status === 404 || (sbRes.data && sbRes.data.code === 'PGRST205')) {
        return res.status(200).json({
          success: false,
          tableMissing: true,
          error: 'Falta ejecutar scripts/supabase_vault_subtitles.sql en Supabase.'
        });
      }
      if (sbRes.status < 200 || sbRes.status >= 300) {
        return res.status(500).json({ success: false, error: sbRes.data?.message || 'Error guardando subtítulo' });
      }

      const saved = Array.isArray(sbRes.data) ? sbRes.data[0] : sbRes.data;
      const notifiedCount = await resolveMatchingTicketsAndNotify({
        imdbId, mediaType, season, episode, title, solvedType: 'subtitles'
      });
      return res.status(200).json({
        success: true,
        id: saved?.id,
        title,
        notifiedCount,
        message: notifiedCount > 0
          ? `✅ Subtítulo sincronizado publicado como #1 para "${title}" + ${notifiedCount} cliente(s) notificado(s) por WhatsApp.`
          : `✅ Subtítulo sincronizado publicado como #1 para "${title}" en todos los TVs VIDEM.`
      });
    }

    return res.status(405).json({ success: false, error: 'Método no permitido' });
  }

  // GET: Listar Bóveda + Torrents recientes en Real-Debrid
  if (req.method === 'GET') {
    const [sbRes, rdRes] = await Promise.all([
      sbRequest('/rest/v1/videm_vault_magnets?active=eq.true&order=created_at.desc&limit=150', 'GET'),
      rdRequest('/torrents?limit=25', 'GET')
    ]);

    const tableMissing = sbRes.status === 404 || (sbRes.data && sbRes.data.code === 'PGRST205');
    const items = Array.isArray(sbRes.data) ? sbRes.data : [];
    const rdTorrents = Array.isArray(rdRes.data)
      ? rdRes.data.map(t => ({
          id: t.id,
          filename: t.filename,
          hash: t.hash,
          bytes: t.bytes,
          progress: t.progress,
          status: t.status,
          added: t.added
        }))
      : [];

    return res.status(200).json({
      success: true,
      tableMissing,
      items,
      rdTorrents
    });
  }

  // DELETE: Desactivar/eliminar un magnet o todo un hash de la bóveda
  if (req.method === 'DELETE') {
    const id = String(req.query?.id || '').trim();
    const hash = String(req.query?.hash || '').trim().toLowerCase();
    if (!id && !hash) {
      return res.status(400).json({ success: false, error: 'Falta id o hash' });
    }
    const filter = hash
      ? `info_hash=eq.${encodeURIComponent(hash)}`
      : `id=eq.${encodeURIComponent(id)}`;
    const delRes = await sbRequest(`/rest/v1/videm_vault_magnets?${filter}`, 'DELETE');
    return res.status(200).json({ success: delRes.status >= 200 && delRes.status < 300 });
  }

  // POST: Cargar Magnet a Real-Debrid + Publicar en Bóveda Compartida VIDEM
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }
    body = body || {};

    const imdbId = extractImdbId(body.imdb_id);
    const infoHash = extractInfoHash(body.magnet_or_hash || body.info_hash);
    const mediaType = ['movie', 'series', 'anime'].includes(body.media_type) ? body.media_type : 'movie';
    const season = body.season !== '' && body.season !== null && body.season !== undefined ? parseInt(body.season, 10) : null;
    const episode = body.episode !== '' && body.episode !== null && body.episode !== undefined ? parseInt(body.episode, 10) : null;
    const audioRegion = ['latam', 'es', 'original'].includes(body.audio_region) ? body.audio_region : 'latam';
    const quality = String(body.quality || '1080p').trim();
    const cacheInRd = body.cache_in_rd !== false;
    let title = String(body.title || '').trim();

    if (!imdbId) {
      return res.status(400).json({ success: false, error: 'IMDb ID inválido (ej. tt0903747 o enlace de imdb.com)' });
    }
    if (!infoHash) {
      return res.status(400).json({ success: false, error: 'Magnet o InfoHash inválido (debe contener un btih de 40 caracteres o Base32)' });
    }

    if (!title) {
      title = (await fetchCinemetaTitle(mediaType === 'anime' ? 'series' : mediaType, imdbId)) || imdbId;
    }

    // 1. Enviar a Real-Debrid (y leer lista de archivos para auto-mapear packs de temporada)
    let rdStatus = 'skipped';
    let rdProgress = 0;
    let rdFiles = [];
    let rdError = null;

    if (cacheInRd) {
      // Verificar si ya existe en los torrents de RD para evitar duplicados innecesarios
      const listRes = await rdRequest('/torrents?limit=40', 'GET');
      const existing = Array.isArray(listRes.data)
        ? listRes.data.find(t => String(t.hash || '').toLowerCase() === infoHash)
        : null;

      let torrentId = existing?.id || null;
      if (!torrentId) {
        const magnetUri = body.magnet_or_hash && String(body.magnet_or_hash).trim().startsWith('magnet:')
          ? String(body.magnet_or_hash).trim()
          : `magnet:?xt=urn:btih:${infoHash}`;
        const addRes = await rdRequest('/torrents/addMagnet', 'POST', { magnet: magnetUri });
        if (addRes.ok && addRes.data?.id) {
          torrentId = addRes.data.id;
        } else {
          rdError = addRes.data?.error || `RD error ${addRes.status}`;
          rdStatus = 'error';
        }
      }

      if (torrentId) {
        let infoRes = await rdRequest(`/torrents/info/${torrentId}`, 'GET');
        if (infoRes.ok && infoRes.data?.status === 'magnet_conversion') {
          await sleep(1800);
          infoRes = await rdRequest(`/torrents/info/${torrentId}`, 'GET');
        }
        if (infoRes.ok && infoRes.data) {
          rdStatus = infoRes.data.status || 'added';
          rdProgress = Number(infoRes.data.progress || 0);
          rdFiles = Array.isArray(infoRes.data.files) ? infoRes.data.files : [];

          if (rdStatus === 'waiting_files_selection') {
            // Seleccionar solo archivos de video grandes (>25 MB) para no ensuciar con .txt/.nfo
            const videoFiles = rdFiles.filter(f => /\.(mkv|mp4|avi|mov|m4v|ts)$/i.test(f.path || '') && Number(f.bytes || 0) > 25 * 1024 * 1024);
            const idsToSelect = videoFiles.length > 0 ? videoFiles.map(f => f.id).join(',') : 'all';
            await rdRequest(`/torrents/selectFiles/${torrentId}`, 'POST', { files: idsToSelect });
            await sleep(700);
            const afterRes = await rdRequest(`/torrents/info/${torrentId}`, 'GET');
            if (afterRes.ok && afterRes.data) {
              rdStatus = afterRes.data.status || rdStatus;
              rdProgress = Number(afterRes.data.progress || 0);
            }
          }
        }
      }
    }

    // 2. Construir filas a insertar en videm_vault_magnets
    const videoFiles = rdFiles.filter(f => /\.(mkv|mp4|avi|mov|m4v|ts)$/i.test(f.path || '') && Number(f.bytes || 0) > 25 * 1024 * 1024);
    const rowsToInsert = [];

    if (mediaType !== 'movie' && episode === null && videoFiles.length > 1) {
      // Pack de temporada: mapear automáticamente cada episodio con su file_idx exacto (0-based para Torrentio)
      const seenEpKeys = new Set();
      for (const vf of videoFiles) {
        const cleanFname = String(vf.path || '').split('/').pop();
        const parsed = parseEpisodeFromPath(cleanFname, season);
        if (!parsed) continue;
        if (season !== null && parsed.season !== season) continue;
        const epKey = `${parsed.season}:${parsed.episode}`;
        if (seenEpKeys.has(epKey)) continue;
        seenEpKeys.add(epKey);
        rowsToInsert.push({
          imdb_id: imdbId,
          media_type: mediaType,
          season: parsed.season,
          episode: parsed.episode,
          title,
          info_hash: infoHash,
          file_idx: Number(vf.id) - 1,
          filename: cleanFname.slice(0, 290),
          audio_region: audioRegion,
          quality,
          source: 'mobile_admin_pack',
          added_by: session.username || 'admin',
          active: true
        });
      }
    }

    // Si no fue un pack auto-mapeado (película, episodio suelto, o magnet aún convirtiendo)
    if (rowsToInsert.length === 0) {
      let chosenFile = null;
      if (videoFiles.length > 0) {
        if (mediaType !== 'movie' && episode !== null) {
          chosenFile = videoFiles.find(vf => {
            const p = parseEpisodeFromPath(vf.path, season);
            return p && p.episode === episode && (season === null || p.season === season);
          }) || null;
        }
        if (!chosenFile) {
          chosenFile = videoFiles.slice().sort((a, b) => Number(b.bytes || 0) - Number(a.bytes || 0))[0];
        }
      }
      const cleanFname = chosenFile ? String(chosenFile.path || '').split('/').pop().slice(0, 290) : `${title}.${quality}.${audioRegion === 'latam' ? 'Dual-Lat' : audioRegion}.mkv`;
      rowsToInsert.push({
        imdb_id: imdbId,
        media_type: mediaType,
        season: mediaType === 'movie' ? null : season,
        episode: mediaType === 'movie' ? null : episode,
        title,
        info_hash: infoHash,
        file_idx: chosenFile ? Number(chosenFile.id) - 1 : null,
        filename: cleanFname,
        audio_region: audioRegion,
        quality,
        source: 'mobile_admin',
        added_by: session.username || 'admin',
        active: true
      });
    }

    // 3. Guardar en Supabase (upsert silencioso por si ya existía el mismo hash/episodio)
    const sbRes = await sbRequest(
      '/rest/v1/videm_vault_magnets',
      'POST',
      rowsToInsert,
      { 'Prefer': 'return=representation,resolution=merge-duplicates' }
    );

    if (sbRes.status === 404 || (sbRes.data && sbRes.data.code === 'PGRST205')) {
      return res.status(200).json({
        success: false,
        tableMissing: true,
        rdStatus,
        rdProgress,
        error: 'Falta crear la tabla videm_vault_magnets en Supabase (ejecuta scripts/supabase_vault_magnets.sql).'
      });
    }

    if (sbRes.status < 200 || sbRes.status >= 300) {
      return res.status(500).json({
        success: false,
        rdStatus,
        error: sbRes.data?.message || `Error guardando en Bóveda (${sbRes.status})`
      });
    }

    const notifiedCount = await resolveMatchingTicketsAndNotify({
      imdbId, mediaType, season, episode: rowsToInsert.length > 1 ? null : episode, title, solvedType: 'magnet'
    });
    const notifySuffix = notifiedCount > 0 ? ` + ${notifiedCount} cliente(s) notificado(s) por WhatsApp!` : '';

    return res.status(200).json({
      success: true,
      insertedCount: rowsToInsert.length,
      notifiedCount,
      rdStatus,
      rdProgress,
      rdError,
      hash: infoHash,
      title,
      message: rowsToInsert.length > 1
        ? `✅ Pack publicado: ${rowsToInsert.length} episodios mapeados para todos los TVs (RD: ${rdStatus} ${rdProgress}%)${notifySuffix}`
        : `✅ Publicado en Bóveda VIDEM para todos los TVs (RD: ${rdStatus} ${rdProgress}%)${notifySuffix}`
    });
  }

  return res.status(405).json({ success: false, error: 'Método no permitido' });
};
