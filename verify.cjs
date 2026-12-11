// Recalculate the artwork fingerprint of an exported SatGlyph studio plan.
const fs = require('node:fs');
const crypto = require('node:crypto');
if (!process.argv[2]) {console.error('Usage: node verify.cjs plan.json'); process.exit(2);}
const {artwork, sha256} = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const digest = crypto.createHash('sha256').update(JSON.stringify(artwork)).digest('hex');
const valid = artwork?.version === 'satglyph-1' && artwork.width === 21 && artwork.height === 21 &&
  /^[0-9a-i]{441}$/.test(artwork.pixels) && digest === sha256;
console.log(valid ? 'Artwork fingerprint matches.' : 'Artwork verification failed.');
process.exitCode = valid ? 0 : 1;
