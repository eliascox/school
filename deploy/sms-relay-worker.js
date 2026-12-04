#!/usr/bin/env node
/**
 * SchoolPro Static-IP Outbound SMS Relay Worker
 *
 * Deploy this lightweight zero-dependency script on any fixed-IP VPS (e.g., behind Nginx/Caddy HTTPS)
 * when your Bangladeshi SMS provider requires IP Whitelisting and your web app runs on Vercel.
 *
 * Environment variables:
 *   RELAY_PORT=8787
 *   RELAY_SECRET=change-to-strong-32-char-secret
 *
 * Wire protocol:
 *   POST /relay
 *   Headers: Content-Type: application/json, x-relay-secret: <RELAY_SECRET>
 *   Body:    { "targetUrl": "https://bulksmsdhaka.net/api/otpsend?...", "method": "GET" }
 *   Returns: { "ok": true, "status": 200, "text": "<upstream gateway body>" }
 */

const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

const PORT = Number(process.env.RELAY_PORT || 8787);
const RELAY_SECRET = (process.env.RELAY_SECRET || '').trim();

const ALLOWED_UPSTREAM_HOSTS = new Set([
  'bulksmsdhaka.net',
  'www.bulksmsdhaka.net',
  'bulksmsbd.net',
  'www.bulksmsbd.net',
  'portal.bulksmsbd.com',
  'api.greenweb.com.bd',
  'api.ipify.org',
]);

if (!RELAY_SECRET || RELAY_SECRET.length < 16) {
  console.error('FATAL: RELAY_SECRET env variable must be set (min 16 characters).');
  process.exit(1);
}

function timingSafeMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(String(provided), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'schoolpro-sms-static-relay' }));
    return;
  }

  if (req.method !== 'POST' || !req.url.startsWith('/relay')) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not Found' }));
    return;
  }

  if (!timingSafeMatch(req.headers['x-relay-secret'], RELAY_SECRET)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Unauthorized relay secret' }));
    return;
  }

  let raw = '';
  req.on('data', (chunk) => {
    if (raw.length < 32768) raw += chunk;
  });

  req.on('end', () => {
    try {
      const parsed = JSON.parse(raw || '{}');
      const targetUrl = String(parsed.targetUrl || '').trim();
      const urlObj = new URL(targetUrl);
      if (urlObj.protocol !== 'https:' && urlObj.protocol !== 'http:') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Invalid protocol' }));
        return;
      }
      if (!ALLOWED_UPSTREAM_HOSTS.has(urlObj.hostname.toLowerCase())) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Upstream host not allowlisted' }));
        return;
      }

      const client = urlObj.protocol === 'http:' ? http : https;
      const upstream = client.get(urlObj.toString(), { timeout: 9000 }, (upRes) => {
        let upBody = '';
        upRes.on('data', (c) => {
          if (upBody.length < 65536) upBody += c;
        });
        upRes.on('end', () => {
          const status = upRes.statusCode || 502;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: status >= 200 && status < 300, status, text: upBody }));
        });
      });

      upstream.on('timeout', () => {
        upstream.destroy();
        res.writeHead(504, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, status: 504, text: 'Upstream SMS gateway timed out' }));
      });
      upstream.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, status: 502, text: err.message }));
      });
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Malformed JSON payload' }));
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[SchoolPro SMS Static-IP Relay] Listening on port ${PORT}`);
});
