(() => {
  const root = 'https://raw.githubusercontent.com/cianmanrun/SHRINCS/main/data/proofs/';
  const explorer = 'https://mempool.shrincsnet.com';
  const stages = { waiting:'Waiting for signet funding', reserved:'Preparing the painting', signed:'Painting signed', broadcast:'Submitted to SHRINCSnet', confirming:'Painting is confirming', verified:'Verified in one block', 'multiple-blocks':'Verified across several blocks' };
  function link(label, url) {
    const a = document.createElement('a');
    a.textContent = label; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  async function mount(el, coin) {
    const url = root + encodeURIComponent(coin.mint) + '.json';
    const status = el.querySelector('[role="status"]'), links = el.querySelector('.acts');
    async function refresh() {
      if (!el.isConnected) return;
      try {
        const candidates = [url, 'https://cianmanrun.github.io/SHRINCS/data/proofs/' + encodeURIComponent(coin.mint) + '.json'];
        let data, missing = false;
        for (const endpoint of candidates) {
          try {
            const res = await fetch(endpoint, {cache:'no-store', signal:AbortSignal.timeout(12000)});
            if (res.ok) { data = await res.json(); break; }
            if (res.status === 404) missing = true;
          } catch { /* Try the alternate public host. */ }
        }
        if (!data) {
          status.textContent = missing ? 'Awaiting a painting record.' : 'The proof service is unavailable. Checking again shortly.';
        } else {
          const input = ['SatGlyph/paint/v1',coin.mint,coin.launchTx,coin.pixels].join('\n');
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)));
          const hex = Array.from(hash, b=>b.toString(16).padStart(2,'0')).join('');
          if (data.network !== 'shrincsnet-signet' || data.mint !== coin.mint || data.launchTx !== coin.launchTx || data.commitment !== hex || !Object.hasOwn(stages,data.stage)) throw Error();
          links.replaceChildren();
          const blocks = data.blocks || [];
          if (!blocks.every(b=>Number.isSafeInteger(b.height) && /^[a-f0-9]{64}$/.test(b.hash))) throw Error();
          status.textContent = stages[data.stage] + '. ' + (Number.isInteger(data.confirmed) ? data.confirmed + ' of 462 transactions checked.' : '');
          if (data.confirmed === 462 && ['verified','multiple-blocks'].includes(data.stage)) status.textContent += ' All 441 pixel colors match the Solana artwork.';
          for (const block of blocks) links.append(link('Block ' + block.height.toLocaleString('en-US'), explorer + '/block/' + block.hash));
          if (data.rows) links.append(link('View transaction manifest',url));
        }
      } catch { links.replaceChildren(); status.textContent = 'The proof could not be checked against this artwork.'; }
      if (el.isConnected) setTimeout(refresh, 60000);
    }
    await refresh();
  }
  window.SatGlyphProof = {mount};
})();