const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {level} = require('./site/assets/blockart.js');
const sha = text => createHash('sha256').update(text).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function build(output) {
  const dir = path.join(output, 'api/v1');
  fs.mkdirSync(path.join(dir,'transactions'), {recursive:true});
  const save = (file, value) => fs.writeFileSync(path.join(dir,file),JSON.stringify(value)+'\n');
  const shards = Array.from({length:16},()=>({}));
  const artworks = [], blocks = new Map();
  const add = (id,record) => {
    if (!id) return;
    const shard = shards[parseInt(sha(id)[0],16)];
    (shard[id] ||= []).push(record);
  };
  for (const coin of read('data/launches.json').coins) {
    const {mint,creator,name,symbol,createdAt,pixels,launchTx,record,swapTx} = coin;
    if (![mint,creator].every(id=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id))||coin.origin!=='SatGlyph'||coin.network!=='mainnet'||!/^[0-9a-i]{441}$/.test(pixels)) throw Error('Invalid indexed artwork');
    const key=sha(['SatGlyph/paint/v1',mint,launchTx,pixels].join('\n'));
    const proofFile='data/proofs/'+mint+'.json', p=fs.existsSync(proofFile)?read(proofFile):null;
    if (p && (p.mint!==mint||p.launchTx!==launchTx||p.network!=='shrincsnet-signet'||p.commitment!==key)) throw Error('Incorrect proof binding: '+mint);
    if (p?.rows && (p.rows.length!==21||p.rows.some(row=>row.length!==22)||new Set(p.rows.flat()).size!==462)) throw Error('Invalid row manifest');
    if (p?.cells && (!p.rows||p.cells.length!==441)) throw Error('Invalid pixel evidence');
    const stage=p?.stage||'queued', recorded=p?.blocks||[], slug='/data/details/'+mint+'.json';
    const artwork={mint,creator,name,symbol,createdAt,pixels,launchTx,stage,checkedAt:p?.checkedAt||null,confirmed:p?.confirmed||0,
      artAt:coin.artAt||null,record,networkFeesLamports:[coin.artFee,coin.fee,coin.swapFee||0].every(Number.isSafeInteger)?coin.artFee+coin.fee+(coin.swapFee||0):null,
      retryAfter:p?.recovery?.retryAfter||null,retryAttempts:p?.recovery?.attempts||0,verifiedPixels:0,blocks:recorded.map(b=>b.hash),commitment:key,recordUrl:slug,proofUrl:p?'/'+proofFile:null};
    artworks.push(artwork);
    add(record,{mint,kind:'Artwork record',network:'solana'});add(launchTx,{mint,kind:'Issuance',network:'solana'});add(swapTx,{mint,kind:'First buy conversion',network:'solana'});
    if (!p) continue;
    add(p.split,{mint,kind:'Funding split',network:'shrincsnet'});
    for (const b of recorded) {
      if (!blocks.has(b.hash)) blocks.set(b.hash,{...b,paintings:[],pixels:0});
      blocks.get(b.hash).paintings.push(mint);
    }
    (p.rows||[]).forEach((row,n)=>row.forEach((txid,col)=>{
      const y=20-n, i=y*21+col, cell=col<21?p.cells?.[i]:null;
      const item={mint,kind:col===21?'Row booster':'Pixel',network:'shrincsnet',row:y+1};
      if (col<21) item.column=col+1;
      if (cell) {
        const [fee,vsize,height]=cell, block=recorded.find(b=>b.height===height);
        if (!block||!Number.isSafeInteger(fee)||fee<0||!Number.isSafeInteger(vsize)||vsize<1||level(fee/vsize)!==parseInt(pixels[i],36)) throw Error('Invalid verified pixel: '+txid);
        Object.assign(item,{fee,vsize,height,block:block.hash});
        artwork.verifiedPixels++;blocks.get(block.hash).pixels++;
      }
      add(txid,item);
    }));
  }
  save('catalog.json',{version:1,artworks,blocks:[...blocks.values()].sort((a,b)=>b.height-a.height)});
  shards.forEach((rows,i)=>save('transactions/'+i.toString(16)+'.json',rows));
}
module.exports=build;
if (require.main===module) build(process.argv[2]);
