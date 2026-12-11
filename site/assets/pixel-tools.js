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
    return {draw, index:() => index, select:i=>{if(Number.isInteger(i)&&i>=0&&i<441)move(i,false);}};
  }

  function edit(state, apply) {

    const dlg = document.createElement('dialog');
    dlg.className = 'pixel-dialog'; dlg.setAttribute('aria-labelledby','pixel-edit-title');
    dlg.innerHTML = `<form method="dialog"><header><h3 id="pixel-edit-title">Edit pixels</h3><button class="bt sm ol" value="cancel">Close</button></header>
      <p>Choose a fee color, then tap a square. Use the arrow keys and Enter on a keyboard.</p>
      <div class="edit-tools"><label>Tool <select data-tool><option value="brush">Brush</option><option value="fill">Flood fill</option><option value="pick">Eyedropper</option></select></label><label><input type="checkbox" data-mirror> Mirror brush</label><label>Start from <select data-template><option value="">Choose a template</option><option value="sprout">Sprout</option><option value="crescent">Crescent</option><option value="beacon">Beacon</option></select></label></div>
      <div class="edit-panes"><div><small>Edited artwork</small><canvas class="pixel-grid" aria-label="Edit artwork grid"></canvas></div>
      <div data-original><small>Uploaded image</small><img alt="Original uploaded artwork"></div></div>
      <div class="edit-tools"><button type="button" data-pin>Pin brush color</button><label><input type="checkbox" data-custom> My palette</label></div><div class="pixel-palette" aria-label="Fee colors"></div><p data-selection aria-live="polite"></p>
      <div class="acts"><button class="bt sm ol" type="button" data-undo>Undo</button><button type="button" class="bt sm ol" data-redo>Redo</button>
      <button class="bt sm gd" value="apply">Apply pixels</button></div></form>`;
    const values = state.lv ? state.lv.slice() : Array(441).fill(0), history = [], future = [];
    let brush = 0, index = 0;
    const undo = dlg.querySelector('[data-undo]'), label = dlg.querySelector('[data-selection]');
    const palette = dlg.querySelector('.pixel-palette');
    const tool=dlg.querySelector('[data-tool]'), mirror=dlg.querySelector('[data-mirror]'), redo=dlg.querySelector('[data-redo]');
    const custom=dlg.querySelector('[data-custom]'), pin=dlg.querySelector('[data-pin]');
    let pins=[];
    try {const saved=JSON.parse(localStorage.getItem('satglyph.palette.v1'));if(Array.isArray(saved))pins=saved.filter(v=>Number.isInteger(v)&&v>=0&&v<19);} catch {}
    function choose(i){brush=i;Array.from(palette.children).forEach((btn,n)=>{btn.setAttribute('aria-pressed',String(n===i));btn.hidden=custom.checked&&!pins.includes(n);});describe();}
    function commit(next){
      if(next.every((v,i)=>v===values[i]))return;
      history.push(values.slice());if(history.length>100)history.shift();future.length=0;values.splice(0,441,...next);
    }
    if (state.sourceImage) dlg.querySelector('img').src = state.sourceImage;
    else dlg.querySelector('[data-original]').remove();
    function describe() {
      label.textContent = 'Row ' + (Math.floor(index/size)+1) + ' · Column ' + (index%size+1) + ' · Brush ' + colors[brush].toUpperCase();
      undo.disabled = !history.length;redo.disabled=!future.length;
      pin.textContent=pins.includes(brush)?'Unpin brush color':'Pin brush color';
      custom.disabled=!pins.length;
    }
    colors.forEach((color,i) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.style.background = color;
      btn.title = 'Fee color ' + i + ' · ' + color;
      btn.setAttribute('aria-label',btn.title); btn.setAttribute('aria-pressed',String(i===brush));
      btn.onclick = () => choose(i);
      palette.append(btn);
    });
    const board = grid(dlg.querySelector('canvas'), () => values, (i,paint) => {
      index = i;
      if(paint){
        if(tool.value==='pick'){if(!pins.includes(values[i]))custom.checked=false;choose(values[i]);tool.value='brush';}
        else {
          const next=values.slice(), old=values[i];
          if(tool.value==='fill' && old!==brush){
            const stack=[i];next[i]=brush;
            while(stack.length){
              const at=stack.pop(), x=at%21;
              for(const j of [x?at-1:-1,x<20?at+1:-1,at-21,at+21]){
                if(j>=0&&j<441&&next[j]===old){next[j]=brush;stack.push(j);}
              }
            }
          }else if(tool.value==='brush'){
            next[i]=brush;if(mirror.checked)next[i-i%21+20-i%21]=brush;
          }
          commit(next);
        }
      }
      describe();
    });
    function replay(from,to){if(!from.length)return;to.push(values.slice());values.splice(0,441,...from.pop());board.draw();describe();}
    undo.onclick=()=>replay(history,future);redo.onclick=()=>replay(future,history);
    pin.onclick=()=>{
      pins=pins.includes(brush)?pins.filter(v=>v!==brush):[...pins,brush];
      try{localStorage.setItem('satglyph.palette.v1',JSON.stringify(pins));}catch{}
      if(!pins.length)custom.checked=false;choose(custom.checked&&!pins.includes(brush)?pins[0]:brush);
    };
    custom.onchange=()=>choose(custom.checked&&!pins.includes(brush)?pins[0]:brush);
    dlg.querySelector('[data-template]').onchange=e=>{
      const id=e.target.value;if(!id)return;const next=Array(441).fill(0);
      for(let y=0;y<21;y++)for(let x=0;x<21;x++){
        const d=(cx,cy)=>Math.hypot(x-cx,y-cy);let v=0;
        if(id==='crescent')v=d(10,10)<8.6&&d(13,7)>7.2?(y<12?16:11):0;
        if(id==='sprout')v=(x===10&&y>=9&&y<=17)?10:((x-6)**2/16+(y-7-(x-6)*.5)**2/5<1?15:((x-14)**2/17+(y-6+(x-14)*.5)**2/6<1?18:0));
        if(id==='beacon')v=(y>=9&&y<=17&&Math.abs(x-10)<=1+(y-9)/4)?(y%4<2?14:7):(y>=6&&y<=8&&Math.abs(x-10)<=2?18:(y>=3&&y<=5&&Math.abs(x-10)<=y-3?12:0));
        next[y*21+x]=v;
      }
      commit(next);board.draw();describe();e.target.value='';
    };
    describe();
    dlg.addEventListener('close', () => {if (dlg.returnValue==='apply') apply(values);dlg.remove();},{once:true});
    document.body.append(dlg);dlg.showModal();
  }
  window.SatGlyphPixels = {grid, edit, colors};
})();