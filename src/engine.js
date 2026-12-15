/* ---------- engine: text in, walls out ---------- */
const W = s => new Set(s.split(' '));
const KW = {
  js: W('await async break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new null of return static super switch this throw true false try typeof undefined var void while with yield'),
  py: W('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None')
};
const KNOWN = {
  js: W('print console Math Number String Boolean Object Array JSON Date Promise Map Set WeakMap WeakSet Symbol RegExp Error TypeError RangeError SyntaxError parseInt parseFloat isNaN isFinite setTimeout setInterval clearTimeout clearInterval fetch alert confirm prompt require structuredClone encodeURIComponent decodeURIComponent encodeURI decodeURI URL URLSearchParams Intl BigInt queueMicrotask requestAnimationFrame cancelAnimationFrame document window self globalThis Proxy Reflect Float32Array Float64Array Uint8Array Int32Array Uint32Array ArrayBuffer TextEncoder TextDecoder Blob File FormData Headers Request Response AbortController Image Audio WebSocket Worker localStorage process module exports eval super import'),
  py: W('print len range int float str list dict set tuple bool sum min max abs round sorted reversed enumerate zip map filter any all open input isinstance issubclass type super getattr setattr hasattr delattr format repr id hash iter next ord chr bytes bytearray complex divmod pow object slice vars dir callable frozenset exit quit Exception ValueError TypeError KeyError RuntimeError IndexError StopIteration NotImplementedError property staticmethod classmethod locals globals hex oct bin memoryview eval exec __import__')
};
/* method names that usually belong to built-in things, so only this./self. links them */
const COMMON = W('push pop shift unshift map filter forEach reduce some every find findIndex includes indexOf get set has add delete clear keys values entries slice splice join split replace trim toString valueOf then catch finally log sort concat append extend insert remove items update copy strip lower upper format read write close start stop call apply bind next send');

function tokJs(s) {
  const T = [], n = s.length, st = []; let i = 0, prev = null;
  if (s.startsWith('#!')) { i = s.indexOf('\n'); if (i < 0) i = n; T.push({ t: 'com', s: 0, e: i, v: s.slice(0, i) }); }
  const push = (t, a, b) => { const k = { t, s: a, e: b, v: s.slice(a, b) }; T.push(k); if (t !== 'ws' && t !== 'nl' && t !== 'com') prev = k; };
  const tmpl = a => {
    while (i < n) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === '`') { i++; push('str', a, i); return; }
      if (s[i] === '$' && s[i + 1] === '{') { if (i > a) push('str', a, i); push('op', i, i + 2); i += 2; st.push(0); return; }
      i++;
    }
    i = n; push('str', a, n);
  };
  const reOk = () => !prev || (prev.t === 'op' && !/^[)\]}]$/.test(prev.v) && prev.v !== '++' && prev.v !== '--') || (prev.t === 'kw' && !/^(this|super|null|true|false|undefined)$/.test(prev.v));
  while (i < n) {
    const c = s[i], a = i;
    if (c === '\n') { i++; push('nl', a, i); continue; }
    if (/\s/.test(c)) { while (i < n && s[i] !== '\n' && /\s/.test(s[i])) i++; push('ws', a, i); continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < n && s[i] !== '\n') i++; push('com', a, i); continue; }
    if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; push('com', a, i); continue; }
    if (c === '"' || c === "'") { i++; while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i++; i++; } if (s[i] === c) i++; i = Math.min(i, n); push('str', a, i); continue; }
    if (c === '`') { i++; tmpl(a); continue; }
    if (c === '/' && reOk()) {
      let j = i + 1, cls = false, ok = false;
      while (j < n && s[j] !== '\n') { const d = s[j]; if (d === '\\') { j += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) { ok = true; break; } j++; }
      if (ok) { j++; while (j < n && /[a-z]/i.test(s[j])) j++; i = j; push('str', a, i); continue; }
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || ''))) { i++; while (i < n && (/[0-9a-zA-Z_]/.test(s[i]) || (s[i] === '.' && /[0-9]/.test(s[i + 1] || '')))) i++; push('num', a, i); continue; }
    if (/[A-Za-z_$#\u0080-\uffff]/.test(c)) {
      i++; while (i < n && /[\w$\u0080-\uffff]/.test(s[i])) i++;
      const v = s.slice(a, i), dot = prev && (prev.v === '.' || prev.v === '?.');
      push(!dot && KW.js.has(v) && !(v === 'of' && /^\s*\(/.test(s.slice(i, i + 4))) ? 'kw' : 'id', a, i); continue;
    }
    if (c === '{' && st.length) st[st.length - 1]++;
    if (c === '}' && st.length) {
      if (st[st.length - 1] === 0) { st.pop(); i++; push('op', a, i); tmpl(i); continue; }
      st[st.length - 1]--;
    }
    const m = /^(=>|\?\.(?!\d)|\.\.\.|===|!==|&&=?|\|\|=?|\?\?=?|\+\+|--|[=!<>+\-*/%&|^]=|\*\*|.)/.exec(s.slice(i, i + 4));
    i += m[0].length; push('op', a, i);
  }
  return T;
}

function tokPy(s) {
  const T = [], n = s.length; let i = 0, prev = null;
  const push = (t, a, b) => { if (b <= a) return; const k = { t, s: a, e: b, v: s.slice(a, b) }; T.push(k); if (t !== 'ws' && t !== 'nl' && t !== 'com') prev = k; };
  while (i < n) {
    const c = s[i], a = i;
    if (c === '\n') { i++; push('nl', a, i); continue; }
    if (/\s/.test(c)) { while (i < n && s[i] !== '\n' && /\s/.test(s[i])) i++; push('ws', a, i); continue; }
    if (c === '\\' && s[i + 1] === '\n') { i += 2; push('ws', a, i); continue; }
    if (c === '#') { while (i < n && s[i] !== '\n') i++; push('com', a, i); continue; }
    const q = /^([rbfuRBFU]{0,2})("""|'''|"|')/.exec(s.slice(i, i + 5));
    if (q) {
      const d = q[2], tri = d.length === 3, f = /f/i.test(q[1]); i += q[0].length; let from = a;
      while (i < n) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s.startsWith(d, i)) { i += d.length; break; }
        if (!tri && s[i] === '\n') break;
        if (f && s[i] === '{' && s[i + 1] === '{') { i += 2; continue; }
        if (f && s[i] === '{') {
          let j = i + 1, lv = 0; while (j < n && s[j] !== '\n') { if ('([{'.includes(s[j])) lv++; else if (s[j] === '}' && !lv) break; else if (')]}'.includes(s[j])) lv--; j++; }
          if (s[j] === '}') {
            push('str', from, i); push('op', i, i + 1);
            for (const k of tokPy(s.slice(i + 1, j))) push(k.t, k.s + i + 1, k.e + i + 1);
            push('op', j, j + 1); i = j + 1; from = i; continue;
          }
        }
        i++;
      }
      i = Math.min(i, n); push('str', from, i); continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || ''))) { i++; while (i < n && (/[0-9a-zA-Z_]/.test(s[i]) || (s[i] === '.' && /[0-9]/.test(s[i + 1] || '')))) i++; push('num', a, i); continue; }
    if (/[A-Za-z_\u0080-\uffff]/.test(c)) { i++; while (i < n && /[\w\u0080-\uffff]/.test(s[i])) i++; const v = s.slice(a, i); push(KW.py.has(v) && !(prev && prev.v === '.') ? 'kw' : 'id', a, i); continue; }
    const m = /^(\*\*|\/\/|->|:=|[=!<>+\-*/%]=|.)/.exec(s.slice(i, i + 3));
    i += m[0].length; push('op', a, i);
  }
  return T;
}
const tokenize = (s, lang) => lang === 'py' ? tokPy(s) : tokJs(s);
const sig = T => T.filter(k => k.t !== 'ws' && k.t !== 'nl' && k.t !== 'com');

function brackets(S) {
  const m = new Array(S.length).fill(-1), st = [];
  S.forEach((k, i) => {
    if (k.t !== 'op') return;
    if (k.v === '(' || k.v === '[' || k.v === '{' || k.v === '${') st.push(i);
    else if (k.v === ')' || k.v === ']' || k.v === '}') { const o = st.pop(); if (o !== undefined) { m[o] = i; m[i] = o; } }
  });
  for (const o of st) m[o] = S.length - 1;
  return m;
}

function detect(src) {
  let p = 0, j = 0;
  const c = (re, w) => (src.match(re) || []).length * w;
  p += c(/^\s*(async\s+)?def\s+\w+\s*\(.*$/gm, 4) + c(/^\s*(elif|except|from\s+\S+\s+import|import\s+\w+\s*$)/gm, 3) + c(/:\s*$/gm, 1) + c(/\bself\./g, 2);
  j += c(/\bfunction\b/g, 4) + c(/=>/g, 3) + c(/\b(const|let|var)\s+[\w{[]/g, 2) + c(/[{;]\s*$/gm, 1);
  return p > j ? 'py' : 'js';
}

/* widen a piece to whole lines, taking the comment that sits right on top of it */
function widen(src, a, b, py) {
  let s = a; const ls = src.lastIndexOf('\n', a - 1) + 1;
  if (!src.slice(ls, a).trim()) {
    s = ls;
    for (;;) {
      if (s === 0) break;
      const p = src.lastIndexOf('\n', s - 2) + 1, line = src.slice(p, s - 1).trim();
      if (py ? line.startsWith('#') : line.startsWith('//')) { s = p; continue; }
      if (!py && line.endsWith('*/')) { const o = src.lastIndexOf('/*', s - 2); if (o >= 0) { const l = o ? src.lastIndexOf('\n', o - 1) + 1 : 0; if (l < s && !src.slice(l, o).trim()) { s = l; continue; } } }
      break;
    }
  }
  let e = b; const le = src.indexOf('\n', b), end = le < 0 ? src.length : le;
  if (/^[\s;]*((\/\/|#).*)?$/.test(src.slice(b, end))) e = end;
  return [s, e];
}

function params(S, a, b) {
  const out = []; let lv = 0, fresh = true, py = false;
  for (let i = a; i < b; i++) {
    const k = S[i];
    if (k.t === 'op' && '([{'.includes(k.v)) { if (!lv && fresh) { out.push('{…}'); fresh = false; } lv++; continue; }
    if (k.t === 'op' && ')]}'.includes(k.v)) { lv--; continue; }
    if (lv) continue;
    if (k.v === ',') { fresh = true; continue; }
    if (fresh && k.t === 'id') { out.push(k.v); fresh = false; }
  }
  return out.filter(p => p !== 'self' && p !== 'cls');
}

function findJs(src) {
  const all = tokJs(src), S = sig(all), m = brackets(S), v = i => S[i] ? S[i].v : '', out = [];
  const body = i => { while (i < S.length && v(i) !== '{') i++; return i; };
  const cont = /^(\.|\?\.|\?|:|\+|-|\*|\/|%|&&|\|\||\?\?|,|=|==|===|!==|!=|<|>|<=|>=|\|)$/;
  const exprEnd = i => {
    for (let q = i; q < S.length; q++) {
      if (v(q) === ';') return q - 1;
      if (q > i && src.slice(S[q - 1].e, S[q].s).includes('\n') && !cont.test(v(q)) && !cont.test(v(q - 1)) && v(q - 1) !== '=>') return q - 1;
      if ('([{'.includes(v(q)) && m[q] > q) q = m[q];
      else if (/^[)\]}]$/.test(v(q))) return q - 1;
    }
    return S.length - 1;
  };
  const starts = i => { if (!i) return true; const p = S[i - 1]; if (p.v === ';' || p.v === '}') return true; return src.slice(p.e, S[i].s).includes('\n') && (p.t !== 'op' || /^[)\]]$/.test(p.v) || p.v === '++' || p.v === '--') && !(p.t === 'kw' && !/^(this|super|null|true|false|undefined)$/.test(p.v)); };
  const fnAt = xs => {
    let k = xs, pa = -1, pb = -1, bs = -1, gen = false, own = ''; if (v(k) === 'async') k++;
    if (v(k) === 'function') { let po = k + 1; if (v(po) === '*') { gen = true; po++; } if (S[po] && S[po].t === 'id') own = v(po++); if (v(po) === '(') { pa = po + 1; pb = m[po]; bs = body(pb + 1); } }
    else if (v(k) === '(' && m[k] > 0) { let z = m[k] + 1; if (v(z) === ':') while (z < S.length && v(z) !== '=>' && !src.slice(S[z - 1].e, S[z].s).includes('\n')) z++; if (v(z) === '=>') { pa = k + 1; pb = m[k]; bs = z + 1; } }
    else if (S[k] && S[k].t === 'id' && v(k + 1) === '=>') { pa = k; pb = k + 1; bs = k + 2; }
    if (bs < 0 || bs >= S.length) return null;
    const xe = v(bs) === '{' ? m[bs] : exprEnd(bs); if (xe <= 0 || (v(bs) === '{' && /^(\(|\.|\[|,|\?|:|&&|\|\||`)$/.test(v(xe + 1)) && !src.slice(S[xe].e, S[xe + 1].s).includes('\n'))) return null;
    if (v(xe + 1) === ',') return null;
    return { gen, own, xe, last: v(xe + 1) === ';' ? xe + 1 : xe, params: params(S, pa, pb), xs: S[xs].s, bd: v(bs) === '{' ? [S[bs].e, S[xe].s] : null };
  };
  let i = 0;
  while (i < S.length) {
    let j = i;
    if (!starts(i)) { if (S[i].t === 'op' && /^(\(|\[|\{|\$\{)$/.test(S[i].v) && m[i] > i) i = m[i] + 1; else i++; continue; }
    if (v(j) === 'export') { j++; if (v(j) === 'default') j++; }
    const f0 = j; if (v(j) === 'async' && v(j + 1) === 'function') j++;
    if (v(j) === 'function') {
      let k = j + 1, gen = false; if (v(k) === '*') { gen = true; k++; }
      if (S[k] && S[k].t === 'id') {
        let po = k + 1; while (po < S.length && v(po) !== '(') po++;
        const pc = m[po], b = body(pc + 1), be = m[b];
        if (pc > 0 && be > 0 && b < S.length) {
          const [a, e] = widen(src, S[i].s, S[be].e);
          out.push({ kind: 'fn', form: 'decl', name: v(k), gen, s: a, e, params: params(S, po + 1, pc), ex: [S[i].s, S[f0].s], nm: [S[k].s, S[k].e], end: S[be].e, bd: [S[b].e, S[be].s] });
          i = be + 1; continue;
        }
      }
    }
    if (/^(const|let|var)$/.test(v(j)) && S[j + 1] && S[j + 1].t === 'id') {
      let q = j + 2; if (v(q) === ':') { while (q < S.length && v(q) !== '=') { if ('([{'.includes(v(q)) && m[q] > q) q = m[q]; q++; } }
      if (v(q) === '=') {
        const f = fnAt(q + 1);
        if (f) { const [a, e] = widen(src, S[i].s, S[f.last].e); out.push({ kind: 'fn', form: 'var', name: v(j + 1), gen: f.gen, s: a, e, params: f.params, ex: [S[i].s, S[f0].s], xs: f.xs, xe: S[f.xe].e, bd: f.bd }); i = f.last + 1; continue; }
      }
    }
    if (S[i].t === 'id' && v(i + 1) === '.') {
      let q = i + 1; while (v(q) === '.' && S[q + 1] && S[q + 1].t === 'id') q += 2;
      const f = v(q) === '=' ? fnAt(q + 1) : null;
      if (f) { const [a, e] = widen(src, S[i].s, S[f.last].e); out.push({ kind: 'fn', form: 'var', mem: true, name: v(q - 1) === 'exports' && f.own || v(q - 1), gen: f.gen, s: a, e, params: f.params, ex: [S[i].s, S[i].s], xs: f.xs, xe: S[f.xe].e, bd: f.bd }); i = f.last + 1; continue; }
    }
    if (v(j) === 'class' && S[j + 1] && S[j + 1].t === 'id') {
      const b = body(j + 2), be = m[b];
      if (be > 0) {
        const mem = []; let q = b + 1;
        while (q < be) {
          const q0 = q; let st = false, acc = false;
          while (v(q) === '@') { q += 2; while (v(q) === '.') q += 2; if (v(q) === '(') q = m[q] + 1; }
          while (/^(static|async|get|set|\*|public|private|protected|readonly|override)$/.test(v(q)) && v(q + 1) !== '(' && v(q + 1) !== '=' && v(q + 1) !== ';') { if (v(q) === 'static') st = true; if (v(q) === 'get' || v(q) === 'set') acc = true; q++; }
          if (S[q] && (S[q].t === 'id' || S[q].t === 'kw') && v(q + 1) === '(' && m[q + 1] > 0) {
            const pc = m[q + 1], bb = body(pc + 1);
            if (bb < be && m[bb] > 0) {
              const [a, e] = widen(src, S[q0].s, S[m[bb]].e);
              mem.push({ kind: 'method', form: 'method', name: v(q), st, acc, s: a, e, params: params(S, q + 2, pc), bd: [S[bb].e, S[m[bb]].s] });
              q = m[bb] + 1; continue;
            }
          }
          const z = exprEnd(q); q = Math.max(z + 1, q + 1); if (v(q) === ';') q++;
        }
        const [a, e] = widen(src, S[i].s, S[be].e);
        out.push({ kind: 'class', name: v(j + 1), s: a, e, members: mem, ex: [S[i].s, S[f0].s], end: S[be].e, params: [] });
        i = be + 1; continue;
      }
    }
    if (S[i].t === 'op' && '([{'.includes(S[i].v) && m[i] > i) i = m[i] + 1; else i++;
  }
  return out;
}

function findPy(src) {
  const all = tokPy(src), S = sig(all), m = brackets(S), lines = []; let lv = 0, lastEnd = -1;
  S.forEach((k, i) => {
    const nl = i === 0 || (lv === 0 && src.slice(lastEnd, k.s).includes('\n') && !/\\\s*$/.test(src.slice(lastEnd, k.s).split('\n')[0]));
    if (nl) { const ls = src.lastIndexOf('\n', k.s - 1) + 1; lines.push({ i, s: k.s, ls, ind: src.slice(ls, k.s).replace(/\t/g, '    ').length }); }
    if (k.t === 'op') { if ('([{'.includes(k.v)) lv++; else if (')]}'.includes(k.v)) lv = Math.max(0, lv - 1); }
    lastEnd = k.e;
  });
  const v = i => S[i] ? S[i].v : '';
  const block = q => { let r = q + 1; while (r < lines.length && lines[r].ind > lines[q].ind) r++; return r; };
  const endOf = r => S[(r < lines.length ? lines[r].i : S.length) - 1].e;
  const scan = (from, to, ind, inClass) => {
    const out = [];
    for (let q = from; q < to; q++) {
      if (lines[q].ind !== ind) continue;
      let d = q; while (d < to && v(lines[d].i) === '@') d++;
      let k = lines[d] ? lines[d].i : -1; if (v(k) === 'async') k++;
      const isDef = v(k) === 'def', isCls = v(k) === 'class' && !inClass;
      if (isDef || isCls) {
        const r = Math.min(block(d), to), nameI = k + 1; let col = nameI + 1; while (col < S.length && v(col) !== ':') { if ('([{'.includes(v(col)) && m[col] > col) col = m[col]; col++; }
        const [a, e] = widen(src, lines[q].s, endOf(r), true);
        const n = { name: v(nameI), s: a, e, params: [] };
        if (isDef) { if (v(nameI + 1) === '(') n.params = params(S, nameI + 2, m[nameI + 1]); n.bd = [S[Math.min(col, S.length - 1)].e, endOf(r)]; n.kind = inClass ? 'method' : 'fn'; n.form = 'py'; n.st = lines.slice(q, d).some(l => /^(staticmethod|classmethod)$/.test(v(l.i + 1))); n.acc = lines.slice(q, d).some(l => v(l.i + 1) === 'property' || v(l.i + 3) === 'setter'); }
        else { n.kind = 'class'; const bi = lines[d + 1] && d + 1 < r ? lines[d + 1].ind : -1; n.members = bi > ind ? scan(d + 1, r, bi, true) : []; }
        out.push(n); q = r - 1;
      } else q = d > q ? d : q;
    }
    return out;
  };
  return lines.length ? scan(0, lines.length, 0, false) : [];
}

function locals(S, lang) {
  const L = new Set(), m = brackets(S), v = i => S[i] ? S[i].v : '', ids = (a, b) => { for (let i = a; i < b; i++) if (S[i].t === 'id' && v(i - 1) !== '.') L.add(S[i].v); };
  S.forEach((k, i) => {
    if (lang === 'py') {
      if (k.v === 'def' || k.v === 'class') { L.add('\0' + v(i + 1)); if (k.v === 'def' && v(i + 2) === '(') ids(i + 3, m[i + 2]); }
      if (k.v === 'for') { let j = i + 1; while (j < S.length && v(j) !== 'in') j++; ids(i + 1, j); }
      if (k.v === 'as' || k.v === 'global') L.add(v(i + 1));
      if (k.v === 'lambda') { let j = i + 1; while (j < S.length && v(j) !== ':') j++; ids(i + 1, j); }
      if (k.v === 'import') { for (let j = i + 1; j < S.length; j++) { if (S[j].t === 'id') { if (S[j - 1].t === 'id' || v(j - 1) === ')') break; L.add(v(j)); } else if (!/^([,.()*]|as)$/.test(v(j)) || (v(j) === '(' && j > i + 1)) break; } }
      if ((k.v === '=' || k.v === ':=') && S[i - 1] && S[i - 1].t === 'id' && v(i - 2) !== '.') { let j = i - 1; while (S[j] && (S[j].t === 'id' || v(j) === ',')) { if (S[j].t === 'id' && v(j - 1) !== '.') L.add(v(j)); j--; } }
      return;
    }
    if (/^(let|const|var)$/.test(k.v)) {
      let j = i + 1;
      for (;;) {
        if (v(j) === '{' || v(j) === '[') { ids(j, m[j]); j = m[j] + 1; } else if (S[j] && S[j].t === 'id') { L.add(v(j)); j++; } else break;
        while (j < S.length && v(j) !== ',' && v(j) !== ';' && !/^(let|const|var|of|in|for|if|return|function)$/.test(v(j))) { if (/^[([{]$/.test(v(j)) && m[j] > j) j = m[j]; else if (/^[)\]}]$/.test(v(j))) { j = S.length; break; } j++; }
        if (v(j) === ',' && S[j + 1] && (S[j + 1].t === 'id' || /^[{[]$/.test(v(j + 1))) && /^(=|,|;)$/.test(v(j + 2))) { j++; continue; }
        break;
      }
    }
    if (k.v === 'function') { let j = i + 1; if (v(j) === '*') j++; if (S[j] && S[j].t === 'id') { L.add('\0' + v(j)); j++; } if (v(j) === '(') ids(j + 1, m[j]); }
    if (k.v === '=>') { if (v(i - 1) === ')' && m[i - 1] >= 0) ids(m[i - 1] + 1, i - 1); else if (S[i - 1] && S[i - 1].t === 'id') L.add(v(i - 1)); }
    if (k.v === 'catch' && v(i + 1) === '(') ids(i + 2, m[i + 1]);
    if (k.v === 'class') L.add('\0' + v(i + 1));
    if (k.v === 'import') { for (let j = i + 1; j < S.length && S[j].t !== 'str' && v(j) !== '('; j++) if (S[j].t === 'id' && v(j) !== 'from') L.add(v(j)); }
  });
  return L;
}

const trimBlock = t => t.replace(/^([ \t]*\n)+/, '').replace(/\s+$/, '');
/* what every line starts with, spaces or tabs exactly as they are in the file */
function dedent(t) {
  let p = null;
  for (const l of t.split('\n')) if (l.trim()) { const w = /^[ \t]*/.exec(l)[0]; if (p === null) p = w; else { let k = 0; while (k < p.length && p[k] === w[k]) k++; p = p.slice(0, k); } }
  p = p || ''; return [t.split('\n').map(l => cutPad(l, p)).join('\n'), p];
}
const cutPad = (l, p) => l.startsWith(p) ? l.slice(p.length) : l.trim() ? l : '';

function analyze(src, lang) {
  src = src.replace(/\r\n?/g, '\n'); lang = lang || detect(src);
  const found = lang === 'py' ? findPy(src) : findJs(src);
  const nodes = [{ id: 0, name: 'Front', kind: 'front', parts: [], params: [] }], chunks = []; let at = 0;
  const add = (id, a, b) => { if (b > a) { chunks.push({ id, at: a, text: src.slice(a, b) }); nodes[id].parts.push(chunks.length - 1); } };
  const mk = (f, owner) => { const n = { id: nodes.length, parts: [], owner, ...f }; nodes.push(n); return n; };
  for (const f of found) {
    add(0, at, f.s); const n = mk(f);
    if (f.kind === 'class') { let p = f.s; n.kids = []; for (const q of f.members) { const c = mk(q, n.id); n.kids.push(c.id); add(n.id, p, q.s); add(c.id, q.s, q.e); p = q.e; } add(n.id, p, f.e); }
    else add(n.id, f.s, f.e);
    at = f.e;
  }
  add(0, at, src.length);

  const M = { src, lang, nodes, chunks };
  const top = new Map(), meth = new Map();
  for (const n of nodes) { if ((n.kind === 'fn' && !n.mem) || n.kind === 'class') top.set(n.name, n.id); if (n.kind === 'method' || n.mem) { if (!meth.has(n.name)) meth.set(n.name, []); meth.get(n.name).push(n.id); } }
  for (const n of nodes) {
    const t = n.parts.map(i => trimBlock(chunks[i].text)).filter(x => x.trim()).join('\n\n');
    [n.text, n.indent] = n.kind === 'method' ? dedent(t) : [t, ''];
    n.toks = tokenize(n.text, lang);
    n.empty = !!n.bd && !src.slice(n.bd[0], n.bd[1]).replace(/\/\*[\s\S]*?\*\/|\/\/.*|#.*/g, '').replace(lang === 'py' ? /\b(pass|\.\.\.)\b|\.\.\./g : /$^/, '').replace(/[\s;]/g, '');
    n.rows = n.text ? n.text.split('\n').length : 1;
  }
  const globalNames = locals(sig(nodes[0].toks), lang), star = lang === 'py' && /^\s*from\s+\S+\s+import\s+\*/m.test(src);
  for (const n of nodes) {
    const S = sig(n.toks), m = brackets(S), loc = locals(S, lang), v = i => S[i] ? S[i].v : ''; n.refs = [];
    const self = n.owner !== undefined ? nodes[n.owner] : n.kind === 'class' ? n : null;
    S.forEach((k, i) => {
      if (k.t !== 'id') return;
      const pv = v(i - 1), nx = v(i + 1), call = nx === '(' || (nx === '?.' && v(i + 2) === '(');
      if (/^(function|def|class|\*)$/.test(pv) && pv !== '*' && i < 8) return;
      if (pv === '.' || pv === '?.') {
        const me = v(i - 2) === 'this' || v(i - 2) === 'self' || v(i - 2) === 'cls';
        if (self && me) { const t = self.kids && self.kids.find(x => nodes[x].name === k.v); if (t !== undefined) { n.refs.push({ s: k.s, e: k.e, to: t }); return; } }
        if (call && !COMMON.has(k.v) && meth.has(k.v) && !me) n.refs.push({ s: k.s, e: k.e, to: meth.get(k.v)[0] });
        return;
      }
      if (loc.has(k.v)) return;
      if (loc.has('\0' + k.v) && n.name !== k.v) return;
      if (top.has(k.v)) {
        if (n.name === k.v && i < 8 && !call) return;
        if (n.name === k.v && /^(function|def|class|const|let|var|\*)$/.test(pv)) return;
        if (lang === 'js' && nx === ':' && /^[{,]$/.test(pv)) return;
        if (lang === 'py' && nx === '=' && /^[(,]$/.test(pv)) return;
        n.refs.push({ s: k.s, e: k.e, to: top.get(k.v) }); return;
      }
      if (!call || star || KNOWN[lang].has(k.v) || globalNames.has(k.v) || globalNames.has('\0' + k.v)) return;
      if (n.kind === 'method' && n.name === k.v && i < 5) return;
      if (lang === 'js') { const pc = m[i + 1]; if (pc > 0 && v(pc + 1) === '{' && pv !== '=' && pv !== 'return' && pv !== '(') return; }
      if (pv === 'new' || pv === '@') return;
      n.refs.push({ s: k.s, e: k.e, to: null, name: k.v, args: m[i + 1] > 0 ? n.text.slice(S[i + 1].e, S[m[i + 1]].s) : '' });
    });
    n.calls = [...new Set(n.refs.filter(r => r.to !== null).map(r => r.to))];
    if (n.kids) for (const c of n.kids) if (!n.calls.includes(c)) n.calls.push(c);
  }
  /* depth: a wall always sits behind every wall that calls it */
  const st = [], post = [], order = [], back = new Set(); M.loose = [];
  const dfs = u => { st[u] = 1; order.push(u); for (const w of nodes[u].calls) { if (st[w] === 1) back.add(u + '>' + w); else if (!st[w]) dfs(w); } st[u] = 2; post.push(u); };
  dfs(0);
  const called = new Set(nodes.flatMap(n => n.calls.filter(c => c !== n.id)));
  for (const pass of [0, 1]) for (const n of nodes) if (!st[n.id] && (pass || !called.has(n.id))) { M.loose.push(n.id); dfs(n.id); }
  for (const n of nodes) n.depth = 0; for (const l of M.loose) nodes[l].depth = 1;
  for (const u of post.slice().reverse()) for (const w of nodes[u].calls) if (w !== u && !back.has(u + '>' + w)) nodes[w].depth = Math.max(nodes[w].depth, nodes[u].depth + 1);
  M.L = Math.max(...nodes.map(n => n.depth)) + 1;
  M.layers = Array.from({ length: M.L }, () => []); for (const u of order) M.layers[nodes[u].depth].push(u);
  M.edges = []; for (const n of nodes) for (const w of n.calls) if (w !== n.id) M.edges.push([n.id, w]);
  return M;
}

/* put edited text back into the one flat file */
function replaceNode(M, id, text) {
  const n = M.nodes[id], ch = M.chunks.map(c => c.text), pad = n.indent || '';
  /* lines that were not touched keep every space and tab they had */
  const re = (old, t) => {
    if (!pad) return t; const A = trimBlock(old).split('\n'), B = A.map(l => cutPad(l, pad)), N = t.split('\n'); let a = 0, x = A.length, y = N.length;
    while (a < x && a < y && B[a] === N[a]) a++; while (x > a && y > a && B[x - 1] === N[y - 1]) { x--; y--; }
    return [...A.slice(0, a), ...N.slice(a, y).map(l => l.trim() ? pad + l : l), ...A.slice(x)].join('\n');
  };
  const wrap = (old, t) => { if (!old.trim()) return t ? (old.startsWith('\n') ? '\n\n' : '') + t + '\n' : old; return old.match(/^([ \t]*\n)*/)[0] + t + old.match(/\s*$/)[0]; };
  text = text.replace(/\s+$/, '');
  const live = n.parts.filter(i => ch[i].trim());
  if (!live.length) {
    if (!n.parts.length) return text + '\n\n' + M.src;
    const i = M.lang === 'py' ? n.parts[n.parts.length - 1] : n.parts[0]; ch[i] = wrap(ch[i], text); return ch.join('');
  }
  if (live.length === 1) { ch[live[0]] = wrap(ch[live[0]], re(ch[live[0]], text)); return ch.join(''); }
  const O = [], own = []; live.forEach((i, k) => { if (k) { O.push(''); own.push(i); } for (const l of trimBlock(ch[i]).split('\n')) { O.push(l); own.push(i); } });
  const N = text.split('\n'), same = (i, j) => O[i].trim() && O[i] === N[j], pairs = [[-1, -1]], tail = []; let a = 0, x = O.length, y = N.length;
  while (a < x && a < y && O[a] === N[a]) { if (O[a].trim()) pairs.push([a, a]); a++; }                       // the same at the top
  while (x > a && y > a && O[x - 1] === N[y - 1]) { x--; y--; if (O[x].trim()) tail.unshift([x, y]); }      // the same at the bottom
  if ((x - a) * (y - a) < 4e6) {                                                                             // in between, line up what still matches
    const w = y - a + 1, G = new Uint16Array((x - a + 1) * w), at = (i, j) => (i - a) * w + j - a;
    for (let i = x - 1; i >= a; i--) for (let j = y - 1; j >= a; j--) G[at(i, j)] = same(i, j) ? G[at(i + 1, j + 1)] + 1 : Math.max(G[at(i + 1, j)], G[at(i, j + 1)]);
    for (let i = a, j = a; i < x && j < y;) { if (same(i, j) && G[at(i, j)] === G[at(i + 1, j + 1)] + 1) pairs.push([i++, j++]); else if (G[at(i + 1, j)] >= G[at(i, j + 1)]) i++; else j++; }
  }
  pairs.push(...tail);
  pairs.push([O.length, N.length]); const to = new Map(live.map(i => [i, []])), give = (j, o) => to.get(o).push(N[j]);
  for (let g = 1; g < pairs.length; g++) {
    const [i0, j0] = pairs[g - 1], [i1, j1] = pairs[g], olds = [], next = i1 < O.length ? own[i1] : live[live.length - 1], prev = i0 >= 0 ? own[i0] : next; for (let i = i0 + 1; i < i1; i++) if (O[i].trim()) olds.push(own[i]);
    if (olds.length) { let k = 0, cur = olds[0]; for (let j = j0 + 1; j < j1; j++) { if (N[j].trim()) cur = olds[Math.min(k++, olds.length - 1)]; give(j, cur); } }       // changed lines stay where the old ones were
    else { let gap = -1; for (let j = j0 + 1; j < j1; j++) if (!N[j].trim()) gap = j; for (let j = j0 + 1; j < j1; j++) give(j, gap >= 0 && j > gap && i1 < O.length ? next : prev); }   // new lines go with the neighbor they touch
    if (j1 < N.length) give(j1, next);
  }
  for (const i of live) ch[i] = wrap(ch[i], trimBlock(to.get(i).join('\n')));
  return ch.join('');
}

function stub(M, ref) {
  const used = new Set(), names = []; let lv = 0, cur = '';
  for (const c of ref.args + ',') { if ('([{'.includes(c)) lv++; if (')]}'.includes(c)) lv--; if (c === ',' && lv <= 0) { if (cur.trim()) { const w = cur.trim(); let p = /^[A-Za-z_]\w*$/.test(w) && !KW[M.lang].has(w) ? w : /\.([A-Za-z_]\w*)$/.test(w) ? w.match(/\.([A-Za-z_]\w*)$/)[1] : /^["'`]/.test(w) ? 'text' : /^[\d.]+$/.test(w) ? 'amount' : 'value'; let q = p, k = 2; while (used.has(q)) q = p + k++; used.add(q); names.push(q); } cur = ''; } else cur += c; }
  return M.lang === 'py' ? `def ${ref.name}(${names.join(', ')}):\n    pass` : `function ${ref.name}(${names.join(', ')}) {\n  \n}`;
}
/* a new function goes after the others, and everything already in the file stays exactly as it was */
function addFn(M, text) {
  const src = M.src; if (M.lang !== 'py') return src.replace(/\s*$/, '') + (src.trim() ? '\n\n' : '') + text + '\n';
  const ch = M.chunks.map(c => c.text); let i = M.chunks.length - 1; while (i >= 0 && M.chunks[i].id === 0) i--;
  if (i >= 0) { const rest = ch.slice(i + 1).join(''); return ch.slice(0, i + 1).join('') + '\n\n\n' + text + (rest.trim() ? '\n\n\n' + rest.replace(/^\s*\n/, '') : '\n'); }
  const L = src.split('\n'); let k = 0; L.forEach((l, j) => { if (/^(import|from)\s/.test(l)) k = j + 1; }); const head = L.slice(0, k).join('\n'), tail = L.slice(k).join('\n').replace(/^\s*\n/, '');
  return head + (k ? '\n\n\n' : '') + text + (tail.trim() ? '\n\n\n' + tail : '\n');
}

/* ---------- run: rewrite names so every call reports in and out ---------- */
const prelude = (mark, node) => `const __P=self.postMessage.bind(self);let __n=0,__q=[],__s=[-1],__pend=0,__over=false;
const __f=(v,d=0)=>{const t=typeof v;if(t==="string"){const s=JSON.stringify(v);return s.length>34?s.slice(0,32)+"…\\"":s}if(t==="number")return Number.isInteger(v)?String(v):String(+v.toFixed(4));if(t==="function")return(v.name||"function")+"()";if(v===null||t!=="object")return String(v);if(v instanceof Error)return v.name+": "+v.message;if(v instanceof Promise)return"promise";if(v instanceof Date)return isNaN(v)?"bad date":v.toISOString().slice(0,16);if(Array.isArray(v)){if(d>1||v.length>4)return v.length+" items";return"["+v.map(x=>__f(x,d+1)).join(", ")+"]"}if(v instanceof Map||v instanceof Set)return v.constructor.name+" of "+v.size;const k=Object.keys(v);if(d>1)return"{…}";let o=k.slice(0,4).map(x=>x+": "+__f(v[x],d+1)).join(", ");if(k.length>4)o+=", …";return"{"+o+"}"};
const __cut=s=>s.length>90?s.slice(0,88)+"…":s;
const __flush=()=>{if(__q.length){__P({t:__q});__q=[]}};const __e=x=>{__q.push(x);if(__q.length>150)__flush()};
const __c=(id,np,f,me,a,nt)=>{const k=__n++,r=k<3000;if(r)__e([0,k,id,__s[__s.length-1],__cut(a.slice(0,np).map(x=>__f(x)).join(", "))]);__s.push(k);try{const z=nt?Reflect.construct(f,a,nt):f.apply(me,a);if(r)__e([1,k,__cut(__f(z))]);return z}catch(x){if(r)__e([2,k,String(x&&x.message||x)]);throw x}finally{__s.pop()}};
const __w=(id,np,f)=>function(...a){return __c(id,np,f,this,a,new.target)};
const __m=(C,L)=>{for(const[n,id,np,st]of L){const o=st?C:C.prototype,f=o[n];if(typeof f==="function")Object.defineProperty(o,n,{value:function(...a){return __c(id,np,f,this,a)},writable:true,configurable:true})}};
const __pr=(...a)=>__e([3,__s[__s.length-1],a.map(x=>typeof x==="string"?x:__f(x)).join(" ")]);const print=__pr,alert=__pr;console.log=console.info=console.warn=console.error=console.debug=console.dir=console.table=__pr;
${node ? "self.__cubeFlush=__flush;setInterval(__flush,150).unref();self.__cubeBad=x=>__bad(x);self.__cubeParent=()=>__s[__s.length-1];self.__cubePrint=__pr;self.__cubeCalls=()=>__n;const __fin=()=>{};let __main=false;" : `const __T=self.setTimeout.bind(self);self.setTimeout=(f,ms,...a)=>{__pend++;return __T(()=>{try{f(...a)}catch(x){__bad(x)}finally{__pend--;__fin()}},ms)};`}
const __bad=x=>{if(__over)return;__over=true;__flush();const m=/:(\\d+):\\d+\\)?\\s*$/m.exec(String(x&&x.stack||"").split("\\n").find(l=>l.includes(${JSON.stringify(mark)}))||"");__P({bad:x&&x.name?x.name+": "+x.message:String(x),line:m?+m[1]:0,calls:__n})};
${node ? "" : "let __main=false;const __fin=()=>{if(__main&&!__pend&&!__over)__T(()=>{if(!__pend&&!__over){__over=true;__flush();__P({ok:1,calls:__n})}},0)};"}`.replace(/\n/g, '');

/* import lines only work at the top of a module, so Node runs turn them into await import() */
function lateImports(t) {
  return t.replace(/^([ \t]*)import\s+(?:([\w$*{][\s\S]*?)\s*from\s*)?(['"])([^'"\n]+)\3[ \t]*(?:(?:with|assert)\s*\{[^}]*\})?[ \t]*;?/gm, (all, pad, what, q, from) => {
    const nl = '\n'.repeat(all.split('\n').length - 1), get = `await import(${JSON.stringify(from)})`; if (!what) return `${pad}${get};${nl}`;
    const m = /^(?:([\w$]+)\s*,?\s*)?(?:\*\s*as\s+([\w$]+)|\{([\s\S]*)\})?$/.exec(what.trim()); if (!m) return all;
    const list = (m[3] || '').split(',').map(x => x.trim()).filter(Boolean).map(x => x.replace(/\s+as\s+/, ': ')); if (m[1]) list.unshift('default: ' + m[1]);
    return `${pad}const ${m[2] ? (m[1] ? `${m[2]} = ${get}, { default: ${m[1]} }` : m[2]) : `{ ${list.join(', ')} }`} = ${m[2] && m[1] ? m[2] : get};${nl}`;
  }).replace(/^[ \t]*export\s*(\*|\{[^}]*\}\s*from)[^\n]*/gm, '').replace(/\bimport\.meta\b/g, '__cubeMeta');
}
function runSource(M, node) {
  let out = '';
  M.chunks.forEach((c, ci) => {
    const n = M.nodes[c.id]; let t = c.text; const r = p => p - c.at, blank = (a, b) => { t = t.slice(0, a) + t.slice(a, b).replace(/[^\n]/g, ' ') + t.slice(b); };
    if (n.kind === 'fn') {
      if (!n.gen && n.form === 'decl') { const e = r(n.end), [a, b] = n.nm.map(r); t = t.slice(0, a) + '__f' + n.id + t.slice(b, e) + `;function ${n.name}(...a){return __c(${n.id},${n.params.length},__f${n.id},this,a,new.target)}` + t.slice(e); }
      if (!n.gen && n.form === 'var') { const a = r(n.xs), b = r(n.xe); t = t.slice(0, a) + `__w(${n.id},${n.params.length},` + t.slice(a, b) + ')' + t.slice(b); }
      blank(...n.ex.map(r));
    } else if (n.kind === 'class') {
      if (ci === n.parts[n.parts.length - 1]) { const e = r(n.end), L = n.kids.map(k => M.nodes[k]).filter(k => !k.acc && k.name !== 'constructor' && k.name[0] !== '#').map(k => [k.name, k.id, k.params.length, k.st ? 1 : 0]); t = t.slice(0, e) + `;__m(${n.name},${JSON.stringify(L)});` + t.slice(e); }
      if (ci === n.parts[0]) blank(...n.ex.map(r));
    }
    else if (!c.id) t = t.replace(/^([ \t]*)export\s+(?=(const|let|var|function|class|async)\b)/gm, '$1').replace(/^([ \t]*)export\s+default\b/gm, '$1void').replace(/^[ \t]*export\s*\{[^}]*\}\s*;?/gm, x => x.replace(/[^\n]/g, ' '));
    out += t;
  });
  out = out.replace(/^#!/, '//'); const esm = /^[ \t]*(import[\s{*'"]|export\s)/m.test(M.nodes[0].text);
  return prelude(node || 'blob:', !!node) + (esm ? '(async()=>{"use strict";\n' : '(async()=>{\n') + (node ? lateImports(out) : out) + '\n})().then(()=>{__main=true;__fin()},__bad)';
}
/* flat line number -> wall and the line on it */
function whereIs(M, line) {
  let l = 1;
  for (const c of M.chunks) { const k = c.text.split('\n').length - 1; if (line < l + k || (line === l + k && !/\n$/.test(c.text))) { const n = M.nodes[c.id], raw = M.src.split('\n')[line - 1] || ''; const row = n.text.split('\n').findIndex(x => x.trim() && x.trim() === raw.trim()); return { id: c.id, row }; } l += k; }
  return { id: 0, row: -1 };
}

/* ---------- walking: which names are doors, and the path through them ---------- */
function addDoors(M) {
  for (const n of M.nodes) {
    n.doors = n.refs.map(r => ({ ...r, kind: 'call' }));
    if (n.kids) for (const k of n.kids) if (!n.refs.some(r => r.to === k)) n.doors.push({ to: k, kind: 'kid' });
    if (!n.id) for (const k of M.loose) n.doors.push({ to: k, kind: 'loose' });
  }
  for (const l of M.layers.slice().reverse()) for (const id of l) { const n = M.nodes[id]; n.reach = Math.max(0, ...n.doors.filter(d => d.to !== null && M.nodes[d.to].depth > n.depth).map(d => M.nodes[d.to].reach + 1)); }
  return M;
}
/* the marked door: the one picked last time, else the one with the most walls behind it */
function litDoor(M, litBy, n) {
  const want = litBy.get(n.name); let k = want ? n.doors.findIndex(d => d.to !== null && M.nodes[d.to].name === want) : -1;
  if (k < 0) { let best = -1; n.doors.forEach((d, j) => { if (d.to !== null && d.to !== n.id && M.nodes[d.to].reach > best) { best = M.nodes[d.to].reach; k = j; } }); }
  return k < 0 ? (n.doors.length ? 0 : -1) : k;
}
function extendPath(M, litBy, p) {
  for (;;) {
    const l = p[p.length - 1], n = M.nodes[l.id]; if (l.door === undefined) l.door = litDoor(M, litBy, n);
    const d = n.doors[l.door]; if (!d || d.to === null || p.length > 40 || p.some(x => x.id === d.to)) return p;
    p.push({ id: d.to });
  }
}
function pathTo(M, id) {
  const from = new Map([[0, null]]), q = [0];
  while (q.length) { const a = q.shift(); if (a === id) break; M.nodes[a].doors.forEach((d, k) => { if (d.to !== null && !from.has(d.to)) { from.set(d.to, [a, k]); q.push(d.to); } }); }
  if (!from.has(id)) return null;
  const p = [{ id }]; let f = from.get(id); while (f) { p.unshift({ id: f[0], door: f[1] }); f = from.get(f[0]); }
  return p;
}
/* after the text changed: the same walk through the new walls, as far as it still exists */
function samePath(M, names) {
  const p = [{ id: 0 }];
  for (const name of names.slice(1)) { const n = M.nodes[p[p.length - 1].id], k = n.doors.findIndex(d => d.to !== null && M.nodes[d.to].name === name); if (k < 0) break; p[p.length - 1].door = k; p.push({ id: n.doors[k].to }); }
  return p;
}

/* the wall n of an older version, found again in the new one */
function twinOf(M, old, n) {
  if (M === old) return n; const own = (m, x) => x.owner === undefined ? '' : m.nodes[x.owner].name, like = (m, x) => x.kind === n.kind && x.name === n.name && own(m, x) === own(old, n);
  const before = old.nodes.filter(x => like(old, x)), now = M.nodes.filter(x => like(M, x)); return now[Math.min(before.indexOf(n), now.length - 1)];
}

/* ---------- the record of one run ---------- */
const newTrace = src => ({ src, calls: [], prints: [], ev: [], n: 0, bad: null });
function addEvents(t, list) {
  for (const x of list) {
    if (x[0] === 0) t.calls[x[1]] = { k: x[1], id: x[2], up: x[3], args: x[4] };
    else if (x[0] === 3) t.prints.push({ up: x[1], text: x[2] });
    else { const c = t.calls[x[1]]; if (!c) continue; if (x[0] === 1) c.ret = x[2]; else c.err = x[2]; }
    t.ev.push(x);
  }
}
/* turns an error into plain words and finds the wall it happened on */
function whyStopped(M, t, s, line) {
  const last = [...t.calls].reverse().find(c => c && c.err), at = line ? whereIs(M, line) : last ? { id: last.id, row: -1 } : { id: 0, row: -1 };
  const nd = /^ReferenceError: (\S+) is not defined/.exec(s) || /^NameError: name '([^']+)' is not defined/.exec(s); let msg = s.replace(/^Error: /, '');
  if (nd) msg = M.nodes.some(n => n.refs.some(r => r.to === null && r.name === nd[1])) ? `Stopped at ${nd[1]}. Nobody has written it yet.` : M.lang === 'js' && /^(document|window|localStorage)$/.test(nd[1]) ? `This code needs a web page (${nd[1]}). The test run here has none.` : `Stopped. ${nd[1]} does not exist.`;
  else if (/Maximum call stack|maximum recursion depth/.test(s)) msg = 'Stopped. It kept calling itself and never came back.';
  else if (/^EOFError/.test(s)) msg = 'Stopped. It asked for typed input, which Run cannot give it.';
  else msg = 'Stopped. ' + msg.replace(/^(\w*Error): /, '');
  return { id: at.id, row: at.row, msg };
}
/* spreads the events over time so a replay can light up one call after another */
function timeline(t) {
  let x = 0; const ev = t.ev.map(e => { const o = { e, t: x }; if (e[0] === 0) { t.calls[e[1]].t0 = x; x += 1; } else if (e[0] === 3) x += 1.6; else { if (t.calls[e[1]]) t.calls[e[1]].t1 = x; x += .6; } return o; });
  return { ev, dur: x + .4 };
}
const said = v => v === 'undefined' || v === 'None' ? 'nothing' : v;

if (typeof module !== 'undefined') module.exports = { analyze, replaceNode, stub, addFn, runSource, tokenize, whereIs, detect, addDoors, litDoor, extendPath, pathTo, samePath, twinOf, newTrace, addEvents, whyStopped, timeline, said };
