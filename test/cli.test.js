'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { spawnSync, spawn } = require('child_process');
const root = path.join(__dirname, '..'), bin = path.join(root, 'bin/codecube.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-cli-')), env = { ...process.env, CODECUBE_HOME: path.join(dir, 'home'), CODECUBE_BROWSER: '', NO_COLOR: '1' };
delete env.FORCE_COLOR; test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); const cube = (...a) => spawnSync(process.execPath, [bin, ...a], { encoding: 'utf8', env, cwd: root });

test('help, version and clear mistakes', () => {
  assert.equal(cube('--version').stdout.trim(), require('../package.json').version); assert.match(cube('--help').stdout, /codecube app\.py/); let r = cube('nope.py'); assert.equal(r.status, 1); assert.equal(r.stderr.trim(), 'There is no file called nope.py.'); r = cube('--wat'); assert.equal(r.status, 1); assert.match(r.stderr, /--wat/); assert.equal(cube('a.js', 'b.js').status, 1); assert.match(cube('--port', 'x', 'examples/pizza.js').stderr, /number/);
});
test('prints a plain map when the output is not a screen', () => { const r = cube('examples/pizza.js', '--map'); assert.equal(r.status, 0); assert.match(r.stdout, /^pizza\.js {2}5 walls, 14 pieces\nFront {2}7 lines\n├ takeOrder/); assert.ok(!r.stdout.includes('\x1b')); assert.equal(cube('examples/pizza.js').stdout, r.stdout); });
test('opens the browser view, prints the link, and stops cleanly', async () => {
  const f = path.join(dir, 'a.js'); fs.copyFileSync(path.join(root, 'examples/pizza.js'), f); const p = spawn(process.execPath, [bin, f, '-b'], { env }); let out = ''; p.stdout.on('data', d => out += d); const t = Date.now(); while (!/#\S+/.test(out)) { if (Date.now() - t > 8000) throw new Error(out); await new Promise(r => setTimeout(r, 30)); }
  const url = /http:\S+/.exec(out)[0]; assert.equal((await fetch(url)).status, 200); const done = new Promise(r => p.on('exit', (c, s) => r(c ?? s))); p.kill('SIGTERM'); const c = await done; if (process.platform !== 'win32') assert.equal(c, 143); await assert.rejects(fetch(url));
});
test('the one-file version works by itself', () => { const r = spawnSync(process.execPath, [path.join(root, 'scripts/build.js')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); const one = path.join(dir, 'codecube.js'); fs.copyFileSync(path.join(root, 'dist/codecube.js'), one); const q = spawnSync(process.execPath, [one, path.join(root, 'examples/pizza.js'), '--map'], { encoding: 'utf8', env }); assert.match(q.stdout, /5 walls/); const h = fs.readFileSync(path.join(root, 'dist/codecube.html'), 'utf8'); assert.ok(h.startsWith('<!DOCTYPE html>')); assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(h.replace(/data:[^"')]+/g, ''))); });
test('reads web pages and folders', () => {
  const p = path.join(dir, 'site'); fs.mkdirSync(path.join(p, 'lib'), { recursive: true }); fs.writeFileSync(path.join(p, 'index.html'), '<button onclick="hi()">x</button>\n<script>\nfunction hi() {\n  alert(1)\n}\n</script>\n'); let r = cube(p, '--map'); assert.match(r.stdout, /^index\.html {2}2 walls, 2 pieces\nFront .*\n└ hi {2}3 lines/);
  fs.writeFileSync(path.join(p, 'lib/a.py'), 'x = 1\n'); r = cube(p, '--map'); assert.equal(r.status, 1); assert.match(r.stderr, /Say which file:/); assert.match(r.stderr, /a\.py/); fs.mkdirSync(path.join(dir, 'empty')); assert.match(cube(path.join(dir, 'empty'), '--map').stderr, /No JavaScript, Python or web page files/);
});
