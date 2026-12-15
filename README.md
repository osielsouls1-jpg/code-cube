# Code Cube

[![Tests](https://github.com/osielsouls1-jpg/code-cube/actions/workflows/test.yml/badge.svg)](https://github.com/osielsouls1-jpg/code-cube/actions/workflows/test.yml)

See a code file as a cube. The front wall shows the big steps. Every colored name is a door, and the code it stands for is on the wall behind it. Go in only as far as you need to.

<p align="center"><img src="docs/cube.gif" width="288" alt="A cube made of code turns to face you, then the view flies in through one function after another, then blue light shows each call as the program runs"></p>

It reads JavaScript, React, TypeScript, Python and web pages. It works in the browser and right in the terminal, on a phone, a Chromebook, Linux, Mac or Windows.

![The same cube in a terminal: the front wall, the wall behind it, and a map lighting up while the program runs](docs/terminal.png)

## Try it without installing

Download `codecube.html` from the [latest release](https://github.com/osielsouls1-jpg/code-cube/releases/latest) and open it in any browser.

## Install

You need Node 18 or newer.

**Android phone, in Termux**

```
pkg install nodejs
```

```
npm install -g https://github.com/osielsouls1-jpg/code-cube/tarball/main
```

**Chromebook, Linux, Mac or Windows**

```
npm install -g https://github.com/osielsouls1-jpg/code-cube/tarball/main
```

If that ends with `EACCES`, install it just for yourself, then open a new terminal:

```
npm install -g --prefix ~/.local https://github.com/osielsouls1-jpg/code-cube/tarball/main
```

Or use it once without installing:

```
npx https://github.com/osielsouls1-jpg/code-cube/tarball/main app.py
```

Run the install line again any time to update.

**Just one file:** the [latest release](https://github.com/osielsouls1-jpg/code-cube/releases/latest) also has `codecube.js`, the whole program in a single file. Run it with `node codecube.js app.py`.

## Use it

Go to your project's folder and open all of it in the browser:

```
codecube .
```

Or start with one file:

```
codecube app.py
```

Add `-t` to stay in the terminal:

```
codecube . -t
```

With no file name it opens a practice file you can change freely. `codecube --help` shows the rest.

| To do this | In the browser | In the terminal |
| --- | --- | --- |
| Go in | Swipe up, scroll, or tap a name | `→`, swipe up, or tap a name |
| Come out | Swipe down or scroll back | `←` or swipe down |
| Pick another name | Tap it | `↑` `↓` |
| See every wall | Swipe sideways to turn the cube | `m` for the map |
| Change the code | Edit | `e` opens your own editor |
| Run it | Run | `r` |
| Find a name | `/`, or File | `/` |
| Switch to another file | File | `f` |
| Undo | File, then Undo last change | `u` |

**Write from the front.** Call something that doesn't exist yet, like `sendText(order)`. The name becomes a door. Walk through it and write that wall.

## What becomes a wall

| In | On the front wall | Behind it |
| --- | --- | --- |
| Python, JavaScript, TypeScript | The code that starts things off | Every function and class, and the functions inside them |
| React | Imports and constants | Each component. `<Card />` is a door to `Card`, and its handlers stand behind it |
| Web pages | The page itself | The functions in its scripts. `onclick="save()"` is a door to `save`. The styles get a wall too |
| FastAPI and Flask | The setup | Every route, listed with its address, like `POST /login` |

## What it does to your files

- **Saving.** Each change you finish goes into your real file. Only the wall you changed is different, and line endings stay the way they were.
- **Other editors.** Keep yours open. When the file changes, the cube follows. If the file changed while you were typing, your wall goes into the newest version, and a version it hasn't seen is never overwritten.
- **Backups.** Every version that gets replaced is kept in `~/.codecube/backups`, the newest 30 for each file.
- **Running.** Run asks first, because it runs your program for real, the same as typing it yourself. The one exception is plain JavaScript in the browser view. That runs in a sealed test area with no files and no internet, so it doesn't need to ask.
- **Privacy.** The browser view runs on your own device. Other devices can't reach it, the link holds a secret that changes every time, and the page can only open the code files in the folder you started it in. Nothing is sent anywhere.

## Over SSH

`codecube app.py` notices SSH and stays in the terminal. If you want the browser view of a file on a server, connect with a tunnel:

```
ssh -L 2823:localhost:2823 you@server
```

Then start it there and open the link it prints on your own machine:

```
codecube app.py -b
```

## Limits

- It shows one file at a time, up to 2 MB. Names that come from another file are not doors yet.
- Run works for plain JavaScript and Python. Web pages, React and TypeScript open and save, but you run those the way you always do.
- Run remembers the first 3,000 calls and stops a program after 60 seconds. Plain JavaScript in the browser view gets 4 seconds.
- Typed input (`input()` in Python) doesn't work in Run.

## For scripts and AI agents

This prints the walls of one file as plain text, so a tool can see how it fits together:

```
codecube app.py --map
```

## Working on Code Cube

There is nothing to build and nothing else to install. `npm test` runs the tests and `npm run build` makes the two downloads in `dist/`.

- `src/engine.js` turns a file into walls, and puts changes back
- `src/term.js` and `src/screen.js` are the terminal view
- `web/` is the browser view, and `src/server.js` connects it to your file
- `src/run.js`, `src/runner.js` and `src/trace.py` run programs and listen to their calls
- `src/files.js` does the careful reading and saving

## License

[PolyForm Shield 1.0.0](LICENSE.md). Use it, change it and share it for free, for anything except a product that competes with it. The fonts have [their own license](THIRD-PARTY.md).
