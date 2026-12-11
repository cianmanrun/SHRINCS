(() => {
  const explorer = 'https://mempool.shrincsnet.com';
  const stages = {queued:'Queued for painting',waiting:'Waiting for a signet funding check',reserved:'Preparing the painting',signed:'Painting signed',broadcast:'Submitted to SHRINCSnet',confirming:'Painting is confirming',verified:'Verified in one block','multiple-blocks':'Verified across several blocks'};
  const hex = /^[0-9a-f]{64}$/;
  function link(label, url) {
    const a=document.createElement('a'); a.textContent=label; a.href=url; a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  const asTime = unix => new Date(unix*1000).toISOString().replace('T',' ').slice(0,19)+' UTC';
  async function mount(el, coin) {
    const mint=encodeURIComponent(coin.mint);
    const local='/data/proofs/'+mint+'.json', raw='https://raw.githubusercontent.com/cianmanrun/SHRINCS/main/data/proofs/'+mint+'.json';
    const pixels=Array.from(coin.pixels,ch=>parseInt(ch,36)), colors=SatGlyphPixels.colors;
    const status=el.querySelector('[role="status"]'), links=el.querySelector('.acts'), stamp=el.querySelector('[data-check]');
    const readout=el.querySelector('[data-pixel-readout]'), canvas=el.querySelector('canvas');
    let data=null;
    function inspect(i) {
      const row=Math.floor(i/21), col=i%21;
      const tx=data?.rows?.[20-row]?.[col],cell=data?.cells?.[i];
      const label=document.createElement('strong');
      label.textContent='Row '+(row+1)+' · Column '+(col+1);
      const desc=document.createElement('div');
      desc.textContent='Artwork color '+colors[pixels[i]].toUpperCase();
      readout.replaceChildren(label,desc);
      if (cell) {
        const [fee,vsize,height]=cell, rate=fee/vsize, actual=BlockArt.level(rate);
        desc.textContent+=' · Onchain color #'+BlockArt.FEE_COLORS[actual].toUpperCase()+' · '+(actual===pixels[i]?'Match':'Mismatch');
        const metric=document.createElement('div');metric.textContent=fee.toLocaleString('en-US')+' sat / '+vsize.toLocaleString('en-US')+' vB = '+rate.toFixed(3)+' sat/vB';
        const block=data.blocks.find(b=>b.height===height);
        readout.append(metric,link('Block '+height.toLocaleString('en-US'),explorer+'/block/'+block.hash));
      } else {
        const hint=document.createElement('div');hint.textContent=tx?'Transaction assigned. Awaiting pixel evidence.':'Awaiting a painting transaction for this pixel.';readout.append(hint);
      }
      if (tx) readout.append(link('Pixel transaction ↗',explorer+'/tx/'+tx));
    }
    const grid=SatGlyphPixels.grid(canvas,()=>pixels,inspect,i=>Boolean(data?.cells?.[i]));
    const commitment=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(['SatGlyph/paint/v1',coin.mint,coin.launchTx,coin.pixels].join('\n')))),b=>b.toString(16).padStart(2,'0')).join('');
    const valid = d => {
      if (d.network!=='shrincsnet-signet'||d.mint!==coin.mint||d.launchTx!==coin.launchTx||d.commitment!==commitment||!Object.hasOwn(stages,d.stage)) return false;
      if (!Array.isArray(d.blocks)||!d.blocks.every(b=>Number.isSafeInteger(b.height)&&hex.test(b.hash))) return false;
      if (d.rows && !(d.rows.length===21 && d.rows.every(row=>Array.isArray(row)&&row.length===22&&row.every(x=>hex.test(x))))) return false;
      return !d.cells || (d.rows && d.cells.length===441 && d.cells.every(c=>c===null||(Array.isArray(c)&&c.length===3&&c.every(Number.isSafeInteger)&&c[0]>=0&&c[1]>0&&d.blocks.some(b=>b.height===c[2]))));
    };
    const queuedAt=coin.paintingQueue?.queuedAt||coin.createdAt;
    const queued='Solana issuance finalized. Queued for painting'+(queuedAt?' since '+asTime(queuedAt):'')+'.';
    status.textContent=queued;inspect(0);
    const target=new URLSearchParams(location.search).get('pixel');
    if(target!==null&&/^\d{1,3}$/.test(target)&&Number(target)<441){
      grid.select(Number(target));el.scrollIntoView({block:'start'});
    }
    async function refresh() {
      if (!el.isConnected) return;
      let missing=0, found=null;
      try {
        for (const url of [local,raw]) {
          try {
            const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(7000)});
            if (res.status===404) {missing++;continue;}
            if (!res.ok) continue;
            const candidate=await res.json();
            if (!valid(candidate)) throw Error('invalid proof');
            found=candidate;break;
          } catch (err) {if(err.message==='invalid proof') throw err;}
        }
        if (!el.isConnected) return;
        if (found) {
          data=found; links.replaceChildren();
          const count=found.cells?.filter(Boolean).length;
          let message=stages[found.stage];
          if (found.fundingReason==='no-confirmed-input') message='Waiting for signet funds: the painter has no confirmed spendable input';
          if (found.fundingReason==='input-too-small') message='Waiting for signet funds: the confirmed input is too small for this artwork';
          if(found.recovery?.retryAfter) message+=' · Retry after '+asTime(found.recovery.retryAfter);
          status.textContent=message+'. '+(count!==undefined?count+' / 441 pixels verified. ':'')+found.confirmed+' / 462 transactions checked.';
          for (const b of found.blocks) links.append(link('Block '+b.height.toLocaleString('en-US'),explorer+'/block/'+b.hash));
          if (found.rows) links.append(link('Transaction manifest',raw));
        } else if (!data) status.textContent=queued+(missing===2?' The painter has not published a manifest yet.':' Painting service temporarily unavailable.');
        stamp.textContent=(data?.checkedAt?'Painter checked '+asTime(data.checkedAt)+' · ':'')+'Page checked '+asTime(Date.now()/1000);
        if(!found && data) stamp.textContent+=' · Showing last available receipt';
        grid.draw(); inspect(grid.index());
      } catch {
        data=null;links.replaceChildren();grid.draw();inspect(grid.index());status.textContent='The receipt could not be matched to this artwork.';
      }
      if (el.isConnected) setTimeout(refresh,60000);
    }
    await refresh();
  }
  window.SatGlyphProof={mount};
})();