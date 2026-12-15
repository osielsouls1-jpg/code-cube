'use strict';
/* Shows a file as a cube in the browser and saves changes back to it. The page can switch to the other code files in the same folder, and to nothing else.
   Only this device can reach it, and only with the secret at the end of the link. */
const http = require('http'), crypto = require('crypto'), path = require('path');
const { page } = require('./page.js');
const { Doc, CubeError, idsIn } = require('./files.js');
const { analyze } = require('./engine.js');
const { run, python } = require('./run.js');

const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; worker-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const CUBE = 2823;   // C-U-B-E on a phone keypad
function serve(first, { port, host = '127.0.0.1', log = () => { }, limit, root = path.dirname(first.shown), only = false, ask = false } = {}) {
  const key = crypto.randomBytes(12).toString('base64url'), runs = new Set();
  let html, names, closing = false;
  const same = k => typeof k === 'string' && k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key));
  const json = (res, code, o) => { if (res.writableEnded || res.destroyed) return; const b = Buffer.from(JSON.stringify(o)); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': b.length }); res.end(b); };
  const body = req => new Promise((ok, no) => {
    let n = 0; const parts = []; req.on('data', d => { n += d.length; if (n > 8e6) { no(new CubeError('That is too big to save.')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { no(new CubeError('The page sent something unreadable.')); } }); req.on('error', no);
  });
  const now = doc => ({ text: doc.text, hash: doc.hash });
  /* every file that was opened so far, by its path from the folder */
  const desk = new Map(), idOf = f => path.relative(root, f).split(path.sep).join('/');
  const lay = (id, doc) => {
    const d = { id, doc, waiting: new Set() }, wake = () => { for (const w of [...d.waiting]) w(); };
    const off = doc.on(wake), unwatch = doc.watch(what => log(what === 'gone' ? `${doc.name} was deleted. Reopen or restore it before saving.` : `${doc.name} changed outside. The cube follows.`));
    d.end = () => { off(); unwatch(); wake(); }; desk.set(id, d); return d;
  };
  const start = lay(idOf(first.shown), first), files = () => only ? [start.id] : idsIn(root, first.shown);
  const pick = req => {
    let id = req.headers['x-cube-file']; if (!id) return start; try { id = decodeURIComponent(id); } catch { throw new CubeError('That file name is not readable.'); }
    if (desk.has(id)) return desk.get(id); if (!files().includes(id)) throw new CubeError(`${id} is not one of the code files in this folder.`);
    const d = lay(id, new Doc(path.join(root, id))); log(`Opened ${id}.`); return d;
  };

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin' })) res.setHeader(k, v);
    try {
      const url = new URL(req.url, 'http://x');
      if (!names.has(String(req.headers.host || '').toLowerCase())) return json(res, 421, { error: 'Wrong address.' });   // stops other websites that point their name at this port
      if (url.pathname === '/' && (req.method === 'GET' || req.method === 'HEAD')) { html ||= Buffer.from(page({ local: true })); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'content-length': html.length }); return res.end(req.method === 'HEAD' ? undefined : html); }
      if (!url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Nothing here.' });
      if (!same(req.headers['x-cube-key'])) return json(res, 403, { error: 'This link is old.' });
      const what = `${req.method} ${url.pathname}`;
      if (what === 'GET /api/files') return json(res, 200, { folder: path.basename(path.resolve(root)), files: files() });
      const { id, doc, waiting } = pick(req);
      if (what === 'GET /api/file') { doc.read(); const a = ask; ask = false; return json(res, 200, { id, ask: a, name: doc.name, path: doc.file, lang: doc.lang, python: doc.lang === 'py' && !!python(), ...now(doc) }); }
      if (what === 'GET /api/wait') {
        if (url.searchParams.get('h') !== doc.hash) return json(res, 200, now(doc));
        let t; const go = () => { waiting.delete(go); clearTimeout(t); if (closing || res.destroyed) return; if (url.searchParams.get('h') === doc.hash) { res.writeHead(204); res.end(); } else json(res, 200, now(doc)); };
        waiting.add(go); t = setTimeout(go, 25000); res.on('close', () => { waiting.delete(go); clearTimeout(t); }); return;
      }
      if (what === 'POST /api/save') {
        const b = await body(req); if (typeof b.text !== 'string' || typeof b.base !== 'string' || !/^[a-f0-9]{64}$/.test(b.base)) return json(res, 400, { error: 'Nothing to save.' });
        const r = doc.save(b.text, b.base); log(r.ok ? `Saved ${doc.name}.` : `${doc.name} had already changed, so nothing was overwritten.`); return json(res, r.ok ? 200 : 409, r.ok ? { ok: true, hash: r.hash } : { ok: false, ...now(doc) });
      }
      if (what === 'POST /api/run') {
        const b = await body(req); doc.read(); if (b.hash !== doc.hash) return json(res, 409, { error: 'The file just changed. Press Run again.' });
        for (const r of runs) r.stop(); log(`Running ${doc.name}.`);
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'x-accel-buffering': 'no' });
        const r = run(analyze(doc.text, doc.lang), doc.file, d => { if (!res.destroyed) res.write(JSON.stringify(d) + '\n'); }, { limit }); runs.add(r);
        res.on('close', () => r.stop()); r.done.then(() => { runs.delete(r); if (!res.destroyed) res.end(); }); return;
      }
      json(res, 404, { error: 'Nothing here.' });
    } catch (e) { if (!res.headersSent) json(res, e instanceof CubeError ? 400 : 500, { error: e.message }); else res.destroy(); if (!(e instanceof CubeError)) log(`Problem: ${e.message}`); }
  });
  server.keepAliveTimeout = 5000;
  return new Promise((ok, no) => {
    const listen = p => server.listen(p, host);
    let tried = false; server.on('error', e => { if (!tried && (e.code === 'EADDRINUSE' || e.code === 'EACCES')) { tried = true; if (port) log(`Port ${port} is taken, so I picked another one.`); listen(0); } else no(e); });
    server.on('listening', () => {
      const p = server.address().port, shown = /^(0\.0\.0\.0|::)$/.test(host) ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
      names = new Set([`127.0.0.1:${p}`, `localhost:${p}`, `[::1]:${p}`, `penguin.linux.test:${p}`, `${shown}:${p}`.toLowerCase()]);
      ok({ url: `http://${shown}:${p}/#${key}`, port: p, key, close: () => new Promise(f => { closing = true; for (const r of runs) r.stop(); for (const d of desk.values()) d.end(); server.close(f); server.closeAllConnections?.(); }) });
    });
    listen(port === undefined ? CUBE : port);
  });
}
module.exports = { serve };
