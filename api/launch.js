const {createHmac} = require('node:crypto');
const {inflateRawSync} = require('node:zlib');
const {Connection,Keypair,PublicKey} = require('@solana/web3.js');
const {PNG} = require('pngjs');
const base = 'https://satglyph-launch.vercel.app/api/launch';
const rpc = new Connection(process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com',{commitment:'confirmed',disableRetryOnRateLimit:true});
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const chain = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
let verifiedNetwork=false;
async function ensureDevnet(){if(!verifiedNetwork){if(await rpc.getGenesisHash()!==chain)throw Error('Network mismatch');verifiedNetwork=true;}}
const palette = ['007d3d','557d00','5d7d01','637d02','6d7d04','757d05','7d7d06','867d08','8c7d09','957d0b','9b7d0c','a67d0e','aa7d0f','b27d10','bb7d11','bf7d12','bf7815','bf7319','be6c1e'];
function requireValue(condition,message){if(!condition)throw Object.assign(new Error(message),{status:400});}
function mac(message){if(!process.env.SATGLYPH_SEED)throw Error('Missing service key');return createHmac('sha256',process.env.SATGLYPH_SEED).update(message).digest();}
function key(label){return Keypair.fromSeed(mac(label));}
function validate(d){
  requireValue(d && typeof d.name==='string' && d.name.trim()===d.name && d.name.length && Buffer.byteLength(d.name)<=32,'Name must be 1–32 UTF-8 bytes.');
  requireValue(typeof d.symbol==='string' && /^[a-zA-Z0-9]{1,10}$/.test(d.symbol),'Use a 1–10 character ticker.');
  requireValue(typeof d.pixels==='string' && /^[0-9a-i]{441}$/.test(d.pixels),'Choose an artwork with 441 palette pixels.');
  requireValue(typeof d.description==='string' && Buffer.byteLength(d.description)<=280,'Use a description of up to 280 UTF-8 bytes.');
  requireValue(typeof d.x==='string' && (!d.x || /^https:\/\/x\.com\/[\w]{1,15}\/?$/.test(d.x)),'Use an X profile URL.');
  requireValue(typeof d.nonce==='string' && /^[0-9a-f]{32}$/.test(d.nonce),'Invalid draft identifier.');
  requireValue(typeof d.owner==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(d.owner) && (()=>{try{return PublicKey.isOnCurve(new PublicKey(d.owner).toBytes());}catch{return false;}})(),'Connect a Solana signing wallet.');
  return {name:d.name,symbol:d.symbol,pixels:d.pixels,description:d.description,x:d.x,nonce:d.nonce,owner:d.owner};
}
function signature(s){requireValue(typeof s==='string' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s),'Invalid transaction signature.');return s;}
async function confirmed(sig){
 const tx=await rpc.getParsedTransaction(signature(sig),{commitment:'finalized',maxSupportedTransactionVersion:0});
 requireValue(tx && tx.meta && tx.meta.err===null,'Transaction has not finalized successfully.');
 return tx;
}
function signed(tx,pk){return tx.transaction.message.accountKeys.some(k=>k.signer && k.pubkey.equals(pk));}
function memoString(tx,prefix){
 const i=tx.transaction.message.instructions.find(i=>i.programId.equals(memo) && typeof i.parsed==='string' && i.parsed.startsWith(prefix));
 requireValue(i,'Missing SatGlyph record.');return i.parsed.slice(prefix.length);
}
function decodeDraft(tx){
 requireValue(signed(tx,key('devnet-art-v1').publicKey),'Unrecognized artwork record.');
 const d=validate(JSON.parse(inflateRawSync(Buffer.from(memoString(tx,'SG1:'),'base64url'),{maxOutputLength:2048})));
 requireValue(tx.transaction.message.accountKeys[0].pubkey.equals(new PublicKey(d.owner)),'Creator mismatch.');
 return d;
}
async function readDraft(sig){return decodeDraft(await confirmed(sig));}
function png(pixels){
 const size=525,im=new PNG({width:size,height:size});
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const n=parseInt(palette[parseInt(pixels[Math.floor(y/25)*21+Math.floor(x/25)],36)],16),i=(y*size+x)*4;
   im.data[i]=n>>16;im.data[i+1]=(n>>8)&255;im.data[i+2]=n&255;im.data[i+3]=255;
 }
 return PNG.sync.write(im);
}
module.exports=async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','POST, GET, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Cache-Control','no-store');
 if(req.method==='OPTIONS')return res.status(204).end();
 try{
 if(req.method!=='GET' || !['meta','image'].includes(req.query.op))return res.status(410).json({error:'This launch endpoint has been retired. Reload the launch studio.'});
 await ensureDevnet();
 const {op,record}=req.query;
   if(op==='meta' || op==='image'){
     const d=await readDraft(record);res.setHeader('Cache-Control','public, max-age=31536000, immutable');
     if(op==='image'){res.setHeader('Content-Type','image/png');return res.send(png(d.pixels));}
     return res.json({name:d.name,symbol:d.symbol,description:d.description,image:base+'?op=image&record='+record,showName:true,...(d.x?{twitter:d.x}:{}),properties:{satglyph:{version:1,pixels:d.pixels,record}}});
   }
 }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'Devnet service unavailable. Please retry shortly.'});}
};
