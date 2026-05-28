/**
 * scripts/seed.js — Import Markdown blog posts into the database
 *
 * Usage: node scripts/seed.js
 */

const path = require('path');
const fs = require('fs');
const db = require('../lib/db');

// Initialize schema
console.log('📦 Initializing database schema...');
db.initSchema();

const BLOG_DIR = path.join(__dirname, '..', 'content', 'blog');

// Simple front matter parser
function parseFrontMatter(src) {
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
      // Remove quotes
      if (typeof val === 'string') {
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
      }
      data[key] = val;
    }
  });

  return { data, content: match[2] };
}

async function seed() {
  if (!fs.existsSync(BLOG_DIR)) {
    console.log('❌ Blog directory not found:', BLOG_DIR);
    process.exit(1);
  }

  const files = fs.readdirSync(BLOG_DIR)
    .filter(f => f.endsWith('.md'))
    .sort();

  console.log(`📖 Found ${files.length} blog posts to import...`);

  let imported = 0;
  let skipped = 0;

  for (const file of files) {
    const raw = fs.readFileSync(path.join(BLOG_DIR, file), 'utf-8');
    const parsed = parseFrontMatter(raw);
    const { title, slug, date, tags, excerpt, author } = parsed.data;
    const content = parsed.content;
    const finalSlug = slug || file.replace('.md', '');

    // Check if exists
    const existing = db.get('SELECT id FROM blog_posts WHERE slug = ?', [finalSlug]);
    if (existing) {
      // Update
      db.run(
        `UPDATE blog_posts SET title=?, content=?, excerpt=?, tags=?, author=?, published_at=?, updated_at=datetime('now')
         WHERE slug=?`,
        [title || 'Untitled', content, excerpt || '', JSON.stringify(tags || []), author || 'Admin', date || null, finalSlug]
      );
      skipped++;
      process.stdout.write('📝');
    } else {
      // Insert
      db.run(
        `INSERT INTO blog_posts (slug, title, content, excerpt, tags, author, status, published_at)
         VALUES (?, ?, ?, ?, ?, ?, 'published', ?)`,
        [finalSlug, title || 'Untitled', content, excerpt || '', JSON.stringify(tags || []), author || 'Admin', date || null]
      );
      imported++;
      process.stdout.write('✅');
    }
  }

  console.log('\n');
  console.log(`✅ Imported: ${imported} new, ${skipped} updated`);
  console.log(`📊 Total posts in DB: ${db.query('SELECT COUNT(*) as c FROM blog_posts')[0].c}`);
}

seed().catch(err => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
