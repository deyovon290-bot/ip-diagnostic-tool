# IP/DNS/Network Diagnostic Tool — 开发文档

## 项目概述

仿 whoer.net 的全中文网络诊断工具，附带 SEO/GEO 优化的博客系统。

## 技术栈

Node.js + Express + Markdown 博客 + 原生前端

## 项目结构

```
/media/admin1/GPT/IPO/
├── server.js            # Express 服务端（API + 博客 + 静态文件）
├── lib/blog.js          # 博客引擎
├── public/index.html    # 主工具页面（IP/DNS/WebRTC/指纹）
├── content/blog/        # 📝 Markdown 文章（4篇）
└── dev-doc.md           # 本文档
```

## 已完成功能

### ✅ 博客系统
- SSR 渲染，SEO 友好
- BlogPosting Schema.org 结构化数据
- Sitemap 自动生成（/blog/sitemap.xml）
- 标签云 + 标签筛选
- 分页
- 管理后台 CRUD（/admin）
- 4 篇已发布文章

### ✅ IP 检测 API
- `GET /api/myip` — 公网 IP + 地理位置 + ISP（调用 ip-api.com）
- `GET /api/dns-test?domain=xxx` — DNS 解析测试
- `GET /api/proxy-check` — 代理/VPN 特征检测

### ✅ 前端工具页面
- 4 个功能标签：IP 检测 / DNS 泄漏 / WebRTC / 浏览器指纹
- WebRTC ICE candidate 检测
- Canvas 指纹
- WebGL 渲染器检测
- 一键复制结果

### ✅ 已发布文章
1. 什么是 IP 泄漏？你的 VPN 可能没有保护你
2. DNS 泄漏测试完全指南
3. WebRTC 泄漏检测：你的真实 IP 正在被暴露吗？
4. VPN 检测与反检测：网站如何识别你的 VPN？

## 待开发

- [ ] 端口扫描功能
- [ ] 速度测试
- [ ] 地图可视化
- [ ] 多语言支持
- [ ] 文章阅读量统计
- [ ] SEO/GEO 深度优化

## 启动

```bash
cd /media/admin1/GPT/IPO && npm install && node server.js
# http://localhost:3000
```

---

## 数据库

### 本地开发
SQLite (sql.js WASM)，数据存储在 `data/app.db`

```bash
node scripts/seed.js   # 导入现有文章到数据库
```

### 生产 (Cloudflare D1)
项目配置了 `wrangler.toml`，部署前需：

1. 创建 D1 数据库：
```bash
npx wrangler d1 create ip-diagnostic-db
```

2. 更新 `wrangler.toml` 中的 `database_id`

3. 初始化表结构：
```bash
npx wrangler d1 execute ip-diagnostic-db --file=lib/schema.sql
```

4. 部署：
```bash
npx wrangler deploy
```

### 数据库表
| 表名 | 说明 |
|------|------|
| `blog_posts` | 博客文章 |
| `settings` | 键值配置 |
| `page_views` | 页面访问记录 |
