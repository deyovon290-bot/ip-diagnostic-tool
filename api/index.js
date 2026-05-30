/**
 * api/index.js — Vercel Serverless entry point
 * Exports the Express app for Vercel
 * Also initializes DB schema on cold start
 */

const app = require('../server');
const db = require('../lib/db');

// Initialize schema on cold start (non-blocking)
db.initSchema().catch(err => {
  console.error('[api] Schema init warning:', err.message);
});

module.exports = app;
