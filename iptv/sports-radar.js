/**
 * RADAR DEPORTIVO VIP - CARTELERA DIARIA INTELIGENTE (Dial 900)
 * Escanea las categorías PPV/Eventos de TREX, filtra únicamente eventos de alta audiencia
 * (Fútbol Colombiano, Selección Colombia, Libertadores, Fútbol Europeo Top, UFC, Boxeo, BKFC y Fórmula 1),
 * prioriza señales en español, sugiere el dial fijo de la parrilla e inyecta el acceso directo en Dial 900.
 */

const http = require('http');
const config = require('./config');

const { host: TREX_HOST, port: TREX_PORT, username: TREX_USER, password: TREX_PASS } = config.credentials;

// Categorías de eventos en vivo en TREX relevantes para deportes VIP (consulta ligera por categoría en paralelo)
const EVENT_CATEGORY_LIST = [
  '2202', // US| ESPN+ PPV VIP
  '2436', // US| SOCCER PPV
  '2456', // ES| SOCCER PPV
  '2460', // LAT| ARG FANATIZ PPV
  '2368', // LAT| VIX PPV MEXICO
  '1520', // ES| DAZN PPV
  '1521', // US| DAZN PPV
  '1592', // UK| UFC/BOXING PPV
  '668',  // NA| PPV & LIVE EVENTS
  '2556', // ES| F1 PPV
  '2528', // UK| EPL PREMIER LEAGUE+ PPV
  '1857'  // UK| TNT SPORTS EVENT
];
const EVENT_CATEGORY_IDS = new Set(EVENT_CATEGORY_LIST);

function fetchEventCategoryStreams(catId, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const req = http.get({
      host: TREX_HOST,
      port: TREX_PORT,
      path: `/player_api.php?username=${TREX_USER}&password=${TREX_PASS}&action=get_live_streams&category_id=${catId}`,
      headers: { 'User-Agent': config.userAgent },
      timeout: timeoutMs
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const arr = JSON.parse(data);
          resolve(Array.isArray(arr) ? arr : []);
        } catch (e) { resolve([]); }
      });
    });
    req.on('error', () => resolve([]));
    req.on('timeout', () => { req.destroy(); resolve([]); });
  });
}

async function fetchVipEventStreamsFast() {
  const batches = await Promise.all(EVENT_CATEGORY_LIST.map(catId => fetchEventCategoryStreams(catId)));
  return batches.flat();
}

const EXCLUSION_RX = /NO EVENT|OFFLINE|ENDED\b|^END\s*[\|:]|\|\s*END\s*\||#####|\bINFO\b|\b24\/7\b|\bUFC\s*\|\s*EVENT\b|WOMEN|FEMENIN|U17|U18|U19|U20|U21|U23|YOUTH|COLLEGE|NCAA|HOCKEY|VOLLEY|CURLING|RUGBY|CRICKET|DARTS|SNOOKER|POOL|BASEBALL|SOFTBALL|BASKET|B[ÀÁA]SQUET|BALONCESTO|NBA|NHL|NFL|MLB|TENNIS|GOLF|SEYCHELLES|ST\.\s*KITTS|TRINIDAD|TOBAGO|MAURITANIA|KENYA|TANZANIA|GHANA|NIGERIA|UGANDA|ZAMBIA|ETHIOPIA|MALTA|BAHRAIN|KUWAIT|SINGAPORE|BANGLADESH|ARMENIA|AZERBAIJAN|BELARUS|JUVENTUD|FUTSAL|REPLAY|REPETICI[ÓO]N|LALIGA\s*SHOW|PROGRAMA\s*#|#\d+\s|HIGHLIGHTS|RESUMEN|PODCAST|PRESS\s*CONFERENCE|WEIGH-IN|PESAJE|PREVIEW\s*SHOW/i;

function isConfirmedTodayOrLive(rawName) {
  // Fecha de hoy en Colombia (UTC-5)
  const nowCO = new Date(Date.now() - 5 * 60 * 60 * 1000);
  const y = nowCO.getUTCFullYear();
  const mIdx = nowCO.getUTCMonth();
  const m = String(mIdx + 1).padStart(2, '0');
  const d = String(nowCO.getUTCDate()).padStart(2, '0');
  const todayISO = `${y}-${m}-${d}`;
  const monthsEn = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const monthsEs = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

  // 1. Si trae fecha explícita YYYY-MM-DD
  const isoMatch = rawName.match(/\b(202\d)-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}` === todayISO;
  }

  // 2. Si trae fecha explícita DD-MM-YYYY
  const dmyMatch = rawName.match(/\b(\d{2})-(\d{2})-(202\d)\b/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}` === todayISO;
  }

  // 3. Si trae fecha explícita DD/MM (ej: F1 España "04/12 10:27")
  const dmSlash = rawName.match(/\b(\d{2})\/(\d{2})\b/);
  if (dmSlash) {
    return dmSlash[1] === d && dmSlash[2] === m;
  }

  // 4. Si trae fecha explícita "04 Dec" / "4 Dic"
  const dMon = rawName.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Ene|Abr|Ago|Dic)\b/i);
  if (dMon) {
    const dayStr = String(parseInt(dMon[1], 10)).padStart(2, '0');
    const monUp = dMon[2].toUpperCase();
    return dayStr === d && (monUp === monthsEn[mIdx] || monUp === monthsEs[mIdx]);
  }

  // 5. Si NO trae fecha explícita, solo aceptar si está marcado explícitamente como LIVE o NEXT
  // (evita canales viejos/repeticiones que TREX dejó sin borrar como "Canelo vs Mbilli" o "Jake Paul")
  return /\b(LIVE|NEXT)\b/i.test(rawName);
}

const PILLARS = [
  {
    key: 'colombia',
    emoji: '🇨🇴',
    label: 'Fútbol Colombiano, Selección & Libertadores',
    rx: /\b(LIGA\s*BETPLAY|COPA\s*BETPLAY|COPA\s*COLOMBIA|SELECCI[ÓO]N\s*COLOMBIA|COLOMBIA\s+VS|VS\.?\s+COLOMBIA|LIBERTADORES|SUDAMERICANA|MILLONARIOS|ATL[EÉ]TICO\s*NACIONAL|AM[EÉ]RICA\s*DE\s*CALI|SANTA\s*FE|JUNIOR\s*DE\s*BARRANQUILLA|ATLETICO\s*JUNIOR|DEPORTES\s*TOLIMA|INDEPENDIENTE\s*MEDELL[IÍ]N|ONCE\s*CALDAS|DEPORTIVO\s*CALI|BUCARAMANGA|DEPORTIVO\s*PASTO|DEPORTIVO\s*PEREIRA|ENVIGADO|LA\s*EQUIDAD|FORTALEZA\s*CEIF|ALIANZA\s*FC)\b/i,
    suggestDials: (name) => {
      if (/LIBERTADORES|SUDAMERICANA/i.test(name)) return '621 ESPN / 622 ESPN 2 / 610 DSPORTS';
      if (/SELECCI[ÓO]N\s*COLOMBIA|COLOMBIA\s+VS|VS\.?\s+COLOMBIA/i.test(name)) return '132 Caracol / 130 RCN / 610 DSPORTS';
      return '601 Win Sports+ HD / 602 Alternas';
    }
  },
  {
    key: 'europa',
    emoji: '🇪🇺',
    label: 'Fútbol Europeo VIP',
    rx: /\b(CHAMPIONS\s*LEAGUE|EUROPA\s*LEAGUE|LALIGA|LA\s*LIGA|PREMIER\s*LEAGUE|REAL\s*MADRID|FC\s*BARCELONA|\bBARCELONA\b|ATL[EÉ]TICO\s*(DE\s*)?MADRID|LIVERPOOL|ARSENAL|MANCHESTER\s*(CITY|UNITED|UTD)|MAN\s*(CITY|UTD)|CHELSEA|TOTTENHAM|NEWCASTLE|BAYERN\s*MUNICH|BORUSSIA\s*DORTMUND|BAYER\s*LEVERKUSEN|INTER\s*(MILAN|DE\s*MIL[ÁA]N)|AC\s*MILAN|JUVENTUS|NAPOLI|AS\s*ROMA|PARIS\s*SAINT|PSG|SEVILLA|ATHLETIC\s*(CLUB|BILBAO)|VILLARREAL|REAL\s*BETIS)\b/i,
    suggestDials: (name) => {
      if (/LALIGA|LA\s*LIGA|REAL\s*MADRID|BARCELONA|ATL[EÉ]TICO|SEVILLA|BETIS|VILLARREAL|ATHLETIC/i.test(name)) {
        return '638 DAZN LaLiga / 625 ESPN Deportes / 610 DSPORTS';
      }
      return '621–624 ESPN 1–4 / 610 DSPORTS';
    }
  },
  {
    key: 'combate',
    emoji: '🥊',
    label: 'Combate (UFC / Boxeo / BKFC)',
    rx: /\b(UFC|BKFC|BARE\s*KNUCKLE|BOXING|BOXEO|MATCHROOM|TOP\s*RANK|DAZN\s*BOXING|PBC|PREMIER\s*BOXING|GOLDEN\s*BOY|QUEENSBERRY|MAIN\s*CARD|FIGHT\s*NIGHT|CANELO|TYSON\s*FURY|USYK|ANTHONY\s*JOSHUA|BIVOL|BETERBIEV|CRAWFORD|INOUE|GERVONTA|BENAVIDEZ)\b/i,
    suggestDials: (name) => {
      if (/UFC/i.test(name)) return '621 ESPN / 625 ESPN Deportes (o PPV en Dial 900)';
      if (/BKFC|BARE\s*KNUCKLE/i.test(name)) return 'Exclusivo PPV — Dial 900';
      return '638 DAZN / 621 ESPN (o PPV en Dial 900)';
    }
  },
  {
    key: 'f1',
    emoji: '🏎️',
    label: 'Fórmula 1',
    rx: /\b(FORMULA\s*1|\bF1\b|GRAND\s*PRIX|GRAN\s*PREMIO)\b/i,
    suggestDials: () => '638 DAZN F1 / 621–624 ESPN / 604 Fox Sports'
  }
];

function format12hCO(totalMinutes) {
  let mins = ((totalMinutes % 1440) + 1440) % 1440;
  let h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function extractColombiaTime(rawName) {
  const text = rawName || '';

  // Offset de zonas horarias respecto a UTC en horas (Colombia = UTC-5)
  const tzOffsets = {
    GMT: 0, UTC: 0, BST: 1, UK: 0,
    CET: 1, CEST: 2,
    EST: -5, ET: -5, EDT: -4,
    CST: -6, CDT: -5,
    MST: -7, MDT: -6,
    PST: -8, PDT: -7,
    ARG: -3, ART: -3, BRT: -3,
    COT: -5, CO: -5
  };

  // 1. Formato 24h o 12h con zona explícita: "20:45 (GMT)", "12:50 EST", "3:00PM ET", "20:55 CET"
  const rxExplicit = /\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*\(?\b(GMT|UTC|BST|CET|CEST|EST|EDT|ET|CST|CDT|MST|MDT|PST|PDT|COT)\b\)?/i;
  const m1 = text.match(rxExplicit);
  if (m1) {
    let h = parseInt(m1[1], 10);
    const min = m1[2] ? parseInt(m1[2], 10) : 0;
    const ampm = (m1[3] || '').toUpperCase();
    const tz = m1[4].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    const tzOff = tzOffsets[tz] !== undefined ? tzOffsets[tz] : 0;
    const coTotalMins = (h * 60 + min) + ((-5 - tzOff) * 60);
    return format12hCO(coTotalMins);
  }

  // 2. Formato "UK 2:00pm" o "UK 19:30"
  const mUk = text.match(/\bUK\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\b/i);
  if (mUk) {
    let h = parseInt(mUk[1], 10);
    const min = mUk[2] ? parseInt(mUk[2], 10) : 0;
    const ampm = (mUk[3] || '').toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return format12hCO((h * 60 + min) - 5 * 60);
  }

  // 2b. Formato España "04/12 10:27" o "04/12 15:11" (CET = UTC+1 -> -6h a CO)
  const mEsDate = text.match(/\b\d{2}\/\d{2}\s+(\d{1,2}):(\d{2})\b/);
  if (mEsDate) {
    const h = parseInt(mEsDate[1], 10);
    const min = parseInt(mEsDate[2], 10);
    return format12hCO((h * 60 + min) - 6 * 60);
  }

  // 3. Formato UEFA europeo sin TZ explícita: "17:45pm" o "20:00pm" (CET/GMT europeo)
  const mEuro = text.match(/\b(1[3-9]|2[0-3]):(\d{2})(?:pm)?\b/i);
  if (mEuro) {
    const h = parseInt(mEuro[1], 10);
    const min = parseInt(mEuro[2], 10);
    // Si viene de categoría europea/UEFA asumimos CET (UTC+1 -> -6h a CO); si no, GMT (-5h)
    const diffHours = /\b(UEFA|ES:|SE:|DK:|DE:|CET)\b/i.test(text) ? -6 : -5;
    return format12hCO((h * 60 + min) + diffHours * 60);
  }

  // 4. Formato US "8pm" / "7:30 PM" (EST = misma hora de Colombia en invierno)
  const mUs = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  if (mUs) {
    let h = parseInt(mUs[1], 10);
    const min = mUs[2] ? parseInt(mUs[2], 10) : 0;
    const ampm = mUs[3].toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return format12hCO(h * 60 + min);
  }

  return null;
}

function cleanEventTitle(rawName) {
  return (rawName || '')
    .replace(/\|\s*8K EXCLUSIVE/gi, '')
    .replace(/\|\s*(US|ES|UK|SE|DK|NO|CA|MX|ARG):\s*[^|]+$/gi, '')
    .replace(/^US\s*\([^)]+\)\s*\|\s*/i, '')
    .replace(/^(LIVE|NEXT)\s*\|\s*/i, '')
    .replace(/^LIVE\s+EVENT\s*\d*\s*[-|:]\s*/i, '')
    .replace(/\|\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+)?\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}:\d{2}\s*(?:AM|PM)?\s*(?:\(?\b(?:GMT|UTC|BST|CET|CEST|EST|EDT|ET|CST|CDT|PST|PDT)\b\)?)\s*(?:\([^)]+\))?/gi, '')
    .replace(/\|\s*\d{2,4}-\d{2}-\d{2,4}\s*\|\s*\d{1,2}:\d{2}\s*\(?(?:GMT|UTC|BST|CET|CEST|EST|EDT|ET|CST)\)?/gi, '')
    .replace(/\|\s*\d{2,4}-\d{2}-\d{2,4}/gi, '')
    .replace(/\b\d{2}\/\d{2}\s+\d{1,2}:\d{2}\b/gi, '')
    .replace(/\bstart:\d{4}-\d{2}-\d{2}.*$/gi, '')
    .replace(/\b\d{1,2}:\d{2}\s*\((?:GMT|UTC|CET|EST|CST)\)/gi, '')
    .replace(/\bUK\s+\d{1,2}(?::\d{2})?\s*(?:AM|PM)?\b/gi, '')
    .replace(/\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/gi, '')
    .replace(/\b\d{1,2}\s*(?:AM|PM)\b/gi, '')
    .replace(/\s*\|\s*all\s*/gi, ' ')
    .replace(/\|\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildDedupeKey(rawName) {
  const cleaned = cleanEventTitle(rawName)
    .toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(EN ESPANOL|ESPANOL|ESP|MATCHDAY|FECHA|ROUND|R\d+|LIVE|NEXT|SOCCER|FOOTBALL|PRELIMS|MAIN CARD|FC|CF|SA|CD|SD|HD|FHD|4K|8K)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(t => t.length >= 3).slice(0, 5);
  return tokens.sort().join('_');
}

function scoreStream(s) {
  const name = (s.name || '').toUpperCase();
  const cat = String(s.category_id);
  let score = 0;
  if (/^LIVE\s*\||\|\s*LIVE\s*\|/i.test(name)) score += 50;
  else if (/^NEXT\s*\||\|\s*NEXT\s*\|/i.test(name)) score += 25;
  if (/ESPAÑOL|ESPANOL|\(ESP\)|\bES:|\bMX:|\bARG:|LAT/i.test(name)) score += 60;
  if (cat === '2202' || cat === '2436' || cat === '1520' || cat === '1592' || cat === '2556') score += 20;
  if (/8K|4K|FHD|RAW|1080|HD/i.test(name)) score += 10;
  return score;
}

function checkStreamQuick(id, timeoutMs = 1400) {
  return new Promise((resolve) => {
    const req = http.get({
      host: TREX_HOST,
      port: TREX_PORT,
      path: `/${TREX_USER}/${TREX_PASS}/${id}.ts`,
      headers: { 'User-Agent': config.userAgent },
      timeout: timeoutMs
    }, (res) => {
      const loc = res.headers.location || '';
      res.destroy();
      resolve(res.statusCode === 302 && loc.length > 0 && !loc.includes('black.ts'));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function detectVipEvents(streams, maxEvents = 12) {
  if (!Array.isArray(streams) || streams.length === 0) return [];

  const grouped = new Map();

  for (const s of streams) {
    const cat = String(s.category_id);
    if (!EVENT_CATEGORY_IDS.has(cat)) continue;

    const rawName = (s.name || '').trim();
    if (!rawName || EXCLUSION_RX.test(rawName)) continue;
    if (!isConfirmedTodayOrLive(rawName)) continue;

    // Debe tener pinta de evento real (LIVE / NEXT / VS / @ / UFC / BKFC / F1 / Grand Prix)
    if (!/\b(LIVE|NEXT|VS\.?|UFC|BKFC|BARE KNUCKLE|BOXING|BOXEO|GRAND PRIX|GRAN PREMIO|F1|FORMULA 1)\b|@/i.test(rawName)) {
      continue;
    }

    let matchedPillar = null;
    for (const p of PILLARS) {
      if (p.rx.test(rawName)) {
        matchedPillar = p;
        break;
      }
    }
    if (!matchedPillar) continue;

    const dedupeKey = `${matchedPillar.key}:${buildDedupeKey(rawName)}`;
    const sc = scoreStream(s);

    const trulyLive = /^LIVE\s*\||\|\s*LIVE\s*\|/i.test(rawName);
    if (!grouped.has(dedupeKey)) {
      grouped.set(dedupeKey, {
        pillar: matchedPillar,
        title: cleanEventTitle(rawName),
        isLive: trulyLive,
        candidates: [{ stream: s, score: sc }]
      });
    } else {
      const g = grouped.get(dedupeKey);
      g.candidates.push({ stream: s, score: sc });
      if (trulyLive) g.isLive = true;
    }
  }

  const events = [];
  for (const g of grouped.values()) {
    g.candidates.sort((a, b) => b.score - a.score);
    const primary = g.candidates[0].stream;
    const backup = g.candidates.length > 1 ? g.candidates[1].stream : null;

    events.push({
      pillarKey: g.pillar.key,
      pillarEmoji: g.pillar.emoji,
      pillarLabel: g.pillar.label,
      title: cleanEventTitle(primary.name),
      timeCO: extractColombiaTime(primary.name),
      isLive: g.isLive,
      isSpanish: /ESPAÑOL|ESPANOL|\(ESP\)|\bES:|\bMX:|\bARG:|LAT/i.test(primary.name || ''),
      suggestedDials: g.pillar.suggestDials(primary.name || ''),
      primaryStream: primary,
      backupStream: backup,
      topScore: g.candidates[0].score
    });
  }

  // Ordenar: LIVE primero, luego por prioridad de categoría y puntaje
  const pillarOrder = { colombia: 1, europa: 2, combate: 3, f1: 4 };
  events.sort((a, b) => {
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    if (pillarOrder[a.pillarKey] !== pillarOrder[b.pillarKey]) {
      return pillarOrder[a.pillarKey] - pillarOrder[b.pillarKey];
    }
    return b.topScore - a.topScore;
  });

  return events.slice(0, maxEvents);
}

async function optimizeAndVerifyVipEvents(streams, maxEvents = 12) {
  const events = detectVipEvents(streams, maxEvents);
  if (events.length === 0) return [];

  // Verificar en paralelo la señal primaria (y promover respaldo si falla)
  await Promise.all(events.map(async (ev) => {
    const okPrimary = await checkStreamQuick(ev.primaryStream.stream_id, 1400);
    ev.verifiedLive = okPrimary;
    if (!okPrimary && ev.backupStream) {
      const okBackup = await checkStreamQuick(ev.backupStream.stream_id, 1400);
      if (okBackup) {
        const tmp = ev.primaryStream;
        ev.primaryStream = ev.backupStream;
        ev.backupStream = tmp;
        ev.verifiedLive = true;
      }
    }
  }));

  return events;
}

function buildWhatsAppCartelera(events) {
  const todayStr = new Date().toLocaleDateString('es-CO', {
    timeZone: 'America/Bogota',
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  if (!events || events.length === 0) {
    return `🏆 *Cartelera Deportiva VIP — ${todayStr}*\n\nHoy no hay eventos PPV destacados (Fútbol Europeo, Liga BetPlay, Libertadores, UFC/Boxeo/BKFC o F1) programados en este momento.\n\n📺 Tus canales deportivos fijos (601 Win+, 610 DSPORTS, 621–625 ESPN, 638 DAZN) siguen activos al 100%.`;
  }

  let msg = `🏆 *Cartelera Deportiva VIP — ${todayStr}*\n`;
  msg += `_Señales optimizadas e inyectadas en el Dial 900 de tu lista VIDEM_\n`;

  const byPillar = {};
  events.forEach(ev => {
    if (!byPillar[ev.pillarKey]) byPillar[ev.pillarKey] = [];
    byPillar[ev.pillarKey].push(ev);
  });

  for (const p of PILLARS) {
    const list = byPillar[p.key];
    if (!list || list.length === 0) continue;
    msg += `\n${p.emoji} *${p.label}*\n`;
    list.forEach(ev => {
      const statusBadge = ev.isLive
        ? '🔴 EN VIVO'
        : (ev.timeCO ? `🕒 ${ev.timeCO} (CO)` : '🕒 HOY');
      const langBadge = ev.isSpanish ? ' [ESP]' : '';
      const checkBadge = ev.verifiedLive ? ' ✅' : '';
      msg += `• ${statusBadge} — *${ev.title}*${langBadge}${checkBadge}\n`;
      msg += `  👉 *Dial 900* (Cartelera VIP) | Fijos: ${ev.suggestedDials}\n`;
    });
  }

  msg += `\n🔄 Dale *Refresh / Actualizar* a tu lista VIDEM en IPTV Expert o TiviMate para abrirlos directo en *🔥 Cartelera VIP de Hoy (Dial 900)*.`;
  return msg;
}

module.exports = {
  fetchVipEventStreamsFast,
  detectVipEvents,
  optimizeAndVerifyVipEvents,
  buildWhatsAppCartelera
};
