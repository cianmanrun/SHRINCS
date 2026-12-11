/* Project the two block faces and the coin from the SatGlyph mark. */
window.mountSatGlyphEmblem = function (holder, region) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-164 -104 328 208');
  svg.setAttribute('aria-hidden','true');
  const faces = [];
  function polygon(points, fill) {
    const el = document.createElementNS(ns,'polygon');
    el.setAttribute('fill',fill);
    el.setAttribute('stroke',fill);
    el.setAttribute('stroke-width','.45');
    faces.push({points,el});
  }
  function rim(x,y,w,h,z){
    return [[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]];
  }
  function walls(a,b,colors){
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      polygon([a[i],a[j],b[j],b[i]],colors[i]);
    }
  }
  for(const x of [-138,-7]){
    const back=rim(x,-24,105,105,-21), edge=rim(x,-24,105,105,8);
    const face=rim(x+2,-22,101,101,10);
    walls(back,edge,['#ffb353','#884009','#713109','#e47611']);
    walls(edge,face,['#ffd492','#ffa63a','#b55b09','#ffba66']);
    const hole=rim(x+47,-5,42,49,10),floor=rim(x+47,-5,42,49,3);
    walls(face,hole,['#ff9c1c','#ff9414','#ff8e0c','#ff9614']);
    walls(hole,floor,['#422006','#a95308','#a95308','#422006']);
    polygon(floor,'#101011');
    polygon(rim(x+70,0,16,16,3.5),'#fffdf6');
  }
  const coin={x:114,y:-56,r:23};
  const circle=z=>Array.from({length:48},(_,i)=>{
    const a=i*Math.PI/24;return [coin.x+coin.r*Math.cos(a),coin.y+coin.r*Math.sin(a),z];
  });
  const front=circle(13),back=circle(3);
  for(let i=0;i<48;i++){
    const j=(i+1)%48;
    polygon([front[i],front[j],back[j],back[i]],i%2?'#b3600e':'#df851c');
  }
  const disk=document.createElementNS(ns,'g');
  const surface=document.createElementNS(ns,'circle');
  surface.setAttribute('r',coin.r);surface.setAttribute('fill','#ff9516');disk.append(surface);
  const texture=document.createElementNS(ns,'svg');
  for(const [key,value] of Object.entries({x:-23,y:-23,width:46,height:46,viewBox:'838 270 120 120'})) texture.setAttribute(key,value);
  const img=document.createElementNS(ns,'image');
  img.setAttribute('href',holder.querySelector('img').dataset.texture);
  img.setAttribute('width',1100);img.setAttribute('height',1100);
  texture.append(img);
  const clip=document.createElementNS(ns,'clipPath');clip.id='sg-coin-clip';clip.append(surface.cloneNode());svg.append(clip);
  const crop=document.createElementNS(ns,'g');crop.setAttribute('clip-path','url(#sg-coin-clip)');crop.append(texture);disk.append(crop);
  let x=0,y=0,tx=0,ty=0,frame=0;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  function draw(){
    const yaw=-.32+x*.30,pitch=.19+y*.19;
    function point([a,b,c]){
      const px=a*Math.cos(yaw)+c*Math.sin(yaw),pz=c*Math.cos(yaw)-a*Math.sin(yaw);
      return [px,b*Math.cos(pitch)-pz*Math.sin(pitch),b*Math.sin(pitch)+pz*Math.cos(pitch)];
    }
    const layers=faces.map(({points,el})=>{
      const pts=points.map(point);
      el.setAttribute('points',pts.map(p=>p[0].toFixed(2)+','+p[1].toFixed(2)).join(' '));
      return {el,z:pts.reduce((n,p)=>n+p[2],0)/pts.length};
    });
    const o=point([coin.x,coin.y,13]),i=point([coin.x+1,coin.y,13]),j=point([coin.x,coin.y+1,13]);
    disk.setAttribute('transform','matrix('+[i[0]-o[0],i[1]-o[1],j[0]-o[0],j[1]-o[1],o[0],o[1]].join(' ')+')');
    // The entire coin sits above the blocks, so its face covers its rim.
    layers.sort((a,b)=>a.z-b.z).forEach(f=>svg.appendChild(f.el));svg.appendChild(disk);
  }
  function tick(){
    x+=(tx-x)*.13;y+=(ty-y)*.13;draw();
    frame=Math.abs(tx-x)+Math.abs(ty-y)>.004?requestAnimationFrame(tick):0;
  }
  function target(a,b){tx=a;ty=b;if(!frame && !reduce.matches)frame=requestAnimationFrame(tick);}
  function move(e){
    if(e.pointerType==='touch')return;
    const b=region.getBoundingClientRect();target(2*(e.clientX-b.left)/b.width-1,2*(e.clientY-b.top)/b.height-1);
  }
  const reset=()=>target(0,0);
  draw();holder.append(svg);holder.classList.add('ready');
  region.addEventListener('pointermove',move);region.addEventListener('pointerleave',reset);
  return ()=>{cancelAnimationFrame(frame);region.removeEventListener('pointermove',move);region.removeEventListener('pointerleave',reset);};
};
