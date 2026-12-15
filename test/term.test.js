'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), EventEmitter = require('events');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-term-')); process.env.CODECUBE_HOME = path.join(dir, 'home');
const { Doc } = require('../src/files.js'), { Term } = require('../src/term.js'), { Screen, Keys, colorMode, width, clip } = require('../src/screen.js');
const pizza = fs.readFileSync(path.join(__dirname, '../examples/pizza.js'), 'utf8'), win = process.platform === 'win32'; test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
let n = 0; const live = []; test.afterEach(() => { for (const t of live.splice(0)) t.quit(); });
function open(text = pizza, { name = `t${n++}.js`, cols = 46, rows = 32, env = {} } = {}) {
  const f = path.join(dir, name); fs.writeFileSync(f, text); const out = Object.assign(new EventEmitter(), { columns: cols, rows, isTTY: true, w: '', write(s) { this.w += s; return true; } }), inp = Object.assign(new EventEmitter(), { resume() { }, pause() { }, setRawMode(v) { this.raw = v; }, setEncoding() { } });
  const t = new Term(new Doc(f), { stdin: inp, stdout: out, color: 'rgb', motion: false, env: { PATH: process.env.PATH, ...env } }), ended = t.start(); live.push(t);
  return { t, f, out, inp, ended, see: () => t.s.dump(), disk: () => fs.readFileSync(f, 'utf8'), async send(s, ms = 25) { inp.emit('data', s); await new Promise(r => setTimeout(r, ms)); return t.s.dump(); }, async until(what, ms = 15000) { const a = Date.now(); while (!t.s.dump().includes(what)) { if (Date.now() - a > ms) throw new Error(`never saw "${what}":\n${t.s.dump()}`); await new Promise(r => setTimeout(r, 20)); } } };
}
const editor = (name, js) => { const f = path.join(dir, name + '.cjs'); fs.writeFileSync(f, `const fs=require('fs'),f=process.argv.at(-1),s=fs.readFileSync(f,'utf8');fs.writeFileSync(f,(${js})(s))`); return { EDITOR: `"${process.execPath}" "${f}"` }; };
const [RIGHT, LEFT, DOWN, UP] = ['\x1b[C', '\x1b[D', '\x1b[B', '\x1b[A'], wheel = (d, k = 8) => `\x1b[<${d > 0 ? 65 : 64};9;9M`.repeat(k);

test('walk in and out with the arrow keys', async () => {
  const c = open(); assert.match(c.see(), /→ let bill = addUp/); await c.send(DOWN); assert.match(c.see(), /→ let total = addTip/); assert.match(await c.send(RIGHT), /1 function addTip/); assert.match(await c.send(RIGHT), /1 function cents/); assert.match(c.see(), /as deep as it goes/); assert.match(await c.send(LEFT), /function addTip/); await c.send(LEFT); assert.match(await c.send(LEFT), /Pizza night/); await c.send('q'); await c.ended;
});
test('phone swipes and taps: one swipe moves one wall', async () => {
  const c = open(); assert.match(await c.send(wheel(1)), /1 function addUp/); await new Promise(r => setTimeout(r, 300)); assert.match(await c.send(wheel(1)), /1 function linePrice/); await new Promise(r => setTimeout(r, 300)); assert.match(await c.send(wheel(-1)), /1 function addUp/);
  const tap = async w => { const L = c.see().split('\n'), y = L.findLastIndex(l => l.includes(w)), x = L[y].indexOf(w); return c.send(`\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`); }; assert.match(await tap('withTax'), /1 function withTax/); assert.match(await tap('Map'), /5 walls, 14 pieces/); assert.match(await tap('receipt'), /1 function receipt/); await tap('Quit'); await c.ended;
});
test('find and the map', async () => { const c = open(); await c.send('/'); await c.send('cou'); assert.match(c.see(), /Find: cou_/); assert.match(await c.send('\r'), /1 function coupon/); await c.send('m'); assert.match(c.see(), /shown above/); assert.match(await c.send('?'), /How to move around/); await c.send('x'); await c.send('\x03'); await c.ended; });
test('edit a wall in your own editor, walk into a new name, undo', async () => {
  const c = open(pizza, { env: editor('add', "s => s + 'sendText(total)\\n'") }); await c.send('e', 60); await c.until('Saved the front wall'); assert.ok(c.disk().includes('print(receipt(order, total))\nsendText(total)\n')); for (let i = 0; i < 4; i++) await c.send(DOWN); assert.match(c.see(), /sendText isn't written yet/);
  await c.send('\r'); assert.match(c.see(), /Nothing is behind this name yet/); assert.ok(c.disk().includes('function sendText(total) {\n  \n}')); await c.send('u'); assert.ok(!c.disk().includes('function sendText')); await c.send('u'); assert.equal(c.disk(), pizza); assert.match(await c.send('u'), /Nothing to undo/); await c.send('q'); await c.ended;
});
test('a change made outside while you edit is kept too', async () => {
  const c = open(pizza, { name: 'both.js', env: editor('both', `s => { const p = ${JSON.stringify(path.join(dir, 'both.js'))}; fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('1.095', '1.2')); return s.replace('18)', '20)') }`) });
  await c.send('e', 60); await c.until('Saved the front wall'); assert.ok(c.disk().includes('1.2)') && c.disk().includes('addTip(bill, 20)')); await c.send('q'); await c.ended;
});
test('an editor that is missing or changes nothing leaves the file alone', async () => { let c = open(pizza, { env: { EDITOR: 'no-such-editor-here' } }); await c.send('e', 60); await c.until("Couldn't open the editor"); assert.equal(c.disk(), pizza); await c.send('q'); await c.ended; c = open(pizza, { env: editor('same', 's => s') }); await c.send('e', 60); await c.until('No changes.'); assert.equal(c.disk(), pizza); await c.send('q'); await c.ended; });
test('follows changes made by other programs', async () => { const c = open(); fs.writeFileSync(c.f, pizza.replace('Pizza night', 'PIZZA DAY')); await c.until('PIZZA DAY'); assert.match(c.see(), /changed outside/); await c.send('q'); await c.ended; });
test('Run asks first, then shows what was printed', async () => { const c = open(); await c.send('r'); assert.match(c.see(), /for real\?/); await c.send('n'); assert.match(c.see(), /Pizza night/); await c.send('r'); await c.send('y'); await c.until('Done. 26 calls.'); assert.match(c.see(), /total {2}\$39\.41/); await c.send('q'); await c.ended; });
test('every window size draws without trouble, and leaves the terminal as it was', async () => {
  const long = Array.from({ length: 80 }, (_, i) => `let v${i} = f${i % 9}("日本 ${'x'.repeat(i)}")`).join('\n') + '\n' + Array.from({ length: 9 }, (_, i) => `function f${i}(a) { return f${(i + 1) % 9}(a) }`).join('\n') + '\n', c = open(long);
  for (const [w, h] of [[200, 60], [80, 24], [46, 32], [30, 12], [26, 9], [10, 3], [1, 1], [46, 32]]) { c.out.columns = w; c.out.rows = h; c.out.emit('resize'); for (const k of [DOWN, RIGHT, 'm', DOWN, 'm', LEFT, '\x1b[6~', '\x1b[5~', '?', 'x']) await c.send(k, 2); for (const l of c.see().split('\n')) assert.ok(width(l) <= w, `${w}x${h}: ${l}`); }
  await c.send('q'); await c.ended; assert.equal(c.inp.raw, false); for (const s of ['\x1b[?1049l', '\x1b[?25h', '\x1b[?1000l']) assert.ok(c.out.w.includes(s));
});
test('code can never send control codes to the terminal', async () => { const c = open('let a = "\x1b]0;hacked\x07\x1b[31m"\nprint(a)\n'); assert.ok(!c.out.w.includes('\x1b]0;')); assert.ok(!c.out.w.includes('\x1b[31m')); await c.send('q'); await c.ended; });
test('keys arrive whole even when the terminal splits them', async () => { const e = [], k = new Keys(x => e.push(x.k)); k.feed('\x1b'); k.feed('[A\x1b[<65;1'); k.feed(';1M'); k.feed('\x1bOB'); k.feed('\x1b'); await new Promise(r => setTimeout(r, 90)); assert.deepEqual(e, ['up', 'wheel', 'down', 'esc']); });
test('colors follow the terminal', () => { assert.equal(colorMode({ NO_COLOR: '1', TERM: 'xterm' }), 'none'); assert.equal(colorMode({ TERM: 'xterm-256color', COLORTERM: 'truecolor' }), 'rgb'); if (!win) assert.equal(colorMode({ TERM: 'xterm-256color' }), '256'); assert.equal(colorMode({ TERM: 'xterm-256color', TERMUX_VERSION: '0.118' }), 'rgb'); assert.equal(clip('日本語', 4), '日…'); });
test('works with no color at all', () => { const f = path.join(dir, 'nc.js'); fs.writeFileSync(f, pizza); const w = []; const s = new Screen({ write: x => w.push(x) }, 'none'); s.resize(20, 3); s.text(0, 0, 'hi', { fg: '#ffffff', bg: '#000000', mark: true }); s.flush(); assert.ok(!/3[0-9]|4[0-9]/.test(w.join('').replace(/\d+;\d+H/g, '').replace(/\?20\d\d./g, ''))); });
