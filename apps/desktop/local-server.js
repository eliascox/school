const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function resolveStaticFile(rootDir, requestUrlPath) {
  let cleanPath = decodeURIComponent(String(requestUrlPath || '/').split('?')[0].split('#')[0]);
  if (!cleanPath.startsWith('/')) cleanPath = `/${cleanPath}`;

  // Reject null bytes and explicit traversal attempts
  if (cleanPath.includes('\0')) return null;

  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, `.${cleanPath}`);
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return null;
  }

  // 1. Direct file match
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  // 2. Directory trailing-slash index.html (Next.js output: 'export' with trailingSlash: true)
  const dirIndex = path.join(candidate, 'index.html');
  if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
    return dirIndex;
  }

  // 3. Extensionless route mapped to <path>.html
  if (!path.extname(candidate)) {
    const htmlSibling = `${candidate}.html`;
    if (fs.existsSync(htmlSibling) && fs.statSync(htmlSibling).isFile()) {
      return htmlSibling;
    }
  }

  // 4. Fallback to 404.html or root index.html for client-side routing
  const notFound = path.join(resolvedRoot, '404.html');
  if (fs.existsSync(notFound) && fs.statSync(notFound).isFile()) {
    return notFound;
  }
  const rootIndex = path.join(resolvedRoot, 'index.html');
  if (fs.existsSync(rootIndex) && fs.statSync(rootIndex).isFile()) {
    return rootIndex;
  }

  return null;
}

const CLOUD_API_ORIGIN = (process.env.SCHOOLPRO_CLOUD_API_URL || 'https://baraitalihs.vercel.app').replace(/\/+$/, '');
const https = require('https');

function proxyApiRequest(req, res) {
  const targetUrl = new URL(`${CLOUD_API_ORIGIN}${req.url}`);
  const client = targetUrl.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: targetUrl.host };
  delete headers['accept-encoding'];
  const proxyReq = client.request(
    {
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: req.method,
      headers,
      timeout: 15000,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, offline: true, error: 'অফলাইন মোড — ইন্টারনেট সংযোগ নেই।' }));
    }
  });
  proxyReq.on('timeout', () => {
    proxyReq.destroy();
  });
  req.pipe(proxyReq);
}

/**
 * Starts a loopback-only HTTP server (127.0.0.1) serving Next.js static export (`out/`).
 * Proxies `/api/*` to the live cloud API (returning clean 503 JSON when offline).
 */
function startLocalServer(staticDir, options = {}) {
  const host = '127.0.0.1';
  const port = Number.isInteger(options.port) ? options.port : 0;

  return new Promise((resolve, reject) => {
    if (!staticDir || !fs.existsSync(staticDir)) {
      return reject(new Error(`Static web build directory not found: ${staticDir}`));
    }

    const server = http.createServer((req, res) => {
      if (String(req.url || '').startsWith('/api/')) {
        proxyApiRequest(req, res);
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      let filePath = null;
      try {
        filePath = resolveStaticFile(staticDir, req.url || '/');
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      try {
        const mime = getMimeType(filePath);
        const isNotFoundPage = path.basename(filePath) === '404.html';
        const isImmutableAsset = String(req.url || '').includes('/_next/static/');
        res.writeHead(isNotFoundPage ? 404 : 200, {
          'Content-Type': mime,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath).pipe(res);
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      }
    });

    server.on('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        host,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        close: () =>
          new Promise((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
  });
}

module.exports = {
  startLocalServer,
  resolveStaticFile,
  getMimeType,
};
