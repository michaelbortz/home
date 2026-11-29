// Lokaler Testserver für den Pixoo-Editor: node tools/dev-server.mjs [port]
// Liefert www/ und test/dev.html aus. REST-Aufrufe an HA laufen über /ha-api/ (Token bleibt im Server).
// Braucht HA_TOKEN in der Umgebung. Nur für die Entwicklung, lauscht nur auf 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 8765);
const HA = process.env.HA_URL || 'http://homeassistant.local:8123';
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/ha-api/')) {
    const body = await new Promise(r => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => r(b)); });
    const r = await fetch(HA + '/api/' + url.pathname.slice(8) + url.search, { method: req.method, headers: { Authorization: 'Bearer ' + process.env.HA_TOKEN, 'Content-Type': 'application/json' }, body: ['GET', 'DELETE'].includes(req.method) ? undefined : body });
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' });
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (url.pathname === '/token') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(process.env.HA_TOKEN || ''); }
  let file = url.pathname === '/' ? '/test/dev.html' : url.pathname;
  file = path.join(root, path.normalize(file).replace(/^([/\\])+/, ''));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log('Pixoo-Editor dev: http://127.0.0.1:' + port + '/'));
