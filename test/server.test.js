'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-server-')); process.env.CODECUBE_HOME = path.join(dir, 'home');
const { Doc } = require('../src/files.js'), { serve } = require('../src/server.js');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const setup = async (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); const web = await serve(new Doc(f), { port: 0 }), u = `http://127.0.0.1:${web.port}`, h = { 'x-cube-key': web.key }; return { f, web, u, get: p => fetch(u + p, { headers: h }), post: (p, b) => fetch(u + p, { method: 'POST', headers: h, body: JSON.stringify(b) }) }; };

test('only answers with the secret from the link', async () => {
  const { web, u } = await setup('a.js', 'let a = 1\n');
  for (const p of ['/api/file', '/api/wait?h=x']) assert.equal((await fetch(u + p)).status, 403); assert.equal((await fetch(u + '/api/save', { method: 'POST', headers: { 'x-cube-key': 'a'.repeat(web.key.length) }, body: '{}' })).status, 403);
  const other = await new Promise(r => http.get({ port: web.port, host: '127.0.0.1', path: '/', headers: { host: 'evil.example' } }, x => { x.resume(); r(x.statusCode); })); assert.equal(other, 421);
  const p = await fetch(u + '/'), html = await p.text(); assert.match(p.headers.get('content-security-policy'), /default-src 'none'/); assert.ok(!html.includes(web.key)); assert.ok(!html.includes('let a = 1\\n')); assert.ok(web.url.startsWith('http://127.0.0.1:')); await web.close();
});
test('saves, refuses stale saves, and wakes the page on outside changes', async () => {
  const { f, web, get, post } = await setup('b.js', 'let a = 1\n'); const a = await (await get('/api/file')).json(); assert.equal(a.text, 'let a = 1\n'); assert.equal(a.lang, 'js');
  let r = await post('/api/save', { text: 'let a = 2\n', base: a.hash }); assert.equal(r.status, 200); const { hash } = await r.json(); assert.equal(fs.readFileSync(f, 'utf8'), 'let a = 2\n');
  r = await post('/api/save', { text: 'x', base: a.hash }); assert.equal(r.status, 409); assert.equal((await r.json()).text, 'let a = 2\n');
  const w = get('/api/wait?h=' + hash).then(x => x.json()); await new Promise(x => setTimeout(x, 80)); fs.writeFileSync(f, 'let a = "outside"\n'); assert.equal((await w).text, 'let a = "outside"\n');
  assert.equal((await post('/api/save', { nope: 1 })).status, 400); assert.equal((await get('/api/nope')).status, 404); await web.close();
});
test('runs the file and streams its calls', async () => {
  const { web, get, post } = await setup('c.js', 'function hi(n) {\n  return n * 2\n}\nconsole.log(hi(21))\n'), { hash } = await (await get('/api/file')).json();
  const L = (await (await post('/api/run', { hash })).text()).trim().split('\n').map(x => JSON.parse(x)), ev = L.flatMap(x => x.t || []); assert.ok(L.at(-1).ok); assert.deepEqual(ev, [[0, 0, 1, -1, '21'], [1, 0, '42'], [3, -1, '42']]); assert.equal((await post('/api/run', { hash: 'old' })).status, 409); await web.close();
});
test('picks another port when the one asked for is taken', async () => { const a = await setup('d.js', ''), logs = []; const b = await serve(new Doc(a.f), { port: a.web.port, log: m => logs.push(m) }); assert.notEqual(b.port, a.web.port); assert.match(logs[0], /taken/); await b.close(); await a.web.close(); });
