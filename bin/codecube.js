#!/usr/bin/env node
'use strict';
/* Old syntax on purpose: an old Node should get a clear message instead of a crash. */
var need = 18, have = parseInt(process.versions.node, 10);
if (have < need) {
  console.error('Code Cube needs Node ' + need + ' or newer. This is Node ' + process.versions.node + '.');
  console.error('Get a newer one from https://nodejs.org or your package manager.');
  process.exit(1);
}
require('../src/cli.js').main(process.argv.slice(2));
