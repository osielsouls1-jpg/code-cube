'use strict';
/* Where the program's own files come from: the folder it was installed in, or itself when it is the one-file version. */
const fs = require('fs'), path = require('path');
const packed = null;
exports.read = f => packed ? Buffer.from(packed[f], 'base64') : fs.readFileSync(path.join(__dirname, '..', f));
exports.text = f => exports.read(f).toString('utf8');
