'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-files-')); process.env.CODECUBE_HOME = path.join(dir, 'home');
const { Doc, listCode, idsIn } = require('../src/files.js'), win = process.platform === 'win32';
const put = (n, b) => { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); return f; };
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('keeps Windows line endings, the byte order mark and file permissions', () => {
  const f = put('a.py', '﻿def a():\r\n    return 1\r\n'); if (!win) fs.chmodSync(f, 0o751); const d = new Doc(f);
  assert.equal(d.text, 'def a():\n    return 1\n'); assert.ok(d.save('def a():\n    return 2\n', d.hash).ok);
  assert.equal(fs.readFileSync(f, 'utf8'), '﻿def a():\r\n    return 2\r\n'); if (!win) assert.equal(fs.statSync(f).mode & 0o777, 0o751);
});
test('never overwrites a change it has not seen', () => {
  const f = put('b.js', 'let a = 1\n'), d = new Doc(f), old = d.hash; fs.writeFileSync(f, 'let a = "theirs"\n'); const r = d.save('let a = "mine"\n', old);
  assert.equal(r.ok, false); assert.equal(r.text, 'let a = "theirs"\n'); assert.equal(fs.readFileSync(f, 'utf8'), 'let a = "theirs"\n');
});
test('keeps every version it replaces, and leaves no scraps behind', () => {
  const f = put('c/c.js', 'v0\n'), d = new Doc(f); for (let i = 1; i <= 35; i++) assert.ok(d.save(`v${i}\n`, d.hash).ok);
  const kept = fs.readdirSync(path.dirname(d.lastBackup)); assert.equal(kept.length, 30); assert.equal(fs.readFileSync(d.lastBackup, 'utf8'), 'v34\n'); assert.deepEqual(fs.readdirSync(path.join(dir, 'c')), ['c.js']);
});
test('saves through a link instead of replacing it', { skip: win }, () => {
  const f = put('d.js', 'a\n'), l = path.join(dir, 'link.js'); fs.symlinkSync(f, l); const d = new Doc(l); d.save('b\n', d.hash); assert.ok(fs.lstatSync(l).isSymbolicLink()); assert.equal(fs.readFileSync(f, 'utf8'), 'b\n');
});
test('does not recreate the file if it was deleted while open', () => { const f = put('e.js', 'a\n'), d = new Doc(f); fs.unlinkSync(f); assert.throws(() => d.save('b\n', d.hash), /deleted/); assert.equal(fs.existsSync(f), false); });
test('a read-only file gives a clear message and stays as it was', { skip: win || process.getuid?.() === 0 }, () => { const f = put('ro/f.js', 'a\n'); fs.chmodSync(f, 0o444); fs.chmodSync(path.dirname(f), 0o555); const d = new Doc(f); assert.throws(() => d.save('b\n', d.hash), /permission/); fs.chmodSync(path.dirname(f), 0o755); assert.equal(fs.readFileSync(f, 'utf8'), 'a\n'); });
test('refuses files it could damage', () => {
  assert.throws(() => new Doc(path.join(dir, 'none.js')), /no file called/); assert.throws(() => new Doc(put('bin.js', Buffer.from([1, 0, 2]))), /text file/); assert.throws(() => new Doc(put('latin.js', Buffer.from([0x61, 0xe9, 0x62]))), /UTF-8/);
  assert.throws(() => new Doc(put('big.js', Buffer.alloc(2 * 1024 * 1024 + 1, 97))), /2 MB/); assert.throws(() => new Doc(put('x.go', 'package main')), /JavaScript, Python and web pages/); assert.equal(new Doc(path.join(dir, 'x.go'), { lang: 'js' }).lang, 'js'); assert.equal(new Doc(put('tool', '#!/usr/bin/env python3\nprint(1)\n')).lang, 'py');
});
test('notices changes made by other programs', async () => {
  const f = put('w.js', 'a\n'), d = new Doc(f); let n = 0; d.on(() => n++); const seen = []; const off = d.watch(w => seen.push(w), 30); fs.writeFileSync(f, 'bb\n'); await wait(() => n === 1); assert.equal(d.text, 'bb\n'); fs.unlinkSync(f); await wait(() => seen.includes('gone')); off();
});
test('lists code files and skips the noise', () => { put('p/a.py', ''); put('p/sub/b.js', ''); put('p/node_modules/x.js', ''); put('p/readme.md', ''); assert.deepEqual(listCode(path.join(dir, 'p')).map(f => path.basename(f)).sort(), ['a.py', 'b.js']); });
test('lists a project folder by folder, web pages and React included', () => { for (const f of ['q/z.py', 'q/web/page.html', 'q/web/App.jsx', 'q/api/main.py', 'q/.git/x.js', 'q/a.js', 'q/web/node_modules/y.js', 'q/style.css']) put(f, ''); const q = path.join(dir, 'q'); assert.deepEqual(idsIn(q, path.join(q, 'z.py')), ['a.js', 'z.py', 'api/main.py', 'web/App.jsx', 'web/page.html']); assert.equal(new Doc(path.join(q, 'web/page.html')).lang, 'html'); });
async function wait(f, ms = 5000) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('took too long'); await new Promise(r => setTimeout(r, 15)); } }
