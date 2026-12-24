/**
 * VIDEM - Core Application Logic
 * Dynamic WhatsApp Link Generator, Speedtest Helper Modal, Interactive Pre-qualifier, and FAQs Accordion.
 */

// ==========================================================================
// 1. GLOBAL CONFIGURATION (Easily customize WhatsApp & n8n settings)
// ==========================================================================
const VIDEM_CONFIG = {
  // Configura aquí tu número de WhatsApp oficial (código de país + número, sin signos + ni espacios)
  // Colombia: +57 301 5568904 | España: +34 746 05 77 76
  whatsappNumber: "573015568904",
  whatsappNumberEs: "34746057776",

  // Mensajes predeterminados del embudo
  defaultMessages: {
    heroValidation: "Hola, quiero validar si mi Smart TV o TV Box es compatible con Videm",
    qualifiedAccess: "Hola, cumplo con los requisitos técnicos (Smart TV/TV Box y Fibra Óptica) y deseo agendar mi acceso a Videm",
    portalRenovaciones: "Hola, soy cliente de Videm y deseo gestionar mi renovación",
    bajaDatos: "Hola, deseo solicitar la baja y supresión de mis datos de contacto de los registros de Videm"
  }
};

function isSpainPage() {
  return document.documentElement.lang === 'es-ES' || window.location.pathname.startsWith('/es');
}

/**
 * Builds a direct WhatsApp click-to-chat URL with properly encoded message.
 */
function buildWhatsAppUrl(message) {
  const targetNum = isSpainPage() ? VIDEM_CONFIG.whatsappNumberEs : VIDEM_CONFIG.whatsappNumber;
  const cleanNumber = targetNum.replace(/[^0-9]/g, '');
  return `https://wa.me/${cleanNumber}?text=${encodeURIComponent(message)}`;
}

// ==========================================================================
// 2. DOM INITIALIZATION
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
  initWhatsAppLinks();
  initMobileMenu();
  initRegionSelector();
  initInteractiveQualifier();
  initSpeedtestModal();
  initFaqsAccordion();
  initCdnStatusPopover();
  initLegalModals();
});

/**
 * Initializes static and data-driven WhatsApp links across the page.
 */
function initWhatsAppLinks() {
  // Do not overwrite Spain landing links (+34 746057776)
  if (document.documentElement.lang === 'es-ES' || window.location.pathname.startsWith('/es')) {
    return;
  }

  // Hero Main CTA
  const heroBtn = document.getElementById('heroCtaBtn');
  if (heroBtn) {
    heroBtn.href = buildWhatsAppUrl(VIDEM_CONFIG.defaultMessages.heroValidation);
  }

  // Footer Renewal Portal Link
  const renewalLink = document.getElementById('renewalPortalBtn');
  if (renewalLink) {
    renewalLink.href = buildWhatsAppUrl(VIDEM_CONFIG.defaultMessages.portalRenovaciones);
  }

  // Navbar Quick CTA
  const navCta = document.getElementById('navCtaBtn');
  if (navCta) {
    navCta.href = buildWhatsAppUrl(VIDEM_CONFIG.defaultMessages.heroValidation);
  }
}

/**
 * Mobile Hamburger Menu Controller
 */
function initMobileMenu() {
  const toggleBtn = document.getElementById('mobileMenuToggle');
  const menuLinks = document.getElementById('navMenuLinks');

  if (!toggleBtn || !menuLinks) return;

  function closeMenu() {
    menuLinks.classList.remove('is-open');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-label', 'Abrir menú de navegación');
  }

  function toggleMenu(e) {
    e.stopPropagation();
    const isOpen = menuLinks.classList.contains('is-open');
    if (isOpen) {
      closeMenu();
    } else {
      menuLinks.classList.add('is-open');
      toggleBtn.setAttribute('aria-expanded', 'true');
      toggleBtn.setAttribute('aria-label', 'Cerrar menú de navegación');
    }
  }

  toggleBtn.addEventListener('click', toggleMenu);

  // Close menu when clicking any link inside
  menuLinks.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      closeMenu();
    });
  });

  // Close menu when clicking outside
  document.addEventListener('click', (e) => {
    if (!menuLinks.contains(e.target) && !toggleBtn.contains(e.target)) {
      closeMenu();
    }
  });

  // Close menu on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenu();
    }
  });
}

/**
 * Region Selector Controller
 */
function initRegionSelector() {
  const regionBtn = document.getElementById('regionBtn');
  const regionMenu = document.getElementById('regionMenu');
  if (!regionBtn || !regionMenu) return;

  function closeRegionMenu() {
    regionMenu.classList.remove('is-open');
    regionBtn.setAttribute('aria-expanded', 'false');
  }

  regionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = regionMenu.classList.toggle('is-open');
    regionBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });

  document.addEventListener('click', (e) => {
    if (!regionBtn.contains(e.target) && !regionMenu.contains(e.target)) {
      closeRegionMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeRegionMenu();
    }
  });
}

/**
 * Interactive Pre-qualifier: Enhances user confidence and dynamically prepares
 * the secondary CTA WhatsApp message with their exact setup.
 */
let globalUpdateQualification = null;

function initInteractiveQualifier() {
  const tvSelect = document.getElementById('qualifierTvSelect');
  const speedSelect = document.getElementById('qualifierSpeedSelect');
  const resultBox = document.getElementById('qualifierResultBox');
  const secondaryBtn = document.getElementById('secondaryCtaBtn');

  if (!tvSelect || !speedSelect || !resultBox || !secondaryBtn) return;

  // Clasificación real de hardware:
  // - Nivel 1 ('pure'): Decodificación nativa completa (4K Remux 30-80 GB, Dolby Vision, Atmos, DTS-HD, TrueHD, libVLC)
  // - Nivel 2 ('smarttv'): Smart TV nativo (LG WebOS / Samsung Tizen) -> ~90% catálogo en 1080p/4K WEB-DL, sin DTS/TrueHD y RAM limitada para Remux >25GB
  // - Nivel 3 ('limited'): Proyector Android básico / pantalla antigua -> requiere evaluación o VIDEM Box Ready
  const PURE_CINEMA_DEVICES = new Set(['appletv', 'shield', 'xiaomi', 'firetv', 'googletv', 'boxready', 'minipc']);
  const SMART_TV_NATIVE_DEVICES = new Set(['lg', 'samsung']);

  function updateQualification(explicitMbps = null) {
    const tvValue = String(tvSelect.value || '').toLowerCase();
    const speedValue = speedSelect.value;
    const tvText = tvSelect.options[tvSelect.selectedIndex]?.text || tvValue;
    const speedText = speedSelect.options[speedSelect.selectedIndex]?.text || speedValue;

    const isLowSpeed = explicitMbps !== null ? explicitMbps < 100 : speedValue === 'low';
    const isPureCinemaDevice = PURE_CINEMA_DEVICES.has(tvValue);
    const isSmartTvNative = SMART_TV_NATIVE_DEVICES.has(tvValue);
    const speedBadge = explicitMbps !== null ? `${explicitMbps} Mbps medidos en vivo` : speedText;

    let tier = 'pure'; // 'pure' | 'smarttv' | 'limited'
    let headerBadge = '';
    let summaryHtml = '';
    let capabilitiesHtml = '';
    let crossSellHtml = '';
    let customMessage = '';

    const boxReadyWaMsg = `Hola VIDEM, realicé el diagnóstico técnico en la web con ${tvText} (${speedBadge}) y quiero cotizar el VIDEM Box Ready 4K (Plug & Play) + Membresía VIP para desbloquear el 100% del catálogo en 4K Remux y Audio Latino.`;
    const boxReadyWaUrl = buildWhatsAppUrl(boxReadyWaMsg);

    if (isPureCinemaDevice && !isLowSpeed) {
      tier = 'pure';
      headerBadge = '💎 NIVEL CINE PURO 4K REMUX — 100% HABILITADO';
      summaryHtml = `¡Excelente! Tu configuración (<strong>${tvText}</strong> + <strong>${speedBadge}</strong>) califica al 100% para la experiencia completa <img src="assets/images/videm-wordmark-crystal.png?v=3" alt="Videm" class="inline-wordmark" width="75" height="16"> sin compresión.`;
      capabilitiesHtml = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(175px,1fr)); gap:6px; margin-top:10px; font-size:0.78rem; color:#D1FAE5;">
          <div>✓ 4K Remux Blu-ray (30–80 GB)</div>
          <div>✓ Dolby Vision, Atmos y DTS-HD</div>
          <div>✓ 100% Catálogo Multi-Audio Latino/ES</div>
        </div>
      `;
      customMessage = `Hola VIDEM, aprobé el diagnóstico en Nivel Cine Puro 4K: tengo ${tvText} y ${speedBadge}. Quiero activar mi acceso VIP.`;
    } else if (isSmartTvNative && !isLowSpeed) {
      tier = 'smarttv';
      headerBadge = '⚡ NIVEL COMPATIBLE SMART TV (~90% DEL CATÁLOGO)';
      summaryHtml = `Tu <strong>${tvText}</strong> con <strong>${speedBadge}</strong> es compatible con VIDEM en <strong>1080p y 4K WEB-DL</strong>, pero por límites propios del sistema operativo del televisor (memoria RAM de la app y falta de licencias DTS/TrueHD) no reproduce algunos Remux 4K pesados ni clásicos multi-pista.`;
      capabilitiesHtml = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:6px; margin-top:10px; font-size:0.78rem;">
          <div style="color:#A7F3D0;">✓ 1080p y 4K WEB-DL (Netflix/Prime/Disney+)</div>
          <div style="color:#A7F3D0;">✓ Series y estrenos con audio estándar</div>
          <div style="color:#FDE68A;">✗ Sin 4K Remux pesados (&gt;25 GB)</div>
          <div style="color:#FDE68A;">✗ Sin pistas de audio DTS / TrueHD</div>
        </div>
      `;
      crossSellHtml = `
        <div style="margin-top:12px; padding:12px 14px; border-radius:10px; background:linear-gradient(135deg, rgba(0,240,255,0.10), rgba(168,85,247,0.12)); border:1px solid rgba(0,240,255,0.35);">
          <div style="font-weight:700; font-size:0.84rem; color:#F8FAFC; margin-bottom:4px;">🚀 ¿Quieres desbloquear el 100% del catálogo en este mismo TV?</div>
          <div style="font-size:0.78rem; color:#CBD5E1; line-height:1.45; margin-bottom:10px;">
            Conecta nuestro <strong>VIDEM Box Ready 4K (Plug &amp; Play)</strong> al puerto HDMI de tu televisor y pásalo a <strong>Nivel Cine Puro</strong>: 4K Remux, Dolby Atmos, DTS-HD y máxima disponibilidad en Audio Latino/Castellano sin cambiar de TV.
          </div>
          <a href="${boxReadyWaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:8px; padding:8px 14px; border-radius:8px; background:linear-gradient(135deg,#00F0FF,#3B82F6); color:#040812; font-weight:700; font-size:0.8rem; text-decoration:none;">
            <span>📦 Cotizar VIDEM Box Ready + Membresía</span>
          </a>
        </div>
      `;
      customMessage = `Hola VIDEM, hice el diagnóstico con ${tvText} y ${speedBadge} (Nivel Compatible Smart TV). Quiero agendar mi acceso o evaluar el VIDEM Box Ready 4K.`;
    } else {
      tier = 'limited';
      headerBadge = isLowSpeed
        ? '⚠️ VELOCIDAD AJUSTADA — APTO PARA 1080p / CALIDAD MEDIA'
        : '⚠️ DISPOSITIVO CON LÍMITES — RECOMENDADO VIDEM BOX READY';
      summaryHtml = isLowSpeed
        ? `Con <strong>${speedBadge}</strong> en <strong>${tvText}</strong> podrás ver <strong>1080p y 4K WEB-DL liviano</strong>, pero los archivos 4K Remux sin compresión requieren al menos 100 Mbps estables.`
        : `Los proyectores Android básicos o pantallas antiguas suelen limitar códecs 4K y audio Dolby 5.1/DTS. Para garantizar cero cortes y el 100% del catálogo, recomendamos conectar un <strong>VIDEM Box Ready 4K</strong>.`;
      capabilitiesHtml = `
        <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:6px; margin-top:10px; font-size:0.78rem;">
          <div style="color:#A7F3D0;">✓ Reproducción en 1080p Alta Compatibilidad</div>
          <div style="color:#FDE68A;">✗ 4K Remux / Dolby Atmos requiere ≥100 Mbps + Box 4K</div>
        </div>
      `;
      crossSellHtml = `
        <div style="margin-top:12px; padding:12px 14px; border-radius:10px; background:linear-gradient(135deg, rgba(0,240,255,0.10), rgba(168,85,247,0.12)); border:1px solid rgba(0,240,255,0.35);">
          <div style="font-weight:700; font-size:0.84rem; color:#F8FAFC; margin-bottom:4px;">📦 Solución Plug &amp; Play: VIDEM Box Ready 4K</div>
          <div style="font-size:0.78rem; color:#CBD5E1; line-height:1.45; margin-bottom:10px;">
            Recibe el equipo preconfigurado listo para conectar por HDMI y disfrutar el 100% de VIDEM sin fallas de códecs ni audio mudo.
          </div>
          <a href="${boxReadyWaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:8px; padding:8px 14px; border-radius:8px; background:linear-gradient(135deg,#00F0FF,#3B82F6); color:#040812; font-weight:700; font-size:0.8rem; text-decoration:none;">
            <span>📦 Cotizar VIDEM Box Ready 4K</span>
          </a>
        </div>
      `;
      customMessage = `Hola VIDEM, hice el diagnóstico técnico con ${tvText} y ${speedBadge}. Quiero asesoría para optimizar mi equipo o cotizar el VIDEM Box Ready 4K.`;
    }

    const borderColor = tier === 'pure'
      ? 'rgba(16, 185, 129, 0.45)'
      : (tier === 'smarttv' ? 'rgba(0, 240, 255, 0.4)' : 'rgba(245, 158, 11, 0.45)');
    const bgColor = tier === 'pure'
      ? 'rgba(16, 185, 129, 0.10)'
      : (tier === 'smarttv' ? 'rgba(0, 240, 255, 0.07)' : 'rgba(245, 158, 11, 0.10)');
    const badgeColor = tier === 'pure'
      ? '#34D399'
      : (tier === 'smarttv' ? '#00F0FF' : '#FBBF24');

    resultBox.innerHTML = `
      <div style="width:100%; text-align:left;">
        <div style="font-size:0.76rem; font-weight:800; letter-spacing:0.04em; color:${badgeColor}; margin-bottom:6px;">${headerBadge}</div>
        <div style="font-size:0.86rem; color:#E2E8F0; line-height:1.5;">${summaryHtml}</div>
        ${capabilitiesHtml}
        ${crossSellHtml}
      </div>
    `;

    resultBox.style.borderColor = borderColor;
    resultBox.style.color = '#E2E8F0';
    resultBox.style.backgroundColor = bgColor;
    resultBox.style.alignItems = 'flex-start';

    secondaryBtn.href = buildWhatsAppUrl(customMessage);
  }

  globalUpdateQualification = updateQualification;

  tvSelect.addEventListener('change', () => updateQualification());
  speedSelect.addEventListener('change', () => updateQualification());

  updateQualification();
}

/**
 * Integrated Live VIDEM Speedtest (Floating Card — Zero Exit) + Manual fallback.
 * Uses Cloudflare Global Edge CDN (CORS *) so users measure real Mbps in 3-4s without leaving videm.tv.
 */
function initSpeedtestModal() {
  const modal = document.getElementById('speedtestModal');
  const openBtn = document.getElementById('openSpeedtestModalBtn');
  const manualInlineInput = document.getElementById('manualSpeedInput');
  const applyInlineBtn = document.getElementById('applyManualSpeedBtn');
  const speedSelect = document.getElementById('qualifierSpeedSelect');

  let activeAbortController = null;
  let isMeasuring = false;

  function applySpeed(mbps) {
    if (isNaN(mbps) || mbps <= 0) return;
    const rounded = Math.round(mbps);

    if (speedSelect) {
      if (rounded < 100) speedSelect.value = 'low';
      else if (rounded < 260) speedSelect.value = '150';
      else if (rounded < 500) speedSelect.value = '300';
      else speedSelect.value = '500';
    }

    if (manualInlineInput) manualInlineInput.value = rounded;

    if (typeof globalUpdateQualification === 'function') {
      globalUpdateQualification(rounded);
    }

    closeModal();

    const resultBox = document.getElementById('qualifierResultBox');
    if (resultBox) {
      resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function closeModal() {
    if (activeAbortController) {
      try { activeAbortController.abort(); } catch (e) {}
      activeAbortController = null;
    }
    isMeasuring = false;
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function renderIntegratedSpeedtestCard() {
    if (!modal) return;
    const card = modal.querySelector('.modal-card');
    if (!card || card.dataset.videmLiveSpeedtest === '1') return;
    card.dataset.videmLiveSpeedtest = '1';
    card.innerHTML = `
      <button type="button" class="modal-close-btn" id="closeSpeedtestModalBtn" aria-label="Cerrar ventana">&times;</button>
      <div style="text-align:center; padding:6px 4px;">
        <div style="display:inline-flex; align-items:center; gap:6px; padding:4px 12px; border-radius:999px; background:rgba(0,240,255,0.12); border:1px solid rgba(0,240,255,0.35); color:#00F0FF; font-size:0.74rem; font-weight:700; letter-spacing:0.06em; margin-bottom:12px;">
          ⚡ TEST DE VELOCIDAD VIDEM EN VIVO
        </div>
        <h3 style="margin:0 0 6px; font-size:1.25rem; color:#F8FAFC;">Midiendo tu conexión en tiempo real</h3>
        <p id="videmStSubtitle" style="margin:0 0 18px; font-size:0.84rem; color:#94A3B8;">
          Sin salir de esta página • Calculando descarga real contra red Edge 10 Gbps...
        </p>

        <div style="padding:22px 16px; border-radius:14px; background:rgba(15,23,42,0.85); border:1px solid rgba(0,240,255,0.22); margin-bottom:16px;">
          <div style="display:flex; align-items:baseline; justify-content:center; gap:8px;">
            <span id="videmStMbps" style="font-size:3.2rem; font-weight:800; line-height:1; background:linear-gradient(135deg,#00F0FF,#60A5FA); -webkit-background-clip:text; -webkit-text-fill-color:transparent;">0</span>
            <span style="font-size:1.05rem; font-weight:700; color:#94A3B8;">Mbps</span>
          </div>
          <div id="videmStMeta" style="margin-top:6px; font-size:0.78rem; color:#64748B;">Iniciando prueba...</div>
          <div style="margin-top:14px; height:8px; width:100%; background:rgba(255,255,255,0.08); border-radius:999px; overflow:hidden;">
            <div id="videmStBar" style="height:100%; width:6%; background:linear-gradient(90deg,#00F0FF,#3B82F6,#10B981); border-radius:999px; transition:width 0.25s ease;"></div>
          </div>
        </div>

        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
          <button type="button" id="videmStRetryBtn" style="display:none; padding:10px 18px; border-radius:10px; border:1px solid rgba(0,240,255,0.4); background:rgba(0,240,255,0.12); color:#00F0FF; font-weight:700; font-size:0.86rem; cursor:pointer;">
            🔄 Medir de nuevo
          </button>
          <button type="button" id="videmStApplyBtn" style="display:none; padding:10px 22px; border-radius:10px; border:none; background:linear-gradient(135deg,#10B981,#00F0FF); color:#040812; font-weight:800; font-size:0.88rem; cursor:pointer;">
            ✅ Aplicar a mi Diagnóstico
          </button>
        </div>

        <details style="margin-top:16px; text-align:left; font-size:0.78rem; color:#94A3B8;">
          <summary style="cursor:pointer; color:#64748B; text-align:center;">¿Prefieres ingresar tu velocidad manualmente o abrir Speedtest.net?</summary>
          <div style="display:flex; gap:8px; margin-top:10px; align-items:center;">
            <input type="number" id="modalMbpsInput" class="manual-speed-input" placeholder="Ej: 250" min="5" max="2500" style="flex:1;">
            <button type="button" id="confirmModalSpeedBtn" class="btn-apply-speed">Aplicar</button>
          </div>
          <div style="margin-top:8px; text-align:center;">
            <a href="https://www.speedtest.net/es" target="_blank" rel="noopener noreferrer" style="color:#00F0FF; text-decoration:underline;">Abrir Speedtest.net en pestaña nueva ↗</a>
          </div>
        </details>
      </div>
    `;

    const closeBtnNew = card.querySelector('#closeSpeedtestModalBtn');
    if (closeBtnNew) closeBtnNew.addEventListener('click', closeModal);

    const retryBtn = card.querySelector('#videmStRetryBtn');
    if (retryBtn) retryBtn.addEventListener('click', runLiveSpeedtest);

    const modalInputNew = card.querySelector('#modalMbpsInput');
    const confirmNew = card.querySelector('#confirmModalSpeedBtn');
    if (confirmNew && modalInputNew) {
      confirmNew.addEventListener('click', () => applySpeed(parseFloat(modalInputNew.value)));
      modalInputNew.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') applySpeed(parseFloat(modalInputNew.value));
      });
    }
  }

  async function runLiveSpeedtest() {
    if (isMeasuring || !modal) return;
    isMeasuring = true;
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;

    const mbpsEl = modal.querySelector('#videmStMbps');
    const metaEl = modal.querySelector('#videmStMeta');
    const barEl = modal.querySelector('#videmStBar');
    const subEl = modal.querySelector('#videmStSubtitle');
    const retryBtn = modal.querySelector('#videmStRetryBtn');
    const applyBtn = modal.querySelector('#videmStApplyBtn');

    if (mbpsEl) mbpsEl.textContent = '...';
    if (metaEl) metaEl.textContent = 'Midiendo latencia y enlace de descarga...';
    if (barEl) barEl.style.width = '10%';
    if (subEl) subEl.textContent = 'Sin salir de esta página • Calculando descarga real contra red Edge 10 Gbps...';
    if (retryBtn) retryBtn.style.display = 'none';
    if (applyBtn) applyBtn.style.display = 'none';

    try {
      // 1. Ping rápido a Cloudflare Edge
      const pingStart = performance.now();
      await fetch(`https://speed.cloudflare.com/__down?bytes=10000&r=${Date.now()}`, { cache: 'no-store', signal });
      const pingMs = Math.max(1, Math.round(performance.now() - pingStart));
      if (metaEl) metaEl.textContent = `Latencia: ${pingMs} ms • Probando velocidad de descarga...`;
      if (barEl) barEl.style.width = '28%';

      // 2. Descarga progresiva (3 rondas: 3 MB + 8 MB + 12 MB si la red es rápida)
      const samples = [];
      const chunks = [3000000, 8000000, 12000000];
      let lastMbps = 0;

      for (let i = 0; i < chunks.length; i++) {
        if (signal.aborted) return;
        // Si la primera ronda fue lenta (<25 Mbps), no descargar 12 MB para terminar rápido
        if (i === 2 && lastMbps < 25) break;
        const t0 = performance.now();
        const resp = await fetch(`https://speed.cloudflare.com/__down?bytes=${chunks[i]}&r=${Date.now()}_${i}`, { cache: 'no-store', signal });
        const buf = await resp.arrayBuffer();
        const secs = Math.max(0.05, (performance.now() - t0) / 1000);
        const mbps = (buf.byteLength * 8) / (secs * 1000000);
        lastMbps = mbps;
        samples.push(mbps);
        const displayNow = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
        if (mbpsEl) mbpsEl.textContent = String(displayNow);
        if (barEl) barEl.style.width = `${Math.min(95, 35 + (i + 1) * 20)}%`;
        if (metaEl) metaEl.textContent = `Latencia: ${pingMs} ms • Muestra ${i + 1}/${chunks.length} completada`;
      }

      // Tomar el mayor entre el promedio y la última muestra estable (más fiel a fibra real)
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      const finalMbps = Math.max(5, Math.round(Math.max(avg, samples[samples.length - 1] * 0.92)));

      if (mbpsEl) mbpsEl.textContent = String(finalMbps);
      if (barEl) barEl.style.width = '100%';
      if (metaEl) metaEl.textContent = `✅ Velocidad real detectada: ${finalMbps} Mbps • Latencia: ${pingMs} ms`;
      if (subEl) subEl.textContent = '¡Listo! Aplicando resultado automáticamente a tu diagnóstico...';
      if (retryBtn) retryBtn.style.display = 'inline-flex';
      if (applyBtn) {
        applyBtn.style.display = 'inline-flex';
        applyBtn.onclick = () => applySpeed(finalMbps);
      }

      isMeasuring = false;
      // Auto-aplicar tras 1.4s para que el cliente vea el número y pase directo al resultado sin hacer clics extra
      setTimeout(() => {
        if (modal && modal.classList.contains('is-open') && !isMeasuring) {
          applySpeed(finalMbps);
        }
      }, 1400);
    } catch (err) {
      isMeasuring = false;
      if (signal.aborted) return;
      if (mbpsEl) mbpsEl.textContent = '--';
      if (barEl) barEl.style.width = '0%';
      if (metaEl) metaEl.textContent = 'No se pudo completar la prueba automática (bloqueo de red/adblock).';
      if (subEl) subEl.textContent = 'Puedes reintentar o ingresar tu velocidad manualmente abajo.';
      if (retryBtn) retryBtn.style.display = 'inline-flex';
    }
  }

  function openModal() {
    if (!modal) return;
    renderIntegratedSpeedtestCard();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    runLiveSpeedtest();
  }

  if (openBtn) openBtn.addEventListener('click', openModal);

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) {
      closeModal();
    }
  });

  if (applyInlineBtn && manualInlineInput) {
    applyInlineBtn.addEventListener('click', () => applySpeed(parseFloat(manualInlineInput.value)));
    manualInlineInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applySpeed(parseFloat(manualInlineInput.value));
    });
  }
}

/**
 * FAQs Accordion logic: Smooth expand/collapse with accessible ARIA states.
 */
function initFaqsAccordion() {
  const accordion = document.getElementById('faqsAccordion');
  if (!accordion) return;

  const items = accordion.querySelectorAll('.faq-item');

  items.forEach(item => {
    const questionBtn = item.querySelector('.faq-question');
    if (!questionBtn) return;

    questionBtn.addEventListener('click', () => {
      const isActive = item.classList.contains('is-active');

      // Close all other items for a clean single-open accordion feel
      items.forEach(otherItem => {
        if (otherItem !== item) {
          otherItem.classList.remove('is-active');
          const otherBtn = otherItem.querySelector('.faq-question');
          if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
        }
      });

      // Toggle current
      if (isActive) {
        item.classList.remove('is-active');
        questionBtn.setAttribute('aria-expanded', 'false');
      } else {
        item.classList.add('is-active');
        questionBtn.setAttribute('aria-expanded', 'true');
      }
    });
  });
}

/**
 * CDN Status Popover: Opens live network health monitor and thermometer gauge.
 */
function initCdnStatusPopover() {
  const trigger = document.getElementById('cdnStatusTrigger');
  const popover = document.getElementById('cdnStatusPopover');

  if (!trigger || !popover) return;

  function togglePopover(e) {
    e.stopPropagation();
    const isOpen = popover.classList.contains('is-open');
    if (isOpen) {
      popover.classList.remove('is-open');
      popover.setAttribute('aria-hidden', 'true');
      trigger.setAttribute('aria-expanded', 'false');
    } else {
      popover.classList.add('is-open');
      popover.setAttribute('aria-hidden', 'false');
      trigger.setAttribute('aria-expanded', 'true');
    }
  }

  function closePopover() {
    if (popover.classList.contains('is-open')) {
      popover.classList.remove('is-open');
      popover.setAttribute('aria-hidden', 'true');
      trigger.setAttribute('aria-expanded', 'false');
    }
  }

  trigger.addEventListener('click', togglePopover);

  // Close when clicking outside
  document.addEventListener('click', (e) => {
    if (!popover.contains(e.target) && !trigger.contains(e.target)) {
      closePopover();
    }
  });

  // Close on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePopover();
    }
  });
}

/**
 * Legal Modals Controller: Manages Terms and Privacy (Habeas Data) Modals.
 */
function initLegalModals() {
  // Terms Modal
  const openTermsBtn = document.getElementById('openTermsModalBtn');
  const closeTermsBtn = document.getElementById('closeTermsModalBtn');
  const termsModal = document.getElementById('termsModal');

  // Privacy Modal
  const openPrivacyBtn = document.getElementById('openPrivacyModalBtn');
  const closePrivacyBtn = document.getElementById('closePrivacyModalBtn');
  const privacyModal = document.getElementById('privacyModal');
  const bajaBtn = document.getElementById('bajaDataBtn');

  function openModal(modal) {
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  if (openTermsBtn && termsModal) {
    openTermsBtn.addEventListener('click', () => openModal(termsModal));
  }
  if (closeTermsBtn && termsModal) {
    closeTermsBtn.addEventListener('click', () => closeModal(termsModal));
  }
  if (termsModal) {
    termsModal.addEventListener('click', (e) => {
      if (e.target === termsModal) closeModal(termsModal);
    });
  }

  if (openPrivacyBtn && privacyModal) {
    openPrivacyBtn.addEventListener('click', () => openModal(privacyModal));
  }
  if (closePrivacyBtn && privacyModal) {
    closePrivacyBtn.addEventListener('click', () => closeModal(privacyModal));
  }
  if (privacyModal) {
    privacyModal.addEventListener('click', (e) => {
      if (e.target === privacyModal) closeModal(privacyModal);
    });
  }

  // Link for direct WhatsApp data deletion request
  if (bajaBtn) {
    bajaBtn.href = buildWhatsAppUrl(VIDEM_CONFIG.defaultMessages.bajaDatos);
  }

  // Close any modal on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal(termsModal);
      closeModal(privacyModal);
    }
  });
}

