'use strict';
/* Reads and saves the person's file without ever leaving it half written. */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { detect } = require('./engine.js');

const MAX = 2 * 1024 * 1024, KEEP = 30;
const JS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'], PY = ['.py', '.pyw'];
const OTHER = /\.(java|c|h|cc|cpp|hpp|cs|go|rs|rb|php|swift|kt|kts|scala|lua|pl|r|dart|sh|bash|zsh|sql|html?|css|scss|json|ya?ml|toml|xml|md|txt|vue|svelte)$/i;
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);

class CubeError extends Error { }
const oops = msg => { throw new CubeError(msg); };

function langOf(file, text, forced) {
  if (forced) return forced;
  const ext = path.extname(file).toLowerCase();
  if (PY.includes(ext)) return 'py';
  if (JS.includes(ext)) return 'js';
  const bang = /^#!.*\b(python|node|bun|deno)/.exec(text);
  if (bang) return bang[1] === 'python' ? 'py' : 'js';
  if (OTHER.test(file)) oops(`Code Cube reads JavaScript and Python so far, so it can't build walls from ${path.basename(file)}.\nIf it really is one of those, add --lang js or --lang py.`);
  return undefined;
}

function decode(buf, name) {
  if (buf.length > MAX) oops(`${name} is ${(buf.length / 1048576).toFixed(1)} MB. Code Cube opens files up to 2 MB.`);
  if (buf.includes(0)) oops(`${name} doesn't look like a text file.`);
  const raw = buf.toString('utf8');
  if (!Buffer.from(raw, 'utf8').equals(buf)) oops(`${name} isn't saved as UTF-8 text, so saving it here could damage it. Convert it to UTF-8 first.`);
  const bom = raw.charCodeAt(0) === 0xfeff, body = bom ? raw.slice(1) : raw;
  const crlf = (body.match(/\r\n/g) || []).length, all = (body.match(/\n/g) || []).length;
  return { text: body.replace(/\r\n?/g, '\n'), bom, eol: crlf > all / 2 ? '\r\n' : '\n' };
}

const home = () => process.env.CODECUBE_HOME || path.join(os.homedir(), '.codecube');
const pause = ms => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* old runtimes: just go on */ } };

/* Write next to the file, then swap it in. A crash or a full disk leaves the old file whole. */
function swapIn(file, data, mode) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, data);
    try { fs.fsyncSync(fd); } catch { /* some phone storage has no fsync */ }
    fs.closeSync(fd); fd = undefined;
    try { fs.chmodSync(tmp, mode & 0o7777); } catch { /* shared storage has no modes */ }
  } catch (e) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { }
    try { fs.unlinkSync(tmp); } catch { }
    if (e.code === 'ENOSPC') oops('The disk is full, so nothing was saved. Your file is unchanged.');
    if (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS') return inPlace(file, data);
    throw e;
  }
  for (let k = 0; ; k++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (k < 8 && /^(EPERM|EACCES|EBUSY)$/.test(e.code)) { pause(25 * (k + 1)); continue; }
      try { fs.unlinkSync(tmp); } catch { }
      return inPlace(file, data);
    }
  }
}
/* Only when the folder can't take a new file: write straight into the old one. */
function inPlace(file, data) {
  try { fs.writeFileSync(file, data); } catch (e) {
    if (/^(EACCES|EPERM|EROFS)$/.test(e.code)) oops(`You don't have permission to change ${path.basename(file)}.`);
    throw e;
  }
}

class Doc {
  constructor(file, opt = {}) {
    this.shown = file;
    let real;
    try { real = fs.realpathSync(file); } catch { oops(`There is no file called ${file}.`); }
    this.file = real; this.name = path.basename(file); this.forced = opt.lang; this.gone = false; this.lastBackup = null; this.subs = new Set();
    const st = fs.statSync(real);
    if (!st.isFile()) oops(`${file} isn't a file.`);
    langOf(file, '', opt.lang); this.read(); this.lang = langOf(file, this.text, opt.lang) || detect(this.text);
  }
  /* calls back whenever the text changes, whoever changed it */
  on(f) { this.subs.add(f); return () => this.subs.delete(f); }
  stamp(st) { return `${st.mtimeMs}:${st.size}:${st.ino}`; }
  read() {
    let buf, st;
    try { st = fs.statSync(this.file); buf = fs.readFileSync(this.file); } catch (e) { oops(e.code === 'EACCES' ? `You don't have permission to read ${this.name}.` : `Can't read ${this.name} (${e.code}).`); }
    const d = decode(buf, this.name); this.mode = st.mode; this.seen = this.stamp(st);
    const was = this.hash; Object.assign(this, d); this.hash = hash(this.text); this.gone = false;
    if (was && was !== this.hash) for (const f of [...this.subs]) f();
    return this;
  }
  /* base is the version the change was made on. If the disk has moved on since, nothing is written. */
  save(text, base) {
    text = String(text).replace(/\r\n?/g, '\n');
    let before = null;
    try { before = fs.readFileSync(this.file); } catch (e) { if (e.code !== 'ENOENT') oops(`Can't read ${this.name} (${e.code}).`); }
    if (before) {
      const d = decode(before, this.name), h = hash(d.text);
      if (base && h !== base) { this.read(); return { ok: false, text: this.text, hash: this.hash }; }
      this.eol = d.eol; this.bom = d.bom; if (d.text === text) { this.read(); return { ok: true, hash: this.hash }; }
      this.backup(before);
      try { this.mode = fs.statSync(this.file).mode; } catch { }
    }
    swapIn(this.file, (this.bom ? '﻿' : '') + (this.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text), this.mode || 0o644);
    this.read();
    if (this.text !== text) oops(`${this.name} didn't save correctly. The old version is in ${this.lastBackup || home()}.`);
    return { ok: true, hash: this.hash };
  }
  /* Every version that gets replaced is kept, newest 30 per file. */
  backup(buf) {
    try {
      const dir = path.join(home(), 'backups', `${this.name}-${hash(this.file).slice(0, 8)}`);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const t = new Date(), two = n => String(n).padStart(2, '0');
      const stamp = `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}_${two(t.getHours())}-${two(t.getMinutes())}-${two(t.getSeconds())}-${String(t.getMilliseconds()).padStart(3, '0')}`;
      let out; for (let k = 0; ; k++) { out = path.join(dir, `${stamp}-${two(k)}${path.extname(this.name)}`); try { fs.writeFileSync(out, buf, { mode: 0o600, flag: 'wx' }); break; } catch (e) { if (e.code !== 'EEXIST' || k > 98) throw e; } } this.lastBackup = out;
      const old = fs.readdirSync(dir).sort(); for (const f of old.slice(0, Math.max(0, old.length - KEEP))) fs.unlinkSync(path.join(dir, f));
    } catch { /* a missing backup must never stop a save */ }
  }
  /* Looks at the clock on the file twice a second. Works on phones, network drives and over SSH, where change events often don't. */
  watch(cb, ms = 500) {
    let busy = false;
    const t = setInterval(() => {
      if (busy) return; busy = true;
      fs.stat(this.file, (e, st) => {
        busy = false;
        if (e) { if (e.code === 'ENOENT' && !this.gone) { this.gone = true; cb('gone'); } return; }
        if (!this.gone && this.stamp(st) === this.seen) return;
        const was = this.hash, gone = this.gone; try { this.read(); } catch { return; }
        if (this.hash !== was || gone) cb('changed');
      });
    }, ms);
    return () => clearInterval(t);
  }
}

/* Code files in a folder, two levels down at most, newest first. */
function listCode(dir, limit = 60) {
  const out = [], skip = /^(node_modules|\.|__pycache__|venv|env|dist|build|site-packages)/;
  const walk = (d, deep) => {
    let k; try { k = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of k) {
      if (skip.test(f.name)) continue; const p = path.join(d, f.name);
      if (f.isDirectory()) { if (deep < 2) walk(p, deep + 1); } else if ([...JS, ...PY].includes(path.extname(f.name).toLowerCase()) && !/\.min\.js$/.test(f.name)) { try { const st = fs.statSync(p); if (st.size <= MAX) out.push([st.mtimeMs, p]); } catch { } }
    }
  };
  walk(dir, 0); return out.sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
}

module.exports = { Doc, CubeError, listCode, langOf, home, hash, MAX };
