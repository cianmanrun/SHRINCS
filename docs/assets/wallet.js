(() => {
  const trigger = document.querySelector('#connect');
  const dialog = document.querySelector('#wallet-dialog');
  const list = dialog.querySelector('.wallet-options');
  const status = dialog.querySelector('[role=status]');
  const wallets = new Set();
  let active = null, address = '', unsubscribe, busy = false;
  function sync(wallet, accounts) {
    unsubscribe?.();
    unsubscribe = undefined;
    const account = accounts.find(a => a.chains.includes('solana:devnet'));
    active = account ? wallet : null;
    address = account?.address || '';
    trigger.textContent = address ? address.slice(0,4)+'…'+address.slice(-4) : 'Connect wallet';
    trigger.title = address || 'Connect a Solana Devnet wallet';
    window.dispatchEvent(new Event('satglyph-account'));
    if(active) unsubscribe = wallet.features['standard:events']?.on('change', changes => {
      if(changes.accounts) {sync(wallet, changes.accounts); render();}
    });
  }
  function option(label, action) {
    const button = document.createElement('button');
    button.type = 'button'; button.className='bt ol'; button.textContent=label; button.disabled=busy;
    button.onclick = async () => {
      if(busy) return;
      busy=true; render(); status.textContent='Waiting for wallet…';
      try { await action(); if(active) dialog.close(); }
      catch {status.textContent='Wallet request did not complete. You can try again.';}
      finally {busy=false; render(false);}
    };
    list.append(button);
  }
  function render(update=true) {
    list.replaceChildren();
    if(active) {
      if(update) status.textContent=address;
      option('Disconnect',async()=>{
        await active.features['standard:disconnect']?.disconnect();
        sync(null,[]);dialog.close();
      });
      return;
    }
    if(update) status.textContent=wallets.size?'Choose a Solana wallet.':'Open this site in a Solana Devnet wallet browser or install a compatible wallet extension.';
    for(const w of wallets) option(w.name,async()=>{
      const {accounts}=await w.features['standard:connect'].connect();
      sync(w,accounts);
      if(!active) throw Error('No Solana account');
    });
  }
  window.satGlyphWallet = {
    get address(){return address;},
    connect(){trigger.click();},
    async sign(transaction, owner){
      const account=active?.accounts.find(a=>a.address===owner && a.chains.includes('solana:devnet'));
      if(!account || address!==owner) throw Error('Reconnect the wallet shown in the review.');
      const feature=active.features['solana:signTransaction'];
      if(!feature) throw Error('Choose a wallet that supports Solana transaction signing.');
      const [result]=await feature.signTransaction({account,chain:'solana:devnet',transaction});
      return result.signedTransaction;
    }
  };
  const registry = {register(...items) {
    items.filter(w=>w.chains?.some(c=>c==='solana:devnet') && w.features?.['standard:connect']).forEach(w=>wallets.add(w));
    if(dialog.open && !busy) render();
    return ()=>{items.forEach(w=>wallets.delete(w));if(dialog.open && !busy)render();};
  }};
  window.addEventListener('wallet-standard:register-wallet',e=>e.detail(registry));
  window.dispatchEvent(new CustomEvent('wallet-standard:app-ready',{detail:registry}));
  trigger.onclick=()=>{render();dialog.showModal();};
  dialog.querySelector('.wallet-close').onclick=()=>dialog.close();
})();
