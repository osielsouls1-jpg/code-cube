'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const E = require('../src/engine.js');
const pizza = fs.readFileSync(path.join(__dirname, '../examples/pizza.js'), 'utf8');
const by = (M, n) => M.nodes.find(x => x.name === n), calls = (M, n) => by(M, n).refs.map(r => r.to === null ? '?' + r.name : M.nodes[r.to].name);

test('pizza example becomes five walls, and every call goes deeper', () => {
  const M = E.addDoors(E.analyze(pizza));
  assert.equal(M.L, 5); assert.equal(M.nodes.length, 14); assert.deepEqual(calls(M, 'Front'), ['takeOrder', 'addUp', 'addTip', 'receipt']);
  for (const [a, b] of M.edges) assert.ok(M.nodes[a].depth < M.nodes[b].depth, `${M.nodes[a].name} -> ${M.nodes[b].name}`);
  assert.deepEqual(E.extendPath(M, new Map(), [{ id: 0 }]).map(p => M.nodes[p.id].name), ['Front', 'addUp', 'linePrice', 'coupon', 'isPizza']);
});
test('the pieces always add up to the exact file', () => {
  for (const s of [pizza, '', '\n\n', '// only a comment', 'x = 1', 'function a(', 'class A { b() {', '#!/usr/bin/env node\nfunction a() {}\na()\n', 'const a = () => {\n}\n;a()']) assert.equal(E.analyze(s, 'js').chunks.map(c => c.text).join(''), s);
  for (const s of ['def a(:\n', 'class A:\n  def b(self): pass\n\n\n\nA().b()\n', '"""\ndef no(): pass\n"""\n', 'if 1:\n\tpass']) assert.equal(E.analyze(s, 'py').chunks.map(c => c.text).join(''), s);
});
test('finds functions however JavaScript writes them', () => {
  const M = E.analyze(`import x from 'y'
export const tax = n => n * 2;
const big = async (a, { b }) => { return \`\${fmt(a)} \${tax(b)}\` }
/** loads */
export default class Bot extends Base { #s = 1; static make() { return new Bot() } get size() { return 1 } run(s) { const o = { start() { return 1 } }; return this.step(s) + fmt(o) } step(s) { return s.map(tax) } }
function fmt(s) { return /["'\`{]/.test(s) ? s : String(s) }
app.init = function () { return fmt(1) }
function rec(n) { return n ? rec(n - 1) : missing(n) }
Bot.make().run("A"); big(1, {}); app.init()
`, 'js');
  assert.deepEqual(M.nodes.slice(1).map(n => n.name), ['tax', 'big', 'Bot', 'make', 'size', 'run', 'step', 'fmt', 'init', 'rec']);
  assert.deepEqual(calls(M, 'run'), ['step', 'fmt']); assert.deepEqual(calls(M, 'rec'), ['rec', '?missing']); assert.deepEqual(calls(M, 'big'), ['fmt', 'tax']);
});
test('finds functions and classes in Python', () => {
  const M = E.analyze(`import os
from math import sqrt as rt

def tax(n: float, r=0.5) -> float:
    """doc def fake():"""
    return rt(n) * r

# the bot
@dataclass
class Bot:
    def __init__(self, a): self.a = a
    @property
    def size(self): return 1
    def run(self, sym):
        for p in self.prices(sym): print(f"{tax(p):.2f} {{no}}")
        return place_order(sym)
    def prices(self, s): return [tax(x) for x in (1,
        2)]

if __name__ == "__main__":
    Bot("z").run("A")
`);
  assert.equal(M.lang, 'py'); assert.deepEqual(M.nodes.slice(1).map(n => n.name), ['tax', 'Bot', '__init__', 'size', 'run', 'prices']);
  assert.deepEqual(calls(M, 'run'), ['prices', 'tax', '?place_order']); assert.ok(by(M, 'Bot').text.startsWith('# the bot\n@dataclass'));
});
test('editing one wall changes only that wall', () => {
  const M = E.analyze(pizza), n = by(M, 'coupon'), out = E.replaceNode(M, n.id, n.text.replace('full / 2', 'full / 3'));
  assert.equal(out, pizza.replace('full / 2', 'full / 3'));
  const py = 'RATE = 1\n\ndef a():\n    return b()\n\nclass C:\n    def b(self):\n        return 2\n\nif True:\n    a()\n', P = E.analyze(py, 'py');
  assert.equal(E.replaceNode(P, by(P, 'b').id, by(P, 'b').text.replace('2', '3')), py.replace('return 2', 'return 3'));
  assert.equal(E.replaceNode(P, 0, P.nodes[0].text.replace('RATE = 1', 'RATE = 9').replace('    a()', '    a()\n    a()')), py.replace('RATE = 1', 'RATE = 9').replace('    a()\n', '    a()\n    a()\n'));
});
test('a made-up name becomes an empty wall with sensible parameters', () => {
  const M = E.analyze('let order = 1\nsendText(order, "hi", 4, a.phone)\n', 'js'), r = M.nodes[0].refs[0]; assert.equal(r.to, null);
  assert.equal(E.stub(M, r), 'function sendText(order, text, amount, phone) {\n  \n}'); const N = E.analyze(E.addFn(M, E.stub(M, r)), 'js'); assert.ok(by(N, 'sendText').empty); assert.equal(N.nodes[0].refs[0].to, by(N, 'sendText').id);
  const P = E.analyze('import os\ngo(1)\n', 'py'), added = E.addFn(P, E.stub(P, P.nodes[0].refs[0])); assert.ok(added.indexOf('def go(amount):') < added.indexOf('go(1)')); assert.ok(added.startsWith('import os'));
});
test('comments above a function can be anything without hanging', () => {
  const s = '/** one */\n/** two */\n/* three */ /* four */\nfunction a() { }\n/*\n * x /* y\n */\nfunction b() { }\n'; assert.deepEqual(E.analyze(s, 'js').nodes.slice(1).map(n => n.name), ['a', 'b']);
});
test('big files stay quick', () => {
  const s = Array.from({ length: 3000 }, (_, i) => `function f${i}(a) {\n  return f${(i * 7 + 1) % 3000}(a) + ${i}\n}\n`).join('\n'), t = Date.now(); const M = E.addDoors(E.analyze(s, 'js')); assert.equal(M.nodes.length, 3001); assert.ok(Date.now() - t < 8000);
});
test('finds the same wall again after the file moved on, even when names repeat', () => {
  const a = 'class A:\n    def run(self): return 1\nclass B:\n    def run(self): return 2\n', M = E.analyze(a, 'py'), N = E.analyze('import os\n' + a, 'py'), runB = M.nodes.filter(n => n.name === 'run')[1]; assert.match(E.twinOf(N, M, runB).text, /return 2/); assert.equal(E.twinOf(E.analyze('x = 1\n', 'py'), M, runB), undefined);
});
test('adding a wall leaves the rest of the file exactly as it was', () => {
  const doc = 's = """a\n\n\n\n\n\nb"""\nimport os\n\n\n\n\n\ndef one():\n    return """x\n\n\n\n\ny"""\n\nif True:\n    one()\n', M = E.analyze(doc, 'py'), out = E.addFn(M, 'def two():\n    pass'); for (const part of ['s = """a\n\n\n\n\n\nb"""\nimport os\n\n\n\n\n\ndef one():\n    return """x\n\n\n\n\ny"""', 'if True:\n    one()\n']) assert.ok(out.includes(part), out); assert.ok(out.indexOf('def two') > out.indexOf('def one') && out.indexOf('def two') < out.indexOf('if True'));
  assert.equal(E.addFn(E.analyze('', 'py'), 'def a():\n    pass'), 'def a():\n    pass\n'); assert.equal(E.addFn(E.analyze('', 'js'), 'function a() {\n}'), 'function a() {\n}\n'); assert.equal(E.addFn(E.analyze('def a(): pass', 'py'), 'def b(): pass'), 'def a(): pass\n\n\ndef b(): pass\n'); assert.equal(E.addFn(E.analyze('a()\n', 'js'), 'function a() {\n}'), 'a()\n\nfunction a() {\n}\n');
});
test('tabs stay tabs, and lines you did not touch keep every space', () => {
  const py = 'class A:\n\tdef b(self):\n\t\tif self:\n\t\t\treturn 1\n\t\n\t\treturn 2\n\n\tdef c(self):\n\t\treturn self.b()\n', M = E.analyze(py, 'py');
  for (const n of M.nodes) if (n.text) assert.equal(E.replaceNode(M, n.id, n.text), py, n.name); const b = M.nodes.find(n => n.name === 'b'); assert.ok(b.text.startsWith('def b(self):\n\tif self:'));
  assert.equal(E.replaceNode(M, b.id, b.text.replace('return 2', 'x = 2\nreturn x'.replace('\n', '\n\t'))), py.replace('\t\treturn 2', '\t\tx = 2\n\t\treturn x'));
  const js = 'class A {\n\tb() {\n\t\treturn 1\n\t}\n}\n', J = E.analyze(js, 'js'), k = J.nodes.find(n => n.name === 'b'); assert.equal(E.replaceNode(J, k.id, k.text.replace('1', '3')), js.replace('1', '3'));
});

const wall = (M, name) => M.nodes.find(n => n.name === name), doors = (M, name) => wall(M, name).refs.map(r => r.to === null ? '?' + r.name : M.nodes[r.to].name), inside = M => M.nodes.filter(n => n.owner !== undefined).map(n => `${n.name}<${M.nodes[n.owner].name}`);
const again = M => { for (const n of M.nodes) if (n.text.trim()) assert.equal(E.replaceNode(M, n.id, n.text), M.src, n.name); };
const REACT = `import React, { useState, useCallback } from 'react';
import { likeUser } from './lib/matching';

export default function App() {
  const [me, setMe] = useState(null);

  // Show a short message
  const showToast = (text) => {
    setToast(text);
    later(() => setToast(''), 2000);
  };

  const handleLike = useCallback(async (user) => {
    const hit = await likeUser(me.id, user.id);
    if (hit) showToast(\`It's a match with \${user.name}!\`);
  }, [me]);

  if (!me) return <SignIn onDone={setMe} title="Don't (wait" />;
  return (
    <div className="app">
      Don't stop {1 < 2 ? <b>now (</b> : null} :)
      {list.map(m => <Card key={m.id} person={m} onLike={() => handleLike(m)} />)}
    </div>
  );
}

const Card = React.memo(({ person, onLike }) => {
  return <div style={{ color: 'red' }} onClick={onLike}>{person.name}</div>;
});
`;
test('React: components are doors, text between tags is not code', () => {
  const M = E.analyze(REACT, 'js'); again(M); assert.deepEqual(M.nodes.map(n => n.name), ['Front', 'App', 'showToast', 'handleLike', 'Card']); assert.deepEqual(inside(M), ['showToast<App', 'handleLike<App']);
  assert.deepEqual(doors(M, 'App'), ['?SignIn', 'Card', 'handleLike']); assert.deepEqual(doors(M, 'handleLike'), ['showToast']); assert.ok(wall(M, 'showToast').text.startsWith('// Show a short message\nconst showToast')); assert.ok(M.nodes[0].toks.every(k => k.t !== 'txt'));
  assert.deepEqual(wall(M, 'App').toks.filter(k => k.t === 'txt').map(k => k.v), ["Don't", 'stop', 'now', '(', ':)']);
  const ref = wall(M, 'App').refs[0], s = E.stub(M, ref); assert.equal(s, 'function SignIn({ onDone, title }) {\n  return (\n    <div>\n    </div>\n  )\n}'); const N = E.analyze(E.addFn(M, s), 'js'); assert.ok(wall(N, 'SignIn').empty); assert.equal(doors(N, 'App')[0], 'SignIn');
});
test('a function inside another one is its own wall, and editing around it leaves it alone', () => {
  const js = 'function App() {\n\tlet n = 0\n\tconst add = k => {\n\t\tn += k\n\t\treturn n\n\t}\n\tconst tiny = () => 1\n\tfunction show() {\n\t\treturn add(tiny())\n\t}\n\treturn show()\n}\nfunction Two() {\n\tfunction show() {\n\t\treturn 2\n\t}\n\treturn show()\n}\nApp()\n', M = E.analyze(js, 'js'); again(M);
  assert.deepEqual(inside(M), ['add<App', 'show<App', 'show<Two']); assert.deepEqual(M.nodes.filter(n => n.name === 'Two').flatMap(n => n.calls.map(c => M.nodes[c].owner)), [wall(M, 'Two').id]); assert.deepEqual(doors(M, 'show'), ['add']);
  const A = wall(M, 'App'); assert.ok(!A.text.includes('n += k')); assert.equal(E.replaceNode(M, A.id, A.text.replace('let n = 0', 'let n = 5\n\tlet m = 1')), js.replace('let n = 0', 'let n = 5\n\tlet m = 1')); const a = wall(M, 'add'); assert.equal(E.replaceNode(M, a.id, a.text.replace('return n', 'return n + 1')), js.replace('\t\treturn n\n', '\t\treturn n + 1\n'));
  const py = 'def outer(x):\n    total = 0\n    def step(a):\n        b = a + total\n        return b\n    return step(x)\n\nclass Bot:\n    def go(self):\n        def twice(v):\n            w = v * 2\n            return w\n        return twice(2)\n', P = E.analyze(py, 'py'); again(P); assert.deepEqual(inside(P), ['step<outer', 'go<Bot', 'twice<go']); assert.deepEqual(doors(P, 'outer'), ['step']); assert.equal(wall(P, 'outer').text, 'def outer(x):\n    total = 0\n\n    return step(x)');
});
test('finds the functions of a file that is wrapped in one big call', () => {
  for (const [a, b] of [['(function () {', '})()'], ["document.addEventListener('DOMContentLoaded', () => {", '});'], ['const app = (() => {', '})()'], ['$(function () {', '})']]) { const M = E.analyze(`${a}\n  function one() {\n    return two()\n  }\n  const two = () => {\n    return 2\n  }\n  one()\n${b}\n`, 'js'); again(M); assert.deepEqual(M.nodes.map(n => n.name), ['Front', 'one', 'two'], a); assert.deepEqual(doors(M, 'Front'), ['one']); }
});
test('TypeScript: types, generics and functions described several times', () => {
  const s = 'type A = Pick<B, "id">\n\nexport function at(x: number): A;\nexport function at(x: { a: string }): { b: A } | null;\nexport function at<T extends { c: 1 }>(x: any): { b: A } | null {\n  return go<T>(x)\n}\nlet later: string\nconst go = async <T,>(x: T): Promise<{ b: A }> => {\n  return x as any\n}\nabstract class Box<T extends { a: 1 }> extends Base<{ z: T }> {\n  open<K>(k: K): void;\n  open<K>(k: any): { k: K } {\n    return at(k)\n  }\n}\n', M = E.analyze(s, 'js'); again(M);
  assert.deepEqual(M.nodes.map(n => n.name), ['Front', 'at', 'go', 'Box', 'open']); assert.ok(wall(M, 'at').text.startsWith('export function at(x: number): A;')); assert.deepEqual(doors(M, 'open'), ['at']); assert.ok(M.nodes[0].text.includes('let later: string'));
});
const PAGE = `<!DOCTYPE html>
<html>
<head>
  <style>
    body { color: #fff; }
    .tab { margin: 0 }
    .tab:hover { color: red }
  </style>
</head>
<body>
  <!-- <script> not code </script> -->
  <button onclick="save('a')" class="x">Don't (press</button>
  <a href="javascript:go(1)">Go</a> {{ user.name }}
  <script>
    const token = "{{ token }}";
    const all = {{ items|tojson }};
    async function api(url) {
      return fetch(url);
    }

    function save(x) {
      return api('/save/' + x);
    }
    load();
  </script>
</body>
</html>
`;
test('web pages: the page is the front wall, and its buttons are doors', () => {
  const M = E.analyze(PAGE, 'html'); again(M); assert.equal(E.detect(PAGE), 'html'); assert.deepEqual(M.nodes.map(n => n.name), ['Front', 'style', 'api', 'save']); assert.deepEqual(doors(M, 'Front'), ['style', 'save', '?go', '?load']); assert.deepEqual(doors(M, 'save'), ['api']);
  assert.ok(wall(M, 'api').text.startsWith('async function api(url) {\n  return')); assert.equal(wall(M, 'style').lang, 'css'); const s = wall(M, 'save'); assert.equal(E.replaceNode(M, s.id, s.text.replace("'/save/'", "'/put/'")), PAGE.replace('/save/', '/put/'));
  const out = E.addFn(M, E.stub(M, M.nodes[0].refs.find(r => r.name === 'load'))); assert.ok(out.includes('    load();\n\n    function load() {\n      \n    }\n  </script>'), out); const made = wall(E.analyze(out, 'html'), 'load'); assert.ok(made.empty); assert.equal(made.text, 'function load() {\n  \n}');
  assert.equal(E.addFn(E.analyze('<body>\n  <p onclick="hi()">x</p>\n</body>\n', 'html'), 'function hi() {\n}'), '<body>\n  <p onclick="hi()">x</p>\n<script>\n  function hi() {\n  }\n</script>\n</body>\n');
  assert.deepEqual(doors(E.analyze('<script src="app.js"></script><p onclick="hi()">', 'html'), 'Front'), [], 'hi may well be in app.js');
});
test('names from other files and from the browser are not mixed up with yours', () => {
  const M = E.analyze('import sqlite3\nclass Hub:\n    async def connect(self, ws):\n        await ws.accept()\n\nhub = Hub()\n\ndef db():\n    return sqlite3.connect("a.db")\n\nasync def join(ws):\n    await hub.connect(ws)\n', 'py'); assert.deepEqual(doors(M, 'db'), []); assert.deepEqual(doors(M, 'join'), ['connect']);
  const J = E.analyze("import { post } from './api'\nclass Store { parse(x) { return 1 } }\nconst s = new Store()\nfunction go(el) { post(1); JSON.parse('1'); getComputedStyle(el); s.parse(2); return made(el) }\ngo()\n", 'js'); assert.deepEqual(doors(J, 'go'), ['parse', '?made']);
  const made = s => E.analyze(s, 'js').nodes[0].refs.map(r => r.name); assert.deepEqual(made('let a = describe(open(1))\n'), ['describe', 'open']); assert.deepEqual(made('document.title = "x"\nopen(1)\n$(2)\n'), []); assert.deepEqual(made("describe('it', () => { expect(made()) })\n"), ['made']);
});
test('shows the address of a web route', () => {
  const M = E.analyze('@app.post("/api/login")\ndef login(req):\n    return 1\n\n@app.route("/pay/<int:id>", methods=["GET", "POST"])\n@needs_user\ndef pay(id):\n    return 2\n\n@app.websocket("/ws")\nasync def live(ws):\n    pass\n\n@cache\ndef plain():\n    return 3\n', 'py'); assert.deepEqual(M.nodes.slice(1).map(n => n.route), ['POST /api/login', 'GET POST /pay/<int:id>', 'socket /ws', undefined]);
});
