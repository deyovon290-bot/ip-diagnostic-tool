-- Database schema for IP Diagnostic Tool + Blog
-- Compatible with Cloudflare D1 (SQLite-based)

CREATE TABLE IF NOT EXISTS blog_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    excerpt TEXT DEFAULT '',
    tags TEXT DEFAULT '[]',   -- JSON array: ["tag1", "tag2"]
    author TEXT DEFAULT 'Admin',
    status TEXT DEFAULT 'published',  -- published, draft
    view_count INTEGER DEFAULT 0,
    published_at TEXT,         -- ISO date string
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_blog_slug ON blog_posts(slug);
CREATE INDEX IF NOT EXISTS idx_blog_status ON blog_posts(status);
CREATE INDEX IF NOT EXISTS idx_blog_date ON blog_posts(published_at);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS page_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page TEXT NOT NULL DEFAULT '/',
    ip TEXT DEFAULT '',
    referrer TEXT DEFAULT '',
    user_agent TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
);

-- Default settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('site_name', 'IP检测工具');
INSERT OR IGNORE INTO settings (key, value) VALUES ('site_desc', '在线IP检测、DNS泄漏测试、WebRTC检测');
