/**
 * lib/blog.js — Blog engine (Markdown-based, SEO optimized)
 *
 * Blog posts are stored as Markdown files in content/blog/
 * Each file has YAML front matter for metadata.
 *
 * Example post:
 *   ---
 *   title: "My Post Title"
 *   slug: my-post-title
 *   date: 2026-05-28
 *   tags: [SEO, Privacy]
 *   excerpt: "Short description for meta/schema"
 *   author: "Admin"
 *   ---
 *   Content here...
 */

const fs = require('fs');
const path = require('path');
const marked = require('marked');

// Configure marked to externalize links
const renderer = new marked.Renderer();
renderer.link = function({ href, title, text }) {
  const isExternal = href.startsWith('http') && !href.includes(location?.hostname || '');
  // We don't have location here, so check based on relative vs absolute
  const isInternal = href.startsWith('/') || href.startsWith('#') || !href.startsWith('http');
  if (!isInternal) {
    // External link: use /go redirect, nofollow, new tab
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
  // Simple front matter parser
  matter = function(src) {
    const match = src.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) return { data: {}, content: src };
    const data = {};
    match[1].split('\n').forEach(line => {
      const sep = line.indexOf(':');
      if (sep > 0) {
        const key = line.slice(0, sep).trim();
        let val = line.slice(sep + 1).trim();
        // Parse arrays like [tag1, tag2]
        if (val.startsWith('[') && val.endsWith(']')) {
          try { val = JSON.parse(val); } catch {}
        }
        data[key] = val;
      }
    });
    return { data, content: match[2] };
  };
}

const blog = {
  /**
   * Get all posts, sorted by date DESC
   */
  getAll() {
    if (!fs.existsSync(BLOG_DIR)) return [];
    const files = fs.readdirSync(BLOG_DIR)
      .filter(f => f.endsWith('.md'))
      .sort()
      .reverse(); // newest first by filename (date-prefixed)

    return files.map(f => {
      const raw = fs.readFileSync(path.join(BLOG_DIR, f), 'utf-8');
      const parsed = matter(raw);
      const slug = parsed.data.slug || f.replace('.md', '');

      return {
        slug,
        title: parsed.data.title || 'Untitled',
        date: parsed.data.date || '',
        tags: Array.isArray(parsed.data.tags) ? parsed.data.tags : [],
        excerpt: parsed.data.excerpt || '',
        author: parsed.data.author || 'Admin',
        content: parsed.content,
        // For listing (no full HTML rendering to save memory)
        html: null
      };
    });
  },

  /**
   * Get single post by slug
   */
  getBySlug(slug) {
    const all = this.getAll();
    return all.find(p => p.slug === slug) || null;
  },

  /**
   * Get rendered HTML for a post
   */
  render(post) {
    if (!post) return null;
    return {
      ...post,
      html: marked.parse(post.content)
    };
  },

  /**
   * Get tags with counts
   */
  getAllTags() {
    const all = this.getAll();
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
  getByTag(tag) {
    return this.getAll().filter(p => (p.tags || []).includes(tag));
  }
};

module.exports = blog;
