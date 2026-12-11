// Run manually with a dedicated, funded Devnet wallet. Never use a mainnet wallet.
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const {Keypair, Transaction} = require('@solana/web3.js');
const bs58 = require('bs58').default;
const api = 'https://satglyph-launch.vercel.app/api/launch';
const rpc = 'https://api.devnet.solana.com';
const pause = ms => new Promise(done=>setTimeout(done,ms));
async function request(url,body) {
  const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const data=await res.json();
  if(!res.ok || data.error)throw Error(typeof data.error==='string'?data.error:JSON.stringify(data.error));
  return data;
}
async function run(){
  const wallet=Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.SATGLYPH_DEVNET_KEYPAIR)));
  const owner=wallet.publicKey.toBase58();
  const chain=async(method,params=[]) => (await request(rpc,{method,params,id:1,jsonrpc:'2.0'})).result;
  if(await chain('getGenesisHash')!=='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' || !(await request(api+'?op=health')).devnet)throw Error('Wrong cluster');
  const directory=path.join(process.cwd(),'.vercel');
  fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,'acceptance-'+owner+'.json');
  const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{nonce:randomBytes(16).toString('hex')};
  const persist=()=>{fs.writeFileSync(file+'.tmp',JSON.stringify(saved));fs.renameSync(file+'.tmp',file);};
  persist();
  if(!saved.receipt && (await chain('getBalance',[owner])).value<50000)throw Error('Waiting for Devnet SOL at '+owner);
  const pixels=Array.from({length:441},(_,i)=>{
    const x=i%21,y=Math.floor(i/21),offset=Math.abs(x-10);
    if(y>=2 && y<=12 && offset<=5-Math.abs(7-y))return x<10?'9':'i';
    return y>=13 && y<=18 && x===10+Math.round(Math.sin(y-13)*2)?'d':'0';
  }).join('');
  const draft={owner,name:'Paper Kite Workshop',symbol:'KITEQA',pixels,description:'A paper kite with a two-tone sail. Devnet testing only.',x:'',nonce:saved.nonce};
  for(const [stage,key] of [['art','record'],['issue','receipt']]){
    if(saved[key])continue;
    if(!saved.pending){
      const quote=await request(api+'?op=prepare',{stage,draft,owner,record:saved.record});
      if(quote.estimatedDebit>0.02e9)throw Error('Estimated debit exceeds the Devnet acceptance budget.');
      const tx=Transaction.from(Buffer.from(quote.wire,'base64'));
      if(!tx.feePayer.equals(wallet.publicKey))throw Error('Unexpected payer.');
      const programs=tx.instructions.map(ix=>ix.programId.toBase58());
      const expected=['ComputeBudget111111111111111111111111111111',...(stage==='issue'?['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P']:[]),'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'];
      if(JSON.stringify(programs)!==JSON.stringify(expected))throw Error('Unexpected transaction programs.');
      tx.partialSign(wallet);
      saved.mint=quote.mint;
      saved.pending={stage,tx:bs58.encode(tx.signature),wire:tx.serialize().toString('base64'),permit:quote.permit,height:quote.lastValidBlockHeight};persist();
    }
    const p=saved.pending;if(p.stage!==stage)throw Error('Unexpected checkpoint.');
    let submitted=false;
    for(let attempt=0;;attempt++){
      const status=await request(api+'?op=status&tx='+p.tx);
      if(status.err || (status.status==='pending' && status.height>p.height)){delete saved.pending;persist();throw Error('Transaction failed or expired. Run the test again.');}
      if(status.status==='finalized')break;
      if(!submitted && status.status==='pending'){
        const result=await request(api+'?op=send',{wire:p.wire,permit:p.permit});if(result.signature!==p.tx)throw Error('Signature mismatch.');
        submitted=true;
      }
      if(attempt===60)throw Error('Pending finality. Rerun to resume.');
      await pause(2000);
    }
    saved[key]=p.tx;delete saved.pending;persist();console.log(stage,'finalized',p.tx);
  }
  const coin=await request(api+'?op=coin&tx='+saved.receipt);
  if(coin.mint!==saved.mint || coin.record!==saved.record)throw Error('Receipt mismatch');
  const recovered=await request(api+'?op=recover&record='+saved.record);
  if(recovered.receipt!==saved.receipt)throw Error('Recovery mismatch');
  const meta=await request(api+'?op=meta&record='+saved.record);
  if(meta.properties.satglyph.pixels!==draft.pixels)throw Error('Metadata mismatch');
  const png=await fetch(coin.image);
  if(!png.ok || Buffer.from(await png.arrayBuffer()).readUInt32BE(0)!==0x89504e47)throw Error('Image unavailable');
  for(let attempt=0;attempt<12;attempt++){
    const board=await request(api+'?op=launches');
    if(board.coins.some(c=>c.launchTx===saved.receipt)){console.log('Devnet acceptance passed',saved.mint);return;}
    await pause(5000);
  }
  throw Error('Finalized issuance has not appeared on the board.');
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
