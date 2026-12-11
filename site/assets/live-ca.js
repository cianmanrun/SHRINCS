(() => {
  const header = document.querySelector('#hca');
  const full = document.querySelector('#hca-f');
  const short = document.querySelector('#hca-s');
  const footer = document.querySelector('#ftca');
  const placeholder = document.querySelector('#ft-ca-empty');
  const url = 'https://satglyph-launch.vercel.app/api/official-ca';
  let pending = false;

  function apply({ca, revision}) {
    if (!/^[a-f0-9]{40}$/.test(revision) || typeof ca !== 'string' ||
        (ca !== '' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ca))) return;
    if (header.dataset.revision === revision) return;
    header.dataset.revision = revision;
    header.dataset.ca = ca;
    header.title = ca ? 'Copy ' + ca : 'Official contract address pending';
    full.textContent = ca || 'TBA';
    short.textContent = ca ? ca.slice(0,4) + '…' + ca.slice(-4) : 'TBA';
    footer.textContent = ca ? 'CA ' + ca : '';
    footer.hidden = !ca;
    placeholder.hidden = !!ca;
  }

  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    try {
      const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(8500)});
      if (response.ok) apply(await response.json());
    } catch { /* Keep the last confirmed value and retry on the next tick. */ }
    finally { pending = false; }
  }

  footer.addEventListener('click', () => header.click());
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  refresh();
  setInterval(refresh, 2500);
})();
