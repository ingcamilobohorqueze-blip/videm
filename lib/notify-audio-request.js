const https = require('https');

const SUPABASE_URL = 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const EVOLUTION_API_URL = 'https://evolution-api-production-8353.up.railway.app';
const EVOLUTION_API_KEY = 'levanna-wa-key-2024';
const ADMIN_WHATSAPP = '573103311543';
const TMDB_API_KEY = '8265bd1679663a7ea12ac168da84d2e8';
const REDIRECT_VIDEO_URL = 'https://videm.tv/assets/concierge-confirmacion-1080p.mp4?v=2';

function resolveTitleFromTmdb(baseImdb) {
  return new Promise((resolve) => {
    if (!baseImdb || !/^tt\d+$/i.test(baseImdb)) return resolve('');
    const url = new URL(`/3/find/${encodeURIComponent(baseImdb)}?external_source=imdb_id&language=es-ES&api_key=${TMDB_API_KEY}`, 'https://api.themoviedb.org');
    const req = https.request(url, { method: 'GET', timeout: 1800 }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(d);
          const item = j.movie_results?.[0] || j.tv_results?.[0];
          resolve(String(item?.title || item?.name || '').trim());
        } catch (e) { resolve(''); }
      });
    });
    req.on('error', () => resolve(''));
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.end();
  });
}

// Anti-spam en memoria: 1 notificación cada 24h por (cliente + título/episodio + motivo)
const recentAlerts = new Map();
const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Caché de datos de clientes VIP (10 min)
const clientInfoCache = new Map();
const CLIENT_CACHE_TTL = 10 * 60 * 1000;

function lookupClientInfo(token) {
  return new Promise((resolve) => {
    const clean = String(token || '').trim();
    if (!clean || clean === 'demo') return resolve({ name: 'Cuenta Demo', phone: '', region: 'CO' });

    const cached = clientInfoCache.get(clean);
    if (cached && Date.now() - cached.ts < CLIENT_CACHE_TTL) {
      return resolve(cached.info);
    }

    const url = new URL(`/rest/v1/crm_clients?select=name,phone,region&rd_token=eq.${encodeURIComponent(clean)}&limit=1`, SUPABASE_URL);
    const req = https.request(url, {
      method: 'GET',
      timeout: 2500,
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Accept': 'application/json'
      }
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const rows = JSON.parse(data);
          const row = Array.isArray(rows) ? rows[0] : null;
          const info = {
            name: row?.name || 'Cliente VIP',
            phone: String(row?.phone || '').replace(/[^0-9]/g, ''),
            region: row?.region || 'CO'
          };
          clientInfoCache.set(clean, { ts: Date.now(), info });
          resolve(info);
        } catch (e) {
          resolve({ name: 'Cliente VIP', phone: '', region: 'CO' });
        }
      });
    });
    req.on('error', () => resolve({ name: 'Cliente VIP', phone: '', region: 'CO' }));
    req.on('timeout', () => { req.destroy(); resolve({ name: 'Cliente VIP', phone: '', region: 'CO' }); });
    req.end();
  });
}

function hasRecentTicketInDb(clientName, baseImdb, reason) {
  return new Promise((resolve) => {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const q = `/rest/v1/videm_concierge_tickets?imdb_id=eq.${encodeURIComponent(baseImdb)}&reason=eq.${encodeURIComponent(reason)}&client_name=eq.${encodeURIComponent(clientName)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id&limit=1`;
    const url = new URL(q, SUPABASE_URL);
    const req = https.request(url, {
      method: 'GET',
      timeout: 2500,
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Accept': 'application/json'
      }
    }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const rows = JSON.parse(d);
          resolve(Array.isArray(rows) && rows.length > 0);
        } catch (e) { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}

function createConciergeTicket(ticket) {
  return new Promise((resolve) => {
    const payload = JSON.stringify([ticket]);
    const url = new URL('/rest/v1/videm_concierge_tickets', SUPABASE_URL);
    const req = https.request(url, {
      method: 'POST',
      timeout: 2500,
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(payload);
    req.end();
  });
}

function sendWhatsAppMessage(phone, text, instanceOverride = null) {
  return new Promise((resolve) => {
    const cleanPhone = String(phone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 8) return resolve({ ok: false, skipped: true });
    const instance = instanceOverride || (cleanPhone.startsWith('34') ? 'VidemEsp' : 'VidemProd');
    const payload = JSON.stringify({
      number: cleanPhone,
      text
    });
    const req = https.request(`${EVOLUTION_API_URL}/message/sendText/${instance}`, {
      method: 'POST',
      timeout: 7500,
      headers: {
        'apikey': EVOLUTION_API_KEY,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode }));
    });
    req.on('error', () => resolve({ ok: false }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false }); });
    req.write(payload);
    req.end();
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  // Solo disparamos alertas en GET inicial (evitamos duplicados por probes HEAD y Range requests secundarios de ExoPlayer/webOS)
  const rangeHeader = String(req.headers?.range || '').trim();
  const isSecondaryRange = rangeHeader && !/^bytes=0-/i.test(rangeHeader);

  if (req.method === 'GET' && !isSecondaryRange) {
    try {
      const id = String(req.query?.id || '').replace(/\.json$/i, '').trim() || 'Desconocido';
      const type = String(req.query?.type || 'movie').trim();
      let title = String(req.query?.title || id).trim();
      const token = String(req.query?.token || '').trim();
      const reason = String(req.query?.reason || 'audio_latino').trim().toLowerCase();

      const dedupKey = `${token || 'anon'}:${id}:${reason}`;
      const lastSent = recentAlerts.get(dedupKey) || 0;
      const now = Date.now();

      if (now - lastSent > ALERT_COOLDOWN_MS) {
        recentAlerts.set(dedupKey, now);
        if (recentAlerts.size > 500) {
          for (const [k, ts] of recentAlerts.entries()) {
            if (now - ts > ALERT_COOLDOWN_MS) recentAlerts.delete(k);
          }
        }

        const client = await lookupClientInfo(token);
        const epMatchCheck = id.match(/^(tt\d+):(\d+):(\d+)$/i);
        const baseImdbCheck = epMatchCheck ? epMatchCheck[1] : id.split(':')[0];

        // Deduplicación persistente en Supabase (evita mensajes dobles entre contenedores serverless de Vercel)
        const alreadySentDb = await hasRecentTicketInDb(client.name, baseImdbCheck, reason);
        if (alreadySentDb) {
          res.writeHead(302, { 'Location': REDIRECT_VIDEO_URL, 'Cache-Control': 'no-cache, no-store, must-revalidate' });
          res.end();
          return;
        }

        const clientLabel = client.phone ? `${client.name} (+${client.phone})` : client.name;

        const reasonMap = {
          video: { emoji: '🛠️', label: 'Ajuste de Video / Compatibilidad TV', short: 'Ajuste de Video' },
          smarttv_compat: { emoji: '🛠️', label: 'Ajuste de Video / Compatibilidad TV', short: 'Ajuste de Video' },
          audio_latino: { emoji: '🎙️', label: 'Audio Español Latino', short: 'Audio Español Latino' },
          audio_es: { emoji: '🎙️', label: 'Audio Castellano (España)', short: 'Audio Castellano' },
          subtitles: { emoji: '💬', label: 'Ajuste / Sincronización de Subtítulos', short: 'Ajuste de Subtítulos' },
          watching_release: { emoji: '📡', label: 'Radar de Estreno (En Cines)', short: 'Alerta de Estreno 4K' }
        };
        const rInfo = reasonMap[reason] || reasonMap.audio_latino;

        const epMatch = id.match(/^(tt\d+):(\d+):(\d+)$/i);
        const baseImdb = epMatch ? epMatch[1] : id.split(':')[0];
        const seasonNum = epMatch ? parseInt(epMatch[2], 10) : null;
        const epNum = epMatch ? parseInt(epMatch[3], 10) : null;
        const epText = epMatch ? `\n🎞️ *Episodio:* Temporada ${seasonNum}, Episodio ${epNum}` : '';
        const epInline = epMatch ? ` (T${seasonNum}E${epNum})` : '';

        // Si llegó el código crudo ttXXXXXXX en vez del nombre real (ej. series sin caché), resolverlo desde TMDB
        let resolvedTitle = title;
        if (!resolvedTitle || /^tt\d+/i.test(resolvedTitle)) {
          const tmdbName = await resolveTitleFromTmdb(baseImdb);
          if (tmdbName) resolvedTitle = tmdbName;
        }
        title = resolvedTitle;

        const mediaType = type === 'series' ? 'series' : 'movie';
        const adminVaultUrl = `https://videm.tv/admin?vault_imdb=${encodeURIComponent(baseImdb)}&vault_type=${encodeURIComponent(mediaType)}${seasonNum ? `&vault_season=${seasonNum}` : ''}${epNum ? `&vault_ep=${epNum}` : ''}&vault_title=${encodeURIComponent(title.slice(0, 60))}&vault_reason=${encodeURIComponent(reason)}`;
        const sourceUrl = reason === 'subtitles'
          ? 'https://www.subdivx.com'
          : (mediaType === 'series'
            ? `https://debridmediamanager.com/show/${baseImdb}/${seasonNum || 1}`
            : `https://debridmediamanager.com/movie/${baseImdb}`);
        const sourceLabel = reason === 'subtitles' ? '🌐 1. Buscar .srt (SubDivX)' : '⚡ 1. Buscar hash (DMM)';

        const adminMsg = [
          '🔔 *TICKET CONCIERGE VIDEM (DESDE TV)*',
          '',
          `👤 *Cliente:* ${clientLabel}`,
          `🎬 *Título:* ${title}`,
          `🆔 *IMDb:* ${baseImdb} (${mediaType === 'series' ? 'Serie' : 'Película'})${epText}`,
          `📌 *Solicitud:* ${rInfo.emoji} ${rInfo.label}`,
          '',
          `${sourceLabel}: ${sourceUrl}`,
          `🧲 *2. Pre-llenado en Bóveda Admin:* ${adminVaultUrl}`,
          '_Al publicar el magnet o .srt en Bóveda 4K, el sistema le avisará automáticamente al cliente por WhatsApp._'
        ].join('\n');

        const clientMsg = reason === 'watching_release'
          ? [
              '📡 *¡Radar de Estrenos VIDEM activado!* 🎬',
              '',
              `Agregamos *"${title}"* a tu lista de espera VIP.`,
              '',
              'Nuestro sistema revisa automáticamente todos los días cuándo sale la versión oficial en *1080p / 4K* (sin grabaciones de cine) y *te avisaremos por este mismo chat el mismo día que esté lista en tu televisor*. 🍿'
            ].join('\n')
          : [
              '✦ *¡Recibimos tu solicitud en VIDEM 4K!* 🎬',
              '',
              `Registramos tu solicitud de *${rInfo.short}* para *"${title}"${epInline}*.`,
              '',
              'Nuestro equipo técnico ya está trabajando en optimizarla y *te avisaremos automáticamente por este mismo chat* en cuanto quede lista en tu televisor. 🍿'
            ].join('\n');

        // Ejecutar en paralelo: guardar ticket en Supabase + avisar al Admin + confirmar al Cliente (si tiene teléfono y no es Demo)
        const tasks = [
          createConciergeTicket({
            client_name: client.name,
            client_phone: client.phone || null,
            client_region: client.region || 'CO',
            imdb_id: baseImdb,
            media_type: mediaType,
            season: seasonNum,
            episode: epNum,
            title: title.slice(0, 210),
            reason,
            status: 'open'
          }),
          sendWhatsAppMessage(ADMIN_WHATSAPP, adminMsg, 'VidemProd')
        ];

        // Enviar confirmación automática al cliente (incluye pruebas desde cuenta personal para validar el flujo completo)
        if (client.phone) {
          tasks.push(sendWhatsAppMessage(client.phone, clientMsg));
        }

        await Promise.all(tasks);
      }
    } catch (e) {
      // Nunca bloquear la redirección de video si falla la notificación
    }
  }

  // Redirección 302 al video corto de marca VIDEM para que LG, Samsung y Android TV reproduzcan sin error
  res.writeHead(302, {
    'Location': REDIRECT_VIDEO_URL,
    'Cache-Control': 'no-cache, no-store, must-revalidate'
  });
  res.end();
};
