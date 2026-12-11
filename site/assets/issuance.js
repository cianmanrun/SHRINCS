window.SatGlyph = (() => {
  const endpoint = 'https://satglyph-launch.vercel.app/api/mainnet';
  const wallet = window.satGlyphWallet;
  async function api(op, params = {}, body) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({op, ...params});
    const response = await fetch(url,{signal:AbortSignal.timeout(body?35000:15000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'The issuance service is unavailable. Please retry.');
    return result;
  }
  const encoded = bytes => btoa(String.fromCharCode(...bytes));
  const decoded = value => Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
  function transactionId(bytes) {
    const sig = bytes.slice(1,65);
    if (!bytes[0] || bytes[0]>8 || sig.length!==64 || !sig.some(Boolean)) throw Error('Missing wallet signature.');
    const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let n = 0n, result = '';
    for (const b of sig) n=n*256n+BigInt(b);
    while(n){result=alphabet[Number(n%58n)]+result;n/=58n;}
    for(const b of sig){if(b)break;result='1'+result;}
    return result;
  }
  const mainKey = owner => 'satglyph.mainnet.v1.' + owner;
  const read = owner => JSON.parse(localStorage.getItem(mainKey(owner)) || 'null');
  const save = (owner,state) => localStorage.setItem(mainKey(owner), JSON.stringify(state));
  const sol = lamports => (lamports/1e9).toLocaleString('en-US',{maximumFractionDigits:9});
  const wbtc = units => (Number(units)/1e8).toLocaleString('en-US',{maximumFractionDigits:8});
  const nextStage = s => !s?.record ? 'art' : s.draft.firstBuyLamports && !s.swap ? 'swap' : 'issue';
  const labels={art:'artwork record',swap:'SOL to WBTC conversion',issue:'token launch'};
  function mount(panel, getDraft, restore) {
    const action=panel.querySelector('[data-action]'), details=panel.querySelector('[data-details]'), reset=panel.querySelector('[data-reset]');
    let preview=null,busy=false,lastOwner;
    function display(note='') {
      if (!panel.isConnected) return;
      const owner=wallet.address, s=owner && read(owner);
      if (lastOwner !== owner){preview=null;lastOwner=owner;if(s)restore(s.draft);}
      action.disabled=busy;
      reset.hidden=!(s && !s.pending && !busy);
      reset.textContent=s?.receipt?'Start another token':'Discard local draft';
      const lines=[];
      if(s)lines.push(s.draft.name+' ($'+s.draft.symbol+')','Wallet '+owner);
      if(s?.mint)lines.push('Mint '+s.mint);
      if(s?.record)lines.push('Artwork finalized on Solana.');
      if(s?.swap)lines.push('WBTC conversion finalized.');
      if(preview?.indicativeWBTC)lines.push('First buy budget '+sol(s.draft.firstBuyLamports)+' SOL · current conversion quote '+wbtc(preview.indicativeWBTC)+' WBTC minimum. Review a fresh quote after publishing the artwork.');
      if(preview?.minimumWBTC)lines.push('Convert '+sol(s.draft.firstBuyLamports)+' SOL · minimum '+wbtc(preview.minimumWBTC)+' WBTC (0.5% slippage).','Includes '+sol(preview.conversionRent)+' SOL rent for the duplicate-conversion guard.');
      if(preview?.maxWBTC)lines.push('First buy · spend at most '+wbtc(preview.maxWBTC)+' WBTC for '+(Number(preview.tokenUnits)/1e6).toLocaleString('en-US',{maximumFractionDigits:6})+' '+s.draft.symbol+'.');
      if(preview)lines.push('Network fee '+sol(preview.fee)+' SOL','Estimated total wallet debit '+sol(preview.estimatedDebit)+' SOL (including fee).');
      if(note)lines.push(note);
      details.replaceChildren();
      for(const line of lines){const p=document.createElement('div');p.textContent=line;details.append(p);}
      const link=(label,url)=>{const a=document.createElement('a');a.href=url;a.textContent=label;a.className='bt sm ol';details.append(a);};
      if(s?.record) link('Artwork transaction','https://explorer.solana.com/tx/'+s.record);
      if(s?.swap) link('Conversion transaction','https://explorer.solana.com/tx/'+s.swap);
      if(s?.pending) link('Pending transaction','https://explorer.solana.com/tx/'+s.pending.id);
      if(s?.receipt){link('Track your painting','/?launch='+encodeURIComponent(s.receipt));link('Trade on pump.fun','https://pump.fun/coin/'+s.mint);link('View mint','https://explorer.solana.com/address/'+s.mint);link('Issuance transaction','https://explorer.solana.com/tx/'+s.receipt);}
      action.hidden=!!s?.receipt;
      action.textContent=!owner?'Connect wallet':s?.pending?'Check transaction':(preview?'Sign ':'Review ')+(nextStage(s)==='issue' && s?.draft.firstBuyLamports?'creation and first buy':labels[nextStage(s)]);
    }
    function assertOwner(owner){if(wallet.address!==owner || !panel.isConnected)throw Error('Return to Create with the original wallet.');}
    async function settle(owner,s,send) {
      const p=s.pending;
      let sent=false, submitError='';
      for(let attempt=0;attempt<12;attempt++){
        const result=await api('status',{tx:p.id});
        if(result.err || (result.status==='pending' && result.height>p.height)){
          delete s.pending;save(owner,s);
          throw Error(result.err?'Transaction failed on chain. Review the step again.':'The transaction expired before confirmation. Review the step again.');
        }
        if(result.status==='finalized'){
          if(p.stage==='art')s.record=p.id;else if(p.stage==='swap')s.swap=p.id;else s.receipt=p.id;
          delete s.pending;save(owner,s);display(s.receipt?'Token launch finalized.':'Review the next step when ready.');return;
        }
        if(send && !sent && result.status==='pending'){
          sent=true;
          try{const reply=await api('send',{}, {wire:p.wire,permit:p.permit});if(reply.signature!==p.id)throw Error('Unexpected transaction identifier.');}
          catch(e){submitError=e.message;}
        }
        display(submitError || 'Waiting for Solana confirmation…');
        if(!panel.isConnected || wallet.address!==owner)return;
        await new Promise(done=>setTimeout(done,2500));
      }
      display(submitError || 'Awaiting confirmation. Check again to resume.');
    }
    async function advance(owner){
      let s=read(owner);
      if(s?.receipt){display();return;}
      if(s?.pending){await settle(owner,s,true);return;}
      const fields=getDraft();
      if(!fields.name || !fields.symbol || !fields.pixels)throw Error('Add a logo, name and ticker first.');
      const matches=s && (fields.firstBuyLamports||0)===(s.draft.firstBuyLamports||0) && Object.keys(fields).every(k=>fields[k]===s.draft[k]);
      if(!matches){
        if(s?.record){preview=null;restore(s.draft);throw Error('Restored the artwork used in the finalized record. Review again.');}
        preview=null;
        s={draft:{...fields,owner,nonce:Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')}};
        save(owner,s);
      }
      const stage=nextStage(s);
      if(!preview || preview.nonce!==s.draft.nonce || preview.stage!==stage){
        preview=null;display('Simulating the transaction on Solana mainnet…');
        const quote=await api('prepare',{}, {stage,owner,draft:s.draft,record:s.record});
        assertOwner(owner);
        if(quote.network!=='mainnet')throw Error('Could not verify the Solana mainnet quote.');
        if(quote.settledSwap){s.swap=quote.settledSwap;save(owner,s);display('Conversion recovered. Review the token launch.');return;}
        preview={...quote,nonce:s.draft.nonce,stage};s.mint=quote.mint;save(owner,s);display();return;
      }
      const quote=preview;preview=null;
      assertOwner(owner);
      display('Waiting for wallet signature…');
      if((await api('statusHeight')).height>quote.lastValidBlockHeight){display('This quote expired. Review again for the current price and fees.');return;}
      assertOwner(owner);
      const signed=await wallet.sign(decoded(quote.wire),owner);
      assertOwner(owner);
      if(signed.length!==decoded(quote.wire).length)throw Error('The wallet returned a different transaction format. Review again.');
      s.pending={wire:encoded(signed),id:transactionId(signed),permit:quote.permit,height:quote.lastValidBlockHeight,stage};
      save(owner,s);
      await settle(owner,s,true);
    }
    async function locked(callback){
      if(busy)return;
      const owner=wallet.address;
      if(!owner){wallet.connect();return;}
      if(!navigator.locks){display('Use a current browser with Web Locks support to submit a launch.');return;}
      busy=true;display();
      try {await navigator.locks.request(mainKey(owner),{ifAvailable:true},async lock=>{
        if(!lock)throw Error('A launch is already open in another tab.');
        await callback(owner);
      });}
      catch(e){display(e.message || 'Wallet request did not complete.');}
      finally{busy=false;if(panel.isConnected){action.disabled=false;reset.hidden=!(wallet.address && read(wallet.address) && !read(wallet.address).pending);}}
    }
    action.onclick=()=>locked(advance);
    panel.querySelector('[data-recover]').onclick=()=>locked(async owner=>{
      const record=panel.querySelector('[data-record]').value.trim();
      if(!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(record))throw Error('Enter the finalized artwork transaction signature.');
      const current=read(owner);
      if(current?.pending)throw Error('Check your pending transaction first.');
      if(current?.record && current.record!==record)throw Error('Finish or discard the current draft before recovering another launch.');
      const saved=await api('recover',{record});
      assertOwner(owner);
      if(saved.draft.owner!==owner)throw Error('Connect the wallet that signed the artwork.');
      save(owner,saved);preview=null;restore(saved.draft);display('Launch restored from its on-chain artwork.');
    });
    reset.onclick=()=>locked(async owner=>{
      if(read(owner)?.pending)return;
      if(!confirm('Clear the saved launch from this browser? Any confirmed transactions remain public.'))return;
      localStorage.removeItem(mainKey(owner));preview=null;display();
    });
    function edit(){if(!busy && preview){preview=null;display();}}
    const form=panel.closest('.lay');form?.addEventListener('input',edit);
    function sync(){if(!busy){preview=null;lastOwner=undefined;display();}}
    window.addEventListener('satglyph-account',sync);
    window.addEventListener('storage',sync);display();
    return ()=>{form?.removeEventListener('input',edit);window.removeEventListener('satglyph-account',sync);window.removeEventListener('storage',sync);};
  }
  return {api,mount};
})();
