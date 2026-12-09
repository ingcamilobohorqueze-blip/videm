const https = require('https');
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://crkkakwpiggnbuwqopsc.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNya2tha3dwaWdnbmJ1d3FvcHNjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MzQzNTg3MSwiZXhwIjoyMTA5MDExODcxfQ.n4yTSUUIC4QL-_UKPJSs2qvPwCNJVoFcf-kbZqEpRo4';
const TOKEN_SECRET = process.env.VIDEM_ADMIN_SECRET || 'videm_levanna_rbac_hmac_2026_secret_key';
const PASS_SALT = 'videm_rbac_v1:';

function hashPassword(password) {
  return crypto.createHash('sha256').update(PASS_SALT + String(password)).digest('hex');
}

const FALLBACK_USERS = [
  { id: '00000000-0000-0000-0000-000000000001', username: 'camilo', full_name: 'Camilo Bohórquez (Super Admin)', role: 'superadmin', region: 'ALL', pass_hash: hashPassword('VidemAdmin2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000002', username: 'natalia', full_name: 'Natalia Arias (Finanzas & Control)', role: 'finance_ops', region: 'ALL', pass_hash: hashPassword('NataliaVidem2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000003', username: 'espana', full_name: 'Socio España (Operación ES)', role: 'advisor', region: 'ES', pass_hash: hashPassword('VidemES2026!'), active: true },
  { id: '00000000-0000-0000-0000-000000000004', username: 'colombia', full_name: 'Asesor Colombia & USA', role: 'advisor', region: 'CO', pass_hash: hashPassword('VidemCO2026!'), active: true }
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
  } catch {
    return null;
  }
}

function sbRequest(reqPath, method = 'GET', body = null, extraHeaders = {}) {
  return new Promise((resolve) => {
    const url = new URL(SUPABASE_URL + reqPath);
    const payload = body ? JSON.stringify(body) : null;
    const headers = {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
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
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try {
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: raw ? JSON.parse(raw) : null });
        } catch {
          resolve({ ok: false, status: res.statusCode, raw });
        }
      });
    });
    req.on('error', (err) => resolve({ ok: false, status: 500, error: err.message }));
    if (payload) req.write(payload);
    req.end();
  });
}

function getMondayIso(dateStr) {
  const d = dateStr ? new Date(dateStr + 'T12:00:00Z') : new Date();
  if (Number.isNaN(d.getTime())) return getMondayIso(null);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function emptyMetric(weekStart, region) {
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

function isMissingTable(res) {
  if (res.ok) return false;
  const msg = JSON.stringify(res.data || res.raw || '').toLowerCase();
  return res.status === 404 || msg.includes('does not exist') || msg.includes('could not find the table');
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = String(req.query.action || (req.body && req.body.action) || '');

  // 1. LOGIN (mismos usuarios de videm.tv/admin)
  if (action === 'login' && req.method === 'POST') {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Usuario y contraseña requeridos.' });
    const uname = String(username).trim().toLowerCase();
    const passHash = hashPassword(password);

    let user = null;
    const dbRes = await sbRequest(`/rest/v1/team_members?username=eq.${encodeURIComponent(uname)}&active=eq.true&select=*`);
    if (dbRes.ok && Array.isArray(dbRes.data) && dbRes.data.length > 0) {
      user = dbRes.data[0];
    } else {
      user = FALLBACK_USERS.find((u) => u.username === uname && u.active);
    }

    if (!user || user.pass_hash !== passHash) {
      return res.status(401).json({ error: 'Credenciales inválidas.' });
    }

    const token = signToken({
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      region: user.region || 'ALL'
    });

    return res.status(200).json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        region: user.region || 'ALL'
      }
    });
  }

  // Verificar token para todas las demás acciones
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const session = verifyToken(token);
  if (!session) {
    return res.status(401).json({ error: 'Sesión expirada o no autorizada.' });
  }

  // 2. RESUMEN SEMANAL + PROSPECTOS SNIPER
  if (action === 'summary' && req.method === 'GET') {
    const weekStart = getMondayIso(req.query.week);
    const [mRes, pRes] = await Promise.all([
      sbRequest(`/rest/v1/sniper_weekly_metrics?week_start=eq.${weekStart}&select=*`),
      sbRequest(`/rest/v1/sniper_prospects?week_start=eq.${weekStart}&order=created_at.desc&select=*`)
    ]);

    if (isMissingTable(mRes) || isMissingTable(pRes)) {
      return res.status(200).json({
        needs_sql: true,
        week_start: weekStart,
        user: session,
        metrics: { CO: emptyMetric(weekStart, 'CO'), ES: emptyMetric(weekStart, 'ES'), US: emptyMetric(weekStart, 'US') },
        prospects: []
      });
    }

    const metricsMap = {
      CO: emptyMetric(weekStart, 'CO'),
      ES: emptyMetric(weekStart, 'ES'),
      US: emptyMetric(weekStart, 'US')
    };
    if (mRes.ok && Array.isArray(mRes.data)) {
      for (const row of mRes.data) {
        if (metricsMap[row.region]) metricsMap[row.region] = row;
      }
    }

    return res.status(200).json({
      needs_sql: false,
      week_start: weekStart,
      user: session,
      metrics: metricsMap,
      prospects: pRes.ok && Array.isArray(pRes.data) ? pRes.data : []
    });
  }

  // 3. GUARDAR / ACTUALIZAR MÉTRICAS SEMANALES
  if (action === 'upsert-metrics' && req.method === 'POST') {
    const body = req.body || {};
    const weekStart = getMondayIso(body.week_start);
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
      updated_by: session.username,
      updated_at: new Date().toISOString()
    };

    const upRes = await sbRequest(
      '/rest/v1/sniper_weekly_metrics?on_conflict=week_start,region',
      'POST',
      row,
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );

    if (!upRes.ok) {
      return res.status(500).json({ error: 'No se pudo guardar en Supabase. Verifica que hayas ejecutado el SQL del tracker.', detail: upRes.data || upRes.raw });
    }
    return res.status(200).json({ ok: true, metric: Array.isArray(upRes.data) ? upRes.data[0] : row });
  }

  // 4. AGREGAR PROSPECTO / ALIADO SNIPER
  if (action === 'add-prospect' && req.method === 'POST') {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) {
      return res.status(400).json({ error: 'El nombre del contacto o aliado es obligatorio.' });
    }
    const row = {
      week_start: getMondayIso(b.week_start),
      region: ['CO', 'ES', 'US'].includes(b.region) ? b.region : 'CO',
      name: String(b.name).trim().slice(0, 140),
      contact: String(b.contact || '').trim().slice(0, 100),
      ring: b.ring === 'anillo2' ? 'anillo2' : 'anillo1',
      category: String(b.category || 'Círculo Cercano').trim().slice(0, 60),
      status: ['Pendiente', 'Contactado', 'Demo 2h', 'Cerrado', 'Aliado Activo', 'Pausado'].includes(b.status) ? b.status : 'Pendiente',
      flyers_given: Math.max(0, parseInt(b.flyers_given, 10) || 0),
      notes: String(b.notes || '').trim().slice(0, 500),
      owner_username: session.username
    };

    const ins = await sbRequest('/rest/v1/sniper_prospects', 'POST', row);
    if (!ins.ok) return res.status(500).json({ error: 'No se pudo guardar el objetivo Sniper.', detail: ins.data || ins.raw });
    return res.status(200).json({ ok: true, prospect: Array.isArray(ins.data) ? ins.data[0] : row });
  }

  // 5. ACTUALIZAR ESTADO / FLYERS DE PROSPECTO
  if (action === 'update-prospect' && req.method === 'POST') {
    const b = req.body || {};
    if (!b.id) return res.status(400).json({ error: 'ID requerido.' });
    const patch = { updated_at: new Date().toISOString() };
    if (b.status && ['Pendiente', 'Contactado', 'Demo 2h', 'Cerrado', 'Aliado Activo', 'Pausado'].includes(b.status)) {
      patch.status = b.status;
    }
    if (b.flyers_given !== undefined) patch.flyers_given = Math.max(0, parseInt(b.flyers_given, 10) || 0);
    if (b.notes !== undefined) patch.notes = String(b.notes).slice(0, 500);

    const upd = await sbRequest(`/rest/v1/sniper_prospects?id=eq.${encodeURIComponent(b.id)}`, 'PATCH', patch);
    if (!upd.ok) return res.status(500).json({ error: 'No se pudo actualizar.' });
    return res.status(200).json({ ok: true, prospect: Array.isArray(upd.data) ? upd.data[0] : patch });
  }

  // 6. ELIMINAR PROSPECTO
  if (action === 'delete-prospect' && req.method === 'POST') {
    const { id } = req.body || {};
    if (!id) return res.status(400).json({ error: 'ID requerido.' });
    const del = await sbRequest(`/rest/v1/sniper_prospects?id=eq.${encodeURIComponent(id)}`, 'DELETE');
    if (!del.ok) return res.status(500).json({ error: 'No se pudo eliminar.' });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: 'Acción no reconocida.' });
};
