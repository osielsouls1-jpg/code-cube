'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline');
const { Doc, CubeError, listCode, home } = require('./files.js');
const assets = require('./assets.js'), version = () => JSON.parse(assets.text('package.json')).version;

const HELP = `Code Cube turns a code file into a cube of walls. The front wall shows the big
steps. Every name on it is a door to the wall behind it.

  codecube app.py            open the 3D cube in your browser
  codecube app.py -t         use it right here in the terminal
  codecube .                 pick a file from this folder
  codecube                   try it on a practice file

Options
  -t, --terminal             stay in the terminal (automatic over SSH)
  -b, --browser              use the browser, even where that isn't automatic
      --map                  print the walls as text and exit
      --lang js|py           say which language it is
      --port 2823            use this port for the browser view
      --light                light colors in the terminal
      --still                no movement in the terminal
      --no-mouse             leave taps and swipes to the terminal itself
  -h, --help                 show this
  -v, --version              show the version

Changes save to your file. Every version that gets replaced is kept in
${path.join(home(), 'backups')}`;

function parse(argv) {
  const o = { files: [] }, val = (a, i) => { if (argv[i + 1] === undefined) throw new CubeError(`${a} needs something after it.`); return argv[i + 1]; };
  let only = false;
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i]; if (only || a === '-' || !a.startsWith('-')) { o.files.push(a); continue; } if (a === '--') { only = true; continue; }
    const eq = /^(--[\w-]+)=(.*)$/.exec(a); if (eq) { a = eq[1]; argv = [...argv.slice(0, i + 1), eq[2], ...argv.slice(i + 1)]; }
    if (a === '-h' || a === '--help') o.help = true; else if (a === '-v' || a === '-V' || a === '--version') o.version = true;
    else if (a === '-t' || a === '--terminal') o.terminal = true; else if (a === '-b' || a === '--browser') o.browser = true; else if (a === '--map') o.map = true;
    else if (a === '--light') o.light = true; else if (a === '--still') o.still = true; else if (a === '--no-mouse') o.noMouse = true;
    else if (a === '--lang') { const l = val(a, i++).toLowerCase(); o.lang = { js: 'js', javascript: 'js', ts: 'js', py: 'py', python: 'py' }[l]; if (!o.lang) throw new CubeError('--lang can be js or py.'); }
    else if (a === '--port') { o.port = +val(a, i++); if (!Number.isInteger(o.port) || o.port < 0 || o.port > 65535) throw new CubeError('--port needs a number from 0 to 65535.'); }
    else throw new CubeError(`I don't know the option ${a}. Try codecube --help.`);
  }
  return o;
}

/* wraps at the edge of the window, between words, and leaves links whole */
function tell(text) {
  const w = Math.max(20, (process.stdout.columns || 80) - 1);
  console.log(text.split('\n').map(l => { const out = []; let cur = ''; for (const x of l.split(' ')) { if (cur && cur.length + 1 + x.length > w) { out.push(cur); cur = x; } else cur = cur ? `${cur} ${x}` : x; } out.push(cur); return out.join('\n'); }).join('\n'));
}

/* a copy of the pizza example that is safe to change */
function practice() {
  const dir = home(), f = path.join(dir, 'practice.js');
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); if (!fs.existsSync(f)) fs.writeFileSync(f, assets.read('examples/pizza.js')); return f; }
  catch { const t = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'codecube-')), 'practice.js'); fs.writeFileSync(t, assets.read('examples/pizza.js')); return t; }
}
function question(q) { return new Promise(f => { const r = readline.createInterface({ input: process.stdin, output: process.stdout }); let got = false; r.question(q, a => { got = true; r.close(); f(a.trim()); }); r.on('close', () => { if (!got) { console.log(); f(''); } }); }); }
async function pick(dir) {
  const all = listCode(dir), show = all.slice(0, 20); if (!all.length) throw new CubeError(`No JavaScript or Python files in ${dir === '.' ? 'this folder' : dir}.`);
  if (all.length === 1) return all[0]; if (!process.stdin.isTTY) throw new CubeError(`Say which file:\n${show.map(f => '  ' + f).join('\n')}`);
  show.forEach((f, i) => console.log(`${String(i + 1).padStart(3)}  ${path.relative('.', f) || f}`)); if (all.length > show.length) console.log(`     and ${all.length - show.length} more`);
  const a = await question('Which one? Type its number: '); if (!a) process.exit(0); const f = /^\d+$/.test(a) ? show[a - 1] : all.find(x => path.basename(x) === a || path.relative('.', x) === a); if (!f) throw new CubeError('That number is not on the list.'); return f;
}

async function main(argv) {
  process.stdout.on('error', e => { if (e.code === 'EPIPE') process.exit(0); });
  try { await go(parse(argv)); } catch (e) {
    if (e instanceof CubeError) { console.error(e.message); process.exitCode = 1; return; }
    console.error(`Code Cube hit a problem it didn't expect: ${e && e.message}`); if (process.env.CODECUBE_DEBUG) console.error(e); else console.error('Run it again with CODECUBE_DEBUG=1 in front to see the details.'); process.exitCode = 2;
  }
}
async function go(o) {
  if (o.help) return console.log(HELP); if (o.version) return console.log(version());
  if (o.files.length > 1) throw new CubeError('One file at a time, please.');
  let file = o.files[0], trying = false; if (file === undefined) { file = practice(); trying = true; }
  else { let st = null; try { st = fs.statSync(file); } catch { } if (st && st.isDirectory()) file = await pick(file); }
  const doc = new Doc(file, { lang: o.lang }), { opener, open } = require('./open.js'), how = opener(), tty = process.stdin.isTTY && process.stdout.isTTY;
  if (o.map || (!tty && !o.browser)) return require('./term.js').printMap(doc);
  const look = { light: o.light, mouse: !o.noMouse, motion: !o.still }, { Term } = require('./term.js');
  if (o.terminal || (!o.browser && !how)) { await new Term(doc, { ...look, openWeb: null }).start(); return process.exit(0); }

  const { serve } = require('./server.js'); let inTerm = false; const log = m => { if (!inTerm) tell(m); };
  const web = await serve(doc, { port: o.port, log }); const M = require('./engine.js').analyze(doc.text, doc.lang);
  const hello = () => {
    tell(`\n${doc.name}  ${M.L} ${M.L === 1 ? 'wall' : 'walls'}, ${M.nodes.length} ${M.nodes.length === 1 ? 'piece' : 'pieces'}\n\nOpen this in your browser:\n${web.url}\n`);
    if (trying) tell('This is a practice file. For your own, type: codecube yourfile.py\n');
    tell(tty ? `Changes save to ${doc.file}\nPress t to use it right here, o to open the browser again, q to quit.\n` : `Changes save to ${doc.file}\nPress Ctrl+C to stop.\n`);
  };
  hello(); const show = async () => { if (!how) return log('Open the link above by hand.'); if (!await open(web.url, how)) log('The browser did not open by itself. Open the link above by hand.'); }; show();
  let over = false; const stop = async code => { if (over) return; over = true; try { if (tty) process.stdin.setRawMode(false); } catch { } await Promise.race([web.close(), new Promise(f => setTimeout(f, 800))]); process.exit(code); };
  for (const [s, c] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(s, () => stop(c));
  if (!tty) return;
  const { Keys } = require('./screen.js'); const keys = new Keys(async e => {
    if (inTerm) return; if ((e.k === 'ctrl' && e.c === 'c') || e.c === 'q') return stop(0); if (e.c === 'o') return show();
    if (e.c === 't') { inTerm = true; off(); await new Term(doc, { ...look, openWeb: () => { open(web.url, how); return 'Opening the browser.'; } }).start(); inTerm = false; hello(); on(); }
  });
  const data = d => keys.feed(d.toString('utf8')), on = () => { process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', data); }, off = () => { process.stdin.removeListener('data', data); }; on();
}
module.exports = { main, parse };
