"""Build the archived frontend for the SHRINCS GitHub Pages project site."""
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

types = json.loads((DATA / "image-types.json").read_text("utf8"))
extensions = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "image/avif": "avif"}
for mint, mime in types.items():
    target = OUT / "data/images" / (mint + "." + extensions[mime])
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(DATA / "images" / mint, target)

def static_urls(value):
    if isinstance(value, list):
        return [static_urls(item) for item in value]
    if isinstance(value, dict):
        return {key: static_urls(item) for key, item in value.items()}
    if isinstance(value, str) and value.startswith("/api/img/"):
        mint = value.split("/")[-1]
        return f"{BASE}/data/images/{mint}.{extensions[types[mint]]}"
    if isinstance(value, str) and value.startswith("/api/meta/"):
        return BASE + value.replace("/api/meta/", "/data/metadata/") + ".json"
    return value

for source in DATA.rglob("*.json"):
    dest = OUT / "data" / source.relative_to(DATA)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(static_urls(json.loads(source.read_text("utf8")))), "utf8")

html = (ROOT / "site/index.html").read_text("utf8").replace("/assets/", BASE + "/assets/")
html = html.replace("location.pathname.replace", f"location.pathname.slice({len(BASE)}).replace")
html = html.replace("history.pushState({}, '', p)", f"history.pushState({{}}, '', '{BASE}' + p)")
start = html.index("const J = async")
end = html.index("\n", start)
html = html[:start] + """const J = async (u, o) => {
  const api = new URL(u, location.origin);
  const files = {'/api/config':'config', '/api/coins':'coins', '/api/stats':'stats'};
  let file = files[api.pathname];
  if (api.pathname === '/api/coin') file = 'details/' + encodeURIComponent(api.searchParams.get('mint') || '');
  if (!file || o?.method === 'POST') return {status:503, error:'This archive is read-only.'};
  try {
    const response = await fetch('/SHRINCS/data/' + file + '.json');
    if (!response.ok) return {status:response.status};
    return {...await response.json(), status:response.status};
  } catch { return {status:0, error:'Snapshot could not be loaded.'}; }
};""" + html[end:]
for name in ("signIn", "restore", "runLaunch"):
    start = html.index(f"async function {name}(")
    end = html.index("\n}", start) + 2
    body = "" if name == "restore" else "toast('This archive is read-only.');"
    html = html[:start] + f"async function {name}(){{{body}}}" + html[end:]
routes = json.loads((ROOT / "snapshot.json").read_text("utf8"))["pages"]
for route in routes:
    page = OUT / route.strip("/") / "index.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text(html, "utf8")
(OUT / ".nojekyll").touch()
print(f"Built {len(routes)} archived pages")
