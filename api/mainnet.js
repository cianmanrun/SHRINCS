const {createHmac,timingSafeEqual,createPublicKey,verify:verifySignature} = require('node:crypto');
const {deflateRawSync,inflateRawSync} = require('node:zlib');
const {Connection,Keypair,PublicKey,VersionedTransaction,TransactionMessage,Transaction,TransactionInstruction,ComputeBudgetProgram} = require('@solana/web3.js');
const {PUMP_SDK,PUMP_PROGRAM_ID,holderRewardsPda,bondingCurvePda} = require('@pump-fun/pump-sdk');
const bs58 = require('bs58').default;
const {PNG} = require('pngjs');
const base = 'https://satglyph-launch.vercel.app/api/mainnet';
const rpc = new Connection(process.env.SOLANA_MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com',{commitment:'confirmed',disableRetryOnRateLimit:true});
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const chain = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
let verifiedNetwork=false;
async function ensureMainnet(){if(!verifiedNetwork){if(await rpc.getGenesisHash()!==chain)throw Error('Network mismatch');verifiedNetwork=true;}}
const BN=require('bn.js');
const firstBuy=require('../lib/first-buy');
const {WBTC}=firstBuy;
const PUMP_TABLE=new PublicKey('Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP');
const rewards={quoteMint:WBTC,creatorFeeBps:new BN(100),holderReward:true};
const palette = ['007d3d','557d00','5d7d01','637d02','6d7d04','757d05','7d7d06','867d08','8c7d09','957d0b','9b7d0c','a67d0e','aa7d0f','b27d10','bb7d11','bf7d12','bf7815','bf7319','be6c1e'];
function requireValue(condition,message){if(!condition)throw Object.assign(new Error(message),{status:400});}
function mac(message){if(!process.env.SATGLYPH_SEED)throw Error('Missing service key');return createHmac('sha256',process.env.SATGLYPH_SEED).update('SatGlyph/mainnet/v1\0').update(message).digest();}
function key(label){return Keypair.fromSeed(mac(label));}
function validate(d){
  requireValue(d && typeof d.name==='string' && d.name.trim()===d.name && d.name.length && Buffer.byteLength(d.name)<=32,'Name must be 1–32 UTF-8 bytes.');
  requireValue(typeof d.symbol==='string' && /^[a-zA-Z0-9]{1,10}$/.test(d.symbol),'Use a 1–10 character ticker.');
  requireValue(typeof d.pixels==='string' && /^[0-9a-i]{441}$/.test(d.pixels),'Choose an artwork with 441 palette pixels.');
  requireValue(typeof d.description==='string' && Buffer.byteLength(d.description)<=500,'Use a description of up to 500 UTF-8 bytes.');
  requireValue(typeof d.x==='string' && (!d.x || /^https:\/\/x\.com\/[\w]{1,15}\/?$/.test(d.x)),'Use an X profile URL.');
  requireValue(typeof d.nonce==='string' && /^[0-9a-f]{32}$/.test(d.nonce),'Invalid draft identifier.');
  requireValue(typeof d.owner==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(d.owner) && (()=>{try{return PublicKey.isOnCurve(new PublicKey(d.owner).toBytes());}catch{return false;}})(),'Connect a Solana signing wallet.');
  requireValue(d.firstBuyLamports===undefined || (Number.isSafeInteger(d.firstBuyLamports) && d.firstBuyLamports>=0 && d.firstBuyLamports<=100e9),'First buy must be between 0 and 100 SOL.');
  return {name:d.name,symbol:d.symbol,pixels:d.pixels,description:d.description,x:d.x,nonce:d.nonce,owner:d.owner,...(d.firstBuyLamports?{firstBuyLamports:d.firstBuyLamports}:{})};
}
function mintFor(d){return key('mainnet-mint-v1:'+JSON.stringify(d));}
function instruction(data,signers){return new TransactionInstruction({programId:memo,keys:signers.map(k=>({pubkey:k.publicKey,isSigner:true,isWritable:false})),data:Buffer.from(data)});}
async function blockSignatures(slot){
 const block=await rpc.getBlockSignatures(slot,'finalized');
 if(!block?.signatures)throw Error('Finalized artwork block unavailable');
 return block.signatures;
}
async function locatorFor(ref){
 const {slot}=await confirmed(ref),ids=await blockSignatures(slot),index=ids.indexOf(ref);
 requireValue(index>=0,'Artwork signature missing from finalized block.');
 return slot.toString(36)+'.'+index.toString(36);
}
async function resolveLocator(locator){
 requireValue(typeof locator==='string' && /^[a-z0-9]{1,8}\.[a-z0-9]{1,4}$/.test(locator),'Invalid artwork location.');
 const [slot,index]=locator.split('.').map(v=>parseInt(v,36));
 return signature((await blockSignatures(slot))[index]);
}
function args(d,ref,withRewards=true,locator){
 const owner=new PublicKey(d.owner);
 return {mint:mintFor(d).publicKey,user:owner,creator:owner,name:d.name,symbol:d.symbol,uri:d.firstBuyLamports?'https://satglyph-launch.vercel.app/m/'+locator:base+'?op=meta&record='+ref,mayhemMode:false,...(withRewards?rewards:{holderReward:false})};
}
const creation=(d,ref,withRewards=true,locator)=>PUMP_SDK.createV2Instruction(args(d,ref,withRewards,locator));
function signature(s){requireValue(typeof s==='string' && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s),'Invalid transaction signature.');return s;}
const finalizedRecords=new Map();
async function confirmed(sig){
 signature(sig);
 if(finalizedRecords.has(sig))return finalizedRecords.get(sig);
 const tx=await rpc.getParsedTransaction(sig,{commitment:'finalized',maxSupportedTransactionVersion:0});
 requireValue(tx && tx.meta && tx.meta.err===null,'Transaction has not finalized successfully.');
 if(signed(tx,key('mainnet-art-v1').publicKey) || signed(tx,key('mainnet-issue-v1').publicKey)){
   if(finalizedRecords.size>=128)finalizedRecords.delete(finalizedRecords.keys().next().value);
   finalizedRecords.set(sig,tx);
 }
 return tx;
}
function signed(tx,pk){return tx.transaction.message.accountKeys.some(k=>k.signer && k.pubkey.equals(pk));}
function memoString(tx,prefix){
 const i=tx.transaction.message.instructions.find(i=>i.programId.equals(memo) && typeof i.parsed==='string' && i.parsed.startsWith(prefix));
 requireValue(i,'Missing SatGlyph record.');return i.parsed.slice(prefix.length);
}
function decodeDraft(tx){
 requireValue(signed(tx,key('mainnet-art-v1').publicKey),'Unrecognized artwork record.');
 const d=validate(JSON.parse(inflateRawSync(Buffer.from(memoString(tx,'SG1:'),'base64url'),{maxOutputLength:2048})));
 requireValue(tx.transaction.message.accountKeys[0].pubkey.equals(new PublicKey(d.owner)),'Creator mismatch.');
 return d;
}
async function readDraft(sig){return decodeDraft(await confirmed(sig));}
async function prepare(body){
 const issuing=body.stage==='issue', converting=body.stage==='swap';
 requireValue(issuing || converting || body.stage==='art','Unknown stage.');
 const d=issuing || converting?await readDraft(body.record):validate(body.draft);
 const payer=new PublicKey(d.owner),mint=mintFor(d);
 requireValue(body.owner===d.owner,'Choose the wallet that created this record.');
 if(issuing && await rpc.getAccountInfo(mint.publicKey))requireValue(false,'This mint already exists. Check its transaction history before retrying.');
 const latest=await rpc.getLatestBlockhash();
 const tx=new Transaction({feePayer:payer,...latest});
 let signers,extra={},tables=[];
 if(converting){
   requireValue(d.firstBuyLamports,'This launch has no first buy.');
   const previous=await firstBuy.receipt(rpc,d,body.record);
   if(previous)return {network:'mainnet',settledSwap:previous.signature,mint:mint.publicKey.toBase58()};
   const swap=await firstBuy.swap(rpc,d,body.record);
   tx.add(...swap.instructions);tables=swap.tables;extra=swap.info;signers=[];
 }else if(issuing && d.firstBuyLamports){
   const settled=await firstBuy.receipt(rpc,d,body.record);
   requireValue(settled,'Finalize the SOL conversion before reviewing the purchase.');
   const purchase=await firstBuy.buy(rpc,args(d,body.record,true,await locatorFor(body.record)),settled.credit);
   const budget=ComputeBudgetProgram.setComputeUnitLimit({units:700000});
   budget.keys.push({pubkey:key('mainnet-issue-v1').publicKey,isWritable:false,isSigner:false});
   tx.add(budget,...purchase.instructions);signers=[mint];tables=[PUMP_TABLE];extra=purchase.info;
 }else if(issuing){
   tables=[PUMP_TABLE];
   const marker=key('mainnet-issue-v1');
   tx.add(ComputeBudgetProgram.setComputeUnitLimit({units:400000}),
     await creation(d,body.record),
     instruction('SGI1:'+body.record,[marker]));
   signers=[mint,marker];
 }else{
   if(d.firstBuyLamports){
     const [quote,balance]=await Promise.all([firstBuy.quote(d.firstBuyLamports),rpc.getBalance(payer)]);
     requireValue(balance>d.firstBuyLamports,'Keep enough SOL for the first buy, fees and account rent.');
     extra.indicativeWBTC=quote.otherAmountThreshold;
   }
   const marker=key('mainnet-art-v1');
   const packed=deflateRawSync(JSON.stringify(d)).toString('base64url');
   tx.add(ComputeBudgetProgram.setComputeUnitLimit({units:1000000}),instruction('SG1:'+packed,[marker]));signers=[marker];
 }
 let message;
 if(issuing || converting){
   const lookups=await Promise.all(tables.map(async address=>(await rpc.getAddressLookupTable(address)).value));
   if(lookups.some(t=>!t?.isActive()))throw Error('Launch address table unavailable');
   message=new TransactionMessage({payerKey:payer,recentBlockhash:latest.blockhash,instructions:tx.instructions}).compileToV0Message(lookups);
 }else message=tx.compileMessage();
 const ready=new VersionedTransaction(message);ready.sign(signers);
 let wire;
 try{
   const bytes=ready.serialize();
   if(bytes.length>1232)throw Error('size');
   wire=Buffer.from(bytes).toString('base64');
 }catch{requireValue(false,'Transaction exceeds the Solana size limit. Shorten the artwork description or symbol and retry.');}
 const fee=(await rpc.getFeeForMessage(message)).value;
 requireValue(fee!=null,'Blockhash expired. Review again.');
 const before=await rpc.getBalance(payer);
 const sim=await rpc.simulateTransaction(VersionedTransaction.deserialize(Buffer.from(wire,'base64')), {sigVerify:false,commitment:'confirmed',accounts:{encoding:'base64',addresses:[payer.toBase58()]}});
 requireValue(!sim.value.err,'Simulation failed. Check your SOL balance and retry: '+JSON.stringify(sim.value.err));
 const after=sim.value.accounts?.[0]?.lamports;
 requireValue(Number.isSafeInteger(after),'RPC did not return the simulated payer balance.');
 return {network:'mainnet',...extra,wire,permit:mac(message.serialize()).toString('hex'),fee,estimatedDebit:Math.max(fee,before-after),mint:mint.publicKey.toBase58(),lastValidBlockHeight:latest.lastValidBlockHeight};
}
async function issueRecord(sig){
 const tx=await confirmed(sig);
 const marker=key('mainnet-issue-v1').publicKey;
 const legacy=signed(tx,marker);
 let ref,locator;
 if(legacy)ref=memoString(tx,'SGI1:');
 else{
   requireValue(tx.transaction.message.accountKeys.some(k=>k.pubkey.equals(marker)),'Missing issuance marker.');
   const create=tx.transaction.message.instructions.find(i=>i.programId.equals(PUMP_PROGRAM_ID) && i.data);
   requireValue(create,'Missing token creation instruction.');
   const bytes=Buffer.from(bs58.decode(create.data));
   let offset=8,uri;
   for(let i=0;i<3;i++){
     requireValue(offset+4<=bytes.length,'Invalid token metadata.');
     const length=bytes.readUInt32LE(offset);offset+=4;
     requireValue(offset+length<=bytes.length,'Invalid token metadata.');
     if(i===2)uri=bytes.toString('utf8',offset,offset+length);
     offset+=length;
   }
   const match=uri.match(/^https:\/\/satglyph-launch\.vercel\.app\/m\/([a-z0-9]{1,8}\.[a-z0-9]{1,4})$/);
   requireValue(match,'Missing artwork reference.');locator=match[1];ref=await resolveLocator(locator);
 }
 const art=await confirmed(ref), d=decodeDraft(art), mint=mintFor(d).publicKey;
 const ix=tx.transaction.message.instructions.find(i=>i.programId.equals(PUMP_PROGRAM_ID) && i.accounts?.[0]?.equals(mint));
 const matches=expected=>ix && ix.data===bs58.encode(expected.data) && ix.accounts.length===expected.keys.length && expected.keys.every((k,i)=>ix.accounts[i].equals(k.pubkey));
 const withRewards=matches(await creation(d,ref,true,locator));
 requireValue((withRewards || matches(await creation(d,ref,false))) && signed(tx,mint) && tx.transaction.message.accountKeys[0].pubkey.toBase58()===d.owner,'Invalid pump.fun issuance.');
 requireValue(legacy || (d.firstBuyLamports && withRewards),'Unrecognized issuance type.');
 let rewardAddress=null;
 if(withRewards){
   const info=await rpc.getAccountInfo(bondingCurvePda(mint),'finalized');
   if(!info || !info.owner.equals(PUMP_PROGRAM_ID))throw Error('Bonding curve unavailable');
   const curve=PUMP_SDK.decodeBondingCurve(info),vault=holderRewardsPda(mint);
   requireValue(curve.quoteMint.equals(WBTC) && curve.isHolderReward && curve.creator.equals(vault) && curve.creatorFeeBps.eqn(100),'Curve reward configuration mismatch.');
   rewardAddress=vault.toBase58();
 }
 let purchase={firstBuyLamports:0};
 if(d.firstBuyLamports){
   const balance=tx.meta.postTokenBalances.find(b=>b.owner===d.owner && b.mint===mint.toBase58());
   requireValue(balance && BigInt(balance.uiTokenAmount.amount)>0n,'First buy missing from issuance.');
   const settled=await firstBuy.receipt(rpc,d,ref);requireValue(settled,'Missing conversion receipt.');
   purchase={firstBuyLamports:d.firstBuyLamports,swapTx:settled.signature,swapFee:settled.fee,convertedWBTC:settled.credit,firstBuyTokens:balance.uiTokenAmount.uiAmountString};
 }
 return {paintingQueue:{stage:'queued',queuedAt:tx.blockTime,source:sig},...purchase,x:d.x,origin:'SatGlyph',name:d.name,symbol:d.symbol,mint:mint.toBase58(),description:d.description,image:imageUrl(ref),launchTx:sig,record:ref,createdAt:tx.blockTime,network:'mainnet',pixels:d.pixels,creator:d.owner,slot:tx.slot,artSlot:art.slot,artAt:art.blockTime,fee:tx.meta.fee,artFee:art.meta.fee,holderReward:withRewards,quote:withRewards?'WBTC':'SOL',quoteMint:withRewards?WBTC.toBase58():null,creatorFeeBps:withRewards?100:null,rewardAddress};
}
function imageUrl(record){
 return base+'?op=image&record='+record+'&v=2';
}
function png(pixels){
 const cell=25, size=21*cell, image=new PNG({width:size,height:size});
 const colors=Array.from(pixels,level=>parseInt(palette[parseInt(level,36)],16));
 // Five source pixels preserve an interior separator when the market downsizes to 80px.
 const seam=pos=>pos>=cell-2 && pos<size-cell+3 && ((pos+2)%cell)<5;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const color=seam(x)||seam(y)?0x101211:colors[Math.floor(y/cell)*21+Math.floor(x/cell)];
   const offset=(y*size+x)*4;
   image.data[offset]=color>>16;image.data[offset+1]=(color>>8)&255;
   image.data[offset+2]=color&255;image.data[offset+3]=255;
 }
 return PNG.sync.write(image);
}
const indexedArt=new Map(require('../data/launches.json').coins.filter(c=>c.origin==='SatGlyph' && c.network==='mainnet' && typeof c.x==='string').map(c=>[c.record,c]));
function outputArtwork(res,req,op,d,origin){
     const versioned=op==='image' && req.query.v==='2';
     res.setHeader('Cache-Control',versioned?'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate');
     if(op==='image'){res.setHeader('Content-Type','image/png');return res.send(png(d.pixels));}
     return res.json({name:d.name,symbol:d.symbol,description:d.description,image:imageUrl(origin),showName:true,...(d.x?{twitter:d.x}:{}),properties:{satglyph:{version:1,pixels:d.pixels,record:origin}}});
}
module.exports=async(req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','POST, GET, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Cache-Control','no-store');
 if(req.method==='OPTIONS')return res.status(204).end();
 try{
 const {op,record,tx}=req.query;
 if(req.method==='GET' && (op==='meta' || op==='image') && !req.query.loc && indexedArt.has(record))return outputArtwork(res,req,op,indexedArt.get(record),record);
 await ensureMainnet();
 if(req.method==='POST'){
   const body=req.body||{};
   if(op==='prepare')return res.json(await prepare(body));
   if(op==='send'){
     requireValue(typeof body.wire==='string' && body.wire.length<=1650,'Invalid wire length.');
     const raw=Buffer.from(body.wire,'base64'),signedTx=VersionedTransaction.deserialize(raw);
     const message=Buffer.from(signedTx.message.serialize());
     requireValue(typeof body.permit==='string' && /^[0-9a-f]{64}$/.test(body.permit),'Invalid authorization.');
     const permit=Buffer.from(body.permit,'hex');
     requireValue(permit.length===32 && timingSafeEqual(permit,mac(message)) && signedTx.signatures.every((sig,i)=>{
       const der=Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),signedTx.message.staticAccountKeys[i].toBuffer()]);
       return verifySignature(null,message,createPublicKey({key:der,format:'der',type:'spki'}),sig);
     }),'Invalid signed transaction.');
     return res.json({signature:await rpc.sendRawTransaction(raw,{skipPreflight:false,maxRetries:3})});
   }
 }else if(req.method==='GET'){
   if(op==='health')return res.json({network:'mainnet',genesisHash:chain,issuer:key('mainnet-issue-v1').publicKey.toBase58()});
   if(op==='statusHeight')return res.json({height:await rpc.getBlockHeight('confirmed')});
   if(op==='status'){const value=(await rpc.getSignatureStatuses([signature(tx)],{searchTransactionHistory:true})).value[0];return res.json({status:value?.confirmationStatus||'pending',err:value?.err||null,height:await rpc.getBlockHeight('finalized')});}
   if(op==='recover'){
     const draft=await readDraft(record), mint=mintFor(draft).publicKey;
     let receipt=null;
     if(await rpc.getAccountInfo(mint,'finalized')){
       const rows=await rpc.getSignaturesForAddress(mint,{limit:1000},'finalized');
       const candidate=rows.reverse().find(r=>!r.err && (draft.firstBuyLamports || r.memo?.includes('SGI1:'+record)));
       if(candidate){const coin=await issueRecord(candidate.signature);if(coin.mint===mint.toBase58())receipt=candidate.signature;}
       if(!receipt)return res.status(409).json({error:'This mint already exists. Check its history in Solana Explorer.'});
     }
     const swap=draft.firstBuyLamports?await firstBuy.receipt(rpc,draft,record):null;
     return res.json({draft,mint:mint.toBase58(),record,receipt,swap:swap?.signature});
   }
   if(op==='meta' || op==='image'){
     const origin=req.query.loc?await resolveLocator(req.query.loc):record;
     const d=await readDraft(origin);
     return outputArtwork(res,req,op,d,origin);
   }
   if(op==='byMint'){
     const address=req.query.mint;
     requireValue(typeof address==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address),'Invalid mint.');
     const rows=await rpc.getSignaturesForAddress(new PublicKey(address),{limit:64},'finalized');
     for(const row of rows.reverse().filter(r=>!r.err)){
       try{const coin=await issueRecord(row.signature);if(coin.mint===address)return res.json(coin);}catch(e){if(e.status!==400)throw e;}
     }
     return res.status(404).json({error:'No indexed SatGlyph issuance for this mint.'});
   }
   if(op==='coin'){const coin=await issueRecord(tx);res.setHeader('Cache-Control','public, s-maxage=3600');return res.json(coin);}
   if(op==='launches'){
     const rows=await rpc.getSignaturesForAddress(key('mainnet-issue-v1').publicKey,{limit:8,...(req.query.before?{before:signature(req.query.before)}:{})},'finalized');
     const coins=[];
     for(const row of rows.filter(r=>!r.err && (!r.memo || r.memo.includes('SGI1:')))){
       try{coins.push(await issueRecord(row.signature));}catch(e){if(e.status!==400)throw e;}
     }
     res.setHeader('Cache-Control','public, s-maxage=20, stale-while-revalidate=40');
     return res.json({coins,next:rows.length===8?rows.at(-1).signature:null});
   }
 }
 return res.status(404).json({error:'Unknown operation.'});
 }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'Mainnet service unavailable. Please retry shortly.'});}
};
