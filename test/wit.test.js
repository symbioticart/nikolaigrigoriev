// /wit/<name>/ — the Cycle I artist pages, relayed from the home server.
//
// The real home server is replaced by a stand-in on a spare port, so these
// tests can make it misbehave: a file too big to carry, a size it will not
// state, a transfer cut in the middle, an answer that never comes. What is
// asserted is that the site answers exactly once, sends the big files away,
// refuses every path outside the one place, and stays alive through all of it.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 3598, UP = 3597;
const BASE = `http://127.0.0.1:${PORT}`;
const SMALL = Buffer.alloc(1000, 7);
let child, scratch, upstream;

function stand(req, res) {
  const p = req.url;
  if (p === '/wit-archive/n/ana/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': 9 }); return res.end('<p>ana</p'.slice(0, 9)); }
  if (p === '/wit-archive/n/ana/clip.mp4') {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const a = +m[1], b = m[2] ? +m[2] : SMALL.length - 1;
      if (a >= SMALL.length) { res.writeHead(416, { 'Content-Range': `bytes */${SMALL.length}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${a}-${b}/${SMALL.length}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' });
      return res.end(req.method === 'HEAD' ? undefined : SMALL.subarray(a, b + 1));
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': SMALL.length, 'Accept-Ranges': 'bytes' });
    return res.end(req.method === 'HEAD' ? undefined : SMALL);
  }
  if (p === '/wit-archive/n/ana/big.zip') {
    // Claims 200 MB; the site must not start carrying it, whole or as a slice.
    if (req.headers.range) res.writeHead(206, { 'Content-Range': 'bytes 0-199999999/200000000', 'Content-Length': 200000000 });
    else res.writeHead(200, { 'Content-Length': 200000000 });
    return res.end();
  }
  if (p === '/wit-archive/n/ana/starsize.mp4') {   // a slice that will not say how big the whole is
    res.writeHead(206, { 'Content-Range': 'bytes 0-999/*', 'Content-Length': 1000 }); return res.end(SMALL);
  }
  if (p === '/wit-archive/n/ana/norange.mp4') {    // a slice with no Content-Range at all
    res.writeHead(206, { 'Content-Length': 1000 }); return res.end(SMALL);
  }
  if (p === '/wit-archive/n/ana/nosize.bin') { res.writeHead(200, { 'Transfer-Encoding': 'chunked' }); res.write('x'); return res.end(); }
  if (p === '/wit-archive/n/ana/cut.mp4') {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': 1000 });
    res.write(SMALL.subarray(0, 100));
    return setTimeout(() => req.socket.destroy(), 50);
  }
  if (p === '/wit-archive/n/ana/slow') return;   // never answers
  res.writeHead(404); res.end();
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

// A raw request: fetch() would tidy "/wit/../x" before sending it.
function raw(p, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, (res) => {
      const parts = []; res.on('data', c => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    r.on('error', reject); r.end();
  });
}
const alive = async () => assert.equal((await fetch(`${BASE}/health`)).status, 200, 'the site went down');

test('a name is sent to its page, and the page comes from the home server under this address', async () => {
  const r = await raw('/wit/ana');
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/wit/ana/');
  const p = await raw('/wit/ana/');
  assert.equal(p.status, 200);
  assert.match(p.headers['content-security-policy'], /media-src 'self'/);
  assert.match(p.headers['content-security-policy'], /connect-src 'self'/, 'the page must still talk to nobody else');
  assert.equal(p.headers['x-robots-tag'], 'noindex, nofollow');
});

test('nothing outside the one place can be asked for', async () => {
  for (const p of ['/wit', '/wit/', '/wit/../server.js', '/wit/ana/../../etc/passwd', '/wit/%2e%2e/server.js',
                   '/wit/Ana/', '/wit/ana/a%2fb', '/wit/ana//x', '/wit/ana/x?y=1@evil']) {
    const r = await raw(p);
    assert.notEqual(r.status, 200, `${p} was answered`);
    assert.notEqual(r.status, 302, `${p} was sent somewhere`);
  }
});

test('a small file is carried, slices and HEAD included; an impossible slice is said so', async () => {
  const full = await raw('/wit/ana/clip.mp4');
  assert.equal(full.status, 200); assert.equal(full.body.length, 1000);
  const part = await raw('/wit/ana/clip.mp4', 'GET', { Range: 'bytes=10-19' });
  assert.equal(part.status, 206); assert.equal(part.body.length, 10);
  assert.equal(part.headers['content-range'], 'bytes 10-19/1000');
  const h = await raw('/wit/ana/clip.mp4', 'HEAD');
  assert.equal(h.status, 200); assert.equal(h.body.length, 0); assert.equal(h.headers['content-length'], '1000');
  const bad = await raw('/wit/ana/clip.mp4', 'GET', { Range: 'bytes=5000-' });
  assert.equal(bad.status, 416); assert.equal(bad.headers['content-range'], 'bytes */1000');
});

test('a big file, or one of unknown size, is sent to the home server — also when asked for in slices', async () => {
  for (const [p, hdr] of [['/wit/ana/big.zip', {}], ['/wit/ana/big.zip', { Range: 'bytes=0-' }], ['/wit/ana/nosize.bin', {}],
                         ['/wit/ana/starsize.mp4', { Range: 'bytes=0-' }], ['/wit/ana/norange.mp4', { Range: 'bytes=0-' }]]) {
    const r = await raw(p, 'GET', hdr);
    assert.equal(r.status, 302, `${p} ${JSON.stringify(hdr)} was carried`);
    assert.equal(r.headers.location, `http://127.0.0.1:${UP}/wit-archive/n/${p.slice(5)}`);
    assert.equal(r.body.length, 0);
  }
});

test('a transfer cut in the middle, a silent home server and a reader who leaves do not take the site down', async () => {
  await raw('/wit/ana/cut.mp4').catch(() => {});
  await alive();
  const slow = await raw('/wit/ana/slow');
  assert.equal(slow.status, 502);
  await alive();
  await new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: '/wit/ana/slow' });
    r.on('error', () => {}); r.end(); setTimeout(() => { r.destroy(); resolve(); }, 100);
  });
  await new Promise(r => setTimeout(r, 900));
  await alive();
  const missing = await raw('/wit/nobody/');
  assert.equal(missing.status, 404);
  assert.match(missing.body.toString(), /<html/i, 'a mistyped name deserves the site page');
});
