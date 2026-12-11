"""Verify confirmed blocks, SHRINCS witnesses and all 441 fee colors, from public data."""
import argparse
import bisect
import hashlib
import io
import json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

from test_framework.crypto.shrincs import shrincs_verify
from test_framework.messages import CBlock,CTransaction,ser_uint256,hash256
from test_framework.script import CScript,OP_CHECKSIG,OP_RETURN,OP_2,SIGHASH_ALL,TaggedHash,ser_string
from test_framework.p2mr import KEY_TYPE_SHRINCS, LEAF_VERSION_PQC, p2mr_sighash
from relay import api, value, status, CHECKPOINT

BANDS=(0,1,2,3,4,5,6,8,10,12,15,20,30,40,50,60,70,80,90,100)

def check(ok, reason):
    if not ok:raise ValueError(reason)

def raw_tx(txid):
    tx=CTransaction()
    tx.deserialize(io.BytesIO(bytes.fromhex(value('/tx/'+txid+'/hex'))))
    check(tx.txid_hex==txid,'Transaction ID mismatch')
    return tx

def signature(tx,prev):
    check(len(tx.vin)==len(tx.wit.vtxinwit)==1,'Expected one input')
    sig,script,control=tx.wit.vtxinwit[0].scriptWitness.stack
    check(control[0]==LEAF_VERSION_PQC|1 and len(control)==33,'Invalid PQC control block')
    check(len(script)==51 and script[:2]==bytes([49,KEY_TYPE_SHRINCS]) and script[-1]==OP_CHECKSIG,'Invalid SHRINCS script')
    leaf=TaggedHash('TapLeaf',bytes([LEAF_VERSION_PQC])+ser_string(script))
    root=TaggedHash('TapBranch',b''.join(sorted([leaf,control[1:]])))
    check(prev.scriptPubKey==CScript([OP_2,root]),'Witness does not open prevout')
    check(sig[-1]==SIGHASH_ALL,'Unexpected sighash type')
    msg=p2mr_sighash(tx,[prev],SIGHASH_ALL,0,SimpleNamespace(script=CScript(script),version=LEAF_VERSION_PQC),key_version=KEY_TYPE_SHRINCS)
    check(shrincs_verify(msg,sig[:-1],b'',script[2:-1]),'Invalid SHRINCS signature')

def read_block(height,expected):
    check(value('/block-height/'+str(height))==expected,'Block is no longer canonical')
    res=api('/block/'+expected+'/raw');res.raise_for_status()
    block=CBlock();block.deserialize(io.BytesIO(res.content))
    check(block.hash_hex==expected and block.calc_merkle_root()==block.hashMerkleRoot,'Block hash or Merkle root mismatch')
    reserved=block.vtx[0].wit.vtxinwit[0].scriptWitness.stack
    check(len(reserved)==1 and len(reserved[0])==32,'Invalid witness reserved value')
    commits=[o.scriptPubKey for o in block.vtx[0].vout if o.scriptPubKey.startswith(bytes.fromhex('6a24aa21a9ed'))]
    check(commits and commits[-1][6:38]==hash256(ser_uint256(block.calc_witness_merkle_root())+reserved[0]),'Invalid witness commitment')
    return block

def verify(coin,manifest):
    check(value('/block-height/1')==CHECKPOINT,'Unexpected network')
    pixels=coin['pixels'];rows=manifest['rows'];receipt=coin['launchTx'];mint=coin['mint']
    digest=hashlib.sha256(('SatGlyph/paint/v1\n'+mint+'\n'+receipt+'\n'+pixels).encode()).digest()
    check(manifest['commitment']==digest.hex() and manifest['mint']==mint and manifest['launchTx']==receipt and len(pixels)==441,'Launch or artwork mismatch')
    check(len(rows)==21 and all(len(row)==22 for row in rows) and len({x for row in rows for x in row})==462,'Invalid transaction manifest')
    split=raw_tx(manifest['split'])
    check(status(manifest['split']).get('confirmed'),'Funding split has not confirmed')
    funding=raw_tx(format(split.vin[0].prevout.hash,'064x'))
    signature(split,funding.vout[split.vin[0].prevout.n])
    check(any(o.scriptPubKey==CScript([OP_RETURN,b'SG1'+digest+b'S']) for o in split.vout),'Unbound split')
    def endpoints(row):return [status(row[0]),status(row[-1])]
    with ThreadPoolExecutor(max_workers=4) as pool:ends=list(pool.map(endpoints,rows))
    heights=[v['block_height'] for pair in ends for v in pair if v.get('confirmed')]
    cells=[None]*441
    if not heights:return {'stage':'broadcast','confirmed':0,'blocks':[], 'cells':cells}
    blocks={};txs={}
    for height in range(min(heights),max(heights)+1):
        block_hash=value('/block-height/'+str(height))
        block=read_block(height,block_hash)
        for tx in block.vtx:txs[tx.txid_hex]=(tx,height)
        blocks[height]=block_hash
    verified=0;used=set()
    for n,row in enumerate(rows):
        parent,index=split,n
        for col,txid in enumerate(row):
            if txid not in txs:break
            tx,height=txs[txid];prev=parent.vout[index]
            check(len(tx.vin)==1 and tx.vin[0].prevout.hash==parent.txid_int and tx.vin[0].prevout.n==index,'Broken row dependency')
            signature(tx,prev)
            if col<21:
                check(len(tx.vout)==2 and tx.vout[1].nValue==0 and tx.vout[1].scriptPubKey==CScript([OP_RETURN,b'SG1'+digest+bytes([20-n,col])]),'Incorrect pixel location')
                fee=prev.nValue-sum(o.nValue for o in tx.vout)
                cells[(20-n)*21+col]=[fee,tx.get_vsize(),height]
                check(bisect.bisect_right(BANDS,fee/tx.get_vsize())-1==int(pixels[(20-n)*21+col],36),'Pixel fee band mismatch')
            parent,index=tx,0;used.add(height);verified+=1
    stage=('verified' if len(used)==1 else 'multiple-blocks') if verified==462 else 'confirming'
    return {'stage':stage,'confirmed':verified,'cells':cells,'blocks':[{'height':h,'hash':blocks[h]} for h in sorted(used)]}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('launch',type=Path);p.add_argument('manifest',type=Path)
    a=p.parse_args();print(json.dumps(verify(json.loads(a.launch.read_text()),json.loads(a.manifest.read_text())),indent=2))
