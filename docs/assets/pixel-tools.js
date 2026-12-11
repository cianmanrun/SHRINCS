(() => {
  const size = 21, unit = 24;
  const colors = BlockArt.FEE_COLORS.slice(0, 19).map(hex => '#' + hex);
  function grid(canvas, read, select, isLit = () => true) {
    let index = 0;
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.height = size * unit;
    canvas.tabIndex = 0;
    function draw() {
      const values = read();
      ctx.fillStyle = '#101211';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      values.forEach((level, i) => {
        ctx.globalAlpha = isLit(i) ? 1 : .22;
        ctx.fillStyle = colors[level];
        ctx.fillRect(i % size * unit + 1, Math.floor(i / size) * unit + 1, unit - 2, unit - 2);
      });
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(index % size * unit + 2, Math.floor(index / size) * unit + 2, unit - 4, unit - 4);
    }
    function move(i, apply) {
      index = i; select(i, apply); draw();
    }
    canvas.addEventListener('click', e => {
      const box = canvas.getBoundingClientRect();
      const cell = (v, span) => Math.min(20, Math.max(0, Math.floor(v / span * size)));
      move(cell(e.clientY - box.top, box.height) * size + cell(e.clientX - box.left, box.width), true);
    });
    canvas.addEventListener('keydown', e => {
      const x = index % size, y = Math.floor(index / size);
      const dest = {ArrowLeft:y*size+Math.max(0,x-1),ArrowRight:y*size+Math.min(20,x+1),
        ArrowUp:Math.max(0,y-1)*size+x,ArrowDown:Math.min(20,y+1)*size+x,Enter:index,' ':index};
      if (!Object.hasOwn(dest,e.key)) return;
      e.preventDefault(); move(dest[e.key], e.key === 'Enter' || e.key === ' ');
    });
    draw();
    return {draw, index:() => index};
  }

  function edit(state, apply) {
    if (!state.lv) return;
    const dlg = document.createElement('dialog');
    dlg.className = 'pixel-dialog'; dlg.setAttribute('aria-labelledby','pixel-edit-title');
    dlg.innerHTML = `<form method="dialog"><header><h3 id="pixel-edit-title">Edit pixels</h3><button class="bt sm ol" value="cancel">Close</button></header>
      <p>Choose a fee color, then tap a square. Use the arrow keys and Enter on a keyboard.</p>
      <div class="edit-panes"><div><small>Edited artwork</small><canvas class="pixel-grid" aria-label="Edit artwork grid"></canvas></div>
      <div data-original><small>Uploaded image</small><img alt="Original uploaded artwork"></div></div>
      <div class="pixel-palette" aria-label="Fee colors"></div><p data-selection aria-live="polite"></p>
      <div class="acts"><button class="bt sm ol" type="button" data-undo>Undo</button>
      <button class="bt sm gd" value="apply">Apply pixels</button></div></form>`;
    const values = state.lv.slice(), history = [];
    let brush = 0, index = 0;
    const undo = dlg.querySelector('[data-undo]'), label = dlg.querySelector('[data-selection]');
    const palette = dlg.querySelector('.pixel-palette');
    if (state.sourceImage) dlg.querySelector('img').src = state.sourceImage;
    else dlg.querySelector('[data-original]').remove();
    function describe() {
      label.textContent = 'Row ' + (Math.floor(index/size)+1) + ' · Column ' + (index%size+1) + ' · Brush ' + colors[brush].toUpperCase();
      undo.disabled = !history.length;
    }
    colors.forEach((color,i) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.style.background = color;
      btn.title = 'Fee color ' + i + ' · ' + color;
      btn.setAttribute('aria-label',btn.title); btn.setAttribute('aria-pressed',String(i===brush));
      btn.onclick = () => {palette.children[brush].setAttribute('aria-pressed','false'); brush=i; btn.setAttribute('aria-pressed','true'); describe();};
      palette.append(btn);
    });
    const board = grid(dlg.querySelector('canvas'), () => values, (i,paint) => {
      index = i;
      if (paint && values[i] !== brush) {history.push([i, values[i]]); values[i] = brush;}
      describe();
    });
    undo.onclick = () => {const last=history.pop(); if (last) values[last[0]]=last[1]; board.draw(); describe();};
    describe();
    dlg.addEventListener('close', () => {if (dlg.returnValue==='apply') apply(values);dlg.remove();},{once:true});
    document.body.append(dlg);dlg.showModal();
  }
  window.SatGlyphPixels = {grid, edit, colors};
})();