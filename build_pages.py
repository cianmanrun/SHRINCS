"""Build the SatGlyph frontend for the GitHub Pages project site."""
import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "docs"
BASE = "/SHRINCS"
DATA = ROOT / "data"
OUT.mkdir(exist_ok=True)
shutil.copytree(ROOT / "site/assets", OUT / "assets", dirs_exist_ok=True)
css = OUT / "assets/fonts.css"
css.write_text(css.read_text("utf8").replace("url(/assets/fonts/", "url(fonts/"), "utf8")

(OUT / 'data').mkdir(exist_ok=True)
if (DATA / 'proofs').exists():
    shutil.copytree(DATA / 'proofs', OUT / 'data/proofs', dirs_exist_ok=True)
for name in ('config.json', 'launches.json'):
    shutil.copyfile(DATA / name, OUT / 'data' / name)

html = (ROOT / "site/index.html").read_text("utf8").replace("/assets/", BASE + "/assets/")
html = html.replace("location.pathname.replace", f"location.pathname.slice({len(BASE)}).replace")
html = html.replace("history.pushState({}, '', p)", f"history.pushState({{}}, '', '{BASE}' + p)")
launch_version = hashlib.sha256((DATA / "launches.json").read_bytes()).hexdigest()[:12]
start = html.index("const J = async")
end = html.index("\n", start)
html = html[:start] + """const J = async (u, o) => {
  const api = new URL(u, location.origin);
  const files = {'/api/launches':'launches', '/api/config':'config'};
  let file = files[api.pathname];
  if (api.pathname === '/api/coin') file = 'details/' + encodeURIComponent(api.searchParams.get('mint') || '');
  if (!file || o?.method === 'POST') return {status:503, error:'Unsupported operation.'};
  try {
    const version = file === 'launches' ? '?v=__LAUNCH_VERSION__' : '';
    const response = await fetch('/SHRINCS/data/' + file + '.json' + version);
    if (!response.ok) return {status:response.status};
    return {...await response.json(), status:response.status};
  } catch { return {status:0, error:'Snapshot could not be loaded.'}; }
};""".replace("__LAUNCH_VERSION__", launch_version) + html[end:]
routes = ['/', '/docs', '/launch']
for record in json.loads((DATA / 'launches.json').read_text('utf8'))['coins']:
    detail = DATA / 'details' / (record['mint'] + '.json')
    if record.get('network') != 'mainnet' or record.get('origin') != 'SatGlyph' or not record.get('launchTx') or not detail.exists() or json.loads(detail.read_text('utf8')).get('origin') != 'SatGlyph':
        raise ValueError('A launch requires attributed detail and a confirmation transaction.')
    (OUT / 'data/details').mkdir(exist_ok=True)
    shutil.copyfile(detail, OUT / 'data/details' / detail.name)
    routes.append('/coin/' + record['mint'])
for route in routes:
    page = OUT / route.strip("/") / "index.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text(html, "utf8")
(OUT / "404.html").write_text(html, "utf8")
(OUT / ".nojekyll").touch()
print(f"Built {len(routes)} SatGlyph pages")
