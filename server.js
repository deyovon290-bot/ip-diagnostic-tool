const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const blog = require('./lib/blog');
const db = require('./lib/db');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Admin Auth Config ───
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'qqqq1111';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(16).toString('hex');

// Simple session store
const sessions = new Map();

// Session middleware
app.use((req, res, next) => {
  const token = req.query.token || req.cookies?.token || '';
  req.isAdmin = token && sessions.has(token) && sessions.get(token) > Date.now();
  next();
});

// Cookie parser (minimal, no dependency)
app.use((req, res, next) => {
  const raw = req.headers.cookie || '';
  req.cookies = {};
  raw.split(';').forEach(c => {
    const p = c.trim().indexOf('=');
    if (p > 0) req.cookies[c.trim().slice(0, p).trim()] = c.trim().slice(p + 1).trim();
  });
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ────────────────────────────────────────
// API Routes — IP Detection
// ────────────────────────────────────────

/**
 * GET /api/myip — 服务端检测的客户端 IP + 地理位置
 */
app.get('/api/myip', async (req, res) => {
  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || req.headers['x-real-ip']
    || req.socket.remoteAddress
    || 'unknown';

  try {
    const geoRes = await fetch('http://ip-api.com/json/' + clientIp + '?lang=zh-CN');
    const geo = await geoRes.json();

    res.json({
      success: true,
      ip: clientIp,
      country: geo.country || '',
      region: geo.regionName || '',
      city: geo.city || '',
      isp: geo.isp || '',
      org: geo.org || '',
      as: geo.as || '',
      lat: geo.lat,
      lon: geo.lon,
      timezone: geo.timezone || '',
      source: 'ip-api.com'
    });
  } catch (err) {
    res.json({
      success: true,
      ip: clientIp,
      country: '',
      region: '',
      city: '',
      isp: '',
      org: '',
      as: '',
      source: 'direct'
    });
  }
});

/**
 * GET /api/dns-servers — 检测当前系统的 DNS 服务器
 */
app.get('/api/dns-servers', (req, res) => {
  let dnsServers = [];
  try {
    const resolv = fs.readFileSync('/etc/resolv.conf', 'utf-8');
    dnsServers = resolv.split('\n')
      .filter(l => l.startsWith('nameserver'))
      .map(l => l.split(' ')[1])
      .filter(Boolean);
  } catch {}
  
  if (dnsServers.length === 0) {
    dnsServers = ['8.8.8.8', '1.1.1.1'];
  }
  
  res.json({ success: true, dnsServers });
});

/**
 * GET /api/dns-test — DNS 泄漏检测
 */
app.get('/api/dns-test', (req, res) => {
  const _dns = require('dns');
  const domain = req.query.domain || 'google.com';

  _dns.resolve(domain, (err, addresses) => {
    if (err) {
      return res.json({ success: false, error: err.message });
    }
    res.json({
      success: true,
      domain: domain,
      addresses: addresses
    });
  });
});

/**
 * GET /api/proxy-check — 代理/VPN 检测
 */
app.get('/api/proxy-check', async (req, res) => {
  const clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || req.socket.remoteAddress;

  try {
    const geoRes = await fetch('http://ip-api.com/json/' + clientIp);
    const geo = await geoRes.json();

    const isProxy = geo.proxy || geo.mobile || false;
    const isHosting = geo.hosting || false;

    res.json({
      success: true,
      ip: clientIp,
      isProxy: isProxy,
      isHosting: isHosting,
      isMobile: geo.mobile || false,
      isp: geo.isp || '',
      org: geo.org || ''
    });
  } catch {
    res.json({ success: false, ip: clientIp });
  }
});

// ────────────────────────────────────────
// Blog Routes
// ────────────────────────────────────────

app.get('/blog', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const tag = req.query.tag || null;
  const limit = 10;
  let posts = tag ? await blog.getByTag(tag) : await blog.getAll();
  const totalPages = Math.ceil(posts.length / limit);
  const paginated = posts.slice((page - 1) * limit, page * limit);
  const tags = await blog.getAllTags();
  const baseUrl = getBaseUrl(req);
  res.send(renderBlogList(paginated, { page, totalPages, tag, tags, baseUrl }));
});

app.get('/blog/sitemap.xml', async (req, res) => {
  const posts = await blog.getAll();
  const baseUrl = getBaseUrl(req);
  const now = new Date().toISOString().split('T')[0];
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  xml += '  <url><loc>' + baseUrl + '/blog</loc><lastmod>' + now + '</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>\n';
  posts.forEach(p => {
    const d = p.date ? new Date(p.date).toISOString().split('T')[0] : now;
    xml += '  <url><loc>' + baseUrl + '/blog/' + p.slug + '</loc><lastmod>' + d + '</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>\n';
  });
  xml += '</urlset>';
  res.header('Content-Type', 'application/xml; charset=utf-8').send(xml);
});

/**
 * External link redirect / tracker
 */
app.get('/go', (req, res) => {
  const to = req.query.to;
  if (!to) return res.status(400).send('Missing ?to= parameter');
  
  try {
    const url = new URL(decodeURIComponent(to));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return res.status(400).send('Invalid URL');
    }
    console.log('[OUT]', new Date().toISOString(), url.href);
    return res.redirect(302, url.href);
  } catch {
    return res.status(400).send('Invalid URL');
  }
});

app.get('/blog/:slug', async (req, res) => {
  const post = await blog.getBySlug(req.params.slug);
  if (!post) return res.status(404).send(render404());
  
  // Increment view count in background (don't wait)
  blog.incrementView(req.params.slug).catch(() => {});
  
  const rendered = blog.render(post);
  res.send(renderBlogPost(rendered, { baseUrl: getBaseUrl(req) }));
});

// ────────────────────────────────────────
// Admin Auth Routes
// ────────────────────────────────────────

app.post('/admin/login', (req, res) => {
  const { password } = req.body;
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).send(renderAdminLogin('密码错误'));
  }
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, Date.now() + 86400000); // 24h
  res.setHeader('Set-Cookie', 'token=' + token + '; Path=/; Max-Age=86400; HttpOnly');
  res.redirect('/admin?token=' + token);
});

app.get('/admin/logout', (req, res) => {
  const token = req.query.token || req.cookies?.token;
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', 'token=; Path=/; Max-Age=0');
  res.redirect('/admin/login');
});

app.get('/admin/login', (req, res) => {
  res.send(renderAdminLogin(''));
});

// ────────────────────────────────────────
// Admin Protected Routes
// ────────────────────────────────────────

function requireAdmin(req, res, next) {
  const token = req.query.token || req.cookies?.token;
  if (!token || !sessions.has(token) || sessions.get(token) < Date.now()) {
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'unauthorized' });
    return res.redirect('/admin/login');
  }
  req.adminToken = token;
  next();
}

app.get('/admin', requireAdmin, async (req, res) => {
  const posts = await blog.getAll();
  const totalViews = posts.reduce((s, p) => s + (p.view_count || 0), 0);
  const allTags = await blog.getAllTags();
  const token = req.adminToken || req.query.token || req.cookies?.token || '';
  res.send(renderAdminDashboard(posts, totalViews, allTags, token));
});

app.get('/admin/new', requireAdmin, (req, res) => res.send(renderAdminEditor(null, req.adminToken)));

app.get('/admin/edit/:slug', requireAdmin, async (req, res) => {
  const post = await blog.getBySlug(req.params.slug);
  if (!post) return res.status(404).send('Post not found');
  res.send(renderAdminEditor(post, req.adminToken));
});

app.post('/admin/save', requireAdmin, async (req, res) => {
  const { title, slug, content, excerpt, tags, author, date } = req.body;
  if (!title || !slug) return res.status(400).send('Title and slug required');
  
  const tagArr = tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : [];
  
  try {
    const finalSlug = await blog.saveToDb({
      title,
      slug,
      content,
      excerpt,
      tags: tagArr,
      author,
      date
    });
    res.redirect('/admin?token=' + (req.adminToken || ''));
  } catch (e) {
    console.error('[Admin] Save error:', e.message);
    res.status(500).send('保存失败: ' + e.message);
  }
});

app.post('/admin/delete/:slug', requireAdmin, async (req, res) => {
  try {
    await blog.deleteFromDb(req.params.slug);
    
    // Also try to delete file if it exists
    const fp = path.join(__dirname, 'content', 'blog', req.params.slug + '.md');
    if (fs.existsSync(fp)) {
      try { fs.unlinkSync(fp); } catch {}
    }
    
    res.redirect('/admin?token=' + (req.adminToken || ''));
  } catch (e) {
    res.status(500).send('删除失败: ' + e.message);
  }
});

// ─── Migration endpoint: import .md files into DB ───
app.post('/admin/migrate', requireAdmin, async (req, res) => {
  try {
    const filePosts = blog.getFromFiles();
    let imported = 0;
    for (const p of filePosts) {
      await blog.saveToDb({
        title: p.title,
        slug: p.slug,
        content: p.content,
        excerpt: p.excerpt,
        tags: p.tags,
        author: p.author,
        date: p.date
      });
      imported++;
    }
    res.send(`<html><body style="font-family:sans-serif;padding:2rem;text-align:center"><h1>✅ 迁移完成</h1><p>已导入 ${imported} 篇文章到数据库</p><a href="/admin?token=${req.adminToken || ''}">← 返回后台</a></body></html>`);
  } catch (e) {
    res.status(500).send('迁移失败: ' + e.message);
  }
});

// ────────────────────────────────────────
// Frontend — Main diagnostic tool page
// ────────────────────────────────────────

const TOOL_HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf-8');

app.get('/', (req, res) => {
  res.send(TOOL_HTML);
});

// Serve static files LAST (after explicit routes)
app.use(express.static('public'));

// ────────────────────────────────────────
// Helpers
// ────────────────────────────────────────

function getBaseUrl(req) {
  return req.protocol + '://' + req.get('host');
}

// ────────────────────────────────────────
// Renderers (blog + admin)
// ────────────────────────────────────────

const S = '*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;background:#f5f7fa;color:#1a1a2e;line-height:1.7}.container{max-width:960px;margin:0 auto;padding:0 1.5rem}.nav{background:#1a1a2e;color:#fff;padding:1rem 0;position:sticky;top:0;z-index:100}.nav-inner{display:flex;align-items:center;justify-content:space-between}.logo{font-weight:700;font-size:1.1rem;color:#fff;text-decoration:none}.nav-links a{color:rgba(255,255,255,.7);text-decoration:none;margin-left:1.5rem;font-size:.9rem}.nav-links a.active,.nav-links a:hover{color:#fff}.page-header{padding:2rem 0 1rem}.page-header h1{font-size:2rem}.tag-cloud{margin:1rem 0;display:flex;flex-wrap:wrap;gap:.5rem}.tag,.card-tag{display:inline-block;padding:.2rem .6rem;background:#e8ecf1;border-radius:4px;font-size:.8rem;color:#555;text-decoration:none}.blog-grid{display:grid;gap:1.5rem;margin:2rem 0}.blog-card{background:#fff;border-radius:10px;padding:1.5rem;box-shadow:0 2px 8px rgba(0,0,0,.06)}.card-title{font-size:1.3rem;margin:.5rem 0}.card-title a{color:#1a1a2e;text-decoration:none}.card-title a:hover{color:#4361ee}.card-meta{color:#888;font-size:.85rem}.card-excerpt{color:#555;margin:.5rem 0;font-size:.95rem}.card-readmore{color:#4361ee;text-decoration:none;font-weight:600}.pagination{display:flex;justify-content:center;gap:1rem;padding:2rem 0}.article-page{padding-top:2rem}.breadcrumb{font-size:.85rem;color:#888;margin-bottom:1rem}.breadcrumb a{color:#4361ee;text-decoration:none}.article-header{margin-bottom:2rem}.article-header h1{font-size:2rem}.article-tags{margin-bottom:.5rem}.article-meta{color:#888;font-size:.9rem}.article-content{font-size:1.05rem;line-height:1.9}.article-content h2{font-size:1.5rem;margin:2rem 0 1rem}.article-content h3{font-size:1.2rem;margin:1.5rem 0 .8rem}.article-content p{margin-bottom:1rem}.article-content ul,.article-content ol{margin:1rem 0 1rem 1.5rem}.article-content li{margin-bottom:.5rem}.article-content table{width:100%;border-collapse:collapse;margin:1.5rem 0}.article-content th,.article-content td{border:1px solid #ddd;padding:.6rem .8rem;text-align:left}.article-content th{background:#f0f2f5}.article-content code{background:#f0f2f5;padding:.15rem .4rem;border-radius:4px;font-size:.9em}.article-content pre{background:#1a1a2e;color:#fff;padding:1rem;border-radius:8px;overflow-x:auto}.article-content a{color:#4361ee}.article-content a.external-link::after{content:" ↗";font-size:.8em}.article-content a.external-link{color:#4361ee;border-bottom:1px dashed #ccc}.article-nav-bottom{margin-top:3rem;padding-top:1.5rem;border-top:1px solid #ddd}.article-nav-bottom{margin-top:3rem;padding-top:1.5rem;border-top:1px solid #ddd}.footer{text-align:center;padding:2rem 0;color:#888;font-size:.85rem;margin-top:3rem;border-top:1px solid #e0e0e0}@media(max-width:640px){.nav-inner{flex-direction:column;gap:.5rem}}';

const BLOG_I18N = '<script>var _l=localStorage.getItem("blogLang")||(navigator.language.startsWith("zh")?"zh-CN":"en");function setL(l){localStorage.setItem("blogLang",l);document.querySelectorAll(".lang-btn").forEach(function(b){b.classList.toggle("active",b.dataset.lang===l)});document.documentElement.lang=l==="en"?"en":"zh-CN"}setL(_l);</script>';

function renderBlogList(posts, o) {
  const { page, totalPages, tag, tags, baseUrl } = o;
  const t = tag ? '标签: ' + tag : '博客';

  const tc = tags.map(t => '<a href="/blog?tag=' + encodeURIComponent(t.name) + '" class="tag">' + t.name + ' (' + t.count + ')</a>').join('');
  const pc = posts.map(p => '<article class="blog-card"><div class="card-tags">' + (p.tags||[]).map(t => '<span class="card-tag">' + t + '</span>').join('') +
    '</div><h2 class="card-title"><a href="/blog/' + p.slug + '">' + p.title + '</a></h2>' +
    '<p class="card-meta">' + p.date + ' · ' + p.author + '</p>' +
    '<p class="card-excerpt">' + (p.excerpt||p.content.substring(0,150).replace(/[#*\n]/g,' ')) + '...</p>' +
    '<a href="/blog/' + p.slug + '" class="card-readmore">阅读全文 →</a></article>').join('');
  const pg = totalPages > 1 ? '<nav class="pagination">' + (page > 1 ? '<a href="/blog?page=' + (page-1) + (tag?'&tag='+encodeURIComponent(tag):'') + '">←</a>' : '') +
    '<span>' + page + '/' + totalPages + '</span>' + (page < totalPages ? '<a href="/blog?page=' + (page+1) + (tag?'&tag='+encodeURIComponent(tag):'') + '">→</a>' : '') + '</nav>' : '';
  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><meta name=viewport content="width=device-width,initial-scale=1">' +
    '<title>' + t + ' - IP/DNS 检测工具</title><meta name=description content="IP检测、DNS泄漏测试、隐私保护文章">' +
    '<link rel=canonical href="' + baseUrl + '/blog' + (tag?'?tag='+encodeURIComponent(tag):'') + '">' +
    '<meta property=og:title content="' + t + '"><meta property=og:description content="网络诊断与隐私保护相关内容">' +
    '<meta name=robots content="index,follow"><style>' + S + '</style></head><body>' +
    '<nav class=nav><div class="container nav-inner"><a class=logo href="/">🛡️ IP检测工具</a>' +
    '<div class=nav-links><a href="/">IP检测</a><a href="/blog" class=active>博客</a>' +
    '<span class="lang-btn active" data-lang=zh-CN onclick="setL(\'zh-CN\')">中文</span>' +
    '<span class="lang-btn" data-lang=en onclick="setL(\'en\')">EN</span>' +
    '</div></div></nav>' +
    '<main class="container blog-page"><header class=page-header><h1>📝 博客</h1><p>网络隐私与安全相关文章</p></header>' +
    (tag ? '<div class=tag-active>当前标签: <strong>' + tag + '</strong> <a href=/blog>清除</a></div>' : '') +
    '<div class=tag-cloud>' + tc + '</div><div class=blog-grid>' + pc + '</div>' + pg +
    '</main><footer class=footer><div class=container><p>IP/DNS 检测工具 · 保护你的网络隐私</p></div></footer>' + BLOG_I18N + '</body></html>';
}

function renderBlogPost(p, o) {
  const { baseUrl } = o;
  const th = (p.tags||[]).map(t => '<span class=tag>' + t + '</span>').join('');
  const sc = JSON.stringify({"@context":"https://schema.org","@type":"BlogPosting","headline":p.title,"description":p.excerpt,"datePublished":p.date,"author":{"@type":"Person","name":p.author},"mainEntityOfPage":{"@type":"WebPage","@id":baseUrl+'/blog/'+p.slug}});
  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><meta name=viewport content="width=device-width,initial-scale=1">' +
    '<title>' + p.title + ' - IP/DNS 检测工具</title><meta name=description content="' + p.excerpt + '">' +
    '<link rel=canonical href="' + baseUrl + '/blog/' + p.slug + '"><meta property=og:title content="' + p.title + '">' +
    '<meta property=og:description content="' + p.excerpt + '"><meta property=og:type content=article><meta name=robots content="index,follow">' +
    '<script type=application/ld+json>' + sc + '</script><style>' + S + '</style></head><body>' +
    '<nav class=nav><div class="container nav-inner"><a class=logo href="/">🛡️ IP检测工具</a>' +
    '<div class=nav-links><a href="/">IP检测</a><a href="/blog" class=active>博客</a>' +
    '<span class="lang-btn active" data-lang=zh-CN onclick="setL(\'zh-CN\')">中文</span>' +
    '<span class="lang-btn" data-lang=en onclick="setL(\'en\')">EN</span>' +
    '</div></div></nav>' +
    '<main class="container article-page"><div class=breadcrumb><a href="/">首页</a> / <a href=/blog>博客</a> / <span>' + p.title + '</span></div>' +
    '<article><header class=article-header><div class=article-tags>' + th + '</div><h1>' + p.title + '</h1>' +
    '<p class=article-meta>' + p.date + ' · ' + p.author + '</p></header><div class=article-content>' + p.html + '</div></article>' +
    '<nav class=article-nav-bottom><a href=/blog>← 返回博客列表</a></nav></main>' +
    '<footer class=footer><div class=container><p>IP/DNS 检测工具 · 保护你的网络隐私</p></div></footer>' + BLOG_I18N +
    '<script>' +
    'document.addEventListener("click",function(e){' +
    'var t=e.target.closest("a.external-link");' +
    'if(t&&t.href){' +
      'var url=t.getAttribute("data-href")||t.href;' +
      'if(typeof gtag==="function"){gtag("event","outbound_click",{link_url:url,link_text:t.innerText})}' +
      'console.log("[OUT]",url);' +
    '}})' +
    '</script></body></html>';
}

function render404() {
  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><title>404</title><style>' + S + '</style></head><body>' +
    '<div class=container style="text-align:center;padding:6rem 0"><h1>404</h1><p>页面未找到</p><a href=/blog>← 返回</a></div></body></html>';
}

// ─── Admin Login ───
function renderAdminLogin(error) {
  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><meta name=viewport content="width=device-width,initial-scale=1"><title>管理后台登录</title>' +
    '<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,sans-serif;background:#f0f2f5;display:flex;align-items:center;justify-content:center;min-height:100vh}.login-box{background:#fff;padding:2.5rem;border-radius:12px;box-shadow:0 2px 20px rgba(0,0,0,.08);width:100%;max-width:380px}h1{text-align:center;margin-bottom:1.5rem;font-size:1.4rem}label{display:block;margin-bottom:1rem;font-weight:600;font-size:.9rem}input{width:100%;padding:.7rem;border:1px solid #ddd;border-radius:8px;font-size:1rem}button{width:100%;padding:.7rem;background:#4361ee;color:#fff;border:none;border-radius:8px;font-size:1rem;cursor:pointer}.error{color:#e63946;text-align:center;margin-bottom:1rem;font-size:.9rem}</style></head><body><div class=login-box>' +
    '<h1>🔐 管理后台</h1>' +
    (error ? '<div class=error>' + error + '</div>' : '') +
    '<form method=POST action=/admin/login>' +
    '<label>密码<br><input type=password name=password placeholder="请输入密码"></label>' +
    '<button type=submit>登录</button>' +
    '</form></div></body></html>';
}

// ─── Admin Dashboard ───
const ADMINS = '*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,sans-serif;background:#f0f2f5;color:#333;min-height:100vh}.topbar{background:#1a1a2e;color:#fff;padding:.8rem 2rem;display:flex;justify-content:space-between;align-items:center}.topbar h2{font-size:1rem;font-weight:600}.topbar a{color:rgba(255,255,255,.7);text-decoration:none;font-size:.85rem;margin-left:1rem}.wrap{max-width:1100px;margin:0 auto;padding:1.5rem}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1rem;margin-bottom:2rem}.stat-card{background:#fff;border-radius:10px;padding:1.2rem;box-shadow:0 1px 6px rgba(0,0,0,.05)}.stat-num{font-size:1.8rem;font-weight:900;color:#4361ee}.stat-label{font-size:.8rem;color:#888;margin-top:.2rem}.card{background:#fff;border-radius:10px;padding:1.5rem;margin-bottom:1.5rem;box-shadow:0 1px 6px rgba(0,0,0,.04)}.card h3{margin-bottom:1rem;font-size:1rem}table{width:100%;border-collapse:collapse}th,td{padding:.6rem .8rem;text-align:left;border-bottom:1px solid #f0f0f0;font-size:.9rem}th{color:#888;font-weight:600;font-size:.8rem;text-transform:uppercase}a{color:#4361ee;text-decoration:none}button.btn{background:#4361ee;color:#fff;border:none;padding:.3rem .8rem;border-radius:4px;cursor:pointer;font-size:.8rem}.btn-del{color:#e63946;background:none;border:none;cursor:pointer;font-size:.8rem;text-decoration:underline}.btn-new{display:inline-block;padding:.4rem 1rem;background:#4361ee;color:#fff;border-radius:6px;font-size:.85rem;margin-bottom:1rem;text-decoration:none}.empty{color:#888;text-align:center;padding:2rem;font-size:.9rem}@media(max-width:640px){.stats{grid-template-columns:1fr 1fr}}';

function renderAdminDashboard(posts, totalViews, allTags, token) {
  const tok = token ? '?token=' + encodeURIComponent(token) : '';
  const rows = posts.map(p =>
    '<tr><td style=white-space:nowrap>' + p.date + '</td><td><a href=/blog/' + p.slug + ' target=_blank style=font-weight:600>' + p.title + '</a></td>' +
    '<td>' + (p.tags||[]).slice(0,3).join(', ') + '</td>' +
    '<td style=text-align:right>' +
      '<a href=/admin/edit/' + p.slug + tok + ' style=margin-right:.5rem>编辑</a>' +
      '<form method=POST action=/admin/delete/' + p.slug + tok + ' style=display:inline onsubmit="return confirm(\'确认删除？\')"><button class=btn-del type=submit>删除</button></form></td></tr>'
  ).join('');

  const tagCloud = allTags.map(t => '<span style="display:inline-block;padding:.15rem .5rem;background:#e8ecf1;border-radius:4px;font-size:.8rem;margin:.2rem">' + t.name + ' (' + t.count + ')</span>').join('');
  const totalWords = posts.reduce((s, p) => s + (p.content ? p.content.replace(/<[^>]+>/g,'').length : 0), 0);

  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><meta name=viewport content="width=device-width,initial-scale=1"><title>后台管理</title><style>' + ADMINS + '</style></head><body>' +
    '<div class=topbar><h2>🛡️ IP检测工具 · 管理后台</h2><div><a href=/ target=_blank>查看前台</a><a href=/admin/logout' + tok + '>退出</a></div></div>' +
    '<div class=wrap>' +
    '<div class=stats>' +
      '<div class=stat-card><div class=stat-num>' + posts.length + '</div><div class=stat-label>📝 文章总数</div></div>' +
      '<div class=stat-card><div class=stat-num>' + totalWords.toLocaleString() + '</div><div class=stat-label>📄 总字数</div></div>' +
      '<div class=stat-card><div class=stat-num>' + allTags.length + '</div><div class=stat-label>🏷️ 标签数</div></div>' +
      '<div class=stat-card><div class=stat-num>' + totalViews.toLocaleString() + '</div><div class=stat-label>👁️ 总阅读</div></div>' +
    '</div>' +
    '<div class=card><h3>📝 文章管理</h3><a href=/admin/new' + tok + ' class=btn-new>+ 写新文章</a>' +
      '<table><thead><tr><th>日期</th><th>标题</th><th>标签</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan=4 class=empty>暂无文章</td></tr>') +
      '</tbody></table></div>' +
    '<div class=card><h3>🏷️ 标签云</h3><div style=line-height:2>' + tagCloud + '</div></div>' +
    '<div class=card><h3>⚙️ 快速操作</h3>' +
      '<a href=/ target=_blank style="display:inline-block;margin-right:1rem">🌐 访问首页</a>' +
      '<a href=/blog target=_blank style="display:inline-block;margin-right:1rem">📖 查看博客</a>' +
      '<a href=/blog/sitemap.xml target=_blank style="display:inline-block">🗺️ Sitemap</a>' +
    '</div>' +
    '<div class=card style="border-left:4px solid #4361ee"><h3>📥 数据迁移</h3>' +
      '<p style="font-size:.85rem;color:#555;margin-bottom:.8rem">如果你此前通过后台保存的文章没有显示，或已有的 .md 文件未被同步，点击下方按钮将文件系统文章导入数据库。</p>' +
      '<form method=POST action=/admin/migrate' + tok + ' style=display:inline>' +
        '<button type=submit class=btn>🔄 从.md文件导入到数据库</button>' +
      '</form>' +
    '</div></div></body></html>';
}

// ─── Admin Editor ───
function renderAdminEditor(post, token) {
  const tok = token ? '?token=' + encodeURIComponent(token) : '';
  const title = post ? post.title : '';
  const slug = post ? post.slug : '';
  const content = post ? post.content : '';
  const excerpt = post ? post.excerpt : '';
  const tags = post ? (post.tags||[]).join(', ') : '';
  const author = post ? post.author : '';
  const date = post ? post.date : new Date().toISOString().split('T')[0];
  const esc = s => (s||'').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const isNew = post ? 0 : 1;
  return '<!DOCTYPE html><html lang=zh-CN><head><meta charset=UTF-8><meta name=viewport content="width=device-width,initial-scale=1"><title>' + (post?'编辑':'新建') + '文章</title>' +
    '<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,sans-serif;background:#f0f2f5;color:#333}.bar{background:#1a1a2e;color:#fff;padding:.6rem 2rem;display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem}.bar h2{font-size:1rem}.bar a{color:rgba(255,255,255,.7);text-decoration:none;font-size:.85rem}.wrap{max-width:1100px;margin:0 auto;padding:0 1rem}.field{margin-bottom:.8rem}.field label{display:block;font-size:.8rem;font-weight:600;color:#666;margin-bottom:.2rem}.field input,.field textarea{width:100%;padding:.5rem .7rem;border:1px solid #ddd;border-radius:6px;font-size:.9rem}.field input:focus,.field textarea:focus{border-color:#4361ee;outline:none}.row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:.8rem}.editor-wrap{display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-top:.5rem}.editor-pane textarea{width:100%;height:520px;font-family:monospace;font-size:.85rem;padding:.8rem;border:1px solid #ddd;border-radius:8px;resize:vertical}.editor-pane textarea:focus{border-color:#4361ee;outline:none}.preview-pane{background:#fff;border:1px solid #ddd;border-radius:8px;padding:1rem;overflow:auto;height:520px;font-size:.9rem;line-height:1.7}.preview-pane h2{font-size:1.2rem;margin:1rem 0 .5rem}.preview-pane h3{font-size:1rem;margin:.8rem 0 .4rem}.preview-pane p{margin-bottom:.5rem}.preview-pane ul,.preview-pane ol{padding-left:1.2rem;margin:.4rem 0}.preview-pane code{background:#f0f2f5;padding:.1rem .3rem;border-radius:3px}.preview-pane pre{background:#f5f7fa;padding:.8rem;border-radius:6px;overflow-x:auto}.toolbar{display:flex;gap:.3rem;margin-bottom:.5rem;flex-wrap:wrap;align-items:center}.toolbar button{padding:.25rem .6rem;border:1px solid #ddd;background:#fff;border-radius:4px;cursor:pointer;font-size:.8rem;color:#555}.toolbar button:hover{background:#f0f2f5}.btn-save{padding:.6rem 2rem;background:#4361ee;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:.9rem;font-weight:600}.btn-cancel{color:#888;text-decoration:none;font-size:.85rem;margin-left:.8rem}.draft-badge{display:none;padding:.15rem .5rem;border-radius:4px;font-size:.75rem;color:#856404;background:#fff3cd;margin-left:.5rem}.tag-input-wrap{display:flex;flex-wrap:wrap;gap:.3rem;padding:.3rem .5rem;border:1px solid #ddd;border-radius:6px;background:#fff;min-height:36px}.tag-item{display:inline-flex;align-items:center;gap:.3rem;padding:.1rem .5rem;background:#e8ecf1;border-radius:4px;font-size:.8rem}.tag-item button{background:none;border:none;cursor:pointer;color:#888;font-size:.8rem;padding:0;margin:0}.tag-input-wrap input{border:none;outline:none;flex:1;min-width:80px;font-size:.85rem}.excerpt-hint{font-size:.75rem;color:#888}.word-count{font-size:.75rem;color:#888;margin-left:auto}@media(max-width:768px){.editor-wrap{grid-template-columns:1fr}.row{grid-template-columns:1fr}}</style></head><body>' +
    '<div class=bar><h2>' + (post?'✏️ 编辑文章':'📝 写新文章') + '</h2><a href=/admin' + tok + '>← 返回后台</a></div>' +
    '<div class=wrap>' +
    '<form method=POST action=/admin/save' + tok + ' id=editorForm>' +
    '<div class=field><label>标题</label><input name=title id=fTitle value="' + esc(title) + '" required placeholder="文章标题"></div>' +
    '<div class=row>' +
      '<div class=field><label>Slug <span id=slugAuto style=font-weight:400;color:#888;cursor:pointer;text-decoration:underline;font-size:.8rem;margin-left:.3rem onclick=autoSlug()>↻ 自动生成</span></label><input name=slug id=fSlug value="' + esc(slug) + '" required placeholder=url-friendly></div>' +
      '<div class=field><label>日期</label><input name=date type=date id=fDate value="' + esc(date) + '"></div>' +
      '<div class=field><label>作者</label><input name=author id=fAuthor value="' + esc(author) + '" placeholder=Admin></div>' +
    '</div>' +
    '<div class=field><label>标签 <span class=excerpt-hint>输入后回车</span></label>' +
      '<div class=tag-input-wrap id=tagWrap><input id=fTagInput placeholder="输入标签后回车"></div>' +
      '<input type=hidden name=tags id=fTags value="' + esc(tags) + '">' +
    '</div>' +
    '<div class=field><label>摘要 <span class=excerpt-hint>用于 Meta Description</span></label><input name=excerpt id=fExcerpt value="' + esc(excerpt) + '" placeholder="文章摘要（留空自动截取开头）"></div>' +
    '<div class=field style=margin-top:.5rem><label>文章内容 <span class=excerpt-hint>左侧 Markdown，右侧实时预览</span></label>' +
      '<div class=toolbar>' +
        '<button type=button onclick=wrap("**","**")><b>B</b></button>' +
        '<button type=button onclick=wrap("*","*")><i>I</i></button>' +
        '<button type=button onclick=wrap("## ","")>H2</button>' +
        '<button type=button onclick=wrap("### ","")>H3</button>' +
        '<button type=button onclick=wrap("[","](url)")>🔗</button>' +
        '<button type=button onclick=wrap("- ","")>•</button>' +
        '<button type=button onclick=wrap("1. ","")>1.</button>' +
        '<button type=button onclick=wrap("> ","")>▍</button>' +
        '<button type=button onclick=wrap("\`\`\`\n","\n\`\`\`")>⟨/⟩</button>' +
        '<span class=word-count id=wordCount>0 字</span>' +
      '</div>' +
      '<div class=editor-wrap>' +
        '<div class=editor-pane><textarea name=content id=fContent placeholder="在此输入 Markdown...">' + esc(content) + '</textarea></div>' +
        '<div class=preview-pane id=preview><div style=color:#888;padding:2rem;text-align:center>💡 实时预览</div></div>' +
      '</div>' +
    '</div>' +
    '<div style=margin-top:1rem;display:flex;align-items:center;gap:.5rem>' +
      '<button type=submit class=btn-save>💾 保存</button>' +
      '<a href=/admin' + tok + ' class=btn-cancel>取消</a>' +
      '<span class=draft-badge id=draftBadge>📝 草稿已保存</span>' +
    '</div></form></div>' +
    '<script>' +
    'var ta=$("fContent"),prev=$("preview"),titleInp=$("fTitle"),slugInp=$("fSlug");' +
    'var excerptInp=$("fExcerpt"),isNew=' + isNew + ';' +
    'function $(id){return document.getElementById(id)}' +
    'titleInp.addEventListener("input",function(){if(isNew){autoSlug()}});' +
    'function autoSlug(){var v=titleInp.value.toLowerCase().replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");if(v)slugInp.value=v}' +
    'function updatePreview(){' +
      'var md=ta.value;' +
      'if(!md.trim()){prev.innerHTML="<div style=color:#888;padding:2rem;text-align:center>💡 实时预览</div>";return}' +
      'var h=md.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")' +
        '.replace(/^### (.+)$/gm,"<h3>$1</h3>")' +
        '.replace(/^## (.+)$/gm,"<h2>$1</h2>")' +
        '.replace(/^# (.+)$/gm,"<h1>$1</h1>")' +
        '.replace(/\*\*(.+?)\*\*/g,"<b>$1</b>")' +
        '.replace(/\*(.+?)\*/g,"<i>$1</i>")' +
        '.replace(/\[([^\]]+)\]\(([^)]+)\)/g,"<a href=$2 target=_blank rel=nofollow>$1 ↗</a>")' +
        '.replace(/^\* (.+)$/gm,"<li>$1</li>")' +
        '.replace(/^- (.+)$/gm,"<li>$1</li>")' +
        '.replace(/^(\d+)\. (.+)$/gm,"<li>$2</li>")' +
        '.replace(/((?:<li>.*<\/li>\n?)+)/g,"<ul>$1</ul>")' +
        '.replace(/\`\`\`([\s\S]*?)\`\`\`/g,"<pre><code>$1</code></pre>")' +
        '.replace(/\`([^\`]+)\`/g,"<code>$1</code>")' +
        '.replace(/^> (.+)$/gm,"<blockquote>$1</blockquote>")' +
        '.replace(/^---+$/gm,"<hr>")' +
        '.replace(/^(?!<[houbpl]|<\/|\s*$)(.+)$/gm,"<p>$1</p>");' +
      'prev.innerHTML=h;' +
      'var t=md.replace(/[#*\[\]()<>\-\\`>|]/g," ").trim();' +
      '$("wordCount").textContent=(t?t.split(/\s+/).length:0)+" 字";' +
    '}' +
    'ta.addEventListener("input",updatePreview);' +
    'function wrap(b,a){var s=ta.selectionStart,e=ta.selectionEnd;' +
      'var t=ta.value.substring(s,e)||"文字";' +
      'ta.value=ta.value.substring(0,s)+b+t+a+ta.value.substring(e);' +
      'ta.focus();ta.selectionStart=s+b.length;ta.selectionEnd=s+b.length+t.length;updatePreview()}' +
    'var tagInput=$("fTagInput"),tagHidden=$("fTags");' +
    'var tags=' + JSON.stringify(post ? post.tags||[] : []) + ';' +
    'function renderTags(){document.querySelectorAll(".tag-item").forEach(function(e){e.remove()});' +
      'tags.forEach(function(t,i){var el=document.createElement("span");el.className="tag-item";' +
      'el.innerHTML=t+" <button type=button onclick=rmTag("+i+")>×</button>";' +
      'tagWrap.insertBefore(el,tagInput)});tagHidden.value=tags.join(", ")}' +
    'function rmTag(i){tags.splice(i,1);renderTags()}' +
    'tagInput.addEventListener("keydown",function(e){' +
      'if(e.key==="Enter"||e.key===","){e.preventDefault();var v=tagInput.value.trim();if(v&&!tags.includes(v)){tags.push(v);renderTags()}tagInput.value=""}' +
      'if(e.key==="Backspace"&&!tagInput.value&&tags.length){tags.pop();renderTags()}});' +
    'renderTags();' +
    'var draftKey="blog_draft_"+slugInp.value;' +
    'setInterval(function(){' +
      'localStorage.setItem(draftKey,JSON.stringify({title:titleInp.value,slug:slugInp.value,content:ta.value,' +
      'excerpt:excerptInp.value,tags:tags,date:$("fDate").value,author:$("fAuthor").value}));' +
      '$("draftBadge").style.display="inline-block";setTimeout(function(){$("draftBadge").style.display="none"},2000)' +
    '},30000);updatePreview()' +
    '</script></body></html>';
}

// ────────────────────────────────────────
// Start
// ────────────────────────────────────────

module.exports = app;

// Only listen when run directly (not imported by Vercel)
if (require.main === module || !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log('🚀 IP Diagnostic Tool + Blog');
    console.log('   首页: http://localhost:' + PORT);
    console.log('   博客: http://localhost:' + PORT + '/blog');
    console.log('   管理: http://localhost:' + PORT + '/admin\n');
  });
}
