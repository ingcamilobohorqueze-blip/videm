const https = require('https');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const MASTER_RD_TOKEN = process.env.VIDEM_MASTER_RD_TOKEN || '5UUJR2B4K3EMRUUHAG3YCF2WCBYMTFUGFYUF7V4ZDCRV2CIYA3DQ';
const TMDB_API_KEY = '8265bd1679663a7ea12ac168da84d2e8';
const EVOLUTION_API_URL = 'https://evolution-api-production-8353.up.railway.app';
const EVOLUTION_API_KEY = 'levanna-wa-key-2024';
const ADMIN_WHATSAPP = '573103311543';

function httpJson(url, { method = 'GET', headers = {}, body = null, timeout = 7000 } = {}) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const h = { ...headers };
    if (payload) {
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = https.request(url, { method, headers: h, timeout }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, data: JSON.parse(d) }); }
        catch (e) { resolve({ status: res.statusCode, ok: false, data: d }); }
      });
    });
    req.on('error', (e) => resolve({ status: 0, ok: false, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, ok: false, error: 'timeout' }); });
    if (payload) req.write(payload);
    req.end();
  });
}

function sbRequest(path, method = 'GET', body = null) {
  return httpJson(SUPABASE_URL + path, {
    method,
    body,
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + SUPABASE_KEY,
      'Prefer': 'return=representation'
    }
  });
}

function sendWhatsApp(phone, text, instanceOverride = null) {
  const cleanPhone = String(phone || '').replace(/[^0-9]/g, '');
  if (cleanPhone.length < 8) return Promise.resolve({ ok: false, skipped: true });
  const instance = instanceOverride || (cleanPhone.startsWith('34') ? 'VidemEsp' : 'VidemProd');
  return httpJson(`${EVOLUTION_API_URL}/message/sendText/${instance}`, {
    method: 'POST',
    headers: { 'apikey': EVOLUTION_API_KEY },
    body: { number: cleanPhone, text },
    timeout: 7500
  });
}

async function checkTitleOnVidem(mediaType, imdbId, season = null, episode = null) {
  const fullId = mediaType === 'series' && season && episode ? `${imdbId}:${season}:${episode}` : imdbId;
  const res = await httpJson(`https://videm.tv/api/addon/${MASTER_RD_TOKEN}/stream/${mediaType}/${fullId}.json`, { timeout: 9000 });
  const streams = Array.isArray(res.data?.streams) ? res.data.streams : [];
  const realStreams = streams.filter(s =>
    s.url &&
    !/notify-audio-request|logo-reveal-laser|concierge-confirmacion/i.test(s.url)
  );
  const hasHd = realStreams.length > 0;
  const hasLatino = realStreams.some(s => /AUDIO LATINO|LATINO \(MULTI-PISTA\)|MULTI-AUDIO/i.test(s.name || ''));
  return { hasHd, hasLatino, count: realStreams.length };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const notifyAdmin = req.query?.notify_admin !== '0';
    const includeTmdb = req.query?.include_tmdb !== '0';

    // 1. Revisar todos los tickets abiertos en modo Radar de Estrenos (watching_release)
    const tRes = await sbRequest('/rest/v1/videm_concierge_tickets?status=eq.open&reason=eq.watching_release&order=created_at.asc&limit=30', 'GET');
    const watchTickets = Array.isArray(tRes.data) ? tRes.data : [];

    // Agrupar por título/episodio para no consultar el mismo título 2 veces
    const byKey = new Map();
    for (const t of watchTickets) {
      const k = `${t.media_type}|${t.imdb_id}|${t.season || ''}|${t.episode || ''}`;
      if (!byKey.has(k)) byKey.set(k, { meta: t, tickets: [] });
      byKey.get(k).tickets.push(t);
    }

    const releasedTitles = [];
    const missingLatinoAlerts = [];
    let notifiedClients = 0;

    for (const group of byKey.values()) {
      const { imdb_id, media_type, season, episode, title } = group.meta;
      const check = await checkTitleOnVidem(media_type === 'series' ? 'series' : 'movie', imdb_id, season, episode);
      if (!check.hasHd) continue;

      releasedTitles.push({ imdb_id, title, hasLatino: check.hasLatino });
      const nowIso = new Date().toISOString();
      const notifiedPhones = new Set();

      for (const t of group.tickets) {
        await sbRequest(`/rest/v1/videm_concierge_tickets?id=eq.${encodeURIComponent(t.id)}`, 'PATCH', {
          status: 'resolved',
          resolved_at: nowIso
        });
        const phone = String(t.client_phone || '').replace(/[^0-9]/g, '');
        if (phone.length >= 8 && phone !== ADMIN_WHATSAPP && !notifiedPhones.has(phone)) {
          notifiedPhones.add(phone);
          const audioMsg = check.hasLatino ? '*1080p/4K con Audio Latino*' : '*1080p/4K con Subtítulos en Español*';
          const msg = [
            '🎉 *¡YA LLEGÓ EL ESTRENO QUE ESPERABAS A VIDEM 4K!* 🎬🍿',
            '',
            `*"${title}"* acaba de salir en versión oficial ${audioMsg}.`,
            '',
            '📺 Entra ahora mismo en tu televisor y disfruta la *Opción #1*. ¡Que disfrutes la función!'
          ].join('\n');
          const wa = await sendWhatsApp(phone, msg);
          if (wa.ok) notifiedClients++;
        }
      }

      if (!check.hasLatino) {
        missingLatinoAlerts.push({ imdb_id, title, media_type, source: 'Pedido por cliente' });
      }
    }

    // 2. Radar proactivo de cartelera TMDB (top 5 estrenos populares de los últimos 45 días)
    const tmdbScanned = [];
    if (includeTmdb) {
      const today = new Date();
      const past45 = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      const fmt = d => d.toISOString().slice(0, 10);
      const tmdbRes = await httpJson(
        `https://api.themoviedb.org/3/discover/movie?language=es-MX&sort_by=popularity.desc&vote_count.gte=40&primary_release_date.gte=${fmt(past45)}&primary_release_date.lte=${fmt(today)}&page=1&api_key=${TMDB_API_KEY}`,
        { timeout: 5000 }
      );
      const movies = Array.isArray(tmdbRes.data?.results) ? tmdbRes.data.results.slice(0, 5) : [];

      for (const m of movies) {
        // Excluir películas cuyo idioma original ya es Español (ej. originales españolas de Netflix como "En nombre de otro")
        if (String(m.original_language || '').toLowerCase() === 'es') continue;
        const ext = await httpJson(`https://api.themoviedb.org/3/movie/${m.id}/external_ids?api_key=${TMDB_API_KEY}`, { timeout: 3500 });
        const imdbId = ext.data?.imdb_id;
        if (!imdbId || !imdbId.startsWith('tt')) continue;
        const check = await checkTitleOnVidem('movie', imdbId);
        tmdbScanned.push({ title: m.title, imdb_id: imdbId, hasHd: check.hasHd, hasLatino: check.hasLatino });
        if (check.hasHd && !check.hasLatino && !missingLatinoAlerts.some(x => x.imdb_id === imdbId)) {
          // Anti-repetición: si el Radar ya avisó este título anteriormente, no volver a repetirlo cada mañana
          const seenRes = await sbRequest(`/rest/v1/videm_concierge_tickets?imdb_id=eq.${encodeURIComponent(imdbId)}&reason=eq.radar_notified&select=id&limit=1`, 'GET');
          const alreadyNotified = Array.isArray(seenRes.data) && seenRes.data.length > 0;
          if (!alreadyNotified) {
            missingLatinoAlerts.push({ imdb_id: imdbId, title: m.title, media_type: 'movie', source: 'Cartelera TMDB' });
          }
        }
      }
    }

    // 3. Resumen diario único a Camilo por WhatsApp si hay estrenos recién liberados en HD sin pista Latina aún
    let adminNotified = false;
    if (notifyAdmin && (missingLatinoAlerts.length > 0 || releasedTitles.length > 0)) {
      const lines = ['📡 *RADAR DE ESTRENOS VIDEM — REPORTE DIARIO*', ''];
      if (releasedTitles.length > 0) {
        lines.push(`🎉 *Estrenos liberados hoy:* ${releasedTitles.length} (${notifiedClients} clientes avisados)`);
        releasedTitles.forEach(r => lines.push(`• ${r.title} (${r.hasLatino ? '🇲🇽 Con Latino' : '🇺🇸 Solo Original'})`));
        lines.push('');
      }
      if (missingLatinoAlerts.length > 0) {
        lines.push('🎙️ *Estrenos ya en 4K/1080p pendientes de Audio Latino:*');
        missingLatinoAlerts.slice(0, 6).forEach(a => {
          const adminLink = `https://videm.tv/admin?vault_imdb=${a.imdb_id}&vault_type=${a.media_type}&vault_title=${encodeURIComponent(a.title.slice(0, 50))}&vault_reason=audio_latino`;
          lines.push(`• *${a.title}* (${a.source})\n  🧲 Pre-llenar: ${adminLink}`);
        });
      }
      const waAdmin = await sendWhatsApp(ADMIN_WHATSAPP, lines.join('\n'), 'VidemProd');
      adminNotified = Boolean(waAdmin.ok);

      // Registrar títulos de Cartelera TMDB ya avisados para que el Radar no repita el mismo reporte todos los días
      if (adminNotified) {
        const nowIso = new Date().toISOString();
        const tmdbToMark = missingLatinoAlerts.filter(a => a.source === 'Cartelera TMDB');
        if (tmdbToMark.length > 0) {
          await sbRequest('/rest/v1/videm_concierge_tickets', 'POST', tmdbToMark.map(a => ({
            client_name: 'Radar TMDB',
            imdb_id: a.imdb_id,
            media_type: a.media_type || 'movie',
            title: String(a.title || a.imdb_id).slice(0, 210),
            reason: 'radar_notified',
            status: 'dismissed',
            resolved_at: nowIso
          })));
        }
      }
    }

    return res.status(200).json({
      success: true,
      checkedWatchTickets: watchTickets.length,
      releasedTitles,
      notifiedClients,
      tmdbScanned,
      missingLatinoAlerts,
      adminNotified
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};
