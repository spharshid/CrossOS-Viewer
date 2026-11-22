// Fixture server used by the end-to-end tests (test/e2e/run.mjs).
//   /env-probe.html → what the page, a cross-origin iframe and a worker see, so the test can assert on it
// A second origin (127.0.0.1:5175) serves the same files so the probe can embed a cross-site iframe.
// /echo returns the request headers as JSON (CORS-enabled).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

function handler(req, res) {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/echo') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(JSON.stringify(req.headers));
    return;
  }
  let file = path.normalize(path.join(dir, decodeURIComponent(url.pathname)));
  if (!file.startsWith(dir)) { res.writeHead(403).end(); return; }
  if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  readFile(file).then(
    (body) => {
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
        // Ask for high-entropy client hints so they are sent on subresource requests too.
        'accept-ch': 'Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Full-Version-List',
      });
      res.end(body);
    },
    () => { res.writeHead(404).end('not found'); },
  );
}

export function start(port = Number(process.env.PORT ?? 5174)) {
  const a = http.createServer(handler).listen(port);
  const b = http.createServer(handler).listen(port + 1);
  return { close: () => { a.close(); b.close(); }, port };
}
