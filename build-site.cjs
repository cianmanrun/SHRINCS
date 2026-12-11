const fs = require('node:fs');
fs.cpSync('site/assets', 'public/assets', {recursive:true});
fs.cpSync('data','public/data',{recursive:true});
fs.copyFileSync('data/config.json', 'public/config.json');
const html = fs.readFileSync('site/index.html','utf8').replace("J('/api/config')", "J('/config.json')");
fs.writeFileSync('public/index.html', html);

require('./build-explorer.cjs')('public');
