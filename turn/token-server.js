/**
 * Zero-dependency ephemeral TURN credential server for coturn (--use-auth-secret).
 * Exposes:
 *   GET /turn-credentials  -> { iceServers, ttl }
 *   GET /health            -> { ok: true }
 */
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 8080);
const TURN_DOMAIN = process.env.TURN_DOMAIN;
const TURN_SECRET = process.env.TURN_SECRET;
const TURN_TLS_ENABLED = String(process.env.TURN_TLS_ENABLED || 'false').toLowerCase() === 'true';
const TURN_TLS_PORT = Number(process.env.TURN_TLS_PORT || 5349);
const CREDENTIAL_TTL = Math.max(60, Math.min(86400, Number(process.env.CREDENTIAL_TTL || 3600)));
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

if (!TURN_DOMAIN || !TURN_SECRET) {
  console.error('Missing required env vars: TURN_DOMAIN and TURN_SECRET');
  process.exit(1);
}

// Simple per-IP sliding window rate limiter (60 requests / minute)
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;
const hits = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  timestamps.push(now);
  hits.set(ip, timestamps);
  return timestamps.length > RATE_LIMIT;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, timestamps] of hits.entries()) {
    const recent = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length === 0) hits.delete(ip);
    else hits.set(ip, recent);
  }
}, RATE_WINDOW_MS).unref();

function buildCredentials() {
  const expiresAt = Math.floor(Date.now() / 1000) + CREDENTIAL_TTL;
  const nonce = crypto.randomBytes(6).toString('hex');
  const username = `${expiresAt}:${nonce}`;
  const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');

  const turnUrls = [
    `turn:${TURN_DOMAIN}:3478?transport=udp`,
    `turn:${TURN_DOMAIN}:3478?transport=tcp`,
  ];
  if (TURN_TLS_ENABLED) {
    turnUrls.push(`turns:${TURN_DOMAIN}:${TURN_TLS_PORT}?transport=tcp`);
  }

  return {
    iceServers: [
      { urls: [`stun:${TURN_DOMAIN}:3478`] },
      { urls: turnUrls, username, credential },
    ],
    ttl: CREDENTIAL_TTL,
  };
}

function resolveCorsOrigin(req) {
  if (ALLOWED_ORIGIN === '*') return '*';
  const origin = req.headers.origin;
  const allowed = ALLOWED_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) return origin;
  return allowed[0] || '';
}

function sendJson(res, status, payload, corsOrigin) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...(corsOrigin !== '*' ? { Vary: 'Origin' } : {}),
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const corsOrigin = resolveCorsOrigin(req);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, { ok: true }, corsOrigin);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/turn-credentials') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    if (isRateLimited(ip)) {
      sendJson(res, 429, { error: 'Too many requests' }, corsOrigin);
      return;
    }
    sendJson(res, 200, buildCredentials(), corsOrigin);
    return;
  }

  sendJson(res, 404, { error: 'Not found' }, corsOrigin);
});

server.listen(PORT, () => {
  console.log(`TURN token server listening on :${PORT} for domain ${TURN_DOMAIN}`);
});
