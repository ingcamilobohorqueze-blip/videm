const https = require('https');

const SUPABASE_URL = 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const EVOLUTION_API_URL = 'https://evolution-api-production-8353.up.railway.app';
const EVOLUTION_API_KEY = 'levanna-wa-key-2024';
const EVOLUTION_INSTANCE = 'VidemProd';
const ADMIN_WHATSAPP = '573103311543';
const REDIRECT_VIDEO_URL = 'https://videm.tv/assets/logo-reveal-laser-16x9-1080p.webm';

// Anti-spam en memoria: 1 notificación cada 24h por (cliente + título/episodio)
const recentAlerts = new Map();
const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Caché de nombres de clientes VIP (10 min)
const clientNameCache = new Map();
const CLIENT_CACHE_TTL = 10 * 60 * 1000;

function lookupClientName(token) {
  return new Promise((resolve) => {
    const clean = String(token || '').trim();
    if (!clean || clean === 'demo') return resolve('Cuenta Demo');

    const cached = clientNameCache.get(clean);
    if (cached && Date.now() - cached.ts < CLIENT_CACHE_TTL) {
      return resolve(cached.name);
    }

    const url = new URL(`/rest/v1/crm_clients?select=name,phone&rd_token=eq.${encodeURIComponent(clean)}&limit=1`, SUPABASE_URL);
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
          const label = row?.name ? `${row.name}${row.phone ? ` (${row.phone})` : ''}` : 'Cliente VIP';
          clientNameCache.set(clean, { ts: Date.now(), name: label });
          resolve(label);
        } catch (e) {
          resolve('Cliente VIP');
        }
      });
    });
    req.on('error', () => resolve('Cliente VIP'));
    req.on('timeout', () => { req.destroy(); resolve('Cliente VIP'); });
    req.end();
  });
}

function sendAdminWhatsApp(text) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      number: ADMIN_WHATSAPP,
      text,
      delay: 500,
      presence: 'composing'
    });
    const req = https.request(`${EVOLUTION_API_URL}/message/sendText/${EVOLUTION_INSTANCE}`, {
      method: 'POST',
      timeout: 3000,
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

  // Solo disparamos la alerta en GET (evitamos duplicados por probes HEAD de ExoPlayer/webOS)
  if (req.method === 'GET') {
    try {
      const id = String(req.query?.id || '').replace(/\.json$/i, '').trim() || 'Desconocido';
      const type = String(req.query?.type || 'movie').trim();
      const title = String(req.query?.title || id).trim();
      const token = String(req.query?.token || '').trim();
      const reason = String(req.query?.reason || 'audio_latino').trim();

      const dedupKey = `${token || 'anon'}:${id}:${reason}`;
      const lastSent = recentAlerts.get(dedupKey) || 0;
      const now = Date.now();

      if (now - lastSent > ALERT_COOLDOWN_MS) {
        recentAlerts.set(dedupKey, now);
        // Limpiar mapa si crece demasiado
        if (recentAlerts.size > 500) {
          for (const [k, ts] of recentAlerts.entries()) {
            if (now - ts > ALERT_COOLDOWN_MS) recentAlerts.delete(k);
          }
        }

        const clientLabel = await lookupClientName(token);
        const reasonLabel = reason === 'smarttv_compat'
          ? '📺 Compatibilidad Smart TV (LG/Samsung)'
          : '🎙️ Audio Español Latino / Optimización';

        // Formatear episodio si viene como tt0944947:5:3
        let epText = '';
        const epMatch = id.match(/^(tt\d+):(\d+):(\d+)$/i);
        const baseImdb = epMatch ? epMatch[1] : id;
        const seasonNum = epMatch ? epMatch[2] : '';
        const epNum = epMatch ? epMatch[3] : '';
        if (epMatch) {
          epText = `\n🎞️ *Episodio:* Temporada ${seasonNum}, Episodio ${epNum}`;
        }

        const adminVaultUrl = `https://videm.tv/admin?vault_imdb=${encodeURIComponent(baseImdb)}&vault_type=${encodeURIComponent(type === 'series' ? 'series' : 'movie')}${seasonNum ? `&vault_season=${seasonNum}` : ''}${epNum ? `&vault_ep=${epNum}` : ''}&vault_title=${encodeURIComponent(title.slice(0, 60))}`;
        const dmmUrl = type === 'series'
          ? `https://debridmediamanager.com/show/${baseImdb}/${seasonNum || 1}`
          : `https://debridmediamanager.com/movie/${baseImdb}`;

        const msg = [
          '🔔 *SOLICITUD DE OPTIMIZACIÓN VIDEM (DESDE TV)*',
          '',
          `👤 *Cliente:* ${clientLabel}`,
          `🎬 *Título:* ${title}`,
          `🆔 *IMDb:* ${baseImdb} (${type === 'series' ? 'Serie' : 'Película'})${epText}`,
          `📌 *Motivo:* ${reasonLabel}`,
          '',
          `⚡ *1. Buscar hash en celular (DMM):* ${dmmUrl}`,
          `🧲 *2. Publicar a todos los TVs (Admin):* ${adminVaultUrl}`,
          '_El cliente presionó la tarjeta de aviso en su televisor para priorizar la carga en bóveda._'
        ].join('\n');

        await sendAdminWhatsApp(msg);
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
