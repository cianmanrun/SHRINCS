(() => {
  const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const short = value => value.slice(0, 4) + '…' + value.slice(-4);
  const formatTime = seconds => new Date(seconds * 1000).toLocaleString('en-GB', {timeZone:'UTC',dateStyle:'medium',timeStyle:'short'}) + ' UTC';
  function age(seconds) {
    if (!seconds) return '—';
    const n = Math.max(0, Math.floor((Date.now()/1000 - seconds)/60));
    if (n < 1) return 'Just now';
    if (n < 60) return n + 'm ago';
    return n < 1440 ? Math.floor(n/60) + 'h ago' : Math.floor(n/1440) + 'd ago';
  }
  function artwork(coin) {
    const label = safe(coin.name + ' pixel artwork');
    if (!/^[0-9a-i]{441}$/.test(coin.pixels)) return `<img src="${safe(coin.image)}" alt="${label}">`;
    const tiles = Array.from({length:19}, () => []);
    Array.from(coin.pixels).forEach((value, index) => {
      const column = index % 21, row = Math.floor(index / 21);
      tiles[parseInt(value,36)].push(`M${column} ${row}h1v1h-1z`);
    });
    const fills = tiles.map((paths,index) => paths.length
      ? `<path fill="#${window.BlockArt.FEE_COLORS[index]}" d="${paths.join('')}"/>` : '').join('');
    const lines = Array.from({length:20}, (_,i) => `M${i+1} 0v21M0 ${i+1}h21`).join('');
    return `<svg class="coin-pixels" viewBox="0 0 21 21" role="img" aria-label="${label}" shape-rendering="crispEdges">${fills}<path class="pixel-lines" d="${lines}" fill="none" stroke="#101211" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function card(c, href, route) {
    const network = 'Finalized';
    return `<a class="cc" href="${safe(href)}" ${route ? 'data-go="'+safe(route)+'"' : ''}>
      <div class="cc-img">${artwork(c)}</div>
      <div class="cc-t"><div class="coin-name"><div class="cc-n">${safe(c.name)}</div><div class="cc-s">$${safe(c.symbol)}</div></div><div class="cc-m"><span>${safe(c.quote || (c.holderReward===false?'SOL':'—'))}</span><small>pair</small></div></div>
      <div class="cc-f"><span class="chip">${network}</span><time title="${c.createdAt?safe(formatTime(c.createdAt)):''}">${age(c.createdAt)}</time></div></a>`;
  }
  function detail(app, c, copy) {
    const explorer = (kind, id) => 'https://explorer.solana.com/'+kind+'/'+encodeURIComponent(id);
    const external = (text, href, css='') => `<a class="${css}" href="${safe(href)}" target="_blank" rel="noopener noreferrer">${safe(text)}</a>`;
    const image = artwork(c);
    const market = 'https://pump.fun/coin/'+encodeURIComponent(c.mint);
    const fact = (label, value, title='') => `<div><i>${label}</i><b title="${safe(title)}">${safe(value)}</b></div>`;
    const row = (label, html) => `<div><span>${label}</span><span>${html}</span></div>`;
    const proof = (label, id, kind) => id ? row(label, external(short(id), explorer(kind,id),'mono')) : '';
    const milestones = [
      ['Picture compiled','The source image was sampled into a 21 × 21 grid.',c.pixels],
      ['Artwork recorded','The signed artwork transaction contains the encoded pixels.',c.record],
      ['Artwork finalized','Solana confirmed the artwork record.',c.artSlot],
      ['Mint created','The creator signed the pump.fun creation transaction.',c.launchTx],
      ['Issuance finalized','The creation transaction reached finality on Solana.',c.slot],
      ['Metadata linked','The mint references the metadata for this artwork.',c.record && c.launchTx],
      ['Listed on SatGlyph','The launch passed the board’s issuance checks.',c.launchTx]
    ];
    const steps = milestones.map(([name, desc, verified],index)=>`<li class="${verified?'done':'later'}"><span class="tile"></span><details ${index===milestones.length-1?'open':''}><summary><b>${name}</b></summary><small>${desc}</small></details></li>`).join('');
    const fees = Number.isInteger(c.fee) && Number.isInteger(c.artFee) ? row('Network fees',safe(((c.fee+c.artFee+(c.swapFee||0))/1e9).toFixed(9).replace(/0+$/,''))+' SOL') : '';
    const reward = c.holderReward === false ? 'Off' : c.holderReward === true ? 'On' : 'Unverified';
    app.innerHTML=`<section class="pg coin-page"><div class="wrap">
      <div class="ch">${image}<div class="coin-identity"><div class="coin-status"><span class="chip">Finalized</span></div><h1 class="${c.name.length>15?'long-title':''}">${safe(c.name)}<span>$${safe(c.symbol)}</span></h1>
      <button type="button" class="ca coin-mint" title="Copy the mint">${safe(c.mint)}</button></div>
      <div class="coin-market"><div class="acts">${external('Trade on pump.fun',market,'bt gd')}
      ${external('Solscan','https://solscan.io/token/'+encodeURIComponent(c.mint),'bt ol')}</div></div></div>
      <div class="facts">${fact('Trading pair',c.quote || (c.holderReward===false?'SOL':'Unverified'))}${fact('Solana slot',c.slot?.toLocaleString('en-US') ?? '—')}${fact('Transactions',c.record && c.launchTx ? (c.swapTx?3:2) : '—','Finalized launch transactions')}${fact('Launched',age(c.createdAt),c.createdAt?formatTime(c.createdAt):'')}</div>
      <div class="cg"><div class="box bbox"><h3>The block</h3><p>${safe(c.description)}${c.description?' ':''}The tiles below reproduce the artwork recorded on Solana.</p>
      <ol class="steps">${steps}</ol><section data-signet-proof><h3>Post-quantum painting</h3><p>The painting uses SHRINCS signatures on an experimental Bitcoin signet. Each of the 441 pixel transactions sets one color. Another 21 transactions complete the rows.</p><p role="status">Checking the painting record…</p><small data-check></small><p>Select a square to inspect its transaction. Verified pixels light up as their receipts arrive.</p><canvas class="pixel-grid" aria-label="Inspect pixel transactions. Use the arrow keys to select a square."></canvas><div data-pixel-readout aria-live="polite"></div><div class="acts"></div></section></div>
      <div class="box"><h3>Holder rewards</h3><p>${c.holderReward===false?'The creator launched this token with pump.fun holder rewards turned off.':c.quote==='WBTC' && c.holderReward===true?'The WBTC pair routes the full 1% creator fee to the holder rewards account. Pump.fun handles WBTC payouts to eligible holders.':c.holderReward===true?'The creator enabled pump.fun holder rewards at launch.':'The issuance record does not specify a holder reward setting.'}</p>
      <div class="kv">${row('Holder rewards',reward)}${row('Pair',safe(c.quote || (c.holderReward===false?'SOL':'Unverified')))}${c.rewardAddress?proof('Rewards account',c.rewardAddress,'address'):''}${row('Network','Solana mainnet')}${row('Launch venue','pump.fun')}</div></div>
      <div class="box"><h3>Launch</h3><div class="kv">${row('Venue','pump.fun')}${row('Creator collection', '<a href="/creator/'+encodeURIComponent(c.creator)+'/">'+safe(short(c.creator))+'</a>')}${proof('Launched by',c.creator,'address')}${c.createdAt?row('Launch time',safe(formatTime(c.createdAt))):''}${proof('Artwork record',c.record,'tx')}${proof('Issuance',c.launchTx,'tx')}${c.swapTx?proof('SOL to WBTC',c.swapTx,'tx'):''}${row('First buy',safe((c.firstBuyLamports||0)/1e9)+' SOL')}${c.firstBuyTokens?row('Tokens bought',safe(c.firstBuyTokens)+' '+safe(c.symbol)):''}${c.x && /^https:\/\/x\.com\/[\w]{1,15}\/?$/.test(c.x)?row('Project X',external(c.x,c.x)):''}${fees}</div></div></div></div></section>`;
    window.SatGlyphProof.mount(app.querySelector('[data-signet-proof]'),c);
    app.querySelector('.coin-mint').onclick=()=>copy(c.mint,'Mint address copied');
  }
  window.SatGlyphCoin = {card,detail,artwork};
})();
