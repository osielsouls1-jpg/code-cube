'use strict';
/* Reads and saves the person's file without ever leaving it half written. */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { detect } = require('./engine.js');

const MAX = 2 * 1024 * 1024, KEEP = 30;
const JS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'], PY = ['.py', '.pyw'], PAGE = ['.html', '.htm'];
const OTHER = /\.(java|c|h|cc|cpp|hpp|cs|go|rs|rb|php|swift|kt|kts|scala|lua|pl|r|dart|sh|bash|zsh|sql|css|scss|json|ya?ml|toml|xml|md|txt|vue|svelte)$/i;
const rawHash = s => crypto.createHash('sha256').update(s).digest('hex');
const hash = s => rawHash(s).slice(0, 24);

class CubeError extends Error { }
const oops = msg => { throw new CubeError(msg); };

function langOf(file, text, forced) {
  if (forced) return forced;
  const ext = path.extname(file).toLowerCase();
  if (PY.includes(ext)) return 'py';
  if (JS.includes(ext)) return 'js';
  if (PAGE.includes(ext)) return 'html';
  const bang = /^#!.*\b(python|node|bun|deno)/.exec(text);
  if (bang) return bang[1] === 'python' ? 'py' : 'js';
  if (OTHER.test(file)) oops(`Code Cube reads JavaScript, Python and web pages so far, so it can't build walls from ${path.basename(file)}.\nIf it really is one of those, add --lang js, --lang py or --lang html.`);
  return undefined;
}

function decode(buf, name) {
  if (buf.length > MAX) oops(`${name} is ${(buf.length / 1048576).toFixed(1)} MB. Code Cube opens files up to 2 MB.`);
  if (buf.includes(0)) oops(`${name} doesn't look like a text file.`);
  const raw = buf.toString('utf8');
  if (!Buffer.from(raw, 'utf8').equals(buf)) oops(`${name} isn't saved as UTF-8 text, so saving it here could damage it. Convert it to UTF-8 first.`);
  const bom = raw.charCodeAt(0) === 0xfeff, body = bom ? raw.slice(1) : raw;
  const crlf = (body.match(/\r\n/g) || []).length, all = (body.match(/\n/g) || []).length;
  const eols = body.match(/\r\n|\r|\n/g) || [];
  const eol = eols.length && eols.every(x => x === eols[0]) ? eols[0] : crlf > all / 2 ? '\r\n' : '\n';
  return { text: body.replace(/\r\n?/g, '\n'), bom, eol, eols };
}

const home = () => process.env.CODECUBE_HOME || path.join(os.homedir(), '.codecube');
const pause = ms => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* old runtimes: just go on */ } };

/* Preserve terminators on matched lines. Bound the diff rather than silently
   normalizing a large, ambiguous mixed-ending edit. */
function encode(text, d) {
  if (d.eols.every(e => e === d.eol)) return (d.bom ? '\uFEFF' : '') + text.replace(/\n/g, d.eol);
  const old = d.text.split('\n'), next = text.split('\n'), mapped = new Map();
  let a = 0, x = old.length, y = next.length;
  while (a < x && a < y && old[a] === next[a]) { mapped.set(a, a); a++; }
  while (x > a && y > a && old[x - 1] === next[y - 1]) { mapped.set(--y, --x); }
  const m = x - a, n = y - a;
  if (m && n) {
    if ((m + 1) * (n + 1) > 1000000) oops('This mixed-line-ending edit is too large to preserve safely. Make smaller edits.');
    const width = n + 1, dp = new Uint32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--)
      dp[i * width + j] = old[a + i] === next[a + j] ? 1 + dp[(i + 1) * width + j + 1] : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (old[a + i] === next[a + j]) { mapped.set(a + j, a + i); i++; j++; }
      else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) i++; else j++;
    }
  }
  return (d.bom ? '\uFEFF' : '') + next.map((line, i) => line + (i === next.length - 1 ? '' : d.eols[mapped.get(i)] || d.eol)).join('');
}

/* Stage next to the file; never truncate the original as a fallback.
   The pre-rename check narrows, but cannot eliminate, external-writer races. */
function swapIn(file, data, mode, unchanged) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  let fd, owned = false;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600); owned = true;
    fs.writeFileSync(fd, data);
    try { fs.fsyncSync(fd); } catch (e) { if (!/^(EINVAL|ENOSYS|ENOTSUP|EOPNOTSUPP)$/.test(e.code)) throw e; }
    fs.closeSync(fd); fd = undefined;
    try { fs.chmodSync(tmp, mode & 0o7777); } catch { /* shared storage has no modes */ }
    for (let k = 0; ; k++) {
      if (!unchanged()) return false;
      try { fs.renameSync(tmp, file); owned = false; return true; } catch (e) {
        if (k < 8 && /^(EPERM|EACCES|EBUSY)$/.test(e.code)) { pause(25 * (k + 1)); continue; }
        throw e;
      }
    }
  } catch (e) {
    if (e instanceof CubeError) throw e;
    if (e.code === 'ENOSPC') oops('The disk is full, so nothing was saved.');
    oops(`Could not safely replace ${path.basename(file)} (${e.code || e.message}). Check folder permissions or file locks and try again.`);
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { }
    if (owned) try { fs.unlinkSync(tmp); } catch { }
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
    const was = this.hash; Object.assign(this, d); this.logicalHash = hash(this.text); this.hash = this.rawHash = rawHash(buf); this.gone = false;
    if (was && was !== this.hash) for (const f of [...this.subs]) f();
    return this;
  }
  /* base is the version the change was made on. If the disk has moved on since, nothing is written. */
  save(text, base) {
    if (typeof base !== 'string' || !/^[a-f0-9]{64}$/.test(base)) oops('Missing or invalid base version hash. Reopen the file before saving.');
    text = String(text).replace(/\r\n?/g, '\n');
    let before, st;
    try { st = fs.lstatSync(this.file); if (!st.isFile()) oops('The original file was replaced. Reopen it before saving.'); before = fs.readFileSync(this.file); }
    catch (e) { if (e instanceof CubeError) throw e; if (e.code === 'ENOENT') oops(`${this.name} was deleted outside. Reopen or restore it before saving.`); oops(`Can't read ${this.name} (${e.code}).`); }
    const conflict = () => { this.read(); return { ok: false, text: this.text, hash: this.hash }; };
    if (rawHash(before) !== base) return conflict();
    const d = decode(before, this.name);
    if (d.text === text) { this.read(); return { ok: true, hash: this.hash }; }
    const data = Buffer.from(encode(text, d), 'utf8');
    if (decode(data, this.name).text !== text) oops('This edit cannot be encoded without changing the text.');
    this.backup(before);
    const unchanged = () => {
      try { const current = fs.lstatSync(this.file); if (!current.isFile()) oops('The original file was replaced. Reopen it before saving.'); return this.stamp(current) === this.stamp(st) && current.mode === st.mode && fs.readFileSync(this.file).equals(before); }
      catch (e) { if (e.code === 'ENOENT') oops(`${this.name} was deleted outside. Reopen or restore it before saving.`); throw e; }
    };
    if (!swapIn(this.file, data, st.mode, unchanged)) return conflict();
    this.read();
    if (this.rawHash !== rawHash(data)) oops(`${this.name} changed during or after saving. Check the file and your backup at ${this.lastBackup || home()}.`);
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

/* Code files in a folder, a few levels down at most, newest first. */
function listCode(dir, limit = 60) {
  const out = [], skip = /^(node_modules|\.|__pycache__|venv|env|dist|build|site-packages|coverage|vendor)/;
  let seen = 0; const walk = (d, deep) => {
    let k; try { k = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of k) {
      if (skip.test(f.name)) continue; const p = path.join(d, f.name);
      if (f.isDirectory()) { if (deep < 4 && seen++ < 400) walk(p, deep + 1); } else if ([...JS, ...PY, ...PAGE].includes(path.extname(f.name).toLowerCase()) && !/\.min\.js$/.test(f.name)) { try { const st = fs.statSync(p); if (st.size <= MAX) out.push([st.mtimeMs, p]); } catch { } }
    }
  };
  walk(dir, 0); return out.sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
}

/* the same list as paths from the folder: the folder's own files first, then folder by folder */
function idsIn(dir, first) {
  const id = f => path.relative(dir, f).split(path.sep).join('/'), l = listCode(dir, 300).map(id), me = id(first); if (!l.includes(me)) l.push(me);
  const at = f => [path.posix.dirname(f), path.posix.basename(f)]; return l.sort((a, b) => { const [x, p] = at(a), [y, q] = at(b); return (x === '.' ? -1 : 0) - (y === '.' ? -1 : 0) || x.localeCompare(y) || p.localeCompare(q); });
}

module.exports = { Doc, CubeError, listCode, idsIn, langOf, home, hash, rawHash, decode, MAX };
