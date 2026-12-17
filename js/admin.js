/**
 * VIDEM UNIFIED MULTI-ROLE COMMAND CENTER (v4.0)
 * Roles: Super Admin (Camilo) | Finanzas & Control (Natalia) | Asesor Comercial (ES / CO / US)
 * Backend: /api/admin-crm (Supabase PostgreSQL)
 */

const STORAGE_TOKEN_KEY = 'videm_rbac_token_v1';
const STORAGE_USER_KEY = 'videm_rbac_user_v1';

// Estado global
let authToken = '';
let currentUser = null;
let crmClients = [];
let crmPayments = [];
let crmReferrals = [];
let crmExpenses = [];
let crmTeam = [];
let rdBonusReserveEur = 0;
let rdBonusReserveByCurrency = { COP: 0, EUR: 0, USD: 0 };
let rdBonusDaysByCurrency = { COP: 0, EUR: 0, USD: 0 };
let backendFundByCurrency = { COP: 0, EUR: 0, USD: 0 };
let approvedReferralsCountByClient = {};
let totalBonusDaysPending = 0;
let dbReady = true;
let currentFilter = 'all';
let selectedClientId = null;
let countdownTimerStarted = false;
let clockStarted = false;

let lastDeliveryData = {
  name: 'Invitado Demo',
  phone: '',
  code: '',
  accountName: 'Cuenta Demo VIDEM 4K',
  accountEmail: 'vip.8294@videm.tv'
};

function getApiBase() {
  return (window.location.origin && window.location.origin.startsWith('http')) ? window.location.origin : 'https://videm.tv';
}

async function apiCall(payload) {
  const res = await fetch(`${getApiBase()}/api/admin-crm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.status === 401 && payload.action !== 'login') {
    handleAdminLogout();
    throw new Error('Sesión expirada');
  }
  return data;
}

// =========================================================================
// 1. AUTENTICACIÓN MULTI-ROL
// =========================================================================

function checkExistingAuth() {
  const token = localStorage.getItem(STORAGE_TOKEN_KEY) || sessionStorage.getItem(STORAGE_TOKEN_KEY);
  const userJson = localStorage.getItem(STORAGE_USER_KEY) || sessionStorage.getItem(STORAGE_USER_KEY);
  if (token && userJson) {
    try {
      authToken = token;
      currentUser = JSON.parse(userJson);
      unlockDashboard();
    } catch (e) {
      handleAdminLogout();
    }
  }
}

async function handleAdminLogin() {
  const userEl = document.getElementById('adminUser');
  const passEl = document.getElementById('adminPass');
  const rememberEl = document.getElementById('rememberSession');
  const errorMsg = document.getElementById('authErrorMsg');
  const btn = document.getElementById('btnLoginSubmit');

  const username = (userEl?.value || '').trim().toLowerCase();
  const password = (passEl?.value || '').trim();
  if (!username || !password) return;

  if (btn) btn.disabled = true;
  if (errorMsg) errorMsg.style.display = 'none';

  try {
    const data = await apiCall({ action: 'login', username, password });
    if (!data.success) {
      throw new Error(data.error || 'Credenciales inválidas');
    }

    authToken = data.token;
    currentUser = data.user;
    const store = rememberEl?.checked ? localStorage : sessionStorage;
    store.setItem(STORAGE_TOKEN_KEY, authToken);
    store.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));

    unlockDashboard();
    showToast(`🔓 Bienvenido/a, ${currentUser.full_name}`);
  } catch (err) {
    if (errorMsg) {
      errorMsg.textContent = '⚠️ ' + err.message;
      errorMsg.style.display = 'block';
    }
    passEl?.focus();
    passEl?.select();
  } finally {
    if (btn) btn.disabled = false;
  }
}

function unlockDashboard() {
  const authModal = document.getElementById('adminAuthModal');
  const adminApp = document.getElementById('adminApp');
  if (authModal) authModal.style.display = 'none';
  if (adminApp) adminApp.style.display = 'block';

  setupRoleUI();
  if (!clockStarted) { startLiveClock(); clockStarted = true; }
  if (!countdownTimerStarted) { startLiveCountdowns(); countdownTimerStarted = true; }
  generateAutoClientCredentials();
  refreshBootstrapData(false);
}

function handleAdminLogout() {
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_USER_KEY);
  sessionStorage.removeItem(STORAGE_TOKEN_KEY);
  sessionStorage.removeItem(STORAGE_USER_KEY);
  location.reload();
}

function togglePassVisibility(inputId) {
  const input = document.getElementById(inputId);
  if (input) input.type = input.type === 'password' ? 'text' : 'password';
}

// =========================================================================
// 2. CONFIGURACIÓN DE INTERFAZ Y PESTAÑAS POR ROL
// =========================================================================

function setupRoleUI() {
  const role = currentUser?.role || 'advisor';
  const tabsEl = document.getElementById('roleTabsContainer');
  const badgeEl = document.getElementById('activeUserBadge');
  const subtitleEl = document.getElementById('headerRoleSubtitle');
  const n8nBtn = document.getElementById('btnHeaderN8n');
  const cdnPill = document.getElementById('pillCdnStatus');
  const exportTools = document.getElementById('superAdminExportTools');

  const roleLabels = {
    superadmin: '👑 SUPER ADMIN',
    finance_ops: '💼 FINANZAS & CONTROL',
    advisor: '🤝 PORTAL COMERCIAL'
  };

  if (badgeEl) badgeEl.innerHTML = `<span>${roleLabels[role] || '👤'} · ${escapeHtml(currentUser.full_name)}</span>`;
  if (subtitleEl) subtitleEl.textContent = role === 'finance_ops' ? 'FINANZAS & ACTIVACIONES' : (role === 'advisor' ? 'PORTAL ASESOR COMERCIAL' : 'SUPER ADMIN COMMAND');

  if (n8nBtn) n8nBtn.style.display = role === 'superadmin' ? 'inline-flex' : 'none';
  if (cdnPill) cdnPill.style.display = role === 'advisor' ? 'none' : 'inline-flex';
  if (exportTools) exportTools.style.display = role === 'superadmin' ? 'flex' : 'none';

  let tabs = [];
  if (role === 'superadmin') {
    tabs = [
      { id: 'tab-operations', label: '⚡ Operaciones & Aprovisionar' },
      { id: 'tab-vault', label: '🧲 Bóveda 4K' },
      { id: 'tab-finance', label: '💼 Finanzas & Aprobaciones' },
      { id: 'tab-crm', label: '👥 CRM Clientes' },
      { id: 'tab-commissions', label: '💸 Comisiones & Equipo' },
      { id: 'tab-referrals', label: '🎁 Referidos & Proveedores' }
    ];
  } else if (role === 'finance_ops') {
    // Natalia aterriza directo en su Bandeja de Finanzas & Aprobaciones
    tabs = [
      { id: 'tab-finance', label: '💼 Bandeja Finanzas & Aprobaciones' },
      { id: 'tab-operations', label: '✨ Crear & Aprovisionar (Guía)' },
      { id: 'tab-crm', label: '👥 CRM Clientes' },
      { id: 'tab-commissions', label: '💸 Comisiones & Equipo' },
      { id: 'tab-referrals', label: '🎁 Referidos & Proveedores' }
    ];
  } else {
    // Asesor Comercial: SOLO ventas y su cartera (CERO acceso técnico)
    tabs = [
      { id: 'tab-advisor-sales', label: '📝 Registrar Venta & Mi Cartera' }
    ];
    // Preseleccionar región del asesor
    const advReg = document.getElementById('advClientRegion');
    if (advReg && ['CO', 'ES', 'US'].includes(currentUser.region)) {
      advReg.value = currentUser.region;
    }
  }

  if (tabsEl) {
    tabsEl.innerHTML = tabs.map((t, idx) => `
      <button type="button" class="role-tab-btn ${idx === 0 ? 'active' : ''}" data-tab="${t.id}" onclick="switchTab('${t.id}', this)">
        ${t.label}
      </button>
    `).join('');
  }

  switchTab(tabs[0].id);
  applyVaultDeepLinkFromUrl();
}

function switchTab(tabId, btnEl) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(tabId);
  if (target) target.classList.add('active');

  document.querySelectorAll('.role-tab-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
  });
  if (btnEl) btnEl.classList.add('active');
  if (tabId === 'tab-vault') loadVaultData(false);
}

// =========================================================================
// 3. SINCRONIZACIÓN CON SUPABASE (/api/admin-crm)
// =========================================================================

async function refreshBootstrapData(notify = false) {
  try {
    const data = await apiCall({ action: 'bootstrap' });
    if (!data.success) throw new Error(data.error || 'Error al cargar datos');

    dbReady = Boolean(data.dbReady);
    const setupBanner = document.getElementById('dbSetupBanner');
    if (setupBanner) setupBanner.style.display = dbReady ? 'none' : 'block';

    crmTeam = Array.isArray(data.team) ? data.team : [];
    crmClients = Array.isArray(data.clients) ? data.clients : [];
    crmPayments = Array.isArray(data.payments) ? data.payments : [];
    crmReferrals = Array.isArray(data.referrals) ? data.referrals : [];
    crmExpenses = Array.isArray(data.expenses) ? data.expenses : [];
    rdBonusReserveEur = Number(data.rdBonusReserveEur || 0);
    rdBonusReserveByCurrency = data.rdBonusReserveByCurrency || { COP: 0, EUR: 0, USD: 0 };
    rdBonusDaysByCurrency = data.rdBonusDaysByCurrency || { COP: 0, EUR: 0, USD: 0 };
    backendFundByCurrency = data.backendFundByCurrency || { COP: 0, EUR: 0, USD: 0 };
    approvedReferralsCountByClient = data.approvedReferralsCountByClient || {};
    totalBonusDaysPending = Number(data.totalBonusDaysPending || 0);

    if (currentUser?.role === 'advisor') {
      renderAdvisorDashboard();
    } else {
      populateAdvisorAndReferrerSelects();
      populateLinkTargetAccounts();
      renderFinanceDashboard();
      renderCrmTable();
      renderCommissionsDashboard();
      renderReferralsAndExpenses();
      updateCrmMetrics();
      refreshDemoLiveStatus(false);
    }

    if (notify) showToast('🔄 Datos sincronizados en vivo con Supabase');
  } catch (err) {
    console.error('Bootstrap error:', err);
    if (notify) showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 4. PANEL DE FINANZAS & APROBACIONES (NATALIA & SUPER ADMIN)
// =========================================================================

function formatCurrency(amount, currency) {
  const val = Number(amount || 0);
  if (currency === 'EUR') return val.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  if (currency === 'USD') return '$' + val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' USD';
  return '$' + Math.round(val).toLocaleString('es-CO') + ' COP';
}

function renderFinanceDashboard() {
  // 1. Banner Reserva RD No Tocar (Multi-Moneda: COP, EUR, USD)
  const resEurEl = document.getElementById('kpiRdReserveEur');
  const resDaysEl = document.getElementById('kpiRdReserveDays');
  const resBreakEl = document.getElementById('kpiRdReserveBreakdown');
  const rCop = Number(rdBonusReserveByCurrency.COP || 0);
  const rEur = Number(rdBonusReserveByCurrency.EUR || 0);
  const rUsd = Number(rdBonusReserveByCurrency.USD || 0);
  const dCop = Number(rdBonusDaysByCurrency.COP || 0);
  const dEur = Number(rdBonusDaysByCurrency.EUR || 0);
  const dUsd = Number(rdBonusDaysByCurrency.USD || 0);

  if (resEurEl) resEurEl.textContent = formatCurrency(rdBonusReserveEur, 'EUR');
  if (resDaysEl) resDaysEl.textContent = `${totalBonusDaysPending} días bono pendientes de recarga RD`;
  if (resBreakEl) {
    resBreakEl.innerHTML = `
      <span style="background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); color:#34D399; padding:4px 10px; border-radius:8px;">🇨🇴 COP: ${formatCurrency(rCop, 'COP')} (${dCop}d)</span>
      <span style="background:rgba(0,240,255,0.12); border:1px solid rgba(0,240,255,0.35); color:#00F0FF; padding:4px 10px; border-radius:8px;">🇪🇺 EUR: ${formatCurrency(rEur, 'EUR')} (${dEur}d)</span>
      <span style="background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.35); color:#38BDF8; padding:4px 10px; border-radius:8px;">🇺🇸 USD: ${formatCurrency(rUsd, 'USD')} (${dUsd}d)</span>
    `;
  }

  // 1B. Banner Fondo Backend Intocable (Multi-Moneda)
  const beBreakEl = document.getElementById('kpiBackendFundBreakdown');
  const beCop = Math.max(0, Number(backendFundByCurrency.COP || 0));
  const beEur = Math.max(0, Number(backendFundByCurrency.EUR || 0));
  const beUsd = Math.max(0, Number(backendFundByCurrency.USD || 0));
  if (beBreakEl) {
    beBreakEl.innerHTML = `
      <span style="background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35); color:#34D399; padding:4px 10px; border-radius:8px;">🇨🇴 COP: ${formatCurrency(beCop, 'COP')}</span>
      <span style="background:rgba(0,240,255,0.12); border:1px solid rgba(0,240,255,0.35); color:#00F0FF; padding:4px 10px; border-radius:8px;">🇪🇺 EUR: ${formatCurrency(beEur, 'EUR')}</span>
      <span style="background:rgba(56,189,248,0.14); border:1px solid rgba(56,189,248,0.35); color:#38BDF8; padding:4px 10px; border-radius:8px;">🇺🇸 USD: ${formatCurrency(beUsd, 'USD')}</span>
    `;
  }

  // 2. Totales por Empresa y Moneda (4 Bolsillos: Banco - Reserva RD - Fondo Backend - Comis. Pendientes = Utilidad Libre)
  let sasIn = 0, sasOut = 0, sasCommPend = 0;
  let eurIn = 0, eurOut = 0, eurCommPend = 0;
  let usdIn = 0, usdOut = 0, usdCommPend = 0;

  crmPayments.forEach(p => {
    if (p.status !== 'approved') return;
    const amt = Number(p.amount || 0);
    const advComm = p.commission_status === 'pending_payout' ? Number(p.commission_amount || 0) : 0;
    const allyComm = p.ally_commission_status === 'pending_payout' ? Number(p.ally_commission_amount || 0) : 0;
    const totalPend = advComm + allyComm;
    if (p.currency === 'COP') { sasIn += amt; sasCommPend += totalPend; }
    else if (p.currency === 'EUR') { eurIn += amt; eurCommPend += totalPend; }
    else if (p.currency === 'USD') { usdIn += amt; usdCommPend += totalPend; }
  });

  crmExpenses.forEach(e => {
    const amt = Number(e.amount || 0);
    if (e.currency === 'COP') sasOut += amt;
    else if (e.currency === 'EUR') eurOut += amt;
    else if (e.currency === 'USD') usdOut += amt;
  });

  const pendingPayments = crmPayments.filter(p => p.status === 'pending');

  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  const sasBank = sasIn - sasOut;
  const sasFree = sasBank - rCop - beCop - sasCommPend;
  setTxt('kpiSasNet', formatCurrency(sasFree, 'COP'));
  setTxt('kpiSasDetail', `Banco: ${formatCurrency(sasBank, 'COP')} • RD: -${formatCurrency(rCop, 'COP')} • Backend: -${formatCurrency(beCop, 'COP')} • Comis.: -${formatCurrency(sasCommPend, 'COP')}`);

  const eurBank = eurIn - eurOut;
  const eurFree = eurBank - rEur - beEur - eurCommPend;
  setTxt('kpiLlcEurNet', formatCurrency(eurFree, 'EUR'));
  setTxt('kpiLlcEurDetail', `Banco: ${formatCurrency(eurBank, 'EUR')} • RD: -${formatCurrency(rEur, 'EUR')} • Backend: -${formatCurrency(beEur, 'EUR')} • Comis.: -${formatCurrency(eurCommPend, 'EUR')}`);

  const usdBank = usdIn - usdOut;
  const usdFree = usdBank - rUsd - beUsd - usdCommPend;
  setTxt('kpiLlcUsdNet', formatCurrency(usdFree, 'USD'));
  setTxt('kpiLlcUsdDetail', `Banco: ${formatCurrency(usdBank, 'USD')} • RD: -${formatCurrency(rUsd, 'USD')} • Backend: -${formatCurrency(beUsd, 'USD')} • Comis.: -${formatCurrency(usdCommPend, 'USD')}`);

  setTxt('kpiPendingApprovals', pendingPayments.length);

  // 3. Bandeja de Pagos Pendientes
  const listEl = document.getElementById('pendingApprovalsList');
  if (listEl) {
    if (pendingPayments.length === 0) {
      listEl.innerHTML = `<p style="color:#10B981; font-size:0.88rem; padding:10px 0;">✅ Todo al día: no hay pagos pendientes de aprobación.</p>`;
    } else {
      listEl.innerHTML = pendingPayments.map(p => {
        const advisor = crmTeam.find(t => t.id === p.advisor_id);
        const ally = crmTeam.find(t => t.id === p.ally_id);
        const typeTag = p.payment_type === 'renewal' ? '🔄 Renovación' : '🆕 Venta Nueva';
        const refTag = p.is_referral_first_month ? ' · <strong style="color:#FBBF24;">🎁 Referido (+30d al referente)</strong>' : '';
        return `
          <div class="approval-card">
            <div>
              <div style="font-size:0.95rem; font-weight:700; color:#FFF;">
                ${escapeHtml(p.client_name || 'Cliente')} — <span style="color:#00F0FF;">${formatCurrency(p.amount, p.currency)}</span>
              </div>
              <div style="font-size:0.8rem; color:#CBD5E1; margin-top:4px;">
                ${typeTag} • <strong>${escapeHtml(p.plan)}</strong> • ${escapeHtml(p.gateway || '')} ${p.reference ? `(Ref: <code>${escapeHtml(p.reference)}</code>)` : ''}
              </div>
              <div style="font-size:0.78rem; color:var(--text-muted); margin-top:3px;">
                Empresa: <strong>${p.entity === 'levanna_llc' ? 'Levanna LLC' : 'Levanna S.A.S.'}</strong>
                ${advisor ? ` • Comercial: <strong>${escapeHtml(advisor.full_name)}</strong> (${formatCurrency(p.commission_amount, p.currency)})` : ''}
                ${ally ? ` • Aliado: <strong>${escapeHtml(ally.full_name)}</strong> (${formatCurrency(p.ally_commission_amount || 0, p.currency)})` : ''}
                ${refTag}
              </div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button class="btn btn-success btn-sm" onclick="approvePayment('${p.id}')">✅ Confirmar Pago & Activar</button>
              <button class="btn btn-danger btn-sm" onclick="rejectPayment('${p.id}')">✕ Rechazar</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // 4. Tabla Historial de Pagos
  const histEl = document.getElementById('paymentsHistoryBody');
  if (histEl) {
    const recent = crmPayments.slice(0, 25);
    if (recent.length === 0) {
      histEl.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">Sin pagos registrados aún.</td></tr>`;
    } else {
      histEl.innerHTML = recent.map(p => {
        const dt = new Date(p.created_at).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
        const stBadge = p.status === 'approved' ? '<span class="badge badge-active">🟢 Aprobado</span>' : (p.status === 'rejected' ? '<span class="badge badge-danger">🔴 Rechazado</span>' : '<span class="badge badge-pending">🟡 Pendiente</span>');
        const advCommPart = Number(p.commission_amount) > 0
          ? `${formatCurrency(p.commission_amount, p.currency)} <small style="color:${p.commission_status === 'paid' ? '#10B981' : '#FBBF24'};">(${p.commission_status === 'paid' ? 'Pag.' : 'Pend.'})</small>`
          : '';
        const allyCommPart = Number(p.ally_commission_amount || 0) > 0
          ? `${formatCurrency(p.ally_commission_amount, p.currency)} <small style="color:${p.ally_commission_status === 'paid' ? '#A78BFA' : '#FBBF24'};">(Aliado ${p.ally_commission_status === 'paid' ? 'Pag.' : 'Pend.'})</small>`
          : '';
        const commTxt = [advCommPart, allyCommPart].filter(Boolean).join('<br>') || '<span style="color:var(--text-muted);">$0</span>';
        return `
          <tr>
            <td>${dt}</td>
            <td><strong>${escapeHtml(p.client_name || '-')}</strong></td>
            <td>${p.payment_type === 'renewal' ? '🔄' : '🆕'} ${escapeHtml(p.plan)}</td>
            <td>${p.entity === 'levanna_llc' ? 'Levanna LLC' : 'Levanna S.A.S.'} <small style="color:var(--text-muted);">(${escapeHtml(p.gateway || '')})</small></td>
            <td><strong>${formatCurrency(p.amount, p.currency)}</strong></td>
            <td>${commTxt}</td>
            <td>${stBadge}</td>
          </tr>
        `;
      }).join('');
    }
  }
}

async function approvePayment(paymentId) {
  if (!confirm('¿Confirmas que el dinero ingresó a la cuenta de Levanna y deseas activar/renovar al cliente?')) return;
  try {
    showToast('⏳ Aprobando pago y aplicando comisiones/referidos...');
    const res = await apiCall({ action: 'approve_payment', payment_id: paymentId });
    if (!res.success) throw new Error(res.error);
    showToast('✅ Pago aprobado. Cliente activado y comisiones actualizadas.');
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function rejectPayment(paymentId) {
  if (!confirm('¿Rechazar este registro de pago?')) return;
  try {
    const res = await apiCall({ action: 'reject_payment', payment_id: paymentId });
    if (!res.success) throw new Error(res.error);
    showToast('🔴 Pago marcado como rechazado.');
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 5. COMISIONES & EQUIPO COMERCIAL
// =========================================================================

function renderCommissionsDashboard() {
  const container = document.getElementById('advisorCommissionsSummary');
  if (!container) return;

  const members = crmTeam.filter(t => t.role === 'advisor' || t.role === 'ally');
  if (members.length === 0) {
    container.innerHTML = `<p style="color:var(--text-muted);">No hay comerciales ni aliados registrados aún.</p>`;
    return;
  }

  container.innerHTML = members.map(adv => {
    const isAlly = adv.role === 'ally' || adv.tier === 'ally_one_shot' || adv.tier === 'ally_creator';
    const advPayments = isAlly
      ? crmPayments.filter(p => p.ally_id === adv.id && p.status === 'approved')
      : crmPayments.filter(p => p.advisor_id === adv.id && p.status === 'approved');

    const pendingList = advPayments.filter(p =>
      isAlly
        ? (p.ally_commission_status === 'pending_payout' && Number(p.ally_commission_amount) > 0)
        : (p.commission_status === 'pending_payout' && Number(p.commission_amount) > 0)
    );
    const paidList = advPayments.filter(p =>
      isAlly ? p.ally_commission_status === 'paid' : p.commission_status === 'paid'
    );

    // Agrupar por moneda
    const sumByCurr = (list) => {
      const map = {};
      list.forEach(p => {
        const val = isAlly ? Number(p.ally_commission_amount || 0) : Number(p.commission_amount || 0);
        map[p.currency] = (map[p.currency] || 0) + val;
      });
      const entries = Object.entries(map);
      return entries.length ? entries.map(([c, v]) => formatCurrency(v, c)).join(' + ') : '0';
    };

    const pendingIds = pendingList.map(p => p.id);
    let tierBadge = `💼 Comercial ${adv.region} (40% Nueva/Mant.)`;
    if (adv.tier === 'partner_es') tierBadge = '🇪🇸 Socio ES (50% Nueva/Mant.)';
    else if (adv.tier === 'ally_one_shot') tierBadge = `🛠️ Aliado Activación Única (${adv.region === 'ES' ? '50%' : '40%'} • 1 pago)`;
    else if (adv.tier === 'ally_creator') tierBadge = `🎥 Aliado Creador ${adv.region} (20% Recurrente)`;

    const payoutRole = isAlly ? 'ally' : 'advisor';

    return `
      <div class="approval-card" style="border-color:${isAlly ? 'rgba(139,92,246,0.35)' : 'rgba(0,240,255,0.25)'};">
        <div>
          <div style="font-size:0.95rem; font-weight:700; color:#FFF;">${escapeHtml(adv.full_name)} <code style="font-size:0.75rem; color:${isAlly ? '#C084FC' : '#00F0FF'};">@${escapeHtml(adv.username)}</code></div>
          <div style="font-size:0.78rem; color:var(--text-muted); margin-top:3px;">${tierBadge} • Código: <strong>${escapeHtml(adv.advisor_code || '-')}</strong></div>
          <div style="font-size:0.82rem; margin-top:6px;">
            <span style="color:#FBBF24; font-weight:700;">Pendiente por pagar: ${sumByCurr(pendingList)}</span>
            <span style="color:var(--text-muted); margin:0 8px;">|</span>
            <span style="color:#10B981;">Pagado histórico: ${sumByCurr(paidList)}</span>
          </div>
        </div>
        <div>
          ${pendingIds.length > 0
            ? `<button class="btn btn-success btn-sm" onclick="payAdvisorCommissions('${adv.id}', '${escapeHtml(adv.full_name)}', '${payoutRole}')">💳 Liquidar (${pendingIds.length})</button>`
            : `<span class="badge badge-active">Al día</span>`
          }
        </div>
      </div>
    `;
  }).join('');
}

async function promptReconcileBalance(entity, currency) {
  const label = currency === 'COP'
    ? 'Levanna S.A.S. (Bancolombia / Nequi / Wompi en COP)'
    : (currency === 'EUR' ? 'Levanna LLC (Stripe / Banking Circle en EUR)' : 'Levanna LLC (Stripe / Citibank en USD)');

  const valStr = prompt(
    `⚖️ Conciliar / Ajustar Saldo Real en Banco\n${label}\n\n` +
    `Escribe el saldo REAL que ves hoy en tu banco/Stripe (solo números, ej: ${currency === 'COP' ? '850000' : '125.50'}):`,
    ''
  );
  if (valStr === null || valStr.trim() === '') return;

  const cleaned = Number(valStr.replace(/[^0-9.-]/g, ''));
  if (isNaN(cleaned)) {
    showToast('⚠️ Ingresa un número válido');
    return;
  }

  const note = prompt('Motivo / Nota del ajuste (ej: Saldo inicial hoy, Cruce con Stripe, Retiro):', 'Saldo inicial / Cruce bancario');
  if (note === null) return;

  try {
    showToast('⏳ Conciliando saldo en Supabase...');
    const res = await apiCall({
      action: 'reconcile_balance',
      entity,
      currency,
      target_balance: cleaned,
      note
    });
    if (!res.success) throw new Error(res.error);
    showToast(`✅ Saldo de ${currency} conciliado a ${formatCurrency(cleaned, currency)}`);
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function payAdvisorCommissions(memberId, memberName, payoutRole = 'advisor') {
  const isAlly = payoutRole === 'ally';
  const pendingIds = crmPayments
    .filter(p => p.status === 'approved' && (isAlly
      ? (p.ally_id === memberId && p.ally_commission_status === 'pending_payout' && Number(p.ally_commission_amount) > 0)
      : (p.advisor_id === memberId && p.commission_status === 'pending_payout' && Number(p.commission_amount) > 0)))
    .map(p => p.id);

  if (pendingIds.length === 0) return;
  const note = prompt(`💳 Liquidar ${pendingIds.length} comisión(es) a ${memberName}.\n(Se descontará automáticamente de la caja correspondiente).\n\nIngresa referencia de transferencia / nota:`, 'Transferencia bancaria corte');
  if (note === null) return;

  try {
    const res = await apiCall({ action: 'pay_commissions', payment_ids: pendingIds, advisor_name: memberName, payout_role: payoutRole, note });
    if (!res.success) throw new Error(res.error);
    showToast(`✅ Comisiones liquidadas y descontadas de caja para ${memberName}`);
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function createTeamMember() {
  const full_name = document.getElementById('memberFullName').value.trim();
  const username = document.getElementById('memberUsername').value.trim().toLowerCase();
  const password = document.getElementById('memberPassword').value.trim();
  const region = document.getElementById('memberRegion').value;
  const tier = document.getElementById('memberTier').value;
  const advisor_code = document.getElementById('memberCode').value.trim();
  const isAllyTier = tier === 'ally_one_shot' || tier === 'ally_creator';

  try {
    const res = await apiCall({
      action: 'create_team_member',
      full_name,
      username,
      password,
      role: isAllyTier ? 'ally' : 'advisor',
      tier,
      region,
      renewal_rate: 1.0,
      advisor_code: advisor_code || `${region}-${username.toUpperCase()}`
    });
    if (!res.success) throw new Error(res.error);
    showToast(`✅ ${isAllyTier ? 'Aliado' : 'Comercial'} ${full_name} creado (@${username})`);
    document.getElementById('newMemberForm').reset();
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 6. REFERIDOS & EGRESOS / PROVEEDORES
// =========================================================================

function computeOptimalRdByCurrency(days, currency = 'EUR') {
  const rates = {
    EUR: { d180: 16, d90: 9, d30: 4 },
    COP: { d180: 74000, d90: 42000, d30: 18500 },
    USD: { d180: 18, d90: 10.15, d30: 4.50 }
  };
  let d = Math.max(0, Number(days) || 0);
  const r = rates[currency] || rates.EUR;
  let total = 0;
  while (d >= 180) { total += r.d180; d -= 180; }
  while (d >= 90)  { total += r.d90;  d -= 90;  }
  while (d > 0)    { total += r.d30;  d -= 30;  }
  return Number(total.toFixed(2));
}

function renderReferralsAndExpenses() {
  const refEl = document.getElementById('referralBonusesList');
  if (refEl) {
    const withBonuses = crmClients.filter(c => Number(c.referral_bonus_days_pending || 0) > 0);
    if (withBonuses.length === 0) {
      refEl.innerHTML = `<p style="color:#10B981; font-size:0.86rem;">✅ No hay días bono pendientes de recargar en Real-Debrid.</p>`;
    } else {
      refEl.innerHTML = withBonuses.map(c => {
        const d = Number(c.referral_bonus_days_pending);
        const curr = ['COP', 'EUR', 'USD'].includes(c.currency) ? c.currency : 'EUR';
        const optLocal = computeOptimalRdByCurrency(d, curr);
        const optEur = computeOptimalRdByCurrency(d, 'EUR');
        const eqTxt = curr !== 'EUR' ? ` (≈ ${formatCurrency(optEur, 'EUR')})` : '';
        const refCount = Number(approvedReferralsCountByClient[c.id] || Math.floor(d / 30));
        const allyCandidateBadge = refCount >= 6
          ? `<span style="background:rgba(139,92,246,0.2); border:1px solid rgba(139,92,246,0.5); color:#C084FC; font-size:0.7rem; padding:2px 7px; border-radius:99px; margin-left:6px; font-weight:700;">⭐ Candidato a Aliado (${refCount} ref.)</span>`
          : '';
        return `
          <div class="approval-card">
            <div>
              <div style="font-weight:700; color:#FFF;">${escapeHtml(c.name)} <code style="color:#00F0FF;">${escapeHtml(c.rd_username_suggested || '')}</code>${allyCandidateBadge}</div>
              <div style="font-size:0.8rem; color:#CBD5E1; margin-top:3px;">
                Acumulado: <strong style="color:#FBBF24;">+${d} días</strong> • Reserva óptima: <strong>${formatCurrency(optLocal, curr)}</strong>${eqTxt}
              </div>
              <div style="font-size:0.75rem; color:var(--text-muted);">Vencimiento CRM actualizado: ${new Date(c.end_date).toLocaleDateString('es-CO')}</div>
            </div>
            <button class="btn btn-success btn-sm" onclick="markReferralRdProvisioned('${c.id}', '${escapeHtml(c.name)}', ${optLocal}, '${curr}')">
              ✅ Marcar RD Recargado
            </button>
          </div>
        `;
      }).join('');
    }
  }

  const expEl = document.getElementById('expensesRecentList');
  if (expEl) {
    const recent = crmExpenses.slice(0, 12);
    if (recent.length === 0) {
      expEl.innerHTML = `<p style="color:var(--text-muted); font-size:0.82rem;">Sin egresos registrados todavía.</p>`;
    } else {
      expEl.innerHTML = recent.map(e => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:0.82rem;">
          <div>
            <strong>${escapeHtml(e.provider_name)}</strong>
            <div style="font-size:0.74rem; color:var(--text-muted);">${escapeHtml(e.category)} • ${e.entity === 'levanna_llc' ? 'Levanna LLC' : 'Levanna S.A.S.'} • ${new Date(e.paid_at).toLocaleDateString('es-CO')}</div>
          </div>
          <strong style="color:#F87171;">-${formatCurrency(e.amount, e.currency)}</strong>
        </div>
      `).join('');
    }
  }
}

async function markReferralRdProvisioned(clientId, clientName, suggestedAmt, currency = 'EUR') {
  const amtStr = prompt(`¿Cuánto pagaste exactamente en ${currency} por el bloque Real-Debrid de ${clientName}? (Sugerido óptimo: ${formatCurrency(suggestedAmt, currency)})`, String(suggestedAmt));
  if (amtStr === null) return;
  const realCost = parseFloat(amtStr.replace(/[^0-9.]/g, '')) || 0;
  try {
    const res = await apiCall({
      action: 'provision_referral_rd',
      referrer_client_id: clientId,
      real_cost: realCost,
      currency,
      note: `Recarga RD bonos referidos - ${clientName}`
    });
    if (!res.success) throw new Error(res.error);
    showToast(`✅ Bloque RD registrado (${formatCurrency(realCost, currency)}) y reserva liberada.`);
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

function onExpenseEntityChange() {
  const ent = document.getElementById('expEntity')?.value;
  const curr = document.getElementById('expCurrency');
  if (curr) curr.value = ent === 'levanna_sas' ? 'COP' : 'EUR';
}

async function createExpense() {
  const entity = document.getElementById('expEntity').value;
  const currency = document.getElementById('expCurrency').value;
  const category = document.getElementById('expCategory').value;
  const amount = parseFloat(document.getElementById('expAmount').value);
  const provider_name = document.getElementById('expProvider').value.trim();
  const description = document.getElementById('expDescription').value.trim();

  try {
    const res = await apiCall({ action: 'create_expense', entity, currency, category, amount, provider_name, description });
    if (!res.success) throw new Error(res.error);
    showToast('💾 Egreso registrado en tesorería.');
    document.getElementById('newExpenseForm').reset();
    onExpenseEntityChange();
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 7. PORTAL COMERCIAL ASESOR (Cero datos técnicos)
// =========================================================================

function renderAdvisorDashboard() {
  const activeCount = crmClients.filter(c => c.status === 'Activo').length;
  const pendingCount = crmPayments.filter(p => p.status === 'pending').length;

  const sumByCurr = (list) => {
    const map = {};
    list.forEach(p => { map[p.currency] = (map[p.currency] || 0) + Number(p.commission_amount || 0); });
    const entries = Object.entries(map);
    return entries.length ? entries.map(([c, v]) => formatCurrency(v, c)).join(' + ') : '$0';
  };

  const approved = crmPayments.filter(p => p.status === 'approved');
  const pendComm = approved.filter(p => p.commission_status === 'pending_payout' && Number(p.commission_amount) > 0);
  const paidComm = approved.filter(p => p.commission_status === 'paid');

  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  setTxt('advKpiClients', activeCount);
  setTxt('advKpiPending', pendingCount);
  setTxt('advKpiCommPending', sumByCurr(pendComm));
  setTxt('advKpiCommPaid', sumByCurr(paidComm));

  const tbody = document.getElementById('advisorClientsBody');
  if (!tbody) return;
  if (crmClients.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">Aún no tienes clientes registrados. ¡Registra tu primera venta a la izquierda!</td></tr>`;
    return;
  }

  tbody.innerHTML = crmClients.map(c => {
    const badge = c.status === 'Activo' ? '<span class="badge badge-active">🟢 Activo</span>' : '<span class="badge badge-pending">🟡 Pendiente Finanzas</span>';
    const endStr = new Date(c.end_date).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
    return `
      <tr>
        <td><strong>${escapeHtml(c.name)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(c.phone)}</small></td>
        <td>${escapeHtml(c.plan)}<br><small style="color:var(--text-muted);">${escapeHtml(c.price_label || '')}</small></td>
        <td>${badge}</td>
        <td>${endStr}</td>
        <td class="text-right">
          <button class="btn btn-secondary btn-sm" onclick="advisorRegisterRenewal('${c.id}', '${escapeHtml(c.name)}')">🔄 Renovar</button>
        </td>
      </tr>
    `;
  }).join('');
}

async function submitAdvisorSale() {
  const name = document.getElementById('advClientName').value.trim();
  const phone = document.getElementById('advClientPhone').value.trim();
  const region = document.getElementById('advClientRegion').value;
  const plan = document.getElementById('advClientPlan').value;
  const audio_region = document.getElementById('advAudioRegion').value;
  const gateway = document.getElementById('advGateway').value;
  const reference = document.getElementById('advReference').value.trim();

  try {
    showToast('⏳ Enviando venta a bandeja de Finanzas...');
    const res = await apiCall({
      action: 'create_client',
      name,
      phone,
      region,
      plan,
      audio_region,
      gateway,
      reference,
      source_type: 'advisor'
    });
    if (!res.success) throw new Error(res.error);
    showToast('✅ Venta enviada a Finanzas (Natalia) para verificación y activación.');
    document.getElementById('advisorSaleForm').reset();
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function advisorRegisterRenewal(clientId, clientName) {
  const plan = prompt(`🔄 Registrar renovación para ${clientName}.\nEscribe el plan:\n- Pase Mensual Flex\n- Semestral VIP\n- Anual Fundadores`, 'Pase Mensual Flex');
  if (!plan) return;
  const reference = prompt('Ingresa el comprobante o referencia del pago:', '');
  if (reference === null) return;
  try {
    const res = await apiCall({ action: 'register_renewal', client_id: clientId, plan: plan.trim(), reference });
    if (!res.success) throw new Error(res.error);
    showToast('✅ Renovación enviada a Finanzas para aprobación.');
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 8. CREACIÓN DE CLIENTES, DOT-TRICK / HOTMAIL +ALIAS & USUARIO RD SUGERIDO
// =========================================================================

function populateAdvisorAndReferrerSelects() {
  const advSelect = document.getElementById('clientAdvisorId');
  if (advSelect) {
    const advisors = crmTeam.filter(t => t.role === 'advisor');
    advSelect.innerHTML = `<option value="">-- Sin comercial (Directo Levanna) --</option>` +
      advisors.map(a => `<option value="${a.id}">${escapeHtml(a.full_name)} (${a.region})</option>`).join('');
  }

  const allySelect = document.getElementById('clientAllyId');
  if (allySelect) {
    const allies = crmTeam.filter(t => t.role === 'ally' || t.tier === 'ally_one_shot' || t.tier === 'ally_creator');
    allySelect.innerHTML = `<option value="">-- Seleccionar aliado --</option>` +
      allies.map(a => `<option value="${a.id}">${escapeHtml(a.full_name)} (${a.tier === 'ally_creator' ? 'Creador 20%' : 'Activación Única'})</option>`).join('');
  }

  const refSelect = document.getElementById('clientReferredBy');
  if (refSelect) {
    const actives = crmClients.filter(c => c.status === 'Activo' || c.status === 'Pendiente Pago');
    refSelect.innerHTML = `<option value="">-- Seleccionar cliente referente --</option>` +
      actives.map(c => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.referral_code || c.id)})</option>`).join('');
  }
}

function onSourceTypeChange() {
  const src = document.getElementById('clientSourceType')?.value;
  const colAdv = document.getElementById('colAdvisorSelect');
  const colAlly = document.getElementById('colAllySelect');
  const colRef = document.getElementById('colReferrerSelect');
  const isAlly = src === 'ally_one_shot' || src === 'ally_creator';
  if (colAdv) colAdv.style.display = (src === 'advisor' || isAlly || src === 'referral') ? 'block' : 'none';
  if (colAlly) colAlly.style.display = isAlly ? 'block' : 'none';
  if (colRef) colRef.style.display = src === 'referral' ? 'block' : 'none';
}

function onClientRegionOrPlanChange() {
  const reg = document.getElementById('clientRegion')?.value;
  const gw = document.getElementById('clientGateway');
  const audio = document.getElementById('clientAudioRegion');
  if (gw) gw.value = reg === 'CO' ? 'Wompi' : 'Stripe';
  if (audio && reg === 'ES') audio.value = 'es';
  else if (audio && reg !== 'ES') audio.value = 'latam';
}

function buildCleanRdUsername(stremioEmail) {
  return String(stremioEmail || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
}

function syncRdUsernameSuggestion() {
  const stremioUser = document.getElementById('genStremioUser')?.value || '';
  const rdUserEl = document.getElementById('genRdUsername');
  if (rdUserEl) rdUserEl.value = buildCleanRdUsername(stremioUser);
}

function generateUniqueGmailDotTrick(baseEmail) {
  const [localRaw, domain] = String(baseEmail).split('@');
  const clean = localRaw.replace(/\./g, '');
  const usedSet = new Set(crmClients.map(c => String(c.rd_email || '').toLowerCase().trim()));

  for (let attempt = 0; attempt < 80; attempt++) {
    let out = '';
    let prevDot = false;
    let dotsAdded = 0;
    for (let i = 0; i < clean.length; i++) {
      out += clean[i];
      if (i < clean.length - 1 && !prevDot && dotsAdded < 4 && Math.random() < 0.28) {
        out += '.';
        prevDot = true;
        dotsAdded++;
      } else {
        prevDot = false;
      }
    }
    if (dotsAdded === 0 && clean.length > 2) {
      const pos = 1 + Math.floor(Math.random() * (clean.length - 2));
      out = clean.slice(0, pos) + '.' + clean.slice(pos);
    }
    const candidate = `${out}@${domain}`;
    if (!usedSet.has(candidate.toLowerCase())) return candidate;
  }
  return baseEmail;
}

function regenerateRdEmailFromBase() {
  const base = document.getElementById('rdEmailBaseSelect')?.value || 'natalia_gmail';
  const rdEmailEl = document.getElementById('genRdEmail');
  const tipEl = document.getElementById('rdEmailTip');

  if (base === 'natalia_gmail') {
    const uniqueEmail = generateUniqueGmailDotTrick('natalia.arias1119@gmail.com');
    if (rdEmailEl) rdEmailEl.value = uniqueEmail;
    if (tipEl) tipEl.textContent = '💡 Dot-trick único para natalia.arias1119@gmail.com: sin "+", Real-Debrid siempre lo acepta y todo llega a la bandeja de Natalia.';
  } else {
    const uniqueEmail = generateUniqueGmailDotTrick('ing.camilobohorqueze@gmail.com');
    if (rdEmailEl) rdEmailEl.value = uniqueEmail;
    if (tipEl) tipEl.textContent = '💡 Dot-trick único para ing.camilobohorqueze@gmail.com: sin "+", Real-Debrid siempre lo acepta y todo llega a la bandeja de Camilo.';
  }
}

function generateAutoClientCredentials() {
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const userEl = document.getElementById('genStremioUser');
  const passEl = document.getElementById('genStremioPass');

  if (userEl) userEl.value = `vip.${randomSuffix}@videm.tv`;
  if (passEl) passEl.value = `Videm4K.${randomSuffix}!`;

  syncRdUsernameSuggestion();
  regenerateRdEmailFromBase();
}

let lastCreatedClient = null;

function buildClientWelcomeMessage(c) {
  const pinMatch = String(c.stremio_user || '').match(/(\d{4})/);
  const pin = pinMatch ? pinMatch[1] : '0000';
  return [
    `✦ *¡Bienvenidos a VIDEM 4K Cinema, ${c.name}!* 🎬🍿`,
    ``,
    `Tu sala privada de cine 4K Remux (${c.plan}) ya está activa.`,
    `📱 *Tu App de Control VIDEM:* https://videm.tv/app`,
    `• *Usuario:* ${c.stremio_user}`,
    `• *PIN:* ${pin}`,
    ``,
    `🎁 *Tu Código de Referido (Gana 1 mes GRATIS por cada amigo que active su plan mensual):* *${c.referral_code || ''}*`
  ].join('\n');
}

function openLastCreatedClientWhatsApp() {
  if (!lastCreatedClient) return;
  const cleanPhone = String(lastCreatedClient.phone || '').replace(/[^0-9]/g, '');
  const msg = buildClientWelcomeMessage(lastCreatedClient);
  if (cleanPhone.length >= 10) {
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
  } else {
    copyText(msg, '📲 Mensaje copiado (teléfono sin indicativo completo)');
  }
}

function copyLastCreatedClientWelcome() {
  if (!lastCreatedClient) return;
  copyText(buildClientWelcomeMessage(lastCreatedClient), '📲 Mensaje de Bienvenida + App copiado');
}

async function saveNewClient(andProvision = false) {
  const name = document.getElementById('clientName').value.trim();
  const phone = document.getElementById('clientPhone').value.trim();
  const region = document.getElementById('clientRegion').value;
  const plan = document.getElementById('clientPlan').value;
  const audio_region = document.getElementById('clientAudioRegion')?.value === 'es' ? 'es' : 'latam';
  const source_type = document.getElementById('clientSourceType').value;
  const isAllySource = source_type === 'ally_one_shot' || source_type === 'ally_creator';
  const advisor_id = (source_type === 'advisor' || isAllySource || source_type === 'referral') ? (document.getElementById('clientAdvisorId')?.value || null) : null;
  const ally_id = isAllySource ? (document.getElementById('clientAllyId')?.value || null) : null;
  const referred_by_client_id = source_type === 'referral' ? (document.getElementById('clientReferredBy')?.value || null) : null;
  const gateway = document.getElementById('clientGateway').value;
  const reference = document.getElementById('clientReference').value.trim();
  const status = document.getElementById('clientStatus').value;
  const stremio_user = document.getElementById('genStremioUser').value.trim();
  const stremio_pass = document.getElementById('genStremioPass').value.trim();
  const rd_email = document.getElementById('genRdEmail').value.trim();
  const rd_token = (document.getElementById('clientRdToken')?.value || '').trim();

  if (!name || !phone) {
    showToast('⚠️ Completa el nombre y WhatsApp del cliente');
    return;
  }

  try {
    showToast('⏳ Guardando cliente en Supabase...');
    const res = await apiCall({
      action: 'create_client',
      name, phone, region, plan, audio_region, source_type, advisor_id, ally_id, referred_by_client_id,
      gateway, reference, status, stremio_user, stremio_pass, rd_email, rd_token
    });
    if (!res.success) throw new Error(res.error || 'Error al guardar cliente');

    lastCreatedClient = res.client || { name, phone, plan, stremio_user, referral_code: '' };
    const createdBanner = document.getElementById('newClientCreatedBanner');
    const createdTitle = document.getElementById('newClientCreatedTitle');
    if (createdBanner) createdBanner.style.display = 'block';
    if (createdTitle) createdTitle.textContent = `✅ ¡${name} creado! Envía su Bienvenida + App y Código de Referido en 1 clic:`;

    if (andProvision) {
      if (!rd_token) {
        showToast('⚠️ Cliente guardado, pero falta el Token API Real-Debrid para aprovisionar.');
      } else {
        showToast(`⏳ Aprovisionando VIDEM 4K (${audio_region === 'es' ? 'España' : 'Latino'}) en Stremio Cloud...`);
        const ok = await provisionStremioAccountCloud(stremio_user, stremio_pass, rd_token, audio_region);
        if (ok) showToast(`⚡ ¡Cliente ${name} guardado y aprovisionado 4K en Stremio Cloud!`);
      }
    } else {
      showToast(`✅ Cliente ${name} guardado en el CRM`);
    }

    document.getElementById('clientName').value = '';
    document.getElementById('clientPhone').value = '';
    document.getElementById('clientReference').value = '';
    if (document.getElementById('clientRdToken')) document.getElementById('clientRdToken').value = '';
    generateAutoClientCredentials();
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

// =========================================================================
// 9. TABLA CRM, MÉTRICAS & CRONÓMETROS
// =========================================================================

function updateCrmMetrics() {
  const activeCount = crmClients.filter(c => c.status === 'Activo').length;
  const pendingCount = crmClients.filter(c => c.status === 'Pendiente Pago').length;
  const demoCount = crmClients.filter(c => c.status === 'Demo').length;
  const now = new Date();
  const sevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const expiring = crmClients.filter(c => {
    const end = new Date(c.end_date);
    return end > now && end <= sevenDays;
  }).length;

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('kpiActiveClients', activeCount);
  setTxt('kpiPendingClients', pendingCount);
  setTxt('kpiActiveDemos', demoCount);
  setTxt('kpiExpiringSoon', expiring);
}

function renderCrmTable() {
  const tbody = document.getElementById('crmTableBody');
  if (!tbody) return;

  const searchTerm = (document.getElementById('crmSearch')?.value || '').toLowerCase().trim();
  const filtered = crmClients.filter(c => {
    if (currentFilter !== 'all' && c.status !== currentFilter) return false;
    if (searchTerm) {
      const hay = `${c.name} ${c.phone} ${c.stremio_user || ''} ${c.plan} ${c.referral_code || ''}`.toLowerCase();
      return hay.includes(searchTerm);
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:32px; color:var(--text-muted);">🔍 No se encontraron clientes con ese filtro.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(c => {
    const initials = c.name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
    const adv = crmTeam.find(t => t.id === c.advisor_id);
    const originLabel = c.source_type === 'referral'
      ? '<span style="color:#FBBF24;">🎁 Referido</span>'
      : (adv ? `🤝 ${escapeHtml(adv.full_name.split(' ')[0])} (${c.region})` : `🌐 ${escapeHtml(c.source_type || 'Directo')} (${c.region})`);

    let badgeClass = 'badge-active', statusText = '🟢 Activo';
    if (c.status === 'Demo') { badgeClass = 'badge-demo'; statusText = '🔵 Demo'; }
    else if (c.status === 'Pendiente Pago') { badgeClass = 'badge-pending'; statusText = '🟡 Pendiente'; }
    else if (c.status === 'Vencido') { badgeClass = 'badge-danger'; statusText = '🔴 Vencido'; }

    const endFormatted = new Date(c.end_date).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
    const bonusBadge = Number(c.referral_bonus_days_pending || 0) > 0
      ? `<div style="font-size:0.7rem; color:#FBBF24; margin-top:2px;">🎁 +${c.referral_bonus_days_pending}d RD pend.</div>` : '';

    return `
      <tr data-client-id="${c.id}">
        <td>
          <div class="client-cell">
            <div class="client-avatar">${initials}</div>
            <div class="client-meta">
              <span class="client-name">${escapeHtml(c.name)}</span>
              <small style="color:var(--text-muted);">${escapeHtml(c.phone)}</small>
            </div>
          </div>
        </td>
        <td>
          <div style="font-size:0.8rem;">${originLabel}</div>
          <code style="font-size:0.7rem; color:var(--text-muted);">${escapeHtml(c.referral_code || '')}</code>
          ${bonusBadge}
        </td>
        <td>
          <strong>${escapeHtml(c.plan)}</strong>
          <br><small style="color:var(--text-muted);">${escapeHtml(c.price_label || '')}</small>
        </td>
        <td>
          <code style="color:#00F0FF; font-size:0.78rem;">${escapeHtml(c.stremio_user || '-')}</code>
          <button type="button" class="btn-copy" style="padding:2px 5px; font-size:0.72rem;" onclick="copyText('${escapeHtml(c.stremio_pass || '')}', 'Clave copiada')" title="Copiar Clave">🔑</button>
        </td>
        <td><span class="badge ${badgeClass}">${statusText}</span></td>
        <td>
          <div class="countdown-cell">
            <span class="countdown-timer" id="timer-${c.id}">...</span>
          </div>
        </td>
        <td><span style="font-size:0.83rem; font-weight:600;">${endFormatted}</span></td>
        <td class="text-right">
          <div class="action-buttons">
            <button class="btn btn-outline btn-sm" style="color:#00F0FF;" onclick="quickLinkClientTv('${c.id}')" title="Vincular Smart TV">📺</button>
            <button class="btn btn-secondary btn-sm" onclick="openClientDetailModal('${c.id}')" title="Ver Ficha 360°">👁️ Ficha</button>
            <button class="btn btn-outline btn-sm" onclick="quickRenewClient('${c.id}')" title="Registrar Renovación">🔄</button>
            ${currentUser?.role === 'superadmin' ? `<button class="btn btn-outline btn-sm" style="color:#EF4444;" onclick="deleteClientPrompt('${c.id}')" title="Eliminar">🗑️</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  updateAllCountdowns();
}

function setFilter(filter, btn) {
  currentFilter = filter;
  document.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderCrmTable();
}

function filterClients() { renderCrmTable(); }

function startLiveCountdowns() {
  updateAllCountdowns();
  setInterval(updateAllCountdowns, 1000);
}

function updateAllCountdowns() {
  const now = Date.now();
  const MS_DAY = 86400000;
  crmClients.forEach(c => {
    const el = document.getElementById(`timer-${c.id}`);
    if (!el) return;
    const rem = new Date(c.end_date).getTime() - now;
    if (rem <= 0) {
      el.textContent = '⛔ VENCIDO';
      el.style.color = '#EF4444';
      return;
    }
    const days = Math.floor(rem / MS_DAY);
    const hrs = Math.floor((rem % MS_DAY) / 3600000);
    const mins = Math.floor((rem % 3600000) / 60000);
    el.textContent = days > 0 ? `${days}d ${hrs}h ${mins}m` : `${hrs}h ${mins}m`;
    el.style.color = days <= 5 ? '#EF4444' : (days <= 15 ? '#F59E0B' : '#00F0FF');
  });
}

// =========================================================================
// 10. FICHA 360°, RENOVACIONES, VALIDAR RD & APROVISIONAR STREMIO CLOUD
// =========================================================================

function openClientDetailModal(clientId) {
  const c = crmClients.find(x => x.id === clientId);
  if (!c) return;
  selectedClientId = clientId;

  document.getElementById('modalClientName').textContent = c.name;
  document.getElementById('modalClientPhone').textContent = c.phone;
  document.getElementById('modalClientPlanBadge').textContent = c.plan;
  document.getElementById('modalClientRefCode').textContent = c.referral_code || '';
  document.getElementById('modalClientUser').textContent = c.stremio_user || '-';
  document.getElementById('modalClientRdUser').textContent = c.rd_username_suggested || buildCleanRdUsername(c.stremio_user);
  document.getElementById('modalClientPass').textContent = c.stremio_pass || '-';
  document.getElementById('modalClientRdEmail').textContent = c.rd_email || '-';
  document.getElementById('modalClientEndDate').textContent = new Date(c.end_date).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById('modalClientEndDateInput').value = String(c.end_date || '').substring(0, 10);
  document.getElementById('modalClientRdToken').value = c.rd_token || '';
  document.getElementById('modalClientNotes').value = c.notes || '';
  updateModalAudioButtonLabel(c.audio_region || 'latam');

  const cleanPhone = String(c.phone || '').replace(/[^0-9]/g, '');
  const waBtn = document.getElementById('modalClientWhatsAppLink');
  if (waBtn) waBtn.href = cleanPhone ? `https://wa.me/${cleanPhone}` : '#';

  document.getElementById('clientDetailModal').style.display = 'flex';
}

function closeClientDetailModal() {
  document.getElementById('clientDetailModal').style.display = 'none';
  selectedClientId = null;
}

function updateModalAudioButtonLabel(region) {
  const btn = document.getElementById('btnToggleAudioRegion');
  if (!btn) return;
  btn.innerHTML = region === 'es' ? '<span>🇪🇸 Audio: España (Cambiar a 🇲🇽)</span>' : '<span>🇲🇽 Audio: Latino (Cambiar a 🇪🇸)</span>';
}

async function saveModalRdToken() {
  if (!selectedClientId) return;
  const rd_token = document.getElementById('modalClientRdToken').value.trim();
  await apiCall({ action: 'update_client', id: selectedClientId, rd_token });
  showToast('💾 Token Real-Debrid guardado en Supabase');
  await refreshBootstrapData(false);
}

async function saveCustomClientDate() {
  if (!selectedClientId) return;
  const val = document.getElementById('modalClientEndDateInput').value;
  if (!val) return;
  const newIso = new Date(`${val}T23:59:59`).toISOString();
  await apiCall({ action: 'update_client', id: selectedClientId, end_date: newIso });
  showToast('📅 Fecha de vencimiento actualizada');
  await refreshBootstrapData(false);
  openClientDetailModal(selectedClientId);
}

async function saveClientModalNotes() {
  if (!selectedClientId) return;
  const notes = document.getElementById('modalClientNotes').value;
  await apiCall({ action: 'update_client', id: selectedClientId, notes });
  showToast('💾 Notas guardadas');
  await refreshBootstrapData(false);
}

async function toggleModalClientAudioRegion() {
  if (!selectedClientId) return;
  const c = crmClients.find(x => x.id === selectedClientId);
  if (!c) return;
  const nextRegion = c.audio_region === 'es' ? 'latam' : 'es';
  await apiCall({ action: 'update_client', id: c.id, audio_region: nextRegion });
  updateModalAudioButtonLabel(nextRegion);
  const token = document.getElementById('modalClientRdToken').value.trim() || c.rd_token;
  if (token && c.stremio_user && c.stremio_pass) {
    showToast(`⏳ Actualizando audio a ${nextRegion === 'es' ? '🇪🇸 España' : '🇲🇽 Latino'} en Stremio Cloud...`);
    await provisionStremioAccountCloud(c.stremio_user, c.stremio_pass, token, nextRegion);
  }
  await refreshBootstrapData(false);
}

async function provisionClientFromModal() {
  if (!selectedClientId) return;
  const c = crmClients.find(x => x.id === selectedClientId);
  if (!c) return;
  const token = document.getElementById('modalClientRdToken').value.trim() || c.rd_token;
  if (!token) { showToast('⚠️ Pega el Token API Real-Debrid primero'); return; }
  showToast('⏳ Aprovisionando VIDEM 4K en Stremio Cloud...');
  const ok = await provisionStremioAccountCloud(c.stremio_user, c.stremio_pass, token, c.audio_region || 'latam');
  if (ok) {
    await apiCall({ action: 'update_client', id: c.id, rd_token: token });
    showToast(`⚡ ¡VIDEM 4K aprovisionado para ${c.name}!`);
    await refreshBootstrapData(false);
  }
}

async function quickRenewClient(clientId) {
  const c = crmClients.find(x => x.id === clientId);
  if (!c) return;
  const plan = prompt(`🔄 Registrar renovación para ${c.name} (${c.region}):\n1 = Pase Mensual Flex\n2 = Trimestral VIP\n3 = Semestral VIP\n4 = Anual Fundadores`, '3');
  if (!plan) return;
  const map = { '1': 'Pase Mensual Flex', '2': 'Trimestral VIP', '3': 'Semestral VIP', '4': 'Anual Fundadores' };
  const chosenPlan = map[plan.trim()] || plan.trim();
  const ref = prompt('Referencia / comprobante de pago (opcional):', '');
  if (ref === null) return;
  try {
    const res = await apiCall({ action: 'register_renewal', client_id: clientId, plan: chosenPlan, reference: ref, approve_now: true });
    if (!res.success) throw new Error(res.error);
    showToast(`🎉 Renovación (${chosenPlan}) registrada y comisión calculada.`);
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function deleteClientPrompt(clientId) {
  const c = crmClients.find(x => x.id === clientId);
  if (!c || !confirm(`¿Eliminar definitivamente a ${c.name}?`)) return;
  try {
    const res = await apiCall({ action: 'delete_client', id: clientId });
    if (!res.success) throw new Error(res.error);
    showToast('🗑️ Cliente eliminado');
    await refreshBootstrapData(false);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function verifyRdTokenInForm() {
  const token = (document.getElementById('clientRdToken')?.value || '').trim();
  if (!token) { showToast('⚠️ Pega primero el token de Real-Debrid'); return; }
  showToast('⏳ Verificando token en Real-Debrid...');
  try {
    const res = await fetch('https://api.real-debrid.com/rest/1.0/user', { headers: { 'Authorization': 'Bearer ' + token } });
    const data = await res.json();
    if (data.id && data.username) {
      const daysLeft = Math.max(0, Math.round((new Date(data.expiration).getTime() - Date.now()) / 86400000));
      showToast(`🟢 Token RD Válido: "${data.username}" (${daysLeft} días Premium)`);
    } else {
      throw new Error(data.error || 'Token inválido o expirado');
    }
  } catch (err) {
    showToast('⚠️ ' + err.message);
  }
}

async function provisionStremioAccountCloud(email, password, rdToken, region = 'latam') {
  try {
    const srvRes = await fetch(`${getApiBase()}/api/provision-stremio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, rdToken, region })
    });
    const srvData = await srvRes.json();
    if (srvData.success) return true;
    throw new Error(srvData.error || 'Error al aprovisionar en Stremio');
  } catch (err) {
    showToast('⚠️ ' + err.message);
    return false;
  }
}

function copyClientWelcomeMessage() {
  const c = crmClients.find(x => x.id === selectedClientId);
  if (!c) return;
  const pinMatch = String(c.stremio_user || '').match(/(\d{4})/);
  const pin = pinMatch ? pinMatch[1] : '0000';
  const msg = [
    `✦ *¡Bienvenidos a VIDEM 4K Cinema, ${c.name}!* 🎬🍿`,
    ``,
    `Tu sala privada de cine 4K Remux (${c.plan}) ya está activa.`,
    `📱 *Tu App de Control VIDEM:* https://videm.tv/app`,
    `• *Usuario:* ${c.stremio_user}`,
    `• *PIN:* ${pin}`,
    ``,
    `🎁 *Tu Código de Referido (Gana 1 mes GRATIS por cada amigo que active su plan mensual):* *${c.referral_code || ''}*`
  ].join('\n');
  copyText(msg, '📲 Bienvenida + Código de Referido copiados');
}

// =========================================================================
// 11. VINCULADOR SMART TV & KILL SWITCH DEMO
// =========================================================================

function populateLinkTargetAccounts() {
  const select = document.getElementById('linkTargetSelect');
  if (!select) return;
  let html = `<option value="demo">🔵 Cuenta Demo VIDEM 4K (vip.8294@videm.tv) [Cortesía]</option>`;
  crmClients.forEach(c => {
    if (c.id === 'cli-002') return;
    html += `<option value="${c.id}">🟢 ${escapeHtml(c.name)} (${escapeHtml(c.stremio_user || '')}) [${escapeHtml(c.plan)}]</option>`;
  });
  html += `<option value="manual">⚙️ Ingresar otra cuenta manual...</option>`;
  select.innerHTML = html;
}

function onLinkTargetSelectChange() {
  const val = document.getElementById('linkTargetSelect')?.value;
  const box = document.getElementById('manualAccountFields');
  if (box) box.style.display = val === 'manual' ? 'block' : 'none';
  const demoPhoneBox = document.getElementById('demoClientPhoneBox');
  if (demoPhoneBox) demoPhoneBox.style.display = val === 'demo' ? 'block' : 'none';
}

function updateDemoLinkUrl(val) {
  const code = (val || '').toUpperCase().trim();
  const a = document.getElementById('stremioDirectAnchor');
  if (a) a.href = code.length >= 4 ? `https://link.stremio.com/${code}` : 'https://link.stremio.com';
}

function clearTvCodeInput() {
  const i = document.getElementById('demoTvCode');
  if (i) { i.value = ''; i.focus(); }
  const t = document.getElementById('linkLiveTelemetryBox');
  if (t) t.style.display = 'none';
}

function quickLinkClientTv(clientId) {
  switchTab('tab-operations');
  const sel = document.getElementById('linkTargetSelect');
  if (sel) { sel.value = clientId; onLinkTargetSelectChange(); }
  document.getElementById('cardDemoActivator')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('demoTvCode')?.focus();
}

function quickLinkCurrentModalClient() {
  const id = selectedClientId;
  closeClientDetailModal();
  if (id) quickLinkClientTv(id);
}

async function executeAutonomousLink() {
  const code = (document.getElementById('demoTvCode')?.value || '').toUpperCase().trim();
  if (code.length < 4) { showToast('⚠️ Ingresa el código de 4 letras del televisor'); return; }
  const targetVal = document.getElementById('linkTargetSelect')?.value || 'demo';

  const isDemoAccount = targetVal === 'demo';
  const demoPhoneInput = (document.getElementById('demoClientPhone')?.value || '').replace(/[^0-9]/g, '');
  let email = 'vip.8294@videm.tv', password = 'Videm4K.8294**', targetName = 'Demo VIDEM', targetPhone = demoPhoneInput || '573015568904';
  if (targetVal === 'manual') {
    email = document.getElementById('manualStremioUser').value.trim();
    password = document.getElementById('manualStremioPass').value.trim();
    targetName = email;
  } else if (targetVal !== 'demo') {
    const c = crmClients.find(x => x.id === targetVal);
    if (!c) return;
    email = c.stremio_user; password = c.stremio_pass; targetName = c.name; targetPhone = c.phone;
  }

  const btn = document.getElementById('btnLinkDemo');
  const btnText = document.getElementById('btnLinkDemoText');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = '⏳ Vinculando TV...';
  const t0 = performance.now();

  try {
    const loginRes = await fetch('https://api.strem.io/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const authKey = (await loginRes.json()).result?.authKey;
    if (!authKey) throw new Error('Error al iniciar sesión en Stremio con ' + email);

    const srvRes = await fetch(`${getApiBase()}/api/link-device`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, authKey, isDemo: isDemoAccount, phone: targetPhone })
    });
    const srvData = await srvRes.json();
    if (!srvData.success) throw new Error(srvData.error || 'No se pudo vincular el código');

    const elapsed = ((performance.now() - t0) / 1000).toFixed(2) + 's';
    lastDeliveryData = { name: targetName, phone: targetPhone, code, accountName: targetName, accountEmail: email };
    const box = document.getElementById('linkLiveTelemetryBox');
    if (box) {
      box.style.display = 'block';
      document.getElementById('telemetryTitle').textContent = `🎉 ¡TV (${code}) Vinculado con Éxito!`;
      document.getElementById('telemetryLatency').textContent = `Latencia: ${elapsed}`;
      const autoCutNote = isDemoAccount
        ? (demoPhoneInput
          ? ` ⏱️ Auto-corte en 2h + envío de planes programado a +${escapeHtml(demoPhoneInput)}.`
          : ` ⏱️ Auto-corte automático programado en 2 horas.`)
        : '';
      document.getElementById('telemetryDetail').innerHTML = `Sincronizado a <strong>${escapeHtml(targetName)}</strong> (<code>${escapeHtml(email)}</code>).${autoCutNote}`;
    }
    showToast(`🚀 Pantalla (${code}) enlazada en ${elapsed}`);
  } catch (err) {
    showToast('⚠️ ' + err.message);
  } finally {
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = '🚀 Vincular TV en Vivo';
  }
}

function openWhatsAppDeliveryChat() {
  const clean = (lastDeliveryData.phone || '').replace(/[^0-9]/g, '');
  const msg = `✦ *VIDEM 4K Cinema* 🍿\n\n¡Listo, ${lastDeliveryData.name}! Tu televisor ya quedó enlazado a nuestra red privada 4K Remux. ¡Que disfrutes la función!`;
  if (clean.length >= 10) window.open(`https://wa.me/${clean}?text=${encodeURIComponent(msg)}`, '_blank');
  else copyText(msg, 'Mensaje copiado');
}

function copyDeliverySuccessMessage() {
  copyText(`✦ *VIDEM 4K Cinema* 🍿\n\n¡Listo, ${lastDeliveryData.name}! Tu televisor ya quedó enlazado a nuestra red privada 4K Remux.`, 'Mensaje copiado');
}

async function toggleDemoStream(action) {
  showToast(action === 'cut' ? '⏳ Cortando señal Demo...' : '⏳ Restaurando señal Demo...');
  try {
    await fetch(`${getApiBase()}/api/toggle-demo-signal`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    });
    setTimeout(() => refreshDemoLiveStatus(true), 500);
  } catch (e) { showToast('⚠️ Error en conmutador demo'); }
}

async function refreshDemoLiveStatus(notify = false) {
  const label = document.getElementById('demoStreamLabel');
  const telemetry = document.getElementById('demoLiveTelemetry');
  if (!label) return;
  try {
    const res = await fetch(`${getApiBase()}/api/toggle-demo-signal?action=status&t=${Date.now()}`);
    const data = await res.json();
    if (!data.success) return;
    label.textContent = data.isOnline ? '🟢 Señal ACTIVA (80 Mbps Remux)' : `🔴 Señal CORTADA (${data.masterStatus})`;
    if (telemetry) telemetry.textContent = data.rdActiveCount > 0 ? `🎬 RD: ${data.rdActiveCount} stream(s) activos` : '🧊 RD: 0 streams activos';
    if (notify) showToast(data.isOnline ? '🟢 Demo ONLINE' : '🔴 Demo CORTADA');
  } catch (e) {}
}

// =========================================================================
// 12. UTILIDADES, RELOJ & EXPORTAR
// =========================================================================

function startLiveClock() {
  const update = () => {
    const el = document.getElementById('liveClock');
    if (el) el.textContent = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour12: false });
  };
  update();
  setInterval(update, 1000);
}

function exportClientsJSON() {
  const a = document.createElement('a');
  a.href = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ clients: crmClients, payments: crmPayments, expenses: crmExpenses }, null, 2));
  a.download = `VIDEM_Backup_${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  showToast('📥 Respaldo JSON descargado');
}

function copyField(fieldId) {
  const input = document.getElementById(fieldId);
  if (input) copyText(input.value, 'Copiado al portapapeles');
}

function copyText(text, msg) {
  navigator.clipboard.writeText(text).then(() => showToast(msg || 'Copiado')).catch(() => showToast('⚠️ No se pudo copiar'));
}

function showToast(message) {
  const toast = document.getElementById('toastNotification');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3200);
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// PWA Install
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  const btn = document.getElementById('btnPwaInstall');
  if (btn) btn.style.display = 'inline-flex';
});

function triggerPwaInstall() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  deferredPrompt = null;
}

async function submitManualVaultMagnet() {
  const imdbId = (document.getElementById('vaultImdbId')?.value || '').trim();
  const titleName = (document.getElementById('vaultTitleName')?.value || '').trim();
  const type = document.getElementById('vaultMediaType')?.value || 'movie';
  const audioRegion = document.getElementById('vaultAudioRegion')?.value || 'latam';
  const quality = document.getElementById('vaultQuality')?.value || '1080p';
  const seasonEpRaw = (document.getElementById('vaultSeasonEp')?.value || '').trim();
  const magnet = (document.getElementById('vaultMagnetUri')?.value || '').trim();
  const notifyPhone = (document.getElementById('vaultNotifyPhone')?.value || '').trim();
  const btn = document.getElementById('btnSubmitVaultMagnet');
  const fb = document.getElementById('vaultMagnetFeedback');

  if (!imdbId || !titleName || !magnet) {
    showToast('⚠️ Completa IMDb ID, Título y enlace Magnet');
    return;
  }

  let season = null;
  let episode = null;
  if (type === 'series' && seasonEpRaw) {
    const m = seasonEpRaw.match(/(\d+)\s*[xXeE:]\s*(\d+)/);
    if (m) {
      season = parseInt(m[1], 10);
      episode = parseInt(m[2], 10);
    } else if (/^\d+$/.test(seasonEpRaw)) {
      season = parseInt(seasonEpRaw, 10);
    }
  }

  if (btn) btn.disabled = true;
  if (fb) fb.textContent = '⏳ Inyectando magnet en Real-Debrid y Bóveda Compartida...';

  try {
    const res = await fetch('/api/request-title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'inject_magnet',
        imdbId,
        titleName,
        type,
        season,
        episode,
        audioRegion,
        quality,
        magnet,
        notifyPhone,
        addedBy: 'admin_console'
      })
    });
    const data = await res.json();
    if (data.success) {
      if (fb) fb.textContent = data.message;
      showToast(data.message);
      document.getElementById('vaultMagnetUri').value = '';
      if (document.getElementById('vaultNotifyPhone')) document.getElementById('vaultNotifyPhone').value = '';
    } else {
      if (fb) fb.textContent = '❌ ' + (data.error || 'Error inyectando magnet');
      showToast('❌ ' + (data.error || 'Error inyectando magnet'));
    }
  } catch (err) {
    if (fb) fb.textContent = '❌ Error de red: ' + err.message;
    showToast('❌ Error de red');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// =========================================================================
// 11. BÓVEDA COMPARTIDA VIDEM (GESTIÓN MÓVIL DE MAGNETS & REAL-DEBRID)
// =========================================================================

function applyVaultDeepLinkFromUrl() {
  if (currentUser?.role !== 'superadmin') return;
  try {
    const params = new URLSearchParams(window.location.search);
    const vImdb = params.get('vault_imdb');
    if (!vImdb) return;
    const vType = params.get('vault_type') === 'series' ? 'series' : 'movie';
    const vSeason = params.get('vault_season') || '';
    const vEp = params.get('vault_ep') || '';
    const vTitle = params.get('vault_title') || '';
    const vReason = params.get('vault_reason') || 'audio_latino';

    prefillVaultFromTicket({
      imdb_id: vImdb,
      media_type: vType,
      season: vSeason,
      episode: vEp,
      title: vTitle,
      reason: vReason
    });
    switchTab('tab-vault');
  } catch (e) { }
}

function prefillVaultFromTicket(t) {
  const isSub = t.reason === 'subtitles';
  if (isSub) {
    const imdbEl = document.getElementById('vaultSubImdbId');
    const typeEl = document.getElementById('vaultSubMediaType');
    const seasonEl = document.getElementById('vaultSubSeason');
    const epEl = document.getElementById('vaultSubEpisode');
    const titleEl = document.getElementById('vaultSubTitle');
    if (imdbEl) imdbEl.value = t.imdb_id || '';
    if (typeEl) typeEl.value = t.media_type === 'series' ? 'series' : 'movie';
    onVaultSubTypeChange();
    if (seasonEl) seasonEl.value = t.season || '';
    if (epEl) epEl.value = t.episode || '';
    if (titleEl) titleEl.value = t.title || '';
    document.getElementById('vaultSubForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(`💬 Formulario de Subtítulos pre-llenado: ${t.title || t.imdb_id}`);
  } else {
    const imdbEl = document.getElementById('vaultImdbId');
    const typeEl = document.getElementById('vaultMediaType');
    const seasonEl = document.getElementById('vaultSeason');
    const epEl = document.getElementById('vaultEpisode');
    const titleEl = document.getElementById('vaultTitle');
    const audioEl = document.getElementById('vaultAudio');
    if (imdbEl) imdbEl.value = t.imdb_id || '';
    if (typeEl) typeEl.value = t.media_type === 'series' ? 'series' : 'movie';
    onVaultTypeChange();
    if (seasonEl) seasonEl.value = t.season || '';
    if (epEl) {
      epEl.value = '';
      epEl.placeholder = t.episode ? `Cliente pidió Ep ${t.episode} (vacío = Pack Temporada completa)` : 'Vacío = auto-mapear toda la temporada';
    }
    if (titleEl) titleEl.value = t.title || '';
    if (audioEl) {
      audioEl.value = t.reason === 'audio_es' ? 'es' : 'latam';
    }
    updateVaultShortcutLinks();
    document.getElementById('vaultPublishForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(`🧲 Formulario pre-llenado: ${t.title || t.imdb_id}. Toca "Abrir DMM" para buscar el hash.`);
  }
}

function onVaultTypeChange() {
  const typeEl = document.getElementById('vaultMediaType');
  const row = document.getElementById('vaultSeriesRow');
  if (row && typeEl) {
    row.style.display = typeEl.value === 'series' ? '' : 'none';
  }
  updateVaultShortcutLinks();
}

function updateVaultShortcutLinks() {
  const imdbRaw = (document.getElementById('vaultImdbId')?.value || '').trim();
  const imdbMatch = imdbRaw.match(/(tt\d{5,10})/i);
  const imdb = imdbMatch ? imdbMatch[1].toLowerCase() : '';
  const type = document.getElementById('vaultMediaType')?.value || 'movie';
  const season = (document.getElementById('vaultSeason')?.value || '').trim();
  const btnDmm = document.getElementById('btnVaultOpenDmm');
  if (!btnDmm) return;

  if (imdb && type === 'series') {
    btnDmm.href = `https://debridmediamanager.com/show/${imdb}/${season || 1}`;
  } else if (imdb) {
    btnDmm.href = `https://debridmediamanager.com/movie/${imdb}`;
  } else {
    btnDmm.href = 'https://debridmediamanager.com';
  }
}

async function loadVaultData(notify = false) {
  const rdListEl = document.getElementById('vaultRdTorrentsList');
  const accEl = document.getElementById('vaultMagnetsAccordion');
  const missingBanner = document.getElementById('vaultTableMissingBanner');
  const countBadge = document.getElementById('vaultCountBadge');

  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets`, {
      method: 'GET',
      headers: {
        ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
      }
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Error cargando bóveda');

    if (missingBanner) missingBanner.style.display = data.tableMissing ? 'block' : 'none';

    // 1. Renderizar torrents recientes de Real-Debrid
    const rdTorrents = Array.isArray(data.rdTorrents) ? data.rdTorrents : [];
    if (rdListEl) {
      if (rdTorrents.length === 0) {
        rdListEl.innerHTML = '<div style="color:#64748B; font-size:0.82rem; padding:10px;">No hay torrents recientes en tu cuenta Real-Debrid.</div>';
      } else {
        rdListEl.innerHTML = rdTorrents.map(t => {
          const isReady = t.status === 'downloaded' || Number(t.progress) === 100;
          const statusColor = isReady ? '#34D399' : '#FBBF24';
          const sizeGb = t.bytes ? (Number(t.bytes) / (1024 ** 3)).toFixed(2) + ' GB' : '';
          const safeHash = escapeHtml(t.hash || '');
          const safeName = escapeHtml(t.filename || 'Sin nombre');
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08);">
              <div style="min-width:0; flex:1;">
                <div style="font-size:0.82rem; font-weight:700; color:#F8FAFC; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${safeName}">${safeName}</div>
                <div style="font-size:0.72rem; color:#94A3B8; margin-top:2px;">
                  <span style="color:${statusColor}; font-weight:700;">● ${escapeHtml(t.status || '')} (${t.progress || 0}%)</span>
                  ${sizeGb ? ` · ${sizeGb}` : ''} · <code>${safeHash.slice(0, 10)}...</code>
                </div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" onclick="useRdTorrentInVault('${safeHash}', '${safeName.replace(/'/g, '')}')">
                <span>🧲 Usar</span>
              </button>
            </div>
          `;
        }).join('');
      }
    }

    // 2. Renderizar catálogo publicado en Bóveda como acordeón desplegable agrupado por Título (IMDb)
    const items = Array.isArray(data.items) ? data.items : [];
    const byHashMap = new Map();
    for (const row of items) {
      const hKey = `${row.imdb_id}|${row.info_hash}`;
      if (!byHashMap.has(hKey)) byHashMap.set(hKey, { ...row, episodes: [] });
      if (row.episode !== null && row.episode !== undefined) {
        byHashMap.get(hKey).episodes.push(`T${row.season || '?'}E${row.episode}`);
      }
    }
    const byTitleMap = new Map();
    for (const g of byHashMap.values()) {
      const tKey = g.imdb_id;
      if (!byTitleMap.has(tKey)) {
        byTitleMap.set(tKey, { imdb_id: g.imdb_id, title: g.title || g.imdb_id, media_type: g.media_type, packs: [] });
      }
      byTitleMap.get(tKey).packs.push(g);
    }
    const titleGroups = Array.from(byTitleMap.values());
    if (countBadge) countBadge.textContent = `${titleGroups.length} títulos (${byHashMap.size} magnets)`;

    if (accEl) {
      if (titleGroups.length === 0) {
        accEl.innerHTML = '<div style="text-align:center; color:#64748B; font-size:0.84rem; padding:12px;">Sin magnets publicados aún. Pega uno arriba o importa desde tu nube RD.</div>';
      } else {
        accEl.innerHTML = titleGroups.map(tg => {
          const icon = tg.media_type === 'movie' ? '🎬' : '📺';
          const totalEps = tg.packs.reduce((acc, p) => acc + p.episodes.length, 0);
          const summaryBadge = tg.media_type === 'movie'
            ? `${tg.packs.length} archivo(s)`
            : `${tg.packs.length} pack(s)${totalEps > 0 ? ` · ${totalEps} eps` : ''}`;
          const rowsHtml = tg.packs.map(g => {
            const cov = g.media_type === 'movie'
              ? '🎬 Película'
              : (g.episodes.length > 1
                ? `📺 Pack T${g.season || '?'} (${g.episodes.length} eps)`
                : (g.episodes.length === 1 ? `📺 ${g.episodes[0]}` : `📺 Temporada ${g.season || 'Completa'}`));
            const aud = g.audio_region === 'latam' ? '🇲🇽 Latino' : (g.audio_region === 'es' ? '🇪🇸 España' : '🇺🇸 Original');
            return `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:8px 10px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06);">
                <div style="font-size:0.8rem; color:#E2E8F0;">
                  <strong>${escapeHtml(cov)}</strong> · ${aud} · <strong>${escapeHtml(g.quality || '1080p')}</strong>
                  <span style="color:#94A3B8; margin-left:6px;"><code>${escapeHtml(String(g.info_hash || '').slice(0, 10))}...</code></span>
                </div>
                <button type="button" class="btn btn-outline btn-sm" style="color:#F87171; border-color:rgba(248,113,113,0.35);"
                  onclick="deleteVaultHash('${escapeHtml(g.info_hash)}', '${escapeHtml((g.title || '').replace(/'/g, ''))}')">
                  <span>🗑️ Quitar</span>
                </button>
              </div>
            `;
          }).join('');
          return `
            <details style="border:1px solid rgba(255,255,255,0.1); border-radius:10px; background:rgba(15,23,42,0.55); overflow:hidden;">
              <summary style="cursor:pointer; list-style:none; padding:11px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-weight:700; color:#F8FAFC;">
                <span>▸ ${icon} ${escapeHtml(tg.title)} <code style="font-size:0.74rem; color:#94A3B8; font-weight:500; margin-left:4px;">${escapeHtml(tg.imdb_id)}</code></span>
                <span style="font-size:0.75rem; color:#34D399; background:rgba(16,185,129,0.14); padding:3px 9px; border-radius:999px; white-space:nowrap;">${escapeHtml(summaryBadge)}</span>
              </summary>
              <div style="padding:8px 12px 12px; display:flex; flex-direction:column; gap:6px; border-top:1px solid rgba(255,255,255,0.06);">
                ${rowsHtml}
              </div>
            </details>
          `;
        }).join('');
      }
    }

    if (notify) showToast('🔄 Bóveda VIDEM y Real-Debrid actualizados');
    loadVaultSubtitles();
    loadVaultTickets();
  } catch (err) {
    if (notify) showToast('⚠️ ' + err.message);
  }
}

function useRdTorrentInVault(hash, filename) {
  const magEl = document.getElementById('vaultMagnet');
  const titleEl = document.getElementById('vaultTitle');
  const typeEl = document.getElementById('vaultMediaType');
  const seasonEl = document.getElementById('vaultSeason');

  if (magEl) magEl.value = hash;
  // Detectar si el nombre sugiere serie/temporada
  const sMatch = String(filename || '').match(/s(\d{1,2})\b|temporada[\s._-]*(\d{1,2})/i);
  if (sMatch && typeEl && seasonEl) {
    typeEl.value = 'series';
    onVaultTypeChange();
    seasonEl.value = parseInt(sMatch[1] || sMatch[2], 10);
  }
  if (titleEl && !titleEl.value.trim() && filename) {
    titleEl.value = filename.replace(/\.(mkv|mp4|avi)$/i, '').replace(/[._]+/g, ' ').slice(0, 60);
  }
  document.getElementById('vaultPublishForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast('🧲 Hash cargado al formulario. Verifica el IMDb ID y pulsa Publicar.');
}

async function publishVaultMagnet() {
  const btn = document.getElementById('btnVaultPublish');
  const resBox = document.getElementById('vaultPublishResult');
  const payload = {
    imdb_id: (document.getElementById('vaultImdbId')?.value || '').trim(),
    media_type: document.getElementById('vaultMediaType')?.value || 'movie',
    season: (document.getElementById('vaultSeason')?.value || '').trim(),
    episode: (document.getElementById('vaultEpisode')?.value || '').trim(),
    title: (document.getElementById('vaultTitle')?.value || '').trim(),
    magnet_or_hash: (document.getElementById('vaultMagnet')?.value || '').trim(),
    audio_region: document.getElementById('vaultAudio')?.value || 'latam',
    quality: document.getElementById('vaultQuality')?.value || '1080p',
    cache_in_rd: Boolean(document.getElementById('vaultCacheInRd')?.checked)
  };

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>⏳ Cargando en Real-Debrid y mapeando episodios...</span>';
  }
  if (resBox) {
    resBox.style.display = 'block';
    resBox.style.background = 'rgba(0,240,255,0.08)';
    resBox.style.color = '#00F0FF';
    resBox.textContent = '⏳ Conectando con Real-Debrid y publicando en la Bóveda VIDEM...';
  }

  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Error publicando en bóveda');

    if (resBox) {
      resBox.style.background = 'rgba(16,185,129,0.14)';
      resBox.style.color = '#34D399';
      resBox.textContent = data.message || '✅ Publicado correctamente para todos los TVs.';
    }
    if (document.getElementById('vaultMagnet')) document.getElementById('vaultMagnet').value = '';
    showToast('🚀 ¡Publicado en Bóveda VIDEM para todos los TVs!');
    loadVaultData(false);
  } catch (err) {
    if (resBox) {
      resBox.style.background = 'rgba(248,113,113,0.14)';
      resBox.style.color = '#F87171';
      resBox.textContent = '❌ ' + err.message;
    }
    showToast('❌ ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>🚀 Cargar en RD y Publicar a todos los TVs</span>';
    }
  }
}

async function deleteVaultHash(hash, title) {
  if (!confirm(`¿Quitar "${title || hash}" de la Bóveda Compartida VIDEM?`)) return;
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?hash=${encodeURIComponent(hash)}`, {
      method: 'DELETE',
      headers: {
        ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
      }
    });
    const data = await res.json();
    if (data.success) {
      showToast('🗑️ Eliminado de la Bóveda VIDEM');
      loadVaultData(false);
    } else {
      showToast('⚠️ No se pudo eliminar');
    }
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}

// =========================================================================
// 12. BÓVEDA DE SUBTÍTULOS SINCRONIZADOS (.SRT)
// =========================================================================

function onVaultSubTypeChange() {
  const typeEl = document.getElementById('vaultSubMediaType');
  const row = document.getElementById('vaultSubSeriesRow');
  if (row && typeEl) {
    row.style.display = typeEl.value === 'series' ? '' : 'none';
  }
}

async function loadVaultSubtitles() {
  const accEl = document.getElementById('vaultSubsAccordion');
  const missingBanner = document.getElementById('vaultSubsTableMissingBanner');
  if (!accEl) return;
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=subtitles`, {
      method: 'GET',
      headers: { ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {}) }
    });
    const data = await res.json();
    if (missingBanner) missingBanner.style.display = data.tableMissing ? 'block' : 'none';
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) {
      accEl.innerHTML = '<div style="text-align:center; color:#64748B; font-size:0.84rem; padding:12px;">Sin subtítulos propios publicados aún.</div>';
      return;
    }

    // Agrupar subtítulos por Título (imdb_id) y ordenar por Temporada -> Episodio
    const byTitle = new Map();
    for (const s of items) {
      const key = s.imdb_id;
      if (!byTitle.has(key)) {
        byTitle.set(key, { imdb_id: s.imdb_id, title: s.title || s.imdb_id, media_type: s.media_type, subs: [] });
      }
      byTitle.get(key).subs.push(s);
    }

    accEl.innerHTML = Array.from(byTitle.values()).map(group => {
      group.subs.sort((a, b) => (Number(a.season || 0) - Number(b.season || 0)) || (Number(a.episode || 0) - Number(b.episode || 0)));
      const icon = group.media_type === 'movie' ? '🎬' : '📺';
      // Resumen por temporadas (ej. T1: 13 · T2: 12)
      let badgeText = `${group.subs.length} subtítulo(s)`;
      if (group.media_type !== 'movie') {
        const sCounts = new Map();
        for (const s of group.subs) {
          const sk = `T${s.season || '?'}`;
          sCounts.set(sk, (sCounts.get(sk) || 0) + 1);
        }
        badgeText = Array.from(sCounts.entries()).map(([k, v]) => `${k}: ${v} eps`).join(' · ');
      }

      const rowsHtml = group.subs.map(s => {
        const cov = s.media_type === 'movie' ? '🎬 Película' : `T${s.season || '?'}E${s.episode || '?'}`;
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06);">
            <div style="font-size:0.8rem; color:#E2E8F0; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              <strong style="color:#00F0FF;">${escapeHtml(cov)}</strong>
              <span style="color:#94A3B8; margin-left:6px;">${escapeHtml(s.label || 'Español Sync #1')}</span>
            </div>
            <button type="button" class="btn btn-outline btn-sm" style="color:#F87171; border-color:rgba(248,113,113,0.35); padding:3px 8px;"
              onclick="deleteVaultSubtitle('${escapeHtml(s.id)}', '${escapeHtml((s.title || '').replace(/'/g, ''))} ${escapeHtml(cov)}')">
              <span>🗑️</span>
            </button>
          </div>
        `;
      }).join('');

      return `
        <details style="border:1px solid rgba(255,255,255,0.1); border-radius:10px; background:rgba(15,23,42,0.55); overflow:hidden;">
          <summary style="cursor:pointer; list-style:none; padding:11px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; font-weight:700; color:#F8FAFC;">
            <span>▸ ${icon} ${escapeHtml(group.title)} <code style="font-size:0.74rem; color:#94A3B8; font-weight:500; margin-left:4px;">${escapeHtml(group.imdb_id)}</code></span>
            <span style="font-size:0.75rem; color:#00F0FF; background:rgba(0,240,255,0.12); padding:3px 9px; border-radius:999px; white-space:nowrap;">${escapeHtml(badgeText)}</span>
          </summary>
          <div style="padding:8px 12px 12px; display:grid; grid-template-columns:repeat(auto-fill, minmax(230px, 1fr)); gap:6px; border-top:1px solid rgba(255,255,255,0.06); max-height:320px; overflow-y:auto;">
            ${rowsHtml}
          </div>
        </details>
      `;
    }).join('');
  } catch (e) { }
}

async function readSubtitleFileUtf8(file) {
  const buf = await file.arrayBuffer();
  // Intentar UTF-8 estricto primero; si el .srt viene en Windows-1252 / Latin-1 (SubDivX / aRGENTeaM),
  // decodificar en windows-1252 para preservar al 100% tildes (á, é, í, ó, ú), ñ, ¿ y ¡ sin rombos 
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (e) {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function parseSrtSeasonEpFromFilename(name, fallbackSeason, fallbackEp) {
  const str = String(name || '').trim();
  let m = str.match(/s(\d{1,2})[\s._-]*e(\d{1,3})/i) || str.match(/\b(\d{1,2})x(\d{1,3})\b/i) || str.match(/\b(\d{1,2})-(\d{2})\b/);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  m = str.match(/\b(?:ep?\.?|cap\.?)\s*(\d{1,3})\b/i);
  if (m && fallbackSeason) return { season: parseInt(fallbackSeason, 10), episode: parseInt(m[1], 10) };
  // Formato numérico al inicio del nombre (ej. "01.- Ebb Tide.srt", "02 - Nombre.srt", "12. Nombre.srt")
  m = str.match(/^(\d{1,2})[\s._-]+/);
  if (m && fallbackSeason) return { season: parseInt(fallbackSeason, 10), episode: parseInt(m[1], 10) };
  return {
    season: fallbackSeason ? parseInt(fallbackSeason, 10) : null,
    episode: fallbackEp ? parseInt(fallbackEp, 10) : null
  };
}

async function publishVaultSubtitle() {
  const btn = document.getElementById('btnVaultSubPublish');
  const resBox = document.getElementById('vaultSubResult');
  const fileInput = document.getElementById('vaultSubFile');
  const files = Array.from(fileInput?.files || []);
  if (files.length === 0) {
    showToast('⚠️ Selecciona al menos un archivo .srt primero');
    return;
  }

  const imdbId = (document.getElementById('vaultSubImdbId')?.value || '').trim();
  const mediaType = document.getElementById('vaultSubMediaType')?.value || 'movie';
  const baseSeason = (document.getElementById('vaultSubSeason')?.value || '').trim();
  const baseEpisode = (document.getElementById('vaultSubEpisode')?.value || '').trim();
  const title = (document.getElementById('vaultSubTitle')?.value || '').trim();

  if (btn) btn.disabled = true;
  if (resBox) {
    resBox.style.display = 'block';
    resBox.style.background = 'rgba(0,240,255,0.08)';
    resBox.style.color = '#00F0FF';
  }

  let okCount = 0;
  let lastError = '';
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (btn) btn.innerHTML = `<span>⏳ Subiendo ${i + 1}/${files.length}: ${escapeHtml(file.name.slice(0, 28))}...</span>`;
      if (resBox) resBox.textContent = `⏳ Procesando ${i + 1}/${files.length} (auto-corrigiendo tildes UTF-8)...`;

      const srtContent = await readSubtitleFileUtf8(file);
      const parsed = mediaType === 'series'
        ? parseSrtSeasonEpFromFilename(file.name, baseSeason, files.length === 1 ? baseEpisode : '')
        : { season: null, episode: null };

      const payload = {
        imdb_id: imdbId,
        media_type: mediaType,
        season: parsed.season,
        episode: parsed.episode,
        title,
        lang: 'spa',
        label: file.name,
        srt_content: srtContent
      };

      const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=subtitles`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) okCount++;
      else lastError = data.error || 'Error subiendo subtítulo';
    }

    if (okCount === 0) throw new Error(lastError || 'No se pudo subir ningún subtítulo');

    if (resBox) {
      resBox.style.background = 'rgba(16,185,129,0.14)';
      resBox.style.color = '#34D399';
      resBox.textContent = files.length > 1
        ? `✅ ¡Lote completado! ${okCount}/${files.length} subtítulos sincronizados (UTF-8 limpio) publicados como #1 en todos los TVs.`
        : `✅ Subtítulo sincronizado (UTF-8 con tildes limpias) publicado como #1 en todos los TVs.`;
    }
    if (fileInput) fileInput.value = '';
    showToast(`💬 ¡${okCount} subtítulo(s) publicado(s) con tildes perfectas!`);
    loadVaultSubtitles();
  } catch (err) {
    if (resBox) {
      resBox.style.background = 'rgba(248,113,113,0.14)';
      resBox.style.color = '#F87171';
      resBox.textContent = '❌ ' + err.message;
    }
    showToast('❌ ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<span>💬 Publicar Subtítulo #1 a Todos los TVs</span>'; }
  }
}

async function deleteVaultSubtitle(id, title) {
  if (!confirm(`¿Quitar el subtítulo sincronizado de "${title || id}"?`)) return;
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=subtitles&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {}) }
    });
    const data = await res.json();
    if (data.success) {
      showToast('🗑️ Subtítulo eliminado de la Bóveda');
      loadVaultSubtitles();
    }
  } catch (e) { }
}

// =========================================================================
// 13. BANDEJA DE TICKETS CONCIERGE (SOLICITUDES DESDE SMART TV)
// =========================================================================

let cachedVaultTickets = [];

async function loadVaultTickets() {
  const listEl = document.getElementById('vaultTicketsList');
  const badgeEl = document.getElementById('vaultTicketsCountBadge');
  const missingBanner = document.getElementById('vaultTicketsTableMissingBanner');
  if (!listEl) return;
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=tickets`, {
      method: 'GET',
      headers: { ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {}) }
    });
    const data = await res.json();
    if (missingBanner) missingBanner.style.display = data.tableMissing ? 'block' : 'none';
    const items = Array.isArray(data.items) ? data.items : [];
    cachedVaultTickets = items;
    if (badgeEl) badgeEl.textContent = `${items.length} pendiente(s)`;
    if (items.length === 0) {
      listEl.innerHTML = '<div style="color:#64748B; font-size:0.82rem; padding:8px;">Sin solicitudes pendientes de clientes. 🎉</div>';
      return;
    }

    const reasonLabels = {
      video: '🛠️ Video / Formato',
      smarttv_compat: '🛠️ Video / Formato',
      audio_latino: '🎙️ Audio Latino',
      audio_es: '🎙️ Castellano',
      subtitles: '💬 Subtítulos',
      watching_release: '📡 Radar Estreno (En Cines)'
    };

    listEl.innerHTML = items.map((t, idx) => {
      const epStr = t.media_type === 'series' && t.season ? ` · T${t.season}${t.episode ? `E${t.episode}` : ''}` : '';
      const rBadge = reasonLabels[t.reason] || '🎙️ Audio';
      const sourceHref = t.reason === 'subtitles'
        ? 'https://www.subdivx.com'
        : (t.media_type === 'series'
          ? `https://debridmediamanager.com/show/${encodeURIComponent(t.imdb_id)}/${t.season || 1}`
          : `https://debridmediamanager.com/movie/${encodeURIComponent(t.imdb_id)}`);
      const sourceBtnLabel = t.reason === 'subtitles' ? '🌐 SubDivX' : '⚡ DMM';
      return `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:10px 12px; border-radius:10px; background:rgba(245,158,11,0.06); border:1px solid rgba(245,158,11,0.28);">
          <div style="min-width:0; flex:1;">
            <div style="font-size:0.84rem; font-weight:700; color:#F8FAFC;">
              ${escapeHtml(t.title || t.imdb_id)}<span style="color:#00F0FF;">${escapeHtml(epStr)}</span>
              <span style="font-size:0.72rem; background:rgba(245,158,11,0.18); color:#FBBF24; padding:2px 8px; border-radius:999px; margin-left:6px;">${rBadge}</span>
            </div>
            <div style="font-size:0.74rem; color:#94A3B8; margin-top:3px;">
              👤 ${escapeHtml(t.client_name || 'Cliente VIP')}${t.client_phone ? ` (+${escapeHtml(t.client_phone)})` : ''} · <code>${escapeHtml(t.imdb_id)}</code>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="prefillVaultFromTicket(cachedVaultTickets[${idx}])">
              <span>⚡ Pre-llenar</span>
            </button>
            <a href="${sourceHref}" target="_blank" class="btn btn-secondary btn-sm">
              <span>${sourceBtnLabel}</span>
            </a>
            <button type="button" class="btn btn-outline btn-sm" style="color:#10B981; border-color:rgba(16,185,129,0.4);" title="Cerrar y avisar por WhatsApp que ya está listo" onclick="resolveVaultTicket('${escapeHtml(t.id)}', 'resolved')">
              <span>✅ Listo</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="color:#38BDF8; border-color:rgba(56,189,248,0.4);" title="Cerrar y avisar por WhatsApp que solo está en Original + Subtítulos" onclick="resolveVaultTicket('${escapeHtml(t.id)}', 'subtitled_only')">
              <span>💬 Solo Sub</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="color:#94A3B8;" title="Descartar sin enviar WhatsApp" onclick="dismissVaultTicket('${escapeHtml(t.id)}')">
              <span>✕</span>
            </button>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) { }
}

async function resolveVaultTicket(id, mode = 'resolved') {
  const label = mode === 'subtitled_only'
    ? '¿Cerrar este ticket y enviar WhatsApp avisando que la mejor alternativa disponible es Audio Original + Subtítulos?'
    : '¿Cerrar este ticket y avisar al cliente por WhatsApp que su solicitud ya está lista?';
  if (!confirm(label)) return;
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=tickets`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {})
      },
      body: JSON.stringify({ id, mode })
    });
    const data = await res.json();
    if (data.success) {
      showToast(data.waNotified
        ? (mode === 'subtitled_only' ? '💬 Ticket cerrado y disclaimer enviado por WhatsApp' : '✅ Ticket cerrado y aviso enviado por WhatsApp')
        : '✅ Ticket cerrado (cliente sin WhatsApp válido)');
      loadVaultTickets();
    }
  } catch (e) {
    showToast('❌ Error cerrando ticket', 'error');
  }
}

async function dismissVaultTicket(id) {
  try {
    const res = await fetch(`${getApiBase()}/api/vault-magnets?kind=tickets&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { ...(authToken ? { 'Authorization': 'Bearer ' + authToken } : {}) }
    });
    const data = await res.json();
    if (data.success) {
      showToast('✅ Ticket cerrado');
      loadVaultTickets();
    }
  } catch (e) { }
}

async function runReleaseRadarNow() {
  const btn = document.getElementById('btnRunReleaseRadar');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span>⏳ Escaneando estrenos...</span>'; }
  showToast('📡 Ejecutando Radar de Estrenos contra cartelera TMDB y lista de espera...');
  try {
    const res = await fetch(`${getApiBase()}/api/release-radar`, { method: 'GET' });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Error ejecutando radar');
    const rel = (data.releasedTitles || []).length;
    const miss = (data.missingLatinoAlerts || []).length;
    const scanned = (data.tmdbScanned || []).length;
    showToast(`📡 Radar OK: ${scanned} estrenos revisados · ${rel} liberados · ${miss} pendientes de Latino${data.adminNotified ? ' (Resumen enviado a WhatsApp)' : ''}`);
    loadVaultTickets();
  } catch (err) {
    showToast('❌ Radar error: ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<span>📡 Radar Estrenos</span>'; }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  checkExistingAuth();
});
