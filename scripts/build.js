'use strict';
/* Makes the two downloads in dist/: codecube.js (the whole program in one file) and codecube.html (the cube with nothing to install). */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist'), read = f => fs.readFileSync(path.join(root, f));
const mods = ['cli', 'files', 'engine', 'server', 'page', 'run', 'open', 'screen', 'term', 'assets'];
const files = ['package.json', 'src/engine.js', 'src/trace.py', 'src/runner.js', 'web/app.js', 'web/host.js', 'web/style.css', 'web/body.html', 'examples/pizza.js', ...fs.readdirSync(path.join(root, 'web/fonts')).map(f => 'web/fonts/' + f)];
const packed = JSON.stringify(Object.fromEntries(files.map(f => [f, read(f).toString('base64')]))), version = JSON.parse(read('package.json')).version;
let guard = read('bin/codecube.js').toString(); guard = guard.slice(0, guard.indexOf("require('../src/cli.js')"));
const body = mods.map(m => { let s = read(`src/${m}.js`).toString(); if (m === 'assets') { if (!s.includes('const packed = null;')) throw new Error('assets.js changed'); s = s.replace('const packed = null;', () => `const packed = ${packed};`); } return `${JSON.stringify('./' + m + '.js')}: function (module, exports, require, __dirname) {\n${s}\n}`; }).join(',\n');
const one = `${guard}/* Code Cube ${version}, the whole program in one file. Made by scripts/build.js, don't edit by hand. */
var node = require, done = {}, all = {\n${body}\n};
function load(n) { if (!all[n]) return node(n); if (!done[n]) { done[n] = { exports: {} }; all[n](done[n], done[n].exports, load, __dirname); } return done[n].exports; }
load('./cli.js').main(process.argv.slice(2));
`;
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'codecube.js'), one, { mode: 0o755 });
fs.writeFileSync(path.join(out, 'codecube.html'), require('../src/page.js').page({ local: false }));
for (const f of ['codecube.js', 'codecube.html']) console.log(f, Math.round(fs.statSync(path.join(out, f)).size / 1024) + ' KB');
