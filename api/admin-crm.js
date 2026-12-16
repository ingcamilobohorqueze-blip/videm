const https = require('https');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const TOKEN_SECRET = process.env.VIDEM_ADMIN_SECRET || 'videm_levanna_rbac_hmac_2026_secret_key';
const PASS_SALT = 'videm_rbac_v1:';

// Esquema oficial de precios, costos intocables y comisiones (sincronizado con calculadora-costos-comisiones.html)
// Utilidad Neta = price - rawCost - backend - gateway (Backend es intocable, no hace parte de la utilidad)
// Comerciales: 50% ES / 40% CO & US (misma comisión en venta nueva y mantenimiento: renewal_rate = 1.00)
// Aliados: Activación Única (50% ES / 40% CO-US solo Mes 1) | Creador Recurrente (20% recurrente, resto al comercial)
const PRICING_RULES = {
  ES: {
    currency: 'EUR',
    entity: 'levanna_llc',
    commRate: 0.50,
    creatorRate: 0.20,
    plans: {
      'Pase Mensual Flex': { days: 30,  price: 9.99,  rawCost: 4.00,  backend: 1.50,  gateway: 0.50, label: '9,99 €' },
      'Trimestral VIP':    { days: 90,  price: 27.99, rawCost: 9.00,  backend: 3.50,  gateway: 1.25, label: '27,99 €' },
      'Semestral VIP':     { days: 180, price: 49.99, rawCost: 16.00, backend: 6.00,  gateway: 2.00, label: '49,99 €' },
      'Anual Fundadores':  { days: 365, price: 89.99, rawCost: 32.00, backend: 10.00, gateway: 3.50, label: '89,99 €' },
      'Demo VIP':          { days: 1,   price: 0,     rawCost: 0,     backend: 0,     gateway: 0,    label: 'Cortesía' }
    }
  },
  CO: {
    currency: 'COP',
    entity: 'levanna_sas',
    commRate: 0.40,
    creatorRate: 0.20,
    plans: {
      'Pase Mensual Flex': { days: 30,  price: 55000,  rawCost: 18500,  backend: 6500,  gateway: 2500,  label: '$55.000 COP' },
      'Trimestral VIP':    { days: 90,  price: 145000, rawCost: 42000,  backend: 15000, gateway: 6000,  label: '$145.000 COP' },
      'Semestral VIP':     { days: 180, price: 240000, rawCost: 74000,  backend: 26000, gateway: 9000,  label: '$240.000 COP' },
      'Anual Fundadores':  { days: 365, price: 440000, rawCost: 148000, backend: 42000, gateway: 16000, label: '$440.000 COP' },
      'Demo VIP':          { days: 1,   price: 0,      rawCost: 0,      backend: 0,     gateway: 0,     label: 'Cortesía' }
    }
  },
  US: {
    currency: 'USD',
    entity: 'levanna_llc',
    commRate: 0.40,
    creatorRate: 0.20,
    plans: {
      'Pase Mensual Flex': { days: 30,  price: 14.99,  rawCost: 4.50,  backend: 2.00,  gateway: 0.75, label: '$14.99 USD' },
      'Trimestral VIP':    { days: 90,  price: 39.99,  rawCost: 10.15, backend: 4.50,  gateway: 1.50, label: '$39.99 USD' },
      'Semestral VIP':     { days: 180, price: 69.99,  rawCost: 18.00, backend: 8.00,  gateway: 2.35, label: '$69.99 USD' },
      'Anual Fundadores':  { days: 365, price: 119.99, rawCost: 36.00, backend: 14.00, gateway: 3.80, label: '$119.99 USD' },
      'Demo VIP':          { days: 1,   price: 0,      rawCost: 0,     backend: 0,     gateway: 0,    label: 'Cortesía' }
    }
  }
};

function roundCurrency(amount, currency) {
  return currency === 'COP' ? Math.round(amount) : Math.round(amount * 100) / 100;
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(PASS_SALT + String(password)).digest('hex');
}

// Fallback local si las tablas SQL aún no se han ejecutado en Supabase
const FALLBACK_USERS = [
  { id: '00000000-0000-0000-0000-000000000001', username: 'camilo', full_name: 'Camilo Bohórquez (Super Admin)', email: 'ing.camilobohorqueze@gmail.com', role: 'superadmin', tier: 'owner', region: 'ALL', renewal_rate: 1.0, advisor_code: 'VIDEM-HQ', pass_hash: hashPassword('VidemAdmin2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000002', username: 'natalia', full_name: 'Natalia Arias (Finanzas & Control)', email: 'mona_arias@hotmail.com', role: 'finance_ops', tier: 'finance', region: 'ALL', renewal_rate: 1.0, advisor_code: 'LEVANNA-FIN', pass_hash: hashPassword('NataliaVidem2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000003', username: 'espana', full_name: 'Socio España (Operación ES)', email: null, role: 'advisor', tier: 'partner_es', region: 'ES', renewal_rate: 1.0, advisor_code: 'ES-SOCIO', pass_hash: hashPassword('VidemES2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000004', username: 'colombia', full_name: 'Asesor Colombia & USA', email: null, role: 'advisor', tier: 'sales_co_us', region: 'CO', renewal_rate: 1.0, advisor_code: 'CO-ASESOR', pass_hash: hashPassword('VidemCO2026!'), active: true }
];

function signToken(payload) {
  const data = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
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

    const req = https.request({
      hostname: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      method,
      headers
    }, (res) => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => {
        try {
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: raw ? JSON.parse(raw) : null });
        } catch (e) {
          resolve({ ok: false, status: res.statusCode, raw });
        }
      });
    });
    req.on('error', (err) => resolve({ ok: false, status: 500, error: err.message }));
    if (payload) req.write(payload);
    req.end();
  });
}

// Calcula el costo mínimo real en Real-Debrid para cubrir N días acumulados de bono por referido
// Tarifas base RD: 180d = 16€, 90d = 9€, 30d = 4€ (equivalentes oficiales VIDEM en COP y USD)
const RD_RATES = {
  EUR: { d180: 16, d90: 9, d30: 4 },
  COP: { d180: 74000, d90: 42000, d30: 18500 },
  USD: { d180: 18, d90: 10.15, d30: 4.50 }
};

function computeOptimalRdReserve(daysPending, currency = 'EUR') {
  let d = Math.max(0, Number(daysPending) || 0);
  if (d === 0) return 0;
  const r = RD_RATES[currency] || RD_RATES.EUR;
  let total = 0;
  while (d >= 180) { total += r.d180; d -= 180; }
  while (d >= 90)  { total += r.d90;  d -= 90;  }
  while (d > 0)    { total += r.d30;  d -= 30;  }
  return Number(total.toFixed(2));
}

function sanitizeClientForAdvisor(c) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    region: c.region,
    currency: c.currency,
    entity: c.entity,
    plan: c.plan,
    price_amount: c.price_amount,
    price_label: c.price_label,
    audio_region: c.audio_region,
    status: c.status,
    source_type: c.source_type,
    advisor_id: c.advisor_id,
    referral_code: c.referral_code,
    start_date: c.start_date,
    end_date: c.end_date,
    approved_by: c.approved_by,
    approved_at: c.approved_at,
    created_at: c.created_at
    // NUNCA exponer stremio_user, stremio_pass, rd_email, rd_username_suggested, rd_token ni notes técnicas al asesor
  };
}

function buildRdUsernameSuggestion(stremioEmail) {
  return String(stremioEmail || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 24);
}

function computePaymentSplit({ region, plan, paymentType, advisor, ally, isReferralFirstMonth }) {
  const regConfig = PRICING_RULES[region] || PRICING_RULES.CO;
  const planConfig = regConfig.plans[plan] || regConfig.plans['Pase Mensual Flex'];
  const flexPlan = regConfig.plans['Pase Mensual Flex'];
  if (!planConfig || planConfig.price <= 0) {
    return { rdCost: 0, backendCost: 0, gatewayFee: 0, netProfit: 0, advisorComm: 0, allyComm: 0 };
  }

  const curr = regConfig.currency;
  const rdCost = roundCurrency(planConfig.rawCost || 0, curr);
  const backendCost = roundCurrency(planConfig.backend || 0, curr);
  const gatewayFee = roundCurrency(planConfig.gateway || 0, curr);
  const netProfit = roundCurrency(Math.max(0, planConfig.price - rdCost - backendCost - gatewayFee), curr);

  // Base repartible: en referido Mes 1, el plan 1 Mes Flex da 0 comisión (cubre mes gratis);
  // en planes largos (>30d), se descuenta primero el costo del mes gratis (RD + Backend) y se reparte el excedente.
  let distributable = netProfit;
  if (isReferralFirstMonth && paymentType === 'new') {
    if ((planConfig.days || 30) <= 30) {
      return { rdCost, backendCost, gatewayFee, netProfit, advisorComm: 0, allyComm: 0 };
    }
    const freeMonthCost = roundCurrency((flexPlan.rawCost || 0) + (flexPlan.backend || 0), curr);
    distributable = roundCurrency(Math.max(0, netProfit - freeMonthCost), curr);
  }

  let advisorComm = 0;
  let allyComm = 0;

  if (ally && ally.tier === 'ally_one_shot') {
    // Aliado Activación Única: cobra comisión completa de entrada 1 sola vez; desde Mes 2 cobra el Comercial
    if (paymentType === 'new') {
      allyComm = roundCurrency(distributable * regConfig.commRate, curr);
      advisorComm = 0;
    } else {
      allyComm = 0;
      advisorComm = advisor ? roundCurrency(distributable * regConfig.commRate, curr) : 0;
    }
  } else if (ally && ally.tier === 'ally_creator') {
    // Aliado Creador Recurrente: 20% recurrente siempre; Comercial de mantenimiento cobra el resto hasta el techo
    allyComm = roundCurrency(distributable * regConfig.creatorRate, curr);
    const maintRate = Math.max(0, regConfig.commRate - regConfig.creatorRate);
    advisorComm = advisor ? roundCurrency(distributable * maintRate, curr) : 0;
  } else if (advisor) {
    // Comercial estándar / Socio España: 50% ES, 40% CO/US (100% igual en venta nueva y mantenimiento)
    const rateMult = paymentType === 'renewal' && advisor.renewal_rate != null ? Number(advisor.renewal_rate) : 1.0;
    advisorComm = roundCurrency(distributable * regConfig.commRate * rateMult, curr);
  }

  return { rdCost, backendCost, gatewayFee, netProfit, advisorComm, allyComm };
}

function sendJson(res, status, payload) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (res.status && res.json) return res.status(status).json(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const parsedUrl = new URL(req.url || '', 'http://localhost');
  const body = req.body || {};
  const action = body.action || parsedUrl.searchParams.get('action') || '';

  // =========================================================================
  // 1. LOGIN (No requiere token previo)
  // =========================================================================
  if (action === 'login') {
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    if (!username || !password) {
      return sendJson(res, 400, { success: false, error: 'Ingresa usuario y contraseña.' });
    }

    const enteredHash = hashPassword(password);
    // Permitir también claves legacy solo para camilo si se usa clave rápida
    const legacyCamiloMatch = username === 'camilo' && ['VidemAdmin2026!', 'videm2026', 'camilo2026'].includes(password);

    let dbReady = true;
    let user = null;

    const sbRes = await sbRequest(`/rest/v1/team_members?username=eq.${encodeURIComponent(username)}&active=eq.true&limit=1`);
    if (sbRes.ok && Array.isArray(sbRes.data)) {
      user = sbRes.data[0] || null;
    } else {
      dbReady = false;
      user = FALLBACK_USERS.find(u => u.username === username && u.active) || null;
    }

    if (!user || (user.pass_hash !== enteredHash && !legacyCamiloMatch)) {
      return sendJson(res, 401, { success: false, error: 'Usuario o contraseña incorrectos.' });
    }

    const sessionUser = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      tier: user.tier,
      region: user.region,
      renewal_rate: Number(user.renewal_rate),
      advisor_code: user.advisor_code
    };

    const token = signToken(sessionUser);
    return sendJson(res, 200, { success: true, token, user: sessionUser, dbReady });
  }

  // =========================================================================
  // 2. AUTENTICACIÓN PARA TODAS LAS DEMÁS ACCIONES
  // =========================================================================
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : (body.token || '');
  const currentUser = verifyToken(bearerToken);

  if (!currentUser) {
    return sendJson(res, 401, { success: false, error: 'Sesión expirada o no autorizada. Inicia sesión nuevamente.' });
  }

  const isSuperAdmin = currentUser.role === 'superadmin';
  const isFinance = currentUser.role === 'finance_ops';
  const isPrivileged = isSuperAdmin || isFinance;
  const isAdvisor = currentUser.role === 'advisor';

  // =========================================================================
  // 3. BOOTSTRAP (Carga completa filtrada por rol)
  // =========================================================================
  if (action === 'bootstrap') {
    const [teamRes, clientsRes, paymentsRes, referralsRes, expensesRes] = await Promise.all([
      sbRequest('/rest/v1/team_members?select=id,username,full_name,email,role,tier,region,renewal_rate,advisor_code,active,created_at&order=created_at.asc'),
      isAdvisor
        ? sbRequest(`/rest/v1/crm_clients?advisor_id=eq.${encodeURIComponent(currentUser.id)}&order=created_at.desc`)
        : sbRequest('/rest/v1/crm_clients?order=created_at.desc'),
      isAdvisor
        ? sbRequest(`/rest/v1/crm_payments?advisor_id=eq.${encodeURIComponent(currentUser.id)}&order=created_at.desc`)
        : sbRequest('/rest/v1/crm_payments?order=created_at.desc'),
      isPrivileged
        ? sbRequest('/rest/v1/crm_referrals?order=created_at.desc')
        : Promise.resolve({ ok: true, data: [] }),
      isPrivileged
        ? sbRequest('/rest/v1/crm_expenses?order=paid_at.desc')
        : Promise.resolve({ ok: true, data: [] })
    ]);

    const dbReady = teamRes.ok && clientsRes.ok && paymentsRes.ok;
    if (!dbReady) {
      return sendJson(res, 200, {
        success: true,
        dbReady: false,
        user: currentUser,
        pricing: PRICING_RULES,
        team: isPrivileged ? FALLBACK_USERS.map(({ pass_hash, ...rest }) => rest) : [],
        clients: [],
        payments: [],
        referrals: [],
        expenses: [],
        rdBonusReserveEur: 0
      });
    }

    const rawClients = Array.isArray(clientsRes.data) ? clientsRes.data : [];
    const clients = isAdvisor ? rawClients.map(sanitizeClientForAdvisor) : rawClients;
    const payments = Array.isArray(paymentsRes.data) ? paymentsRes.data : [];
    const referrals = Array.isArray(referralsRes.data) ? referralsRes.data : [];
    const expenses = Array.isArray(expensesRes.data) ? expensesRes.data : [];
    const team = isPrivileged && Array.isArray(teamRes.data) ? teamRes.data : [];

    // Calcular reserva exacta "No Tocar" para bonos RD pendientes y Fondo Backend acumulado por moneda
    const rdBonusReserveByCurrency = { COP: 0, EUR: 0, USD: 0 };
    const rdBonusDaysByCurrency = { COP: 0, EUR: 0, USD: 0 };
    const backendFundByCurrency = { COP: 0, EUR: 0, USD: 0 };
    const approvedReferralsCountByClient = {};
    let rdBonusReserveEur = 0;
    let totalBonusDaysPending = 0;

    if (isPrivileged) {
      rawClients.forEach(c => {
        const pendingDays = Number(c.referral_bonus_days_pending || 0);
        if (pendingDays > 0) {
          const curr = ['COP', 'EUR', 'USD'].includes(c.currency) ? c.currency : 'EUR';
          totalBonusDaysPending += pendingDays;
          rdBonusDaysByCurrency[curr] += pendingDays;
          rdBonusReserveByCurrency[curr] = Number((rdBonusReserveByCurrency[curr] + computeOptimalRdReserve(pendingDays, curr)).toFixed(2));
          rdBonusReserveEur = Number((rdBonusReserveEur + computeOptimalRdReserve(pendingDays, 'EUR')).toFixed(2));
        }
      });

      // Fondo Backend acumulado (pagos aprobados menos gastos de categoría Backend/Infra)
      payments.forEach(p => {
        if (p.status !== 'approved') return;
        const curr = ['COP', 'EUR', 'USD'].includes(p.currency) ? p.currency : 'COP';
        const regCfg = PRICING_RULES[p.region] || (curr === 'EUR' ? PRICING_RULES.ES : (curr === 'USD' ? PRICING_RULES.US : PRICING_RULES.CO));
        const planCfg = regCfg.plans[p.plan];
        const beAmt = Number(p.backend_amount || (planCfg ? planCfg.backend : 0) || 0);
        backendFundByCurrency[curr] = roundCurrency(backendFundByCurrency[curr] + beAmt, curr);
      });
      expenses.forEach(e => {
        if (e.category === 'Backend/Infra' && ['COP', 'EUR', 'USD'].includes(e.currency)) {
          backendFundByCurrency[e.currency] = roundCurrency(backendFundByCurrency[e.currency] - Number(e.amount || 0), e.currency);
        }
      });

      // Conteo de referidos aprobados por cliente (para insignia ⭐ Candidato a Aliado cuando >= 6)
      referrals.forEach(r => {
        if (r.status === 'approved_pending_rd' || r.status === 'provisioned_rd') {
          approvedReferralsCountByClient[r.referrer_client_id] = (approvedReferralsCountByClient[r.referrer_client_id] || 0) + 1;
        }
      });
    }

    return sendJson(res, 200, {
      success: true,
      dbReady: true,
      user: currentUser,
      pricing: PRICING_RULES,
      team,
      clients,
      payments,
      referrals,
      expenses,
      rdBonusReserveEur,
      rdBonusReserveByCurrency,
      rdBonusDaysByCurrency,
      backendFundByCurrency,
      approvedReferralsCountByClient,
      totalBonusDaysPending
    });
  }

  // =========================================================================
  // 4. CREAR CLIENTE + PAGO ASOCIADO
  // =========================================================================
  if (action === 'create_client') {
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const region = ['CO', 'ES', 'US'].includes(body.region) ? body.region : (currentUser.region !== 'ALL' ? currentUser.region : 'CO');
    const plan = String(body.plan || 'Semestral VIP').trim();
    const audioRegion = body.audio_region === 'es' ? 'es' : 'latam';
    const gateway = String(body.gateway || (region === 'CO' ? 'Transferencia' : 'Stripe')).trim();
    const reference = String(body.reference || '').trim();

    if (!name || !phone) {
      return sendJson(res, 400, { success: false, error: 'Nombre y WhatsApp son obligatorios.' });
    }

    const regCfg = PRICING_RULES[region] || PRICING_RULES.CO;
    const planCfg = regCfg.plans[plan] || regCfg.plans['Pase Mensual Flex'];

    // Obtener equipo para resolver asesor (y regla España 100% cartera cuñado)
    const teamRes = await sbRequest('/rest/v1/team_members?active=eq.true');
    const team = Array.isArray(teamRes.data) ? teamRes.data : [];

    let sourceType = ['advisor', 'referral', 'organic', 'flyer', 'ally_one_shot', 'ally_creator'].includes(body.source_type) ? body.source_type : 'organic';
    let advisorId = body.advisor_id || null;
    let allyId = (sourceType === 'ally_one_shot' || sourceType === 'ally_creator') ? (body.ally_id || null) : null;

    if (isAdvisor) {
      sourceType = body.referred_by_client_id ? 'referral' : 'advisor';
      advisorId = currentUser.id;
      allyId = null;
    } else if (region === 'ES' && !advisorId) {
      // Regla: Cartera de España pertenece 100% al Socio España
      const esPartner = team.find(t => t.tier === 'partner_es' || (t.role === 'advisor' && t.region === 'ES'));
      if (esPartner) advisorId = esPartner.id;
    }

    const advisorObj = team.find(t => t.id === advisorId) || null;
    const allyObj = team.find(t => t.id === allyId) || null;
    const referredByClientId = sourceType === 'referral' ? (body.referred_by_client_id || null) : null;
    const isReferralFirstMonth = Boolean(referredByClientId);

    // Candado anti auto-referido: verificar que el referente no tenga el mismo WhatsApp
    if (referredByClientId) {
      const refChk = await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(referredByClientId)}&limit=1`);
      const referrerClient = Array.isArray(refChk.data) ? refChk.data[0] : null;
      if (referrerClient) {
        const cleanNew = phone.replace(/[^0-9]/g, '');
        const cleanRef = String(referrerClient.phone || '').replace(/[^0-9]/g, '');
        if (cleanNew.length >= 7 && cleanNew === cleanRef) {
          return sendJson(res, 400, { success: false, error: 'Bloqueado (Anti-fraude): no se permite auto-referido con el mismo número de WhatsApp.' });
        }
      }
    }

    // Estado inicial: Asesores SIEMPRE crean en 'Pendiente Pago' (requiere aprobación de Natalia).
    // Natalia y Camilo pueden crear directo como Activo o Pendiente Pago.
    const requestedStatus = String(body.status || 'Pendiente Pago');
    const initialStatus = isAdvisor ? 'Pendiente Pago' : requestedStatus;
    const isDirectApproved = isPrivileged && (initialStatus === 'Activo' || initialStatus === 'Demo');

    const now = new Date();
    const endDate = new Date(now.getTime() + (planCfg.days || 30) * 24 * 60 * 60 * 1000).toISOString();
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const clientId = 'cli-' + Date.now();
    const referralCode = 'VIDEM-' + name.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4) + randomCode;

    const stremioUser = isPrivileged ? (body.stremio_user || `vip.${randomCode}@videm.tv`) : `vip.${randomCode}@videm.tv`;
    const stremioPass = isPrivileged ? (body.stremio_pass || `Videm4K.${randomCode}!`) : `Videm4K.${randomCode}!`;
    const rdEmail = isPrivileged ? (body.rd_email || 'ing.camilobohorqueze@gmail.com') : '';
    const rdUsernameSuggested = buildRdUsernameSuggestion(stremioUser);
    const rdToken = isPrivileged ? String(body.rd_token || '').trim() : '';

    const clientRow = {
      id: clientId,
      name,
      phone,
      region,
      currency: regCfg.currency,
      entity: regCfg.entity,
      plan,
      price_amount: Number(body.price_amount != null ? body.price_amount : planCfg.price),
      price_label: body.price_label || planCfg.label,
      audio_region: audioRegion,
      stremio_user: stremioUser,
      stremio_pass: stremioPass,
      rd_email: rdEmail,
      rd_username_suggested: rdUsernameSuggested,
      rd_token: rdToken,
      status: initialStatus,
      source_type: sourceType,
      advisor_id: advisorId,
      ally_id: allyId,
      referred_by_client_id: referredByClientId,
      referral_code: referralCode,
      referral_bonus_days_pending: 0,
      start_date: now.toISOString(),
      end_date: endDate,
      notes: String(body.notes || `Creado por ${currentUser.full_name} el ${now.toLocaleDateString('es-CO')}.`),
      created_by: currentUser.username,
      approved_by: isDirectApproved ? currentUser.username : null,
      approved_at: isDirectApproved ? now.toISOString() : null
    };

    const insClient = await sbRequest('/rest/v1/crm_clients', 'POST', clientRow);
    if (!insClient.ok) {
      return sendJson(res, 500, { success: false, error: 'Error al guardar cliente en Supabase.', detail: insClient.data || insClient.raw });
    }

    // Crear registro de pago (excepto si es Demo de cortesía)
    let createdPayment = null;
    if (plan !== 'Demo VIP' && clientRow.price_amount > 0) {
      const split = computePaymentSplit({
        region,
        plan,
        paymentType: 'new',
        advisor: advisorObj,
        ally: allyObj,
        isReferralFirstMonth
      });

      const paymentRow = {
        client_id: clientId,
        client_name: name,
        advisor_id: advisorId,
        ally_id: allyId,
        payment_type: 'new',
        plan,
        region,
        entity: regCfg.entity,
        currency: regCfg.currency,
        amount: clientRow.price_amount,
        gateway,
        reference,
        status: isDirectApproved ? 'approved' : 'pending',
        is_referral_first_month: isReferralFirstMonth,
        rd_cost_amount: split.rdCost,
        backend_amount: split.backendCost,
        gateway_fee_amount: split.gatewayFee,
        net_profit_amount: split.netProfit,
        commission_amount: split.advisorComm,
        commission_status: split.advisorComm > 0 ? 'pending_payout' : 'none',
        ally_commission_amount: split.allyComm,
        ally_commission_status: split.allyComm > 0 ? 'pending_payout' : 'none',
        approved_by: isDirectApproved ? currentUser.username : null,
        approved_at: isDirectApproved ? now.toISOString() : null,
        created_by: currentUser.username
      };

      const insPay = await sbRequest('/rest/v1/crm_payments', 'POST', paymentRow);
      createdPayment = Array.isArray(insPay.data) ? insPay.data[0] : null;

      // Si es referido efectivo (plan mensual o superior)
      if (referredByClientId) {
        await sbRequest('/rest/v1/crm_referrals', 'POST', {
          referrer_client_id: referredByClientId,
          referred_client_id: clientId,
          payment_id: createdPayment?.id || null,
          bonus_days: 30,
          status: isDirectApproved ? 'approved_pending_rd' : 'pending_approval',
          approved_by: isDirectApproved ? currentUser.username : null,
          approved_at: isDirectApproved ? now.toISOString() : null
        });

        // Si se aprobó directo, sumar +30 días al cliente referente de inmediato
        if (isDirectApproved) {
          await applyReferralBonusToReferrer(referredByClientId, 30);
        }
      }
    }

    return sendJson(res, 200, {
      success: true,
      client: isAdvisor ? sanitizeClientForAdvisor(clientRow) : clientRow,
      payment: createdPayment
    });
  }

  // =========================================================================
  // 5. REGISTRAR RENOVACIÓN (Asesor la deja pendiente; Natalia/Camilo aprueban)
  // =========================================================================
  if (action === 'register_renewal') {
    const clientId = String(body.client_id || '').trim();
    const plan = String(body.plan || 'Pase Mensual Flex').trim();
    const gateway = String(body.gateway || 'Transferencia').trim();
    const reference = String(body.reference || '').trim();

    const cRes = await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(clientId)}&limit=1`);
    const client = Array.isArray(cRes.data) ? cRes.data[0] : null;
    if (!client) return sendJson(res, 404, { success: false, error: 'Cliente no encontrado.' });
    if (isAdvisor && client.advisor_id !== currentUser.id) {
      return sendJson(res, 403, { success: false, error: 'No tienes permiso sobre este cliente.' });
    }

    const regCfg = PRICING_RULES[client.region] || PRICING_RULES.CO;
    const planCfg = regCfg.plans[plan] || regCfg.plans['Pase Mensual Flex'];

    let advisorObj = null;
    let allyObj = null;
    if (client.advisor_id) {
      const aRes = await sbRequest(`/rest/v1/team_members?id=eq.${encodeURIComponent(client.advisor_id)}&limit=1`);
      advisorObj = Array.isArray(aRes.data) ? aRes.data[0] : null;
    }
    if (client.ally_id) {
      const alRes = await sbRequest(`/rest/v1/team_members?id=eq.${encodeURIComponent(client.ally_id)}&limit=1`);
      allyObj = Array.isArray(alRes.data) ? alRes.data[0] : null;
    }

    const split = computePaymentSplit({
      region: client.region,
      plan,
      paymentType: 'renewal',
      advisor: advisorObj,
      ally: allyObj,
      isReferralFirstMonth: false // En renovaciones SIEMPRE aplica mantenimiento (50% ES, 40% CO/US)
    });

    const approveNow = isPrivileged && body.approve_now !== false;
    const now = new Date();

    const payRes = await sbRequest('/rest/v1/crm_payments', 'POST', {
      client_id: client.id,
      client_name: client.name,
      advisor_id: client.advisor_id,
      ally_id: client.ally_id || null,
      payment_type: 'renewal',
      plan,
      region: client.region,
      entity: client.entity || regCfg.entity,
      currency: client.currency || regCfg.currency,
      amount: Number(body.amount != null ? body.amount : planCfg.price),
      gateway,
      reference,
      status: approveNow ? 'approved' : 'pending',
      is_referral_first_month: false,
      rd_cost_amount: split.rdCost,
      backend_amount: split.backendCost,
      gateway_fee_amount: split.gatewayFee,
      net_profit_amount: split.netProfit,
      commission_amount: split.advisorComm,
      commission_status: split.advisorComm > 0 ? 'pending_payout' : 'none',
      ally_commission_amount: split.allyComm,
      ally_commission_status: split.allyComm > 0 ? 'pending_payout' : 'none',
      approved_by: approveNow ? currentUser.username : null,
      approved_at: approveNow ? now.toISOString() : null,
      created_by: currentUser.username
    });

    if (approveNow) {
      const baseMs = Math.max(Date.now(), new Date(client.end_date).getTime() || Date.now());
      const newEnd = new Date(baseMs + (planCfg.days || 30) * 24 * 60 * 60 * 1000).toISOString();
      await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(client.id)}`, 'PATCH', {
        plan,
        status: 'Activo',
        end_date: newEnd,
        approved_by: currentUser.username,
        approved_at: now.toISOString(),
        updated_at: now.toISOString()
      });
    }

    return sendJson(res, 200, { success: true, payment: Array.isArray(payRes.data) ? payRes.data[0] : null });
  }

  // =========================================================================
  // 5B. TRACKER COMERCIAL SNIPER (videm.tv/tracker — acceso para todo el equipo)
  // =========================================================================
  if (action === 'tracker_summary') {
    const weekStart = getTrackerMondayIso(body.week || req.query.week);
    const [mRes, pRes] = await Promise.all([
      sbRequest(`/rest/v1/sniper_weekly_metrics?week_start=eq.${weekStart}&select=*`),
      sbRequest(`/rest/v1/sniper_prospects?week_start=eq.${weekStart}&order=created_at.desc&select=*`)
    ]);

    const missing = (!mRes.ok && (mRes.status === 404 || JSON.stringify(mRes.data || mRes.raw || '').toLowerCase().includes('does not exist')))
      || (!pRes.ok && (pRes.status === 404 || JSON.stringify(pRes.data || pRes.raw || '').toLowerCase().includes('does not exist')));

    const metricsMap = {
      CO: emptyTrackerMetric(weekStart, 'CO'),
      ES: emptyTrackerMetric(weekStart, 'ES'),
      US: emptyTrackerMetric(weekStart, 'US')
    };
    if (!missing && mRes.ok && Array.isArray(mRes.data)) {
      for (const row of mRes.data) {
        if (metricsMap[row.region]) metricsMap[row.region] = row;
      }
    }

    return sendJson(res, 200, {
      success: true,
      needs_sql: missing,
      week_start: weekStart,
      user: currentUser,
      metrics: metricsMap,
      prospects: (!missing && pRes.ok && Array.isArray(pRes.data)) ? pRes.data : []
    });
  }

  if (action === 'tracker_upsert_metrics') {
    const weekStart = getTrackerMondayIso(body.week_start);
    const region = ['CO', 'ES', 'US'].includes(body.region) ? body.region : 'CO';
    const row = {
      week_start: weekStart,
      region,
      contacts_ring1: Math.max(0, parseInt(body.contacts_ring1, 10) || 0),
      contacts_ring2: Math.max(0, parseInt(body.contacts_ring2, 10) || 0),
      demos_activated: Math.max(0, parseInt(body.demos_activated, 10) || 0),
      closed_sales: Math.max(0, parseInt(body.closed_sales, 10) || 0),
      active_allies: Math.max(0, parseInt(body.active_allies, 10) || 0),
      referrals_generated: Math.max(0, parseInt(body.referrals_generated, 10) || 0),
      flyers_delivered: Math.max(0, parseInt(body.flyers_delivered, 10) || 0),
      monday_meeting_done: Boolean(body.monday_meeting_done),
      wednesday_curation_done: Boolean(body.wednesday_curation_done),
      thursday_concierge_done: Boolean(body.thursday_concierge_done),
      friday_video_done: Boolean(body.friday_video_done),
      notes: String(body.notes || '').slice(0, 2000),
      updated_by: currentUser.username,
      updated_at: new Date().toISOString()
    };

    const upRes = await sbRequest(
      '/rest/v1/sniper_weekly_metrics?on_conflict=week_start,region',
      'POST',
      row,
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );
    if (!upRes.ok) return sendJson(res, 500, { success: false, error: 'No se pudo guardar en Supabase.' });
    return sendJson(res, 200, { success: true, metric: Array.isArray(upRes.data) ? upRes.data[0] : row });
  }

  if (action === 'tracker_add_prospect') {
    if (!body.name || !String(body.name).trim()) {
      return sendJson(res, 400, { success: false, error: 'El nombre del contacto o aliado es obligatorio.' });
    }
    const row = {
      week_start: getTrackerMondayIso(body.week_start),
      region: ['CO', 'ES', 'US'].includes(body.region) ? body.region : 'CO',
      name: String(body.name).trim().slice(0, 140),
      contact: String(body.contact || '').trim().slice(0, 100),
      ring: body.ring === 'anillo2' ? 'anillo2' : 'anillo1',
      category: String(body.category || 'Círculo Cercano').trim().slice(0, 60),
      status: ['Pendiente', 'Contactado', 'Demo 2h', 'Cerrado', 'Aliado Activo', 'Pausado'].includes(body.status) ? body.status : 'Pendiente',
      flyers_given: Math.max(0, parseInt(body.flyers_given, 10) || 0),
      notes: String(body.notes || '').trim().slice(0, 500),
      owner_username: currentUser.username
    };
    const ins = await sbRequest('/rest/v1/sniper_prospects', 'POST', row);
    if (!ins.ok) return sendJson(res, 500, { success: false, error: 'No se pudo guardar el objetivo Sniper.' });
    return sendJson(res, 200, { success: true, prospect: Array.isArray(ins.data) ? ins.data[0] : row });
  }

  if (action === 'tracker_update_prospect') {
    if (!body.id) return sendJson(res, 400, { success: false, error: 'ID requerido.' });
    const patch = { updated_at: new Date().toISOString() };
    if (body.status && ['Pendiente', 'Contactado', 'Demo 2h', 'Cerrado', 'Aliado Activo', 'Pausado'].includes(body.status)) {
      patch.status = body.status;
    }
    if (body.flyers_given !== undefined) patch.flyers_given = Math.max(0, parseInt(body.flyers_given, 10) || 0);
    if (body.notes !== undefined) patch.notes = String(body.notes).slice(0, 500);
    const upd = await sbRequest(`/rest/v1/sniper_prospects?id=eq.${encodeURIComponent(body.id)}`, 'PATCH', patch);
    if (!upd.ok) return sendJson(res, 500, { success: false, error: 'No se pudo actualizar.' });
    return sendJson(res, 200, { success: true, prospect: Array.isArray(upd.data) ? upd.data[0] : patch });
  }

  if (action === 'tracker_delete_prospect') {
    if (!body.id) return sendJson(res, 400, { success: false, error: 'ID requerido.' });
    const del = await sbRequest(`/rest/v1/sniper_prospects?id=eq.${encodeURIComponent(body.id)}`, 'DELETE');
    if (!del.ok) return sendJson(res, 500, { success: false, error: 'No se pudo eliminar.' });
    return sendJson(res, 200, { success: true });
  }

  // =========================================================================
  // 6. ACCIONES EXCLUSIVAS DE NATALIA (FINANZAS) Y CAMILO (SUPER ADMIN)
  // =========================================================================
  if (!isPrivileged) {
    return sendJson(res, 403, { success: false, error: 'Acción restringida únicamente a Finanzas (Natalia) o Super Admin.' });
  }

  if (action === 'approve_payment') {
    const paymentId = String(body.payment_id || '').trim();
    const pRes = await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(paymentId)}&limit=1`);
    const payment = Array.isArray(pRes.data) ? pRes.data[0] : null;
    if (!payment) return sendJson(res, 404, { success: false, error: 'Pago no encontrado.' });
    if (payment.status === 'approved') return sendJson(res, 200, { success: true, message: 'Ya estaba aprobado.' });

    const now = new Date();
    await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(paymentId)}`, 'PATCH', {
      status: 'approved',
      approved_by: currentUser.username,
      approved_at: now.toISOString()
    });

    // Actualizar cliente
    const cRes = await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(payment.client_id)}&limit=1`);
    const client = Array.isArray(cRes.data) ? cRes.data[0] : null;
    if (client) {
      const regCfg = PRICING_RULES[client.region] || PRICING_RULES.CO;
      const planCfg = regCfg.plans[payment.plan] || regCfg.plans['Pase Mensual Flex'];
      const baseMs = payment.payment_type === 'renewal'
        ? Math.max(Date.now(), new Date(client.end_date).getTime() || Date.now())
        : Date.now();
      const newEnd = new Date(baseMs + (planCfg.days || 30) * 24 * 60 * 60 * 1000).toISOString();

      await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(client.id)}`, 'PATCH', {
        status: 'Activo',
        plan: payment.plan,
        end_date: newEnd,
        approved_by: currentUser.username,
        approved_at: now.toISOString(),
        updated_at: now.toISOString()
      });

      // Si había un referido pendiente vinculado a este pago, aprobarlo y sumar +30d al referente
      const refRes = await sbRequest(`/rest/v1/crm_referrals?payment_id=eq.${encodeURIComponent(paymentId)}&status=eq.pending_approval`);
      if (Array.isArray(refRes.data) && refRes.data.length > 0) {
        const ref = refRes.data[0];
        await sbRequest(`/rest/v1/crm_referrals?id=eq.${encodeURIComponent(ref.id)}`, 'PATCH', {
          status: 'approved_pending_rd',
          approved_by: currentUser.username,
          approved_at: now.toISOString()
        });
        await applyReferralBonusToReferrer(ref.referrer_client_id, ref.bonus_days || 30);
      }
    }

    return sendJson(res, 200, { success: true });
  }

  if (action === 'reject_payment') {
    const paymentId = String(body.payment_id || '').trim();
    await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(paymentId)}`, 'PATCH', {
      status: 'rejected',
      commission_status: 'none',
      approved_by: currentUser.username,
      approved_at: new Date().toISOString()
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'pay_commissions') {
    const paymentIds = Array.isArray(body.payment_ids) ? body.payment_ids : [];
    const advisorName = String(body.advisor_name || 'Asesor Comercial').trim();
    const payoutRole = body.payout_role === 'ally' ? 'ally' : 'advisor';
    const note = String(body.note || '').trim();
    if (paymentIds.length === 0) return sendJson(res, 400, { success: false, error: 'Selecciona al menos una comisión.' });

    const now = new Date().toISOString();
    const totalsByPocket = {};

    for (const pid of paymentIds) {
      const pRes = await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(pid)}&limit=1`);
      const p = Array.isArray(pRes.data) ? pRes.data[0] : null;
      if (payoutRole === 'ally') {
        if (p && p.ally_commission_status === 'pending_payout' && Number(p.ally_commission_amount) > 0) {
          const key = `${p.entity || 'levanna_sas'}|${p.currency || 'COP'}`;
          totalsByPocket[key] = (totalsByPocket[key] || 0) + Number(p.ally_commission_amount);
        }
        await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(pid)}`, 'PATCH', {
          ally_commission_status: 'paid',
          ally_commission_paid_at: now,
          ally_commission_paid_by: currentUser.username,
          ally_commission_payout_note: note
        });
      } else {
        if (p && p.commission_status === 'pending_payout' && Number(p.commission_amount) > 0) {
          const key = `${p.entity || 'levanna_sas'}|${p.currency || 'COP'}`;
          totalsByPocket[key] = (totalsByPocket[key] || 0) + Number(p.commission_amount);
        }
        await sbRequest(`/rest/v1/crm_payments?id=eq.${encodeURIComponent(pid)}`, 'PATCH', {
          commission_status: 'paid',
          commission_paid_at: now,
          commission_paid_by: currentUser.username,
          commission_payout_note: note
        });
      }
    }

    // Descontar automáticamente del bolsillo correspondiente en crm_expenses
    for (const [key, totalAmt] of Object.entries(totalsByPocket)) {
      const [entity, currency] = key.split('|');
      if (totalAmt > 0) {
        await sbRequest('/rest/v1/crm_expenses', 'POST', {
          entity,
          currency,
          category: 'Comisiones',
          provider_name: `${payoutRole === 'ally' ? 'Aliado' : 'Comisiones'} · ${advisorName}`,
          amount: Number(totalAmt.toFixed(2)),
          description: note || `Liquidación automática de ${paymentIds.length} comisión(es)`,
          paid_by: currentUser.username,
          paid_at: now
        });
      }
    }

    return sendJson(res, 200, { success: true, count: paymentIds.length });
  }

  if (action === 'reconcile_balance') {
    const entity = body.entity === 'levanna_llc' ? 'levanna_llc' : 'levanna_sas';
    const currency = ['COP', 'EUR', 'USD'].includes(body.currency) ? body.currency : (entity === 'levanna_sas' ? 'COP' : 'EUR');
    const targetBankBalance = Number(body.target_balance);
    const note = String(body.note || 'Saldo inicial / Conciliación bancaria').trim();

    if (isNaN(targetBankBalance)) {
      return sendJson(res, 400, { success: false, error: 'Ingresa un saldo numérico válido.' });
    }

    // Calcular saldo bancario actual registrado en Supabase para esta moneda (antes de reserva RD)
    const [pRes, eRes] = await Promise.all([
      sbRequest(`/rest/v1/crm_payments?currency=eq.${currency}&status=eq.approved&select=amount`),
      sbRequest(`/rest/v1/crm_expenses?currency=eq.${currency}&select=amount`)
    ]);
    const currentIn = (Array.isArray(pRes.data) ? pRes.data : []).reduce((s, r) => s + Number(r.amount || 0), 0);
    const currentOut = (Array.isArray(eRes.data) ? eRes.data : []).reduce((s, r) => s + Number(r.amount || 0), 0);
    const currentBankBalance = currentIn - currentOut;
    const delta = Number((targetBankBalance - currentBankBalance).toFixed(2));

    if (Math.abs(delta) < 0.01) {
      return sendJson(res, 200, { success: true, delta: 0, message: 'El saldo ya coincide exactamente.' });
    }

    const now = new Date().toISOString();
    if (delta > 0) {
      await sbRequest('/rest/v1/crm_payments', 'POST', {
        client_id: null,
        client_name: '⚖️ Ajuste / Saldo Inicial',
        advisor_id: null,
        payment_type: 'new',
        plan: 'Conciliación Bancaria',
        region: currency === 'COP' ? 'CO' : (currency === 'EUR' ? 'ES' : 'US'),
        entity,
        currency,
        amount: delta,
        gateway: 'Conciliación',
        reference: note,
        status: 'approved',
        is_referral_first_month: false,
        commission_amount: 0,
        commission_status: 'none',
        approved_by: currentUser.username,
        approved_at: now,
        created_by: currentUser.username
      });
    } else {
      await sbRequest('/rest/v1/crm_expenses', 'POST', {
        entity,
        currency,
        category: 'Conciliación',
        provider_name: '⚖️ Ajuste / Conciliación Bancaria',
        amount: Math.abs(delta),
        description: note,
        paid_by: currentUser.username,
        paid_at: now
      });
    }

    return sendJson(res, 200, { success: true, delta, newBankBalance: targetBankBalance });
  }

  if (action === 'provision_referral_rd') {
    const referrerClientId = String(body.referrer_client_id || '').trim();
    const realCost = Number(body.real_cost != null ? body.real_cost : (body.real_cost_eur || 0));
    const currency = ['COP', 'EUR', 'USD'].includes(body.currency) ? body.currency : 'EUR';
    const entity = currency === 'COP' ? 'levanna_sas' : 'levanna_llc';
    const note = String(body.note || 'Recarga bloque Real-Debrid por bonos de referido').trim();
    const now = new Date().toISOString();

    await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(referrerClientId)}`, 'PATCH', {
      referral_bonus_days_pending: 0,
      updated_at: now
    });
    await sbRequest(`/rest/v1/crm_referrals?referrer_client_id=eq.${encodeURIComponent(referrerClientId)}&status=eq.approved_pending_rd`, 'PATCH', {
      status: 'provisioned_rd',
      provisioned_at: now
    });

    if (realCost > 0) {
      await sbRequest('/rest/v1/crm_expenses', 'POST', {
        entity,
        currency,
        category: 'Real-Debrid',
        provider_name: 'Real-Debrid (Bonos Referidos)',
        amount: realCost,
        description: note,
        paid_by: currentUser.username,
        paid_at: now
      });
    }
    return sendJson(res, 200, { success: true });
  }

  if (action === 'create_expense') {
    const entity = body.entity === 'levanna_llc' ? 'levanna_llc' : 'levanna_sas';
    const currency = ['COP', 'EUR', 'USD'].includes(body.currency) ? body.currency : (entity === 'levanna_sas' ? 'COP' : 'EUR');
    const amount = Number(body.amount || 0);
    const provider_name = String(body.provider_name || '').trim();
    const category = String(body.category || 'Real-Debrid').trim();
    const description = String(body.description || '').trim();

    if (!provider_name || amount <= 0) {
      return sendJson(res, 400, { success: false, error: 'Proveedor y monto mayor a 0 son obligatorios.' });
    }

    const expRes = await sbRequest('/rest/v1/crm_expenses', 'POST', {
      entity,
      currency,
      category,
      provider_name,
      amount,
      description,
      paid_by: currentUser.username,
      paid_at: new Date().toISOString()
    });
    return sendJson(res, 200, { success: true, expense: Array.isArray(expRes.data) ? expRes.data[0] : null });
  }

  if (action === 'update_client') {
    const clientId = String(body.id || '').trim();
    const updates = { updated_at: new Date().toISOString() };
    const allowed = ['name', 'phone', 'plan', 'status', 'audio_region', 'stremio_user', 'stremio_pass', 'rd_email', 'rd_username_suggested', 'rd_token', 'end_date', 'notes', 'advisor_id'];
    allowed.forEach(k => {
      if (body[k] !== undefined) updates[k] = body[k];
    });
    if (updates.stremio_user && !updates.rd_username_suggested) {
      updates.rd_username_suggested = buildRdUsernameSuggestion(updates.stremio_user);
    }

    const uRes = await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(clientId)}`, 'PATCH', updates);
    return sendJson(res, 200, { success: uRes.ok, client: Array.isArray(uRes.data) ? uRes.data[0] : null });
  }

  if (action === 'delete_client') {
    if (!isSuperAdmin) return sendJson(res, 403, { success: false, error: 'Solo Super Admin puede eliminar clientes.' });
    const clientId = String(body.id || '').trim();
    await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(clientId)}`, 'DELETE');
    return sendJson(res, 200, { success: true });
  }

  if (action === 'create_team_member') {
    const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const full_name = String(body.full_name || '').trim();
    const password = String(body.password || '').trim();
    const tier = ['owner', 'finance', 'partner_es', 'sales_co_us', 'ally_one_shot', 'ally_creator'].includes(body.tier) ? body.tier : 'sales_co_us';
    const isAllyTier = tier === 'ally_one_shot' || tier === 'ally_creator';
    const role = isAllyTier ? 'ally' : (isSuperAdmin && ['superadmin', 'finance_ops', 'advisor', 'ally'].includes(body.role) ? body.role : 'advisor');
    const region = ['ALL', 'ES', 'CO', 'US'].includes(body.region) ? body.region : 'CO';
    const renewal_rate = Number(body.renewal_rate != null ? body.renewal_rate : 1.0);
    const advisor_code = String(body.advisor_code || `${region}-${username.toUpperCase()}`).trim();

    if (!username || !full_name || password.length < 4) {
      return sendJson(res, 400, { success: false, error: 'Usuario, nombre completo y contraseña (mín. 4 caracteres) son obligatorios.' });
    }

    const ins = await sbRequest('/rest/v1/team_members', 'POST', {
      username,
      full_name,
      email: body.email || null,
      role,
      tier,
      region,
      renewal_rate,
      advisor_code,
      pass_hash: hashPassword(password),
      active: true
    });
    if (!ins.ok) {
      return sendJson(res, 400, { success: false, error: 'No se pudo crear el miembro (verifica si el usuario o código ya existe).' });
    }
    return sendJson(res, 200, { success: true, member: Array.isArray(ins.data) ? ins.data[0] : null });
  }

  return sendJson(res, 400, { success: false, error: 'Acción no reconocida: ' + action });
};

function getTrackerMondayIso(dateStr) {
  const d = dateStr ? new Date(String(dateStr) + 'T12:00:00Z') : new Date();
  if (Number.isNaN(d.getTime())) return getTrackerMondayIso(null);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function emptyTrackerMetric(weekStart, region) {
  return {
    week_start: weekStart,
    region,
    contacts_ring1: 0,
    contacts_ring2: 0,
    demos_activated: 0,
    closed_sales: 0,
    active_allies: 0,
    referrals_generated: 0,
    flyers_delivered: 0,
    monday_meeting_done: false,
    wednesday_curation_done: false,
    thursday_concierge_done: false,
    friday_video_done: false,
    notes: '',
    updated_by: null,
    updated_at: null
  };
}

async function applyReferralBonusToReferrer(referrerClientId, bonusDays) {
  const rRes = await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(referrerClientId)}&limit=1`);
  const refClient = Array.isArray(rRes.data) ? rRes.data[0] : null;
  if (!refClient) return;

  const baseMs = Math.max(Date.now(), new Date(refClient.end_date).getTime() || Date.now());
  const newEnd = new Date(baseMs + bonusDays * 24 * 60 * 60 * 1000).toISOString();
  const newPendingDays = Number(refClient.referral_bonus_days_pending || 0) + bonusDays;
  const noteLine = `\n[${new Date().toLocaleDateString('es-CO')}] 🎁 +${bonusDays} días agregados por referido efectivo (Total bono pendiente RD: ${newPendingDays}d).`;

  await sbRequest(`/rest/v1/crm_clients?id=eq.${encodeURIComponent(referrerClientId)}`, 'PATCH', {
    end_date: newEnd,
    referral_bonus_days_pending: newPendingDays,
    notes: (refClient.notes || '') + noteLine,
    updated_at: new Date().toISOString()
  });
}
