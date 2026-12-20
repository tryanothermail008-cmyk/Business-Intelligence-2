'use strict';
/**
 * Decision Layer - server entry point (Phases 1-3).
 * Express app: security headers, sessions, API routes, static frontend.
 */
require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const { getDb } = require('./db');
const { loadSession } = require('./auth');

const app = express();
// Avoid colliding with the container reverse proxy (NGINX_PORT / 8080 in dev).
const rawPort = process.env.PORT;
const collidesWithProxy = rawPort && (
  rawPort === process.env.NGINX_PORT ||
  (rawPort === '8080' && process.env.NODE_ENV !== 'production')
);
const resolvedPort = (rawPort && !collidesWithProxy)
  ? rawPort
  : (process.env.DEFAULT_APP_PORT || '3000');
const PORT = parseInt(resolvedPort, 10);

// Behind the preview proxy: trust first hop so req.secure + cookies work on HTTPS
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      objectSrc: ["'none'"],
      frameAncestors: ["*"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  frameguard: false,
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(loadSession);

// CSRF defence: state-changing API requests must come from our own origin
// (behind a reverse proxy, compare against Host, X-Forwarded-Host, APP_URL,
// and the browser-enforced Sec-Fetch-Site header) in addition to SameSite cookies.
function getEnvAllowedHosts() {
  const hosts = new Set();
  if (process.env.APP_URL) {
    try { hosts.add(new URL(process.env.APP_URL).host.toLowerCase()); } catch (e) { /* ignore */ }
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      try { hosts.add(new URL(trimmed).host.toLowerCase()); }
      catch (e) { hosts.add(trimmed.toLowerCase()); }
    }
  }
  return hosts;
}
const envAllowedHosts = getEnvAllowedHosts();

app.use((req, res, next) => {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method) && req.path.startsWith('/api/')) {
    const origin = req.headers.origin || req.headers.referer;
    if (origin && process.env.ALLOW_CROSS_ORIGIN !== 'true') {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const allowed = new Set(envAllowedHosts);
        if (req.headers.host) allowed.add(String(req.headers.host).trim().toLowerCase());
        const fwdHost = req.headers['x-forwarded-host'];
        if (fwdHost) {
          const first = String(fwdHost).split(',')[0].trim().toLowerCase();
          if (first) allowed.add(first);
        }
        const sameOriginFetch = req.headers['sec-fetch-site'] === 'same-origin';
        if (!allowed.has(originHost) && !sameOriginFetch) {
          return res.status(403).json({ error: 'Request blocked (origin mismatch).' });
        }
      } catch (e) {
        return res.status(403).json({ error: 'Request blocked (origin mismatch).' });
      }
    }
  }
  next();
});

// Public health probe for uptime checks: no auth, no secrets, no data.
function healthHandler(req, res) {
  let seeded = false;
  try {
    seeded = !!getDb().prepare('SELECT id FROM companies WHERE slug = ?').get('aurora-demo');
  } catch (e) { /* db not ready */ }
  res.json({ ok: true, app: 'decision-layer', phase: 7, seeded, node: process.version });
}
app.get('/api/health', healthHandler);
app.get('/api/v1/health', healthHandler);
app.use('/api/public', require('./routes/public'));
app.use('/api/v1/public', require('./routes/public'));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/datasets', require('./routes/datasets'));
app.use('/api/dashboards', require('./routes/dashboards'));
app.use('/api/findings', require('./routes/findings'));
app.use('/api/actions', require('./routes/actions'));
app.use('/api/ledger', require('./routes/ledger'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/forecast', require('./routes/forecast'));
app.use('/api/alerts', require('./routes/alerts'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/screening', require('./routes/screening'));
app.use('/api/cases', require('./routes/cases'));

// Versioned API alias (/api/v1/*) mounted before /api catch-all router.
const v1 = express.Router();
v1.use('/auth', require('./routes/auth'));
v1.use('/datasets', require('./routes/datasets'));
v1.use('/dashboards', require('./routes/dashboards'));
v1.use('/findings', require('./routes/findings'));
v1.use('/actions', require('./routes/actions'));
v1.use('/ledger', require('./routes/ledger'));
v1.use('/reports', require('./routes/reports'));
v1.use('/admin', require('./routes/admin'));
v1.use('/chat', require('./routes/chat'));
v1.use('/forecast', require('./routes/forecast'));
v1.use('/alerts', require('./routes/alerts'));
v1.use('/schedules', require('./routes/schedules'));
v1.use('/screening', require('./routes/screening'));
v1.use('/cases', require('./routes/cases'));
v1.use('/', require('./routes/misc'));
app.use('/api/v1', v1);

app.use('/api', require('./routes/misc'));

app.use(express.static(path.join(__dirname, '..', 'public'), {
  index: 'index.html',
  etag: false,
  lastModified: false,
  setHeaders(res, filePath) {
    if (/\.(html|css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
}));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found.' });
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Something went wrong on our side. Your data was not changed.' });
});

function start() {
  const db = getDb(); // run migrations
  const seeded = db.prepare('SELECT id FROM companies WHERE slug = ?').get('aurora-demo');
  if (!seeded) {
    console.log('[startup] empty database — seeding sample data…');
    require('./seed');
  }
  const { startScheduler } = require('./scheduler');
  startScheduler(); // Phase 4: due scheduled digests (runs while this process lives)
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Decision Layer (Phase 7) listening on http://0.0.0.0:${PORT}`);
  });
  server.on('error', (err) => {
    console.error(`[startup] failed to bind port ${PORT}:`, err.message);
    process.exit(1);
  });
  server.keepAliveTimeout = 61000;
  server.headersTimeout = 65000;
  return server;
}

if (require.main === module) start();

module.exports = { app, start };
