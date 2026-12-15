'use strict';
/* A small character screen: draw into a grid, then send only what changed. */
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v * t + rgb(b)[i] * (1 - t)));

const LEVEL = [0, 95, 135, 175, 215, 255], c256 = new Map();
function to256(h) {
  if (c256.has(h)) return c256.get(h);
  const c = rgb(h), d = (a, b) => (a[0] - b[0]) ** 2 * .3 + (a[1] - b[1]) ** 2 * .59 + (a[2] - b[2]) ** 2 * .11, near = v => LEVEL.reduce((b, x, i) => Math.abs(x - v) < Math.abs(LEVEL[b] - v) ? i : b, 0);
  const [r, g, b] = c.map(near), q = [LEVEL[r], LEVEL[g], LEVEL[b]], gr = Math.max(0, Math.min(23, Math.round(((c[0] + c[1] + c[2]) / 3 - 8) / 10))), gv = 8 + gr * 10;
  const n = d(c, [gv, gv, gv]) < d(c, q) ? 232 + gr : 16 + 36 * r + 6 * g + b; c256.set(h, n); return n;
}
const BASE = ['#000000', '#cd0000', '#00cd00', '#cdcd00', '#1e5bff', '#cd00cd', '#00cdcd', '#e5e5e5'];
const to16 = h => { const c = rgb(h); let b = 0, m = 1e9; BASE.forEach((x, i) => { const q = rgb(x), d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2; if (d < m) { m = d; b = i; } }); return b; };

/* how many columns a character takes */
function wide(cp) {
  if (cp < 0x300) return cp < 32 || (cp > 126 && cp < 160) ? 0 : 1;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x20d0 && cp <= 0x20ff) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0;
  return (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f680 && cp <= 0x1f6ff) || (cp >= 0x1f900 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd) ? 2 : 1;
}
const width = s => { let w = 0; for (const c of s) w += wide(c.codePointAt(0)); return w; };
/* never let file contents reach the terminal as control codes */
const clean = s => s.replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '·');
function clip(s, w) { if (width(s) <= w) return s; let o = '', n = 0; for (const c of s) { const k = wide(c.codePointAt(0)); if (n + k > w - 1) break; o += c; n += k; } return o + '…'; }

class Screen {
  constructor(out, color = 'rgb') { this.out = out; this.color = color; this.sgr = new Map(); this.cols = this.rows = 0; this.resize(80, 24); }
  resize(c, r) { if (c === this.cols && r === this.rows) return; this.cols = c; this.rows = r; this.ch = new Array(c * r).fill(' '); this.st = new Array(c * r).fill(''); this.was = null; }
  /* style: {fg, bg, b: bold, u: underline, mark: shown reversed when there is no color, door: underlined when there is no color} */
  code(s) {
    if (!s) return ''; const key = `${s.fg || ''}|${s.bg || ''}|${s.b ? 1 : 0}${s.u ? 1 : 0}${s.mark ? 1 : 0}${s.door ? 1 : 0}${s.dim ? 1 : 0}`; let v = this.sgr.get(key); if (v !== undefined) return v;
    const p = []; if (s.b) p.push(1); if (s.u) p.push(4);
    const put = (h, base) => this.color === 'rgb' ? `${base + 8};2;${rgb(h).join(';')}` : this.color === '256' ? `${base + 8};5;${to256(h)}` : String(base + to16(h));
    if (this.color === 'none') { if (s.mark) p.push(7); if (s.door && !s.u) p.push(4); if (s.dim) p.push(2); } else { if (s.fg) p.push(put(s.fg, 30)); if (s.bg) p.push(put(s.bg, 40)); }
    this.sgr.set(key, v = p.join(';')); return v;
  }
  clear(style) { this.ch.fill(' '); this.st.fill(this.code(style)); }
  box(x, y, w, h, style, ch = ' ') { const s = this.code(style); for (let j = Math.max(0, y); j < Math.min(this.rows, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.cols, x + w); i++) { const k = j * this.cols + i; this.ch[k] = ch; this.st[k] = s; } }
  text(x, y, str, style, max = Infinity) {
    const s = this.code(style); let n = 0; if (y < 0 || y >= this.rows) return x;
    for (const c of str) {
      const w = wide(c.codePointAt(0)); if (n + w > max || x + w > this.cols) break; const k = y * this.cols + x;
      if (!w) { if (x > 0 && n) this.ch[k - 1] += c; continue; }
      if (x >= 0) { this.ch[k] = c; this.st[k] = s; if (w === 2) { this.ch[k + 1] = ''; this.st[k + 1] = s; } } x += w; n += w;
    }
    return x;
  }
  flush() {
    const { cols, rows, ch, st, was } = this; let o = '', cs = null, cx = -1, cy = -1;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const k = y * cols + x; if (ch[k] === '' || (was && was.ch[k] === ch[k] && was.st[k] === st[k] && !(ch[k + 1] === '' && was.ch[k + 1] !== ''))) continue;
      if (x === cols - 1 && y === rows - 1) continue;   // writing the last cell makes some terminals scroll
      if (cx !== x || cy !== y) o += `\x1b[${y + 1};${x + 1}H`;
      if (cs !== st[k]) { o += `\x1b[0${st[k] ? ';' + st[k] : ''}m`; cs = st[k]; }
      o += ch[k]; cx = x + Math.max(1, width(ch[k])); cy = y;
    }
    this.was = { ch: ch.slice(), st: st.slice() }; if (o) this.out.write('\x1b[?2026h' + o + '\x1b[0m\x1b[?2026l');
  }
  dump() { const L = []; for (let y = 0; y < this.rows; y++) L.push(this.ch.slice(y * this.cols, (y + 1) * this.cols).join('').replace(/\s+$/, '')); return L.join('\n'); }
}

function colorMode(env = process.env, tty = true) {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '' || env.TERM === 'dumb' || (!tty && !env.FORCE_COLOR)) return 'none';
  if (/^(truecolor|24bit)$/i.test(env.COLORTERM || '') || env.TERMUX_VERSION || env.WT_SESSION || /iTerm|WezTerm|vscode|ghostty|Hyper/i.test(env.TERM_PROGRAM || '') || /kitty|direct|alacritty|ghostty/.test(env.TERM || '')) return 'rgb';
  if (/256/.test(env.TERM || '') || process.platform === 'win32' || env.TERM_PROGRAM === 'Apple_Terminal') return '256';
  return env.TERM ? '16' : 'none';
}

/* turns raw terminal bytes into simple events: {k:'up'} {k:'char', c:'e'} {k:'click', x, y} {k:'wheel', d} */
class Keys {
  constructor(each) { this.each = each; this.left = ''; this.timer = null; }
  feed(s) {
    clearTimeout(this.timer); this.left += s;
    while (this.left) {
      const l = this.left; let m;
      if ((m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(l))) { this.left = l.slice(m[0].length); const b = +m[1], x = m[2] - 1, y = m[3] - 1; if (b & 64) this.each({ k: 'wheel', d: b & 1 ? 1 : -1, x, y }); else if (m[4] === 'M' && !(b & 35)) this.each({ k: 'click', x, y }); continue; }
      if ((m = /^\x1b(?:\[|O)([A-DHF])/.exec(l)) || (m = /^\x1b\[1;\d+([A-DHF])/.exec(l))) { this.left = l.slice(m[0].length); this.each({ k: { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end' }[m[1]] }); continue; }
      if ((m = /^\x1b\[(\d+)(?:;\d+)?~/.exec(l))) { this.left = l.slice(m[0].length); const k = { 1: 'home', 3: 'del', 4: 'end', 5: 'pgup', 6: 'pgdn', 7: 'home', 8: 'end' }[m[1]]; if (k) this.each({ k }); continue; }
      if (/^\x1b(\[[<\d;?]*|O)?$/.test(l)) { this.timer = setTimeout(() => { const lone = this.left === '\x1b'; this.left = ''; if (lone) this.each({ k: 'esc' }); }, 60); return; }
      if ((m = /^\x1b\[[\d;?<=>]*[ -/]*[@-~]/.exec(l))) { this.left = l.slice(m[0].length); continue; }
      if (l[0] === '\x1b') { this.left = l.slice(1); this.each({ k: 'esc' }); continue; }
      const c = String.fromCodePoint(l.codePointAt(0)); this.left = l.slice(c.length);
      if (c === '\r' || c === '\n') this.each({ k: 'enter' }); else if (c === '\x7f' || c === '\b') this.each({ k: 'back' }); else if (c === '\t') this.each({ k: 'tab' });
      else if (c < ' ') this.each({ k: 'ctrl', c: String.fromCharCode(c.charCodeAt(0) + 96) }); else this.each({ k: 'char', c });
    }
  }
}
module.exports = { Screen, Keys, colorMode, width, clip, clean, mix };
