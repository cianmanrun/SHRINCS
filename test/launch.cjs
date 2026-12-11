const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {Connection, Keypair, PublicKey, AddressLookupTableAccount, TransactionMessage, VersionedTransaction} = require('@solana/web3.js');
const bs58 = require('bs58').default;
const {PNG} = require('pngjs');
process.env.SATGLYPH_SEED = crypto.randomBytes(32).toString('hex');
const handler = require('../api/mainnet');

function request(op, params={}, body){
  const response={code:200,setHeader(){},status(code){this.code=code;return this;},json(data){return {code:this.code,data};},send(data){return this.json(data);}};
  return handler({method:body?'POST':'GET',query:{...params,op},body},response);
}

test('two wallet signatures, token receipt, metadata, image and finalized board',async t=>{
  const ledger=new Map(),publicKey=Keypair.generate().publicKey, wallet=Keypair.generate(), owner=wallet.publicKey.toBase58();
  const mock=(method,fn)=>t.mock.method(Connection.prototype,method,fn);
  mock('getGenesisHash',async()=>'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
  mock('getLatestBlockhash',async()=>({blockhash:publicKey.toBase58(),lastValidBlockHeight:100}));
  mock('getFeeForMessage',async()=>({value:15000}));
  mock('getBalance',async()=>2e8);
  mock('simulateTransaction',async()=>({value:{err:null,accounts:[{lamports:1.9e8}]}}));
  mock('getParsedTransaction',async id=>ledger.get(id));
  const {PUMP_SDK,PUMP_PROGRAM_ID,holderRewardsPda,bondingCurvePda}=require('@pump-fun/pump-sdk');
  const quoteMint=new PublicKey('3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh'),BN=require('bn.js');
  const sample=await PUMP_SDK.createV2Instruction({mint:publicKey,name:'test',symbol:'T',uri:'test',creator:wallet.publicKey,user:wallet.publicKey,mayhemMode:false,quoteMint,holderReward:true,creatorFeeBps:new BN(100)});
  const table=new AddressLookupTableAccount({key:Keypair.generate().publicKey,state:{deactivationSlot:(1n<<64n)-1n,lastExtendedSlot:0,lastExtendedSlotStartIndex:0,addresses:sample.keys.filter(k=>!k.isSigner).map(k=>k.pubkey)}});
  let issuedMint;
  mock('getAddressLookupTable',async()=>({value:table}));
  mock('getAccountInfo',async pk=>issuedMint && pk.equals(bondingCurvePda(issuedMint))?{owner:PUMP_PROGRAM_ID}:null);
  t.mock.method(PUMP_SDK,'decodeBondingCurve',()=>({quoteMint,isHolderReward:true,creator:holderRewardsPda(issuedMint),creatorFeeBps:new BN(100)}));
  mock('getSignaturesForAddress',async()=>[...ledger].map(([signature,record])=>({signature,err:null,memo:record.transaction.message.instructions.at(-1).parsed})));
  mock('sendRawTransaction',async bytes=>{
    const tx=VersionedTransaction.deserialize(bytes),msg=tx.message,id=bs58.encode(tx.signatures[0]);
    const decoded=TransactionMessage.decompile(msg,{addressLookupTableAccounts:[table]});
    const instructions=decoded.instructions.map(ix=>ix.programId.toBase58().startsWith('MemoSq')?{programId:ix.programId,parsed:ix.data.toString()}:{programId:ix.programId,accounts:ix.keys.map(k=>k.pubkey),data:bs58.encode(ix.data)});
    ledger.set(id,{meta:{err:null},blockTime:1700000000,transaction:{message:{instructions,accountKeys:msg.staticAccountKeys.map((pubkey,i)=>({pubkey,signer:i<msg.header.numRequiredSignatures}))}}});
    return id;
  });
  async function send(prepared){
    const tx=VersionedTransaction.deserialize(Buffer.from(prepared.wire,'base64'));
    assert.ok(!tx.signatures[0].some(Boolean));tx.sign([wallet]);assert.ok(tx.signatures[0].some(Boolean));
    const wire=Buffer.from(tx.serialize()).toString('base64');
    const invalid=await request('send',{}, {wire,permit:'00'.repeat(32)});assert.equal(invalid.code,400);
    const result=await request('send',{}, {wire,permit:prepared.permit});assert.equal(result.code,200);return result.data.signature;
  }
  const draft={owner,name:'QA glyph',symbol:'QA',description:'Test artwork',pixels:'01'.repeat(220)+'i',nonce:'1'.repeat(32),x:''};
  for(const firstBuyLamports of [-1,1.25,'1000000',100e9+1])assert.equal((await request('prepare',{}, {stage:'art',owner,draft:{...draft,firstBuyLamports}})).code,400);
  const invalid=await request('prepare',{}, {stage:'art',owner,draft:{...draft,symbol:null}});assert.equal(invalid.code,400);
  const art=await request('prepare',{}, {stage:'art',owner,draft});
  assert.equal(art.code,200);const record=await send(art.data);
  assert.deepEqual((await request('launches')).data.coins,[]);
  const recovered=await request('recover',{record});assert.equal(recovered.data.draft.owner,owner);assert.equal(recovered.data.mint,art.data.mint);
  const wrong=await request('prepare',{}, {stage:'issue',owner:publicKey.toBase58(),record});assert.equal(wrong.code,400);
  const issue=await request('prepare',{}, {stage:'issue',owner,record});assert.equal(issue.code,200);
  assert.equal(issue.data.mint,art.data.mint);
  issuedMint=new PublicKey(issue.data.mint);
  const tx=await send(issue.data), coin=await request('coin',{tx});
  assert.equal(coin.code,200);assert.equal(coin.data.network,'mainnet');assert.equal(coin.data.holderReward,true);assert.equal(coin.data.quote,'WBTC');assert.equal(coin.data.creatorFeeBps,100);assert.equal(coin.data.launchTx,tx);assert.equal(coin.data.record,record);
  assert.deepEqual(coin.data.paintingQueue,{stage:'queued',queuedAt:coin.data.createdAt,source:tx});
  assert.equal(coin.data.mint,art.data.mint);assert.deepEqual((await request('launches')).data.coins,[coin.data]);
  const meta=(await request('meta',{record})).data;assert.equal(meta.properties.satglyph.pixels,draft.pixels);assert.equal(meta.twitter,undefined);assert.equal(meta.website,undefined);
  const image=PNG.sync.read((await request('image',{record})).data);assert.equal(image.width,525);assert.equal(image.height,525);
  assert.equal(new URL(meta.image).searchParams.get('v'),'2');
  const rgb=(x,y)=>Array.from(image.data.subarray((y*image.width+x)*4,(y*image.width+x)*4+3));
  for(let i=1;i<21;i++){
    assert.deepEqual(rgb(i*25,12),[16,18,17]);
    assert.deepEqual(rgb(12,i*25),[16,18,17]);
  }
  assert.deepEqual(rgb(12,12),[0,125,61]);
  assert.deepEqual(rgb(37,12),[85,125,0]);

  assert.equal((await request('coin',{tx:record})).code,400);
  const zero=await request('prepare',{}, {stage:'art',owner,draft:{...draft,firstBuyLamports:0}});assert.equal(zero.data.mint,art.data.mint);
  const fb=require('../lib/first-buy');
  t.mock.method(fb,'quote',async()=>({otherAmountThreshold:'1250'}));
  const positive=await request('prepare',{}, {stage:'art',owner,draft:{...draft,firstBuyLamports:10000000}});
  assert.notEqual(positive.data.mint,art.data.mint);
  const secondRecord=await send(positive.data);
  const userQuote='1250',swapSig=bs58.encode(crypto.randomBytes(64));
  let settled=null;
  t.mock.method(fb,'receipt',async()=>settled);
  assert.equal((await request('prepare',{}, {stage:'issue',owner,record:secondRecord})).code,400);
  settled={signature:swapSig,credit:userQuote,fee:5000};
  const resume=await request('prepare',{}, {stage:'swap',owner,record:secondRecord});
  assert.equal(resume.data.settledSwap,swapSig);assert.equal(resume.data.wire,undefined);
  ledger.get(secondRecord).slot=1200;
  mock('getBlockSignatures',async slot=>{assert.equal(slot,1200);return {signatures:[secondRecord]};});
  t.mock.method(fb,'buy',async(rpc,args,credit)=>{
    assert.equal(credit,userQuote);assert.equal(args.holderReward,true);
    assert.equal(args.uri,'https://satglyph-launch.vercel.app/m/xc.0');
    return {instructions:[await PUMP_SDK.createV2Instruction(args)],info:{maxWBTC:credit}};
  });
  const atomic=await request('prepare',{}, {stage:'issue',owner,record:secondRecord});
  assert.equal(atomic.code,200);assert.equal(atomic.data.maxWBTC,userQuote);
  issuedMint=new PublicKey(atomic.data.mint);
  const buySig=await send(atomic.data);
  ledger.get(buySig).meta.postTokenBalances=[{owner,mint:atomic.data.mint,uiTokenAmount:{amount:'1234567',uiAmountString:'1.234567'}}];
  const result=await request('coin',{tx:buySig});
  assert.equal(result.code,200);assert.equal(result.data.firstBuyLamports,10000000);assert.equal(result.data.swapTx,swapSig);assert.equal(result.data.firstBuyTokens,'1.234567');
  assert.equal((await request('meta',{loc:'xc.0'})).data.properties.satglyph.record,secondRecord);
});
