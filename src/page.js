'use strict';
/* Puts the web version together into one page with nothing to load from outside. */
const assets = require('./assets.js'), read = assets.text;
const font = f => assets.read('web/fonts/' + f).toString('base64');

function page({ local = false } = {}) {
  const face = [['Iosevka', '400', 'iosevka-400'], ['Iosevka', '600', 'iosevka-600'], ['Geologica', '100 900', 'geologica']]
    .map(([n, w, f]) => `@font-face{font-family:${n};font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${font(f + '.woff2')}) format('woff2')}`).join('\n');
  let engine = read('src/engine.js'); engine = engine.slice(0, engine.lastIndexOf("if (typeof module !== 'undefined')"));
  const app = read('web/app.js').replace("/*PIZZA*/''", () => JSON.stringify(read('examples/pizza.js')));
  const js = [engine, local ? read('web/host.js') : 'const host = null;', app].join('\n').replace(/<\/script/g, '<\\/script');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Code cube</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath fill='%234a0a33' d='M13 3h17v17H13z'/%3E%3Cpath fill='%23c22d16' d='M10 6h17v17H10z'/%3E%3Cpath fill='%23ff9d3b' d='M7 9h17v17H7z'/%3E%3Cpath fill='%23fff' stroke='%231e0a16' d='M3.5 12.5h17v17h-17z'/%3E%3C/svg%3E">
<style>
${face}
${read('web/style.css')}</style></head><body>
${read('web/body.html')}<script>{
${js}
}</script></body></html>
`;
}
module.exports = { page };
