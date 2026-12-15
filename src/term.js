'use strict';
/* The cube inside the terminal. Same walls, same colors, no browser needed. */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const E = require('./engine.js'), { Doc, idsIn } = require('./files.js'), { Screen, Keys, colorMode, width, clip, clean, mix } = require('./screen.js'), { run, python } = require('./run.js');

/* each wall: background, text, values, quiet text */
const DARK = [['#33232f', '#ffede3', '#ffb27a', '#bda9ad'], ['#8a470d', '#fff3e6', '#ffdcae', '#f3dcc4'], ['#8f2310', '#ffffff', '#ffe3a1', '#f2d2cb'], ['#66102f', '#ffffff', '#ffc9a3', '#dfbfc9'], ['#450d33', '#ffffff', '#ffb8a0', '#cdb6c6'], ['#1a0612', '#fff3ec', '#ffb8a0', '#b9a8ac']];
const LIGHT = [['#ffffff', '#1e0a16', '#a52d06', '#6a5a64'], ['#ff9d3b', '#1e0a16', '#641200', '#4b271d'], ['#c22d16', '#ffffff', '#ffe3a1', '#fde4df'], ['#8c1039', '#ffffff', '#ffc9a3', '#f0cbd7'], ['#4a0a33', '#ffffff', '#ffb8a0', '#d3b9ca'], ['#220818', '#fff3ec', '#ffb8a0', '#c4b3b9']];
const YEL = { bg: '#ffcf1f', fg: '#1e0a16', b: true, mark: true }, BLUE = { bg: '#2f6bff', fg: '#ffffff', b: true, mark: true }, PLAIN = { door: true };
const sleep = ms => new Promise(f => setTimeout(f, ms)), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const words = (s, w) => { const out = []; for (const l of String(s).split('\n')) { let cur = ''; for (const x of l.split(' ')) { if (cur && width(cur) + 1 + width(x) > w) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; while (width(cur) > w) { let k = 1; while (width(cur.slice(0, k + 1)) <= w) k++; out.push(cur.slice(0, k)); cur = cur.slice(k); } } out.push(cur); } return out; };

/* rows of the map: every piece once in full, later visits just by name */
function mapRows(M) {
  const rows = [], done = new Set();
  const walk = (id, deep, up, bars) => {
    const again = done.has(id) && id !== 0; rows.push({ id, up, deep, bars, again }); if (again) return; done.add(id);
    const kids = [], have = new Set(); for (const d of M.nodes[id].doors) { const key = d.to === null ? '?' + d.name : d.to; if (have.has(key) || d.to === id) continue; have.add(key); kids.push(d); }
    kids.forEach((d, i) => { const b = [...bars, i === kids.length - 1]; if (d.to === null) rows.push({ id: null, name: d.name, up: id, deep: deep + 1, bars: b }); else if (deep < 60) walk(d.to, deep + 1, id, b); });
  };
  walk(0, 0, null, []); return rows;
}
const twig = b => b.slice(0, -1).map(last => last ? '  ' : '│ ').join('') + (b.length ? (b[b.length - 1] ? '└ ' : '├ ') : '');
const lineWord = n => `${n} ${n === 1 ? 'line' : 'lines'}`;

class Term {
  constructor(doc, { stdin = process.stdin, stdout = process.stdout, light = false, mouse = true, motion = true, color, openWeb, root = path.dirname(doc.shown), only = false, ask = false, env = process.env } = {}) {
    Object.assign(this, { doc, stdin, stdout, mouse, motion, openWeb, root, only, env }); this.pal = light ? LIGHT : DARK;
    this.s = new Screen(stdout, color || colorMode(env, !!stdout.isTTY)); this.keys = new Keys(e => this.push(e));
    this.litBy = new Map(); this.path = []; this.u = 0; this.scr = new Map(); this.view = 'wall'; this.undo = []; this.trace = null; this.hits = []; this.queue = []; this.busy = false; this.note = null; this.sel = 0; this.find = ''; this.fly = null; this.wheel = { t: 0, n: 0, mode: null };
    this.load(doc.text, ['Front']); if (ask) this.showFiles();
  }
  load(text, names) {
    this.M = E.addDoors(E.analyze(text, this.doc.lang)); this.base = this.doc.hash; const p = E.samePath(this.M, names || this.path.slice(0, this.u + 1).map(x => this.M0.nodes[x.id].name));
    this.u = p.length - 1; this.path = E.extendPath(this.M, this.litBy, p); this.M0 = this.M; this.rows = null; if (this.trace && this.trace.src !== this.M.src) this.trace = null;
  }
  node(i = this.u) { return this.M.nodes[this.path[i].id]; }
  wall(d) { return this.pal[d < 6 ? d : d % 2 ? 5 : 4]; }

  /* ---- life of the screen ---- */
  start() {
    return new Promise(done => {
      this.done = done; this.on = true;
      this.onData = d => this.keys.feed(typeof d === 'string' ? d : d.toString('utf8')); this.onSize = () => { this.size(); this.draw(); };
      this.enter(); this.stdout.on('resize', this.onSize);
      this.listen();
      this.bye = () => this.leave(); process.on('exit', this.bye);
      this.crash = e => { this.leave(); console.error(`Code Cube hit a problem it didn't expect: ${e && e.message}\nYour file is as you last saved it.`); if (process.env.CODECUBE_DEBUG) console.error(e); process.exit(2); }; if (this.stdout === process.stdout) process.on('uncaughtException', this.crash);
      this.stdin.on('end', this.onEnd = () => this.quit());
      this.onSig = () => this.quit(); for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, this.onSig);
      this.size(); this.draw();
    });
  }
  listen() {
    this.offDoc = this.doc.on(() => { if (this.doc.hash !== this.base && !this.saving) { this.undo = []; this.load(this.doc.text); this.say('The file changed outside. This is the new version.'); } });
    this.offWatch = this.doc.watch(w => { if (w === 'gone') this.say(`${this.doc.name} was deleted. Reopen or restore it before saving.`); });
  }
  enter() { this.up = true; this.stdin.setRawMode?.(true); this.stdin.setEncoding?.('utf8'); this.stdin.on('data', this.onData); this.stdin.resume(); this.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?7l' + (this.mouse ? '\x1b[?1000h\x1b[?1006h' : '') + '\x1b[2J'); this.s.was = null; }
  leave() { if (!this.up) return; this.up = false; this.stdin.removeListener('data', this.onData); try { this.stdin.setRawMode?.(false); } catch { } this.stdin.pause(); const bye = (this.mouse ? '\x1b[?1006l\x1b[?1000l' : '') + '\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l'; if (this.stdout === process.stdout) try { fs.writeSync(1, bye); } catch { this.stdout.write(bye); } else this.stdout.write(bye); }
  quit() { if (!this.on) return; this.on = false; clearTimeout(this.noteT); this.job?.stop(); this.leave(); this.offDoc(); this.offWatch(); this.stdout.removeListener('resize', this.onSize); process.removeListener('exit', this.bye); process.removeListener('uncaughtException', this.crash); this.stdin.removeListener('end', this.onEnd); for (const s of ['SIGTERM', 'SIGHUP']) process.removeListener(s, this.onSig); this.done(); }
  size() { this.s.resize(Math.max(1, this.stdout.columns || 80), Math.max(1, this.stdout.rows || 24)); this.s.was = null; if (this.up) this.stdout.write('\x1b[0m\x1b[2J'); }
  say(msg, ms = 7000) { clearTimeout(this.noteT); this.note = msg; if (ms) { this.noteT = setTimeout(() => { this.note = null; this.draw(); }, ms); this.noteT.unref?.(); } this.draw(); }
  push(e) { this.queue.push(e); if (!this.busy) this.drain(); }
  async drain() { this.busy = true; try { while (this.queue.length && this.on) await this.key(this.queue.shift()); } catch (e) { this.say(e.message); } this.busy = false; }

  /* ---- drawing ---- */
  layout() { const { cols, rows } = this.s, edge = Math.min(cols < 60 ? 2 : 3, Math.ceil((this.M.L - 1) / 2)); return { x: 1, y: 1, w: Math.min(cols - 1 - edge, 112), h: rows - 4, edge }; }
  draw() {
    if (!this.up || this.fly) return; const s = this.s, { cols, rows } = s; s.clear(); this.hits = [];
    if (cols < 26 || rows < 9) { s.text(0, 0, clip('Window too small', cols), null); s.flush(); return; }
    if (this.view === 'help') this.drawHelp(); else if (this.view === 'map' || this.view === 'files') this.drawMap(); else this.drawWall();
    this.drawFoot(); s.flush();
  }
  tabs() {
    const s = this.s, name = i => ` ${clean(this.node(i).name)} `; let a = 0; const w = i => width(name(i)), room = s.cols - 2;
    let sum = 0; for (let i = 0; i <= this.u; i++) sum += w(i); while (sum > room && a < this.u) sum -= w(a++);
    let x = 1; if (a) { s.text(0, 0, '‹', null); } for (let i = a; i < this.path.length && x < s.cols - 2; i++) { const c = this.wall(this.node(i).depth), on = i === this.u && this.view === 'wall', t = clip(name(i), s.cols - 1 - x), x0 = x; x = s.text(x, 0, t, { bg: c[0], fg: on ? c[1] : c[3], b: on, mark: on }); this.hits.push({ x: x0, y: 0, w: x - x0, h: 1, go: () => this.to(i) }); }
  }
  /* code lines, wrapped to fit, with the doors marked */
  wrap(n, lit, w) {
    const out = [], by = new Map(); n.doors.forEach((d, k) => { if (d.kind === 'call') by.set(d.s, k); }); const src = n.text.split('\n'); let row = null, used = 0, line = 0;
    const hang = () => Math.min(Math.floor(w / 2), src[line].match(/^\s*/)[0].replace(/\t/g, '  ').length + 2);
    const fresh = first => { row = { n: line, first, bits: [] }; used = 0; if (!first) { row.pad = hang(); used = row.pad; } out.push(row); }; fresh(true);
    for (const t of n.toks) t.v.split('\n').forEach((p, j) => {
      if (j) { line++; fresh(true); } p = clean(p.replace(/\r/g, '')); if (!p) return; const d = by.get(t.s), k = d !== undefined ? 'door' : t.t, pw = width(p);
      if (used + pw > w && used > hang() && pw <= w - hang() && t.t !== 'ws') fresh(false);
      let rest = p; while (rest) { let cut = ''; for (const c of rest) { if (used + width(cut + c) > w) break; cut += c; } if (!cut) { if (used <= hang() && !row.bits.length) break; fresh(false); continue; } row.bits.push({ t: cut, k, d }); used += width(cut); rest = rest.slice(cut.length); if (rest) fresh(false); }
    });
    let part = null; n.doors.forEach((d, k) => { if (d.kind === 'call') return; if (part !== d.kind) { part = d.kind; out.push({ bits: [] }, { bits: [{ t: d.kind === 'kid' ? 'Inside it' : n.text.trim() ? 'Not called from this wall' : 'Pieces in this file', k: 'b' }] }); } const t = this.M.nodes[d.to], name = clip(clean(t.name), w), more = t.kind === 'class' || t.kind === 'style' ? '' : clip(`(${clean(t.params.join(', '))})`, Math.max(2, w - width(name))), left = w - width(name) - width(more); out.push({ bits: [{ t: name, k: 'door', d: k }, { t: more + (t.route && left > 5 ? clip(` ${clean(t.route)}`, left) : ''), k: 'com' }] }); });
    for (const r of out) r.lit = r.bits.some(b => b.d === lit && lit >= 0); return out;
  }
  tray(n, w, most) {
    const L = [], t = this.trace && this.trace.src === this.M.src ? this.trace : null, add = (s, k) => { for (const l of words(clean2(s), w)) L.push({ t: l, k }); };
    if (n.empty) { add('Nothing is behind this name yet.', 'b'); add('Press e to write it.', ''); return L; }
    if (!t) return L; const bad = t.bad;
    if (bad && bad.id === n.id) add(bad.msg, 'b');
    if (!n.id) { if (t.prints.length) { const l = t.prints.map(p => p.text); L.push({ t: 'Printed', k: 'b' }); const keep = Math.max(1, most - L.length - (bad ? 2 : 0)), all = l.flatMap(x => words(clean2(x), w)); if (all.length > keep) L[L.length - 1].t = `Printed (last ${keep} of ${all.length})`; for (const x of all.slice(-keep)) L.push({ t: x, k: '' }); } if (bad && bad.id) add(`It stopped on the ${this.M.nodes[bad.id].name} wall.`, 'b'); return L; }
    const c = t.calls.filter(k => k && k.id === n.id); if (c.length) { L.push({ t: 'Last run', k: 'b' }); for (const k of c.slice(0, 3)) add(`${n.name}(${k.args}) → ${k.err !== undefined ? 'stopped' : k.ret === undefined ? '…' : E.said(k.ret)}`, ''); if (c.length > 3) L.push({ t: `and ${c.length - 3} more`, k: 'q' }); }
    return L;
  }
  drawWall(i = this.u) {
    const s = this.s, n = this.node(i), c = this.wall(n.depth), { x, y, w, h, edge } = this.layout(), lit = this.path[i].door, gut = Math.max(4, String(n.rows).length + 2), cw = w - gut - 1; this.tabs();
    const ink = { bg: c[0], fg: c[1] }, quiet = { bg: c[0], fg: c[3], dim: true }, bold = { ...ink, b: true };
    s.box(x, y, w, h, ink);
    /* the walls behind, showing at the side and the bottom */
    const left = Math.min(edge * 2, this.M.L - 1 - n.depth), back = k => k <= left ? this.wall(n.depth + k)[0] : undefined;
    if (s.color !== 'none') { for (let e = 0; e < edge; e++) { const a = back(e * 2 + 1), b = back(e * 2 + 2); if (a) for (let r = y + 1 + e; r < y + h + (e === 0 ? 1 : 0); r++) if (r < y + h) s.text(x + w + e, r, '▌', { fg: a, bg: b }); } if (left) { const a = back(1); s.text(x + 1, y + h, '▀'.repeat(w - 1 + (left > 1 ? 1 : 0)), { fg: a }); } }
    const rows = this.wrap(n, lit, cw), tr = this.tray(n, w - 3, Math.max(3, Math.floor(h * .5))), th = tr.length ? Math.min(tr.length, Math.max(2, Math.floor(h * .55))) : 0, ch = h - th, oops = this.trace && this.trace.src === this.M.src && this.trace.bad && this.trace.bad.id === n.id ? this.trace.bad.row : -1;
    this.rowsNow = rows; this.chNow = ch; let top = clamp(this.scr.get(n.id) || 0, 0, Math.max(0, rows.length - ch)); this.scr.set(n.id, top);
    this.doorAt = null;
    for (let r = 0; r < ch && top + r < rows.length; r++) {
      const q = rows[top + r], yy = y + r, er = q.n === oops && oops >= 0, bg = er ? { ...ink, bg: mix(c[1], c[0], .18) } : ink; if (er) s.box(x, yy, w, 1, bg);
      if (q.first) s.text(x, yy, (er ? '!' : q.lit ? '→' : String(q.n + 1)).padStart(gut - 1), er || q.lit ? { ...bg, b: true } : { ...quiet, bg: bg.bg }); else if (q.lit) s.text(x, yy, '→'.padStart(gut - 1), bold);
      let xx = x + gut + (q.pad || 0); const doors = [];
      for (const b of q.bits) {
        if (b.k === 'door') { const d = n.doors[b.d], dw = d.to === null ? null : this.wall(this.M.nodes[d.to].depth), st = b.d === lit ? YEL : dw ? { bg: dw[0], fg: dw[1], b: true, door: true } : { ...bg, u: true, b: true }; const x0 = xx; xx = s.text(xx, yy, b.t, st); doors.push({ x: x0, w: xx - x0, d: b.d }); if (b.d === lit && !this.doorAt) this.doorAt = { x: x0, y: yy, w: xx - x0 }; }
        else xx = s.text(xx, yy, b.t, b.k === 'kw' || b.k === 'tag' || b.k === 'b' ? { ...bg, b: true } : b.k === 'str' || b.k === 'num' ? { ...bg, fg: c[2] } : b.k === 'com' ? { ...quiet, bg: bg.bg } : bg);
      }
      if (doors.length) this.hits.push({ x, y: yy, w, h: 1, go: e => { const d = doors.reduce((a, b) => dist(b, e.x) < dist(a, e.x) ? b : a); return this.enterDoor(d.d); } });
    }
    if (top + ch < rows.length) { const t = ` ${rows.length - top - ch} more below `; s.text(x + w - width(t) - 1, y + ch - 1, t, { bg: mix(c[1], c[0], .25), fg: c[1] }); }
    if (top > 0) { const t = ` ${top} above `; s.text(x + w - width(t) - 1, y, t, { bg: mix(c[1], c[0], .25), fg: c[1] }); }
    if (th) { const bg = mix(c[1], c[0], .12); s.box(x, y + ch, w, th, { bg, fg: c[1] }); tr.slice(0, th).forEach((l, k) => s.text(x + 2, y + ch + k, l.t, { bg, fg: l.k === 'q' ? c[3] : c[1], b: l.k === 'b' }, w - 3)); }
  }
  /* the other code files in the folder */
  here() { return path.relative(this.root, this.doc.shown).split(path.sep).join('/'); }
  showFiles() { const me = this.here(); this.files = this.only ? [me] : idsIn(this.root, this.doc.shown); this.view = 'files'; this.find = ''; this.finding = false; this.note = null; this.mtop = 0; this.sel = Math.max(0, this.files.indexOf(me)); }
  openFile(id) {
    if (id !== this.here()) { const doc = new Doc(path.join(this.root, id)); this.offDoc(); this.offWatch(); this.doc = doc; this.undo = []; this.trace = null; this.okRun = false; this.litBy = new Map(); this.scr = new Map(); this.load(doc.text, ['Front']); this.listen(); }
    this.view = 'wall'; this.finding = false; this.find = ''; this.sel = 0; this.say(`Opened ${id}.`, 3000);
  }
  mapList() { if (this.view === 'files') { const q = this.find.toLowerCase(); return this.files.filter(f => f.toLowerCase().includes(q)).map(file => ({ file, bars: [] })); } if (!this.rows) this.rows = mapRows(this.M); const q = this.find.toLowerCase(); if (!q) return this.rows; const seen = new Set(); return this.rows.filter(r => r.id !== null && !seen.has(r.id) && seen.add(r.id) && this.M.nodes[r.id].name.toLowerCase().includes(q)).map(r => ({ ...r, bars: [], flat: true })); }
  drawMap() {
    const s = this.s, rows = this.mapList(), h = s.rows - 4; s.text(1, 0, this.finding ? clip(`Find: ${this.find}_`, s.cols - 2) : clip(this.view === 'files' ? `Files in ${clean(path.basename(path.resolve(this.root)))}` : `${clean(this.doc.name)}  ${this.M.L} ${this.M.L === 1 ? 'wall' : 'walls'}, ${this.M.nodes.length} ${this.M.nodes.length === 1 ? 'piece' : 'pieces'}`, s.cols - 2), { b: true });
    this.sel = clamp(this.sel, 0, Math.max(0, rows.length - 1)); let top = this.mtop || 0; if (this.sel < top + 1) top = this.sel - 1; if (this.sel > top + h - 2) top = this.sel - h + 2; this.mtop = top = clamp(top, 0, Math.max(0, rows.length - h));
    if (!rows.length) s.text(2, 2, this.view === 'files' ? 'No file has that name.' : 'No wall has that name.', null);
    for (let r = 0; r < h && top + r < rows.length; r++) {
      const q = rows[top + r], y = 2 + r, on = top + r === this.sel && !this.lit;
      if (q.file) {
        const me = q.file === this.here(), w = this.wall(1), name = clean(path.posix.basename(q.file)), dir = clean(path.posix.dirname(q.file)); let x = s.text(0, y, on ? '→' : ' ', { b: true }); x = s.text(x + 1, y, clip(` ${name} `, s.cols - x - 2), on ? YEL : me ? { bg: w[0], fg: w[1], b: true, door: true } : { door: true });
        const info = (dir === '.' ? '' : ` in ${dir}`) + (me ? ' open now' : ''); if (x + 4 < s.cols) s.text(x, y, clip(info, s.cols - x - 1), { fg: '#9a8a90', dim: true }); this.hits.push({ x: 0, y, w: s.cols, h: 1, go: () => { this.sel = top + r; return this.openRow(q); } }); continue;
      }
      const c = q.id === null ? null : this.wall(this.M.nodes[q.id].depth), hot = this.lit && (q.id === 0 || this.lit.has(q.up + '>' + q.id)) && q.id !== null && (q.id !== 0 || this.lit.size);
      let x = s.text(0, y, on ? '→' : ' ', { b: true }); x = s.text(x + 1, y, twig(q.bars).slice(0, Math.max(0, s.cols - 16)), { fg: '#8a7a80', dim: true });
      const name = q.id === null ? q.name : this.M.nodes[q.id].name; x = s.text(x, y, clip(` ${clean(name)} `, s.cols - x - 1), hot ? BLUE : on ? YEL : c ? { bg: c[0], fg: c[1], door: true } : { u: true });
      const n = q.id === null ? null : this.M.nodes[q.id], info = q.id === null ? ' not written yet' : n.empty ? ' empty' : q.again ? ' shown above' : n.route ? ` ${clean(n.route)}` : ` ${lineWord(n.rows)}`; if (x + width(info) < s.cols) s.text(x, y, info, { fg: '#9a8a90', dim: true });
      this.hits.push({ x: 0, y, w: s.cols, h: 1, go: () => { this.sel = top + r; return this.openRow(q); } });
    }
  }
  drawHelp() {
    const s = this.s, L = [['→  Enter', 'go in through the marked name'], ['←', 'come back out'], ['↑ ↓', 'mark another name, or scroll'], ['e', 'edit this wall, saves to the file'], ['r', 'run the program, light up each call'], ['m', 'map of every wall'], ['/', 'find a wall by name'], ...(this.only ? [] : [['f', 'switch to another file']]), ['u', 'undo the last change'], ...(this.openWeb ? [['o', 'open the 3D cube in the browser']] : []), ['q', 'quit']];
    s.text(1, 0, 'How to move around', { b: true }); let y = 2; for (const [k, t] of L) { s.text(2, y, k, { b: true }); const l = words(t, s.cols - 13); l.forEach((x, i) => s.text(12, y + i, x, null)); y += l.length; if (y > s.rows - 5) break; }
    if (this.mouse && y < s.rows - 5) words('On a phone, swipe up to go in, swipe down to come out, and tap any name.', s.cols - 4).forEach((l, i) => s.text(2, y + 1 + i, l, null));
  }
  drawFoot() {
    const s = this.s, y = s.rows - 2, d = this.node().doors[this.path[this.u].door]; let t = this.note;
    if (this.asking) t = this.asking.q; else if (!t) t = this.view === 'map' || this.view === 'files' ? (this.finding ? 'Type a name, then Enter.' : '↑ ↓ to pick, Enter to open.') : this.view === 'help' ? 'Press any key to go back.' : d ? (d.to === null ? `${d.name} isn't written yet. Enter makes a wall for it.` : `→ goes into ${this.M.nodes[d.to].name}. ? for help.`) : 'This is as deep as it goes. ← to come out.';
    const L = words(clean(t), s.cols - 2).slice(0, 2); if (L.length > 1) { s.box(0, y - 1, s.cols, 1, null); L.forEach((l, i) => s.text(1, y - 1 + i, l, { b: !!this.note || !!this.asking })); } else s.text(1, y, L[0] || '', { b: !!this.note || !!this.asking });
    const B = this.asking ? [['Yes', BLUE, () => this.answer(true)], ['No', YEL, () => this.answer(false)]] : this.job || this.playing ? [['Stop', BLUE, () => this.key({ k: 'esc' })]] : [['Out', YEL, () => this.key({ k: 'left' })], ['In', YEL, () => this.key({ k: 'right' })], ['Edit', YEL, () => this.edit()], ['Run', BLUE, () => this.runIt()], ['Map', YEL, () => this.toggleMap()], ...(this.only ? [] : [['Files', YEL, () => this.toggleFiles()]]), ['Quit', YEL, () => this.quit()]];
    const need = B.reduce((a, b) => a + b[0].length + 2, 0) + B.length - 1, tight = need > s.cols - 1; let x = tight ? 0 : 1;
    for (const [w, st, go] of B) { const x0 = x; x = s.text(x, s.rows - 1, tight ? `${w}` : ` ${w} `, st); this.hits.push({ x: x0, y: s.rows - 1, w: x - x0, h: 1, go }); x += 1; }
  }

  /* ---- moving ---- */
  async to(i) {
    i = clamp(i, 0, this.path.length - 1); this.view = 'wall'; this.note = null; const from = this.u; if (i === from) return this.draw();
    const anim = this.motion && Math.abs(i - from) === 1 && this.s.color !== 'none' && this.s.cols >= 26 && this.s.rows >= 9; let a = this.doorAt, inward = i > from;
    if (!inward) { this.u = i; if (anim) { this.show(i); this.s.clear(); this.drawWall(i); a = this.doorAt; this.u = from; } } else this.scr.delete(this.path[i].id);
    if (anim && a) {
      const L = this.layout(), deep = this.wall(this.node(inward ? i : from).depth), steps = [.3, .62, .86]; this.fly = true; if (!inward) { this.u = i; }
      for (const t of inward ? steps : steps.slice().reverse()) {
        if (!inward) { this.s.clear(); this.hits = []; this.drawWall(i); }
        const x = Math.round(a.x + (L.x - a.x) * t), y = Math.round(a.y + (L.y - a.y) * t), w = Math.round(a.w + (L.w - a.w) * t), h = Math.max(1, Math.round(1 + (L.h - 1) * t)); this.s.box(x, y, w, h, { bg: deep[0] }); this.s.flush(); await sleep(26);
      }
      this.fly = null;
    }
    this.u = i; this.show(i); this.draw();
  }
  /* scroll so the marked name can be seen */
  show(i = this.u) { const n = this.node(i), { w, h } = this.layout(), rows = this.wrap(n, this.path[i].door, w - Math.max(4, String(n.rows).length + 2) - 1), k = rows.findIndex(r => r.lit), t = this.scr.get(n.id) || 0, ch = this.chNow || h; if (k >= 0 && (k < t || k >= t + Math.min(ch, h) - 1)) this.scr.set(n.id, Math.max(0, k - Math.floor(h / 3))); }
  async enterDoor(k) {
    const n = this.node(), d = n.doors[k]; if (!d) return; this.mark(k); if (d.to === null) return this.newWall(d);
    if (this.path.length === this.u + 1) this.path = E.extendPath(this.M, this.litBy, [...this.path, { id: d.to }]); return this.to(this.u + 1);
  }
  mark(k) { const n = this.node(), d = n.doors[k]; if (this.path[this.u].door === k) return; if (d.to !== null) this.litBy.set(n.name, this.M.nodes[d.to].name); this.path = E.extendPath(this.M, this.litBy, [...this.path.slice(0, this.u), { id: n.id, door: k }]); }
  step(dir) {
    const n = this.node(), rows = this.rowsNow || [], ch = this.chNow || 1, t = this.scr.get(n.id) || 0, max = Math.max(0, rows.length - ch), order = []; rows.forEach((r, y) => r.bits.forEach(b => { if (b.d !== undefined && !order.some(o => o.d === b.d)) order.push({ d: b.d, y }); }));
    const at = order.findIndex(o => o.d === this.path[this.u].door), next = order[at + dir]; if (next && next.y >= t && next.y < t + ch) this.mark(next.d); else if (dir > 0 ? t < max : t > 0) { this.scr.set(n.id, clamp(t + dir * Math.max(1, Math.floor(ch / 2)), 0, max)); const nt = this.scr.get(n.id); if (next && next.y >= nt && next.y < nt + ch) this.mark(next.d); } else if (next) this.mark(next.d); this.draw();
  }
  scroll(by) { const n = this.node(), max = Math.max(0, (this.rowsNow || []).length - this.chNow), t = this.scr.get(n.id) || 0, v = clamp(t + by, 0, max); this.scr.set(n.id, v); this.draw(); return v !== t; }
  async open(id) { const k = this.path.findIndex(x => x.id === id); if (k < 0) { const p = E.pathTo(this.M, id); if (!p) return; p.forEach((x, i) => { if (i + 1 < p.length) this.litBy.set(this.M.nodes[x.id].name, this.M.nodes[p[i + 1].id].name); }); this.u = p.length - 1; this.path = E.extendPath(this.M, this.litBy, p); } else this.u = k; this.view = 'wall'; this.finding = false; this.find = ''; this.show(); this.draw(); }
  openRow(q) { if (!q) return; if (q.file) return this.openFile(q.file); if (q.id === null) return this.open(q.up).then(() => { const k = this.node().doors.findIndex(d => d.to === null && d.name === q.name); if (k >= 0) { this.mark(k); this.draw(); } }); return this.open(q.id); }
  toggleFiles() { if (this.view === 'files') { this.view = 'wall'; this.finding = false; this.find = ''; } else this.showFiles(); this.draw(); }
  toggleMap() { if (this.view === 'map') { this.view = 'wall'; this.finding = false; this.find = ''; } else { this.view = 'map'; this.find = ''; const id = this.path[this.u].id; this.sel = Math.max(0, this.mapList().findIndex(r => r.id === id)); } this.note = null; this.draw(); }

  async key(e) {
    if (e.k === 'ctrl' && e.c === 'c') return this.quit();
    if (e.k === 'ctrl' && e.c === 'l') { this.s.was = null; return this.draw(); }
    if (e.k === 'ctrl' && e.c === 'z' && process.platform !== 'win32' && this.stdout === process.stdout) { this.leave(); process.once('SIGCONT', () => { this.enter(); this.size(); this.draw(); }); process.kill(process.pid, 'SIGTSTP'); return; }
    if (e.k === 'click') { const h = this.hits.slice().reverse().find(h => e.x >= h.x && e.x < h.x + h.w && e.y >= h.y && e.y < h.y + h.h); if (h) return h.go(e); if (this.view === 'help') { this.view = 'wall'; this.draw(); } return; }
    if (this.asking) { const c = (e.c || '').toLowerCase(); if (c === 'y' || e.k === 'enter') return this.answer(true); if (c === 'n' || c === 'q' || e.k === 'esc') return this.answer(false); return; }
    if (this.playing) { this.playing = false; return; }
    if (this.view === 'help') { this.view = 'wall'; return this.draw(); }
    if (e.k === 'wheel') return this.swipe(e.d);
    const c = e.k === 'char' ? e.c : '';
    if (this.view === 'files' && !this.finding && ('fm'.includes(c || '-') || e.k === 'esc' || e.k === 'left' || e.k === 'back')) return c === 'm' ? this.toggleMap() : this.toggleFiles();
    if (this.view === 'files' && !this.finding && 'reuo'.includes(c || '-')) return;
    if (this.view === 'map' || this.view === 'files') {
      if (this.finding) { if (e.k === 'char') { this.find += c; this.sel = 0; return this.draw(); } if (e.k === 'back') { this.find = this.find.slice(0, -1); this.sel = 0; return this.draw(); } if (e.k === 'esc') { this.finding = false; this.find = ''; this.view = 'wall'; return this.draw(); } }
      if (e.k === 'up' || c === 'k') this.sel--; else if (e.k === 'down' || c === 'j') this.sel++; else if (e.k === 'pgup') this.sel -= 10; else if (e.k === 'pgdn') this.sel += 10; else if (e.k === 'home') this.sel = 0; else if (e.k === 'end') this.sel = 1e6;
      else if (e.k === 'enter' || e.k === 'right') return this.openRow(this.mapList()[this.sel]); else if (c === 'r') return this.runIt(); else if (c === '/') { this.finding = true; this.sel = 0; } else if (c === 'q') return this.quit(); else if (c === '?') { this.view = 'help'; return this.draw(); } else if (c === 'e') { const q = this.mapList()[this.sel]; if (!q || q.id === null) return; await this.open(q.id); return this.edit(); } else if (c === 'u') return this.back(); else if (c === 'o' && this.openWeb) return this.say(this.openWeb()); else if (c === 'f' && !this.only) return this.toggleFiles(); else if (c === 'm' || e.k === 'esc' || e.k === 'left' || e.k === 'back') return this.toggleMap();
      return this.draw();
    }
    this.note = null;
    if (e.k === 'right' || e.k === 'enter' || c === 'l') { const d = this.path[this.u].door; return this.node().doors[d] ? this.enterDoor(d) : this.draw(); }
    if (e.k === 'left' || e.k === 'back' || e.k === 'esc' || c === 'h') return this.u ? this.to(this.u - 1) : this.draw();
    if (e.k === 'down' || c === 'j' || e.k === 'tab') return this.step(1); if (e.k === 'up' || c === 'k') return this.step(-1);
    if (e.k === 'pgdn' || c === ' ') return this.scroll(this.chNow - 1); if (e.k === 'pgup' || c === 'b') return this.scroll(1 - this.chNow); if (e.k === 'home') return this.scroll(-1e6); if (e.k === 'end') return this.scroll(1e6);
    if (c === 'e') return this.edit(); if (c === 'r') return this.runIt(); if (c === 'm') return this.toggleMap(); if (c === 'f' && !this.only) return this.toggleFiles(); if (c === '/') { this.toggleMap(); this.finding = true; this.sel = 0; return this.draw(); }
    if (c === 'u') return this.back(); if (c === 'o' && this.openWeb) { this.say(this.openWeb()); return; } if (c === '?') { this.view = 'help'; return this.draw(); } if (c === 'q') return this.quit();
    this.draw();
  }
  /* one swipe sends a burst of wheel steps: scroll while there is more, and only a new swipe goes through the wall */
  swipe(d) {
    if (this.view === 'map' || this.view === 'files') { this.sel += d; return this.draw(); } const w = this.wheel, now = Date.now(); if (now - w.t > 260 || Math.sign(w.n || d) !== d) { w.n = 0; const n = this.node(), t = this.scr.get(n.id) || 0, max = Math.max(0, (this.rowsNow || []).length - this.chNow); w.mode = (d > 0 ? t < max : t > 0) ? 'scroll' : 'walk'; } w.t = now; w.n += d;
    if (w.mode === 'scroll') return this.scroll(d * 2); if (w.mode === 'walk' && Math.abs(w.n) === 3) { w.mode = 'spent'; return this.key({ k: d > 0 ? 'right' : 'left' }); }
  }

  /* ---- changing the file ---- */
  commit(src, msg) {
    const was = this.M.src; this.saving = true;
    try { const r = this.doc.save(src, this.base); if (!r.ok) { this.undo = []; this.load(this.doc.text); this.say('The file changed at the same moment, so nothing was saved. Try again on this version.'); return false; } this.undo.push(was); if (this.undo.length > 60) this.undo.shift(); this.load(src); this.say(msg); return true; }
    catch (e) { this.say(e.message, 0); return false; } finally { this.saving = false; }
  }
  back() { const s = this.undo.pop(); if (s === undefined) return this.say('Nothing to undo.'); if (this.commit(s, 'Undone.')) this.undo.pop(); }
  newWall(d) { this.litBy.set(this.node().name, d.name); const names = this.path.slice(0, this.u + 1).map(x => this.M.nodes[x.id].name); if (!this.commit(E.addFn(this.M, E.stub(this.M, d)), '')) return; this.load(this.doc.text, [...names, d.name]); this.say(`New empty wall for ${d.name}. Press e to write it.`); }
  editor() { const named = this.env.VISUAL || this.env.EDITOR; if (named) return named; const dirs = (this.env.PATH || '').split(path.delimiter); for (const e of process.platform === 'win32' ? ['notepad.exe'] : ['nano', 'micro', 'vim', 'nvim', 'vi', 'emacs']) if (dirs.some(d => { try { fs.accessSync(path.join(d, e), fs.constants.X_OK); return true; } catch { return false; } })) return e; return process.platform === 'win32' ? 'notepad' : null; }
  edit() {
    const ed = this.editor(), n = this.node(), old = this.M; if (!ed) return this.say('No text editor found. Install one, like nano, or set EDITOR.', 0);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codecube-')), file = path.join(dir, (n.name.replace(/[^\w.-]/g, '') || 'wall') + (n.lang === 'css' ? '.css' : this.doc.lang === 'html' && n.id ? '.js' : path.extname(this.doc.name) || (this.doc.lang === 'py' ? '.py' : '.js'))); let after = null, r;
    try {
      fs.writeFileSync(file, n.text + '\n', { mode: 0o600 }); this.leave();
      r = process.platform === 'win32' ? spawnSync(`${ed} "${file}"`, { shell: true, stdio: 'inherit' }) : spawnSync('sh', ['-c', `${ed} "$1"`, 'sh', file], { stdio: 'inherit' });
      after = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    } catch (e) { after = null; } finally { this.enter(); this.size(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } }
    /* Windows has no special exit code for a command that does not exist, so there any failure that changed nothing counts */
    const same = after === n.text.replace(/\s+$/, ''), win = process.platform === 'win32';
    if (after === null || (r && (r.error || r.status === 127 || r.status === 126 || (win && r.status && same)))) return this.say(`Couldn't open the editor (${ed}). Set EDITOR to one you have, like ${win ? 'notepad' : 'nano'}.`, 0);
    if (same) return this.say('No changes.');
    /* the file may have moved on while the editor was open: put this wall into the newest version */
    try { this.doc.read(); } catch { /* gone or unreadable right now: saving will report the problem */ } if (this.doc.hash !== this.base) this.load(this.doc.text);
    const M = this.M, twin = E.twinOf(M, old, n);
    this.commit(twin ? E.replaceNode(M, twin.id, after) : E.addFn(M, after), `Saved ${n.id ? n.name : 'the front wall'} to ${this.doc.name}.`);
  }

  /* ---- running ---- */
  ask(q) { return new Promise(f => { this.asking = { q, f }; this.draw(); }); }
  answer(v) { const a = this.asking; this.asking = null; if (a) a.f(v); this.draw(); }
  async runIt() {
    if (this.job || this.asking) return; if (this.M.lang === 'py' && !python()) return this.say('Python is not installed here, so Run cannot start it.');
    if (this.M.lang === 'html') return this.say(`Run is for programs. To see ${this.doc.name}, open it in a browser.`); if (/\.(ts|tsx|mts|cts|jsx)$/i.test(this.doc.name) || this.M.nodes.some(n => n.toks.some(k => k.jo))) return this.say('Run works for plain JavaScript and Python so far.');
    /* let keys through while the question and the run are open */
    this.busy = false;
    if (!this.okRun) { this.okRun = await this.ask(`Run ${this.doc.name} for real? It can change files and go online, like running it yourself.`); if (!this.okRun) return; }
    const t = E.newTrace(this.M.src), M = this.M; this.view = 'map'; this.find = ''; this.finding = false; this.lit = new Set(); let shown = 0; const bar = () => this.say(`Running ${this.doc.name}.${t.prints.length ? ` ${lineWord(t.prints.length)} so far.` : ''}`, 0); bar();
    this.job = run(M, this.doc.file, d => { if (d.t) { E.addEvents(t, d.t); if (Date.now() - shown > 200) { shown = Date.now(); bar(); } } else { t.n = d.calls || t.calls.length; if (d.bad) t.bad = d.stop ? { id: t.calls.length ? t.calls[t.calls.length - 1].id : 0, row: -1, msg: d.bad } : E.whyStopped(M, t, d.bad, d.line); } });
    const stop = e => { if (this.job && (e.k === 'esc' || e.c === 's' || e.c === 'q' || (e.k === 'ctrl' && e.c === 'c'))) { this.job.stop(); return true; } return false; }; const key = this.key; this.key = async e => e.k === 'click' ? key.call(this, e) : void stop(e);
    await this.job.done; this.key = key; this.job = null; this.note = null; if (!this.on) return; this.trace = t.src === this.M.src ? t : null;
    if (this.trace) await this.replay(t); this.lit = null; this.view = 'wall'; this.playing = false; if (!this.on) return;
    if (!t.ev.length && !t.bad) { this.draw(); return this.say('It ran, but nothing was called or printed.'); }
    await this.open(t.bad ? t.bad.id : 0); this.say(t.bad ? t.bad.msg : `Done. ${t.n} ${t.n === 1 ? 'call' : 'calls'}.`, t.bad ? 0 : 7000);
  }
  async replay(t) {
    if (!this.motion || !t.calls.length) return; const { ev, dur } = E.timeline(t), rate = Math.max(6, dur / 10); this.playing = true; this.view = 'map'; const stack = new Set(); let at = 0;
    for (const { e, t: when } of ev) {
      if (!this.playing || !this.on) return; const wait = (when - at) / rate * 1000; if (wait > 12) { this.draw(); await sleep(wait); at = when; }
      const c = e[0] === 3 ? null : t.calls[e[1]]; if (e[0] === 0) stack.add(c.k); else if (c) stack.delete(c.k);
      this.lit = new Set([...stack].map(k => (t.calls[k].up < 0 ? 0 : t.calls[t.calls[k].up].id) + '>' + t.calls[k].id)); const n = c && this.M.nodes[c.id].name;
      if (e[0] === 0) { const i = this.mapList().findIndex(r => this.lit.has(r.up + '>' + r.id) && r.id === c.id); if (i >= 0) this.sel = i; }
      this.note = e[0] === 0 ? `${n} gets ${e[4] || 'nothing'}` : e[0] === 1 ? `${n} gives back ${E.said(e[2])}` : e[0] === 2 ? `${n} stopped. ${e[2]}` : `Prints ${e[2]}`;
    }
    this.draw(); await sleep(500);
  }
}
const dist = (d, x) => Math.max(d.x - x, x - (d.x + d.w - 1), 0), clean2 = s => String(s).split('\n').map(clean).join('\n');

/* the map as plain text, for pipes, scripts and AI agents */
function printMap(doc, { out = process.stdout, color } = {}) {
  const M = E.addDoors(E.analyze(doc.text, doc.lang)), s = new Screen(out, color || colorMode(process.env, !!out.isTTY)), st = x => { const c = s.code(x); return c ? `\x1b[0;${c}m` : ''; }, end = s.color === 'none' && !out.isTTY ? '' : '\x1b[0m';
  const rows = mapRows(M), L = [`${doc.name}  ${M.L} ${M.L === 1 ? 'wall' : 'walls'}, ${M.nodes.length} ${M.nodes.length === 1 ? 'piece' : 'pieces'}`];
  for (const r of rows) { const n = r.id === null ? null : M.nodes[r.id], c = n && DARK[n.depth < 6 ? n.depth : 4 + n.depth % 2], name = clean(n ? n.name : r.name); const chip = c && s.color !== 'none' ? `${st({ bg: c[0], fg: c[1] })} ${name} ${end}` : name; L.push(twig(r.bars) + chip + (n === null ? '  not written yet' : r.again ? '  shown above' : (n.empty ? '  empty' : `  ${lineWord(n.rows)}`) + (n.route ? `  ${clean(n.route)}` : ''))); }
  out.write(L.join('\n') + '\n');
}
module.exports = { Term, printMap, mapRows };
