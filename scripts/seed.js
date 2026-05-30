/**
 * scripts/seed.js — Import Markdown blog posts into the database
 *
 * Usage: node scripts/seed.js
 *
 * This imports all .md files from content/blog/ into the database.
 * Works with both local SQLite and Vercel Postgres.
 */

const path = require('path');
const fs = require('fs');
const blog = require('../lib/blog');
const db = require('../lib/db');

async function seed() {
  const BLOG_DIR = path.join(__dirname, '..', 'content', 'blog');

  if (!fs.existsSync(BLOG_DIR)) {
    console.log('❌ Blog directory not found:', BLOG_DIR);
    process.exit(1);
  }

  // Initialize schema
  console.log('📦 Initializing database schema...');
  await db.initSchema();

  const files = fs.readdirSync(BLOG_DIR)
    .filter(f => f.endsWith('.md'))
    .sort();

  console.log(`📖 Found ${files.length} blog posts to import...`);

  let imported = 0;
  let updated = 0;
  let skipped = 0;

  for (const file of files) {
    const raw = fs.readFileSync(path.join(BLOG_DIR, file), 'utf-8');
    
    // Parse front matter manually
    let matter;
    try { matter = require('gray-matter'); } catch {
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

    const parsed = matter(raw);
    const { title, slug, date, tags, excerpt, author } = parsed.data;
    const content = parsed.content;
    const finalSlug = slug || file.replace('.md', '');

    // Check if exists
    const existing = await db.get('SELECT id FROM blog_posts WHERE slug = ?', [finalSlug]);

    if (existing) {
      // Update
      await db.run(
        `UPDATE blog_posts SET title=?, content=?, excerpt=?, tags=?, author=?, published_at=?, updated_at=NOW() WHERE slug=?`,
        [title || 'Untitled', content, excerpt || '', JSON.stringify(tags || []), author || 'Admin', date || null, finalSlug]
      );
      updated++;
      process.stdout.write('📝');
    } else {
      // Insert
      await db.run(
        `INSERT INTO blog_posts (slug, title, content, excerpt, tags, author, status, published_at) VALUES (?, ?, ?, ?, ?, ?, 'published', ?)`,
        [finalSlug, title || 'Untitled', content, excerpt || '', JSON.stringify(tags || []), author || 'Admin', date || null]
      );
      imported++;
      process.stdout.write('✅');
    }
  }

  console.log('\n');
  
  const countResult = await db.query('SELECT COUNT(*) as c FROM blog_posts');
  const total = countResult[0]?.c || 0;
  
  console.log(`✅ Imported: ${imported} new, ${updated} updated`);
  console.log(`📊 Total posts in DB: ${total}`);
}

seed().catch(err => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
