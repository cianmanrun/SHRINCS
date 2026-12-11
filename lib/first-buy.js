const {createHash} = require('node:crypto');
const {PublicKey, SystemProgram, TransactionInstruction, ComputeBudgetProgram} = require('@solana/web3.js');
const {NATIVE_MINT, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createSyncNativeInstruction, createCloseAccountInstruction} = require('@solana/spl-token');
const {PUMP_SDK, OnlinePumpSdk, getBuyTokenAmountFromSolAmount} = require('@pump-fun/pump-sdk');
const BN = require('bn.js');

const WBTC = new PublicKey('3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh');
const JUPITER = new PublicKey('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4');
function check(condition,message){if(!condition)throw Object.assign(Error(message),{status:400});}
async function guardFor(owner,record){
  const seed=createHash('sha256').update('SatGlyph/buy/'+record).digest('hex').slice(0,32);
  return {seed,address:await PublicKey.createWithSeed(owner,seed,SystemProgram.programId)};
}
async function receipt(rpc,draft,record){
  const owner=new PublicKey(draft.owner), {address}=await guardFor(owner,record);
  const history=await rpc.getSignaturesForAddress(address,{limit:16},'finalized');
  for(const item of history.filter(item=>!item.err)){
    const tx=await rpc.getParsedTransaction(item.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
    const msg=tx?.transaction.message;
    if(!msg || tx.meta.err || !msg.accountKeys[0].pubkey.equals(owner))continue;
    const instructions=msg.instructions, wsol=getAssociatedTokenAddressSync(NATIVE_MINT,owner).toBase58();
    const wraps=instructions.some(i=>i.programId.equals(SystemProgram.programId) && i.parsed?.type==='transfer' && i.parsed.info.source===draft.owner && i.parsed.info.destination===wsol && i.parsed.info.lamports===draft.firstBuyLamports);
    const guard=instructions.some(i=>i.programId.equals(SystemProgram.programId) && i.parsed?.type==='createAccountWithSeed' && i.parsed.info.newAccount===address.toBase58());
    if(!wraps || !guard || !instructions.some(i=>i.programId.equals(JUPITER)))continue;
    const ata=getAssociatedTokenAddressSync(WBTC,owner);
    const index=msg.accountKeys.findIndex(k=>k.pubkey.equals(ata));
    const amount=rows=>BigInt(rows?.find(b=>b.accountIndex===index && b.owner===draft.owner && b.mint===WBTC.toBase58())?.uiTokenAmount.amount || '0');
    const credited=amount(tx.meta.postTokenBalances)-amount(tx.meta.preTokenBalances);
    if(credited>0n)return {signature:item.signature,credit:credited.toString(),fee:tx.meta.fee};
  }
  return null;
}
async function jupiter(path,options={}){
  const headers={'Content-Type':'application/json'};
  if(process.env.JUP_API_KEY)headers['x-api-key']=process.env.JUP_API_KEY.trim();
  const res=await fetch('https://api.jup.ag/swap/v1/'+path,{...options,headers,signal:AbortSignal.timeout(12000)});
  check(res.ok,'The SOL to WBTC route is unavailable. Review again for a fresh quote.');
  return res.json();
}
async function quote(lamports){
  const amount=String(lamports);
  const query=new URLSearchParams({inputMint:NATIVE_MINT.toBase58(),outputMint:WBTC.toBase58(),amount,slippageBps:'50',maxAccounts:'32',restrictIntermediateTokens:'true'});
  const q=await jupiter('quote?'+query);
  check(q.inputMint===NATIVE_MINT.toBase58() && q.outputMint===WBTC.toBase58() && q.inAmount===amount && q.swapMode==='ExactIn' && q.slippageBps===50 && /^\d+$/.test(q.otherAmountThreshold) && BigInt(q.otherAmountThreshold)>=4n,'No executable WBTC first buy at this amount. Choose a larger amount or enter 0.');
  return q;
}
async function swap(rpc,draft,record){
  const owner=new PublicKey(draft.owner), {address,seed}=await guardFor(owner,record);
  const src=getAssociatedTokenAddressSync(NATIVE_MINT,owner),dest=getAssociatedTokenAddressSync(WBTC,owner);
  const [guard,wrapped]=await rpc.getMultipleAccountsInfo([address,src]);
  check(!guard,'A conversion for this artwork already exists. Wait for finality and recover the launch.');
  const amount=String(draft.firstBuyLamports),q=await quote(draft.firstBuyLamports);
  const data=await jupiter('swap-instructions',{method:'POST',body:JSON.stringify({quoteResponse:q,userPublicKey:draft.owner,destinationTokenAccount:dest.toBase58(),wrapAndUnwrapSol:false,useSharedAccounts:true})});
  const ix=data.swapInstruction;
  check(ix?.programId===JUPITER.toBase58() && ix.accounts.every(k=>!k.isSigner || k.pubkey===draft.owner) && [src,dest].every(a=>ix.accounts.some(k=>k.pubkey===a.toBase58() && k.isWritable)),'Unsupported swap route.');
  // Jupiter shared-accounts-route / route ExactIn encode the budget, quoted output,
  // slippage and platform fee as their final 19 bytes. Reject a different limit.
  const bytes=Buffer.from(ix.data,'base64'),end=bytes.length;
  const routes=['shared_accounts_route','route'].map(n=>createHash('sha256').update('global:'+n).digest().subarray(0,8));
  check(end>=27 && routes.some(r=>bytes.subarray(0,8).equals(r)) && bytes.readBigUInt64LE(end-19)===BigInt(amount) && bytes.readBigUInt64LE(end-11)===BigInt(q.outAmount) && bytes.readUInt16LE(end-3)===50 && bytes[end-1]===0,'Unsupported swap budget or route. Refresh the quote.');
  const rent=await rpc.getMinimumBalanceForRentExemption(0);
  const instructions=[ComputeBudgetProgram.setComputeUnitLimit({units:1400000}),
    SystemProgram.createAccountWithSeed({fromPubkey:owner,basePubkey:owner,newAccountPubkey:address,seed,lamports:rent,space:0,programId:SystemProgram.programId}),
    createAssociatedTokenAccountIdempotentInstruction(owner,src,owner,NATIVE_MINT),
    createAssociatedTokenAccountIdempotentInstruction(owner,dest,owner,WBTC),
    SystemProgram.transfer({fromPubkey:owner,toPubkey:src,lamports:draft.firstBuyLamports}),createSyncNativeInstruction(src),
    new TransactionInstruction({programId:JUPITER,keys:ix.accounts.map(k=>({...k,pubkey:new PublicKey(k.pubkey)})),data:bytes})];
  if(!wrapped)instructions.push(createCloseAccountInstruction(src,owner,owner));
  return {instructions,tables:data.addressLookupTableAddresses.map(k=>new PublicKey(k)),info:{minimumWBTC:q.otherAmountThreshold,conversionRent:rent}};
}
async function buy(rpc,createArgs,credit){
  const online=new OnlinePumpSdk(rpc);
  const [global,feeConfig,quoteControl]=await Promise.all([online.fetchGlobal(),online.fetchFeeConfig(),online.fetchQuoteControl()]);
  const quoteAmount=new BN(credit);
  const amount=getBuyTokenAmountFromSolAmount({global,feeConfig,quoteControl,mintSupply:null,bondingCurve:null,quoteMint:WBTC,amount:quoteAmount,creatorFeeBps:createArgs.creatorFeeBps});
  check(amount.gtn(0),'The converted WBTC amount is too small for a first buy.');
  const instructions=await PUMP_SDK.createV2AndBuyV2Instructions({...createArgs,global,quoteAmount,amount,slippage:0});
  return {instructions,info:{maxWBTC:credit,tokenUnits:amount.toString()}};
}
module.exports={WBTC,receipt,quote,swap,buy};
