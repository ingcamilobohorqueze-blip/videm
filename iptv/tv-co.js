/**
 * LISTA PÚBLICA CURADA - TV COLOMBIA (TDT + DEPORTES + CABLE LIBRE)
 * 100% independiente de TREX (sin credenciales privadas, segura para compartir con amigos y clientes).
 *
 * Endpoints:
 * - Lista M3U: https://videm.tv/api/tv-co
 * - Guía EPG (XML puro): https://videm.tv/api/tv-co?epg=xml
 */

const https = require('https');
const zlib = require('zlib');
const config = require('./config');

const PUBLIC_EPG_URL = 'https://videm.tv/epg-co.xml';

let cachedM3U = null;
let lastM3UFetch = 0;
const M3U_TTL_MS = 30 * 60 * 1000; // 30 min

let cachedEpgXml = null;
let lastEpgFetch = 0;
const EPG_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas

function resolveLogo(name) {
  for (const rule of (config.channelCatalog || [])) {
    if (rule.match.test(name) && rule.logo) return rule.logo;
  }
  return '';
}

function buildPublicColombiaM3U() {
  return new Promise((resolve, reject) => {
    https.get('https://iptv-org.github.io/iptv/countries/co.m3u', { timeout: 15000 }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        let out = `#EXTM3U url-tvg="${PUBLIC_EPG_URL}" x-tvg-url="${PUBLIC_EPG_URL}" name="TV Colombia HD (TDT + Deportes)"\n\n`;

        // 1. Señales principales 1080p verificadas de cabeceras nacionales (Caracol, RCN, Canal 1, Win Sports, ESPN 1-7)
        const topChannels = [
          { id: 'Caracol.co', group: '🇨🇴 Nacionales Colombia', name: 'Caracol TV HD', url: 'http://138.121.15.230:9002/CARACOL/index.m3u8' },
          { id: 'RCN.co', group: '🇨🇴 Nacionales Colombia', name: 'Canal RCN HD', url: 'http://138.121.15.230:9002/RCN/index.m3u8' },
          { id: 'Canal.1.co', group: '🇨🇴 Nacionales Colombia', name: 'Canal 1 HD', url: 'http://138.121.15.230:9002/CANAL-UNO/index.m3u8' },
          { id: 'City.TV.co', group: '🇨🇴 Nacionales Colombia', name: 'CityTV Bogotá HD', url: 'http://138.121.15.230:9002/CITY-TV/index.m3u8' },
          { id: 'Señal.Colombia.co', group: '🇨🇴 Nacionales Colombia', name: 'Señal Colombia HD', url: 'http://138.121.15.230:9002/SENAL-COLOMBIA/index.m3u8' },
          { id: 'Win.Sports.co', group: '⚽ Deportes Colombia', name: 'Win Sports HD (Señal 1)', url: 'http://181.78.211.244:8005/play/a0am/index.m3u8' },
          { id: 'Win.Sports.co', group: '⚽ Deportes Colombia', name: 'Win Sports HD (Señal 2)', url: 'http://138.121.15.230:9002/WIN-SPORT/index.m3u8' },
          { id: 'ESPN.co', group: '⚽ Deportes Colombia', name: 'ESPN Colombia HD', url: 'http://181.78.211.244:8005/play/a0b4/index.m3u8' },
          { id: 'ESPN.2.co', group: '⚽ Deportes Colombia', name: 'ESPN 2 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-2/index.m3u8' },
          { id: 'ESPN.3.co', group: '⚽ Deportes Colombia', name: 'ESPN 3 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-3/index.m3u8' },
          { id: 'ESPN.4.co', group: '⚽ Deportes Colombia', name: 'ESPN 4 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-4/index.m3u8' },
          { id: 'ESPN.5.co', group: '⚽ Deportes Colombia', name: 'ESPN 5 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-5/index.m3u8' },
          { id: 'ESPN.6.HD.co', group: '⚽ Deportes Colombia', name: 'ESPN 6 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-6/index.m3u8' },
          { id: 'ESPN.7.HD.co', group: '⚽ Deportes Colombia', name: 'ESPN 7 Colombia HD', url: 'http://138.121.15.230:9002/ESPN-7/index.m3u8' }
        ];

        const addedUrls = new Set();
        topChannels.forEach(c => {
          const logo = resolveLogo(c.name);
          out += `#EXTINF:-1 tvg-id="${c.id}" tvg-name="${c.id}" tvg-logo="${logo}" group-title="${c.group}",${c.name}\n${c.url}\n\n`;
          addedUrls.add(c.url);
        });

        // 2. Resto de canales activos de Colombia (eliminando enlaces muertos/caídos conocidos)
        const deadUrls = new Set([
          'http://38.187.7.252:8000/play/a03d/index.m3u8',
          'http://38.190.100.202:8000/play/a09v/index.m3u8',
          'http://168.196.127.137:6001/play/a095/index.m3u8',
          'http://38.134.250.110:8000/play/a003/index.m3u8',
          'http://181.78.14.26:4000/play/a00d/index.m3u8',
          'http://181.78.14.26:4000/play/a07m/index.m3u8'
        ]);

        const lines = data.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line.startsWith('#EXTINF')) continue;
          if (/\[Geo-blocked\]|\[Not 24\/7\]/i.test(line)) continue;

          let j = i + 1;
          while (j < lines.length && !lines[j].trim().startsWith('http') && !lines[j].trim().startsWith('#EXTINF')) j++;
          const streamUrl = (lines[j] || '').trim();
          if (!streamUrl.startsWith('http') || deadUrls.has(streamUrl) || addedUrls.has(streamUrl) || streamUrl.includes('barinaslive1.boldmss.com')) {
            continue;
          }

          let extinf = line;
          if (streamUrl.includes('181.78.12.119:16123/play/ch19')) {
            extinf = extinf
              .replace(/tvg-id="[^"]*"/, 'tvg-id="ESPN.5.co"')
              .replace(/,Win\+\s*Futbol.*$/i, ',ESPN 5 / Eventos Fútbol (1080p)');
          }

          out += `${extinf}\n${streamUrl}\n\n`;
          addedUrls.add(streamUrl);
        }

        resolve(out);
      });
    }).on('error', reject);
  });
}

function fetchPublicColombiaEpg() {
  return new Promise((resolve, reject) => {
    const req = https.get(config.endpoints.epgColombiaUrl, { timeout: 20000 }, (res) => {
      if (res.statusCode !== 200) return reject(new Error('EPG status ' + res.statusCode));
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          let xml = zlib.gunzipSync(Buffer.concat(chunks)).toString('utf8');
          const aliasMap = {
            'Win.Sports.co': ['WinSports.co@SD'],
            'Caracol.co': ['CaracolTV.co@SD'],
            'RCN.co': ['CanalRCN.co@SD'],
            'Canal.1.co': ['Canal1.co@SD'],
            'City.TV.co': ['CitytvBogota.co@SD'],
            'Señal.Colombia.co': ['SenalColombia.co@SD'],
            'Canal.Capital.co': ['CanalCapital.co@SD'],
            'Canal.Trece.co': ['Trece.co@SD'],
            'Canal.TRO.co': ['CanalTRO.co@SD'],
            'Teleantioquia.co': ['Teleantioquia.co@SD'],
            'TELEMEDELLIN.co': ['Telemedellin.co@SD'],
            'Telepacifico.co': ['Telepacifico.co@SD'],
            'Telecaribe.co': ['Telecaribe.co@SD'],
            'Telecafé.co': ['Telecafe.co@SD'],
            'CableNoticias.co': ['Cablenoticias.co@SD'],
            'NTN24.co': ['NTN24.co@SD'],
            'ESPN.co': ['ESPNLatinAmerica.us@Colombia'],
            'ESPN.2.co': ['ESPN2LatinAmerica.us@Colombia'],
            'STAR.CHANNEL.co': ['StarChannel.co@SD'],
            'Warner.Channel.co': ['WarnerChannel.us@Colombia'],
            'A&amp;E.co': ['AELatinAmerica.us@Panregional'],
            'AXN.co': ['AXNLatinAmerica.us@Andes'],
            'Universal.TV.co': ['UniversalTVLatinAmerica.us@Colombia'],
            'Studio.Universal.co': ['StudioUniversalLatinAmerica.us@Colombia'],
            'TNT.co': ['TNTLatinAmerica.us@Colombia'],
            'TNT.Novelas.co': ['TNTNovelas.us@Colombia', 'TNTNovelas.us@ColombiaHD'],
            'RCN.Novelas.co': ['RCNNovelas.co@SD'],
            'Cinecanal.co': ['Cinecanal.us@Panregional'],
            'Space.co': ['Space.ar@Panregional'],
            'Discovery.Channel.co': ['DiscoveryChannelLatinAmerica.us@Panregional'],
            'History.Channel.co': ['HistoryLatinAmerica.us@Panregional'],
            'TLC.co': ['TLCLatinAmerica.us@Panregional'],
            'Comedy.Central.co': ['ComedyCentralLatinAmerica.us@Panregional'],
            'E!.Entertainment.TV.co': ['ELatinAmerica.us@Colombia'],
            'Disney.Channel.co': ['DisneyChannelLatinAmerica.ar@Panregional', 'DisneyChannelLatinAmerica.ar@Center'],
            'DISNEY.JUNIOR.co': ['DisneyJrLatinAmerica.ar@North', 'DisneyJrLatinAmerica.ar@NorthHD'],
            'Cartoon.Network.co': ['CartoonNetworkLatinAmerica.us@NorthAtlantic'],
            'Nick.co': ['NickelodeonLatinAmerica.us@Panregional'],
            'Nick.Jr.co': ['NickJrLatinAmerica.us@Panregional']
          };

          for (const [srcId, aliases] of Object.entries(aliasMap)) {
            const escaped = srcId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const chMatch = xml.match(new RegExp(`<channel id="${escaped}">([\\s\\S]*?)<\\/channel>`));
            if (chMatch) {
              const extraChannels = aliases.map(a => `<channel id="${a}">${chMatch[1]}</channel>`).join('');
              xml = xml.replace(chMatch[0], chMatch[0] + extraChannels);
            }
            const progRegex = new RegExp(`<programme ([^>]*?)channel="${escaped}"([\\s\\S]*?)<\\/programme>`, 'g');
            xml = xml.replace(progRegex, (full, before, after) => {
              const clones = aliases.map(a => `<programme ${before}channel="${a}"${after}</programme>`).join('');
              return full + clones;
            });
          }
          resolve(xml);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout EPG')); });
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const reqUrl = (req && req.url) ? req.url : '';

  if (reqUrl.includes('epg=xml') || reqUrl.includes('epg=1')) {
    const sendXml = (status, xml) => {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=7200, stale-while-revalidate=86400');
      if (res.status && res.send) return res.status(status).send(xml);
      res.writeHead(status, { 'Content-Type': 'application/xml; charset=utf-8' });
      res.end(xml);
    };
    const now = Date.now();
    if (cachedEpgXml && (now - lastEpgFetch < EPG_TTL_MS)) return sendXml(200, cachedEpgXml);
    try {
      cachedEpgXml = await fetchPublicColombiaEpg();
      lastEpgFetch = now;
      return sendXml(200, cachedEpgXml);
    } catch (e) {
      if (cachedEpgXml) return sendXml(200, cachedEpgXml);
      return sendXml(500, '<?xml version="1.0" encoding="UTF-8"?><tv></tv>');
    }
  }

  const sendM3U = (status, text) => {
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=7200');
    if (res.status && res.send) return res.status(status).send(text);
    res.writeHead(status, { 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8' });
    res.end(text);
  };

  const now = Date.now();
  if (cachedM3U && (now - lastM3UFetch < M3U_TTL_MS)) return sendM3U(200, cachedM3U);

  try {
    cachedM3U = await buildPublicColombiaM3U();
    lastM3UFetch = now;
    return sendM3U(200, cachedM3U);
  } catch (e) {
    if (cachedM3U) return sendM3U(200, cachedM3U);
    return sendM3U(500, '#EXTM3U\n# Error generando lista TV Colombia');
  }
};
