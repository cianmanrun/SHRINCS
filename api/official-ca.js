const bs58 = require('bs58').default;

const repo = 'cianmanrun/SHRINCS';
const refsUrl = 'https://github.com/' + repo + '.git/info/refs?service=git-upload-pack';
let lastRead;

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }

  try {
    // Git's ref advertisement is revalidated by GitHub. Read the JSON at the
    // resulting immutable commit so a cached branch URL cannot delay an edit.
    const refs = await fetch(refsUrl, {
      headers: {'Git-Protocol':'version=0', 'Cache-Control':'no-cache'},
      signal: AbortSignal.timeout(4000)
    });
    if (!refs.ok) throw Error('Branch lookup failed');
    const match = (await refs.text()).match(/([a-f0-9]{40}) refs\/heads\/live-ca(?:\n|\0)/);
    if (!match) throw Error('Live branch missing');
    const revision = match[1];
    let entry = lastRead;
    if (entry?.revision !== revision) {
      const url = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/official-ca.json';
      const file = await fetch(url, {signal:AbortSignal.timeout(4000)});
      if (!file.ok) throw Error('Config unavailable');
      const {ca} = await file.json();
      if (typeof ca !== 'string' || (ca !== '' && (ca.length > 44 || bs58.decode(ca).length !== 32))) throw Error('Invalid CA');
      entry = {ca, revision};
      lastRead = entry;
    }
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=1');
    return req.method === 'HEAD' ? res.status(200).end() : res.json(entry);
  } catch {
    return res.status(503).json({error:'Live contract address temporarily unavailable.'});
  }
};
