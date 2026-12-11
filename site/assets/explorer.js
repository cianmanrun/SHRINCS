(() => {
  const base='/api/v1/', mempool='https://mempool.shrincsnet.com';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cut=s=>s.slice(0,6)+'…'+s.slice(-5);
  const date=n=>n?new Date(n*1000).toLocaleString('en-GB',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'})+' UTC':'—';
  const labels={queued:'Queued',waiting:'Awaiting funding check',reserved:'Preparing',signed:'Signed',broadcast:'Broadcast',confirming:'Confirming',verified:'Verified','multiple-blocks':'Verified across blocks'};
  const final=a=>['verified','multiple-blocks'].includes(a.stage);
  const project=a=>'/coin/'+a.mint+'/';
  const creator=a=>'/creator/'+a.creator+'/';
  const anchor=(url,label)=>'<a href="'+esc(url)+'">'+esc(label)+'</a>';
  async function json(url) {
    const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(14000)});
    if(!r.ok)throw Error('Record unavailable');
    return r.json();
  }
  function empty(el,text){const p=document.createElement('p');p.className='ex-empty';p.textContent=text;el.replaceChildren(p);}
  function cards(artworks) {
    return '<div class="ex-cards">'+artworks.map(a=>'<article><a class="ex-art" href="'+project(a)+'">'+SatGlyphCoin.artwork(a)+'<span><strong>'+esc(a.name)+'</strong><small>$'+esc(a.symbol)+'</small></span></a><div class="ex-meta">'+anchor(creator(a),cut(a.creator))+'<span>'+esc(labels[a.stage]||a.stage)+'</span></div></article>').join('')+'</div>';
  }
  async function mount(app,owner='') {
    const params=new URLSearchParams(location.search);
    const isProfile=!!owner,block=params.get('block');
    let tab=block?'blocks':params.get('tab')||'artworks';
    if(isProfile||!['artworks','blocks','queue','activity'].includes(tab))tab='artworks';
    app.innerHTML='<section class="pg ex"><div class="wrap"><div class="ph"><h1 class="h2">'+(isProfile?'Creator collection.':'Block art explorer.')+'</h1><p>'+ (isProfile?'Artwork issued by this Solana wallet.':'Trace an artwork from its Solana launch to the transactions that painted it.')+'</p></div><div data-ex-body aria-busy="true"><p role="status">Loading indexed records…</p></div></div></section>';
    const body=app.querySelector('[data-ex-body]');
    try {
      const catalog=await json(base+'catalog.json');if(!body.isConnected)return;
      const all=catalog.artworks, works=isProfile?all.filter(a=>a.creator===owner):all;
      const byMint=new Map(all.map(a=>[a.mint,a]));
      const stats=(n,label)=>'<div><b>'+n.toLocaleString('en-US')+'</b><small>'+label+'</small></div>';
      body.innerHTML=(isProfile?'<div class="ex-wallet">'+esc(owner)+' · '+anchor('https://explorer.solana.com/address/'+encodeURIComponent(owner),'View wallet')+'</div>':'')+
        '<div class="ex-stats">'+stats(works.length,'Indexed launches')+stats(isProfile?works.filter(final).length:new Set(works.map(a=>a.creator)).size,isProfile?'Verified paintings':'Creator wallets')+stats(works.reduce((n,a)=>n+a.verifiedPixels,0),'Verified pixels')+'</div>'+
        (isProfile?'':'<div class="ex-tabs" aria-label="Explorer views">'+['Artworks','Blocks','Queue','Activity'].map(t=>'<button type="button" data-tab="'+t.toLowerCase()+'">'+t+'</button>').join('')+'</div>')+
        '<label class="fl ex-search">Search<input class="fi" type="search" placeholder="Name, ticker, wallet, block or transaction ID"></label><div data-ex-results aria-live="polite"></div><p class="ex-foot">'+anchor('/docs/#public-records','Public API & verification')+'</p>';
      body.removeAttribute('aria-busy');
      const input=body.querySelector('input'), result=body.querySelector('[data-ex-results]');
      input.value=block||params.get('q')||'';
      let revision=0;
      const search=a=>[a.name,a.symbol,'$'+a.symbol,a.mint,a.creator,a.launchTx,labels[a.stage]].join(' ').toLowerCase();
      async function blockView(b) {
        result.innerHTML='<div class="ex-block"><h3>Block '+b.height.toLocaleString('en-US')+'</h3><p>'+anchor(mempool+'/block/'+b.hash,b.hash)+'</p><p>'+b.pixels+' verified artwork pixels in this block. Bright tiles show their positions in each artwork.</p><div data-block-maps></div></div>';
        const maps=result.querySelector('[data-block-maps]');
        for(const mint of b.paintings){
          const a=byMint.get(mint),figure=document.createElement('figure');maps.append(figure);
          figure.innerHTML='<figcaption>'+anchor(project(a),a.name)+'</figcaption>';
          try{
            const proof=await json(a.proofUrl);if(!maps.isConnected)return;
            const cv=document.createElement('canvas');cv.width=cv.height=210;cv.setAttribute('role','img');
            let count=0;const ctx=cv.getContext('2d');
            for(let i=0;i<441;i++){
              const on=proof.cells?.[i]?.[2]===b.height && proof.blocks.some(bl=>bl.height===b.height&&bl.hash===b.hash);
              if(on)count++;ctx.fillStyle=on?SatGlyphPixels.colors[parseInt(a.pixels[i],36)]:'#242626';
              ctx.fillRect((i%21)*10,Math.floor(i/21)*10,9,9);
            }
            cv.setAttribute('aria-label',count+' verified artwork pixels in block '+b.height);figure.prepend(cv);
            figure.querySelector('figcaption').append(' · '+count+' pixels');
          }catch{figure.append('Pixel evidence temporarily unavailable.');}
        }
      }
      async function render() {
        const turn=++revision;const query=input.value.trim(),q=query.toLowerCase();
        body.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
        if(!isProfile && /^([0-9a-f]{64}|[1-9A-HJ-NP-Za-km-z]{64,88})$/i.test(query) && !catalog.blocks.some(b=>b.hash===q)) {
          empty(result,'Looking up transaction…');
          try{
            const id=/^[0-9a-f]{64}$/i.test(query)?q:query;
            const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
            const key=(new Uint8Array(hash)[0]>>4).toString(16);
            const records=(await json(base+'transactions/'+key+'.json'))[id]||[];
            if(turn!==revision||!result.isConnected)return;
            if(!records.length){empty(result,'No indexed transaction matches this ID.');return;}
            result.innerHTML=records.map(r=>{const a=byMint.get(r.mint);
              const detail=r.kind==='Pixel'?' · Row '+r.row+' · Column '+r.column:'';
              const evidence=r.block?' · '+anchor('/explorer/?block='+r.block,'Block '+r.height)+' · '+(r.fee/r.vsize).toFixed(3)+' sat/vB':'';
              return '<div class="ex-block"><h3>'+esc(r.kind)+detail+'</h3><p>'+anchor(project(a)+(r.column?'?pixel='+((r.row-1)*21+r.column-1):''),a.name)+evidence+'</p><p>'+anchor((r.network==='solana'?'https://explorer.solana.com':mempool)+'/tx/'+id,id)+'</p></div>';}).join('');
          }catch{if(turn===revision)empty(result,'Could not load the transaction index. Retry your search.');}
          return;
        }
        if(!isProfile && (tab==='blocks'||catalog.blocks.some(b=>b.hash===q||String(b.height)===q))){
          const bs=catalog.blocks.filter(b=>!q||b.hash.includes(q)||String(b.height).includes(q)||b.paintings.some(m=>search(byMint.get(m)).includes(q)));
          if(bs.length===1 && q){await blockView(bs[0]);return;}
          if(!bs.length){empty(result,'No indexed SHRINCSnet block matches.');return;}
          result.innerHTML='<div class="ex-list">'+bs.map(b=>'<a href="/explorer/?block='+b.hash+'"><strong>Block '+b.height.toLocaleString('en-US')+'</strong><span>'+b.pixels+' verified pixels · '+b.paintings.length+' artwork'+(b.paintings.length===1?'':'s')+'</span><small>'+cut(b.hash)+'</small></a>').join('')+'</div>';return;
        }
        let matches=works.filter(a=>!q||search(a).includes(q));
        if(tab==='activity'){
          if(!matches.length){empty(result,'No matching activity.');return;}
          const week=Date.now()/1000-7*86400, measured=matches.filter(a=>a.networkFeesLamports!==null);
          const fees=measured.reduce((n,a)=>n+a.networkFeesLamports,0);
          const events=matches.flatMap(a=>[{a,when:a.createdAt,kind:'Token issued',sig:a.launchTx},{a,when:a.artAt,kind:'Artwork recorded',sig:a.record}])
            .filter(e=>e.when&&e.sig).sort((a,b)=>b.when-a.when);
          result.innerHTML='<div class="ex-block"><h3>Solana activity</h3><p>'+matches.filter(a=>a.createdAt>=week).length+' launches in the last 7 days · '+(fees/1e9).toFixed(6)+' SOL in recorded network fees across '+measured.length+' launches.</p></div><div class="ex-list">'+events.map(e=>'<a href="https://explorer.solana.com/tx/'+encodeURIComponent(e.sig)+'"><strong>'+esc(e.a.name)+' · '+e.kind+'</strong><small>'+date(e.when)+'</small></a>').join('')+'</div>';return;
        }
        if(tab==='queue')matches=matches.filter(a=>!final(a)).sort((a,b)=>a.createdAt-b.createdAt);
        if(!matches.length){empty(result,isProfile&&!works.length?'No indexed launches for this wallet.':'No matching records.');return;}
        if(tab==='queue'){
          result.innerHTML='<div class="ex-list">'+matches.map(a=>'<a href="'+project(a)+'"><strong>'+esc(a.name)+'</strong><span>'+esc(a.retryAfter?'Retry scheduled':(labels[a.stage]||a.stage))+' · '+a.confirmed+'/462 transactions checked</span><small>'+(a.retryAfter?'Retry after '+date(a.retryAfter):a.checkedAt?'Checked '+date(a.checkedAt):'Issued '+date(a.createdAt))+'</small></a>').join('')+'</div>';return;
        }
        result.innerHTML=cards(matches);
      }
      function syncURL(){const u=new URL(location.href);u.searchParams.delete('block');u.searchParams.delete('q');u.searchParams.delete('tab');if(input.value.trim())u.searchParams.set('q',input.value.trim());if(tab!=='artworks')u.searchParams.set('tab',tab);history.replaceState(null,'',u);}
      input.oninput=()=>{syncURL();render();};
      for(const b of body.querySelectorAll('[data-tab]'))b.onclick=()=>{tab=b.dataset.tab;input.value='';syncURL();render();};
      await render();
    }catch{if(body.isConnected){body.removeAttribute('aria-busy');empty(body,'The index is temporarily unavailable.');const b=document.createElement('button');b.className='bt sm ol';b.textContent='Retry';b.onclick=()=>mount(app,owner);body.append(b);}}
  }
  window.SatGlyphExplorer={mount};
})();