'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const { Doc } = require('../src/files.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-safety-')); process.env.CODECUBE_HOME = path.join(dir, 'home');
const put = (name, data) => { const f = path.join(dir, name); fs.writeFileSync(f, data); return f; };
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
test('rejects missing base even after an external edit', () => {
  const f = put('missing.js', 'old\n'), d = new Doc(f); fs.writeFileSync(f, 'external\n');
  for (const base of [undefined, '', null]) assert.throws(() => d.save('mine\n', base), /version/i);
  assert.equal(fs.readFileSync(f, 'utf8'), 'external\n');
});
test('raw-only changes invalidate the base', () => {
  const f = put('raw.js', 'a\r\nb\r\n'), d = new Doc(f), base = d.hash; fs.writeFileSync(f, 'a\nb\n');
  assert.equal(d.save('mine\n', base).ok, false); assert.equal(fs.readFileSync(f, 'utf8'), 'a\nb\n');
  assert.notEqual(d.hash, base); assert.equal(d.rawHash, d.hash);
});
test('mixed endings survive insertion and deletion, including bare CR', () => {
  const f = put('mixed.js', '\uFEFFa\r\nb\nc\rd\r\ne\n'), d = new Doc(f);
  assert.ok(d.save('a\nnew\nb\nd\ne\n', d.hash).ok);
  const raw = fs.readFileSync(f, 'utf8'); assert.equal(raw, '\uFEFFa\r\nnew\nb\nd\r\ne\n');
});
test('deleted file is not recreated', () => {
  const f = put('gone.js', 'old\n'), d = new Doc(f); fs.unlinkSync(f);
  assert.throws(() => d.save('mine\n', d.hash), /deleted/i); assert.equal(fs.existsSync(f), false);
});
test('rename failure never writes directly to original', () => {
  const f = put('locked.js', 'old\n'), d = new Doc(f), rename = fs.renameSync;
  fs.renameSync = () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }); };
  try { assert.throws(() => d.save('mine\n', d.hash), /safely|locked/i); } finally { fs.renameSync = rename; }
  assert.equal(fs.readFileSync(f, 'utf8'), 'old\n');
});
test('external edit during backup is not overwritten', () => {
  const f = put('race.js', 'old\n'), d = new Doc(f), backup = d.backup.bind(d);
  d.backup = buf => { backup(buf); fs.writeFileSync(f, 'external\n'); };
  assert.equal(d.save('mine\n', d.hash).ok, false); assert.equal(fs.readFileSync(f, 'utf8'), 'external\n');
});
