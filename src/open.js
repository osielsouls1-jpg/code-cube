'use strict';
/* Opens a link in whatever browser this device has: phone, Chromebook, Mac, Windows or Linux. */
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const TERMUX = '/data/data/com.termux/files/usr/bin/termux-open-url';
const has = cmd => (process.env.PATH || '').split(path.delimiter).some(d => { try { fs.accessSync(path.join(d, cmd), fs.constants.X_OK); return true; } catch { return false; } });
const there = f => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } };

function opener(env = process.env, platform = process.platform) {
  if (env.CODECUBE_BROWSER !== undefined) return env.CODECUBE_BROWSER ? [env.CODECUBE_BROWSER] : null;
  if (platform === 'win32') return ['cmd', '/c', 'start', '""'];
  if (platform === 'darwin') return env.SSH_CONNECTION ? null : ['open'];
  if (has('termux-open-url')) return ['termux-open-url'];
  if (there(TERMUX)) return [TERMUX];                          // Ubuntu or Debian running inside Termux
  if (env.SSH_CONNECTION || env.SSH_TTY) return null;          // the browser would open on the wrong machine
  if (has('wslview')) return ['wslview'];
  if (env.WSL_DISTRO_NAME && has('cmd.exe')) return ['cmd.exe', '/c', 'start', '""'];
  if (has('garcon-url-handler')) return ['garcon-url-handler']; // Chromebook
  if ((env.DISPLAY || env.WAYLAND_DISPLAY) && has('xdg-open')) return ['xdg-open'];
  return null;
}
/* resolves true if the opener started and didn't fail right away */
function open(url, how = opener()) {
  return new Promise(res => {
    if (!how) return res(false);
    const [cmd, ...pre] = how, win = /^cmd(\.exe)?$/.test(cmd); let done = false; const end = v => { if (!done) { done = true; res(v); } };
    try {
      const c = spawn(cmd, [...pre, win ? url.replace(/&/g, '^&') : url], { stdio: 'ignore', detached: !win, windowsHide: true, windowsVerbatimArguments: win });
      c.on('error', () => end(false)); c.on('exit', code => end(code === 0)); c.unref(); setTimeout(() => end(true), 2500).unref();
    } catch { end(false); }
  });
}
module.exports = { open, opener };
