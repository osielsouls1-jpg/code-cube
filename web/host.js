/* ---------- talks to the program in the terminal that opened this page ---------- */
const host = (() => {
  let file = ''; const key = location.hash.slice(1), gone = 'The program in your terminal stopped. Start codecube again.';
  const call = async (url, opt = {}) => {
    let r; try { r = await fetch(url, { ...opt, cache: 'no-store', headers: { 'x-cube-key': key, ...(file ? { 'x-cube-file': encodeURIComponent(file) } : {}), ...(opt.body ? { 'content-type': 'application/json' } : {}) } }); } catch (x) { if (opt.signal?.aborted) throw x; throw new Error(gone); }
    if (r.status === 403) throw Object.assign(new Error('This link is old. Go back to the terminal and open the new one.'), { over: true });
    return r;
  };
  const body = async r => { const d = await r.json().catch(() => ({})); if (!r.ok && r.status !== 409) throw new Error(d.error || 'Something went wrong in the program.'); return d; };
  return {
    name: '', python: false,
    /* with an id it switches to that file, and stays on the old one if that does not work */
    async open(id) { const was = file; if (id) file = id; try { const f = await body(await call('/api/file')); file = f.id; this.name = f.name; this.python = f.python; return f; } catch (x) { file = was; throw x; } },
    get file() { return file; },
    async files() { return body(await call('/api/files')); },
    async save(text, base) { return body(await call('/api/save', { method: 'POST', body: JSON.stringify({ text, base }) })); },
    async wait(h, signal) { const r = await call('/api/wait?h=' + encodeURIComponent(h), { signal }); return r.status === 204 ? null : body(r); },
    async run(h, signal, each) {
      const r = await call('/api/run', { method: 'POST', body: JSON.stringify({ hash: h }), signal }); if (!r.ok) await body(r).then(d => { throw new Error(d.error || 'The file changed. Try again.'); });
      const rd = r.body.getReader(), dec = new TextDecoder(); let left = '';
      for (;;) { const { done, value } = await rd.read(); left += done ? '' : dec.decode(value, { stream: true }); let k; while ((k = left.indexOf('\n')) >= 0) { const l = left.slice(0, k); left = left.slice(k + 1); if (l.trim()) each(JSON.parse(l)); } if (done) return; }
    }
  };
})();
