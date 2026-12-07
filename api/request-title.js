const https = require('https');

const DEMO_RD_TOKEN = '76N4SFYLKTKDADDLDIAGR6MDKCG7VQT2FMEGTQDQM3X5U2PFU6QQ';
const SUPABASE_URL = 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const EVOLUTION_API_URL = 'https://evolution-api-production-8353.up.railway.app';
const EVOLUTION_API_KEY = 'levanna-wa-key-2024';
const EVOLUTION_INSTANCE = 'VidemProd';
const ADMIN_ALERT_PHONE = '573103311543';

function sendClientVaultReadyWhatsApp({ clientPhone, titleName, audioRegion }) {
  return new Promise((resolve) => {
    const cleanPhone = String(clientPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 8) return resolve({ ok: false, skipped: true });
    const instance = cleanPhone.startsWith('34') ? 'VidemEsp' : EVOLUTION_INSTANCE;
    const audioLabel = audioRegion === 'es' ? 'Castellano (España)' : audioRegion === 'original' ? 'Idioma Original' : 'Español Latino';
    const text = [
      `✦ *¡Tu título solicitado ya está listo en VIDEM 4K!* 🎬🍿`,
      ``,
      `Cargamos *"${titleName}"* en nuestra nube privada de alta velocidad (*Audio ${audioLabel}*).`,
      ``,
      `📺 *Cómo abrirlo ahora mismo en tu televisor:*`,
      `1️⃣ Si tenías la película abierta, pulsa *Atrás* para salir de la ficha.`,
      `2️⃣ Vuelve a entrar al título (espera 2 segundos a que carguen las opciones).`,
      `3️⃣ Selecciona la *Opción #1* en la parte superior.`,
      ``,
      `¡Que disfrutes la función! 🍿`
    ].join('\n');

    const data = JSON.stringify({ number: cleanPhone, text, delay: 500 });
    const req = https.request(`${EVOLUTION_API_URL}/message/sendText/${instance}`, {
      method: 'POST',
      headers: {
        'apikey': EVOLUTION_API_KEY,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode }));
    });
    req.on('error', () => resolve({ ok: false }));
    req.setTimeout(5000, () => { req.destroy(); resolve({ ok: false }); });
    req.write(data);
    req.end();
  });
}

function sendAdminVaultGuideWhatsApp({ titleName, seasonLabel, targetId, mediaType, audioLabel, clientPhone }) {
  return new Promise((resolve) => {
    const dmmPath = mediaType === 'series' ? `show/${targetId}` : `movie/${targetId}`;
    const qEncoded = encodeURIComponent(`${titleName || targetId} ${audioLabel === 'Castellano' ? 'castellano' : 'latino'}`);
    const text = [
      `🔧 *PEDIDO BÓVEDA VIDEM (Carga Manual)*`,
      ``,
      `🎬 *Título:* ${titleName || targetId}${seasonLabel || ''}`,
      `🆔 *IMDb ID:* \`${targetId}\` (${mediaType === 'series' ? 'Serie' : 'Película'})`,
      `🔊 *Audio solicitado:* ${audioLabel}`,
      clientPhone ? `👤 *Cliente:* +${String(clientPhone).replace(/[^0-9]/g, '')}` : `👤 *Origen:* App VIDEM VIP`,
      ``,
      `📌 *PASO 1 — Buscar el Magnet:*`,
      `• Debrid Media Manager (recomendado): https://debridmediamanager.com/${dmmPath}`,
      `• Búsqueda rápida trackers: https://ext.to/browse/?q=${qEncoded}`,
      ``,
      `📌 *PASO 2 — Cargar para TODOS los clientes:*`,
      `1️⃣ Entra a: https://videm.tv/admin`,
      `2️⃣ Abre la pestaña *Operaciones* → baja a *🧲 Inyectar Magnet Manual a Bóveda Global*.`,
      `3️⃣ Pega IMDb ID (\`${targetId}\`), Título, elige *${audioLabel}*, pega el enlace \`magnet:?\` y pulsa *Cargar*.`,
      ``,
      `✅ Quedará en Real-Debrid y en el Stremio de todos los clientes al instante.`
    ].join('\n');

    const data = JSON.stringify({
      number: ADMIN_ALERT_PHONE,
      text,
      delay: 500
    });
    const req = https.request(`${EVOLUTION_API_URL}/message/sendText/${EVOLUTION_INSTANCE}`, {
      method: 'POST',
      headers: {
        'apikey': EVOLUTION_API_KEY,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: b }));
    });
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.setTimeout(5000, () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    req.write(data);
    req.end();
  });
}

function supabaseVaultRequest(path, method = 'GET', body = null) {
  return new Promise((resolve) => {
    const parsed = new URL(SUPABASE_URL + path);
    const bodyStr = body ? JSON.stringify(body) : null;
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation,resolution=merge-duplicates'
    };
    if (bodyStr) headers['Content-Length'] = Buffer.byteLength(bodyStr);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method,
      headers
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: JSON.parse(data) }); }
        catch (e) { resolve({ ok: false, status: res.statusCode, raw: data }); }
      });
    });
    req.on('error', () => resolve({ ok: false }));
    req.setTimeout(3500, () => { req.destroy(); resolve({ ok: false }); });
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function extractInfoHash(magnetOrHash) {
  const str = String(magnetOrHash || '').trim();
  const hexDirect = str.match(/^[a-fA-F0-9]{40}$/);
  if (hexDirect) return hexDirect[0].toLowerCase();
  const btihHex = str.match(/btih:([a-fA-F0-9]{40})/i);
  if (btihHex) return btihHex[1].toLowerCase();
  return null;
}

function queryJson(url, timeoutMs = 6000) {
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
        try { resolve(JSON.parse(data)); }
        catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
  });
}

function rdRequest(method, path, token, formData = null, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const bodyStr = formData ? new URLSearchParams(formData).toString() : null;
    const headers = { 'Authorization': `Bearer ${token}` };
    if (bodyStr) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    const req = https.request({
      hostname: 'api.real-debrid.com',
      path: `/rest/1.0${path}`,
      method,
      headers
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 204) return resolve({ ok: true, status: 204 });
        try { resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: JSON.parse(data) }); }
        catch (e) { resolve({ ok: false, status: res.statusCode, raw: data }); }
      });
    });
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function postForm(url, postData, token) {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const bodyStr = new URLSearchParams(postData).toString();
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(bodyStr)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { resolve({ raw: data, status: res.statusCode }); }
      });
    });
    req.on('error', (e) => resolve({ error: e.message }));
    req.write(bodyStr);
    req.end();
  });
}

module.exports = async (req, res) => {
  // Ruta delegada para la Bóveda 4K móvil (/api/vault-magnets) — mantiene <=12 Serverless Functions en Vercel Hobby
  if (req.query?.mode === 'vault' || String(req.url || '').startsWith('/api/vault-magnets')) {
    return require('../lib/vault-magnets')(req, res);
  }

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const { action, query, imdbId, type, rdToken, titleName, season, episode, preferredAudio, phone } = req.body || req.query || {};
    const effectiveToken = rdToken || DEMO_RD_TOKEN;

    // 1. BUSCADOR DE TÍTULOS CON CARÁTULAS EN ESPAÑOL (TMDB Discover)
    if (action === 'search' || req.method === 'GET') {
      const q = String(query || '').trim();
      if (!q) return res.status(200).json({ results: [] });

      const tmdbSearchUrl = `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(q)}&language=es-MX&page=1&api_key=8265bd1679663a7ea12ac168da84d2e8`;
      const tmdbData = await queryJson(tmdbSearchUrl, 4500);

      const list = (tmdbData?.results || [])
        .filter(item => item.media_type === 'movie' || item.media_type === 'tv')
        .slice(0, 8)
        .map(item => ({
          tmdbId: item.id,
          type: item.media_type === 'tv' ? 'series' : 'movie',
          title: item.title || item.name || '',
          originalTitle: item.original_title || item.original_name || '',
          year: (item.release_date || item.first_air_date || '').slice(0, 4),
          overview: item.overview || 'Sinopsis disponible en la Bóveda VIP.',
          poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : 'https://videm.tv/assets/images/hero-home-theater.jpeg',
          rating: item.vote_average ? item.vote_average.toFixed(1) : '8.5'
        }));

      return res.status(200).json({ results: list });
    }

    // 1.5. LISTAR BÓVEDA COMPARTIDA DE MAGNETS (Para videm.tv/admin)
    if (action === 'list_vault') {
      const listRes = await supabaseVaultRequest('/rest/v1/videm_vault_magnets?active=eq.true&order=created_at.desc&limit=50', 'GET');
      return res.status(200).json({
        success: true,
        tableReady: listRes.ok,
        items: Array.isArray(listRes.data) ? listRes.data : []
      });
    }

    // 1.8. INYECCIÓN MANUAL DE MAGNET EN BÓVEDA COMPARTIDA (Admin Concierge -> Todos los clientes VIDEM)
    if (action === 'inject_magnet') {
      const { magnet, infoHash, audioRegion = 'latam', quality = '1080p', fileIdx = null, filename = '', addedBy = 'admin', notifyPhone = '' } = req.body || {};
      const hash = extractInfoHash(infoHash || magnet);
      if (!hash) {
        return res.status(400).json({ success: false, error: 'Enlace magnet o infoHash inválido (debe contener hash btih de 40 caracteres hexadecimales).' });
      }

      let targetId = imdbId;
      const mediaType = type === 'series' || type === 'tv' ? 'series' : 'movie';
      if (!targetId && req.body?.tmdbId) {
        const detailUrl = `https://api.themoviedb.org/3/${mediaType === 'series' ? 'tv' : 'movie'}/${req.body.tmdbId}/external_ids?api_key=8265bd1679663a7ea12ac168da84d2e8`;
        const ext = await queryJson(detailUrl, 4000);
        targetId = ext?.imdb_id;
      }
      if (!targetId || !/^tt\d+$/i.test(String(targetId).trim())) {
        return res.status(400).json({ success: false, error: 'Se requiere un IMDb ID válido (ej. tt1877830) o seleccionar el título del buscador.' });
      }

      const magnetUri = `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(titleName || 'VIDEM_VAULT')}`;
      const addRes = await postForm('https://api.real-debrid.com/rest/1.0/torrents/addMagnet', { magnet: magnetUri }, effectiveToken);
      if (addRes && addRes.id) {
        await postForm(`https://api.real-debrid.com/rest/1.0/torrents/selectFiles/${addRes.id}`, { files: 'all' }, effectiveToken);
      }

      const vaultPayload = {
        imdb_id: String(targetId).trim(),
        media_type: mediaType,
        season: mediaType === 'series' && season ? parseInt(season, 10) : null,
        episode: mediaType === 'series' && episode ? parseInt(episode, 10) : null,
        title: titleName || targetId,
        info_hash: hash,
        file_idx: fileIdx !== null && fileIdx !== '' ? parseInt(fileIdx, 10) : null,
        filename: filename || null,
        audio_region: ['latam', 'es', 'original'].includes(audioRegion) ? audioRegion : 'latam',
        quality: quality || '1080p',
        source: 'manual_admin',
        added_by: addedBy || 'admin',
        active: true
      };
      const sbRes = await supabaseVaultRequest('/rest/v1/videm_vault_magnets', 'POST', vaultPayload);

      let clientNotified = false;
      if (sbRes.ok && notifyPhone) {
        const waRes = await sendClientVaultReadyWhatsApp({
          clientPhone: notifyPhone,
          titleName: vaultPayload.title,
          audioRegion: vaultPayload.audio_region
        });
        clientNotified = Boolean(waRes.ok);
      }

      return res.status(200).json({
        success: true,
        status: 'injected',
        imdbId: vaultPayload.imdb_id,
        infoHash: hash,
        torrentId: addRes?.id || null,
        savedInSharedVault: sbRes.ok,
        clientNotified,
        message: sbRes.ok
          ? `🧲 ¡Magnet cargado en Bóveda Global para "${vaultPayload.title}"!${clientNotified ? ' 💬 Cliente notificado por WhatsApp.' : ''}`
          : `🧲 Magnet cargado en Real-Debrid (ejecuta scripts/supabase_vault_magnets.sql en Supabase para compartirlo con todos los clientes).`
      });
    }

    // 2. INYECCIÓN AUTOMÁTICA EN LA BÓVEDA REAL-DEBRID (AUTO-CACHÉ AUDIO LATINO / 4K)
    if (action === 'request_vault' || action === 'request_audio') {
      let targetId = imdbId;
      const mediaType = type === 'series' || type === 'tv' ? 'series' : 'movie';
      const seasonNum = Math.max(1, parseInt(season, 10) || 1);
      const episodeNum = Math.max(1, parseInt(episode, 10) || 1);
      const isSpain = preferredAudio ? preferredAudio === 'castellano' : Boolean(phone && /^(\+?34)/.test(String(phone).trim()));
      const seasonLabel = mediaType === 'series' ? ` (Temporada ${seasonNum})` : '';

      // Si recibimos tmdbId en vez de imdbId, resolvemos su IMDb ID
      if (!targetId && req.body.tmdbId) {
        const detailUrl = `https://api.themoviedb.org/3/${mediaType === 'series' ? 'tv' : 'movie'}/${req.body.tmdbId}/external_ids?api_key=8265bd1679663a7ea12ac168da84d2e8`;
        const ext = await queryJson(detailUrl, 4000);
        targetId = ext?.imdb_id;
      }

      if (!targetId) {
        return res.status(400).json({ success: false, error: 'No se pudo identificar el código de la película o serie.' });
      }

      // Buscar torrents en Audio Latino / Dual en múltiples scrapers (incluyendo los no cacheados para forzar caché en Real-Debrid)
      const streamId = mediaType === 'series' ? `${targetId}:${seasonNum}:${episodeNum}` : targetId;
      const langPrimary = isSpain ? 'spanish,latino' : 'latino';
      const peerflixLang = isSpain ? 'es-ES,es-419' : 'es-419';

      const [tLat, pLat, tEsp, tDb] = await Promise.all([
        queryJson(`https://torrentio.strem.fun/language=${langPrimary}%7Cqualityfilter=cam,scr/stream/${mediaType}/${streamId}.json`, 4000),
        queryJson(`https://addon.peerflix.mov/language=${peerflixLang}/stream/${mediaType}/${streamId}.json`, 4000),
        queryJson(`https://torrentio.strem.fun/language=latino,spanish%7Cqualityfilter=cam,scr/stream/${mediaType}/${streamId}.json`, 4000),
        queryJson(`https://torrentsdb.com/stream/${mediaType}/${streamId}.json`, 3800)
      ]);

      const allCandidates = [
        ...(tLat?.streams || []),
        ...(pLat?.streams || []),
        ...(tEsp?.streams || []),
        ...(tDb?.streams || [])
      ].filter(s => s && s.infoHash);

      // Calificar candidatos:
      // - Si action === 'request_audio': exigir Audio Latino / Castellano / Multi-Audio.
      // - Si action === 'request_vault' (Solicitar Título completo): priorizar Latino/Castellano, pero aceptar copia 4K/1080p limpia en idioma original si no hay doblaje.
      const isTitleRequest = action === 'request_vault';
      const scored = allCandidates.map(s => {
        const text = `${s.name || ''} ${s.title || ''} ${s.description || ''}`.toLowerCase();
        let score = 0;
        const isBadLang = /[а-яА-ЯёЁ]|rutracker|vostfr|\bfrench\b|truefrench/i.test(text);
        if (isBadLang) return { s, score: -999 };

        if (/dual[\s._-]*lat|audio[\s._-]*lat|latino|es-419|\blat\b|cinecalidad|pelisenhd|hackstore/i.test(text)) score += 100;
        else if (isSpain && /castellano|es-es|\besp\b|mejortorrent|wolfmax|dontorrent/i.test(text)) score += 100;
        else if (/multi|dual/i.test(text)) score += 35;
        else if (isTitleRequest) score += 20;

        if (score <= 0) return { s, score: 0 };
        if (/2160p|\b4k\b/i.test(text)) score += 15;
        else if (/1080p/i.test(text)) score += 12;
        if (/complete|season|temporada|s0\d|s\d\d/i.test(text) && mediaType === 'series') score += 10;
        const seedMatch = `${s.title || ''} ${s.description || ''}`.match(/👤\s*(\d+)/);
        const seeds = seedMatch ? parseInt(seedMatch[1], 10) : 0;
        score += Math.min(seeds, 50);

        return { s, score, seeds };
      }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

      // Deduplicar hashes y probar hasta los 4 mejores candidatos verificando que REALMENTE esté cacheado o descargando con semillas en Real-Debrid
      const triedHashes = new Set();
      let verifiedBest = null;
      let verifiedTorrentId = null;

      for (const cand of scored) {
        const hash = String(cand.s?.infoHash || '').toLowerCase();
        if (!hash || triedHashes.has(hash)) continue;
        triedHashes.add(hash);
        if (triedHashes.size > 4) break;

        const magnet = `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(titleName || 'VIDEM_VIP_VAULT')}`;
        const addRes = await rdRequest('POST', '/torrents/addMagnet', effectiveToken, { magnet });
        const tId = addRes?.data?.id;
        if (!tId) continue;

        await rdRequest('POST', `/torrents/selectFiles/${tId}`, effectiveToken, { files: 'all' });
        await new Promise(r => setTimeout(r, 650));
        const infoRes = await rdRequest('GET', `/torrents/info/${tId}`, effectiveToken);
        const info = infoRes?.data || {};

        const isInstantCached = info.status === 'downloaded' && Array.isArray(info.links) && info.links.length > 0;
        const isActivelyDownloading = info.status === 'downloading' && (Number(info.seeders || 0) >= 2 || Number(info.progress || 0) >= 15);

        if (isInstantCached || isActivelyDownloading) {
          verifiedBest = { ...cand.s, _instantCached: isInstantCached };
          verifiedTorrentId = tId;
          break;
        } else {
          // Torrent muerto (0 semillas / progress 0%): limpiar de Real-Debrid y probar el siguiente candidato
          await rdRequest('DELETE', `/torrents/delete/${tId}`, effectiveToken);
        }
      }

      if (verifiedBest && verifiedBest.infoHash) {
        const hash = String(verifiedBest.infoHash).toLowerCase();
        const releaseTitle = (verifiedBest.title || verifiedBest.description || '').split('\n')[0] || titleName || targetId;
        const qualityMatch = releaseTitle.match(/(2160p|4k|1080p|720p)/i);
        const detectedQuality = qualityMatch ? (qualityMatch[1].toLowerCase() === '2160p' ? '4K' : qualityMatch[1]) : '1080p';

        // SOLO guardar en Bóveda Compartida si está 100% cacheado/verificado en Real-Debrid (nunca guardar enlaces muertos)
        if (verifiedBest._instantCached) {
          await supabaseVaultRequest('/rest/v1/videm_vault_magnets', 'POST', {
            imdb_id: targetId,
            media_type: mediaType,
            season: mediaType === 'series' ? seasonNum : null,
            episode: mediaType === 'series' ? episodeNum : null,
            title: titleName || releaseTitle,
            info_hash: hash,
            file_idx: Number.isInteger(verifiedBest.fileIdx) ? verifiedBest.fileIdx : null,
            filename: verifiedBest.behaviorHints?.filename || releaseTitle,
            audio_region: isSpain ? 'es' : 'latam',
            quality: detectedQuality,
            source: 'auto_concierge',
            added_by: phone || 'client_pwa',
            active: true
          });
        }

        const audioLabel = isSpain ? 'Castellano' : 'Audio Latino';
        return res.status(200).json({
          success: true,
          status: 'cached',
          instantReady: verifiedBest._instantCached,
          imdbId: targetId,
          infoHash: hash,
          releaseTitle,
          message: verifiedBest._instantCached
            ? `🔊 ¡${audioLabel} verificado y listo al instante para "${titleName || 'Título'}"${seasonLabel}! Ya puedes abrirlo en tu Smart TV.`
            : `🔊 ¡${audioLabel} descargándose en nuestra nube 10 Gbps para "${titleName || 'Título'}"${seasonLabel}! Estará listo en tu Smart TV en 2–5 minutos.`,
          torrentId: verifiedTorrentId
        });
      }

      // Si no hay torrent Latino directo disponible, enviar guía privada al operador por WhatsApp y entregar enlace al cliente
      const audioLabel = isSpain ? 'Castellano' : 'Audio Latino';
      await sendAdminVaultGuideWhatsApp({
        titleName: titleName || 'Título',
        seasonLabel,
        targetId,
        mediaType,
        audioLabel,
        clientPhone: phone
      });
      const waPhone = isSpain ? '34746057776' : '573015568904';
      const waText = `Hola VIDEM VIP, solicito atención técnica para cargar en ${audioLabel}: "${titleName || 'Título'}"${seasonLabel} (ID: ${targetId}).`;
      return res.status(200).json({
        success: true,
        status: 'queued',
        imdbId: targetId,
        waUrl: `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`,
        message: `🔧 No encontramos copia automática en ${audioLabel} para "${titleName || 'Título'}"${seasonLabel}. Ya avisamos a nuestro equipo técnico; también puedes pulsar "Pedir a Conserje" si deseas seguimiento directo.`
      });
    }

    return res.status(400).json({ success: false, error: 'Acción no reconocida' });

  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};

