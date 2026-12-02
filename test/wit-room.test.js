// /wit/ — the online room of WITHOUT WITNESS, relayed from the home server.
//
// A stand-in plays the home server. Asserted: the room's pages and API reach it
// (POST included, the room's own refusals passed through), a frame bigger than
// the limit is refused here, the evening is sent straight from home, the page
// may ask for the camera and play media from home and nothing more, and every
// other /wit/<name>/ still belongs to the artist pages.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 3596, UP = 3595;
const BASE = `http://127.0.0.1:${PORT}`;
const seen = [];
let child, scratch, upstream;

function stand(req, res) {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, url: req.url, headers: req.headers, size: body.length });
    const p = req.url;
    if (p === '/wit/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': 6 }); return res.end('<room>'); }
    if (p === '/wit/es/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': 4 }); return res.end('<es>'); }
    if (p === '/wit/static/one.js') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Content-Length': 2 }); return res.end('//'); }
    if (p === '/wit/evening-34.mp4') { res.writeHead(200, { 'Content-Length': 1700000000 }); return res.end(); }
    if (p === '/wit/api/state') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"session":8}'); }
    if (p === '/wit/api/enter' && req.method === 'POST') { res.writeHead(429, { 'Content-Type': 'application/json' }); return res.end('{"error":"full"}'); }
    if (p.startsWith('/wit/api/frame/') && req.method === 'POST') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ got: body.length })); }
    if (p === '/wit-archive/n/ana/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': 5 }); return res.end('<ana>'); }
    res.writeHead(404); res.end();
  });
}

before(async () => {
  upstream = http.createServer(stand);
  await new Promise(r => upstream.listen(UP, '127.0.0.1', r));
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'record-'));
  child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), OURA_TOKEN: '', ARCHIVE_DIR: scratch,
           TG_BOT_TOKEN: '', TG_CHAT_ID: '', STAGING_AUTH: '',
           WIT_ORIGIN: `http://127.0.0.1:${UP}`, WIT_DIRECT: '100000', WIT_TIMEOUT_MS: '700' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    try { await fetch(`${BASE}/health`); return; } catch { await new Promise(r => setTimeout(r, 250)); }
  }
  throw new Error('the server never came up');
});

after(() => {
  if (child) child.kill('SIGKILL');
  if (upstream) upstream.close();
  if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
});

test('the room page is carried, with the camera and home media allowed on it', async () => {
  const r = await fetch(`${BASE}/wit/`);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '<room>');
  assert.match(r.headers.get('permissions-policy'), /camera=\(self\)/);
  assert.match(r.headers.get('content-security-policy'), new RegExp(`media-src 'self' http://127\\.0\\.0\\.1:${UP}`));
  assert.match(r.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.equal(r.headers.get('x-robots-tag'), null);
});

test('the bare addresses gain their slash', async () => {
  for (const [from, to] of [['/wit', '/wit/'], ['/wit/es', '/wit/es/']]) {
    const r = await fetch(BASE + from, { redirect: 'manual' });
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), to);
  }
  assert.equal(await (await fetch(`${BASE}/wit/es/`)).text(), '<es>');
});

test('small files are carried, the evening is sent from home', async () => {
  assert.equal(await (await fetch(`${BASE}/wit/static/one.js`)).text(), '//');
  const r = await fetch(`${BASE}/wit/evening-34.mp4`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), `http://127.0.0.1:${UP}/wit/evening-34.mp4`);
});

test('the API is carried both ways and its refusals pass as they are', async () => {
  const s = await fetch(`${BASE}/wit/api/state`);
  assert.equal(s.status, 200);
  assert.equal(s.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await s.json(), { session: 8 });
  const e = await fetch(`${BASE}/wit/api/enter`, { method: 'POST' });
  assert.equal(e.status, 429);
  const f = await fetch(`${BASE}/wit/api/frame/3`, { method: 'POST', body: Buffer.alloc(5000, 1),
    headers: { 'Content-Type': 'image/jpeg', 'X-Viewer': 'abc', Authorization: 'Basic eDp5' } });
  assert.deepEqual(await f.json(), { got: 5000 });
  const sent = seen.filter(x => x.url === '/wit/api/frame/3').pop();
  assert.equal(sent.headers['x-viewer'], 'abc');
  assert.equal(sent.headers['content-type'], 'image/jpeg');
  assert.equal(sent.headers.authorization, undefined, 'nothing but the room headers goes home');
});

test('a frame over the limit is refused here and never reaches home', async () => {
  const before = seen.length;
  const r = await fetch(`${BASE}/wit/api/frame/4`, { method: 'POST', body: Buffer.alloc(3 * 1024 * 1024 + 1, 1) });
  assert.equal(r.status, 413);
  assert.equal(seen.slice(before).some(x => x.url === '/wit/api/frame/4'), false);
});

test('only the API takes POST', async () => {
  for (const p of ['/wit/static/one.js', '/wit', '/wit/es', '/wit/']) {
    const r = await fetch(BASE + p, { method: 'POST', body: 'x', redirect: 'manual' });
    assert.equal(r.status, 405, p);
  }
});

test('everything else under /wit/ is still the artist pages', async () => {
  const a = await fetch(`${BASE}/wit/ana/`);
  assert.equal(await a.text(), '<ana>');
  const m = await fetch(`${BASE}/wit/mockups/a.png`);
  assert.equal(m.status, 404);
  assert.equal(seen.some(x => x.url.startsWith('/wit/mockups')), false, 'room paths are a closed list');
  const t = await fetch(`${BASE}/wit/static/..%2f..%2fetc`);
  assert.equal(t.status, 404);
});

test('the site is still alive after all of it', async () => {
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
});
