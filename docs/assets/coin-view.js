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
    if (!/^[0-9a-i]{441}$/.test(coin.pixels)) return coin.image;
    const canvas = document.createElement('canvas');
    const tile = 25;
    canvas.width = canvas.height = 21 * tile;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101211';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    Array.from(coin.pixels).forEach((index, i) => {
      ctx.fillStyle = '#' + window.BlockArt.FEE_COLORS[parseInt(index,36)];
      ctx.fillRect((i%21)*tile+1, Math.floor(i/21)*tile+1, tile-2, tile-2);
    });
    return canvas.toDataURL('image/png');
  }
  function card(c, href, route) {
    const network = c.network === 'devnet' ? 'Devnet' : 'Finalized';
    return `<a class="cc" href="${safe(href)}" ${route ? 'data-go="'+safe(route)+'"' : ''}>
      <div class="cc-img"><img src="${safe(artwork(c))}" alt="${safe(c.name)} pixel artwork" loading="lazy"></div>
      <div class="cc-t"><div class="coin-name"><div class="cc-n">${safe(c.name)}</div><div class="cc-s">$${safe(c.symbol)}</div></div><div class="cc-m"><span aria-label="Market cap unavailable">—</span><small>mcap${c.network==='devnet'?' · Devnet':''}</small></div></div>
      <div class="cc-f"><span class="chip">${network}</span><time title="${c.createdAt?safe(formatTime(c.createdAt)):''}">${age(c.createdAt)}</time></div></a>`;
  }
  function detail(app, c, copy) {
    const devnet = c.network === 'devnet';
    const suffix = devnet ? '?cluster=devnet' : '';
    const explorer = (kind, id) => 'https://explorer.solana.com/'+kind+'/'+encodeURIComponent(id)+suffix;
    const external = (text, href, css='') => `<a class="${css}" href="${safe(href)}" target="_blank" rel="noopener noreferrer">${safe(text)}</a>`;
    const image = safe(artwork(c));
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
    const fees = Number.isInteger(c.fee) && Number.isInteger(c.artFee) ? row('Network fees',safe(((c.fee+c.artFee)/1e9).toFixed(6))+' SOL') : '';
    const reward = c.holderReward === false ? 'Off' : c.holderReward === true ? 'On' : 'Unverified';
    app.innerHTML=`<section class="pg coin-page"><div class="wrap">
      <div class="ch"><img src="${image}" alt="${safe(c.name)} pixel artwork"><div class="coin-identity"><div class="coin-status"><span class="chip">Finalized${devnet?' · Devnet':''}</span></div><h1 class="${c.name.length>15?'long-title':''}">${safe(c.name)}<span>$${safe(c.symbol)}</span></h1>
      <button type="button" class="ca coin-mint" title="Copy the mint">${safe(c.mint)}</button></div>
      <div class="acts">${devnet?external('Issuance transaction',explorer('tx',c.launchTx),'bt gd'):external('Trade on pump.fun','https://pump.fun/coin/'+encodeURIComponent(c.mint),'bt gd')}
      ${external('Solscan','https://solscan.io/token/'+encodeURIComponent(c.mint)+suffix,'bt ol')}</div></div>
      <div class="facts">${fact('Market cap','—','Market data unavailable')}${fact('Solana slot',c.slot?.toLocaleString('en-US') ?? '—')}${fact('Transactions',c.record && c.launchTx ? 2 : '—','Artwork record and token issuance')}${fact('Launched',age(c.createdAt),c.createdAt?formatTime(c.createdAt):'')}</div>
      <div class="cg"><div class="box bbox"><h3>The block</h3><p>${safe(c.description)}${c.description?' ':''}The tiles below reproduce the artwork recorded on Solana.</p>
      <ol class="steps">${steps}</ol><div class="bview"><img src="${image}" alt="21 by 21 pixel artwork for ${safe(c.name)}"><div class="blabel"><span>21 × 21 pixels</span><span class="qs">Recorded artwork</span></div></div></div>
      <div class="box"><h3>Holder rewards</h3><p>${c.holderReward===false?'The creator launched this token with pump.fun holder rewards turned off.':c.holderReward===true?'The creator enabled pump.fun holder rewards at launch.':'The issuance record does not specify a holder reward setting.'}</p>
      <div class="kv">${row('Holder rewards',reward)}${row('Network',devnet?'Solana Devnet':'Solana')}${row('Launch venue','pump.fun')}</div></div>
      <div class="box"><h3>Launch</h3><div class="kv">${row('Venue','pump.fun')}${proof('Launched by',c.creator,'address')}${c.createdAt?row('Launch time',safe(formatTime(c.createdAt))):''}${proof('Artwork record',c.record,'tx')}${proof('Issuance',c.launchTx,'tx')}${fees}</div></div></div></div></section>`;
    app.querySelector('.coin-mint').onclick=()=>copy(c.mint,'Mint address copied');
  }
  window.SatGlyphCoin = {card,detail};
})();
