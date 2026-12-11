"""Build an immutable testnet-only row plan from a finalized SatGlyph mint."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import subprocess

from test_framework.crypto import shrincs
from test_framework.messages import COutPoint, CTransaction, CTxIn, CTxInWitness, CTxOut
from test_framework.p2mr import (KEY_TYPE_SHRINCS, LEAF_VERSION_PQC, ShrincsKey,
    p2mr_construct, p2mr_control_block, p2mr_sighash, pqc_shrincs_pubkey)
from test_framework.script import CScript, OP_CHECKSIG, OP_RETURN, SIGHASH_ALL
from test_framework.segwit_addr import encode_segwit_address

RATES = (.6,1.5,2.5,3.5,4.5,5.5,7,9,11,13.5,17.5,25,35,45,55,65,75,85,95)
STATELESS = shrincs.SHRINCS_SL_SIGNATURE_SIZE
# Counter zero, depth one: one height byte, R, leaf index, WOTS+C and one sibling.
SHORT = 1 + 16 + 1 + 2 + shrincs.WOTS_C_CHAINS_SIZE + 16

@lru_cache(maxsize=64)
def wallet(label, depth=1):
    seed = hmac.digest(bytes.fromhex(os.environ['SATGLYPH_SIGNET_SEED']), label.encode(), 'sha256')
    key = ShrincsKey(seed, depth=depth)
    tree = p2mr_construct([('paint', CScript([pqc_shrincs_pubkey(key), OP_CHECKSIG]), LEAF_VERSION_PQC),
                           ('closed', CScript([OP_RETURN]), LEAF_VERSION_PQC)])
    return key, tree

def save(file, obj):
    tmp = file.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,separators=(',',':')), encoding='utf8')
    tmp.replace(file)

def transaction(outpoint, outputs):
    tx = CTransaction()
    tx.version = 2
    tx.vin = [CTxIn(COutPoint(int(outpoint[0],16),outpoint[1]), nSequence=0xfffffffd)]
    tx.vout = [CTxOut(value,script) for value,script in outputs]
    return tx

def witness(tx, tree, signature):
    leaf = tree.leaves['paint']
    tx.wit.vtxinwit = [CTxInWitness()]
    tx.wit.vtxinwit[0].scriptWitness.stack = [signature+bytes([SIGHASH_ALL]),bytes(leaf.script),p2mr_control_block(leaf)]

def signed(tx, amount, signer, one_time=False):
    key,tree = signer
    digest = p2mr_sighash(tx,[CTxOut(amount,tree.scriptPubKey)],SIGHASH_ALL,0,tree.leaves['paint'],key_version=KEY_TYPE_SHRINCS)
    exe = os.environ.get('SATGLYPH_SIGNER')
    if exe and key.structure[1]>0:
        sig = subprocess.run([exe],input=key.seckey+digest+bytes([int(one_time)]),stdout=subprocess.PIPE,check=True).stdout
    else:
        sig = shrincs.shrincs_sign(digest,b'',key.seckey,0 if one_time else None,None)
    if not isinstance(sig,bytes) or len(sig)!=(SHORT if one_time else STATELESS) or not shrincs.shrincs_verify(digest,sig,b'',key.pubkey):
        raise ValueError('Signature verification failed')
    witness(tx,tree,sig)
    return {'id':tx.txid_hex,'raw':tx.serialize().hex(),'vsize':tx.get_vsize(),'fee':amount-sum(o.nValue for o in tx.vout)}

def prepare(coin, funding, work, jobs=2):
    pixels,mint,receipt = coin['pixels'],coin['mint'],coin['launchTx']
    if coin.get('origin')!='SatGlyph' or coin.get('network')!='mainnet' or len(pixels)!=441 or any(ch not in '0123456789abcdefghi' for ch in pixels):
        raise ValueError('Expected a finalized mainnet launch with 441 palette indices')
    work.mkdir(parents=True,exist_ok=True)
    digest = hashlib.sha256(('SatGlyph/paint/v1\n'+mint+'\n'+receipt+'\n'+pixels).encode()).digest()
    root = wallet('satglyph-painter-v1')
    script = root[1].scriptPubKey
    payer=root
    sources=[(i,o) for i,o in enumerate(funding['vout']) if o['scriptpubkey']==script.hex()]
    if not sources:
        payer=wallet('satglyph-painter-v1',0)
        sources=[(i,o) for i,o in enumerate(funding['vout']) if o['scriptpubkey']==payer[1].scriptPubKey.hex()]
    if not sources:raise ValueError('No funding output for this signet wallet')
    if 'selected' in funding:
        sources=[v for v in sources if v[0]==funding['selected']]
    if not sources:raise ValueError('Reserved output does not belong to the signet wallet')
    index,source=sources[0]
    prev = funding['txid'],index
    def mark(tag):return CScript([OP_RETURN,b'SG1'+digest+tag])
    mock = transaction(prev,[(10000,script),(0,mark(bytes(2)))])
    witness(mock,root[1],bytes(STATELESS))
    pixel_size = mock.get_vsize()
    booster = transaction(prev,[(10000,script)])
    witness(booster,root[1],bytes(SHORT))
    booster_size = booster.get_vsize()
    # Give every complete row a higher package rate than any unboosted prefix.
    # Independent rows are ranked bottom first. Miners still choose inclusion/order.
    fees = [[math.ceil(RATES[int(ch,36)]*pixel_size) for ch in pixels[i:i+21]] for i in range(420,-1,-21)]
    max_prefix = max(sum(row[:n])/(n*pixel_size) for row in fees for n in range(1,22))
    totals = [math.ceil((max_prefix+2+(20-i)/4)*(21*pixel_size+booster_size)) for i in range(21)]
    # Leave a spendable return output after every booster.
    reserve = 2000
    split = transaction(prev,[(f+reserve,script) for f in totals]+[(0,mark(b'S')),(1000,script)])
    witness(split,root[1],bytes(STATELESS))
    split.vout[-1].nValue = source['value']-sum(totals)-21*reserve-2*split.get_vsize()
    if split.vout[-1].nValue<1000:raise ValueError('More signet test funds needed for the row budgets')
    head = signed(split,source['value'],payer)
    save(work/'split.json',head)
    def make_row(n):
        dest=work/f'row-{n:02}.json'
        if dest.exists():
            old=json.loads(dest.read_text()); assert old['split']==head['id'];return
        outpoint=(head['id'],n);amount=totals[n]+reserve;items=[]
        for col,fee in enumerate(fees[n]):
            next_value=amount-fee
            # Bind the one-use booster key to all inputs that can change its signed message.
            # The child's output, version, sequence, destination and sighash are fixed by v1.
            if col==20:
                key_label=':'.join(map(str,('sg-booster-v1',digest.hex(),*outpoint,n,next_value,reserve,script.hex())))
                tail=wallet(key_label,1);target=tail[1].scriptPubKey
            else:target=script
            tx=transaction(outpoint,[(next_value,target),(0,mark(bytes([20-n,col])))])
            item=signed(tx,amount,root)
            assert item['vsize']==pixel_size
            items.append(item);outpoint=(item['id'],0);amount=next_value
        item=signed(transaction(outpoint,[(reserve,script)]),amount,tail,True)
        assert item['vsize']==booster_size
        items.append(item);save(dest,{'split':head['id'],'items':items})
        print('signed row',n+1,flush=True)
    with ThreadPoolExecutor(max_workers=jobs) as pool:list(pool.map(make_row,range(21)))
    result={'version':1,'network':'shrincsnet-signet','mint':mint,'launchTx':receipt,'commitment':digest.hex(),'split':head['id'],
            'rows':[[t['id'] for t in json.loads((work/f'row-{n:02}.json').read_text())['items']] for n in range(21)]}
    save(work/'manifest.json',result)
    print('Verified 462 signatures; signet fees',head['fee']+sum(totals),'sats',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('launch',type=Path);parser.add_argument('funding',type=Path);parser.add_argument('work',type=Path)
    parser.add_argument('--jobs',type=int,default=2)
    args=parser.parse_args()
    prepare(json.loads(args.launch.read_text()),json.loads(args.funding.read_text()),args.work,args.jobs)
