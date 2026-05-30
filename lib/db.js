/**
 * lib/db.js — Database layer
 *
 * Local:   sql.js (SQLite WASM) — for local dev
 * Vercel:  @neondatabase/serverless — for production (Neon Postgres)
 *
 * Uses `?` placeholder syntax throughout. db.js auto-converts
 * `?` to `$1, $2, ...` for Vercel Postgres.
 */

let db = null;
let pool = null;
let isVercelPostgres = false;
let useFallbackDb = false;

// Convert `?` placeholders to $1, $2, ... for PostgreSQL
function convertParams(sql, params) {
  let idx = 0;
  const converted = sql.replace(/\?/g, () => `$${++idx}`);
  return { sql: converted, params };
}

async function initLocal() {
  try {
    if (process.env.VERCEL && !process.env.POSTGRES_URL && !process.env.DATABASE_URL) {
      console.log('[DB] Vercel without Postgres URL, using filesystem fallback');
      useFallbackDb = true;
      return false;
    }

    const initSqlJs = require('sql.js');
    const fs = require('fs');
    const path = require('path');

    const SQL = await initSqlJs();
    const dbDir = path.join(__dirname, '..', 'data');
    const dbPath = path.join(dbDir, 'app.db');

    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }

    isVercelPostgres = false;

    const saveInterval = setInterval(() => {
      if (db) {
        const data = db.export();
        try { fs.writeFileSync(dbPath, Buffer.from(data)); } catch {}
      }
    }, 5000);

    process.on('exit', () => {
      clearInterval(saveInterval);
      if (db) {
        const data = db.export();
        try { fs.writeFileSync(dbPath, Buffer.from(data)); } catch {}
      }
    });

    return true;
  } catch (e) {
    console.error('[DB] Local init error:', e.message);
    useFallbackDb = true;
    return false;
  }
}

async function initVercelPostgres() {
  try {
    const { neon } = require('@neondatabase/serverless');
    const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL;
    if (!connectionString) {
      console.log('[DB] No Postgres connection string found');
      useFallbackDb = true;
      return false;
    }
    pool = { sql: neon(connectionString) };
    // Test connection
    await pool.sql`SELECT 1`;
    isVercelPostgres = true;
    console.log('[DB] Neon Postgres connected');
    return true;
  } catch (e) {
    console.error('[DB] Neon Postgres init error:', e.message);
    useFallbackDb = true;
    return false;
  }
}

let initPromise = null;

async function ensureInit() {
  if (db || pool || useFallbackDb) return;
  if (!initPromise) {
    if (process.env.POSTGRES_URL || process.env.DATABASE_URL) {
      initPromise = initVercelPostgres();
    } else {
      initPromise = initLocal();
    }
  }
  await initPromise;
}

const database = {
  async query(sql, params = []) {
    await ensureInit();

    if (isVercelPostgres && pool) {
      try {
        const { sql: pgSql, params: pgParams } = convertParams(sql, params);
        const result = await pool.sql(pgSql, pgParams);
        return result || [];
      } catch (e) {
        console.error('[DB] PG query error:', e.message);
        return [];
      }
    }

    if (db) {
      try {
        const stmt = db.prepare(sql);
        if (!stmt) return [];
        stmt.bind(params);
        const rows = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject());
        }
        stmt.free();
        return rows;
      } catch (e) {
        console.error('[DB] SQLite query error:', e.message);
        return [];
      }
    }

    return [];
  },

  async run(sql, params = []) {
    await ensureInit();

    if (isVercelPostgres && pool) {
      try {
        const { sql: pgSql, params: pgParams } = convertParams(sql, params);
        const result = await pool.sql(pgSql, pgParams);
        return { changes: result && result.length || 0 };
      } catch (e) {
        console.error('[DB] PG run error:', e.message);
        return { changes: 0 };
      }
    }

    if (db) {
      try {
        db.run(sql, params);
        return { changes: db.getRowsModified() };
      } catch (e) {
        console.error('[DB] SQLite run error:', e.message);
        return { changes: 0 };
      }
    }

    return { changes: 0 };
  },

  async get(sql, params = []) {
    const rows = await this.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
  },

  async exec(sql) {
    await ensureInit();

    if (isVercelPostgres && pool) {
      try {
        await pool.sql(sql);
      } catch (e) {
        console.error('[DB] PG exec error:', e.message);
      }
      return;
    }

    if (db) {
      try {
        db.run(sql);
      } catch (e) {
        console.error('[DB] SQLite exec error:', e.message);
      }
    }
  },

  async initSchema() {
    await ensureInit();
    const pgSchema = `
      CREATE TABLE IF NOT EXISTS blog_posts (
          id SERIAL PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          excerpt TEXT DEFAULT '',
          tags TEXT DEFAULT '[]',
          author TEXT DEFAULT 'Admin',
          status TEXT DEFAULT 'published',
          view_count INTEGER DEFAULT 0,
          published_at TEXT,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT DEFAULT ''
      );
      INSERT INTO settings (key, value) VALUES ('site_name', 'IP检测工具') ON CONFLICT (key) DO NOTHING;
      INSERT INTO settings (key, value) VALUES ('site_desc', '在线IP检测、DNS泄漏测试、WebRTC检测') ON CONFLICT (key) DO NOTHING;
    `;

    const sqliteSchema = `
      CREATE TABLE IF NOT EXISTS blog_posts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          excerpt TEXT DEFAULT '',
          tags TEXT DEFAULT '[]',
          author TEXT DEFAULT 'Admin',
          status TEXT DEFAULT 'published',
          view_count INTEGER DEFAULT 0,
          published_at TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_blog_slug ON blog_posts(slug);
      CREATE INDEX IF NOT EXISTS idx_blog_status ON blog_posts(status);
      CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT DEFAULT ''
      );
      INSERT OR IGNORE INTO settings (key, value) VALUES ('site_name', 'IP检测工具');
      INSERT OR IGNORE INTO settings (key, value) VALUES ('site_desc', '在线IP检测、DNS泄漏测试、WebRTC检测');
    `;

    if (isVercelPostgres) {
      const statements = pgSchema.split(';').filter(s => s.trim());
      for (const stmt of statements) {
        try { await pool.sql(stmt); } catch (e) { console.error('[DB] Schema stmt error:', e.message); }
      }
    } else if (db) {
      db.run(sqliteSchema);
      this._save();
    }

    console.log('[DB] Schema initialized');
    return true;
  },

  _save() {
    try {
      const fs = require('fs');
      const path = require('path');
      if (db) {
        const data = db.export();
        fs.writeFileSync(path.join(__dirname, '..', 'data', 'app.db'), Buffer.from(data));
      }
    } catch {}
  },

  isReady() { return db !== null || (pool !== null && pool.sql !== null) || useFallbackDb; },
  isVercelPg() { return isVercelPostgres; }
};

// Eager init
ensureInit().catch(() => {});

module.exports = database;
