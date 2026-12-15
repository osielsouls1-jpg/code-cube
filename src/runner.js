'use strict';
/* Runs one JavaScript file with Node and reports every call in it. Started by Code Cube. */
const fs = require('fs'), path = require('path'), Module = require('module'), { pathToFileURL } = require('url');
const [mark, file, codeFile] = process.argv.slice(-3);
const code = fs.readFileSync(codeFile, 'utf8'); try { fs.unlinkSync(codeFile); } catch { }
const send = o => {
  let b = Buffer.from(mark + JSON.stringify(o) + '\n');
  while (b.length) { try { b = b.subarray(fs.writeSync(1, b)); } catch (e) { if (e.code === 'EAGAIN') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4); continue; } process.exit(1); } }
};
let over = false;
const finish = o => { if (over) return; over = true; globalThis.__cubeFlush?.(); send({ ...o, calls: globalThis.__cubeCalls?.() ?? 0 }); };
const def = (k, value) => Object.defineProperty(globalThis, k, { value, writable: true, configurable: true });
def('self', globalThis);
def('postMessage', o => { if (o.ok || o.bad) { finish(o); if (o.bad) process.exit(1); } else send(o); });
def('__cubeMeta', { url: pathToFileURL(file).href, filename: file, dirname: path.dirname(file), resolve: s => pathToFileURL(Module.createRequire(file).resolve(s)).href });
for (const s of [process.stdout, process.stderr]) {
  let part = ''; const say = l => (globalThis.__cubePrint || (x => send({ t: [[3, -1, x]] })))(l.slice(0, 2000));
  s.write = (x, enc, cb) => { part += typeof x === 'string' ? x : Buffer.from(x).toString('utf8'); const l = part.split('\n'); part = l.pop(); l.forEach(say); if (typeof enc === 'function') enc(); else if (cb) cb(); return true; };
  process.on('exit', () => { if (part) say(part); part = ''; });
}
const crash = e => { if (globalThis.__cubeBad) globalThis.__cubeBad(e); finish({ bad: e && e.name ? `${e.name}: ${e.message}` : String(e), line: 0 }); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);
process.on('exit', c => finish(c && !over ? { bad: `The program ended itself with: ${c}`, line: 0 } : { ok: 1 }));
process.argv = [process.execPath, file];
const m = new Module(file, null); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file)); process.mainModule = m;
try { m._compile(code, file); } catch (e) {
  const at = new RegExp('^' + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+)').exec(String(e && e.stack)); finish({ bad: `${e.name}: ${e.message}`, line: at ? +at[1] : 0 }); process.exit(1);
}
