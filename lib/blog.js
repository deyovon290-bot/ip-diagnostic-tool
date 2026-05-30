/**
 * lib/blog.js — Blog engine (Markdown-based + Database-backed)
 *
 * Blog posts are stored:
 *   - In content/blog/*.md files initially (bundled with deploy)
 *   - In database (Vercel Postgres / SQLite) for admin CRUD
 *
 * Reads merge both sources so existing .md files + DB-created posts all appear.
 */

const fs = require('fs');
const path = require('path');
const marked = require('marked');
const db = require('./db');

// Configure marked to externalize links
const renderer = new marked.Renderer();
renderer.link = function({ href, title, text }) {
  const isInternal = href.startsWith('/') || href.startsWith('#') || !href.startsWith('http');
  if (!isInternal) {
    const escapedHref = encodeURIComponent(href);
    const titleAttr = title ? ' title="' + title.replace(/"/g, '&quot;') + '"' : '';
    return '<a href="/go?to=' + escapedHref + '"' + titleAttr + ' target="_blank" rel="nofollow noopener" class="external-link" data-href="' + escapedHref + '">' + text + ' ↗</a>';
  }
  const titleAttr = title ? ' title="' + title.replace(/"/g, '&quot;') + '"' : '';
  return '<a href="' + href + '"' + titleAttr + '>' + text + '</a>';
};

marked.setOptions({ renderer });

const BLOG_DIR = path.join(__dirname, '..', 'content', 'blog');

// Try to load gray-matter, fallback to simple parser
let matter;
try {
  matter = require('gray-matter');
} catch {
  matter = function(src) {
    const match = src.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) return { data: {}, content: src };
    const data = {};
    match[1].split('\n').forEach(line => {
      const sep = line.indexOf(':');
      if (sep > 0) {
        const key = line.slice(0, sep).trim();
        let val = line.slice(sep + 1).trim();
        if (val.startsWith('[') && val.endsWith(']')) {
          try { val = JSON.parse(val); } catch {}
        }
        if (typeof val === 'string') {
          if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        }
        data[key] = val;
      }
    });
    return { data, content: match[2] };
  };
}

const blog = {
  /**
   * Get all posts from .md files (static, bundled with deployment)
   */
  getFromFiles() {
    if (!fs.existsSync(BLOG_DIR)) return [];
    const files = fs.readdirSync(BLOG_DIR)
      .filter(f => f.endsWith('.md'))
      .sort()
      .reverse();

    return files.map(f => {
      const raw = fs.readFileSync(path.join(BLOG_DIR, f), 'utf-8');
      const parsed = matter(raw);
      const slug = parsed.data.slug || f.replace('.md', '');
      return {
        source: 'file',
        slug,
        title: parsed.data.title || 'Untitled',
        date: parsed.data.date || '',
        tags: Array.isArray(parsed.data.tags) ? parsed.data.tags : [],
        excerpt: parsed.data.excerpt || '',
        author: parsed.data.author || 'Admin',
        content: parsed.content,
        html: null
      };
    });
  },

  /**
   * Get all posts from database
   */
  async getFromDb() {
    try {
      const rows = await db.query(
        "SELECT slug, title, content, excerpt, tags, author, status, published_at, view_count, created_at, updated_at FROM blog_posts WHERE status='published' ORDER BY published_at DESC"
      );
      return rows.map(r => ({
        source: 'db',
        slug: r.slug,
        title: r.title,
        date: (r.published_at || r.created_at || '').split('T')[0],
        tags: typeof r.tags === 'string' ? (() => { try { return JSON.parse(r.tags); } catch { return []; } })() : (r.tags || []),
        excerpt: r.excerpt || '',
        author: r.author || 'Admin',
        content: r.content,
        html: null,
        view_count: r.view_count || 0
      }));
    } catch (e) {
      console.error('[Blog] getFromDb error:', e.message);
      return [];
    }
  },

  /**
   * Get ALL posts (files + DB), merged by slug (DB wins if conflict)
   */
  async getAll() {
    const filePosts = this.getFromFiles();
    let dbPosts = [];
    try { dbPosts = await this.getFromDb(); } catch {}

    // Build map: DB slugs override file slugs
    const postMap = {};
    filePosts.forEach(p => { postMap[p.slug] = p; });
    dbPosts.forEach(p => { postMap[p.slug] = p; });

    // Sort by date DESC, DB posts with no date go first
    return Object.values(postMap).sort((a, b) => {
      if (a.date && b.date) return b.date.localeCompare(a.date);
      if (a.date) return -1;
      if (b.date) return 1;
      return 0;
    });
  },

  /**
   * Get single post by slug (from either file or DB)
   */
  async getBySlug(slug) {
    // Try DB first
    try {
      const row = await db.get(
        `SELECT slug, title, content, excerpt, tags, author, status, published_at, view_count FROM blog_posts WHERE slug=? AND status='published'`,
        [slug]
      );
      if (row) {
        return {
          source: 'db',
          slug: row.slug,
          title: row.title,
          date: (row.published_at || '').split('T')[0],
          tags: typeof row.tags === 'string' ? (() => { try { return JSON.parse(row.tags); } catch { return []; } })() : (row.tags || []),
          excerpt: row.excerpt || '',
          author: row.author || 'Admin',
          content: row.content,
          html: null,
          view_count: row.view_count || 0
        };
      }
    } catch {}

    // Fallback to file
    const all = this.getFromFiles();
    return all.find(p => p.slug === slug) || null;
  },

  /**
   * Render post HTML from markdown
   */
  render(post) {
    if (!post) return null;
    return {
      ...post,
      html: marked.parse(post.content)
    };
  },

  /**
   * Get tags with counts (from all sources)
   */
  async getAllTags() {
    const all = await this.getAll();
    const tagMap = {};
    all.forEach(p => {
      (p.tags || []).forEach(t => {
        tagMap[t] = (tagMap[t] || 0) + 1;
      });
    });
    return Object.entries(tagMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  },

  /**
   * Get posts by tag
   */
  async getByTag(tag) {
    const all = await this.getAll();
    return all.filter(p => (p.tags || []).includes(tag));
  },

  /**
   * Save a post to database (insert or update)
   */
  async saveToDb({ title, slug, content, excerpt, tags, author, date }) {
    const tagJson = JSON.stringify(tags || []);
    const pubDate = date || new Date().toISOString().split('T')[0];
    const finalSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');

    // Check if exists
    const existing = await db.get('SELECT id FROM blog_posts WHERE slug=?', [finalSlug]);

    if (existing) {
      await db.run(
        `UPDATE blog_posts SET title=?, content=?, excerpt=?, tags=?, author=?, published_at=?, updated_at=NOW() WHERE slug=?`,
        [title, content, excerpt || '', tagJson, author || 'Admin', pubDate, finalSlug]
      );
    } else {
      await db.run(
        `INSERT INTO blog_posts (slug, title, content, excerpt, tags, author, status, published_at) VALUES (?, ?, ?, ?, ?, ?, 'published', ?)`,
        [finalSlug, title, content, excerpt || '', tagJson, author || 'Admin', pubDate]
      );
    }

    return finalSlug;
  },

  /**
   * Delete a post from database
   */
  async deleteFromDb(slug) {
    await db.run('DELETE FROM blog_posts WHERE slug=?', [slug]);
  },

  /**
   * Increment view count
   */
  async incrementView(slug) {
    try {
      await db.run('UPDATE blog_posts SET view_count = COALESCE(view_count, 0) + 1 WHERE slug=?', [slug]);
    } catch {}
  }
};

module.exports = blog;
