# Runs one Python file and reports every call in it. Started by Code Cube, with the file's own folder as home.
import sys, os, json, threading, time, types


def main():
    mark, path = sys.argv[1], os.path.abspath(sys.argv[2])
    raw = os.dup(1)
    lock, queue, sent = threading.RLock(), [], [0.0]
    here, count, limit = threading.local(), [0], 3000
    real = os.path.realpath(path)

    def send(obj):
        data = (mark + json.dumps(obj, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii")
        while data:
            data = data[os.write(raw, data):]

    def flush():
        with lock:
            if queue:
                batch = queue[:]
                del queue[:]
                send({"t": batch})
            sent[0] = time.monotonic()

    def event(e):
        with lock:
            queue.append(e)
            if len(queue) > 120 or time.monotonic() - sent[0] > 0.15:
                flush()

    def stack():
        s = getattr(here, "s", None)
        if s is None:
            s = here.s = [-1]
        return s

    def show(v, deep=0):
        try:
            if v is None or isinstance(v, (bool, int)):
                s = str(v)
                return s if len(s) < 30 else s[:28] + "…"
            if isinstance(v, float):
                return str(round(v, 4))
            if isinstance(v, (str, bytes)):
                s = repr(v[:40])
                return s[:32] + "…" + s[0 if s[0] in "'\"" else 1] if len(s) > 34 or len(v) > 40 else s
            if isinstance(v, (list, tuple, set, frozenset)):
                if deep > 1 or len(v) > 4:
                    return "%d items" % len(v)
                a, b = {list: "[]", tuple: "()"}.get(type(v), "{}")
                return a + ", ".join(show(x, deep + 1) for x in v) + b
            if isinstance(v, dict):
                if deep > 1:
                    return "{…}"
                some = list(v.items())[:4]
                s = ", ".join("%s: %s" % (k if isinstance(k, str) else show(k, 2), show(x, deep + 1)) for k, x in some)
                return "{" + s + (", …" if len(v) > 4 else "") + "}"
            if isinstance(v, type) or callable(v) and hasattr(v, "__name__"):
                return v.__name__ + ("" if isinstance(v, type) else "()")
            name = type(v).__name__
            shape = getattr(v, "shape", None)
            if isinstance(shape, tuple):
                return "%s %s" % (name, "x".join(map(str, shape)))
            if isinstance(v, BaseException):
                return "%s: %s" % (name, v)
            fields = getattr(v, "__dict__", None)
            if fields and deep < 2:
                return name + "(" + ", ".join("%s=%s" % (k, show(x, deep + 1)) for k, x in list(fields.items())[:3]) + (", …" if len(fields) > 3 else "") + ")"
            return name
        except Exception:
            return "?"

    def cut(s):
        return s if len(s) <= 90 else s[:88] + "…"

    asleep = {}   # generators and async functions that are waiting for their next turn

    def paused(frame):
        code = frame.f_code
        if not code.co_flags & 0x2A0:
            return False
        try:
            import dis
            return dis.opname[code.co_code[frame.f_lasti]] in ("YIELD_VALUE", "YIELD_FROM", "SEND", "RESUME")
        except Exception:
            return False

    def tracer(frame, what, arg):
        code = frame.f_code
        # only real functions from this file: no lambdas, no class bodies, nothing from libraries
        if what != "call" or code.co_filename != path or code.co_name[0] == "<" or not code.co_flags & 2:
            return None
        s = stack()
        again = asleep.pop(id(frame), None)
        if again is None:
            with lock:
                k = count[0]
                count[0] += 1
            if k >= limit:
                return None
            if k < limit:
                names = code.co_varnames[:code.co_argcount + code.co_kwonlyargcount]
                args = ", ".join(show(frame.f_locals.get(n)) for n in names if n not in ("self", "cls"))
                event([0, k, code.co_firstlineno, s[-1] if s[-1] < limit else -1, cut(args)])
        else:
            k = again
        s.append(k)
        broke = [None]
        frame.f_trace_lines = False

        def local(frame, what, arg):
            if what == "exception":
                broke[0] = arg
                frame.f_trace_lines = True   # one more line here means the error was caught
            elif what == "line":
                broke[0] = None
                frame.f_trace_lines = False
            elif what == "return":
                if s and s[-1] == k:
                    s.pop()
                if paused(frame):
                    asleep[id(frame)] = k
                elif k < limit:
                    if arg is None and broke[0] is not None and broke[0][0] is not StopIteration:
                        event([2, k, cut("%s" % (broke[0][1],))])
                    else:
                        event([1, k, cut(show(arg))])
            return local

        return local

    class Out:
        """Stands in for sys.stdout so prints arrive in order with the calls."""
        encoding, errors, closed, newlines = "utf-8", "replace", False, None

        def __init__(self, fd):
            self.fd, self.part = fd, ""

        def write(self, s):
            if not isinstance(s, str):
                raise TypeError("write() argument must be str, not " + type(s).__name__)
            with lock:
                self.part += s
                lines = self.part.split("\n")
                self.part = lines.pop()
                for line in lines:
                    self.say(line)
            return len(s)

        def say(self, line):
            p = stack()[-1]
            event([3, p if p < limit else -1, line.rsplit("\r", 1)[-1][:2000]])

        def writelines(self, lines):
            for x in lines:
                self.write(x)

        def flush(self):
            pass

        def end(self):
            if self.part:
                self.say(self.part)
                self.part = ""

        def isatty(self):
            return False

        def fileno(self):
            return self.fd

        def readable(self):
            return False

        def writable(self):
            return True

        def seekable(self):
            return False

        @property
        def buffer(self):
            me = self

            class Bytes:
                def write(self, b):
                    me.write(bytes(b).decode("utf-8", "replace"))
                    return len(b)

                def flush(self):
                    pass

            return Bytes()

    sys.argv = [path] + sys.argv[3:]
    sys.path[0] = os.path.dirname(real)
    out, err = Out(1), Out(2)
    sys.stdout, sys.stderr = out, err
    sys.__stdout__, sys.__stderr__ = out, err
    bad = None
    mod = types.ModuleType("__main__")
    mod.__file__ = path
    mod.__builtins__ = __builtins__
    sys.modules["__main__"] = mod

    def explain(kind, value, tb):
        line = 0
        while tb is not None:
            if tb.tb_frame.f_code.co_filename == path:
                line = tb.tb_lineno
            tb = tb.tb_next
        if issubclass(kind, SyntaxError) and value.filename == path:
            line, value = value.lineno or 0, value.msg
        return {"bad": "%s: %s" % (kind.__name__, value), "line": line}

    try:
        with open(path, "rb") as f:
            code = compile(f.read(), path, "exec", dont_inherit=True)
        threading.settrace(tracer)
        sys.settrace(tracer)
        exec(code, mod.__dict__)
    except SystemExit as e:
        sys.settrace(None)
        if e.code not in (None, 0):
            bad = {"bad": "The program ended itself with: %s" % (e.code,), "line": 0}
    except KeyboardInterrupt:
        sys.settrace(None)
    except BaseException as e:
        sys.settrace(None)
        bad = explain(type(e), e, e.__traceback__)
    sys.settrace(None)
    for t in threading.enumerate():
        if t is not threading.current_thread() and not t.daemon:
            t.join()
    out.end()
    err.end()
    flush()
    end = bad or {"ok": 1}
    end["calls"] = count[0]
    send(end)
    sys.stdout = sys.stderr = open(os.devnull, "w")
    os._exit(1 if bad else 0)


main()
