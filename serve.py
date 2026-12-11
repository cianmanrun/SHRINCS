"""Serve the SatGlyph frontend and public API responses on loopback only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, unquote
import argparse, json, mimetypes, webbrowser, threading

ROOT=Path(__file__).resolve().parent
SITE=ROOT/'site'
DATA=ROOT/'data'
def confirmed():
    coins=json.loads((DATA/'launches.json').read_text('utf8'))['coins']
    return {c['mint'] for c in coins if c.get('origin')=='SatGlyph' and c.get('launchTx')}

class LocalSite(BaseHTTPRequestHandler):
    def output(self,status,body,mime):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        if self.command!='HEAD':
            try:self.wfile.write(body)
            except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
    def error_json(self,status,text):
        self.output(status,json.dumps({'error':text}).encode(),'application/json; charset=utf-8')
    def file(self,path,mime=None):
        if not path.is_file():return self.error_json(404,'File not present in this snapshot.')
        self.output(200,path.read_bytes(),mime or mimetypes.guess_type(path.name)[0] or 'application/octet-stream')
    def do_GET(self):
        u=urlsplit(self.path)
        path=unquote(u.path).rstrip('/') or '/'
        if path in ('/api/config','/api/launches'):
            return self.file(DATA/(path.split('/')[-1]+'.json'))
        if path=='/api/coin':
            mint=parse_qs(u.query).get('mint',[''])[0]
            if mint in confirmed():return self.file(DATA/'details'/(mint+'.json'))
            return self.error_json(404,'Unknown mint.')
        if path.startswith('/data/') and path.endswith('.json'):
            f=(DATA/path.removeprefix('/data/')).resolve()
            if DATA not in f.parents:return self.error_json(404,'Unknown record.')
            return self.file(f,'application/json; charset=utf-8')
        if path.startswith('/assets/'):
            f=(SITE/path.lstrip('/')).resolve()
            if (SITE/'assets') not in f.parents:return self.error_json(404,'Unknown asset.')
            return self.file(f)
        if path=='/favicon.ico':return self.file(SITE/'assets/favicon.png','image/png')
        if path not in ('/','/docs','/launch') and not (path.startswith('/coin/') and path[6:] in confirmed()):return self.error_json(404,'Unknown page.')
        return self.file(SITE/'index.html','text/html; charset=utf-8')
    do_HEAD=do_GET
    def do_POST(self):
        self.close_connection=True
        self.error_json(503,'The local archive is read-only. Signing in and submitting a launch require the original online service.')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8724)
    parser.add_argument('--open',action='store_true')
    args=parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',args.port),LocalSite) as server:
        url='http://127.0.0.1:'+str(server.server_port)+'/'
        print(url,flush=True)
        if args.open:threading.Timer(.4,webbrowser.open,args=(url,)).start()
        server.serve_forever()

