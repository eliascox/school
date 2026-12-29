#!/usr/bin/env node
/**
 * SchoolPro Static-IP Outbound SMS & Voice Relay Worker (v2)
 *
 * Deploy this lightweight zero-dependency script on any fixed-IP VPS (behind Nginx/Caddy HTTPS)
 * when your Bangladeshi SMS/Voice provider enforces IP Whitelisting and your web app runs on Vercel.
 *
 * Supports both GET and POST (with Authorization Bearer headers & JSON bodies) for:
 *   - BulkSMSDhaka SMS API v2 (/api/v2/balance, /api/v2/sms/send, /bulk, /dynamic)
 *   - BulkSMSDhaka Voice / IVR API v1 (/api/v1/voice, /api/v1/getvoicestatus)
 *   - BulkSMSBD & GreenWeb APIs
 *
 * Environment variables:
 *   RELAY_PORT=8787
 *   RELAY_SECRET=change-to-strong-32-char-secret
 *
 * Wire protocol:
 *   POST /relay
 *   Headers: Content-Type: application/json, x-relay-secret: <RELAY_SECRET>
 *   Body:    { "targetUrl": "https://bulksmsdhaka.net/api/v2/sms/bulk", "method": "POST", "headers": { "Authorization": "Bearer ...", "Content-Type": "application/json" }, "body": "{...}" }
 *   Returns: { "ok": true, "status": 200, "text": "<upstream gateway body>" }
 */

const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

const PORT = Number(process.env.RELAY_PORT || 8787);
const RELAY_SECRET = (process.env.RELAY_SECRET || process.env.RELAY_SHARED_SECRET || '').trim();

const ALLOWED_UPSTREAM_HOSTS = new Set([
  'bulksmsdhaka.net',
  'www.bulksmsdhaka.net',
  'bulksmsbd.net',
  'www.bulksmsbd.net',
  'portal.bulksmsbd.com',
  'api.greenweb.com.bd',
  'api.ipify.org',
]);

const ALLOWED_FORWARD_HEADERS = new Set([
  'authorization',
  'content-type',
  'accept',
  'user-agent',
]);

const MAX_REQUEST_BYTES = 512 * 1024; // 512 KB (supports 1,000-recipient bulk/dynamic JSON & 500-recipient voice batches)
const MAX_RESPONSE_BYTES = 256 * 1024;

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
    res.end(JSON.stringify({ ok: true, service: 'schoolpro-sms-voice-static-relay', version: '2.0' }));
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
  let overflow = false;
  req.on('data', (chunk) => {
    if (raw.length + chunk.length > MAX_REQUEST_BYTES) {
      overflow = true;
      return;
    }
    raw += chunk;
  });

  req.on('end', () => {
    if (overflow) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
      return;
    }
    try {
      const parsed = JSON.parse(raw || '{}');
      const targetUrl = String(parsed.targetUrl || '').trim();
      const method = String(parsed.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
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

      const upstreamHeaders = {};
      if (parsed.headers && typeof parsed.headers === 'object') {
        for (const [k, v] of Object.entries(parsed.headers)) {
          const lower = k.toLowerCase();
          if (ALLOWED_FORWARD_HEADERS.has(lower) && v !== undefined && v !== null) {
            upstreamHeaders[k] = String(v);
          }
        }
      }

      const bodyString =
        method === 'POST' && parsed.body !== undefined
          ? typeof parsed.body === 'string'
            ? parsed.body
            : JSON.stringify(parsed.body)
          : null;

      if (bodyString !== null) {
        upstreamHeaders['Content-Length'] = Buffer.byteLength(bodyString, 'utf8');
        if (!Object.keys(upstreamHeaders).some((k) => k.toLowerCase() === 'content-type')) {
          upstreamHeaders['Content-Type'] = 'application/json';
        }
      }

      const client = urlObj.protocol === 'http:' ? http : https;
      const upstream = client.request(
        urlObj,
        {
          method,
          headers: upstreamHeaders,
          timeout: 22000,
        },
        (upRes) => {
          let upBody = '';
          upRes.on('data', (c) => {
            if (upBody.length < MAX_RESPONSE_BYTES) upBody += c;
          });
          upRes.on('end', () => {
            const status = upRes.statusCode || 502;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: status >= 200 && status < 300, status, text: upBody }));
          });
        },
      );

      upstream.on('timeout', () => {
        upstream.destroy();
        res.writeHead(504, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, status: 504, text: 'Upstream SMS/Voice gateway timed out' }));
      });
      upstream.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, status: 502, text: err.message }));
      });

      if (bodyString !== null) {
        upstream.write(bodyString);
      }
      upstream.end();
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Malformed JSON payload' }));
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[SchoolPro SMS & Voice Static-IP Relay v2] Listening on port ${PORT}`);
});
