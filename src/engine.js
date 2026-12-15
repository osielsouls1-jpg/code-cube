/* ---------- engine: text in, walls out ---------- */
const W = s => new Set(s.split(' '));
const KW = {
  js: W('await async break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new null of return static super switch this throw true false try typeof undefined var void while with yield'),
  py: W('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None')
};
const KNOWN = {
  js: W('print console Math Number String Boolean Object Array JSON Date Promise Map Set WeakMap WeakSet WeakRef Symbol RegExp Error TypeError RangeError SyntaxError parseInt parseFloat isNaN isFinite setTimeout setInterval setImmediate clearTimeout clearInterval clearImmediate fetch alert confirm prompt require structuredClone encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape URL URLSearchParams Intl BigInt queueMicrotask requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback document window self globalThis Proxy Reflect Float32Array Float64Array Uint8Array Int32Array Uint32Array ArrayBuffer TextEncoder TextDecoder Blob File FormData Headers Request Response AbortController Image Audio WebSocket Worker localStorage sessionStorage navigator location history screen performance crypto caches process module exports eval super import atob btoa addEventListener removeEventListener dispatchEvent getComputedStyle getSelection matchMedia scrollTo scrollBy postMessage reportError createImageBitmap importScripts registerPaint define Function $ jQuery beforeEach afterEach beforeAll afterAll'),
  py: W('ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup BlockingIOError BrokenPipeError BufferError BytesWarning ChildProcessError ConnectionAbortedError ConnectionError ConnectionRefusedError ConnectionResetError DeprecationWarning EOFError Ellipsis EncodingWarning EnvironmentError Exception ExceptionGroup FileExistsError FileNotFoundError FloatingPointError FutureWarning GeneratorExit IOError ImportError ImportWarning IndentationError IndexError InterruptedError IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError ModuleNotFoundError NameError NotADirectoryError NotImplemented NotImplementedError OSError OverflowError PendingDeprecationWarning PermissionError ProcessLookupError PythonFinalizationError RecursionError ReferenceError ResourceWarning RuntimeError RuntimeWarning StopAsyncIteration StopIteration SyntaxError SyntaxWarning SystemError SystemExit TabError TimeoutError TypeError UnboundLocalError UnicodeDecodeError UnicodeEncodeError UnicodeError UnicodeTranslateError UnicodeWarning UserWarning ValueError Warning ZeroDivisionError abs aiter all anext any ascii bin bool breakpoint bytearray bytes callable chr classmethod compile complex delattr dict dir divmod enumerate eval exec exit filter float format frozenset getattr globals hasattr hash help hex id input int isinstance issubclass iter len list locals map max memoryview min next object oct open ord pow print property quit range repr reversed round set setattr slice sorted staticmethod str sum super tuple type vars zip __import__ help')
};
/* words that only mean something built-in next to a web page, or in a file of tests. Anywhere else they can be yours. */
const WEB = W('open close focus blur stop scroll find io axios dayjs moment confetti createApp marked Stripe gtag'), TESTS = W('describe it test expect before after suite');
/* method names that usually belong to built-in things, so only this./self. links them */
const COMMON = W('push pop shift unshift map filter forEach reduce some every find findIndex includes indexOf get set has add delete clear keys values entries slice splice join split replace trim toString valueOf then catch finally log sort concat append extend insert remove items update copy strip lower upper format read write close start stop call apply bind next send');

/* JavaScript into words. Knows JSX too: text between tags is not code, and a finished element counts as one closed piece (jo opens it, jc closes it).
   tpl: {{ }} and {% %} belong to the server that fills in the page. */
function tokJs(s, from = 0, n = s.length, tpl = false) {
  const T = [], st = [], bad = new Set(); let i = from, prev = null;
  const push = (t, a, b) => { const k = { t, s: a, e: b, v: s.slice(a, b) }; T.push(k); if (t !== 'ws' && t !== 'nl' && t !== 'com') prev = k; return k; };
  if (!from && s.startsWith('#!')) { i = s.indexOf('\n'); if (i < 0) i = n; push('com', 0, i); }
  const space = () => { while (i < n && /\s/.test(s[i])) { const a = i; if (s[i] === '\n') { i++; push('nl', a, i); } else { while (i < n && s[i] !== '\n' && /\s/.test(s[i])) i++; push('ws', a, i); } } };
  const note = () => { const a = i; if (s[i + 1] === '/') { while (i < n && s[i] !== '\n') i++; } else { const j = s.indexOf('*/', i + 2); i = j < 0 ? n : Math.min(n, j + 2); } push('com', a, i); };
  const tmpl = a => {
    while (i < n) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === '`') { i++; push('str', a, i); return; }
      if (s[i] === '$' && s[i + 1] === '{') { if (i > a) push('str', a, i); push('op', i, i + 2); i += 2; st.push({ k: 't', d: 0 }); return; }
      i++;
    }
    i = n; push('str', a, n);
  };
  /* could a value start here? Then / is a pattern and < is a tag. */
  const reOk = () => !prev || (prev.t === 'op' && !prev.jc && !/^[)\]}]$/.test(prev.v) && prev.v !== '++' && prev.v !== '--') || (prev.t === 'kw' && !/^(this|super|null|true|false|undefined)$/.test(prev.v));
  const jsx = () => { if (bad.has(i) || bad.size > 60) return false; const m = /^<(?:>|([A-Za-z_$][\w$-]*(?:[.:][\w$-]+)*)(?=[\s/><]))/.exec(s.slice(i, i + 120)); return !!m && !(m[1] && /^\s*(?:,|=|extends\s)/.test(s.slice(i + m[0].length, i + m[0].length + 24))); };
  const name = end => {
    const m = /^[\w$-]+(?:[.:][\w$-]+)*/.exec(s.slice(i, Math.min(n, i + 120))); if (!m) return ''; const a = i;
    if (end || !/^[A-Z_$]|\./.test(m[0])) { i += m[0].length; push('tag', a, i); } else for (const p of m[0].split(/([.:])/)) { const b = i; i += p.length; push(/^[.:]$/.test(p) ? 'op' : 'id', b, i); }
    return m[0];
  };
  const open = cp => { i++; push('op', i - 1, i).jo = true; const nm = name(); st.push({ k: 'tag', nm, cp }); if (nm && s[i] === '<') { let j = i, d = 0; do { if (s[j] === '<') d++; else if (s[j] === '>') d--; j++; } while (d && j < n); push('txt', i, j); i = j; } };
  const shut = () => { T[T.length - 1].jc = true; st.pop(); };
  const undo = cp => { T.length = cp.T; st.length = cp.st; i = cp.i; prev = cp.prev; bad.add(i); };      // it never closes, so it was not a tag
  const hole = () => { i++; push('op', i - 1, i); st.push({ k: 'x', d: 0 }); };
  for (;;) {
    if (i >= n) { const f = st.find(f => f.cp); if (!f) break; undo(f.cp); continue; }
    const c = s[i], a = i, f = st[st.length - 1], kids = f && f.k === 'kids';
    if (f && f.k === 'tag') {
      if (/\s/.test(c)) space(); else if (c === '{') hole(); else if (c === '<') open(f.cp);
      else if (c === '>') { i++; push('op', a, i); st.pop(); const j = s.indexOf(f.nm ? '</' + f.nm : '</>', i); if (j < 0 || j >= n) undo(f.cp); else st.push({ k: 'kids', cp: f.cp }); }
      else if (c === '/' && s[i + 1] === '>') { i += 2; push('op', a, i); shut(); }
      else if (c === '/' && /[/*]/.test(s[i + 1] || '')) note();
      else if (c === '"' || c === "'") { const j = s.indexOf(c, i + 1); i = j < 0 || j >= n ? n : j + 1; push('str', a, i); }
      else { const m = /^[\w$@][\w$:.-]*/.exec(s.slice(i, Math.min(n, i + 120))); i += m ? m[0].length : 1; push(m ? 'attr' : 'op', a, i); }
      continue;
    }
    if (kids) {
      if (/\s/.test(c)) space(); else if (c === '{') hole();
      else if (c === '<' && s[i + 1] === '/') { i += 2; push('op', a, i); space(); name(true); space(); if (s[i] === '>') { i++; push('op', i - 1, i); } shut(); }
      else if (c === '<' && /[A-Za-z_$>]/.test(s[i + 1] || '')) open(f.cp);
      else { i++; while (i < n && !/[\s{<]/.test(s[i])) i++; push('txt', a, i); }
      continue;
    }
    if (/\s/.test(c)) { space(); continue; }
    if (c === '/' && /[/*]/.test(s[i + 1] || '')) { note(); continue; }
    if (tpl && c === '{' && /[{%#]/.test(s[i + 1] || '')) { const j = s.indexOf({ '{': '}}', '%': '%}', '#': '#}' }[s[i + 1]], i + 2); if (j >= 0 && j < n && !s.slice(i, j).includes('\n')) { i = j + 2; push('txt', a, i); continue; } }
    if (c === '"' || c === "'") { i++; while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i++; i++; } if (s[i] === c) i++; i = Math.min(i, n); push('str', a, i); continue; }
    if (c === '`') { i++; tmpl(a); continue; }
    if (c === '/' && reOk()) {
      let j = i + 1, cls = false, ok = false;
      while (j < n && s[j] !== '\n') { const d = s[j]; if (d === '\\') { j += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) { ok = true; break; } j++; }
      if (ok) { j++; while (j < n && /[a-z]/i.test(s[j])) j++; i = j; push('str', a, i); continue; }
    }
    if (c === '<' && reOk() && jsx()) { open({ i, T: T.length, st: st.length, prev }); continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || ''))) { i++; while (i < n && (/[0-9a-zA-Z_]/.test(s[i]) || (s[i] === '.' && /[0-9]/.test(s[i + 1] || '')))) i++; push('num', a, i); continue; }
    if (/[A-Za-z_$#\u0080-￿]/.test(c)) {
      i++; while (i < n && /[\w$\u0080-￿]/.test(s[i])) i++;
      const v = s.slice(a, i), dot = prev && (prev.v === '.' || prev.v === '?.');
      push(!dot && KW.js.has(v) && !(v === 'of' && /^\s*\(/.test(s.slice(i, i + 4))) ? 'kw' : 'id', a, i); continue;
    }
    if (c === '{' && f) f.d++;
    if (c === '}' && f) {
      if (!f.d) { st.pop(); i++; push('op', a, i); if (f.k === 't') tmpl(i); continue; }
      f.d--;
    }
    const m = /^(=>|\?\.(?!\d)|\.\.\.|===|!==|&&=?|\|\|=?|\?\?=?|\+\+|--|[=!<>+\-*/%&|^]=|\*\*|.)/.exec(s.slice(i, i + 4));
    i = Math.min(n, i + m[0].length); push('op', a, i);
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
/* CSS, only enough to color it */
function tokCss(s, from = 0, n = s.length) {
  const T = []; let i = from; const push = (t, a) => T.push({ t, s: a, e: i, v: s.slice(a, i) });
  while (i < n) {
    const c = s[i], a = i; let t = 'txt';
    if (c === '\n') { i++; t = 'nl'; } else if (/\s/.test(c)) { while (i < n && s[i] !== '\n' && /\s/.test(s[i])) i++; t = 'ws'; }
    else if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2); i = j < 0 ? n : Math.min(n, j + 2); t = 'com'; }
    else if (c === '"' || c === "'") { i++; while (i < n && s[i] !== c && s[i] !== '\n') i += s[i] === '\\' ? 2 : 1; i = Math.min(n, i + 1); t = 'str'; }
    else { const m = /^(?:(@[\w-]+)|(#[\da-fA-F]{3,8}\b|[-+]?\d*\.?\d+(?:%|[a-zA-Z]+)?)|[\w-]+|.)/.exec(s.slice(i, Math.min(n, i + 200))); i += m[0].length; if (m[1]) t = 'kw'; else if (m[2]) t = 'num'; }
    push(t, a);
  }
  return T;
}

/* A web page: its tags, the code in its scripts and in onclick="...", and its styles. */
function tokHtml(s) {
  const T = [], n = s.length; let i = 0; T.scripts = []; T.styles = []; T.outside = false;
  const push = (t, a, b) => { if (b <= a) return null; const k = { t, s: a, e: b, v: s.slice(a, b) }; T.push(k); return k; };
  const space = () => { while (i < n && /\s/.test(s[i])) { const a = i; if (s[i] === '\n') { i++; push('nl', a, i); } else { while (i < n && s[i] !== '\n' && /\s/.test(s[i])) i++; push('ws', a, i); } } };
  const words = (t, b) => { while (i < b) { if (/\s/.test(s[i])) { space(); continue; } const a = i; while (i < b && !/\s/.test(s[i])) i++; push(t, a, i); } };
  /* code in here stands by itself, so nothing in it runs on into the next piece */
  const code = (a, b) => { for (const k of tokJs(s, a, b, true)) T.push(k); T.push({ t: 'op', s: b, e: b, v: ';' }); i = b; };
  while (i < n) {
    if (/\s/.test(s[i])) { space(); continue; } const a = i;
    if (s.startsWith('<!--', i)) { const j = s.indexOf('-->', i + 4); i = j < 0 ? n : j + 3; push('com', a, i); continue; }
    if (s[i] === '{' && /[{%#]/.test(s[i + 1] || '')) { const j = s.indexOf({ '{': '}}', '%': '%}', '#': '#}' }[s[i + 1]], i + 2); if (j >= 0) { const t = s[i + 1] === '#' ? 'com' : 'txt'; words(t, j + 2); continue; } }
    if (s[i] !== '<' || !/[A-Za-z/!?]/.test(s[i + 1] || '')) { i++; while (i < n && !/[\s<{]/.test(s[i])) i++; push('txt', a, i); continue; }
    if (/[!?]/.test(s[i + 1])) { const j = s.indexOf('>', i); i = j < 0 ? n : j + 1; push('com', a, i); continue; }
    const m = /^<(\/?)([A-Za-z][^\s/>]*)/.exec(s.slice(i, i + 200)); if (!m) { i++; push('op', a, i); continue; }
    i += 1 + m[1].length; push('op', a, i); const nm = m[2].toLowerCase(), at = i; i += m[2].length; const tag = push('tag', at, i), attr = {};
    while (i < n && s[i] !== '>') {
      if (/\s/.test(s[i])) { space(); continue; } const b = i; if (s[i] === '/' || s[i] === '=') { i++; push('op', b, i); continue; }
      if (s[i] === '{' && /[{%#]/.test(s[i + 1] || '')) { const j = s.indexOf({ '{': '}}', '%': '%}', '#': '#}' }[s[i + 1]], i + 2); if (j >= 0) { i = j + 2; push('txt', b, i); continue; } }
      if (s[i] === '"' || s[i] === "'") { const j = s.indexOf(s[i], i + 1); i = j < 0 ? n : j + 1; push('str', b, i); continue; }
      i++; while (i < n && !/[\s=>/"']/.test(s[i])) i++; push('attr', b, i); const key = s.slice(b, i).toLowerCase(); let q = i; while (/\s/.test(s[q] || '')) q++; if (s[q] !== '=') { attr[key] = ''; continue; }
      space(); push('op', i, i + 1); i++; space(); const c = i; if (i >= n) break;
      if (s[i] === '"' || s[i] === "'") {
        const j = s.indexOf(s[i], i + 1), e = j < 0 ? n : j; attr[key] = s.slice(c + 1, e); const js = /^\s*javascript:/i.exec(attr[key]), x = js ? c + 1 + js[0].length : c + 1;
        if (/^on[a-z]/.test(key) || js) { i = x; push('op', c, x); code(x, e); i = e; if (j >= 0) { i++; push('op', e, i); } } else { i = e + (j < 0 ? 0 : 1); push('str', c, i); }
      } else { while (i < n && !/[\s>]/.test(s[i])) i++; attr[key] = s.slice(c, i); push('str', c, i); }
    }
    if (i < n) { i++; push('op', i - 1, i); } if (m[1] || !/^(script|style|textarea|title)$/.test(nm)) continue;
    const z = new RegExp('</' + nm + '(?=[\\s/>]|$)', 'ig'); z.lastIndex = i; const hit = z.exec(s), e = hit ? hit.index : n, type = (attr.type || '').trim().toLowerCase();
    if (nm === 'style') { if (tag) tag.style = T.styles.length; T.styles.push([i, e]); for (const k of tokCss(s, i, e)) T.push(k); i = e; }
    else if (nm === 'script' && (!type || /^(module|(text|application)\/(x-)?(java|ecma)script|text\/(babel|jsx))$/.test(type))) { if (attr.src !== undefined) { if (!/^\s*(https?:)?\/\//i.test(attr.src)) T.outside = true; words('txt', e); } else { T.scripts.push({ a: i, e, module: type === 'module' }); code(i, e); } }
    else words('txt', e);
  }
  return T;
}
function findHtml(src, page) {
  const out = []; for (const p of page.scripts) out.push(...findJs(src, tokJs(src, p.a, p.e, true)));
  page.styles.forEach(([a, e], nth) => { const t = src.slice(a, e); if (t.trim().split('\n').length < 3) return; const x = a + /^([ \t]*\n)*/.exec(t)[0].length, z = e - /\s*$/.exec(t)[0].length; out.push({ kind: 'style', name: 'style', lang: 'css', nth, s: x, e: z, params: [] }); });
  return out.sort((x, y) => x.s - y.s);
}
const tokenize = (s, lang, tpl) => lang === 'py' ? tokPy(s) : lang === 'html' ? tokHtml(s) : lang === 'css' ? tokCss(s) : tokJs(s, 0, s.length, tpl);
const sig = T => T.filter(k => k.t !== 'ws' && k.t !== 'nl' && k.t !== 'com');
const val = k => !k || k.t === 'txt' || k.t === 'tag' || k.t === 'attr' ? '' : k.v;      // words of markup mean nothing to the code around them

function brackets(S) {
  const m = new Array(S.length).fill(-1), st = [];
  S.forEach((k, i) => {
    if (k.t !== 'op') return;
    if (k.jo || k.v === '(' || k.v === '[' || k.v === '{' || k.v === '${') st.push(i);
    else if (k.jc || k.v === ')' || k.v === ']' || k.v === '}') { const o = st.pop(); if (o !== undefined) { m[o] = i; m[i] = o; } }
  });
  for (const o of st) m[o] = S.length - 1;
  return m;
}

function detect(src) {
  if (/^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html|head|body|main|div|section|script|style|template|form|svg|h1|p|link|meta)\b/i.test(src)) return 'html';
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

/* a function inside another one gets its own wall too, unless it is so short that it reads better in place */
const inner = (src, L) => L.filter(f => !f.mem && src.slice(f.s, f.e).trim().split('\n').length > 2);
const WRAP = W('useCallback useMemo memo forwardRef observer debounce throttle');

function findJs(src, all = tokJs(src)) {
  const S = sig(all), m = brackets(S), v = i => val(S[i]);
  const cont = /^(\.|\?\.|\?|:|\+|-|\*|\/|%|&&|\|\||\?\?|,|=|==|===|!==|!=|<|>|<=|>=|\|)$/, line = q => src.slice(S[q - 1].e, S[q].s).includes('\n');
  /* a type can end in >, and what follows on the next line is a new statement */
  const newer = q => v(q - 1) === '>' && /^(function|const|let|var|class|export|import|async|type|interface|enum|declare|abstract)$/.test(v(q));
  const body = i => { while (i < S.length && v(i) !== '{') i = v(i) === '<' ? Math.max(angles(i), i + 1) : m[i] > i ? m[i] + 1 : i + 1; return i; };
  /* TypeScript and Flow: step over <...>, and over a whole type */
  const angles = q => { if (v(q) !== '<') return q; let d = 0; do { if (v(q) === '<') d++; else if (v(q) === '>') d--; else if (v(q) === ';') return q; else if (m[q] > q) q = m[q]; q++; } while (d && q < S.length); return q; };
  const type = (q, arrow) => {
    for (let need = true; q < S.length; q++) {
      const w = v(q); if (w === '<') { q = angles(q) - 1; continue; }
      if (need) { if (m[q] > q) q = m[q]; else if (/^[;)\]}=]$/.test(w)) return q; need = /^(\||&|keyof|typeof|readonly|new|asserts|infer|unique|abstract|\?|-)$/.test(w) && !/^(\(|\[|\{)$/.test(w); continue; }
      if (/^(\||&|extends|is|\?|:|\.)$/.test(w) || (w === '=>' && !arrow)) { need = true; continue; } if (w === '[' && !line(q)) { q = m[q]; continue; } return q;
    }
    return q;
  };
  /* the { of the body behind the ) at c, or -1 when this is only a description without one */
  const open = c => { if (!(c > 0)) return -1; const q = v(c + 1) === ':' ? type(c + 2) : c + 1; return v(q) === '{' && m[q] > q ? q : -1; };
  const exprEnd = i => {
    for (let q = i; q < S.length; q++) {
      if (v(q) === ';') return q - 1;
      if (q > i && line(q) && (!cont.test(v(q)) || S[q].jo) && (!cont.test(v(q - 1)) || S[q - 1].jc || newer(q)) && v(q - 1) !== '=>') return q - 1;
      if (m[q] > q) q = m[q]; else if (/^[)\]}]$/.test(v(q))) return q - 1;
    }
    return S.length - 1;
  };
  const starts = i => { if (!i) return true; const p = S[i - 1]; if (p.v === ';' || p.v === '}') return true; return line(i) && (newer(i) || p.t !== 'op' || p.jc || /^[)\]]$/.test(p.v) || p.v === '++' || p.v === '--') && !(p.t === 'kw' && !/^(this|super|null|true|false|undefined)$/.test(p.v)); };
  const within = bs => v(bs) === '{' && m[bs] > bs ? inner(src, scan(bs + 1, m[bs])) : [];
  /* function (...) {  or  (...) =>  : where its inputs and its body are */
  const head = k => {
    if (v(k) === 'async' && !/^(=>|\.|\()$/.test(v(k + 1)) || (v(k) === 'async' && v(k + 1) === '(' && m[k + 1] > 0 && /^(=>|:)$/.test(v(m[k + 1] + 1)))) k++; let pa = -1, pb = -1, bs = -1, gen = false, own = '';
    if (v(k) === 'function') { let po = k + 1; if (v(po) === '*') { gen = true; po++; } if (S[po] && S[po].t === 'id') own = v(po++); po = angles(po); if (v(po) === '(' && m[po] > po) { pa = po + 1; pb = m[po]; bs = open(pb); } }
    else { k = angles(k); if (v(k) === '(' && m[k] > k) { let z = m[k] + 1; if (v(z) === ':') z = type(z + 1, true); if (v(z) === '=>') { pa = k + 1; pb = m[k]; bs = z + 1; } } else if (S[k] && S[k].t === 'id' && v(k + 1) === '=>') { pa = k; pb = k + 1; bs = k + 2; } }
    return bs < 0 || bs >= S.length ? null : { pa, pb, bs, gen, own };
  };
  const fnAt = xs => {
    const h = head(xs); if (!h) return null; const { pa, pb, bs, gen, own } = h;
    const xe = v(bs) === '{' ? m[bs] : exprEnd(bs); if (xe <= 0 || (v(bs) === '{' && S[xe + 1] && /^(\(|\.|\[|,|\?|:|&&|\|\||`)$/.test(v(xe + 1)) && !line(xe + 1))) return null;
    if (v(xe + 1) === ',') return null;
    return { gen, own, xe, last: v(xe + 1) === ';' ? xe + 1 : xe, params: params(S, pa, pb), xs: S[xs].s, bd: v(bs) === '{' ? [S[bs].e, S[xe].s] : null, members: within(bs) };
  };
  /* useCallback(() => { ... }, [x]) and friends: the name still stands for the function inside */
  const wrapAt = xs => {
    let q = xs; while (S[q] && S[q].t === 'id' && v(q + 1) === '.') q += 2; if (!S[q] || S[q].t !== 'id' || !WRAP.has(v(q))) return null;
    const o = angles(q + 1), c = m[o]; if (v(o) !== '(' || !(c > o)) return null; const h = head(o + 1); if (!h) return null; const { pa, pb, bs } = h;
    if (v(bs) !== '{' || !(m[bs] > bs) || m[bs] > c || !/^[,)]$/.test(v(m[bs] + 1))) return null;
    let e = c; while (v(e + 1) === '(' && m[e + 1] > e) e = m[e + 1]; if (S[e + 1] && v(e + 1) !== ';' && !line(e + 1)) return null;
    return { gen: false, own: '', xe: m[bs], last: v(e + 1) === ';' ? e + 1 : e, params: params(S, pa, pb), xs: S[o + 1].s, bd: [S[bs].e, S[m[bs]].s], members: within(bs) };
  };
  /* top: also look inside (function () { ... })() and on('ready', () => { ... }), where whole files often live */
  const scan = (i, stop, top) => {
    const out = [], from = i;
    while (i < stop) {
      let j = i;
      if (i !== from && !starts(i)) { i = m[i] > i ? m[i] + 1 : i + 1; continue; }
      if (v(j) === 'export') { j++; if (v(j) === 'default') j++; } while (/^(abstract|declare)$/.test(v(j)) && /^(abstract|class|function|async|const|let|var)$/.test(v(j + 1))) j++;
      const f0 = j; if (v(j) === 'async' && v(j + 1) === 'function') j++;
      if (v(j) === 'function') {
        let k = j + 1, f1 = f0, hit = null;
        for (; ;) {
          const gen = v(k) === '*'; if (gen) k++; if (!S[k] || S[k].t !== 'id') break; const po = angles(k + 1), pc = m[po]; if (v(po) !== '(' || !(pc > po)) break;
          const b = open(pc); if (b > 0) { hit = { gen, k, po, pc, b }; break; }
          let z = v(pc + 1) === ':' ? type(pc + 2) : pc + 1; if (v(z) === ';') z++; const x = z; if (v(z) === 'export') z++; if (v(z) === 'default') z++; f1 = z; if (v(z) === 'async') z++; if (v(z) !== 'function' || v(z + 1) !== v(k) || !(x > k)) break; k = z + 1;
        }
        if (hit) {
          const { gen, k, po, pc, b } = hit, be = m[b], [a, e] = widen(src, S[i].s, S[be].e);
          out.push({ kind: 'fn', form: 'decl', name: v(k), gen, s: a, e, params: params(S, po + 1, pc), ex: [S[i].s, S[f1].s], nm: [S[k].s, S[k].e], end: S[be].e, bd: [S[b].e, S[be].s], members: within(b) });
          i = be + 1; continue;
        }
      }
      if (/^(const|let|var)$/.test(v(j)) && S[j + 1] && S[j + 1].t === 'id') {
        let q = j + 2; if (v(q) === ':') q = type(q + 1);
        if (v(q) === '=') {
          const f = fnAt(q + 1) || wrapAt(q + 1);
          if (f) { const [a, e] = widen(src, S[i].s, S[f.last].e); out.push({ kind: 'fn', form: 'var', name: v(j + 1), gen: f.gen, s: a, e, params: f.params, ex: [S[i].s, S[f0].s], xs: f.xs, xe: S[f.xe].e, bd: f.bd, members: f.members }); i = f.last + 1; continue; }
        }
      }
      if (S[i].t === 'id' && v(i + 1) === '.') {
        let q = i + 1; while (v(q) === '.' && S[q + 1] && S[q + 1].t === 'id') q += 2;
        const f = v(q) === '=' ? fnAt(q + 1) : null;
        if (f) { const [a, e] = widen(src, S[i].s, S[f.last].e); out.push({ kind: 'fn', form: 'var', mem: true, name: v(q - 1) === 'exports' && f.own || v(q - 1), gen: f.gen, s: a, e, params: f.params, ex: [S[i].s, S[i].s], xs: f.xs, xe: S[f.xe].e, bd: f.bd, members: f.members }); i = f.last + 1; continue; }
      }
      if (v(j) === 'class' && S[j + 1] && S[j + 1].t === 'id') {
        const b = body(j + 2), be = m[b];
        if (be > 0) {
          const mem = []; let q = b + 1;
          while (q < be) {
            const q0 = q; let st = false, acc = false;
            while (v(q) === '@') { q += 2; while (v(q) === '.') q += 2; if (v(q) === '(') q = m[q] + 1; }
            while (/^(static|async|get|set|\*|public|private|protected|readonly|override)$/.test(v(q)) && v(q + 1) !== '(' && v(q + 1) !== '=' && v(q + 1) !== ';') { if (v(q) === 'static') st = true; if (v(q) === 'get' || v(q) === 'set') acc = true; q++; }
            const po = angles(q + 1);
            if (S[q] && (S[q].t === 'id' || S[q].t === 'kw') && v(po) === '(' && m[po] > po) {
              const pc = m[po], bb = open(pc);
              if (bb > 0 && bb < be) {
                const [a, e] = widen(src, S[q0].s, S[m[bb]].e);
                mem.push({ kind: 'method', form: 'method', name: v(q), st, acc, s: a, e, params: params(S, po + 1, pc), bd: [S[bb].e, S[m[bb]].s], members: within(bb) });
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
      if (top && !/^(import|if|for|while|do|switch|try|return|function|class)$/.test(v(j))) {
        const z = Math.min(exprEnd(i), stop - 1);
        for (let q = i; q <= z; q++) {
          let b = -1; if (v(q) === '=>' && v(q + 1) === '{') b = q + 1; else if (v(q) === 'function') { let po = q + 1; while (po <= z && v(po) !== '(') po++; if (m[po] > po && v(m[po] + 1) === '{') b = m[po] + 1; }
          if (b > 0 && m[b] > b) { out.push(...inner(src, scan(b + 1, m[b], true))); q = m[b]; } else if (/^[[{]$/.test(v(q)) && m[q] > q) q = m[q];
        }
        i = Math.max(z, i) + 1; if (v(i) === ';') i++; continue;
      }
      i = m[i] > i ? m[i] + 1 : i + 1;
    }
    return out;
  };
  return scan(0, S.length, true);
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
        if (isDef) { const bi = d + 1 < r ? lines[d + 1].ind : -1; n.members = bi > ind ? inner(src, scan(d + 1, r, bi, false)) : []; if (v(nameI + 1) === '(') n.params = params(S, nameI + 2, m[nameI + 1]); n.bd = [S[Math.min(col, S.length - 1)].e, endOf(r)]; n.kind = inClass ? 'method' : 'fn'; n.form = 'py'; n.st = lines.slice(q, d).some(l => /^(staticmethod|classmethod)$/.test(v(l.i + 1))); n.acc = lines.slice(q, d).some(l => v(l.i + 1) === 'property' || v(l.i + 3) === 'setter'); }
        else { n.kind = 'class'; const bi = lines[d + 1] && d + 1 < r ? lines[d + 1].ind : -1; n.members = bi > ind ? scan(d + 1, r, bi, true) : []; }
        out.push(n); q = r - 1;
      } else q = d > q ? d : q;
    }
    return out;
  };
  return lines.length ? scan(0, lines.length, 0, false) : [];
}

function locals(S, lang) {
  const L = new Set(), m = brackets(S), v = i => val(S[i]), ids = (a, b) => { for (let i = a; i < b; i++) if (S[i].t === 'id' && v(i - 1) !== '.') L.add(S[i].v); };
  const got = n => { L.add(n); L.add('\x01' + n); };      // \x01 marks a name that was imported, \0 one that is a function right here
  S.forEach((k, i) => {
    if (!val(k)) return;
    if (lang === 'py') {
      if (k.v === 'def' || k.v === 'class') { L.add('\0' + v(i + 1)); if (k.v === 'def' && v(i + 2) === '(') ids(i + 3, m[i + 2]); }
      if (k.v === 'for') { let j = i + 1; while (j < S.length && v(j) !== 'in') j++; ids(i + 1, j); }
      if (k.v === 'as' || k.v === 'global') L.add(v(i + 1));
      if (k.v === 'lambda') { let j = i + 1; while (j < S.length && v(j) !== ':') j++; ids(i + 1, j); }
      if (k.v === 'import') { for (let j = i + 1; j < S.length; j++) { if (S[j].t === 'id') { if (S[j - 1].t === 'id' || v(j - 1) === ')') break; got(v(j)); } else if (!/^([,.()*]|as)$/.test(v(j)) || (v(j) === '(' && j > i + 1)) break; } }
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
    if ((k.v === 'require' || k.v === 'import') && v(i + 1) === '(') { const e = v(i - 1) === 'await' ? i - 2 : i - 1; if (v(e) === '=') { if (S[e - 1] && S[e - 1].t === 'id') got(v(e - 1)); else if (v(e - 1) === '}' && m[e - 1] >= 0) for (let j = m[e - 1]; j < e; j++) if (S[j].t === 'id') got(v(j)); } }
    if (k.v === 'import') { for (let j = i + 1; j < S.length && S[j].t !== 'str' && v(j) !== '('; j++) if (S[j].t === 'id' && v(j) !== 'from') got(v(j)); }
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
  const page = lang === 'html' ? tokHtml(src) : null, code = lang === 'html' ? 'js' : lang, tpl = !!page;
  const found = lang === 'py' ? findPy(src) : page ? findHtml(src, page) : findJs(src);
  const nodes = [{ id: 0, name: 'Front', kind: 'front', lang, parts: [], params: [] }], chunks = []; let at = 0;
  const add = (id, a, b) => { if (b > a) { chunks.push({ id, at: a, text: src.slice(a, b) }); nodes[id].parts.push(chunks.length - 1); } };
  /* a piece keeps its own lines. The pieces inside it are cut out and stand behind it. */
  const put = ({ members, ...f }, owner) => {
    const n = { id: nodes.length, parts: [], owner, lang: code, ...f }; nodes.push(n); let p = f.s; if (f.kind === 'class' || (members && members.length)) n.kids = [];
    for (const q of members || []) { add(n.id, p, q.s); n.kids.push(put(q, n.id)); p = q.e; } add(n.id, p, f.e); return n.id;
  };
  for (const f of found) { add(0, at, f.s); put(f); at = f.e; }
  add(0, at, src.length);

  const M = { src, lang, tpl, nodes, chunks }; if (page) M.scripts = page.scripts;
  const top = new Map(), meth = new Map();
  for (const n of nodes) { if (n.owner === undefined && ((n.kind === 'fn' && !n.mem) || n.kind === 'class')) top.set(n.name, n.id); if (n.kind === 'method' || n.mem) { if (!meth.has(n.name)) meth.set(n.name, []); meth.get(n.name).push(n.id); } }
  for (const n of nodes) {
    const t = n.parts.map(i => trimBlock(chunks[i].text)).filter(x => x.trim()).join('\n\n');
    [n.text, n.indent] = n.id && (n.owner !== undefined || page) ? dedent(t) : [t, ''];
    n.toks = tokenize(n.text, n.lang, tpl); n.sig = sig(n.toks); n.toks = n.toks.filter(k => k.e > k.s); n.loc = locals(n.sig, n.lang);
    n.empty = !!n.bd && !src.slice(n.bd[0], n.bd[1]).replace(/\/\*[\s\S]*?\*\/|\/\/.*|#.*/g, '').replace(lang === 'py' ? /\b(pass|\.\.\.)\b|\.\.\./g : /$^/, '').replace(/[\s;]/g, '').replace(/^return\(?<div><\/div>\)?$/, '');
    n.rows = n.text ? n.text.split('\n').length : 1;
    /* @app.post("/login") on top of a function: the address is how people know it */
    const r = lang === 'py' && n.kind === 'fn' && /^@[\w.]+\.(get|post|put|patch|delete|head|options|websocket|route|api_route)\(\s*[rbuf]?(["'])([^"'\n]*)\2(?:[^)\n]*\bmethods\s*=\s*[[(]([^\])\n]*))?/m.exec(n.text.slice(0, 600));
    if (r) n.route = `${/route$/.test(r[1]) ? (r[4] || '').replace(/["'\s]/g, '').replace(/,/g, ' ') : r[1] === 'websocket' ? 'socket' : r[1].toUpperCase()} ${r[3] || '/'}`.trim();
  }
  const known = lang === 'py' ? KNOWN.py : new Set([...KNOWN.js, ...(page || /\b(document|window)\./.test(src) ? WEB : []), ...(/\b(describe|it|test)\s*\(\s*['"`]/.test(src) ? TESTS : [])]), globals = nodes[0].loc, up = n => n.owner === undefined ? null : nodes[n.owner];
  /* other files may hold the names this one uses, and then nobody can say they are missing */
  const open = lang === 'py' ? /^\s*from\s+\S+\s+import\s+\*/m.test(src) : !!page && page.outside;
  /* what a bare name means here: a wall's number, undefined for a plain variable, null when nobody knows it */
  const seek = (n, name) => {
    for (let o = n; o; o = up(o)) {
      if (o.kind === 'class' && o !== n) continue; if (o.id && o.loc.has(name)) return undefined;
      const k = o.kids && o.kind !== 'class' ? o.kids.find(x => nodes[x].name === name) : undefined; if (k !== undefined) return k;
      if (o.loc.has('\0' + name) && o.name !== name) return undefined; if (o.owner !== undefined && o.name === name && o.kind !== 'method') return o.id;
    }
    if (n === nodes[0] && globals.has(name)) return undefined; if (top.has(name)) return top.get(name); return known.has(name) || globals.has(name) || globals.has('\0' + name) ? undefined : null;
  };
  const imported = (n, name) => { for (let o = n; o; o = up(o)) if (o.loc.has(name)) return o.loc.has('\x01' + name); return globals.has('\x01' + name) || (known.has(name) && !globals.has(name) && !top.has(name)); };
  for (const n of nodes) {
    const S = n.sig, m = brackets(S), v = i => val(S[i]), js = n.lang !== 'py'; n.refs = []; delete n.sig; if (n.kind === 'style') continue;
    let self = n; while (self && self.kind !== 'class') self = up(self);
    S.forEach((k, i) => {
      if (k.style !== undefined) { const t = nodes.find(x => x.kind === 'style' && x.nth === k.style); if (t) n.refs.push({ s: k.s, e: k.e, to: t.id }); return; }
      if (k.t !== 'id') return;
      const pv = v(i - 1), nx = v(i + 1), el = pv === '<' && !!S[i - 1].jo, call = nx === '(' || (nx === '?.' && v(i + 2) === '(');
      if (/^(function|def|class|\*)$/.test(pv) && pv !== '*' && i < 8) return;
      if (pv === '.' || pv === '?.') {
        const me = v(i - 2) === 'this' || v(i - 2) === 'self' || v(i - 2) === 'cls';
        if (self && me) { const t = self.kids && self.kids.find(x => nodes[x].name === k.v); if (t !== undefined) { n.refs.push({ s: k.s, e: k.e, to: t }); return; } }
        if (call && !COMMON.has(k.v) && meth.has(k.v) && !me && !(S[i - 2] && S[i - 2].t === 'id' && !/^\??\.$/.test(v(i - 3)) && imported(n, v(i - 2)))) n.refs.push({ s: k.s, e: k.e, to: meth.get(k.v)[0] });
        return;
      }
      const to = seek(n, k.v); if (to === undefined) return;
      if (to !== null) {
        if (n.id === to && i < 8 && !call) return;
        if (n.id === to && /^(function|def|class|const|let|var|\*)$/.test(pv)) return;
        if (js && nx === ':' && /^[{,]$/.test(pv)) return;
        if (!js && nx === '=' && /^[(,]$/.test(pv)) return;
        n.refs.push({ s: k.s, e: k.e, to }); return;
      }
      if (!(call || (el && /^[A-Z]/.test(k.v) && nx !== '.')) || open) return;
      if (n.kind === 'method' && n.name === k.v && i < 5) return;
      if (js && !el) { const pc = m[i + 1]; if (pc > 0 && v(pc + 1) === '{' && pv !== '=' && pv !== 'return' && pv !== '(') return; }
      if (pv === 'new' || pv === '@') return;
      let args = ''; if (el) { for (let j = i + 1, d = 0; j < S.length && (d || !/^\/?>$/.test(v(j))); j++) { if (v(j) === '{') d++; else if (v(j) === '}') d--; else if (!d && S[j].t === 'attr' && S[j].v !== 'key' && S[j].v !== 'ref') args += (args && ', ') + S[j].v; } } else if (m[i + 1] > 0) args = n.text.slice(S[i + 1].e, S[m[i + 1]].s);
      n.refs.push({ s: k.s, e: k.e, to: null, name: k.v, args, ...(el && { el }) });
    });
    n.calls = [...new Set(n.refs.filter(r => r.to !== null).map(r => r.to))];
    if (n.kids) for (const c of n.kids) if (!n.calls.includes(c)) n.calls.push(c);
  }
  for (const n of nodes) { delete n.sig; delete n.loc; n.calls ||= []; }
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
  const wrap = (old, t) => { if (!old.trim()) return t ? (old.startsWith('\n') ? '\n\n' : '') + t + '\n' : old; return old.match(/^([ \t]*\n)*/)[0] + t + old.match(/\s*$/)[0]; };
  text = text.replace(/\s+$/, '');
  const live = n.parts.filter(i => ch[i].trim()), N = text.split('\n'), R = N.map(l => l.trim() ? pad + l : l);
  if (!live.length) {
    if (!n.parts.length) return R.join('\n') + '\n\n' + M.src;
    const i = M.lang === 'py' ? n.parts[n.parts.length - 1] : n.parts[0]; ch[i] = wrap(ch[i], R.join('\n')); return ch.join('');
  }
  const raw = [], own = []; live.forEach((i, k) => { if (k) { raw.push(''); own.push(i); } for (const l of trimBlock(ch[i]).split('\n')) { raw.push(l); own.push(i); } });
  /* R: the lines to write. The ones that were not touched keep every space and tab they had. */
  const O = raw.map(l => cutPad(l, pad)), same = (i, j) => O[i].trim() && O[i] === N[j], pairs = [[-1, -1]], tail = []; let a = 0, x = O.length, y = N.length;
  while (a < x && a < y && O[a] === N[a]) { R[a] = raw[a]; if (O[a].trim()) pairs.push([a, a]); a++; }                        // the same at the top
  while (x > a && y > a && O[x - 1] === N[y - 1]) { x--; y--; R[y] = raw[x]; if (O[x].trim()) tail.unshift([x, y]); }      // the same at the bottom
  if (live.length === 1) { ch[live[0]] = wrap(ch[live[0]], R.join('\n')); return ch.join(''); }
  if ((x - a) * (y - a) < 4e6) {                                                                             // in between, line up what still matches
    const w = y - a + 1, G = new Uint16Array((x - a + 1) * w), at = (i, j) => (i - a) * w + j - a;
    for (let i = x - 1; i >= a; i--) for (let j = y - 1; j >= a; j--) G[at(i, j)] = same(i, j) ? G[at(i + 1, j + 1)] + 1 : Math.max(G[at(i + 1, j)], G[at(i, j + 1)]);
    for (let i = a, j = a; i < x && j < y;) { if (same(i, j) && G[at(i, j)] === G[at(i + 1, j + 1)] + 1) { R[j] = raw[i]; pairs.push([i++, j++]); } else if (G[at(i + 1, j)] >= G[at(i, j + 1)]) i++; else j++; }
  }
  pairs.push(...tail);
  pairs.push([O.length, N.length]); const to = new Map(live.map(i => [i, []])), give = (j, o) => to.get(o).push(R[j]);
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
  const used = new Set(), names = []; let lv = 0, cur = ''; if (ref.el) return `function ${ref.name}(${ref.args ? `{ ${ref.args} }` : ''}) {\n  return (\n    <div>\n    </div>\n  )\n}`;
  for (const c of ref.args + ',') { if ('([{'.includes(c)) lv++; if (')]}'.includes(c)) lv--; if (c === ',' && lv <= 0) { if (cur.trim()) { const w = cur.trim(); let p = /^[A-Za-z_]\w*$/.test(w) && !KW[M.lang === 'py' ? 'py' : 'js'].has(w) ? w : /\.([A-Za-z_]\w*)$/.test(w) ? w.match(/\.([A-Za-z_]\w*)$/)[1] : /^["'`]/.test(w) ? 'text' : /^[\d.]+$/.test(w) ? 'amount' : 'value'; let q = p, k = 2; while (used.has(q)) q = p + k++; used.add(q); names.push(q); } cur = ''; } else cur += c; }
  return M.lang === 'py' ? `def ${ref.name}(${names.join(', ')}):\n    pass` : `function ${ref.name}(${names.join(', ')}) {\n  \n}`;
}
/* a new function goes after the others, and everything already in the file stays exactly as it was */
function addFn(M, text) {
  const src = M.src; if (M.lang === 'html') return addToPage(M, text); if (M.lang !== 'py') return src.replace(/\s*$/, '') + (src.trim() ? '\n\n' : '') + text + '\n';
  const ch = M.chunks.map(c => c.text); let i = M.chunks.length - 1; while (i >= 0 && M.chunks[i].id === 0) i--;
  if (i >= 0) { const rest = ch.slice(i + 1).join(''); return ch.slice(0, i + 1).join('') + '\n\n\n' + text + (rest.trim() ? '\n\n\n' + rest.replace(/^\s*\n/, '') : '\n'); }
  const L = src.split('\n'); let k = 0; L.forEach((l, j) => { if (/^(import|from)\s/.test(l)) k = j + 1; }); const head = L.slice(0, k).join('\n'), tail = L.slice(k).join('\n').replace(/^\s*\n/, '');
  return head + (k ? '\n\n\n' : '') + text + (tail.trim() ? '\n\n\n' + tail : '\n');
}
/* in a web page that means: at the end of its last script, as far in as the code around it */
function addToPage(M, text) {
  const src = M.src, all = M.scripts, p = all.filter(x => !x.module).pop() || all[all.length - 1], put = pad => text.split('\n').map(l => l && pad + l).join('\n');
  if (p) { const old = src.slice(p.a, p.e), pad = dedent(old)[1], end = /\s*$/.exec(old)[0], edge = end.includes('\n') ? end.slice(end.lastIndexOf('\n')) : '\n'; return src.slice(0, p.a) + old.slice(0, old.length - end.length) + (old.trim() ? '\n\n' : '\n') + put(pad) + edge + src.slice(p.e); }
  const at = [/<\/body\s*>/i, /<\/html\s*>/i].map(r => src.search(r)).find(k => k >= 0), k = at === undefined ? src.length : at, ls = src.lastIndexOf('\n', k - 1) + 1, own = !src.slice(ls, k).trim() ? ls : k;
  return src.slice(0, own) + (own && src[own - 1] !== '\n' ? '\n' : '') + `<script>\n${put('  ')}\n</script>\n` + src.slice(own);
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
  const ed = [], put = (a, b, t) => ed.push([a, b, t]), blank = (a, b) => { if (b > a) put(a, b, M.src.slice(a, b).replace(/[^\n]/g, ' ')); };
  for (const n of M.nodes) {
    if (n.kind === 'fn') {
      if (!n.gen && n.form === 'decl') { put(...n.nm, '__f' + n.id); put(n.end, n.end, `;function ${n.name}(...a){return __c(${n.id},${n.params.length},__f${n.id},this,a,new.target)}`); }
      if (!n.gen && n.form === 'var') { put(n.xs, n.xs, `__w(${n.id},${n.params.length},`); put(n.xe, n.xe, ')'); }
      blank(...n.ex);
    } else if (n.kind === 'class') {
      const L = n.kids.map(k => M.nodes[k]).filter(k => !k.acc && k.name !== 'constructor' && k.name[0] !== '#').map(k => [k.name, k.id, k.params.length, k.st ? 1 : 0]); put(n.end, n.end, `;__m(${n.name},${JSON.stringify(L)});`); blank(...n.ex);
    }
  }
  for (const c of M.chunks) if (!c.id) {
    const on = (re, f) => { for (const m of c.text.matchAll(re)) f(c.at + m.index, m); };
    on(/^([ \t]*)export\s+(?=(const|let|var|function|class|async)\b)/gm, (a, m) => blank(a + m[1].length, a + m[0].length)); on(/^([ \t]*)export\s+default\b/gm, (a, m) => put(a + m[1].length, a + m[0].length, 'void')); on(/^[ \t]*export\s*(?:type\s*)?(?:\{[^}]*\}|\*(?:\s*as\s+[\w$]+)?)(?:\s*from\s*(['"])[^'"\n]+\1)?[ \t]*;?/gm, (a, m) => blank(a, a + m[0].length));
  }
  ed.sort((x, y) => x[0] - y[0] || x[1] - y[1]); let out = '', at = 0; for (const [a, b, t] of ed) { if (a < at) continue; out += M.src.slice(at, a) + t; at = b; } out += M.src.slice(at);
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
