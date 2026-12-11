"""Process verified SatGlyph mainnet launches on the experimental SHRINCSnet signet."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import requests
from paint import prepare, save, wallet, encode_segwit_address
from relay import api, status, value, relay, CHECKPOINT
from verify import verify

DATA = Path('data')
PROOFS = DATA/'proofs'
API = 'https://satglyph-launch.vercel.app/api/mainnet'
FINAL = {'verified','multiple-blocks'}

def read(path):
    return json.loads(path.read_text(encoding='utf8'))

def commit(message):
    if os.environ.get('GITHUB_ACTIONS') != 'true':
        return
    subprocess.run([sys.executable,'build_pages.py'],check=True)
    subprocess.run(['git','add','--','data','docs'],check=True)
    if subprocess.run(['git','diff','--cached','--quiet']).returncode:
        subprocess.run(['git','commit','-m',message],check=True)
        for attempt in range(3):
            if subprocess.run(['git','push','origin','HEAD:main']).returncode==0:
                break
            if attempt==2:
                raise RuntimeError('Could not publish the verified painting record')
            subprocess.run(['git','fetch','origin','main'],check=True)
            # Frontend releases can advance main while signatures are being checked.
            # Resolve generated pages by rebuilding from the merged source and data.
            merge=subprocess.run(['git','merge','--no-commit','--no-ff','FETCH_HEAD'])
            conflicts=subprocess.check_output(['git','diff','--name-only','--diff-filter=U'],text=True).splitlines()
            if merge.returncode and (not conflicts or any(not path.startswith('docs/') for path in conflicts)):
                raise RuntimeError('Concurrent source or receipt edits require a fresh checkout')
            if subprocess.run(['git','rev-parse','-q','--verify','MERGE_HEAD'],stdout=subprocess.DEVNULL).returncode==0:
                subprocess.run([sys.executable,'build_pages.py'],check=True)
                subprocess.run(['git','add','--','docs'],check=True)
                subprocess.run(['git','commit','--no-edit'],check=True)
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'],'a',encoding='utf8') as out:
                print('updated=true',file=out)

def discover():
    board = read(DATA/'launches.json')
    known = {c['mint']:c for c in board['coins']}
    args = {'op':'launches'}
    while True:
        response=requests.get(API,params=args,timeout=45)
        response.raise_for_status()
        page=response.json()
        for coin in page['coins']:
            mint=coin['mint']
            if coin.get('origin')!='SatGlyph' or coin.get('network')!='mainnet' or not re.fullmatch('[1-9A-HJ-NP-Za-km-z]{32,44}',mint) or not re.fullmatch('[0-9a-i]{441}',coin['pixels']):
                raise ValueError('Unexpected mainnet issuance record')
            if mint not in known:
                known[mint]=coin
                save(DATA/'details'/(mint+'.json'),coin)
        if not page.get('next'):break
        args['before']=page['next']
    if len(known)!=len(board['coins']):
        board['coins']=sorted(known.values(),key=lambda c:c['createdAt'],reverse=True)
        save(DATA/'launches.json',board)
        commit('Index finalized SatGlyph mainnet launches')
    return sorted(known.values(),key=lambda c:c['createdAt'])

def initial(coin):
    text='\n'.join(['SatGlyph/paint/v1',coin['mint'],coin['launchTx'],coin['pixels']])
    return dict(version=1,network='shrincsnet-signet',mint=coin['mint'],launchTx=coin['launchTx'],
                queuedAt=coin['createdAt'],commitment=hashlib.sha256(text.encode()).hexdigest(),stage='queued',confirmed=0,blocks=[])

def checked_at():
    return int(datetime.now(timezone.utc).timestamp())

def funding_status(receipt,path,address,utxos,reason):
    receipt.update(stage='waiting',checkedAt=checked_at(),fundingReason=reason)
    receipt.pop('funding',None)
    save(path,receipt)
    largest=max((u['value'] for u in utxos),default=0)
    note=f"SHRINCSnet painter needs signet funds. Largest confirmed input: {largest} signet sats. Operator address: {address}."
    print('::warning title=Painting funds needed::'+note,flush=True)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a',encoding='utf8') as out:
            print(note,file=out)
    commit('Update signet funding check')

def process(coin, receipt, path):
    work=Path('signet/work')/coin['mint']
    if receipt.get('rows') and status(receipt['split']).get('confirmed'):
        result=verify(coin,receipt)
        receipt.update(result,checkedAt=checked_at())
        save(path,receipt)
        commit('Refresh confirmed SHRINCSnet painting proof')
        if result['stage'] in FINAL:return
        if not receipt.get('funding'):return
        # Known row tails imply the explorer has accepted each prefix. An interrupted
        # relay rebuilds only when at least one row is missing from the network.
        if all(status(row[-1]) for row in receipt['rows']):return
    address=encode_segwit_address('tb',2,wallet('satglyph-painter-v1')[1].merkle_root)
    if 'funding' not in receipt:
        r=api('/address/'+address+'/utxo');r.raise_for_status()
        utxos=sorted((u for u in r.json() if u['status']['confirmed']),key=lambda u:u['value'],reverse=True)
        if not utxos:
            funding_status(receipt,path,address,utxos,'no-confirmed-input');return
        u=utxos[0]
        receipt['funding']={'txid':u['txid'],'index':u['vout']}
        receipt.update(stage='reserved',checkedAt=checked_at())
        receipt.pop('fundingReason',None)
        save(path,receipt);commit('Reserve a signet input before signing')
    source=receipt['funding']
    tx=json.loads(value('/tx/'+source['txid']))
    tx['selected']=source['index']
    try:
        prepare(coin,tx,work,max(1,min(4,os.cpu_count() or 1)))
    except ValueError as e:
        if str(e)!='More signet test funds needed for the row budgets':raise
        funding_status(receipt,path,address,[{'value':tx['vout'][source['index']]['value']}],'input-too-small')
        return
    manifest=read(work/'manifest.json')
    if receipt.get('rows') and receipt['rows']!=manifest['rows']:raise ValueError('Reserved plan changed')
    receipt.update(manifest);receipt['stage']='signed'
    save(path,receipt);commit('Publish signed SHRINCSnet transaction manifest')
    relay(work)
    receipt['stage']='broadcast'
    save(path,receipt);commit('Record accepted painting transactions')
    receipt.update(verify(coin,receipt),checkedAt=checked_at())
    save(path,receipt);commit('Verify painting against confirmed blocks')

def run():
    if value('/block-height/1')!=CHECKPOINT:raise ValueError('Unexpected signet')
    PROOFS.mkdir(exist_ok=True)
    (DATA/'details').mkdir(exist_ok=True)
    coins=discover()
    jobs=[]
    for entry in coins:
        coin=read(DATA/'details'/(entry['mint']+'.json'))
        path=PROOFS/(coin['mint']+'.json')
        rec=read(path) if path.exists() else initial(coin)
        if rec['stage'] in FINAL and all(value('/block-height/'+str(b['height']))==b['hash'] for b in rec['blocks']):continue
        if not path.exists():save(path,rec)
        jobs.append((coin,rec,path))
    if jobs:
        commit('Queue finalized launches for signet painting')
        # A reserved input belongs to its original painting, including during backoff.
        reserved=[job for job in jobs if job[1].get('funding')]
        eligible=[job for job in (reserved or jobs) if job[1].get('recovery',{}).get('retryAfter',0)<=checked_at()]
        if not eligible:return
        coin,rec,path=min(eligible,key=lambda job:(job[1].get('checkedAt',0),job[0]['createdAt']))
        attempts=rec.get('recovery',{}).get('attempts',0)
        rec.pop('recovery',None)
        try:
            process(coin,rec,path)
        except (requests.RequestException,RuntimeError) as exc:
            transient=isinstance(exc,(requests.Timeout,requests.ConnectionError)) or str(exc)=='SHRINCSnet service temporarily unavailable'
            if isinstance(exc,requests.HTTPError) and exc.response is not None:
                transient=exc.response.status_code in (429,500,502,503,504)
            if not transient:raise
            # Restore the newest signed checkpoint; a retry keeps the same outpoint and manifest.
            rec=read(path)
            now=checked_at()
            rec.update(checkedAt=now,recovery={'attempts':attempts+1,'retryAfter':now+min(3600,300*2**min(attempts,4))})
            save(path,rec);commit('Schedule painting retry after temporary network failure')
            print('::warning title=Painting retry scheduled::SHRINCSnet could not be reached; checkpoint retained.')
        else:
            persisted=read(path)
            if 'recovery' in persisted:
                persisted.pop('recovery');save(path,persisted);commit('Clear recovered painting retry')
    else:print('All indexed paintings are confirmed.')

if __name__=='__main__':run()
