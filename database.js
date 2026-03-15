// database.js — Esquema SQLite + seed data
// Usa node-sqlite3-wasm (sin compilación nativa — compatible con Node 24+)
const { Database: WasmDB } = require('node-sqlite3-wasm');
const path = require('path');

// ── Shim: API 100% compatible con better-sqlite3 ───────────
function createCompatDB(dbPath) {
  const raw = new WasmDB(dbPath);

  /**
   * Normaliza los parámetros para node-sqlite3-wasm.
   *
   * better-sqlite3 acepta:
   *   stmt.run(a, b, c)              → posicionales
   *   stmt.run({ key: val, … })      → nombrados  (@key / :key / $key en SQL)
   *
   * node-sqlite3-wasm acepta:
   *   run(sql, [a, b, c])            → posicionales
   *   run(sql, { '@key': val, … })   → nombrados con prefijo explícito
   */
  function normalize(sql, args) {
    if (!args || args.length === 0) return undefined;

    // ── Objeto de parámetros con nombre ──────────────────────
    if (
      args.length === 1 &&
      args[0] !== null &&
      typeof args[0] === 'object' &&
      !Array.isArray(args[0])
    ) {
      const src = args[0];
      const out = {};
      for (const [k, v] of Object.entries(src)) {
        if (k[0] === '@' || k[0] === ':' || k[0] === '$') {
          out[k] = v; // ya tiene prefijo
        } else {
          // Detectar el prefijo que usa el SQL (@, :, $)
          const prefix =
            sql.includes('@' + k) ? '@' :
            sql.includes(':' + k) ? ':' :
            sql.includes('$' + k) ? '$' :
            null;
          out[prefix ? prefix + k : k] = v;
        }
      }
      return out;
    }

    // ── Array único → pasarlo directo ────────────────────────
    if (args.length === 1 && Array.isArray(args[0])) return args[0];

    // ── Múltiples args posicionales ──────────────────────────
    return Array.from(args);
  }

  return {
    pragma(str) {
      try { raw.run(`PRAGMA ${str}`); } catch (_) {}
      return this;
    },

    exec(sql) {
      raw.exec(sql);
      return this;
    },

    prepare(sql) {
      return {
        run(...args) {
          const p = normalize(sql, args);
          const r = raw.run(sql, p);
          return {
            lastInsertRowid: r?.lastInsertRowid ?? 0,
            changes:         r?.changes         ?? 0,
          };
        },
        get(...args) {
          const p = normalize(sql, args);
          return raw.get(sql, p);
        },
        all(...args) {
          const p = normalize(sql, args);
          return raw.all(sql, p) || [];
        },
      };
    },

    transaction(fn) {
      return (...args) => {
        raw.run('BEGIN');
        try {
          fn(...args);
          raw.run('COMMIT');
        } catch (e) {
          try { raw.run('ROLLBACK'); } catch (_) {}
          throw e;
        }
      };
    },
  };
}

// ── Crear / abrir la base de datos ─────────────────────────
const db = createCompatDB(path.join(__dirname, 'database.db'));

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── ESQUEMA ────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS funnels (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    type       TEXT    NOT NULL DEFAULT 'lead',
    icon       TEXT    NOT NULL DEFAULT 'fa-filter',
    color      TEXT    NOT NULL DEFAULT 'blue',
    visits     INTEGER NOT NULL DEFAULT 0,
    leads      INTEGER NOT NULL DEFAULT 0,
    revenue    REAL    NOT NULL DEFAULT 0,
    conv       REAL    NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1,
    pages      TEXT    NOT NULL DEFAULT '[]',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL,
    phone       TEXT NOT NULL DEFAULT '',
    funnel_id   INTEGER REFERENCES funnels(id) ON DELETE SET NULL,
    funnel_name TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'lead',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS pages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    funnel_id  INTEGER NOT NULL REFERENCES funnels(id) ON DELETE CASCADE,
    page_name  TEXT    NOT NULL,
    blocks     TEXT    NOT NULL DEFAULT '[]',
    updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE(funnel_id, page_name)
  );

  CREATE TABLE IF NOT EXISTS analytics_daily (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    date    TEXT    NOT NULL UNIQUE,
    visits  INTEGER NOT NULL DEFAULT 0,
    leads   INTEGER NOT NULL DEFAULT 0,
    revenue REAL    NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  );
`);

// ── SEED DATA (solo si las tablas están vacías) ────────────
const funnelCount = db.prepare('SELECT COUNT(*) as c FROM funnels').get().c;

if (funnelCount === 0) {
  const insertFunnel = db.prepare(`
    INSERT INTO funnels (name, type, icon, color, visits, leads, revenue, conv, active, pages, created_at)
    VALUES (@name, @type, @icon, @color, @visits, @leads, @revenue, @conv, @active, @pages, @created_at)
  `);

  const seedFunnels = [
    { name:'Embudo Webinar Julio',   type:'webinar', icon:'fa-video',          color:'purple', visits:4320, leads:612, revenue:9840,  conv:14.2, active:1, pages:JSON.stringify(['Registro','Confirmación','Transmisión en vivo','Replay']),                  created_at:'2026-01-10 09:00:00' },
    { name:'Lanzamiento Curso Pro',  type:'product', icon:'fa-rocket',         color:'orange', visits:3100, leads:380, revenue:8750,  conv:12.3, active:1, pages:JSON.stringify(['Pre-lanzamiento','Página de ventas','Checkout','Upsell','Gracias']),          created_at:'2026-01-20 10:00:00' },
    { name:'Lead Magnet eBook',      type:'lead',    icon:'fa-book',           color:'blue',   visits:2890, leads:201, revenue:4200,  conv:6.9,  active:1, pages:JSON.stringify(['Landing','Gracias']),                                                        created_at:'2026-02-01 08:00:00' },
    { name:'Membresía Mensual',      type:'sales',   icon:'fa-crown',          color:'green',  visits:2537, leads:100, revenue:1790,  conv:3.9,  active:0, pages:JSON.stringify(['Ventas','Checkout','Portal miembros']),                                        created_at:'2026-02-10 11:00:00' },
    { name:'Consultoría Gratuita',   type:'lead',    icon:'fa-calendar-check', color:'blue',   visits:1230, leads:98,  revenue:0,     conv:7.9,  active:1, pages:JSON.stringify(['Landing','Calendario','Gracias']),                                            created_at:'2026-02-20 14:00:00' },
    { name:'Desafío 5 Días',         type:'product', icon:'fa-fire',           color:'orange', visits:890,  leads:302, revenue:0,     conv:33.9, active:0, pages:JSON.stringify(['Registro','Día 1','Día 2','Día 3','Día 4','Día 5','Oferta final']),           created_at:'2026-03-01 09:00:00' },
  ];

  const seedTx = db.transaction(() => seedFunnels.forEach(f => insertFunnel.run(f)));
  seedTx();

  const funnelIds  = db.prepare('SELECT id, name FROM funnels').all();
  const funnelMap  = {};
  funnelIds.forEach(f => { funnelMap[f.name] = f.id; });

  const insertContact = db.prepare(`
    INSERT INTO contacts (name, email, phone, funnel_id, funnel_name, status, created_at)
    VALUES (@name, @email, @phone, @funnel_id, @funnel_name, @status, @created_at)
  `);

  const seedContacts = [
    { name:'Ana García',       email:'ana.garcia@email.com',        phone:'+52 55 1234 5678', funnel_name:'Embudo Webinar Julio',  status:'customer', created_at:'2026-03-13 08:30:00' },
    { name:'Carlos Ruiz',      email:'carlos.ruiz@gmail.com',       phone:'+52 55 9876 5432', funnel_name:'Lanzamiento Curso Pro', status:'lead',     created_at:'2026-03-13 10:15:00' },
    { name:'María López',      email:'m.lopez@empresa.mx',          phone:'+52 33 4567 8901', funnel_name:'Lead Magnet eBook',     status:'hot',      created_at:'2026-03-12 09:00:00' },
    { name:'Roberto Sánchez',  email:'roberto.sanchez@hotmail.com', phone:'+52 81 2345 6789', funnel_name:'Membresía Mensual',     status:'cold',     created_at:'2026-03-12 14:20:00' },
    { name:'Valentina Torres', email:'valen.torres@icloud.com',     phone:'+52 55 6789 0123', funnel_name:'Consultoría Gratuita', status:'lead',     created_at:'2026-03-11 11:00:00' },
    { name:'Diego Hernández',  email:'diego.hdz@outlook.com',       phone:'+52 55 3456 7890', funnel_name:'Desafío 5 Días',       status:'customer', created_at:'2026-03-11 16:45:00' },
    { name:'Sofía Martínez',   email:'sofia.mtz@gmail.com',         phone:'+52 33 8901 2345', funnel_name:'Lanzamiento Curso Pro',status:'hot',      created_at:'2026-03-10 09:30:00' },
    { name:'Miguel Flores',    email:'miguel.flores@email.com',     phone:'+52 81 5678 9012', funnel_name:'Embudo Webinar Julio',  status:'lead',     created_at:'2026-03-10 13:00:00' },
    { name:'Isabella Ramos',   email:'isa.ramos@empresa.com',       phone:'+52 55 1111 2222', funnel_name:'Lead Magnet eBook',     status:'customer', created_at:'2026-03-09 08:00:00' },
    { name:'Emilio Vargas',    email:'emilio.v@gmail.com',          phone:'+52 55 3333 4444', funnel_name:'Membresía Mensual',     status:'lead',     created_at:'2026-03-09 10:00:00' },
    { name:'Luciana Mendoza',  email:'luci.mendo@hotmail.com',      phone:'+52 33 5555 6666', funnel_name:'Consultoría Gratuita', status:'hot',      created_at:'2026-03-08 15:00:00' },
    { name:'Fernando Castro',  email:'fer.castro@email.mx',         phone:'+52 81 7777 8888', funnel_name:'Desafío 5 Días',       status:'cold',     created_at:'2026-03-08 17:30:00' },
  ];

  const contactTx = db.transaction(() => {
    seedContacts.forEach(c => {
      insertContact.run({ ...c, funnel_id: funnelMap[c.funnel_name] || null });
    });
  });
  contactTx();

  // Analytics: últimos 7 días
  const insertAnalytics = db.prepare(`
    INSERT OR IGNORE INTO analytics_daily (date, visits, leads, revenue)
    VALUES (@date, @visits, @leads, @revenue)
  `);
  const analyticsData = [
    { visits:1420, leads:130, revenue:2100 },
    { visits:1830, leads:201, revenue:3400 },
    { visits:1650, leads:175, revenue:2800 },
    { visits:2100, leads:248, revenue:4200 },
    { visits:1970, leads:220, revenue:3900 },
    { visits:2640, leads:195, revenue:5100 },
    { visits:1237, leads:124, revenue:3080 },
  ];
  const today = new Date();
  const analyticsTx = db.transaction(() => {
    analyticsData.forEach((d, i) => {
      const date = new Date(today);
      date.setDate(date.getDate() - (6 - i));
      insertAnalytics.run({ ...d, date: date.toISOString().split('T')[0] });
    });
  });
  analyticsTx();

  // Settings por defecto
  const insertSetting = db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (@key, @value)`);
  const defaultSettings = [
    { key: 'profile_name',    value: 'Ricardo López'         },
    { key: 'profile_email',   value: 'ricardo@ejemplo.com'   },
    { key: 'profile_company', value: 'Mi Empresa S.A.'        },
    { key: 'notif_new_lead',  value: '1'                     },
    { key: 'notif_purchase',  value: '1'                     },
    { key: 'notif_daily',     value: '0'                     },
    { key: 'notif_conversion',value: '1'                     },
  ];
  const settingsTx = db.transaction(() => defaultSettings.forEach(s => insertSetting.run(s)));
  settingsTx();

  console.log('✅ Base de datos inicializada con datos de muestra.');
}

module.exports = db;
