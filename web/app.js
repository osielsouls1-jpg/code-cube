/* ---------- app ---------- */
const $ = s => document.querySelector(s), el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const stage = $('#stage'), world = $('#world'), cube = $('#cube'), block = $('#block'), hint = $('#hint');
const touch = matchMedia('(pointer:coarse)').matches, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const wc = d => 'w' + (d < 6 ? d : d % 2 ? 5 : 4);
const store = { get(k) { try { return JSON.parse(localStorage.getItem('cube.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('cube.' + k, JSON.stringify(v)); } catch { } } };

let M, path = [], pages = [], pos = [], litBy = new Map(), undo = [], trace = null, mode = 'view', G = {}, sample = null, saver = null, dragging = false;
const seen = store.get('seen') || {};
const cam = { u: 0, uT: 0, uv: 0, c: 1, cT: 1, cv: 0, y: -38, yT: -38, yv: 0, o: 0, oT: 0, ov: 0 };
const flat = () => cam.cT === 0, at = () => Math.round(clamp(cam.uT, 0, path.length - 1)), node = i => M.nodes[path[i].id];

/* ---- source in, path out ---- */
const extend = p => extendPath(M, litBy, p), wayTo = id => pathTo(M, id);
function setPath(p) { path = extend(p); dropPages(); tabs(); }
function setSource(src, opt = {}) {
  const keep = M && opt.keep !== false ? path.slice(0, at() + 1).map(x => M.nodes[x.id].name) : ['Front'];
  M = addDoors(analyze(src, opt.lang)); const p = samePath(M, keep), u = p.length - 1; path = extend(p); cam.uT = Math.min(cam.uT, u); cam.u = Math.min(cam.u, path.length - 1);
  dropPages(); buildCube(); tabs(); if (!host) store.set('src', M.src);
  if (!opt.quiet) quietRun();
}

/* ---- walls as flat pages ---- */
function codeLines(n, lit, mini) {
  const L = [[]], by = new Map(); n.doors.forEach((d, k) => { if (d.kind === 'call') by.set(d.s, k); });
  const on = [new Set()];
  for (const t of n.toks) t.v.split('\n').forEach((p, j) => {
    if (j) { L.push([]); on.push(new Set()); } const out = L[L.length - 1]; if (!out.length && !mini) p = p.replace(/^\s+/, ''); if (!p) return; const k = by.get(t.s), x = esc(p);
    if (k !== undefined) { const d = n.doors[k]; on[on.length - 1].add(k); const w = d.to === null ? 'new' : wc(M.nodes[d.to].depth);
      out.push(mini ? (d.to === null ? x : `<u class="${w}" data-t="${d.to}">${x}</u>`) : `<span class="door ${w}${k === lit ? ' lit' : ''}" role="button" tabindex="0" data-d="${k}" aria-label="${x}, ${d.to === null ? 'not written yet' : 'go in'}">${x}</span>`); }
    else out.push(mini ? x : t.t === 'kw' || t.t === 'tag' ? `<span class="k">${x}</span>` : t.t === 'str' || t.t === 'num' ? `<span class="v">${x}</span>` : t.t === 'com' ? `<span class="m">${x}</span>` : x);
  });
  return L.map((h, i) => ({ h: h.join(''), on: on[i] }));
}
const bareName = n => n.kind === 'class' || n.kind === 'style';
const sigOf = n => esc(n.name) + (bareName(n) ? '' : `(${esc(n.params.join(', '))})`);
function trayHTML(n) {
  if (n.empty) return `<div class="tray"><p class="say">Nothing is behind this name yet.</p><div class="row"><button class="btn" data-a="write">Write it</button>${sample ? '<button class="btn go" data-a="claude">Have Claude write it</button>' : ''}</div></div>`;
  if (!trace || trace.src !== M.src) return '';
  const b = trace.bad, bad = !b ? '' : b.id === n.id ? `<p class="say">${esc(b.msg)}</p>` : !n.id ? `<p class="say">It stopped on the ${esc(M.nodes[b.id].name)} wall.</p><button class="btn" data-a="bad">Go there</button>` : '';
  if (!n.id) { const out = trace.prints.map(p => p.text).join('\n'); return out || bad ? `<div class="tray">${out ? `<h2>Printed</h2><pre>${esc(out)}</pre>` : ''}${bad}</div>` : ''; }
  const c = trace.calls.filter(k => k.id === n.id); if (!c.length && !bad) return '';
  return `<div class="tray"><h2>Last run</h2>${bad}${c.slice(0, 3).map(k => `<p>${esc(n.name)}(${esc(k.args)}) → <b>${k.err ? 'stopped' : esc(k.ret === undefined ? '…' : said(k.ret))}</b></p>`).join('')}${c.length > 3 ? `<p class="m">and ${c.length - 3} more</p>` : ''}</div>`;
}
function page(i) {
  if (pages[i]) return pages[i];
  const { door } = path[i], n = node(i), e = el('article', 'page ' + wc(n.depth)); let h = '', part = '';
  const L = n.text ? codeLines(n, door) : [{ h: '', on: new Set() }], raws = n.text.split('\n'), oops = trace && trace.src === M.src && trace.bad && trace.bad.id === n.id ? trace.bad : null;
  h += L.map((l, k) => { const d = Math.min(20, /^\s*/.exec(raws[k] || '')[0].replace(/\t/g, '  ').length) + 2, on = l.on.has(door), er = oops && oops.row === k; return `<div class="ln${on ? ' on' : ''}${l.on.size ? ' has' : ''}${er ? ' er' : ''}" style="--d:${d}"><i aria-hidden="true">${er ? '!' : on ? '→' : k + 1}</i><code>${l.h || ' '}</code></div>`; }).join('');
  n.doors.forEach((d, k) => { if (d.kind === 'call') return; if (part !== d.kind) { part = d.kind; h += `<div class="part">${d.kind === 'kid' ? 'Inside it' : n.text.trim() ? 'Not called from this wall' : 'Pieces in this file'}</div>`; } const t = M.nodes[d.to]; h += `<div class="ln has${k === door ? ' on' : ''}" style="--d:2"><i aria-hidden="true">${k === door ? '→' : ''}</i><code><span class="door ${wc(t.depth)}${k === door ? ' lit' : ''}" role="button" tabindex="0" data-d="${k}">${esc(t.name)}</span>${bareName(t) ? '' : `<span class="m">(${esc(t.params.join(', '))})</span>`}${t.route ? ` <span class="m">${esc(t.route)}</span>` : ''}</code></div>`; });
  e.innerHTML = `<div class="scroll"><div class="code">${h}</div>${trayHTML(n)}</div>`;
  e.style.width = G.W + 'px'; e.style.height = G.H + 'px'; e.style.visibility = 'hidden'; e.dataset.i = i;
  const left = Math.min(5, M.L - 1 - n.depth); if (left > 0) e.style.boxShadow = Array.from({ length: left }, (_, k) => `${(k + 1) * 5}px ${(k + 1) * 5}px 0 var(--c${Math.min(5, n.depth + k + 1)})`).join(',');
  world.append(e); return pages[i] = e;
}
function dropPages() { for (const p of pages) if (p) p.remove(); pages = []; pos = [[0, 0]]; }
function doorXY(i) {
  const e = page(i), d = e.querySelector('.door.lit'); if (!d) return [0, 0];
  return [clamp(d.offsetLeft + d.offsetWidth / 2 - G.W / 2, -.42 * G.W, .42 * G.W), clamp(d.offsetTop + d.offsetHeight / 2 - e.firstChild.scrollTop - G.H / 2, -.42 * G.H, .42 * G.H)];
}
function posAt(i) { if (!pos[i]) { const a = posAt(i - 1), d = doorXY(i - 1); pos[i] = [a[0] + G.K * d[0], a[1] + G.K * d[1]]; } return pos[i]; }

/* ---- the cube ---- */
function plane(e, O, U, V, s = 100) {
  const n = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], l = Math.hypot(...n) || 1, f = x => Math.abs(x) < 1e-6 ? 0 : +x.toFixed(5);
  e.style.transform = `matrix3d(${[...U.map(x => f(x / s)), 0, ...V.map(x => f(x / s)), 0, ...n.map(x => f(x / l)), 0, ...O.map(f), 1]})`;
}
let C = null;
function buildCube() {
  block.innerHTML = ''; if (!M || !G.S) return;
  const S = G.S, T = 7; C = { slabs: [], th: [], strips: new Map(), gap: -1, side: 0 };
  M.layers.forEach((ids, d) => {
    const s = el('div', 'slab ' + wc(d)), face = el('div', 'face ' + wc(d)), r = el('div', 'eg'), t = el('div', 'eg'), fr = el('div', 'fr');
    face.style.cssText = `width:${S}px;height:${S}px`; fr.style.cssText = `width:${S}px;height:${S}px`; r.style.setProperty('--m', '74%'); t.style.setProperty('--m', '88%');
    const per = Math.ceil(ids.length / Math.ceil(ids.length / 9)), cols = []; for (let i = 0; i < ids.length; i += per) cols.push(ids.slice(i, i + per));
    const cw = S / cols.length; let f = 11.5; const pend = [];
    cols.forEach((col, ci) => {
      const w = col.map(i => Math.min(16, M.nodes[i].rows) + 1), sum = w.reduce((a, b) => a + b, 0), a = sum * .22 / col.length; let y = 0;
      col.forEach((id, k) => { const h = S * (w[k] + a) / (sum + a * col.length); f = Math.min(f, (h - 7) / (Math.min(16, M.nodes[id].rows) * 1.5)); pend.push([id, ci * cw, y, cw, h]); y += h; });
    });
    f = Math.max(3.2, f);
    for (const [id, x, y, w, h] of pend) {
      const n = M.nodes[id], q = el('div', 'strip ' + wc(d)), L = n.text ? codeLines(n, -1, true).slice(0, 16) : [];
      q.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; q.dataset.id = id;
      q.innerHTML = `<pre aria-hidden="true" style="font-size:${f.toFixed(2)}px">${L.map(l => l.h).join('\n')}</pre>${id ? `<b${cols.length > 1 ? ' style="font-size:13px"' : ''}>${esc(n.name)}</b>` : ''}`;
      if (!id) { const pr = el('pre', 'mini'); pr.style.fontSize = f * .94 + 'px'; pr.ariaHidden = 'true'; q.append(pr); C.mini = pr; }
      face.append(q); C.strips.set(id, { el: q, x, y, w, h, f, d });
    }
    s.append(face, r, t); block.append(fr, s); C.slabs.push({ s, face, r, t, fr, ids });
  });
  C.gs = el('div', 'gs'); block.append(C.gs);
  C.rods = [0, 1, 2, 3].map(() => { const e = el('div', 'th'); block.append(e); return e; });
  const E = M.edges.slice(0, 140);
  for (const [a, b] of E) { const e = el('div', 'th'), h = el('div', 'th hot'); h.style.visibility = 'hidden'; block.append(e, h); C.th.push({ a, b, e, h, p: 0 }); }
  for (const [id, q] of C.strips) { q.fl = el('div', 'fl ' + wc(q.d), esc(M.nodes[id].name)); q.fl.dataset.id = id; block.append(q.fl); }
  mark(); miniOut();
}
function miniOut() { if (C && C.mini) { const o = trace && trace.src === M.src ? trace.prints.map(p => p.text).join('\n') : ''; C.mini.textContent = o ? 'Printed\n' + o.split('\n').slice(0, 7).join('\n') : ''; } }
function mark() { if (C) for (const [id, q] of C.strips) q.el.classList.toggle('me', path.length && id === node(at()).id && (id !== 0 || cam.uT > 0)); }
function placeThreads(gap, side) {
  if (Math.abs(C.gap - gap) < .05 && C.side === side) return; C.gap = gap; C.side = side;
  const S = G.S, T = 7, H = S / 2, X = k => side * (H - 12 - (k % 4) * 9);
  C.th.forEach((t, k) => {
    const A = C.strips.get(t.a), B = C.strips.get(t.b), n = M.nodes[t.a], r = n.refs.find(r => r.to === t.b);
    const line = r ? n.text.slice(0, r.s).split('\n').length - .5 : n.rows / 2, ya = clamp(A.y + 4 + line * A.f * 1.5, A.y + 4, A.y + A.h - 4) - H, yb = B.y + B.h - 12 - H;
    t.A = [X(k), ya, -A.d * gap - T]; t.D = [0, yb - ya, -(B.d - A.d) * gap + T]; const l = Math.hypot(...t.D); t.V = [0, t.D[2] / l, -t.D[1] / l]; if (t.V[1] < 0) t.V = t.V.map(x => -x);
    line3(t.e, t.A, t.D, t.V, 1.6); t.p = -1;
  });
  /* names on the side: only the column next to it, and only where there is room */
  const taken = [];
  for (const [id, q] of C.strips) { const z = -q.d * gap - T, w = Math.max(22, gap - T - 3), y = Math.max(q.y + 2, q.y + q.h - 22) - H; q.out = (side > 0 ? q.x + q.w < S - 2 : q.x > 2) || y < (taken[q.d] ?? -1e9) + 17; if (!q.out) taken[q.d] = y; q.fl.style.width = w + 'px'; q.fl.style.transform = side > 0 ? `matrix3d(0,0,-1,0, 0,1,0,0, 1,0,0,0, ${H + .5},${y},${z},1)` : `matrix3d(0,0,1,0, 0,1,0,0, -1,0,0,0, ${-H - .5},${y},${z - w},1)`; }
  C.slabs.forEach(s => { plane(s.r, [side * H, -H, 0], [0, 0, -T], [0, S, 0]); plane(s.t, [-H, -H, 0], [S, 0, 0], [0, 0, -T]); });
}
function line3(e, A, D, V, w) { plane(e, [A[0] - V[0] * w / 2, A[1] - V[1] * w / 2, A[2] - V[2] * w / 2], D, V.map(x => x * w)); }

/* ---- camera ---- */
/* scale and shift that fit the turned cube in the stage */
function frame(yaw, pit, deep, flag, side) {
  const H = G.S / 2, r = Math.PI / 180, cy = Math.cos(yaw * r), sy = Math.sin(yaw * r), cp = Math.cos(-pit * r), sp = Math.sin(-pit * r), P = G.P, q = [];
  const add = (x, y, z) => { const X = x * cy + z * sy, Z = z * cy - x * sy; q.push([X, y * cp - Z * sp, y * sp + Z * cp]); };
  for (const x of [-H, H]) for (const z of [deep / 2, -deep / 2 - 7]) { add(x, -H, z); add(x, H + 30, z); } add(side * H, H - 12, -deep / 2 - 7 - flag);
  let k = 1, b; for (let i = 0; i < 7; i++) { b = [1e9, -1e9, 1e9, -1e9]; for (const [x, y, z] of q) { const w = P / (P - k * z), X = k * x * w, Y = k * y * w; b[0] = Math.min(b[0], X); b[1] = Math.max(b[1], X); b[2] = Math.min(b[2], Y); b[3] = Math.max(b[3], Y); } if (i < 6) k = Math.min(1.5, k * Math.min((G.sw - 22) / (b[1] - b[0]), (G.sh - 14) / (b[3] - b[2]))); }
  return [k, -(b[0] + b[1]) / 2, -(b[2] + b[3]) / 2];
}
const depthAt = u => { const i = Math.floor(clamp(u, 0, path.length - 1)), a = node(i).depth, b = i + 1 < path.length ? node(i + 1).depth : a; return lerp(a, b, u - i); };
function render() {
  if (!path.length || !G.W) return;
  const { W: w, H: h, S, ox, oy } = G, u = clamp(cam.u, -.12, path.length - .88), e = smooth(cam.c), L = M.L, z = depthAt(clamp(u, 0, path.length - 1)), yaw = cam.y, ay = Math.abs(yaw);
  const gap = clamp(S * 1.14 / Math.max(L - 1, 1.7), 26, 110) * lerp(1, 1.36, smooth((ay - 36) / 36)), zs = ((L - 1 - z) / 2 + z) * gap, pit = e * lerp(23, 9, smooth((ay - 30) / 55)), side = yaw <= 0 ? 1 : -1;
  if (e > 0) {
    const f = frame(yaw, pit, (L - 1 - z) * gap, gap * smooth((ay - 8) / 18), side), k = lerp(1, f[0], e);
    world.style.transform = `translate3d(${f[1] * e}px,${cam.o + f[2] * e}px,0) scale3d(${k},${k},${k}) rotateX(${-pit}deg) rotateY(${yaw}deg)`;
  } else world.style.transform = cam.o ? `translate3d(0,${cam.o}px,0)` : 'none';
  cube.style.display = e > .004 ? '' : 'none';
  if (e > .004) {
    placeThreads(gap, side); block.style.transform = `translateZ(${zs}px)`; const show = smooth((e - .12) / .55);
    C.slabs.forEach((s, d) => {
      const p = clamp(z - d, 0, 1), o = show * (1 - smooth(p * 1.5)), hide = o < .01;
      s.s.style.transform = `translate3d(0,${-p * 70}px,${-d * gap + p * 150}px)`; s.s.style.visibility = hide ? 'hidden' : ''; s.s.style.pointerEvents = p > .4 ? 'none' : '';
      s.face.style.transform = `translate(${-S / 2}px,${-S / 2}px)`; s.face.style.opacity = s.r.style.opacity = s.t.style.opacity = o;
      s.fr.style.transform = `translate3d(${-S / 2}px,${-S / 2}px,${-d * gap}px)`; s.fr.style.opacity = show * smooth(p * 2) * .55 * clamp(2 - (z - d)); s.fr.style.visibility = p < .02 ? 'hidden' : '';
      s.o = o; const nm = ay < 20 || Math.round(z) === d; if (s.nm !== nm) { s.nm = nm; s.face.classList.toggle('bare', !nm); }
    });
    for (const t of C.th) { const o = C.slabs[C.strips.get(t.a).d].o; t.e.style.opacity = o * .75; t.e.style.visibility = o < .02 ? 'hidden' : ''; if (t.p !== (t.want || 0)) { t.p = t.want || 0; t.h.style.visibility = t.p > .01 ? '' : 'hidden'; if (t.p > .01) line3(t.h, [t.A[0] + C.side, t.A[1], t.A[2]], t.D.map(x => x * t.p), t.V, 6); } }
    for (const q of C.strips.values()) { const o = C.slabs[q.d].o * smooth((ay - 8) / 18); q.fl.style.opacity = o; q.fl.style.visibility = o < .02 || q.out ? 'hidden' : ''; }
    const H = S / 2, zn = -Math.max(0, z - 1) * gap, dz = -(L - 1) * gap - zn || -1; C.rods.forEach((r, k) => { line3(r, [k % 2 ? H : -H, k > 1 ? H : -H, zn], [0, 0, dz], [0, 1, 0], 1.5); r.style.opacity = show * .6; });
    plane(C.gs, [-H - 8, H + 34, -z * gap + 14], [S + 16, 0, 0], [0, 0, -(L - 1 - z) * gap - 28]); C.gs.style.opacity = show;
  }
  /* flat walls: fly through the marked door */
  const i0 = Math.floor(clamp(u, 0, path.length - 1)), fr = clamp(u, 0, path.length - 1) - i0, a = posAt(i0), b = i0 + 1 < path.length ? posAt(i0 + 1) : a, cx = lerp(a[0], b[0], fr), cy = lerp(a[1], b[1], fr), over = u - clamp(u, 0, path.length - 1);
  const cur = Math.round(clamp(u, 0, path.length - 1)), moving = Math.abs(u - Math.round(u)) > .0015;
  page(cur); if (moving && i0 + 1 < path.length) { page(i0); page(i0 + 1); }
  pages.forEach((p, i) => {
    if (!p) return; const rel = i - u, near = rel > -.85 && rel < 1.6; let o = rel < 0 ? 1 - smooth((-rel - .1) / .38) : 1;
    if (e > 0) o *= i === cur ? 1 - smooth((e - .3) / .45) : 1 - smooth(e * 4);
    if (!near || o < .01 || (!moving && i !== cur)) { p.style.visibility = 'hidden'; return; }
    p.style.visibility = ''; p.style.opacity = o; p.style.zIndex = path.length - i;
    let x = a0(i)[0] - cx - w / 2 + ox, y = a0(i)[1] - cy - h / 2 + oy, Z = -rel * G.D, s = 1;
    if (e > 0) { const q = C.strips.get(path[i].id), k = q.f / 17; x = lerp(x, q.x - S / 2, e); y = lerp(y, q.y - S / 2, e); Z = lerp(Z, zs - q.d * gap + 2, e); s = lerp(1, k, e); }
    p.style.transform = moving || e > 0 ? `translate3d(${x}px,${y}px,${Z}px) scale(${s})` : `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  });
  const tn = fr > .0015 && i0 + 1 < path.length && e < .02; tun.forEach(t => t.style.visibility = tn ? '' : 'hidden');
  if (tn) {
    const k = wc(node(i0 + 1).depth), zn = (u - i0) * G.D, zf = zn - G.D, N = [a[0] - cx - w / 2 + ox, a[1] - cy - h / 2 + oy, zn], F = [b[0] - cx - w / 2 + ox, b[1] - cy - h / 2 + oy, zf], D = [F[0] - N[0], F[1] - N[1], -G.D];
    [[N, [w, 0, 0], 84], [[N[0], N[1] + h, zn], [w, 0, 0], 62], [N, [0, h, 0], 74], [[N[0] + w, N[1], zn], [0, h, 0], 70]].forEach(([O, U, m], j) => { const t = tun[j]; if (t.dataset.k !== k) { t.dataset.k = k; t.className = 'tun ' + k; } t.style.setProperty('--m', m + '%'); plane(t, O, U, D); });
  }
  if (over && e < .01) world.style.transform = `translate3d(0,${-over * 260}px,0)`;
}
const a0 = i => posAt(i);
const tun = [0, 1, 2, 3].map(() => { const e = el('div', 'tun'); e.style.visibility = 'hidden'; world.append(e); return e; });

let raf = 0, last = 0, was = 0;
function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } world.classList.add('mv'); }
function spring(k, w, dt) {
  const T = cam[k + 'T']; if (still) { const m = cam[k] !== T; cam[k] = T; cam[k + 'v'] = 0; return m; }
  const d = cam[k] - T, v = cam[k + 'v'], t = (v + w * d) * dt, ex = Math.exp(-w * dt); cam[k + 'v'] = (v - w * t) * ex; cam[k] = T + (d + t) * ex;
  const eps = k === 'u' || k === 'c' ? .0006 : .03; if (Math.abs(cam[k] - T) < eps && Math.abs(cam[k + 'v']) < eps * 12) { cam[k] = T; cam[k + 'v'] = 0; return false; } return true;
}
function tick(now) {
  raf = 0; const dt = Math.min(.034, Math.max(.001, (now - last) / 1000)); last = now; let live = false;
  if (dragging !== 'u') live = spring('u', 11, dt) || live; if (dragging !== 'y') { live = spring('c', 8.5, dt) || live; live = spring('y', 8.5, dt) || live; } live = spring('o', 11, dt) || live;
  if (play.on) { step(dt); live = true; }
  const r = Math.round(clamp(cam.u, 0, path.length - 1)); if (r !== was) { was = r; if (flat() && mode === 'view' && navigator.userActivation?.hasBeenActive) try { navigator.vibrate?.(7); } catch { } }
  render(); if (live || dragging) raf = requestAnimationFrame(tick); else { world.classList.remove('mv'); render(); settled(); }
}
function settled() { say(); for (const p of pages) if (p) p.inert = !(flat() && +p.dataset.i === at()); if (document.activeElement === document.body && seen.in && !touch) stage.focus({ preventScroll: true }); }

/* ---- moves ---- */
function goTo(i) {
  i = clamp(Math.round(i), 0, path.length - 1); if (i > at()) seen.in = 1; if (i < at()) seen.out = 1; if (!flat() && i !== at()) seen.peel = 1; store.set('seen', seen);
  cam.uT = i; tabs(); mark(); say(); kick();
}
function goIn() {
  const i = at(); if (i < path.length - 1) return goTo(i + 1);
  const d = node(i).doors[path[i].door]; if (!d) return; if (d.to === null) return newWall(d);
  path = extend([...path, { id: d.to }]); tabs(); goTo(i + 1);
}
const goOut = () => goTo(at() - 1);
function enter(k) {
  const i = at(), n = node(i), d = n.doors[k]; if (!d) return; if (d.to === null) return newWall(d);
  if (path[i].door !== k) { litBy.set(n.name, M.nodes[d.to].name); path = extend([...path.slice(0, i), { id: n.id, door: k }, { id: d.to }]); const cur = pages[i], top = cur ? cur.firstChild.scrollTop : 0; for (let j = i; j < pages.length; j++) if (pages[j]) pages[j].remove(); pages.length = i; pos.length = i + 1; page(i).firstChild.scrollTop = top; pos.length = i + 1; render(); }
  else { pos.length = i + 1; if (path.length === i + 1) path = extend([...path, { id: d.to }]); }
  goTo(i + 1);
}
function turn(on, yaw) { cam.cT = on ? 1 : 0; cam.yT = on ? yaw ?? (Math.abs(cam.y) > 20 ? cam.y : -38) : 0; if (on) { seen.turn = 1; store.set('seen', seen); } $('#turn').textContent = on ? 'Flat' : 'Turn'; mark(); say(); kick(); }
function openNode(id) {
  const k = path.findIndex(x => x.id === id); if (k >= 0) goTo(k); else { const p = wayTo(id); if (!p) return; p.forEach((x, i) => { if (i + 1 < p.length) litBy.set(M.nodes[x.id].name, M.nodes[p[i + 1].id].name); }); const u = p.length - 1; path = extend(p); dropPages(); cam.u = cam.uT = u; cam.uv = 0; tabs(); }
  if (play.on) pause(); turn(false);
}

/* ---- words around the cube ---- */
function tabs() {
  const t = $('#tabs'), a = at();
  t.innerHTML = path.map((p, i) => `<button class="${wc(node(i).depth)}" data-i="${i}"${i === a ? ' aria-current="true"' : ''}>${esc(node(i).name)}</button>`).join('');
  const c = t.children[a]; if (c) t.scrollLeft = c.offsetLeft - t.offsetLeft - t.clientWidth / 2 + c.offsetWidth / 2;
  $('#out').disabled = a === 0; const d = node(a).doors[path[a].door]; $('#in').disabled = !d;
}
let toast = null, toastT = 0;
function tell(msg, act, label) { toast = { msg, act, label }; clearTimeout(toastT); toastT = setTimeout(() => { toast = null; say(); }, 7000); say(); }
function say() {
  if (!M || !path.length || mode === 'ask') return;
  if (toast) { hint.textContent = toast.msg + ' '; if (toast.act) { const b = el('button', '', esc(toast.label)); b.onclick = () => { const f = toast.act; toast = null; f(); say(); }; hint.append(b); } return; }
  if (down) { hint.textContent = 'The program in your terminal stopped. Start codecube again to keep working.'; return; }
  const a = at(), n = node(a), up = touch ? 'Swipe up' : 'Scroll', dn = touch ? 'Swipe down' : 'Scroll back', sw = touch ? 'Swipe sideways' : 'Drag sideways', leaf = a === path.length - 1; let s;
  if (mode === 'edit') s = 'Any name you make up and call, like sendText(order), becomes a door.';
  else if (!flat()) s = !seen.peel ? `${up} to peel walls. Tap a piece to open it.` : `${M.L} ${M.L === 1 ? 'wall' : 'walls'}, ${M.nodes.length} ${M.nodes.length === 1 ? 'piece' : 'pieces'}. Tap one to open it.`;
  else if (!seen.in && !leaf) s = `${up} to go in through the marked name.`;
  else if (!seen.out && a) s = `${dn} to come back out.`;
  else if (!seen.turn) s = `${sw} to turn the cube.`;
  else s = a ? `${n.name} is on wall ${n.depth + 1} of ${M.L}.` + (leaf && !n.doors.length ? ' Nothing deeper here.' : '') : 'Tap any colored name to go in there.';
  if (hint.textContent !== s) hint.textContent = s;
}

/* ---- touch, mouse, wheel, keys ---- */
let g = null, ate = 0;
const scroller = () => pages[at()]?.firstChild, canScroll = dy => { const s = scroller(); return flat() && s && s.scrollHeight > s.clientHeight + 2 && (dy > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 1); };
const begin = (x, y) => { g = { x, y, lx: x, ly: y, t: performance.now(), k: null, u: cam.u, yaw: cam.y, flat: flat(), v: 0 }; };
function drag(x, y) {
  const dx = x - g.x, dy = y - g.y, now = performance.now();
  if (!g.k) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return false;
    if (Math.abs(dx) > Math.abs(dy)) g.k = 'y'; else if (canScroll(-dy)) g.k = 'scroll'; else g.k = 'u';
    g.x = x; g.y = y; g.u = cam.u; g.yaw = cam.y; if (g.k === 'u' || g.k === 'y') { dragging = g.k; if (toast) { toast = null; say(); } kick(); } return g.k !== 'scroll';
  }
  if (g.k === 'scroll') return false;
  const dt = Math.max(1, now - g.t) / 1000;
  if (g.k === 'u') { const u = g.u - dy / (G.sh * .52), hi = path.length - 1, r = u < 0 ? u * .25 : u > hi ? hi + (u - hi) * .25 : u; g.v = lerp(g.v, (r - cam.u) / dt, .5); cam.u = r; }
  else { const yaw = clamp(g.yaw + dx * .42, -90, 90); g.v = lerp(g.v, (yaw - cam.y) / dt, .5); cam.y = yaw; if (g.flat) cam.c = clamp(Math.abs(yaw) / 24); }
  g.t = now; kick(); return true;
}
function end() {
  if (!g) return; const k = g.k, v = performance.now() - g.t > 90 ? 0 : g.v; dragging = false;
  if (k === 'u') { cam.uv = clamp(v, -6, 6); const t = Math.abs(v) > .5 ? (v > 0 ? Math.ceil(cam.u) : Math.floor(cam.u)) : Math.abs(cam.u - g.u) > .22 ? (cam.u > g.u ? Math.ceil(cam.u - .2) : Math.floor(cam.u + .2)) : Math.round(g.u); const last = cam.uT; goTo(t); if (t > last && last === path.length - 1) { const d = node(last).doors[path[last].door]; if (d && d.to !== null) goIn(); } }
  if (k === 'y') { const t = clamp(cam.y + v * .12, -88, 88); if (g.flat ? Math.abs(t) > 11 : Math.abs(t) > 14) turn(true, Math.sign(t) * Math.max(Math.abs(t), g.flat ? 38 : 14)); else turn(false); }
  if (k) ate = performance.now(); g = null; kick();
}
const free = e => mode === 'view' && !e.target.closest('#play');
stage.addEventListener('touchstart', e => { if (!free(e)) return; if (e.touches.length === 2) { const [a, b] = e.touches; g = { k: 'pinch', d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), u: cam.u, v: 0, t: 0 }; dragging = 'u'; kick(); } else if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
stage.addEventListener('touchmove', e => {
  if (!g) return;
  if (g.k === 'pinch') { if (e.touches.length < 2) return; const [a, b] = e.touches; cam.u = clamp(g.u + Math.log2(Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / g.d) * 1.1, -.1, path.length - .9); kick(); e.preventDefault(); return; }
  if (drag(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
}, { passive: false });
const lift = () => { if (g && g.k === 'pinch') { dragging = false; const u = g.u; g = null; ate = performance.now(); goTo(Math.abs(cam.u - u) > .2 ? (cam.u > u ? Math.ceil(cam.u - .2) : Math.floor(cam.u + .2)) : u); } else end(); };
stage.addEventListener('touchend', lift); stage.addEventListener('touchcancel', lift);
stage.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button || !free(e)) return; begin(e.clientX, e.clientY); });
addEventListener('pointermove', e => { if (g && e.pointerType === 'mouse') { if (!e.buttons) return end(); drag(e.clientX, e.clientY); } });
addEventListener('pointerup', e => { if (e.pointerType === 'mouse') end(); });
let wa = 0, wt = 0, wu = 0;
stage.addEventListener('wheel', e => {
  if (mode !== 'view') return; const m = e.deltaMode ? 30 : 1; let dy = e.deltaY * m; const dx = e.deltaX * m;
  if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy) * 1.4) { e.preventDefault(); const y = clamp((flat() ? 0 : cam.yT) - dx * .25, -88, 88); if (flat()) { wa += dx; if (Math.abs(wa) > 60) { wa = 0; turn(true, -38 * Math.sign(dx)); } } else if (Math.abs(y) < 10) turn(false); else { cam.yT = y; kick(); } return; }
  if (e.ctrlKey) dy *= -4; else if (canScroll(dy) && !wt) return; e.preventDefault();
  if (!wt) { wa = 0; wu = at(); } wa += dy; clearTimeout(wt); cam.uT = clamp(wu + wa / 230, -.08, path.length - .92); kick();
  wt = setTimeout(() => { wt = 0; const t = Math.abs(wa) > 45 ? (wa > 0 ? Math.max(wu + 1, Math.ceil(cam.uT - .3)) : Math.min(wu - 1, Math.floor(cam.uT + .3))) : wu; cam.uT = wu; goTo(t); }, 130);
}, { passive: false });
stage.addEventListener('click', e => {
  if (performance.now() - ate < 250) return; const a = e.target.closest('[data-a]'); if (a) return act(a.dataset.a);
  if (mode !== 'view') return; const s = e.target.closest('.strip,.fl'); if (s && !flat()) return openNode(+s.dataset.id);
  const d = e.target.closest('.door'); if (d) return enter(+d.dataset.d);
  const l = e.target.closest('.ln.has'); if (l) { let b = null, m = 1e9; for (const x of l.querySelectorAll('.door')) { const r = x.getBoundingClientRect(), q = Math.max(r.left - e.clientX, e.clientX - r.right, 0); if (q < m) { m = q; b = x; } } if (b) enter(+b.dataset.d); }
});
addEventListener('keydown', e => {
  if ($('#file').open || $('#sure').open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode === 'edit') { if (e.key === 'Escape') { e.preventDefault(); closeEdit(false); } return; }
  if (mode !== 'view' || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  const door = e.target.closest?.('.door'), k = e.key;
  if (door && (k === 'Enter' || k === ' ')) { e.preventDefault(); return enter(+door.dataset.d); }
  if (e.target.tagName === 'BUTTON' && (k === 'Enter' || k === ' ')) return;
  if (k === 'ArrowRight' || k === 'PageDown' || k === 'Enter') goIn(); else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Escape' || k === 'Backspace') flat() ? goOut() : turn(false);
  else if ((k === 'ArrowDown' || k === 'ArrowUp') && flat()) { const i = at(), n = node(i), q = n.doors.length; if (!q) return; const d = (path[i].door + (k === 'ArrowDown' ? 1 : q - 1) + q) % q; if (n.doors[d].to !== null) litBy.set(n.name, M.nodes[n.doors[d].to].name); path = extend([...path.slice(0, i), { id: n.id, door: d }]); for (let j = i; j < pages.length; j++) if (pages[j]) pages[j].remove(); pages.length = i; pos.length = i + 1; page(i); tabs(); render(); settled(); }
  else if (k === 't') turn(flat()); else if (k === 'e') openEdit(); else if (k === 'r') runNow(); else if (k === '/') { $('#fileb').click(); $('#find').focus(); } else if (k === 'f' && host) $('#fileb').click(); else return;
  e.preventDefault();
});

/* ---- writing on a wall ---- */
let ed = null;
function paint() { const t = ed.ta.value, toks = tokenize(t, ed.n.lang, M.tpl).filter(k => k.e > k.s), walls = new Map(M.nodes.slice(1).filter(n => n.kind !== 'style').map(n => [n.name, n])); ed.pre.innerHTML = toks.map((k, i) => { const x = esc(k.v); if (k.t === 'kw' || k.t === 'tag') return `<span class="k">${x}</span>`; if (k.t === 'str' || k.t === 'num') return `<span class="v">${x}</span>`; if (k.t === 'com') return `<span class="m">${x}</span>`; if (k.t === 'id' && walls.has(k.v)) { const n = walls.get(k.v); return `<span class="door ${wc(n.depth)}">${x}</span>`; } return x; }).join('') + '\n'; }
function openEdit(sel) {
  if (mode !== 'view') return; if (!flat()) turn(false); closePlay(); cam.u = cam.uT = at(); cam.c = 0; cam.y = 0; const i = at(), n = node(i), p = page(i); mode = 'edit'; render();
  const box = el('div', 'ed', '<div><pre aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Code on this wall"></textarea></div>'); p.append(box); p.inert = false;
  ed = { box, n, i, step: /^\t/m.test(M.src) ? '\t' : n.lang === 'py' ? '    ' : '  ', pre: box.querySelector('pre'), ta: box.querySelector('textarea') }; ed.ta.value = n.text; paint();
  $('#tabs').hidden = true; $('#keys').hidden = false; $('#bar').hidden = true; fit(); say();
  ed.ta.addEventListener('input', paint);
  ed.ta.addEventListener('beforeinput', e => { if (!e.cancelable || (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph')) return; const t = ed.ta, s = t.selectionStart, b = t.value.slice(0, s), l = b.slice(b.lastIndexOf('\n') + 1), ind = l.match(/^\s*/)[0] + (/[{([:]\s*$/.test(l) ? ed.step : ''); if (!ind) return; e.preventDefault(); insert('\n' + ind); });
  ed.ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); insert(ed.step); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeEdit(true); } });
  ed.ta.focus({ preventScroll: true }); const c = sel ?? n.text.length; ed.ta.setSelectionRange(c, c);
}
function insert(t) { ed.ta.focus(); if (!document.execCommand('insertText', false, t)) { ed.ta.setRangeText(t, ed.ta.selectionStart, ed.ta.selectionEnd, 'end'); } paint(); }
function closeEdit(save) {
  if (!ed) return; const { n, ta, box } = ed, t = ta.value; box.remove(); ed = null; mode = 'view'; $('#tabs').hidden = false; $('#keys').hidden = true; $('#bar').hidden = false;
  const mine = save && t.replace(/\s+$/, '') !== n.text;
  if (late !== null) { const old = M; setSource(late, { lang: M.lang, quiet: mine }); late = null; undo.length = 0; const twin = twinOf(M, old, n); if (mine) commit(twin ? replaceNode(M, twin.id, t) : addFn(M, t), 'Saved, along with changes made outside.'); else tell('The file changed outside. This is the new version.'); }
  else if (mine) commit(replaceNode(M, n.id, t), 'Saved.'); fit(); tabs(); say(); stage.focus({ preventScroll: true });
}
function commit(src, msg, opt) { undo.push(M.src); if (undo.length > 60) undo.shift(); setSource(src, { lang: M.lang, ...opt }); tell(msg, back, 'Undo'); persist(); }
function back() { const s = undo.pop(); if (s !== undefined) { setSource(s, host ? { lang: M.lang } : {}); cam.uT = Math.min(cam.uT, path.length - 1); tabs(); kick(); persist(); } }

/* ---- the real file, when the program in the terminal opened this page ---- */
let disk = null, saving = Promise.resolve(), late = null, down = false;
function persist() {
  if (!host) return; const text = M.src;
  saving = saving.then(async () => {
    if (text !== M.src) return;
    try {
      const r = await host.save(text, disk); disk = r.hash; if (r.ok) return;
      undo.length = 0; undo.push(text); setSource(r.text, { lang: M.lang }); tell('The file changed at the same moment, so this is its version.', back, 'Use mine');
    } catch (x) { tell(`Not saved. ${x.message}`, persist, 'Try again'); }
  });
}
let tail = null;
async function follow() {
  if (tail) tail.abort(); const me = tail = new AbortController();
  for (;;) {
    try {
      const r = await host.wait(disk, me.signal); if (tail !== me) return; if (down) { down = false; say(); }
      if (!r || r.hash === disk) continue; await saving; if (tail !== me) return; if (r.hash === disk) continue;
      disk = r.hash; if (r.text === M.src) continue;
      if (mode === 'edit') late = r.text; else { undo.length = 0; const was = trace; setSource(r.text, { lang: M.lang }); if (trace === was) trace = null; tell('The file changed outside. This is the new version.'); kick(); }
    } catch (x) { if (tail !== me) return; if (x.over) { down = true; say(); return; } down = true; say(); await new Promise(f => setTimeout(f, 1500)); }
  }
}
/* another file of the same project takes the place of this one */
function took(f) {
  disk = f.hash; document.title = `${f.name} · Code cube`; $('#ft').textContent = f.name; $('#fp').textContent = `${f.path}. Every change you finish saves here. You can also keep using any other editor, and the cube follows along.`;
  undo.length = 0; trace = null; late = null; okRun = false; litBy.clear();
}
async function openFile(id) {
  if (mode !== 'view') return; $('#file').close(); if (id === host.file) return; closePlay(); await saving;
  try { const f = await host.open(id); took(f); cam.uT = cam.u = 0; setSource(f.text, { lang: f.lang, keep: false }); follow(); } catch (x) { return tell(x.message); }
  tell(`${id}, ${M.nodes.length} ${M.nodes.length === 1 ? 'piece' : 'pieces'} on ${M.L} ${M.L === 1 ? 'wall' : 'walls'}.`); turn(true, -38); setTimeout(() => { if (mode === 'view' && !dragging && !play.on && !$('#file').open) turn(false); }, still ? 0 : 1300);
}
let known = [];
async function listFiles() {
  const box = $('#files'); if (!host) return; try { const r = await host.files(); known = r.files; $('#fsh').textContent = `Files in ${r.folder}`; } catch { known = []; }
  box.hidden = known.length < 2; $('#ff').hidden = known.length < 9; $('#ff').value = ''; drawFiles();
}
function drawFiles() {
  const q = $('#ff').value.trim().toLowerCase(), L = known.filter(f => f.toLowerCase().includes(q));
  $('#flist').innerHTML = L.map(f => { const k = f.lastIndexOf('/'); return `<button data-f="${esc(f)}"${f === host.file ? ' aria-current="true"' : ''}><b>${esc(f.slice(k + 1))}</b>${k > 0 ? `<span>${esc(f.slice(0, k))}</span>` : ''}</button>`; }).join('') || '<p>No file has that name.</p>';
}
$('#flist').onclick = e => { const b = e.target.closest('button'); if (b) openFile(b.dataset.f); };
$('#ff').oninput = drawFiles;
$('#ff').onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); const b = $('#flist button'); if (b) b.click(); };
function newWall(d) {
  const i = at(), src = addFn(M, stub(M, d)); litBy.set(node(i).name, d.name); undo.push(M.src); setSource(src, { lang: M.lang }); persist();
  const k = node(i).doors.findIndex(x => x.to !== null && M.nodes[x.to].name === d.name); if (k < 0) return; path = extend([...path.slice(0, i), { id: node(i).id, door: k }]); dropPages(); tabs(); goTo(i + 1); tell(`New empty wall for ${d.name}.`, () => { back(); goTo(i); }, 'Undo');
}
function act(a) {
  if (a === 'write') { const n = node(at()), box = n.text.indexOf('<div>\n'), o = box >= 0 ? box + 2 : n.text.indexOf(M.lang === 'py' ? 'pass' : '{\n'); openEdit(M.lang === 'py' ? o : o + 4); if (M.lang === 'py' && o > 0) ed.ta.setSelectionRange(o, o + 4); }
  if (a === 'bad' && trace?.bad) openNode(trace.bad.id);
  if (a === 'claude') askWall();
  if (a === 'stop' && ask) ask.abort();
}

/* ---- run it, then replay the calls through the cube ---- */
let job = 0, worker = null;
function exec(limit) {
  const me = ++job, src = M.src, m = M; if (worker) { worker.terminate(); worker = null; }
  return new Promise(res => {
    const t = newTrace(src); let url, timer, w;
    const done = bad => { clearTimeout(timer); if (w) w.terminate(); if (url) URL.revokeObjectURL(url); worker = null; t.bad = bad; res(me === job ? t : null); };
    if (m.lang !== 'js') return done({ id: 0, msg: 'Run works for JavaScript only on this page.' });
    if (/^\s*import[\s{*'"]/m.test(m.nodes[0].text)) return done({ id: 0, msg: 'This code pulls in other files, so it cannot run here.' });
    try { url = URL.createObjectURL(new Blob([runSource(m)], { type: 'text/javascript' })); w = worker = new Worker(url); } catch { return done({ id: 0, msg: 'This view does not allow test runs.' }); }
    w.onmessage = e => { const d = e.data; if (!d || typeof d !== 'object' || !(d.t || d.ok || d.bad)) return; if (d.t) addEvents(t, d.t); else { t.n = d.calls; done(d.bad ? whyStopped(m, t, d.bad, d.line ? d.line - 1 : 0) : null); } };
    w.onerror = e => { e.preventDefault?.(); done(e.lineno ? whyStopped(m, t, String(e.message).replace(/^Uncaught /, ''), e.lineno - 1) : { id: 0, msg: 'This view does not allow test runs.' }); };
    timer = setTimeout(() => done({ id: t.calls.length ? t.calls[t.calls.length - 1].id : 0, msg: `Stopped after ${limit / 1000} seconds. Something here may never finish.` }), limit);
  });
}
/* Python, and JavaScript that needs Node, run on the person's own machine, and only after they say so. */
const needsReal = () => !!host && (M.lang === 'py' || (M.lang === 'js' && /(^|[^.\w$])(require\s*\(|process\.|module\.exports|__dirname|__filename|import\.meta|Buffer\.)|^\s*(import[\s{*'"]|export\s)/m.test(M.src)));
/* web pages and React need a browser or a build step, so Run leaves them alone */
const noRun = () => M.lang === 'html' ? `Run is for programs. To see ${host ? host.name : 'this page'}, open it in a browser tab.` : /\.(ts|tsx|mts|cts|jsx)$/i.test(host ? host.name : '') || M.nodes.some(n => n.toks.some(k => k.jo)) ? 'Run works for plain JavaScript and Python so far.' : '';
let okRun = false;
const sure = () => okRun ? Promise.resolve(true) : new Promise(f => { const d = $('#sure'); $('#sureq').textContent = `Run ${host.name} for real?`; d.returnValue = ''; d.onclose = () => { okRun = d.returnValue === 'yes'; f(okRun); }; d.showModal(); });
async function execReal() {
  await saving; if (M.lang === 'py' && !host.python) { tell('Python is not installed here, so Run cannot start it.'); return null; }
  if (!await sure() || mode !== 'view') return null;
  const t = newTrace(M.src), m = M; mode = 'ask'; ask = new AbortController(); const bar = () => stopBar(`Running ${host.name}.${t.prints.length ? ` ${t.prints.length} ${t.prints.length === 1 ? 'line' : 'lines'} so far.` : ''}`); bar(); let drawn = 0;
  try { await host.run(disk, ask.signal, d => { if (d.t) { addEvents(t, d.t); if (performance.now() - drawn > 200) { drawn = performance.now(); bar(); } } else { t.n = d.calls; if (d.bad) t.bad = d.stop ? { id: t.calls.length ? t.calls[t.calls.length - 1].id : 0, row: -1, msg: d.bad } : whyStopped(m, t, d.bad, d.line); } }); }
  catch (x) { if (!ask.signal.aborted) { mode = 'view'; ask = null; tell(x.message); return null; } t.n = t.calls.length; t.bad = { id: 0, row: -1, msg: 'You stopped it.' }; }
  mode = 'view'; ask = null; say(); return t.src === M.src ? t : null;
}
async function quietRun() { if (M.lang !== 'js' || needsReal() || noRun()) return; const t = await exec(2500); if (!t || t.src !== M.src) return; trace = t; miniOut(); refresh(); }
function refresh() { if (mode !== 'view') return; const s = scroller()?.scrollTop || 0; dropPages(); render(); const p = page(at()); p.firstChild.scrollTop = s; render(); settled(); }

const play = { on: false, t: 0, dur: 0, ev: [], rate: 5 };
async function runNow() {
  if (mode !== 'view') return; if (noRun()) return tell(noRun()); $('#run').disabled = true; const t = await (needsReal() ? execReal() : exec(4000)); $('#run').disabled = false; if (!t) return; trace = t; miniOut(); refresh();
  if (!t.ev.length) { if (t.bad) tell(t.bad.msg, t.bad.id ? () => openNode(t.bad.id) : null, 'Open it'); else tell('It ran, but nothing was called or printed.'); return; }
  Object.assign(play, timeline(t)); play.rate = Math.max(4.6, play.dur / 18); play.t = 0; $('#play').hidden = false; hint.hidden = true; toast = null; fit();
  cam.uT = 0; tabs(); turn(true, -64); start();
}
function start() { if (play.t >= play.dur) play.t = 0; play.on = true; play.hold = .5; $('#pp').textContent = 'Pause'; if (flat()) { cam.uT = 0; tabs(); turn(true, -64); } kick(); }
function pause() { play.on = false; $('#pp').textContent = 'Play'; }
function step(dt) {
  if (play.hold > 0) { play.hold -= dt; } else play.t += dt * play.rate;
  if (play.t >= play.dur) { play.t = play.dur; pause(); show(); const t = trace; setTimeout(() => { if (!play.on && play.t >= play.dur && trace === t && !$('#play').hidden && !dragging && !flat()) { if (t.bad && t.bad.id) openNode(t.bad.id); else { goTo(0); turn(false); } } }, still ? 0 : 900); } else show();
}
function show() {
  const T = play.t, t = trace, lit = new Map(), on = new Set(); if (!t) return;
  for (const c of t.calls) { if (!c || c.t0 > T) continue; const t1 = c.t1 ?? 1e9, p = T < t1 ? clamp((T - c.t0) / .7) : 1 - clamp((T - t1) / .5); if (p <= 0) continue; const a = c.up < 0 ? 0 : t.calls[c.up]?.id ?? 0, key = a + '>' + c.id; lit.set(key, Math.max(lit.get(key) || 0, smooth(p))); if (T - c.t0 > .55 && T < t1 + .1) on.add(c.id); }
  for (const q of C.th) q.want = lit.get(q.a + '>' + q.b) || 0;
  for (const [id, q] of C.strips) for (const u of q.us ||= [...q.el.querySelectorAll('u')]) { const o = T < play.dur && (lit.get(id + '>' + u.dataset.t) || 0) > .3; if (u._o !== o) { u._o = o; u.classList.toggle('on', o); } }
  for (const [id, q] of C.strips) { const o = on.has(id) && T < play.dur; if (q.lit !== o) { q.lit = o; q.el.classList.toggle('on', o); q.fl.classList.toggle('on', o); } }
  let e = null; for (const x of play.ev) if (x.t <= T) e = x.e; else break;
  const s = $('#words'), name = c => `<b>${esc(M.nodes[t.calls[c].id].name)}</b>`; let h = '';
  if (T >= play.dur) h = t.bad ? esc(t.bad.msg) : `<b>Done.</b> ${t.n} ${t.n === 1 ? 'call' : 'calls'}. Drag the dot to replay any moment.`;
  else if (e) h = e[0] === 0 ? `${name(e[1])} gets ${e[4] ? esc(e[4]) : 'nothing'}` : e[0] === 1 ? `${name(e[1])} gives back <b>${esc(said(e[2]))}</b>` : e[0] === 2 ? `${name(e[1])} stopped. ${esc(e[2])}` : `<b>Prints</b>\n${esc(e[2])}`;
  if (s._h !== h) { s._h = h; s.innerHTML = h; }
  const r = $('#time'), v = T / play.dur * 1000; r.value = v; r.style.setProperty('--p', v / 10 + '%');
}
function closePlay() { if ($('#play').hidden) return; pause(); $('#play').hidden = true; hint.hidden = false; if (C) { for (const q of C.th) q.want = 0; for (const q of C.strips.values()) { q.lit = false; q.el.classList.remove('on'); q.fl.classList.remove('on'); for (const u of q.us || []) { u._o = false; u.classList.remove('on'); } } } fit(); kick(); }
$('#pp').onclick = () => play.on ? pause() : start();
$('#x').onclick = closePlay;
$('#time').oninput = e => { if (play.on) pause(); if (flat()) { cam.uT = 0; tabs(); turn(true, -64); } play.t = e.target.value / 1000 * play.dur; show(); kick(); };

/* ---- Claude writes behind a name, or a whole cube ---- */
let ask = null;
const rules = () => `You write code for "Code cube", an editor where every function is its own wall and the code that calls it sits on the wall in front.
Rules:
${M.lang === 'html' ? '- JavaScript that runs inside this web page. Use the ids and names that are already there. No imports and no libraries.' : noRun() ? '- The same language and style as the program so far, React included if it uses React. Add no new imports.' : `- ${M.lang === 'py' ? 'Python' : 'Plain JavaScript'} only. No imports, no network, no web page, no user input. Show results with print(...).\n- If input is needed, put realistic sample data in the code.`}
- Lines under 38 characters where you can. Every function under 10 lines.
- Top-level code comes first and reads like a short list of big steps.
- Put detail in small helper functions that call smaller ones, 3 to 5 levels deep.
- ${M.lang === 'py' ? 'Use def for every helper.' : 'Write every helper as a function declaration, never an arrow function in a const.'}
- Reply with code only. No markdown fence and no explanation.`;
const bare = t => { const m = /```[\w-]*\n([\s\S]*?)(```|$)/.exec(t); return (m ? m[1] : t).replace(/\s+$/, '') + '\n'; };
const stopBar = msg => { toast = null; hint.textContent = msg + ' '; const b = el('button', '', 'Stop'); b.onclick = () => ask && ask.abort(); hint.append(b); };
function askFailed(x) { if (x?.code === 'not_granted') { sample = null; } const s = x?.name === 'AbortError' || x?.code === 'aborted' || x?.code === 'cancelled' ? 'Stopped.' : x?.code === 'not_granted' ? 'Claude is not available in this view.' : x?.code === 'rate_limited' ? 'Claude is at its limit right now. Try again later.' : 'Claude could not finish that. Try again.'; tell(s); }
async function askWall() {
  if (!sample || mode !== 'view') return; const i = at(), n = node(i), name = n.name, src = M.src, from = M.nodes.flatMap(a => a.refs.filter(r => r.to === n.id).map(r => { const s = a.text.lastIndexOf('\n', r.s) + 1, e = a.text.indexOf('\n', r.s); return a.text.slice(s, e < 0 ? undefined : e).trim(); }));
  mode = 'ask'; ask = new AbortController(); stopBar(`Claude is writing ${name}.`); const p = page(i), code = p.querySelector('.code'), tray = p.querySelector('.tray'); if (tray) tray.remove();
  const draw = t => { code.innerHTML = `<div class="ln" style="--d:2"><i></i><code>${tokenize(t, M.lang).map(k => k.t === 'kw' ? `<span class="k">${esc(k.v)}</span>` : k.t === 'str' || k.t === 'num' ? `<span class="v">${esc(k.v)}</span>` : esc(k.v)).join('')}</code></div>`; p.firstChild.scrollTop = 1e6; };
  try {
    const r = await sample(`${rules()}\n\nThe program so far:\n${src}\n\nThe function ${name} is still empty. It is used like this:\n${from.slice(0, 4).join('\n')}\n\nWrite ${name} with the same name and parameters, plus any new helper functions it needs. Do not repeat functions that already exist above.`, { cache: false, signal: ask.signal, onText: ({ text }) => { if (text && !/^Thinking/.test(text)) draw(bare(text)); } });
    const A = analyze(bare(r.text), M.lang === 'py' ? 'py' : 'js'), hit = A.nodes.find(x => x.kind === 'fn' && x.name === name); if (!hit) throw { code: 'shape' };
    let out = replaceNode(M, n.id, hit.text), N = analyze(out, M.lang); for (const x of A.nodes) if ((x.kind === 'fn' || x.kind === 'class') && x.name !== name && !N.nodes.some(y => y.name === x.name)) { out = addFn(N, x.kind === 'class' ? A.src.slice(A.chunks[x.parts[0]].at, x.end) : x.text); N = analyze(out, M.lang); }
    mode = 'view'; commit(out, `Claude wrote ${name}.`);
  } catch (x) { mode = 'view'; dropPages(); askFailed(x); }
  ask = null; tabs(); kick();
}
async function askCube(idea) {
  if (!sample || mode !== 'view') return; const old = M.src, lang = M.lang; $('#file').close(); closePlay(); M.lang = 'js'; const brief = rules(); M.lang = lang; mode = 'ask'; ask = new AbortController(); stopBar('Claude is building your cube.'); turn(true, -38); let t0 = 0;
  try {
    const r = await sample(`${brief}\n\nWrite this program: ${idea.slice(0, 800)}`, { cache: false, signal: ask.signal, onText: ({ text }) => { const now = performance.now(); if (!text || /^Thinking/.test(text) || now - t0 < 450) return; t0 = now; setSource(bare(text), { lang: 'js', quiet: true, keep: false }); cam.uT = 0; kick(); } });
    const src = bare(r.text); if (src.trim().length < 12) throw { code: 'shape' }; mode = 'view'; undo.push(old); cam.uT = 0; setSource(src, { lang: 'js', keep: false }); tell('Your cube is ready.', back, 'Undo'); setTimeout(() => { if (!flat() && mode === 'view') turn(false); }, 1500);
  } catch (x) { mode = 'view'; setSource(old, { lang, keep: false }); turn(false); askFailed(x); }
  ask = null; tabs(); kick();
}

/* ---- the file sheet ---- */
const PIZZA = /*PIZZA*/'', BLANK = '// Write the big steps first.\n// Made-up names become doors.\n\nlet plan = makePlan("Saturday")\nprint(plan)\n';
$('#fileb').onclick = () => { if (mode !== 'view') return; listFiles(); $('#flat').value = M.src; $('#ai').hidden = !sample; $('#save').hidden = !saver; $('#copy').textContent = 'Copy'; $('#undo').hidden = !undo.length; $('#names').innerHTML = [...new Set(M.nodes.slice(1).map(n => n.name))].map(n => `<option value="${esc(n)}">`).join(''); $('#find').value = ''; $('#findf').hidden = M.nodes.length < 2; $('#file').showModal(); $('#file').scrollTop = 0; };
$('#undo').onclick = () => { $('#file').close(); back(); tell('Undone.'); };
$('#file').addEventListener('click', e => { if (e.target === $('#file')) $('#file').close(); });
$('#shut').onclick = () => $('#file').close();
const load = (src, msg) => { $('#file').close(); closePlay(); if (src !== M.src) { undo.push(M.src); cam.uT = 0; setSource(src, { keep: false }); tell(msg, back, 'Undo'); } turn(true, -38); setTimeout(() => { if (mode === 'view' && !dragging && !play.on) turn(false); }, still ? 0 : 1300); };
$('#findf').onsubmit = e => { e.preventDefault(); const q = $('#find').value.trim().toLowerCase(); if (!q) return; const n = M.nodes.slice(1), hit = n.find(x => x.name.toLowerCase() === q) || n.find(x => x.name.toLowerCase().startsWith(q)) || n.find(x => x.name.toLowerCase().includes(q)); $('#file').close(); if (hit) { openNode(hit.id); kick(); } else tell(`No wall is called ${$('#find').value.trim()}.`); };
$('#build').onclick = () => { const s = $('#flat').value; if (host) { $('#file').close(); closePlay(); if (s.replace(/\r\n?/g, '\n') !== M.src) commit(s, 'Saved.'); return; } if (!s.trim()) return $('#flat').focus(); const m = analyze(s); load(s, `Built ${m.L} ${m.L === 1 ? 'wall' : 'walls'} from your ${m.lang === 'py' ? 'Python' : m.lang === 'html' ? 'page' : 'code'}.`); };
$('#copy').onclick = async () => { const f = $('#flat'); let ok = false; try { await navigator.clipboard.writeText(f.value); ok = true; } catch { f.focus(); f.select(); try { ok = document.execCommand('copy'); } catch { } } $('#copy').textContent = ok ? 'Copied' : 'Selected, now copy'; };
$('#save').onclick = async () => { try { await saver.save({ filename: M.lang === 'py' ? 'cube.py' : M.lang === 'html' ? 'cube.html' : 'cube.js', data: $('#flat').value }); } catch { } };
$('#exa').onclick = () => load(PIZZA, 'The pizza order is back.');
$('#exb').onclick = () => load(BLANK, 'A fresh front wall.');
$('#ideaf').onsubmit = e => { e.preventDefault(); const v = $('#idea').value.trim(); if (v) askCube(v); else $('#idea').focus(); };

/* ---- buttons ---- */
$('#in').onclick = goIn; $('#out').onclick = goOut; $('#turn').onclick = () => { if (mode === 'view') turn(flat()); }; $('#edit').onclick = () => openEdit(); $('#run').onclick = runNow;
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b && mode === 'view') goTo(+b.dataset.i); };
$('#no').onclick = () => closeEdit(false); $('#ok').onclick = () => closeEdit(true);
$('#sym').innerHTML = ['(', ')', '{', '}', '"', '=', '.', ',', ':', ';', '[', ']', '+', '-', '*', '/', '<', '>', '!', '&', '|', '_'].map(c => `<button tabindex="-1">${esc(c)}</button>`).join('');
$('#sym').addEventListener('pointerdown', e => e.preventDefault()); $('#sym').addEventListener('mousedown', e => e.preventDefault());
$('#sym').onclick = e => { const b = e.target.closest('button'); if (b && ed) insert(b.textContent); };

/* ---- size ---- */
let top0 = 0;
function fit() {
  const tight = mode === 'edit' && touch; document.body.classList.toggle('typing', tight); if (innerWidth !== G.iw) { G.iw = innerWidth; top0 = 0; } top0 = Math.max(top0, innerHeight); const iw = G.iw; stage.style.height = tight ? Math.max(170, innerHeight < top0 * .8 ? innerHeight - 112 : Math.round(innerHeight * .44)) + 'px' : '';
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; const was = G.sh, edge = 5 * Math.min(5, (M ? M.L : 5) - 1);
  const W = Math.min(w - 24 - edge, 760), H = h - edge - 2, P = Math.max(900, W * 1.55), D = P * .58, S = Math.min(w * .68, 420);
  G = { W, H, S, D, P, K: D / P, ox: -edge / 2, oy: -(h - H) / 2, sh: h, sw: w, iw }; stage.style.perspective = P + 'px';
  if (M) { if (ed) { const p = pages[ed.i]; p.style.width = W + 'px'; p.style.height = H + 'px'; pos = [[0, 0]]; for (let j = 0; j < pages.length; j++) if (j !== ed.i && pages[j]) { pages[j].remove(); pages[j] = null; } } else { const s = scroller()?.scrollTop || 0; dropPages(); if (path.length) page(at()).firstChild.scrollTop = s; } buildCube(); if (was && was !== h && !ed) { cam.o = (was - h) / 2; } render(); kick(); }
}
let rz = 0; const ro = new ResizeObserver(() => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (stage.clientHeight !== G.sh || stage.clientWidth !== G.sw) fit(); }); }); ro.observe(stage);

function boot(saved) {
  const src = saved?.src ?? (store.get('src') || PIZZA); fit(); setSource(src, { lang: saved?.lang }); fit();
  const first = !seen.in && !still; if (!first) { cam.c = cam.cT = 0; cam.y = cam.yT = 0; } $('#turn').textContent = first ? 'Flat' : 'Turn'; render(); kick();
  if (first) setTimeout(() => { if (!dragging && !flat() && mode === 'view' && !play.on && !$('#file').open) { const t = seen.turn; turn(false); seen.turn = t; } }, 1150);
  if (window.claude?.use) { claude.use('sample').then(s => { sample = s; if (s && mode === 'view' && path.length && node(at()).empty) refresh(); }).catch(() => { }); claude.use('downloads').then(s => { saver = s; }).catch(() => { }); }
}
if (host) host.open().then(f => {
  took(f); $('#fh').textContent = 'The whole file'; $('#build').textContent = 'Save'; $('#exs').hidden = true;
  boot({ src: f.text, lang: f.lang }); follow(); if (f.ask) setTimeout(() => $('#fileb').click(), still ? 0 : 500);
}, x => { hint.textContent = x.message; $('#bar').hidden = true; });
else { window.claude?.hot?.snapshot?.(() => ({ src: M?.src })); if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data ?? {}); }
document.fonts?.ready?.then(() => { if (M && mode === 'view') fit(); });
