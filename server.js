// Minimal Node server: static files plus the two JSON endpoints. Used on hosts that
// run a long-lived process (Render, Fly, a laptop) instead of serverless functions.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDocument } from './lib/pipeline.js';
import benchmarkHandler from './api/benchmark.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/plain; charset=utf-8',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) reject(new Error('Request too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  const clean = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(root, decodeURIComponent(clean));
  if (!filePath.startsWith(root)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const data = await readFile(filePath);
    const type = TYPES[path.extname(filePath)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=300' });
    res.end(data);
  } catch {
    try {
      const fallback = await readFile(path.join(root, `${clean}.html`));
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'public, max-age=300' });
      res.end(fallback);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/verify') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST' });
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      try {
        return sendJson(res, 200, await verifyDocument(body.text));
      } catch (err) {
        return sendJson(res, err.status || 500, { error: err.message || 'Verification failed' });
      }
    }
    if (url.pathname === '/api/benchmark') {
      let payload;
      const shim = {
        setHeader() {},
        status(code) { this.code = code; return this; },
        json(obj) { payload = { code: this.code || 200, obj }; },
      };
      await benchmarkHandler({ method: req.method, query: Object.fromEntries(url.searchParams.entries()) }, shim);
      const { code, obj } = payload || { code: 500, obj: { error: 'No response' } };
      return sendJson(res, code, obj);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Server error' });
  }
});

server.listen(port, () => {
  console.log(`Crosscheck listening on ${port}`);
});
