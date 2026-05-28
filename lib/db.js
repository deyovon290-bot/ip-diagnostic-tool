/**
 * lib/db.js — Database layer (sql.js for dev / D1 for Cloudflare)
 *
 * Uses sql.js (SQLite compiled to WASM) for local development.
 * Cloudflare D1 for production deployment.
 */

let db = null;
let isD1 = false;

async function initLocal() {
  try {
    // On Vercel, sql.js might not work (WASM environment)
    // Just return false to trigger filesystem fallback
    if (process.env.VERCEL) {
      console.log('[DB] Vercel detected, using filesystem fallback');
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

    isD1 = false;

    const saveInterval = setInterval(() => {
      if (db) {
        const data = db.export();
        fs.writeFileSync(dbPath, Buffer.from(data));
      }
    }, 5000);

    process.on('exit', () => {
      clearInterval(saveInterval);
      if (db) {
        const data = db.export();
        fs.writeFileSync(dbPath, Buffer.from(data));
      }
    });

    return true;
  } catch (e) {
    console.error('[DB] Init error:', e.message);
    return false;
  }
}

let initPromise = null;

function getDb() {
  if (!db) {
    if (!initPromise) initPromise = initLocal();
    return null; // will retry
  }
  return db;
}

const database = {
  query(sql, params = []) {
    const d = getDb();
    if (!d) return [];
    try {
      const stmt = d.prepare(sql);
      if (!stmt) return [];
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();
      return rows;
    } catch (e) {
      console.error('[DB] Query error:', e.message);
      return [];
    }
  },

  run(sql, params = []) {
    const d = getDb();
    if (!d) return { changes: 0 };
    try {
      d.run(sql, params);
      return { changes: d.getRowsModified() };
    } catch (e) {
      console.error('[DB] Run error:', e.message);
      return { changes: 0 };
    }
  },

  get(sql, params = []) {
    const rows = this.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
  },

  exec(sql) {
    const d = getDb();
    if (!d) return;
    try {
      d.run(sql);
    } catch (e) {
      console.error('[DB] Exec error:', e.message);
    }
  },

  initSchema() {
    const fs = require('fs');
    const path = require('path');
    const schemaPath = path.join(__dirname, 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schema = fs.readFileSync(schemaPath, 'utf-8');
      // Split by semicolons and execute each statement
      schema.split(';').filter(s => s.trim()).forEach(stmt => {
        this.exec(stmt.trim() + ';');
      });
      // Save immediately
      this._save();
      return true;
    }
    return false;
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

  get ready() { return db !== null; }
};

// Init on first call
initLocal();

module.exports = database;
