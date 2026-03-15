// server.js — API REST para FunnelFlow
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const db      = require('./database');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));   // Sirve index.html, styles.css, app.js

// ── HELPERS ────────────────────────────────────────────────
function ok(res, data)  { res.json({ ok: true,  data }); }
function err(res, msg, code = 400) { res.status(code).json({ ok: false, error: msg }); }

// ── FUNNELS ────────────────────────────────────────────────

// GET /api/funnels
app.get('/api/funnels', (req, res) => {
  const funnels = db.prepare('SELECT * FROM funnels ORDER BY created_at DESC').all();
  funnels.forEach(f => { f.pages = JSON.parse(f.pages); f.active = !!f.active; });
  ok(res, funnels);
});

// GET /api/funnels/:id
app.get('/api/funnels/:id', (req, res) => {
  const funnel = db.prepare('SELECT * FROM funnels WHERE id = ?').get(req.params.id);
  if (!funnel) return err(res, 'Embudo no encontrado', 404);
  funnel.pages  = JSON.parse(funnel.pages);
  funnel.active = !!funnel.active;
  const pages = db.prepare('SELECT * FROM pages WHERE funnel_id = ?').all(funnel.id);
  pages.forEach(p => { p.blocks = JSON.parse(p.blocks); });
  ok(res, { ...funnel, savedPages: pages });
});

// POST /api/funnels
app.post('/api/funnels', (req, res) => {
  const { name, type, icon, color, pages } = req.body;
  if (!name || !name.trim()) return err(res, 'El nombre es requerido');
  const result = db.prepare(`
    INSERT INTO funnels (name, type, icon, color, pages)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    name.trim(),
    type  || 'lead',
    icon  || 'fa-filter',
    color || 'blue',
    JSON.stringify(pages || [])
  );
  const created = db.prepare('SELECT * FROM funnels WHERE id = ?').get(result.lastInsertRowid);
  created.pages  = JSON.parse(created.pages);
  created.active = !!created.active;
  ok(res, created);
});

// PUT /api/funnels/:id
app.put('/api/funnels/:id', (req, res) => {
  const { name, active, visits, leads, revenue, conv, pages } = req.body;
  const funnel = db.prepare('SELECT * FROM funnels WHERE id = ?').get(req.params.id);
  if (!funnel) return err(res, 'Embudo no encontrado', 404);

  db.prepare(`
    UPDATE funnels SET
      name    = COALESCE(?, name),
      active  = COALESCE(?, active),
      visits  = COALESCE(?, visits),
      leads   = COALESCE(?, leads),
      revenue = COALESCE(?, revenue),
      conv    = COALESCE(?, conv),
      pages   = COALESCE(?, pages)
    WHERE id = ?
  `).run(
    name ?? null,
    active !== undefined ? (active ? 1 : 0) : null,
    visits  ?? null,
    leads   ?? null,
    revenue ?? null,
    conv    ?? null,
    pages   ? JSON.stringify(pages) : null,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM funnels WHERE id = ?').get(req.params.id);
  updated.pages  = JSON.parse(updated.pages);
  updated.active = !!updated.active;
  ok(res, updated);
});

// DELETE /api/funnels/:id
app.delete('/api/funnels/:id', (req, res) => {
  const funnel = db.prepare('SELECT * FROM funnels WHERE id = ?').get(req.params.id);
  if (!funnel) return err(res, 'Embudo no encontrado', 404);
  db.prepare('DELETE FROM funnels WHERE id = ?').run(req.params.id);
  ok(res, { id: parseInt(req.params.id) });
});

// ── CONTACTS ───────────────────────────────────────────────

// GET /api/contacts?page=1&limit=6&search=
app.get('/api/contacts', (req, res) => {
  const page   = Math.max(1, parseInt(req.query.page)  || 1);
  const limit  = Math.min(50, parseInt(req.query.limit) || 6);
  const search = `%${(req.query.search || '').trim()}%`;
  const offset = (page - 1) * limit;

  const where = `WHERE (name LIKE ? OR email LIKE ? OR funnel_name LIKE ?)`;

  const total = db.prepare(`SELECT COUNT(*) as c FROM contacts ${where}`).get(search, search, search).c;
  const rows  = db.prepare(`
    SELECT * FROM contacts ${where}
    ORDER BY created_at DESC LIMIT ? OFFSET ?
  `).all(search, search, search, limit, offset);

  ok(res, { contacts: rows, total, page, limit, pages: Math.ceil(total / limit) });
});

// POST /api/contacts
app.post('/api/contacts', (req, res) => {
  const { name, email, phone, funnel_id, funnel_name, status } = req.body;
  if (!name || !email) return err(res, 'Nombre y email son requeridos');

  // Verificar si el email ya existe
  const existing = db.prepare('SELECT id FROM contacts WHERE email = ?').get(email);
  if (existing) return err(res, 'Ya existe un contacto con este email');

  let resolvedFunnelName = funnel_name || '';
  if (funnel_id && !resolvedFunnelName) {
    const f = db.prepare('SELECT name FROM funnels WHERE id = ?').get(funnel_id);
    if (f) resolvedFunnelName = f.name;
  }

  // Si hay funnel_id, incrementar leads del embudo
  if (funnel_id) {
    db.prepare('UPDATE funnels SET leads = leads + 1 WHERE id = ?').run(funnel_id);
    // Recalcular conv
    const f = db.prepare('SELECT visits, leads FROM funnels WHERE id = ?').get(funnel_id);
    if (f && f.visits > 0) {
      const newConv = parseFloat(((f.leads / f.visits) * 100).toFixed(1));
      db.prepare('UPDATE funnels SET conv = ? WHERE id = ?').run(newConv, funnel_id);
    }
  }

  const result = db.prepare(`
    INSERT INTO contacts (name, email, phone, funnel_id, funnel_name, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    name.trim(),
    email.trim().toLowerCase(),
    phone || '',
    funnel_id || null,
    resolvedFunnelName,
    status || 'lead'
  );

  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(result.lastInsertRowid);
  ok(res, contact);
});

// PUT /api/contacts/:id
app.put('/api/contacts/:id', (req, res) => {
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id);
  if (!contact) return err(res, 'Contacto no encontrado', 404);

  const { name, email, phone, status } = req.body;
  db.prepare(`
    UPDATE contacts SET
      name   = COALESCE(?, name),
      email  = COALESCE(?, email),
      phone  = COALESCE(?, phone),
      status = COALESCE(?, status)
    WHERE id = ?
  `).run(name ?? null, email ?? null, phone ?? null, status ?? null, req.params.id);

  const updated = db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id);
  ok(res, updated);
});

// DELETE /api/contacts/:id
app.delete('/api/contacts/:id', (req, res) => {
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(req.params.id);
  if (!contact) return err(res, 'Contacto no encontrado', 404);
  db.prepare('DELETE FROM contacts WHERE id = ?').run(req.params.id);
  ok(res, { id: parseInt(req.params.id) });
});

// ── PAGES (CONSTRUCTOR) ────────────────────────────────────

// GET /api/pages/:funnelId/:pageName
app.get('/api/pages/:funnelId/:pageName', (req, res) => {
  const page = db.prepare(
    'SELECT * FROM pages WHERE funnel_id = ? AND page_name = ?'
  ).get(req.params.funnelId, decodeURIComponent(req.params.pageName));

  if (!page) return ok(res, { blocks: [] });
  page.blocks = JSON.parse(page.blocks);
  ok(res, page);
});

// POST /api/pages  — Crear o actualizar (upsert)
app.post('/api/pages', (req, res) => {
  const { funnel_id, page_name, blocks } = req.body;
  if (!funnel_id || !page_name) return err(res, 'funnel_id y page_name son requeridos');

  const funnel = db.prepare('SELECT id FROM funnels WHERE id = ?').get(funnel_id);
  if (!funnel) return err(res, 'Embudo no encontrado', 404);

  db.prepare(`
    INSERT INTO pages (funnel_id, page_name, blocks, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(funnel_id, page_name) DO UPDATE SET
      blocks     = excluded.blocks,
      updated_at = excluded.updated_at
  `).run(funnel_id, page_name, JSON.stringify(blocks || []));

  const saved = db.prepare(
    'SELECT * FROM pages WHERE funnel_id = ? AND page_name = ?'
  ).get(funnel_id, page_name);
  saved.blocks = JSON.parse(saved.blocks);
  ok(res, saved);
});

// ── ANALYTICS ──────────────────────────────────────────────

// GET /api/analytics/summary
app.get('/api/analytics/summary', (req, res) => {
  const totals = db.prepare(`
    SELECT
      SUM(visits)  AS visits,
      SUM(leads)   AS leads,
      SUM(revenue) AS revenue,
      ROUND(AVG(CASE WHEN visits > 0 THEN CAST(leads AS REAL)/visits*100 ELSE 0 END), 1) AS conv
    FROM funnels
  `).get();

  ok(res, {
    visits:  totals.visits  || 0,
    leads:   totals.leads   || 0,
    revenue: totals.revenue || 0,
    conv:    totals.conv    || 0,
  });
});

// GET /api/analytics/weekly
app.get('/api/analytics/weekly', (req, res) => {
  const rows = db.prepare(`
    SELECT date, visits, leads, revenue FROM analytics_daily
    ORDER BY date DESC LIMIT 7
  `).all().reverse();

  const labels  = rows.map(r => {
    const d = new Date(r.date + 'T12:00:00');
    return d.toLocaleDateString('es-MX', { weekday: 'short' });
  });

  ok(res, {
    labels,
    visits:  rows.map(r => r.visits),
    leads:   rows.map(r => r.leads),
    revenue: rows.map(r => r.revenue),
  });
});

// GET /api/analytics/funnels
app.get('/api/analytics/funnels', (req, res) => {
  const rows = db.prepare(`
    SELECT name, visits, leads, conv FROM funnels ORDER BY leads DESC
  `).all();
  ok(res, rows);
});

// GET /api/analytics/traffic
app.get('/api/analytics/traffic', (req, res) => {
  ok(res, [
    { label: 'Orgánico',       value: 35 },
    { label: 'Redes sociales', value: 28 },
    { label: 'Email',          value: 18 },
    { label: 'Pago',           value: 12 },
    { label: 'Directo',        value: 7  },
  ]);
});

// ── SETTINGS ───────────────────────────────────────────────

// GET /api/settings
app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  rows.forEach(r => { settings[r.key] = r.value; });
  ok(res, settings);
});

// PUT /api/settings
app.put('/api/settings', (req, res) => {
  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const tx = db.transaction((data) => {
    Object.entries(data).forEach(([k, v]) => upsert.run(k, String(v)));
  });
  tx(req.body);
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  rows.forEach(r => { settings[r.key] = r.value; });
  ok(res, settings);
});

// ── CATCH-ALL → index.html ─────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── ARRANQUE ───────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 FunnelFlow corriendo en http://localhost:${PORT}\n`);
});
