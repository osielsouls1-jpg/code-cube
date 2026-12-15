'use strict';
/* Runs the person's program for real, on their machine, and listens to its calls. Only ever started after they ask for it. */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { runSource, whereIs } = require('./engine.js'), { text } = require('./assets.js');

let py;
/* the first Python 3 that answers */
function python() {
  if (py !== undefined) return py;
  const tries = [process.env.CODECUBE_PYTHON && [process.env.CODECUBE_PYTHON], ['python3'], ['python'], process.platform === 'win32' && ['py', '-3']].filter(Boolean);
  for (const [cmd, ...pre] of tries) {
    try { const r = spawnSync(cmd, [...pre, '-c', 'import sys;print(sys.version_info[0]*100+sys.version_info[1])'], { encoding: 'utf8', timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); if (r.status === 0 && +r.stdout >= 307) return py = [cmd, ...pre]; } catch { }
  }
  return py = null;
}

const live = new Set();
process.on('exit', () => { for (const s of live) s(); });

/* each(message) gets {t:[events]} while it runs and one {ok} or {bad, line} at the end */
function run(M, file, each, { limit = 60000 } = {}) {
  const mark = `cube-${crypto.randomBytes(12).toString("hex")}:`, cwd = path.dirname(file);
  let child, tmp, over = false, lines = 0, timer;
  if (M.lang === 'py') {
    const p = python(); if (!p) { each({ bad: 'Python is not installed here.', line: 0, calls: 0, stop: true }); return { stop() { }, done: Promise.resolve() }; }
    child = spawn(p[0], [...p.slice(1), '-X', 'utf8', '-u', '-c', text('src/trace.py'), mark, file], opts(cwd));
  } else {
    tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codecube-')), 'run.txt'); fs.writeFileSync(tmp, runSource(M, file), { mode: 0o600 });
    child = spawn(process.execPath, ['-e', text('src/runner.js'), '--', mark, file, tmp], opts(cwd));
  }
  const kill = () => {
    if (!child.pid || child.exitCode !== null || child.signalCode) return;
    if (process.platform === 'win32') { try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { } return; }
    try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { } }
  };
  live.add(kill);
  const line = M.lang === 'py' ? 0 : 1;   // Node runs a copy with one extra line on top
  const seen = e => { if (e[0] === 0 && M.lang === 'py') { const id = pyNode(M, e[2]); e = [0, e[1], id, e[3], e[4]]; } return e; };
  const end = o => { if (over) return; over = true; clearTimeout(timer); each({ ...o, line: o.line ? o.line - line : 0 }); };
  const take = l => {
    if (over) return;
    if (l.startsWith(mark)) { let o; try { o = JSON.parse(l.slice(mark.length)); } catch { return; } if (o.t) { const t = o.t.map(seen).filter(e => e[0] !== 3 || ++lines <= 3000); if (t.length) each({ t }); } else end(o); }
    else if (l.trim() && ++lines <= 3000) each({ t: [[3, -1, l.slice(0, 2000)]] });
  };
  for (const s of [child.stdout, child.stderr]) { let left = ''; s.setEncoding('utf8'); s.on('data', d => { left += d; let k; while ((k = left.indexOf('\n')) >= 0) { take(left.slice(0, k).replace(/\r$/, '')); left = left.slice(k + 1); } if (left.length > 1e6) left = ''; }); s.on('end', () => { if (left) take(left); left = ''; }); }
  const done = new Promise(res => {
    child.on('error', e => { end({ bad: `Could not start it (${e.code || e.message}).`, line: 0, calls: 0, stop: true }); res(); });
    child.on('close', (code, sig) => { live.delete(kill); if (tmp) try { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); } catch { } end({ bad: `The program quit early (${sig || 'code ' + code}).`, line: 0, calls: 0, stop: true }); res(); });
  });
  timer = setTimeout(() => { end({ bad: `Stopped after ${limit / 1000} seconds.`, line: 0, calls: 0, stop: true }); kill(); }, limit);
  return { stop() { end({ bad: 'You stopped it.', line: 0, calls: 0, stop: true }); kill(); }, done };
}
const opts = cwd => ({ cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
/* a def (or its first decorator) starts on this line: which wall is that? */
const byLine = new WeakMap();
function pyNode(M, n) { let m = byLine.get(M); if (!m) byLine.set(M, m = new Map()); if (!m.has(n)) m.set(n, whereIs(M, n).id); return m.get(n); }

module.exports = { run, python };
