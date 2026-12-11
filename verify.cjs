// Run with Node.js, including offline: node verify.cjs [reference.json]
const fs = require('node:fs');
const verify = require('./site/assets/verify.js');
const renderer = require('./site/assets/blockart.js');
const file = process.argv[2] || require.resolve('./site/assets/block-811.json');
const result = verify(JSON.parse(fs.readFileSync(file, 'utf8')), renderer);
console.log(result.matches + '/441 pixel colours, ' + result.links + '/420 row links');
process.exitCode = result.matches === 441 && result.links === 420 ? 0 : 1;
