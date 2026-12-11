"""Relay an already signed SatGlyph plan only to the public SHRINCSnet signet."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import threading
import time

import requests

API = 'https://mempool.shrincsnet.com/api'
CHECKPOINT = '000001723d91eb85aab7bf877ed5c62ac000e4791376fb55f299ded4b5c865b2'
lock = threading.Lock()
last = 0.0
local = threading.local()

def api(path, raw=None, missing=False):
    global last
    if not hasattr(local,'session'):
        local.session=requests.Session()
    for attempt in range(6):
        with lock:
            time.sleep(max(0,.15-(time.monotonic()-last)))
            last=time.monotonic()
        try:
            r=local.session.request('GET' if raw is None else 'POST',API+path,data=raw,headers=({'Content-Type':'text/plain'} if raw else {}),timeout=(8,25))
            if missing and r.status_code==404:return None
            if r.status_code in (429,500,502,503,504):
                time.sleep(max(2**attempt,int(r.headers.get('Retry-After','0') or 0)));continue
            return r
        except requests.RequestException:
            if attempt==5:raise
            time.sleep(2**attempt)
    raise RuntimeError('SHRINCSnet service temporarily unavailable')

def value(path):
    r=api(path);r.raise_for_status();return r.text.strip()

def status(txid):
    r=api('/tx/'+txid+'/status',missing=True)
    if r is None:return {}
    r.raise_for_status();return r.json()

def send(item):
    r=api('/tx',item['raw'])
    if r.ok and r.text.strip()==item['id']:return
    if status(item['id']):return
    raise RuntimeError('Relay rejected '+item['id']+': '+r.text[:220])

def relay(work, split_only=False):
    if value('/block-height/1')!=CHECKPOINT:raise RuntimeError('Wrong signet checkpoint')
    head=json.loads((work/'split.json').read_text())
    state=status(head['id'])
    if not state:send(head)
    print('Funding split',head['id'],flush=True)
    if split_only:return
    while not status(head['id']).get('confirmed'):time.sleep(15)
    manifest=json.loads((work/'manifest.json').read_text())
    if manifest['split']!=head['id']:raise ValueError('Split mismatch')
    rows=[json.loads((work/f'row-{i:02}.json').read_text())['items'] for i in range(21)]
    if [[t['id'] for t in row] for row in rows]!=manifest['rows']:raise ValueError('Row manifest mismatch')
    def pending(row):
        # A known child implies that each preceding input was accepted.
        if status(row[-1]['id']):return []
        if not status(row[0]['id']):return row
        lo,hi=0,len(row)-1
        while hi-lo>1:
            mid=(lo+hi)//2
            if status(row[mid]['id']):lo=mid
            else:hi=mid
        return row[hi:]
    with ThreadPoolExecutor(max_workers=5) as pool:remaining=list(pool.map(pending,rows))
    if not any(remaining):return
    if all(len(row)==22 for row in remaining):
        tip=value('/blocks/tip/hash')
        print('Waiting for the next signet block before relaying rows.',flush=True)
        while value('/blocks/tip/hash')==tip:time.sleep(5)
    def submit(row):
        for item in row:send(item)
    with ThreadPoolExecutor(max_workers=7) as pool:list(pool.map(submit,remaining))
    print('All 462 painting transactions accepted.',flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('work',type=Path);p.add_argument('--split-only',action='store_true')
    args=p.parse_args();relay(args.work,args.split_only)
