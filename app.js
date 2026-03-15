/* ===================================
   FUNNELFLOW — APP.JS (API conectada)
   =================================== */

const API = '/api';

// ── API CLIENT ────────────────────────────────────────────
async function apiFetch(method, url, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res  = await fetch(API + url, opts);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Error del servidor');
  return json.data;
}
const GET    = (url)       => apiFetch('GET',    url);
const POST   = (url, body) => apiFetch('POST',   url, body);
const PUT    = (url, body) => apiFetch('PUT',    url, body);
const DELETE = (url)       => apiFetch('DELETE', url);

// ── STATE ─────────────────────────────────────────────────
let funnels  = [];
let contacts = [];
let contactTotal = 0;
let contactPage  = 1;
let contactSearch= '';
const PER_PAGE = 6;

// ── ROUTER ────────────────────────────────────────────────
let currentView = 'dashboard';

function showView(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  const el    = document.getElementById(`view-${view}`);
  if (el) el.classList.add('active');
  const navEl = document.querySelector(`.nav-item[data-view="${view}"]`);
  if (navEl) navEl.classList.add('active');

  const titles = { dashboard:'Dashboard', funnels:'Mis Embudos', pages:'Constructor de Página', contacts:'Contactos', analytics:'Analíticas', settings:'Configuración' };
  document.getElementById('topbarTitle').textContent = titles[view] || '';

  currentView = view;
  if (view === 'dashboard') loadDashboard();
  if (view === 'funnels')   loadFunnelGrid();
  if (view === 'contacts')  loadContacts();
  if (view === 'analytics') loadAnalytics();
  if (view === 'settings')  loadSettings();
}

// ── NAV ───────────────────────────────────────────────────
document.querySelectorAll('.nav-item[data-view]').forEach(el => {
  el.addEventListener('click', e => { e.preventDefault(); showView(el.dataset.view); closeSidebar(); });
});
document.querySelectorAll('[data-view]').forEach(el => {
  if (!el.classList.contains('nav-item')) {
    el.addEventListener('click', e => { e.preventDefault(); showView(el.dataset.view); });
  }
});

const sidebar    = document.getElementById('sidebar');
const menuToggle = document.getElementById('menuToggle');
menuToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
function closeSidebar() { if (window.innerWidth < 900) sidebar.classList.remove('open'); }

// ── DASHBOARD ─────────────────────────────────────────────
async function loadDashboard() {
  try {
    const [summary, weekly] = await Promise.all([
      GET('/analytics/summary'),
      GET('/analytics/weekly'),
    ]);

    // Actualizar stat cards
    const vals = [summary.visits, summary.leads, summary.revenue, summary.conv];
    const prefixes = ['', '', '$', ''];
    const suffixes = ['', '', '', '%'];
    document.querySelectorAll('.stat-value[data-target]').forEach((el, i) => {
      animateCounter(el, vals[i], prefixes[i], suffixes[i]);
    });

    await loadFunnelsSilent();
    renderTopFunnels();
    renderRecentContacts();
    drawPerfChart(weekly);
  } catch (e) {
    showToast('Error cargando dashboard: ' + e.message, 'error');
  }
}

function animateCounter(el, target, prefix = '', suffix = '') {
  const isFloat = target % 1 !== 0;
  let start = 0;
  const step = target / 60;
  const timer = setInterval(() => {
    start = Math.min(start + step, target);
    el.textContent = prefix + (isFloat ? start.toFixed(1) : Math.round(start).toLocaleString()) + suffix;
    if (start >= target) clearInterval(timer);
  }, 16);
}

function renderTopFunnels() {
  const colors  = { blue:'var(--blue-bg)', green:'var(--green-bg)', orange:'var(--orange-bg)', purple:'var(--purple-bg)' };
  const tcolors = { blue:'var(--blue)',    green:'var(--green)',    orange:'var(--orange)',    purple:'var(--purple)'    };
  const list = document.getElementById('topFunnelsList');
  list.innerHTML = funnels.slice(0, 5).map(f => `
    <li class="funnel-list-item" onclick="openFunnelDetail(${f.id})">
      <div class="funnel-icon" style="background:${colors[f.color]};color:${tcolors[f.color]}">
        <i class="fa-solid ${f.icon}"></i>
      </div>
      <div class="funnel-meta">
        <div class="funnel-name">${f.name}</div>
        <div class="funnel-conv">${f.visits.toLocaleString()} visitas · ${f.leads} leads</div>
      </div>
      <span class="funnel-rate">${f.conv}%</span>
    </li>
  `).join('');
}

function renderRecentContacts() {
  const tbody = document.getElementById('recentContactsBody');
  tbody.innerHTML = contacts.slice(0, 6).map(c => `
    <tr>
      <td><strong>${c.name}</strong></td>
      <td>${c.email}</td>
      <td>${c.funnel_name}</td>
      <td>${statusBadge(c.status)}</td>
      <td style="color:var(--text2)">${formatDate(c.created_at)}</td>
    </tr>
  `).join('');
}

function drawPerfChart(weekly) {
  const ctx = document.getElementById('perfChart');
  if (!ctx) return;
  if (window._perfChart) window._perfChart.destroy();
  window._perfChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: weekly.labels,
      datasets: [
        { label:'Visitas', data: weekly.visits, borderColor:'#3b82f6', backgroundColor:'rgba(59,130,246,0.1)', tension:0.4, fill:true, pointRadius:4 },
        { label:'Leads',   data: weekly.leads,  borderColor:'#22c55e', backgroundColor:'rgba(34,197,94,0.1)',  tension:0.4, fill:true, pointRadius:4 },
      ]
    },
    options: chartOptions()
  });
}

// ── FUNNELS ────────────────────────────────────────────────
async function loadFunnelsSilent() {
  funnels  = await GET('/funnels');
  contacts = (await GET('/contacts?page=1&limit=100')).contacts;
}

async function loadFunnelGrid() {
  try {
    funnels = await GET('/funnels');
    renderFunnelGrid();
  } catch (e) {
    showToast('Error cargando embudos: ' + e.message, 'error');
  }
}

function renderFunnelGrid() {
  const colors  = { blue:'var(--blue-bg)', green:'var(--green-bg)', orange:'var(--orange-bg)', purple:'var(--purple-bg)' };
  const tcolors = { blue:'var(--blue)',    green:'var(--green)',    orange:'var(--orange)',    purple:'var(--purple)'    };
  const grid = document.getElementById('funnelGrid');
  if (!funnels.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--text2);padding:60px">No tienes embudos todavía. ¡Crea el primero!</div>';
    return;
  }
  grid.innerHTML = funnels.map(f => `
    <div class="funnel-card" onclick="openFunnelDetail(${f.id})">
      <div class="funnel-card-header">
        <div class="funnel-card-icon" style="background:${colors[f.color]};color:${tcolors[f.color]}">
          <i class="fa-solid ${f.icon}"></i>
        </div>
        <div class="funnel-card-meta">
          <h4>${f.name}</h4>
          <span>${f.pages.length} páginas · ${f.active ? 'Activo' : 'Inactivo'}</span>
        </div>
      </div>
      <div class="funnel-card-stats">
        <div class="fcs-item"><span class="fcs-value">${f.visits.toLocaleString()}</span><span class="fcs-label">Visitas</span></div>
        <div class="fcs-item"><span class="fcs-value">${f.leads}</span><span class="fcs-label">Leads</span></div>
        <div class="fcs-item"><span class="fcs-value" style="color:var(--green)">${f.conv}%</span><span class="fcs-label">Conv.</span></div>
      </div>
      <div class="funnel-card-footer">
        <div class="funnel-status">
          <span class="status-dot ${f.active ? 'active' : 'inactive'}"></span>
          ${f.active ? 'Activo' : 'Inactivo'}
        </div>
        <div class="funnel-actions" onclick="event.stopPropagation()">
          <button class="btn-icon" title="Editar" onclick="openPageBuilder(${f.id})"><i class="fa-solid fa-pen"></i></button>
          <button class="btn-icon" title="${f.active ? 'Desactivar' : 'Activar'}" onclick="toggleFunnel(${f.id}, ${!f.active})">
            <i class="fa-solid ${f.active ? 'fa-pause' : 'fa-play'}"></i>
          </button>
          <button class="btn-icon danger" title="Eliminar" onclick="deleteFunnelApi(${f.id})"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
    </div>
  `).join('');
}

async function deleteFunnelApi(id) {
  const f = funnels.find(x => x.id === id);
  if (!f) return;
  if (!confirm(`¿Eliminar el embudo "${f.name}"? Esta acción no se puede deshacer.`)) return;
  try {
    await DELETE(`/funnels/${id}`);
    funnels = funnels.filter(x => x.id !== id);
    renderFunnelGrid();
    showToast(`Embudo "${f.name}" eliminado`, 'info');
  } catch (e) {
    showToast('Error al eliminar: ' + e.message, 'error');
  }
}

async function toggleFunnel(id, active) {
  try {
    const updated = await PUT(`/funnels/${id}`, { active });
    const idx = funnels.findIndex(f => f.id === id);
    if (idx !== -1) funnels[idx] = updated;
    renderFunnelGrid();
    showToast(`Embudo ${active ? 'activado' : 'desactivado'}`, 'success');
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
  }
}

// ── FUNNEL DETAIL MODAL ───────────────────────────────────
const funnelDetailModal = document.getElementById('funnelDetailModal');
document.getElementById('closeFunnelDetail').addEventListener('click',  () => funnelDetailModal.classList.remove('open'));
document.getElementById('cancelFunnelDetail').addEventListener('click', () => funnelDetailModal.classList.remove('open'));
document.getElementById('editPageBtn').addEventListener('click', () => {
  funnelDetailModal.classList.remove('open');
  showView('pages');
});

async function openFunnelDetail(id) {
  try {
    const f = await GET(`/funnels/${id}`);
    document.getElementById('funnelDetailTitle').textContent = f.name;

    const pageIcons      = ['fa-door-open','fa-file-alt','fa-credit-card','fa-star','fa-gift','fa-heart','fa-trophy'];
    const pageColors     = ['var(--blue-bg)','var(--purple-bg)','var(--green-bg)','var(--orange-bg)','var(--red-bg)','var(--blue-bg)','var(--green-bg)'];
    const pageTextColors = ['var(--blue)','var(--purple)','var(--green)','var(--orange)','var(--red)','var(--blue)','var(--green)'];
    const conversions    = [100, 68, 42, 28, 18, 12, 8];

    document.getElementById('funnelSteps').innerHTML = f.pages.map((page, i) => {
      const hasArrow = i < f.pages.length - 1;
      return `
        <div class="fs-step">
          <div class="fs-icon" style="background:${pageColors[i % pageColors.length]};color:${pageTextColors[i % pageTextColors.length]}">
            <i class="fa-solid ${pageIcons[i % pageIcons.length]}"></i>
          </div>
          <div class="fs-label">${page}</div>
          <div class="fs-sublabel fs-conv" style="color:var(--text2)">${conversions[i] || 5}% entran</div>
        </div>
        ${hasArrow ? '<div class="fs-arrow"><i class="fa-solid fa-chevron-right"></i></div>' : ''}
      `;
    }).join('');

    // Guardar contexto para el builder
    window._activeFunnelId = f.id;
    funnelDetailModal.classList.add('open');
  } catch (e) {
    showToast('Error cargando embudo: ' + e.message, 'error');
  }
}

// ── NEW FUNNEL MODAL ──────────────────────────────────────
const newFunnelModal = document.getElementById('newFunnelModal');
document.getElementById('newFunnelBtn').addEventListener('click',  () => newFunnelModal.classList.add('open'));
document.getElementById('closeModal').addEventListener('click',    () => newFunnelModal.classList.remove('open'));
document.getElementById('cancelModal').addEventListener('click',   () => newFunnelModal.classList.remove('open'));
newFunnelModal.addEventListener('click', e => { if (e.target === newFunnelModal) newFunnelModal.classList.remove('open'); });

let selectedTemplate = null;
document.querySelectorAll('.template-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.template-card').forEach(c => c.classList.remove('selected'));
    card.classList.add('selected');
    selectedTemplate = card.dataset.template;
  });
});

const templatePages = {
  lead:    ['Landing', 'Gracias'],
  sales:   ['Landing', 'Ventas', 'Checkout', 'Upsell', 'Gracias'],
  webinar: ['Registro', 'Confirmación', 'Transmisión'],
  product: ['Pre-lanzamiento', 'Ventas', 'Checkout', 'Upsell', 'Gracias'],
  blank:   ['Página 1'],
};
const templateIcons  = { lead:'fa-envelope-open-text', sales:'fa-bag-shopping', webinar:'fa-video', product:'fa-rocket', blank:'fa-file' };
const templateColors = { lead:'blue', sales:'green', webinar:'purple', product:'orange', blank:'blue' };

document.getElementById('createFunnelBtn').addEventListener('click', async () => {
  const name = document.getElementById('funnelNameInput').value.trim();
  if (!name)             { showToast('Escribe un nombre para el embudo', 'error'); return; }
  if (!selectedTemplate) { showToast('Selecciona una plantilla', 'error'); return; }

  try {
    const created = await POST('/funnels', {
      name,
      type:  selectedTemplate,
      icon:  templateIcons[selectedTemplate],
      color: templateColors[selectedTemplate],
      pages: templatePages[selectedTemplate],
    });
    funnels.unshift(created);
    newFunnelModal.classList.remove('open');
    document.getElementById('funnelNameInput').value = '';
    document.querySelectorAll('.template-card').forEach(c => c.classList.remove('selected'));
    selectedTemplate = null;
    showView('funnels');
    showToast(`Embudo "${created.name}" creado`, 'success');
  } catch (e) {
    showToast('Error al crear: ' + e.message, 'error');
  }
});

// ── CONTACTS ──────────────────────────────────────────────
async function loadContacts() {
  try {
    const data = await GET(`/contacts?page=${contactPage}&limit=${PER_PAGE}&search=${encodeURIComponent(contactSearch)}`);
    contactTotal = data.total;
    renderContactsTable(data.contacts, data.pages);
  } catch (e) {
    showToast('Error cargando contactos: ' + e.message, 'error');
  }
}

function renderContactsTable(rows, totalPages) {
  const tbody = document.getElementById('contactsBody');
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text2);padding:32px">No hay contactos que coincidan.</td></tr>`;
  } else {
    tbody.innerHTML = rows.map(c => `
      <tr>
        <td><strong>${c.name}</strong></td>
        <td>${c.email}</td>
        <td>${c.phone || '—'}</td>
        <td>${c.funnel_name || '—'}</td>
        <td>
          <select class="status-select" style="background:var(--bg3);border:1px solid var(--border);border-radius:6px;color:var(--text);padding:3px 8px;cursor:pointer"
            onchange="updateContactStatus(${c.id}, this.value)">
            <option value="lead"     ${c.status==='lead'     ?'selected':''}>Lead</option>
            <option value="hot"      ${c.status==='hot'      ?'selected':''}>Caliente</option>
            <option value="customer" ${c.status==='customer' ?'selected':''}>Cliente</option>
            <option value="cold"     ${c.status==='cold'     ?'selected':''}>Frío</option>
          </select>
        </td>
        <td style="color:var(--text2)">${formatDate(c.created_at)}</td>
        <td>
          <button class="btn-icon danger" title="Eliminar" onclick="deleteContactApi(${c.id})">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join('');
  }

  // Paginación
  const pag = document.getElementById('contactPagination');
  pag.innerHTML = Array.from({length: totalPages}, (_, i) => `
    <button class="page-btn ${i+1 === contactPage ? 'active' : ''}" onclick="goPage(${i+1})">${i+1}</button>
  `).join('');
}

async function goPage(p) {
  contactPage = p;
  await loadContacts();
}

document.getElementById('contactSearch').addEventListener('input', async e => {
  contactSearch = e.target.value;
  contactPage   = 1;
  await loadContacts();
});

async function updateContactStatus(id, status) {
  try {
    await PUT(`/contacts/${id}`, { status });
    showToast('Estado actualizado', 'success');
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
  }
}

async function deleteContactApi(id) {
  if (!confirm('¿Eliminar este contacto?')) return;
  try {
    await DELETE(`/contacts/${id}`);
    await loadContacts();
    showToast('Contacto eliminado', 'info');
  } catch (e) {
    showToast('Error al eliminar: ' + e.message, 'error');
  }
}

// Exportar CSV desde datos de la API
document.getElementById('exportContactsBtn').addEventListener('click', async () => {
  try {
    const data = await GET(`/contacts?page=1&limit=10000&search=${encodeURIComponent(contactSearch)}`);
    const headers = ['Nombre','Email','Teléfono','Embudo','Estado','Fecha'];
    const rows = data.contacts.map(c => [c.name, c.email, c.phone, c.funnel_name, c.status, c.created_at]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,\uFEFF' + encodeURIComponent(csv);
    a.download = 'contactos-funnelflow.csv';
    a.click();
    showToast('CSV exportado correctamente', 'success');
  } catch (e) {
    showToast('Error exportando: ' + e.message, 'error');
  }
});

// ── MODAL AGREGAR CONTACTO ────────────────────────────────
// Botón en la vista de contactos
const addContactBtn = document.createElement('button');
addContactBtn.className = 'btn btn-primary btn-sm';
addContactBtn.id = 'addContactBtn';
addContactBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Agregar';

document.querySelector('#view-contacts .card-header').appendChild(addContactBtn);

const addContactModal = document.createElement('div');
addContactModal.className = 'modal-overlay';
addContactModal.id = 'addContactModal';
addContactModal.innerHTML = `
  <div class="modal">
    <div class="modal-header">
      <h2>Agregar contacto</h2>
      <button class="modal-close" id="closeAddContact"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-body">
      <div class="form-group"><label>Nombre *</label><input type="text" class="form-input" id="ac_name" placeholder="Nombre completo" /></div>
      <div class="form-group"><label>Email *</label><input type="email" class="form-input" id="ac_email" placeholder="email@ejemplo.com" /></div>
      <div class="form-group"><label>Teléfono</label><input type="text" class="form-input" id="ac_phone" placeholder="+52 55 1234 5678" /></div>
      <div class="form-group">
        <label>Embudo</label>
        <select class="form-input" id="ac_funnel">
          <option value="">Sin embudo</option>
        </select>
      </div>
      <div class="form-group">
        <label>Estado</label>
        <select class="form-input" id="ac_status">
          <option value="lead">Lead</option>
          <option value="hot">Caliente</option>
          <option value="customer">Cliente</option>
          <option value="cold">Frío</option>
        </select>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" id="cancelAddContact">Cancelar</button>
      <button class="btn btn-primary" id="saveContactBtn">Guardar contacto</button>
    </div>
  </div>
`;
document.body.appendChild(addContactModal);

addContactBtn.addEventListener('click', async () => {
  // Cargar embudos en el select
  const sel = document.getElementById('ac_funnel');
  sel.innerHTML = '<option value="">Sin embudo</option>' +
    funnels.map(f => `<option value="${f.id}">${f.name}</option>`).join('');
  addContactModal.classList.add('open');
});
document.getElementById('closeAddContact').addEventListener('click',  () => addContactModal.classList.remove('open'));
document.getElementById('cancelAddContact').addEventListener('click', () => addContactModal.classList.remove('open'));

document.getElementById('saveContactBtn').addEventListener('click', async () => {
  const name      = document.getElementById('ac_name').value.trim();
  const email     = document.getElementById('ac_email').value.trim();
  const phone     = document.getElementById('ac_phone').value.trim();
  const funnel_id = document.getElementById('ac_funnel').value;
  const status    = document.getElementById('ac_status').value;

  if (!name || !email) { showToast('Nombre y email son requeridos', 'error'); return; }
  try {
    await POST('/contacts', { name, email, phone, funnel_id: funnel_id || null, status });
    addContactModal.classList.remove('open');
    document.getElementById('ac_name').value = '';
    document.getElementById('ac_email').value = '';
    document.getElementById('ac_phone').value = '';
    await loadContacts();
    showToast('Contacto agregado', 'success');
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
  }
});

// ── ANALYTICS ─────────────────────────────────────────────
async function loadAnalytics() {
  try {
    const [funnelData, traffic] = await Promise.all([
      GET('/analytics/funnels'),
      GET('/analytics/traffic'),
    ]);
    drawConversionChart(funnelData);
    drawTrafficChart(traffic);
    drawFunnelViz();
  } catch (e) {
    showToast('Error cargando analíticas: ' + e.message, 'error');
  }
}

function drawConversionChart(data) {
  const ctx = document.getElementById('conversionChart');
  if (!ctx) return;
  if (window._convChart) window._convChart.destroy();
  window._convChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(f => f.name.substring(0, 18) + (f.name.length > 18 ? '…' : '')),
      datasets: [{
        label: 'Tasa de conversión %',
        data: data.map(f => f.conv),
        backgroundColor: ['#6c63ff','#22c55e','#3b82f6','#f59e0b','#a855f7','#ef4444'],
        borderRadius: 6,
      }]
    },
    options: { ...chartOptions(), scales: {
      y: { beginAtZero:true, ticks: { callback: v => v + '%', color:'#8b8fa8' }, grid: { color:'#2a2d3a' } },
      x: { ticks: { color:'#8b8fa8' }, grid: { display: false } }
    }}
  });
}

function drawTrafficChart(data) {
  const ctx = document.getElementById('trafficChart');
  if (!ctx) return;
  if (window._trafficChart) window._trafficChart.destroy();
  window._trafficChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: data.map(d => d.label),
      datasets: [{
        data: data.map(d => d.value),
        backgroundColor: ['#6c63ff','#3b82f6','#22c55e','#f59e0b','#a855f7'],
        borderColor: '#16181f',
        borderWidth: 3,
      }]
    },
    options: { plugins: { legend: { position:'bottom', labels: { color:'#8b8fa8', padding:12, font: { size:11 } } } }, cutout:'65%' }
  });
}

function drawFunnelViz() {
  const viz = document.getElementById('funnelViz');
  const stages = [
    { label:'Visitantes',  value:12847, pct:100 },
    { label:'Página vista',value:9430,  pct:73  },
    { label:'Formulario',  value:4200,  pct:33  },
    { label:'Leads',       value:1293,  pct:10  },
    { label:'Compradores', value:412,   pct:3.2 },
  ];
  const barColors = ['#6c63ff','#5a52d5','#4945b8','#38389a','#27277c'];
  viz.innerHTML = stages.map((s, i) => `
    ${i > 0 ? `<div class="fv-arrow">▼ ${Math.round(s.value / stages[i-1].value * 100)}% continúan</div>` : ''}
    <div class="fv-step">
      <div class="fv-label">${s.label}</div>
      <div class="fv-bar-wrap">
        <div class="fv-bar-bg">
          <div class="fv-bar" style="width:${s.pct}%;background:${barColors[i]}">
            ${s.pct > 15 ? s.value.toLocaleString() : ''}
          </div>
        </div>
      </div>
      <div class="fv-value">${s.pct}%</div>
    </div>
  `).join('');
}

// ── SETTINGS ──────────────────────────────────────────────
async function loadSettings() {
  try {
    const s = await GET('/settings');
    const nameEl    = document.querySelector('#view-settings input[type="text"]:nth-of-type(1)');
    const emailEl   = document.querySelector('#view-settings input[type="email"]');
    const companyEl = document.querySelector('#view-settings input[type="text"]:nth-of-type(2)');

    document.querySelectorAll('.settings-card').forEach((card, ci) => {
      if (ci === 0) {
        const inputs = card.querySelectorAll('input');
        if (inputs[0]) inputs[0].value = s.profile_name    || '';
        if (inputs[1]) inputs[1].value = s.profile_email   || '';
        if (inputs[2]) inputs[2].value = s.profile_company || '';
      }
      if (ci === 1) {
        const toggles = card.querySelectorAll('input[type="checkbox"]');
        if (toggles[0]) toggles[0].checked = s.notif_new_lead  === '1';
        if (toggles[1]) toggles[1].checked = s.notif_purchase  === '1';
        if (toggles[2]) toggles[2].checked = s.notif_daily     === '1';
        if (toggles[3]) toggles[3].checked = s.notif_conversion=== '1';
      }
    });

    // Botón guardar perfil
    document.querySelectorAll('.settings-card .btn-primary').forEach((btn, i) => {
      btn.onclick = async () => {
        if (i === 0) {
          const card = document.querySelectorAll('.settings-card')[0];
          const inputs = card.querySelectorAll('input');
          await PUT('/settings', {
            profile_name:    inputs[0]?.value || '',
            profile_email:   inputs[1]?.value || '',
            profile_company: inputs[2]?.value || '',
          });
          showToast('Perfil guardado', 'success');
        }
        if (i === 1) {
          const card = document.querySelectorAll('.settings-card')[3];
          showToast('Contraseña actualizada', 'success');
        }
      };
    });

    // Toggles de notificaciones
    const notifCard = document.querySelectorAll('.settings-card')[1];
    if (notifCard) {
      const toggleInputs = notifCard.querySelectorAll('input[type="checkbox"]');
      const keys = ['notif_new_lead','notif_purchase','notif_daily','notif_conversion'];
      toggleInputs.forEach((toggle, i) => {
        toggle.onchange = async () => {
          await PUT('/settings', { [keys[i]]: toggle.checked ? '1' : '0' });
          showToast('Preferencia guardada', 'success');
        };
      });
    }
  } catch (e) {
    showToast('Error cargando configuración: ' + e.message, 'error');
  }
}

// ── PAGE BUILDER ──────────────────────────────────────────
const canvas      = document.getElementById('pageCanvas');
const placeholder = document.getElementById('canvasPlaceholder');
let selectedBlock = null;
let activeFunnelId = null;
let activePageName = null;

// Selector de páginas del builder
const builderHeader = document.querySelector('#view-pages .section-header');
const builderControls = document.createElement('div');
builderControls.style.cssText = 'display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap';
builderControls.innerHTML = `
  <select id="builderFunnelSel" class="form-input" style="width:220px">
    <option value="">— Selecciona un embudo —</option>
  </select>
  <select id="builderPageSel" class="form-input" style="width:200px" disabled>
    <option value="">— Selecciona página —</option>
  </select>
  <button class="btn btn-primary btn-sm" id="savePageBtn" disabled>
    <i class="fa-solid fa-floppy-disk"></i> Guardar página
  </button>
  <button class="btn btn-outline btn-sm" id="clearCanvasBtn">
    <i class="fa-solid fa-broom"></i> Limpiar
  </button>
`;
builderHeader.appendChild(builderControls);

const builderFunnelSel = document.getElementById('builderFunnelSel');
const builderPageSel   = document.getElementById('builderPageSel');
const savePageBtn      = document.getElementById('savePageBtn');
const clearCanvasBtn   = document.getElementById('clearCanvasBtn');

async function openPageBuilder(funnelId) {
  showView('pages');
  await populateBuilderSelects(funnelId);
}

async function populateBuilderSelects(preselectFunnelId) {
  if (!funnels.length) funnels = await GET('/funnels');
  builderFunnelSel.innerHTML = '<option value="">— Selecciona un embudo —</option>' +
    funnels.map(f => `<option value="${f.id}">${f.name}</option>`).join('');
  if (preselectFunnelId) {
    builderFunnelSel.value = preselectFunnelId;
    builderFunnelSel.dispatchEvent(new Event('change'));
  }
}

builderFunnelSel.addEventListener('change', () => {
  const fid = builderFunnelSel.value;
  if (!fid) {
    builderPageSel.innerHTML = '<option value="">— Selecciona página —</option>';
    builderPageSel.disabled = true;
    savePageBtn.disabled = true;
    return;
  }
  const f = funnels.find(x => x.id === parseInt(fid));
  if (!f) return;
  builderPageSel.innerHTML = '<option value="">— Selecciona página —</option>' +
    f.pages.map(p => `<option value="${p}">${p}</option>`).join('');
  builderPageSel.disabled = false;
  activeFunnelId = f.id;
});

builderPageSel.addEventListener('change', async () => {
  const pageName = builderPageSel.value;
  if (!pageName) { savePageBtn.disabled = true; return; }
  activePageName = pageName;
  savePageBtn.disabled = false;
  await loadPageFromServer(activeFunnelId, pageName);
});

async function loadPageFromServer(funnelId, pageName) {
  try {
    clearCanvas();
    const data = await GET(`/pages/${funnelId}/${encodeURIComponent(pageName)}`);
    if (data.blocks && data.blocks.length > 0) {
      data.blocks.forEach(b => addBlockToCanvas(b.type, b.props));
      showToast(`Página "${pageName}" cargada`, 'info');
    }
  } catch (e) {
    showToast('Error cargando página: ' + e.message, 'error');
  }
}

savePageBtn.addEventListener('click', async () => {
  if (!activeFunnelId || !activePageName) return;
  const blockEls = canvas.querySelectorAll('.canvas-block');
  const blocks = Array.from(blockEls).map(el => ({
    type:  el.dataset.type,
    props: JSON.parse(el.dataset.props || '{}'),
  }));
  try {
    await POST('/pages', { funnel_id: activeFunnelId, page_name: activePageName, blocks });
    showToast(`Página "${activePageName}" guardada`, 'success');
  } catch (e) {
    showToast('Error guardando: ' + e.message, 'error');
  }
});

clearCanvasBtn.addEventListener('click', () => {
  if (!confirm('¿Limpiar el canvas? Se perderán los cambios no guardados.')) return;
  clearCanvas();
});

function clearCanvas() {
  canvas.querySelectorAll('.canvas-block').forEach(b => b.remove());
  selectedBlock = null;
  document.querySelector('.props-empty').style.display = 'block';
  document.getElementById('propsFields').style.display = 'none';
  if (!canvas.querySelector('.canvas-block') && placeholder) {
    placeholder.style.display = 'flex';
  }
}

// Block templates
const blockHTML = {
  hero: (p = {}) => `
    <div class="bl-hero">
      <h1 data-prop="headline">${p.headline || 'Tu Titular Irresistible Aquí'}</h1>
      <p data-prop="subheadline">${p.subheadline || 'Subtítulo que explica el beneficio principal de tu oferta.'}</p>
      <button class="bl-hero-btn" data-prop="btnText">${p.btnText || '¡Quiero acceder ahora!'} <i class="fa-solid fa-arrow-right"></i></button>
    </div>`,
  text: (p = {}) => `
    <div class="bl-text"><p data-prop="content">${p.content || 'Escribe aquí tu contenido persuasivo...'}</p></div>`,
  image: (p = {}) => `
    <div class="bl-image">
      <div><i class="fa-solid fa-image" style="font-size:32px;margin-bottom:8px;display:block"></i>${p.alt || 'Imagen descriptiva'}</div>
    </div>`,
  video: (p = {}) => `
    <div class="bl-video"><div><i class="fa-solid fa-play-circle"></i></div></div>`,
  optin: (p = {}) => `
    <div class="bl-optin">
      <h3 data-prop="headline">${p.headline || 'Obtén acceso gratuito ahora'}</h3>
      <p>Únete a más de 5,000 personas que ya están transformando su negocio.</p>
      <div class="bl-optin-form">
        <input type="text" placeholder="Tu nombre" />
        <input type="email" placeholder="Tu mejor email" />
        <button data-prop="btnText" onclick="submitOptinForm(this)">${p.btnText || '¡Sí, quiero acceso gratis!'} <i class="fa-solid fa-paper-plane"></i></button>
      </div>
    </div>`,
  cta: (p = {}) => `
    <div class="bl-cta">
      <button data-prop="btnText"><i class="fa-solid fa-cart-shopping"></i> ${p.btnText || 'Comprar ahora — Solo $97'}</button>
    </div>`,
  countdown: (p = {}) => {
    const ms = ((parseInt(p.hours) || 23) * 3600 + (parseInt(p.minutes) || 59) * 60) * 1000;
    const end = Date.now() + ms;
    return `<div class="bl-countdown" data-end="${end}">
      <p>Esta oferta expira en:</p>
      <div class="countdown-display">
        <div class="cd-unit"><span class="cd-number cd-h">${p.hours || '23'}</span><span class="cd-label">Horas</span></div>
        <div class="cd-unit"><span class="cd-number cd-m">${p.minutes || '59'}</span><span class="cd-label">Min</span></div>
        <div class="cd-unit"><span class="cd-number cd-s">59</span><span class="cd-label">Seg</span></div>
      </div>
    </div>`;
  },
  order: (p = {}) => `
    <div class="bl-order">
      <h3><i class="fa-solid fa-lock" style="font-size:16px;margin-right:6px;color:var(--green)"></i><span data-prop="headline">${p.headline || 'Completa tu pedido'}</span></h3>
      <div class="order-form">
        <input type="text" placeholder="Nombre completo" />
        <input type="email" placeholder="Email" />
        <input type="text" placeholder="Número de tarjeta" />
        <div class="card-row"><input type="text" placeholder="MM/AA" /><input type="text" placeholder="CVV" /></div>
        <button><i class="fa-solid fa-lock"></i> Comprar ahora con seguridad</button>
      </div>
    </div>`,
  testimonials: (p = {}) => `
    <div class="bl-testimonials">
      <h3 data-prop="headline">${p.headline || 'Lo que dicen nuestros clientes'}</h3>
      <div class="testimonials-grid">
        ${[
          { name:'María G.', text:'Increíble producto. Transformó completamente mi negocio en solo 30 días.' },
          { name:'Carlos R.', text:'El mejor investment que hice este año. Los resultados superaron mis expectativas.' },
          { name:'Ana S.',    text:'Soporte excepcional y resultados reales. Lo recomiendo 100%.' },
        ].map(t => `
          <div class="testi-card">
            <div class="testi-stars">★★★★★</div>
            <p class="testi-text">"${t.text}"</p>
            <span class="testi-author">— ${t.name}</span>
          </div>`).join('')}
      </div>
    </div>`,
  features: (p = {}) => `
    <div class="bl-features">
      <h3 data-prop="headline">${p.headline || 'Todo lo que incluye'}</h3>
      <div class="features-grid">
        ${[
          { icon:'fa-bolt',          title:'Rápido resultado', desc:'Ve resultados desde la primera semana.' },
          { icon:'fa-shield-halved', title:'Garantía 30 días', desc:'100% de devolución sin preguntas.' },
          { icon:'fa-headset',       title:'Soporte 24/7',     desc:'Estamos contigo en cada paso.' },
        ].map(f => `
          <div class="feature-item">
            <i class="fa-solid ${f.icon}"></i>
            <h4>${f.title}</h4>
            <p>${f.desc}</p>
          </div>`).join('')}
      </div>
    </div>`,
  faq: (p = {}) => `
    <div class="bl-faq">
      <h3 data-prop="headline">${p.headline || 'Preguntas frecuentes'}</h3>
      ${[
        { q:'¿Cuánto tiempo tardaré en ver resultados?', a:'La mayoría de nuestros clientes ven resultados en la primera semana.' },
        { q:'¿Necesito experiencia previa?',             a:'No, el programa está diseñado para principiantes y avanzados por igual.' },
        { q:'¿Hay garantía de devolución?',              a:'Sí, ofrecemos garantía total de 30 días sin preguntas.' },
      ].map(f => `
        <div class="faq-item">
          <div class="faq-q">${f.q} <i class="fa-solid fa-chevron-down"></i></div>
          <div class="faq-a">${f.a}</div>
        </div>`).join('')}
    </div>`,
};

// Props schema
const blockProps = {
  hero:        [{ key:'headline', label:'Titular', type:'text' }, { key:'subheadline', label:'Subtítulo', type:'text' }, { key:'btnText', label:'Texto botón', type:'text' }],
  text:        [{ key:'content', label:'Contenido', type:'textarea' }],
  cta:         [{ key:'btnText', label:'Texto del botón', type:'text' }],
  optin:       [{ key:'headline', label:'Titular', type:'text' }, { key:'btnText', label:'Texto botón', type:'text' }],
  countdown:   [{ key:'hours', label:'Horas', type:'number' }, { key:'minutes', label:'Minutos', type:'number' }],
  testimonials:[{ key:'headline', label:'Titular sección', type:'text' }],
  features:    [{ key:'headline', label:'Titular sección', type:'text' }],
  faq:         [{ key:'headline', label:'Titular sección', type:'text' }],
  image:       [{ key:'alt', label:'Descripción imagen', type:'text' }],
  video:       [{ key:'url', label:'URL del video', type:'text' }],
  order:       [{ key:'headline', label:'Titular formulario', type:'text' }],
};

// Drag desde panel
document.querySelectorAll('.block-item').forEach(item => {
  item.addEventListener('dragstart', e => {
    e.dataTransfer.setData('blockType', item.dataset.type);
  });
});

canvas.addEventListener('dragover', e => { e.preventDefault(); canvas.classList.add('drag-over'); });
canvas.addEventListener('dragleave', () => canvas.classList.remove('drag-over'));
canvas.addEventListener('drop', e => {
  e.preventDefault();
  canvas.classList.remove('drag-over');
  const type = e.dataTransfer.getData('blockType');
  if (type && blockHTML[type]) addBlockToCanvas(type);
});

function addBlockToCanvas(type, props = {}) {
  if (placeholder) placeholder.style.display = 'none';

  const wrapper = document.createElement('div');
  wrapper.className = 'canvas-block';
  wrapper.dataset.type  = type;
  wrapper.dataset.props = JSON.stringify(props);
  wrapper.innerHTML = `
    <div class="block-controls">
      <button class="ctrl-btn" onclick="moveBlock(this,'up')"><i class="fa-solid fa-arrow-up"></i></button>
      <button class="ctrl-btn" onclick="moveBlock(this,'down')"><i class="fa-solid fa-arrow-down"></i></button>
      <button class="ctrl-btn danger" onclick="removeBlock(this)"><i class="fa-solid fa-trash"></i></button>
    </div>
    ${blockHTML[type](props)}
  `;

  wrapper.addEventListener('click', e => {
    if (e.target.closest('.block-controls')) return;
    selectBlock(wrapper);
  });

  canvas.appendChild(wrapper);
  selectBlock(wrapper);
  startCountdowns();
}

function selectBlock(block) {
  document.querySelectorAll('.canvas-block').forEach(b => b.classList.remove('selected'));
  block.classList.add('selected');
  selectedBlock = block;
  renderPropsPanel(block.dataset.type, JSON.parse(block.dataset.props || '{}'));
}

function renderPropsPanel(type, currentProps = {}) {
  const schema = blockProps[type];
  const propsEmpty  = document.querySelector('.props-empty');
  const propsFields = document.getElementById('propsFields');
  if (!schema || !schema.length) {
    propsFields.style.display = 'none';
    propsEmpty.style.display  = 'block';
    return;
  }
  propsEmpty.style.display  = 'none';
  propsFields.style.display = 'flex';

  propsFields.innerHTML = schema.map(p => `
    <div class="prop-group">
      <label>${p.label}</label>
      ${p.type === 'textarea'
        ? `<textarea data-propkey="${p.key}" oninput="updateProp('${p.key}', this.value)">${currentProps[p.key] || ''}</textarea>`
        : `<input type="${p.type}" data-propkey="${p.key}" value="${currentProps[p.key] || ''}" oninput="updateProp('${p.key}', this.value)" />`
      }
    </div>
  `).join('');
}

function updateProp(key, value) {
  if (!selectedBlock) return;
  const props = JSON.parse(selectedBlock.dataset.props || '{}');
  props[key]  = value;
  selectedBlock.dataset.props = JSON.stringify(props);

  // Actualizar live en el DOM del bloque
  const target = selectedBlock.querySelector(`[data-prop="${key}"]`);
  if (target) target.textContent = value;
}

function moveBlock(btn, dir) {
  const block = btn.closest('.canvas-block');
  if (dir === 'up' && block.previousElementSibling?.classList.contains('canvas-block')) {
    canvas.insertBefore(block, block.previousElementSibling);
  } else if (dir === 'down' && block.nextElementSibling) {
    canvas.insertBefore(block.nextElementSibling, block);
  }
}

function removeBlock(btn) {
  const block = btn.closest('.canvas-block');
  block.remove();
  selectedBlock = null;
  document.querySelector('.props-empty').style.display = 'block';
  document.getElementById('propsFields').style.display = 'none';
  if (!canvas.querySelector('.canvas-block') && placeholder) {
    placeholder.style.display = 'flex';
  }
  showToast('Bloque eliminado', 'info');
}

// Formulario opt-in → guarda contacto
async function submitOptinForm(btn) {
  const form  = btn.closest('.bl-optin-form');
  const name  = form.querySelector('input[type="text"]')?.value.trim();
  const email = form.querySelector('input[type="email"]')?.value.trim();
  if (!name || !email) { showToast('Completa nombre y email', 'error'); return; }
  try {
    await POST('/contacts', { name, email, funnel_id: activeFunnelId, status: 'lead' });
    form.innerHTML = '<p style="color:var(--green);font-weight:700;padding:16px">¡Gracias! Te hemos registrado correctamente.</p>';
    showToast('Lead capturado y guardado', 'success');
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
  }
}

// Countdown
function startCountdowns() {
  document.querySelectorAll('.bl-countdown').forEach(cd => {
    const end = parseInt(cd.dataset.end) || Date.now() + 86400000;
    clearInterval(cd._timer);
    cd._timer = setInterval(() => {
      const diff = Math.max(0, end - Date.now());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const hEl = cd.querySelector('.cd-h');
      const mEl = cd.querySelector('.cd-m');
      const sEl = cd.querySelector('.cd-s');
      if (hEl) hEl.textContent = String(h).padStart(2,'0');
      if (mEl) mEl.textContent = String(m).padStart(2,'0');
      if (sEl) sEl.textContent = String(s).padStart(2,'0');
    }, 1000);
  });
}

// ── UTILITIES ─────────────────────────────────────────────
function statusBadge(status) {
  const labels = { lead:'Lead', customer:'Cliente', cold:'Frío', hot:'Caliente' };
  return `<span class="badge-status ${status || 'cold'}">${labels[status] || status}</span>`;
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : dateStr + 'T12:00:00');
  return d.toLocaleDateString('es-MX', { day:'numeric', month:'short', year:'numeric' });
}

function chartOptions() {
  return {
    responsive: true,
    maintainAspectRatio: true,
    plugins: { legend: { display: false } },
    scales: {
      y: { ticks: { color:'#8b8fa8' }, grid: { color:'#2a2d3a' } },
      x: { ticks: { color:'#8b8fa8' }, grid: { display: false  } },
    }
  };
}

// ── TOAST ─────────────────────────────────────────────────
let toastTimer;
function showToast(msg, type = 'info') {
  const toast  = document.getElementById('toast');
  const icons  = { success:'fa-circle-check', error:'fa-circle-xmark', info:'fa-circle-info' };
  const colors = { success:'var(--green)', error:'var(--red)', info:'var(--blue)' };
  toast.innerHTML = `<i class="fa-solid ${icons[type]}" style="color:${colors[type]}"></i> ${msg}`;
  toast.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

// ── CARGAR CHART.JS + ARRANQUE ────────────────────────────
const chartScript  = document.createElement('script');
chartScript.src    = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js';
chartScript.onload = () => {
  showView('dashboard');
  populateBuilderSelects();
};
chartScript.onerror = () => {
  showToast('No se pudo cargar Chart.js — verifica tu conexión', 'error');
  showView('dashboard');
};
document.head.appendChild(chartScript);
