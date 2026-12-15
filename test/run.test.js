'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os');
const E = require('../src/engine.js'), { run, python } = require('../src/run.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-run-')); test.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const go = async (name, src, opt) => { const f = path.join(dir, name); fs.writeFileSync(f, src); const M = E.addDoors(E.analyze(src, name.endsWith('.py') ? 'py' : 'js')), t = E.newTrace(src); let end; await run(M, f, d => { if (d.t) E.addEvents(t, d.t); else end = d; }, opt).done; return { M, t, end, out: t.prints.map(p => p.text), calls: t.calls.filter(Boolean).map(c => `${M.nodes[c.id].name}(${c.args})${c.err !== undefined ? '!' : '=' + c.ret}`), why: end.bad && !end.stop ? E.whyStopped(M, t, end.bad, end.line) : null }; };
const py = { skip: !python() && 'no Python here' };

test('JavaScript: calls, results and prints in order', async () => { const r = await go('pizza.js', fs.readFileSync(path.join(__dirname, '../examples/pizza.js'), 'utf8')); assert.equal(r.t.calls.length, 26); assert.equal(r.out.join('\n'), '2 x margherita\n1 x garlic bread\n3 x lemon soda\ntotal  $39.41'); assert.ok(r.end.ok); });
test('JavaScript: modules, require, timers and async', async () => {
  fs.writeFileSync(path.join(dir, 'help.mjs'), 'export const inc = n => n + 1\nexport default 5\n');
  let r = await go('m.mjs', "import five, { inc as up } from './help.mjs'\nimport * as os from 'node:os'\nexport const K = 2\nconst twice = n => n * K\nconsole.log(up(five), typeof os.cpus, import.meta.url.startsWith('file:'))\nconsole.log(await Promise.resolve(twice(4)))\nsetTimeout(() => console.log('late'), 30)\n"); assert.deepEqual(r.out, ['6 function true', '8', 'late']); assert.ok(r.end.ok);
  r = await go('c.cjs', "const path = require('path')\ntotal = 1\nfunction main() { return path.basename(__filename) }\nif (require.main === module) console.log(main())\n"); assert.deepEqual(r.out, ['c.cjs']); assert.deepEqual(r.calls, ['main()="c.cjs"']);
});
test('JavaScript: an error lands on the right wall and line', async () => { const r = await go('e.js', 'let x = 1\n\nfunction one() {\n  let v = null\n  return v.name\n}\none()\n'); assert.equal(r.M.nodes[r.why.id].name, 'one'); assert.equal(r.why.row, 2); const s = await go('s.js', 'let a = 1\nlet b = (\n}\n'); assert.equal(s.why.row, 2); const q = await go('q.js', 'function go() { process.exit(3) }\ngo()\n'); assert.match(q.end.bad, /3/); });
test('Python: classes, generators, caught errors, threads and async', py, async () => {
  const r = await go('a.py', 'import asyncio, threading\nclass Bot:\n    def __init__(self, cash):\n        self.cash = cash\n    def buy(self, n):\n        self.cash -= n\n        return self.cash\ndef gen(n):\n    for i in range(n):\n        yield i\ndef risky(x):\n    if x > 1:\n        raise ValueError("big")\n    return x\ndef safe(x):\n    try:\n        return risky(x)\n    except ValueError:\n        pass\nasync def wait(n):\n    await asyncio.sleep(0.01)\n    return risky(n)\nif __name__ == "__main__":\n    print(Bot(10).buy(3), list(gen(2)), safe(5))\n    t = threading.Thread(target=risky, args=(1,)); t.start(); t.join()\n    print(asyncio.run(wait(0)), end="")\n');
  assert.deepEqual(r.out, ['7 [0, 1] None', '0']); assert.deepEqual(r.calls, ['__init__(10)=None', 'buy(3)=7', 'gen(2)=None', 'safe(5)=None', 'risky(5)!', 'risky(1)=1', 'wait(0)=0', 'risky(0)=0']); assert.ok(r.end.ok);
});
test('Python: typos, errors and input() explain themselves', py, async () => { let r = await go('b.py', 'def a(:\n  pass\n'); assert.equal(r.why.row, 0); r = await go('c.py', 'def go():\n    return nope(1)\ngo()\n'); assert.equal(r.why.msg, 'Stopped at nope. Nobody has written it yet.'); assert.equal(r.M.nodes[r.why.id].name, 'go'); assert.equal(r.why.row, 1); r = await go('d.py', 'x = input("name? ")\n'); assert.match(r.why.msg, /typed input/); });
test('an endless program is stopped, by the clock or by hand', async () => {
  const r = await go('l.js', 'function tick(i) { return i }\nlet i = 0\nsetInterval(() => console.log(tick(i++)), 20)\n', { limit: 1500 }); assert.match(r.end.bad, /Stopped after/); assert.ok(r.out.length > 3);
  const f = path.join(dir, 'h.js'); fs.writeFileSync(f, 'while (true) { }\n'); let end; const j = run(E.analyze('while (true) { }\n', 'js'), f, d => { if (!d.t) end = d; }); setTimeout(() => j.stop(), 400); await j.done; assert.equal(end.bad, 'You stopped it.');
});
