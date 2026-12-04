/**
 * VIDEM VIP Client App Logic
 */

let activeClient = null;
let deferredPrompt = null;

// PWA Install Prompt Handler
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  const banner = document.getElementById('pwaInstallBanner');
  if (banner) banner.style.display = 'flex';
});

function triggerPwaInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then((choiceResult) => {
      if (choiceResult.outcome === 'accepted') {
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.style.display = 'none';
      }
      deferredPrompt = null;
    });
  }
}

// Session Initialization
document.addEventListener('DOMContentLoaded', () => {
  // Parse query parameters (ej. ?vip=9299 o ?activar=1)
  const urlParams = new URLSearchParams(window.location.search);
  const vipParam = urlParams.get('vip') || urlParams.get('user');
  const activarParam = urlParams.get('activar');
  const countryParam = urlParams.get('pais') || urlParams.get('country');

  if (vipParam) {
    const userField = document.getElementById('clientUser');
    if (userField) userField.value = vipParam;
    const actUserField = document.getElementById('actUser');
    if (actUserField) actUserField.value = vipParam;
  }

  // Pre-seleccionar código de país (España vs Latinoamérica)
  const isSpain = (
    countryParam === 'es' ||
    countryParam === '34' ||
    document.referrer.includes('/es') ||
    (typeof Intl !== 'undefined' && (Intl.DateTimeFormat().resolvedOptions().timeZone || '').includes('Madrid'))
  );
  const countrySelect = document.getElementById('actCountryCode');
  if (countrySelect && isSpain) {
    countrySelect.value = '34';
  }

  // Enlace a tarifas según región
  const linkTarifas = document.getElementById('linkTarifas');
  if (linkTarifas && isSpain) {
    linkTarifas.href = '/es#tarifas';
  }

  if (activarParam) {
    openActivationModal();
  }

  const saved = localStorage.getItem('videm_client_session_v1');
  if (saved) {
    try {
      activeClient = JSON.parse(saved);
      showClientDashboard();
    } catch (e) {
      localStorage.removeItem('videm_client_session_v1');
      showLoginView();
    }
  } else {
    showLoginView();
  }

  // Register PWA Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
});

// View Toggles
function showLoginView() {
  document.getElementById('loginSection').style.display = 'block';
  document.getElementById('clientDashboardSection').style.display = 'none';
  document.getElementById('userLogoutBtn').style.display = 'none';
}

function showClientDashboard() {
  document.getElementById('loginSection').style.display = 'none';
  document.getElementById('clientDashboardSection').style.display = 'block';
  document.getElementById('userLogoutBtn').style.display = 'inline-flex';

  // Render client details
  document.getElementById('clientName').textContent = activeClient.name || 'Cinépfilo VIP';
  document.getElementById('clientPlanBadge').textContent = activeClient.plan || 'Pase 4K Remux';
  document.getElementById('statStatus').textContent = activeClient.status === 'Demo' ? 'Pase Demo Activo' : 'Membresía Activa';
  
  if (activeClient.endDate) {
    const end = new Date(activeClient.endDate);
    document.getElementById('statRenewal').textContent = end.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  // Soporte de WhatsApp dinámico por país (España vs Colombia)
  const isClientSpain = (
    activeClient.region === 'ES' ||
    (activeClient.phone && String(activeClient.phone).replace(/\D/g, '').startsWith('34')) ||
    (activeClient.plan && activeClient.plan.includes('€')) ||
    (new URLSearchParams(window.location.search).get('pais') === 'es')
  );
  const supportLink = document.getElementById('appSupportWaLink');
  if (supportLink) {
    if (isClientSpain) {
      supportLink.href = 'https://wa.me/34746057776?text=' + encodeURIComponent('Hola, soy cliente VIDEM VIP (España) y necesito asistencia con mi sala privada');
    } else {
      supportLink.href = 'https://wa.me/573015568904?text=' + encodeURIComponent('Hola, soy cliente VIDEM VIP y necesito asistencia con mi sala privada');
    }
  }

  // Renderizar código de referido y días bono ganados
  renderClientReferralSection();

  // Refrescar en segundo plano fecha de vencimiento y bonos reales desde Supabase crm_clients
  refreshClientProfileLive();

  // Mantener Bóveda Concierge limpia al iniciar (sin precargar ejemplos que den sensación de audios faltantes)
  renderVaultEmptyState();
}

function getEffectiveReferralCode() {
  if (activeClient?.referralCode) return activeClient.referralCode;
  const digits = (String(activeClient?.user || '').match(/(\d{4})/) || ['', 'VIP'])[1];
  const prefix = String(activeClient?.name || 'VIP').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4) || 'VIP';
  return `VIDEM-${prefix}${digits}`;
}

function renderClientReferralSection() {
  const codeEl = document.getElementById('clientReferralCode');
  const bonusEl = document.getElementById('clientBonusDaysBadge');
  if (codeEl) codeEl.textContent = getEffectiveReferralCode();
  if (bonusEl) {
    const days = Number(activeClient?.referralBonusDaysPending || 0);
    bonusEl.textContent = days > 0 ? `🎉 +${days} días ganados` : '+30 días por amigo';
  }
}

async function refreshClientProfileLive() {
  if (!activeClient?.user) return;
  try {
    const res = await fetch('/api/client-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'refresh', user: activeClient.user })
    });
    const data = await res.json();
    if (data.success && data.client) {
      activeClient = { ...activeClient, ...data.client };
      localStorage.setItem('videm_client_session_v1', JSON.stringify(activeClient));
      if (activeClient.endDate) {
        const end = new Date(activeClient.endDate);
        const renewEl = document.getElementById('statRenewal');
        if (renewEl) renewEl.textContent = end.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
      }
      renderClientReferralSection();
    }
  } catch (e) {}
}

function copyClientReferralCode() {
  const code = getEffectiveReferralCode();
  const feedback = document.getElementById('referralCopyFeedback');
  const done = () => {
    if (feedback) {
      feedback.style.display = 'block';
      setTimeout(() => { feedback.style.display = 'none'; }, 2500);
    }
  };
  if (navigator.clipboard) {
    navigator.clipboard.writeText(code).then(done).catch(done);
  } else {
    done();
  }
}

function shareReferralWhatsApp() {
  const code = getEffectiveReferralCode();
  const isSpain = (
    activeClient?.region === 'ES' ||
    (activeClient?.phone && String(activeClient.phone).replace(/\D/g, '').startsWith('34'))
  );
  const videmWaNumber = isSpain ? '34746057776' : '573015568904';
  const directText = `Hola, vengo referido con el código ${code} y quiero activar mi cine 4K en VIDEM`;
  const directLink = `https://wa.me/${videmWaNumber}?text=${encodeURIComponent(directText)}`;

  const inviteMsg = [
    `🍿🎬 ¡Te recomiendo *VIDEM 4K Cinema*! Yo lo uso en mi Smart TV y tiene todo el cine y series en 4K real (Dolby Vision / Atmos) sin pagar 5 plataformas.`,
    ``,
    `🎁 Pide tu *Demo Gratis de 2 horas* o activa tu plan usando mi código de invitado: *${code}*`,
    ``,
    `👉 Escríbeles directo aquí (ya lleva mi código): ${directLink}`
  ].join('\n');

  window.open(`https://wa.me/?text=${encodeURIComponent(inviteMsg)}`, '_blank');
}

// Authentication Flow
async function handleClientLogin(e) {
  if (e) e.preventDefault();
  const userInput = document.getElementById('clientUser').value.trim();
  const passInput = document.getElementById('clientPass').value.trim();
  const errEl = document.getElementById('loginErrorMsg');
  const btn = document.getElementById('btnLoginSubmit');

  errEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Autenticando sala privada...';

  try {
    const res = await fetch('/api/client-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', user: userInput, pin: passInput })
    });
    const data = await res.json();

    if (data.success && data.client) {
      activeClient = data.client;
      localStorage.setItem('videm_client_session_v1', JSON.stringify(activeClient));
      showClientDashboard();
    } else {
      errEl.textContent = data.error || 'PIN o credenciales incorrectas.';
      errEl.style.display = 'block';
    }
  } catch (err) {
    errEl.textContent = 'Error de conexión con el servidor VIDEM.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Entrar a mi Sala Privada</span>';
  }
}

// WhatsApp Forgot PIN handler
function handleForgotPin() {
  const user = (document.getElementById('clientUser')?.value || '').trim();
  const urlParams = new URLSearchParams(window.location.search);
  const countryCode = document.getElementById('actCountryCode')?.value || '';
  const isSpain = (
    urlParams.get('pais') === 'es' ||
    urlParams.get('country') === 'es' ||
    countryCode === '34' ||
    user.startsWith('34') ||
    document.referrer.includes('/es') ||
    (typeof Intl !== 'undefined' && (Intl.DateTimeFormat().resolvedOptions().timeZone || '').includes('Madrid'))
  );

  const phoneDest = isSpain ? '34746057776' : '573015568904';
  const msg = user
    ? `Hola VIDEM VIP, olvidé el PIN de mi sala privada de cine 4K (Mi usuario: ${user}). ¿Me ayudas a recuperarlo por favor?`
    : `Hola VIDEM VIP, olvidé el PIN de mi sala privada de cine 4K. ¿Me ayudas a restablecerlo por favor?`;
  window.open(`https://wa.me/${phoneDest}?text=${encodeURIComponent(msg)}`, '_blank');
}

// Activation Modal Controls
function openActivationModal() {
  const modal = document.getElementById('activationModal');
  if (modal) {
    modal.style.display = 'flex';
    const currentVal = document.getElementById('clientUser')?.value.trim();
    if (currentVal && !document.getElementById('actUser').value) {
      document.getElementById('actUser').value = currentVal;
    }
  }
}

function closeActivationModal() {
  const modal = document.getElementById('activationModal');
  if (modal) modal.style.display = 'none';
}

async function handleActivationSubmit(e) {
  if (e) e.preventDefault();
  const actUser = document.getElementById('actUser').value.trim();
  const actCountryCode = document.getElementById('actCountryCode')?.value || '';
  const actPhone = document.getElementById('actPhone').value.trim();
  const actPin = document.getElementById('actPin').value.trim();
  const errEl = document.getElementById('actErrorMsg');
  const succEl = document.getElementById('actSuccessMsg');
  const btn = document.getElementById('btnActSubmit');

  errEl.style.display = 'none';
  succEl.style.display = 'none';

  if (!/^\d{4}$/.test(actPin)) {
    errEl.textContent = 'El PIN debe ser de 4 dígitos numéricos (ej. 1234).';
    errEl.style.display = 'block';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Guardando y vinculando...';

  try {
    const res = await fetch('/api/client-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'activate',
        user: actUser,
        countryCode: actCountryCode,
        phone: actPhone,
        pin: actPin
      })
    });
    const data = await res.json();

    if (data.success && data.client) {
      succEl.textContent = '¡PIN guardado! Entrando a tu sala...';
      succEl.style.display = 'block';
      activeClient = data.client;
      localStorage.setItem('videm_client_session_v1', JSON.stringify(activeClient));

      setTimeout(() => {
        closeActivationModal();
        showClientDashboard();
      }, 1000);
    } else {
      errEl.textContent = data.error || 'No se pudo vincular la cuenta.';
      errEl.style.display = 'block';
    }
  } catch (err) {
    errEl.textContent = 'Error de conexión con el servidor VIDEM.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Guardar PIN y Entrar a la Sala</span>';
  }
}

function handleClientLogout() {
  localStorage.removeItem('videm_client_session_v1');
  activeClient = null;
  showLoginView();
}

// Smart TV Link Flow
async function handleLinkTvDevice() {
  const codeInput = document.getElementById('tvCodeInput');
  const code = (codeInput?.value || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const feedback = document.getElementById('tvLinkFeedback');
  const btn = document.getElementById('btnLinkTvSubmit');

  if (!code || code.length < 4) {
    feedback.textContent = '⚠️ Ingresa el código completo que ves en tu televisor.';
    feedback.style.color = 'var(--warning)';
    feedback.style.display = 'block';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Enlazando Smart TV...';
  feedback.style.display = 'none';

  try {
    // 1. Usar authKey seguro entregado por el servidor al iniciar sesión (evita exponer contraseñas o caer a la Demo)
    let authKey = activeClient.stremioAuthKey || null;

    if (!authKey && activeClient.pass) {
      const loginRes = await fetch('https://api.strem.io/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: activeClient.user, password: activeClient.pass })
      });
      const loginData = await loginRes.json();
      authKey = loginData.result?.authKey;
    }

    if (!authKey && activeClient.status === 'Demo') {
      // Fallback exclusivo si es cuenta Demo de cortesía (NUNCA para cuentas VIP)
      const demoLog = await fetch('https://api.strem.io/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'vip.8294@videm.tv', password: 'Videm4K.8294**' })
      });
      const dLogData = await demoLog.json();
      authKey = dLogData.result?.authKey;
    }

    if (!authKey) {
      feedback.textContent = '⚠️ Tu sesión VIP venció. Toca "Salir" arriba y vuelve a ingresar con tu usuario y PIN para enlazar tu TV.';
      feedback.style.color = 'var(--danger)';
      feedback.style.display = 'block';
      return;
    }

    // 2. Enviar a /api/link-device (respetando región de audio del cliente y modo VIP sin limpieza Demo)
    const linkRes = await fetch('/api/link-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        authKey,
        isDemo: activeClient.status === 'Demo',
        region: activeClient.audioRegion || 'latam',
        phone: activeClient.phone
      })
    });
    const linkData = await linkRes.json();

    if (linkData.success) {
      feedback.textContent = '🎉 ¡Televisor enlazado con éxito! Tu pantalla ya tiene el estándar 4K Remux activo.';
      feedback.style.color = 'var(--success)';
      feedback.style.display = 'block';
      codeInput.value = '';
    } else {
      feedback.textContent = '❌ ' + (linkData.error || 'Código rechazado o expirado.');
      feedback.style.color = 'var(--danger)';
      feedback.style.display = 'block';
    }
  } catch (e) {
    feedback.textContent = '❌ Error de sincronización. Escribe a tu Conserje para asistencia.';
    feedback.style.color = 'var(--danger)';
    feedback.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Vincular Televisor Ahora';
  }
}

// Vault Title Search & Injection
let searchDebounce = null;
function renderVaultEmptyState() {
  const container = document.getElementById('vaultResultsContainer');
  if (!container) return;
  container.innerHTML = `
    <div style="grid-column: 1 / -1; text-align:center; padding: 14px 10px; color: var(--text-dim); font-size: 0.78rem; background: rgba(255,255,255,0.02); border: 1px dashed rgba(255,255,255,0.08); border-radius: 10px;">
      🎬 Tu catálogo 4K con Audio Latino ya está activo en tu televisor.<br>
      Si algún día no encuentras un título puntual, búscalo arriba y lo cargamos para ti.
    </div>
  `;
}

function handleVaultSearchInput(e) {
  clearTimeout(searchDebounce);
  const q = e.target.value.trim();
  if (q.length === 0) {
    renderVaultEmptyState();
    return;
  }
  if (q.length < 2) return;
  searchDebounce = setTimeout(() => searchVaultTitles(q), 450);
}

async function searchVaultTitles(query) {
  const container = document.getElementById('vaultResultsContainer');
  if (!container) return;
  container.innerHTML = '<div style="text-align:center; padding: 18px; color: var(--text-dim);">🔍 Buscando en catálogo en español...</div>';

  try {
    const res = await fetch(`/api/request-title?action=search&query=${encodeURIComponent(query)}`);
    const data = await res.json();
    const results = data.results || [];

    if (results.length === 0) {
      container.innerHTML = '<div style="text-align:center; padding: 18px; color: var(--text-muted);">No encontramos coincidencias exactas. Puedes escribir el nombre completo para pedirlo a tu Conserje.</div>';
      return;
    }

    const audioBtnLabel = activeClient?.audioRegion === 'es' ? '🔊 Solicitar Castellano' : '🔊 Solicitar Audio Latino';

    container.innerHTML = results.map(item => {
      const safeTitle = item.title.replace(/'/g, "\\'").replace(/"/g, '&quot;');
      const seasonSelectHtml = item.type === 'series'
        ? `<select id="seasonSel_${item.tmdbId}" aria-label="Temporada" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(0,240,255,0.3); color: #fff; border-radius: 8px; padding: 6px 8px; font-size: 0.76rem; font-weight: 600; margin-bottom: 6px; width: 100%; cursor: pointer;">
            ${[1,2,3,4,5,6,7,8,9,10].map(n => `<option value="${n}" style="background:#0B0F17;color:#fff;">Temporada ${n}</option>`).join('')}
          </select>`
        : '';

      return `
      <div class="vault-item-card">
        <img src="${item.poster}" alt="${item.title}" class="vault-poster" loading="lazy">
        <div class="vault-info">
          <div class="vault-title">${item.title}</div>
          <div class="vault-meta">
            <span>📅 ${item.year || 'Estreno'}</span>
            <span>⭐ ${item.rating}</span>
            <span>${item.type === 'series' ? '📺 Serie' : '🎬 Película'}</span>
          </div>
          ${seasonSelectHtml}
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button id="btnTitle_${item.tmdbId}" class="btn-inject-title" style="flex:1; min-width:125px;" onclick="requestTitleToVault('${item.tmdbId}', '${item.type}', '${safeTitle}', 'title')">
              <span>🎬 Solicitar Título</span>
            </button>
            <button id="btnAudio_${item.tmdbId}" type="button" onclick="requestTitleToVault('${item.tmdbId}', '${item.type}', '${safeTitle}', 'audio')" style="flex:1; min-width:135px; background: rgba(245,166,35,0.12); border: 1px solid rgba(245,166,35,0.38); color: #F5A623; border-radius: 8px; padding: 7px 10px; font-size: 0.74rem; font-weight: 700; cursor: pointer;">
              <span>${audioBtnLabel}</span>
            </button>
            <button type="button" onclick="requestTechnicalCare('${item.tmdbId}', '${item.type}', '${safeTitle}')" title="Solicitar atención técnica o calibración al Conserje" style="width:100%; background: rgba(0,240,255,0.06); border: 1px solid rgba(0,240,255,0.22); color: #cbd5e1; border-radius: 8px; padding: 6px 10px; font-size: 0.73rem; font-weight: 600; cursor: pointer;">
              🔧 Atención Técnica
            </button>
          </div>
        </div>
      </div>
    `;
    }).join('');
  } catch (err) {
    container.innerHTML = '<div style="text-align:center; padding: 18px; color: var(--danger);">Error cargando catálogo.</div>';
  }
}

function requestTechnicalCare(tmdbId, type, titleName) {
  const seasonSel = document.getElementById(`seasonSel_${tmdbId}`);
  const seasonTxt = (type === 'series' && seasonSel) ? ` (Temporada ${seasonSel.value})` : '';
  const isClientSpain = (
    (activeClient?.phone && String(activeClient.phone).startsWith('34')) ||
    (activeClient?.plan && activeClient.plan.includes('€'))
  );
  const waDest = isClientSpain ? '34746057776' : '573015568904';
  const prefAudio = activeClient?.audioRegion === 'es' ? 'Castellano (España)' : 'Español Latino';
  const msg = `Hola VIDEM VIP, solicito atención técnica / carga en bóveda (${prefAudio}) para: "${titleName}"${seasonTxt} (${type === 'series' ? 'Serie' : 'Película'}).`;
  window.open(`https://wa.me/${waDest}?text=${encodeURIComponent(msg)}`, '_blank');
}

async function requestTitleToVault(tmdbId, type, titleName, mode = 'audio') {
  const seasonSel = document.getElementById(`seasonSel_${tmdbId}`);
  const season = (type === 'series' && seasonSel) ? parseInt(seasonSel.value, 10) : 1;
  const seasonLabel = type === 'series' ? ` T${season}` : '';
  const isTitleMode = mode === 'title';
  const btn = document.getElementById(isTitleMode ? `btnTitle_${tmdbId}` : `btnAudio_${tmdbId}`);
  const preferredAudio = activeClient?.audioRegion === 'es' ? 'castellano' : 'latino';
  const defaultBtnLabel = isTitleMode
    ? '🎬 Solicitar Título'
    : (preferredAudio === 'castellano' ? '🔊 Solicitar Castellano' : '🔊 Solicitar Audio Latino');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span>${isTitleMode ? '⏳ Buscando título...' : '⏳ Buscando audio...'}</span>`;
  }
  showAppToast(`⏳ Buscando y cargando "${titleName}${seasonLabel}" en nuestra nube privada...`);

  try {
    const res = await fetch('/api/request-title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: isTitleMode ? 'request_vault' : 'request_audio',
        tmdbId,
        type,
        season,
        titleName,
        preferredAudio,
        phone: activeClient?.phone,
        rdToken: activeClient?.rdToken
      })
    });
    const data = await res.json();

    if (data.success && data.status === 'cached') {
      if (btn) btn.innerHTML = '<span>✅ Listo en tu Bóveda</span>';
      showAppToast(data.message || `✅ "${titleName}${seasonLabel}" cargado en nuestra nube privada.`);
    } else if (data.success) {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<span>🔧 Pedir a Conserje</span>';
        if (data.waUrl) {
          btn.onclick = () => window.open(data.waUrl, '_blank');
        }
      }
      showAppToast(data.message || `🔧 No apareció copia automática. Toca "Pedir a Conserje" para cargarlo manualmente.`);
    } else {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>${defaultBtnLabel}</span>`;
      }
      showAppToast('🔧 ' + (data.error || 'No se pudo cargar automáticamente. Usa Atención Técnica.'));
    }
  } catch (e) {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<span>${defaultBtnLabel}</span>`;
    }
    showAppToast('🔧 Error de conexión. Usa el botón Atención Técnica para avisar al Conserje.');
  }
}

function showAppToast(msg) {
  let toast = document.getElementById('appToastEl');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'appToastEl';
    toast.style.position = 'fixed';
    toast.style.bottom = '24px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.background = 'rgba(6, 8, 13, 0.95)';
    toast.style.border = '1px solid var(--accent-cyan)';
    toast.style.color = '#fff';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '12px';
    toast.style.fontSize = '0.85rem';
    toast.style.fontWeight = '600';
    toast.style.zIndex = '9999';
    toast.style.boxShadow = '0 10px 30px rgba(0,0,0,0.5)';
    toast.style.maxWidth = '90%';
    toast.style.textAlign = 'center';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.display = 'block';
  setTimeout(() => { toast.style.display = 'none'; }, 6500);
}

