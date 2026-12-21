;(()=>{
// Pure catalogue helpers are also exercised by the offline regression checks.
const themes=['#62c4ff','#bc8bff','#ffdb52','#ffa036','#ff5364'];
function sceneFor(i,count,id){
  if(count<2)return -1;
  if(i===count-1)return 4;
  const named=new Map([['low',0],['medium',1],['high',2],['xhigh',3],['extra_high',3],['minimal',0],['none',0]]);
  return named.get(id)??Math.min(3,Math.round(4*i/(count-1)));
}
function palette(i,count,id){
  const n=sceneFor(i,count,id);
  const accent=n<0?'#949aaa':id==='none'?'#8494ac':id==='minimal'?'#70ded3':
    !id&&count>5&&n!==4?`hsl(${Math.round(204+160*i/count)} 84% 72%)`:themes[n];
  return {'--ve-accent':accent,'--ve-start':['#177acf','#7445ac','#b37717','#b04a15','#d01335'][n]||'#767889','--ve-mid':n===4?'#ff2443':accent};
}
function results(groups,active,query){
  const normalize=s=>s.toLowerCase().replace(/[\s._-]/g,'');
  const q=normalize(query);
  return [...groups].sort((a,b)=>Number(b.id===active.provider)-Number(a.id===active.provider)).flatMap(group=>
    group.models.filter(m=>normalize(`${group.name} ${m.name} ${m.id}`).includes(q))
      .sort((a,b)=>Number(b.id===active.model)-Number(a.id===active.model))
      .map(model=>({group,model,selected:group.id===active.provider&&model.id===active.model})));

}
function snap(value,count){
  return Math.min(count-1,Math.max(0,Math.round(value)));

}
function speedControl(rpc,sessionId,current){
  function check(c){
    const live=current();
    if(live?.provider!=='codex'||live.model!==c.model)throw Error('Model changed');
  }
  async function read(c){
    if(c?.provider!=='codex')return null;
    check(c);
    const res=await rpc.call('/api','subscriptions-auth.speed',{sessionId,model:c.model});
    check(c);
    if(!res?.ok||!Array.isArray(res.value?.fastModels)||!['standard','fast'].includes(res.value.tier))throw Error('Speed unavailable');
    return res.value.fastModels.includes(c.model)?res.value.tier:null;
  }
  async function toggle(c,previous){
    const before=await read(c);
    if(!before||before!==previous)throw Error('Speed changed');
    check(c);
    const tier=before==='fast'?'standard':'fast';
    const res=await rpc.call('/api','subscriptions-auth.setSpeed',{sessionId,model:c.model,tier});
    if(!res?.ok||await read(c)!==tier)throw Error('Speed not confirmed');
    return tier;
  }
  return {read,toggle};
}
function effortLabel(level){
  return level.name?.trim() ? level.name : level.id;
}
// Discovery can advertise levels (e.g. persistent) rejected by Codex requests.
const codexIds=new Set(['none','minimal','low','medium','high','xhigh','max']);
function codexOptions(model){
  const r=model.reasoning;
  const levels=(r?.efforts??[]).filter(l=>codexIds.has(l.id));
  const fallback=levels.find(l=>l.id===r?.defaultEffort)??levels.find(l=>l.id==='high')??levels.find(l=>l.id==='medium')??levels[0];
  return {levels,fallback};
}
// Z.ai rejects omitted effort (pi-ai sends thinking: disabled) for GLM-5.4.
function requiredThinking(provider,model){
  if(provider!=='zai'||model.id!=='glm-5.4')return null;
  const r=model.reasoning;
  const levels=(r?.efforts??[]).filter(l=>['low','high','max'].includes(l.id));
  if(!levels.length)return null;
  const fallback=levels.find(l=>l.id===r.defaultEffort)??levels.find(l=>l.id==='low')??levels[0];
  return {levels,fallback};
}
function effortView(model,saved,standard,provider){
  const r=model.reasoning, advertised=r?.efforts??[];
  if(provider==='codex'){
    const {levels,fallback}=codexOptions(model);
    if(r?.defaultEffort==null||!levels.length)levels.unshift({id:undefined,name:standard});
    const reset=r?.defaultEffort==null||!fallback?0:levels.indexOf(fallback);
    const index=levels.findIndex(l=>l.id===(saved??r?.defaultEffort));
    return {levels,index:index<0?reset:index,reset,needsSelection:index<0,adjustable:levels.length>1};
  }
  const required=requiredThinking(provider,model);
  if(required){
    const {levels,fallback}=required;
    const index=levels.findIndex(l=>l.id===(saved??r.defaultEffort));
    const reset=levels.indexOf(fallback);
    return {levels,index:index<0?reset:index,reset,needsSelection:index<0,adjustable:levels.length>1};
  }
  const fallback={id:undefined,name:standard};
  const levels=r?.defaultEffort===undefined?[fallback,...advertised]:[...advertised];
  const effective=saved??r?.defaultEffort;
  let index=levels.findIndex(l=>l.id===effective);
  if(index<0 && advertised.length && effective!==undefined){
    levels.unshift({id:effective,name:String(effective),retained:true});
    index=0;
  }
  if(!advertised.length)return {levels:[fallback],index:0,adjustable:false};
  return {levels,index:Math.max(0,index),adjustable:levels.length>1};
}
function selection(provider,model,effort) {
  if(provider==='codex'){
    const {levels,fallback}=codexOptions(model);
    if(effort!==undefined&&!levels.some(l=>l.id===effort))effort=fallback?.id;
  }
  const required=requiredThinking(provider,model);
  if(required&&!required.levels.some(l=>l.id===effort))effort=required.fallback.id;
  const allowed = effort!==undefined && model.reasoning?.efforts?.some(l=>l.id===effort);
  return {provider,model:model.id,...(allowed?{reasoningEffort:effort}:{})};
}
// The composer overlay is a zero-height anchor; the dock begins after a 4px gap.
function frameHeight(top,dock){return Math.max(0,Math.round(dock-top-4))}
// Time is measured from the last occurrence, not from a hard cut at the loop seam.
function accentAge(age,period,cue){return age<cue?-1:(age-cue)%period}
// One presentation clock for every visible layer in this document. Never replay
// a backlog of dropped frames, or include background time in the next step.
function motionLoop(request,cancel,makePaint){
  const layers=new Map(),interval=1000/60;
  let raf=null,previous=null,due=0,time=0;
  const ready=l=>l.visible&&l.width>0&&l.height>0&&(!l.still||l.dirty);
  function schedule(){
    for(const layer of layers.values())if(ready(layer)){
      if(raf===null)raf=request(tick);
      return;
    }
    if(raf!==null)cancel(raf);
    raf=previous=null;
  }
  function tick(ms){
    raf=null;
    if(previous!==null&&ms<due-.8){schedule();return}
    if(previous!==null)time+=Math.min(1000/30,Math.max(0,ms-previous))/1000;
    due=previous===null||ms-due>=interval-.8?ms+interval:due+interval;
    previous=ms;
    for(const l of layers.values())if(ready(l)){
      l.paint(l.n,time,l.width,l.height,l.fraction,l.changed,l.dpr,l.still);
      l.dirty=false;
    }
    schedule();
  }
  return update=>{
    const {id,remove,canvas,kind,...props}=update;
    if(remove)layers.delete(id);
    else {
      if(canvas)layers.set(id,{paint:makePaint(canvas,kind),changed:-1,n:props.n});
      const l=layers.get(id);if(!l)return;
      if(props.n!==undefined&&l.n!==props.n)l.changed=time;
      Object.assign(l,props);l.dirty=true;
    }
    schedule();
  };
}
if (typeof window==='undefined') {
  globalThis.violetTest = {palette,sceneFor,frameHeight,motionLoop,accentAge,speedControl,selection,snap,results,effortView,effortLabel};
} else window.__ModuleLoader__.load({
  id:'@local/violet-effort',
  factory(require) {
    const R=require('react'), h=R.createElement;
    const name='conversation.input.model.options',ns='violetEffort';

    // Local, silent Canvas2D renderer. No globally mounted nodes or shared session state.
    function makeRenderer(createCanvas,themes,accentAge){
    let seed=7419,W=420,span=145,push=0,hot,track,railW,railH,hit=0;
    const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296),clamp=n=>Math.max(0,Math.min(n,1));
    const {sin,cos,PI,exp,pow,abs,sqrt}=Math,TAU=2*PI;
    const stars=Array.from({length:154},()=>[rnd(),rnd(),rnd(),rnd()]);
function glow(g,X,Y,rx,ry,c,a){g.save();g.translate(X,Y);g.scale(rx,ry);g.globalAlpha*=clamp(a);const grad=g.createRadialGradient(0,0,0,0,0,1);grad.addColorStop(0,c);grad.addColorStop(.23,c+'92');grad.addColorStop(.6,c+'25');grad.addColorStop(1,c+'00');g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore()}
function dot(g,X,Y,r,c,a=1){g.save();g.globalAlpha*=clamp(a);g.fillStyle=c;g.beginPath();g.arc(X,Y,r,0,TAU);g.fill();g.restore()}
function stroke(g,c,width,alpha=1){const a=g.globalAlpha;g.globalAlpha*=clamp(alpha);g.lineWidth=width;g.strokeStyle=c;g.stroke();g.globalAlpha=a}
function ring(g,X,Y,r,c,a,ry=r,rotation=0){g.beginPath();g.ellipse(X,Y,r,ry,rotation,0,TAU);stroke(g,c,1.15,a)}
function shine(g,X,Y,r,c,a){glow(g,X,Y,r*2.7,r*2.7,c,a*.53);g.beginPath();g.moveTo(X-r,Y);g.lineTo(X+r,Y);g.moveTo(X,Y-r*.83);g.lineTo(X,Y+r*.83);stroke(g,c,1.2,a);dot(g,X,Y,r*.23,'#fffaf0',a)}
// A repeatable, continuously advected noise field, independent of frame rate.
const grid=Float32Array.from({length:65536},()=>rnd());
function noise(X,Y){let i=Math.floor(X),j=Math.floor(Y),a=X-i,b=Y-j;a*=a*(3-2*a);b*=b*(3-2*b);const p=(j&255)<<8,q=((j+1)&255)<<8,k=i&255,l=(i+1)&255;return (grid[p+k]*(1-a)+grid[p+l]*a)*(1-b)+(grid[q+k]*(1-a)+grid[q+l]*a)*b}
function shimmer(g,t,c,amount){for(let i=0;i<amount;i++){const [a,b,k,s]=stars[i],z=(b+t*(.05+.21*s))%1,X=W*(a-.5)+14*sin(3*z+6*k+t),Y=-span*z;const opacity=sin(PI*z)*(.65+.31*sin(5*t+61*k));if(i%12===0)shine(g,X,Y,2+4*s,c,opacity);else dot(g,X,Y,.35+1.1*k,c,opacity)}}
// Low — ribbons of cyan light rolling above the waterline.
function tide(g,t){
 glow(g,0,-span*.38,W*.76,span*.86,'#0065e7',.56);shimmer(g,t,'#94faff',85);
 for(let i=0;i<3;i++){
  const phase=t*(.76+i*.18)+i*2.35;
  const wave=(u,s)=>-span*(.38+.145*sin(7*u+phase+s*.9)+.07*cos(12*u-phase*.8+s)-.12*s+.04*i);
  for(let j=0;j<23;j++){
   const s=j/23;g.beginPath();for(let k=0;k<=105;k++){const u=k/105;g.lineTo(W*(u-.5),wave(u,s))}
   stroke(g,['#00a2ff','#1377ff','#00d9d7'][i],1.8,.24*(1-s));if(!j){stroke(g,'#37c5ff',8,.1);stroke(g,'#b2fbff',1.2,.81)}
  }
  for(let j=0;j<8;j++){const u=(j*.125+t*.066+i*.34)%1;glow(g,W*(u-.5),wave(u,0),6,4,'#50ebff',.93*sin(PI*u))}
 }
}
// Medium — a backlit moon with intersecting, inclined orbital planes.
function orbit(g,t){
 const cy=-span*.51,R=span*.244;glow(g,0,cy,W*.53,span*.9,'#6f26fa',.52);shimmer(g,t,'#cfafff',120);
 for(let i=0;i<23;i++){const a=i*.095-.98;glow(g,W*.47*a,cy-span*(.14*sin(a*4+t*.55)+a*.25),W*.16,span*.28,i%2?'#621bda':'#d62bdb',.13+.05*sin(i+t))}
 for(let j=0;j<3;j++){
  const a=-.18+.09*sin(t*.6+j*2.2),rx=W*(.245+.055*j),ry=span*(.10+.037*j);
  g.save();g.translate(0,cy);g.rotate(a);ring(g,0,0,rx,'#bd8bff',.54,ry);ring(g,0,0,rx+4,'#b693ff',.18,ry+3);
  for(let n=0;n<22;n++){const ang=t*(1.25+j*.4)+j*2.1-n*.026,X=rx*cos(ang),Y=ry*sin(ang);dot(g,X,Y,n===0?3.1:1.4,'#eed2ff',1-n/22);if(!n)glow(g,X,Y,18,18,'#d589ff',.98)}g.restore()
 }
 glow(g,0,cy,R*2.4,R*2.4,'#8b3dff',.89);g.save();g.globalCompositeOperation='source-over';let grad=g.createRadialGradient(-R*.26,cy+R*.4,R*.2,0,cy,R);grad.addColorStop(0,'#15082e');grad.addColorStop(.72,'#3d1973');grad.addColorStop(.96,'#ac64ff');grad.addColorStop(1,'#feeeff');g.fillStyle=grad;g.beginPath();g.arc(0,cy,R,0,TAU);g.fill();g.restore();glow(g,R*cos(t),cy+R*sin(t),17,17,'#d395ff',.98);
 g.save();g.translate(0,cy);g.rotate(-.18);
 for(let i=0;i<11;i++){g.beginPath();g.ellipse(0,0,W*(.21+i*.006),R*(.29+i*.014),0,0,PI);stroke(g,i===2?'#fffaff':'#cc7aff',1.2,i===2?.85:.25)}g.restore();
}
// High — branches inherit their parent bolt's position, with tapered corona.
function bolt(g,X,Y,endX,endY,t,amp,seed,branch=true){
 const N=branch?64:18;let px=X,py=Y;g.beginPath();g.moveTo(X,Y);
 for(let k=1;k<=N;k++){
  const u=k/N,a=amp*sin(PI*u)**.65,dx=X+(endX-X)*u+(noise(8*u,seed+t*3)-.5)*a*.38,dy=Y+(endY-Y)*u+a*(noise(u*6+seed,t*3)-.5+.54*(noise(u*23+seed,t*9)-.5)+.22*(noise(u*61,t*18+seed)-.5));g.lineTo(dx,dy);px=dx;py=dy;
  if(branch&&k%16===0){g.lineTo(dx+(endX-X)*.05,dy-amp*.19);g.lineTo(dx+(endX-X)*.03,dy-amp*.21);g.lineTo(dx+(endX-X)*.14,dy-amp*(.3+.25*sin(seed+t*6+k)));g.moveTo(px,py)}
 }
 stroke(g,'#ff8c00',9,.09);stroke(g,'#ffc100',4,.3);stroke(g,'#fff39c',branch?1.6:1,.97)
}
function storm(g,t){
 const r=span*.51,amp=1+.1*sin(8*t);glow(g,0,-r,W*.6,span*.72,'#c46900',.51);shimmer(g,t,'#ffdf6a',90);
 for(const side of [-1,1]){g.save();g.scale(side,1);bolt(g,0,-r,W*.52,-r*.64,t,r*.62,17+side);bolt(g,0,-r,W*.47,-r*1.38,t,r*.56,35+side,false);g.restore()}
 for(let j=0;j<24;j++){const a=j*TAU/24+t*.12,k=.73+.2*sin(j*42+t*2);g.beginPath();g.arc(0,-r,r*k,a,a+.079);stroke(g,'#ffcd51',1.3,.33)}
 glow(g,0,-r,58*amp,58*amp,'#ffbc00',1);glow(g,0,-r,146,5,'#ffbf30',.78);shine(g,0,-r,15,'#fffad1',1);g.beginPath();g.moveTo(-2,-r-37);g.lineTo(-19,-r+5);g.lineTo(-2,-r+3);g.lineTo(-9,-r+38);g.lineTo(20,-r-7);g.lineTo(3,-r-5);g.lineTo(11,-r-37);g.fillStyle='#fff6b8';g.fill();
}
// Extra High — a dark lens bends the far side of a stream of amber light.
function eclipse(g,t){
 const R=span*(.284+.008*sin(t*2)),L=W*.5;
 g.translate(0,-span*.52);g.rotate(-.115+.021*sin(t*.72));
 glow(g,0,0,L,span*.92,'#f75303',.34);
 for(const [a,b,k,s] of stars){
  const z=(a+t*(.09+.13*b))%1,rad=R+(L-R)*(1-z),ang=k*TAU+z*z*2.2;
  const X=rad*cos(ang),Y=rad*sin(ang)*(.44+.32*s);
  dot(g,X,Y,.3+.85*b,'#ffb165',sin(z*PI)*.83);
  if(b>.74){g.beginPath();g.moveTo(X,Y);g.lineTo(X+sin(ang)*k*9,Y-cos(ang)*k*5);stroke(g,'#ff8436',.82,sin(z*PI)*.6)}
 }
 glow(g,0,0,L*1.18,R*.72,'#ff6904',.62);
 glow(g,0,0,R*1.94,R*1.94,'#ff6803',.62);
 // The far rim is lens-shaped, while the near rim crosses the shadow only once.
 const bend=(u,back)=>back?-R*1.15*exp(-u*u*13):R*.27*exp(-u*u*8);
 function stream(back){
  const grad=g.createLinearGradient(-L,0,L,0);
  for(const [p,c] of [[0,'#ff690000'],[.18,'#ff6805a0'],[.38,'#ffbc4e'],[.56,'#ff810b'],[.8,'#ff4b0390'],[1,'#ff570000']])grad.addColorStop(p,c);
  for(let j=-12;j<=12;j++){
   const lane=j/12,flow=t*(1.3+.23*sin(j*7));g.beginPath();
   for(let k=-96;k<=96;k++){
    const u=k/96,depth=1-u*u,Y=bend(u,back)+depth*R*(lane*(back?.185:.138)+.012*sin(10*u+flow+j*.21)+.005*sin(u*28+flow*3));
    g.lineTo(u*L,Y)
   }
   const light=(.62+.36*sin(j*32+flow*2))*(1-abs(lane))**1.5;
   stroke(g,grad,1.4+.6*cos(j),light*.75);
   if(j===0){stroke(g,grad,11,.15);stroke(g,grad,4,.46)}
  }
  for(let i=0;i<50;i++){
   const [a,b,k,s]=stars[i],z=(a+t*(.33+.28*b))%1,u=(i%2?1:-1)*(1-z);
   const X=L*u,Y=bend(u,back)+R*(s-.5)*.19*(1-u*u);
   glow(g,X,Y,4+k*12,.65+b,'#ffd289',sin(PI*z)*.6)
  }
 }
 stream(true);
 g.save();g.globalCompositeOperation='source-over';
 const halo=g.createRadialGradient(0,0,0,0,0,R*1.32);
 for(const [p,c] of [[0,'#040307'],[.58,'#080407'],[.71,'#240b04'],[.748,'#aa3705'],[.758,'#fff4b4'],[.772,'#ff9d14'],[.795,'#fd5b05c0'],[.9,'#ff620021'],[1,'#ff720000']])halo.addColorStop(p,c);
 g.fillStyle=halo;g.fillRect(-R*1.32,-R*1.32,R*2.64,R*2.64);g.restore();
 for(let i=0;i<3;i++){
  const angle=t*1.22+i*TAU/3;
  glow(g,R*cos(angle),R*sin(angle),R*.39,R*.39,'#ff9d21',.6);
  g.beginPath();g.arc(0,0,R,angle-.38,angle+.07);stroke(g,'#ffeaa0',1.35,.85)
 }
 stream(false);
 glow(g,-R*1.15,R*.15,R*.82,5,'#fff0ad',.78);
}
// Max — heat is sampled from a rising turbulent field, never a translated picture.
const furnace=createCanvas(),fc=furnace.getContext('2d');
furnace.width=560;furnace.height=200;
const image=fc.createImageData(560,200),rgba=image.data;
const stops=[[0,0,0,0,0],[.085,145,3,7,45],[.21,238,12,2,196],[.38,255,52,4,250],[.56,255,121,5,255],[.74,255,198,42,255],[.93,255,240,151,255],[1,255,252,216,255]];
const ramp=Array.from({length:256},(_,i)=>{let s=1;while(stops[s][0]<i/255)s++;let a=stops[s-1],b=stops[s],k=(i/255-a[0])/(b[0]-a[0]);return a.slice(1).map((v,j)=>Math.round(v+(b[j+1]-v)*k))});
const envelope=Float32Array.from({length:560},(_,i)=>{const u=(i-280)/280;return (.46+.48*exp(-u*u*19)+.26*exp(-((abs(u)-.53)**2)*61))*(1-pow(abs(u),6))});
// The first two noise layers have fixed horizontal coordinates in every row.
function columns(scale,shift){
 const weights=new Float64Array(560),indices=new Uint8Array(560);
 for(let i=0;i<560;i++){
  const x=i*.017*scale+shift,j=Math.floor(x),a=x-j;
  indices[i]=j;weights[i]=a*(a*(3-2*a));
 }
 return (i,y)=>{
  const j=Math.floor(y),p=(j&255)<<8,q=((j+1)&255)<<8,k=indices[i],a=weights[i];
  let b=y-j;b*=b*(3-2*b);
  return (grid[p+k]*(1-a)+grid[p+k+1]*a)*(1-b)+(grid[q+k]*(1-a)+grid[q+k+1]*a)*b;
 };
}
const swirlAt=columns(1.1,0),driftAt=columns(2.4,8);
const colors32=new Uint32Array(new Uint8ClampedArray(ramp.flat()).buffer);
const heat32=new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.length/4);
// The badge is ~140x28 CSS pixels. Sample the same field at its display scale.
const mini=createCanvas();mini.width=280;mini.height=50;
const miniCtx=mini.getContext('2d'),miniImage=miniCtx.createImageData(280,50);
const mini32=new Uint32Array(miniImage.data.buffer);
let lastHeat=-1,lastMini=-1;
function heatMap(t,small){
 if(small){if(t===lastMini)return;lastMini=t}
 else {if(t===lastHeat)return;lastHeat=t}
 const output=small?mini32:heat32,rows=small?50:200,step=small?2:1;
 let p=0;
 for(let row=0;row<rows;row++){
  const z=1-row/(rows-1),q=z*3.8-t*2.1;
  for(let i=0;i<560;i+=step,p++){
   const E=envelope[i];if(z>E*1.35||E<.015)continue;
   const u=i*.017,swirl=swirlAt(i,q*.95)-.5;
   const X=u+(.35+z*1.6)*swirl+.31*(driftAt(i,q*1.6)-.5),Y=q+.4*swirl;
   const n=.55*noise(X*1.7,Y+13)+.26*noise(X*3.4+8,Y*2.05)+.13*noise(X*7.15,Y*4.06+5)+.06*noise(X*16+7,Y*9);
   const field=.84-1.12*z/E+1.94*(n-.49)-.13*abs(swirl);
   output[p]=colors32[Math.floor(clamp(field)*255)];
  }
 }
 if(small)miniCtx.putImageData(miniImage,0,0);else fc.putImageData(image,0,0)
}
function inferno(g,t,small){
 heatMap(t,small);const tall=span*(1.06+.12*push+.036*sin(t*5));
 glow(g,0,-tall*.14,W*.68,tall*1.1,'#f12b04',.5);glow(g,0,0,W*.66,48,'#ff3a00',.86);
 g.save();g.globalCompositeOperation='source-over';g.drawImage(small?mini:furnace,-W*.5,5-tall,W,tall);g.restore();
 for(const [a,b,k,s] of stars){const z=(b+t*(.37+.66*s))%1,X=(a-.5)*W*(.97+.24*z)+sin(t*3+18*k+5*z)*18*z,Y=-z*(tall*.94+65);const c=k>.64?'#ffd363':'#ff4a0b',alpha=clamp(1.42-z*1.4);g.beginPath();g.moveTo(X,Y);g.lineTo(X+cos(t*3+18*k+5*z)*2,Y+1+6*s);stroke(g,c,.55+1.65*k,alpha);if(k>.63)glow(g,X,Y,6,7,'#ff5203',alpha*.69)}
}
const scenes=[tide,orbit,storm,eclipse,inferno];
// A signed distance band follows all four sides and the rounded corners. Only
// edge pixels are animated, leaving the contents and slider untouched.
function edgePainter(c,phase){
 const ctx=c.getContext('2d'),pad=0;
 let width=0,height=0,band,offsets,X,Y,Z,buffer,last=-10,active=false,falloff,opacity;
 function resize(w,h){
  width=w;height=h;c.width=w+pad*2;c.height=h+pad*2;
  const radius=Math.min(20,h/2,w/2),rx=w/2-radius,ry=h/2-radius;
  buffer=ctx.createImageData(c.width,c.height);band=0;
  const cap=Math.ceil((w+h+4*pad)*2*18);
  falloff=new Float64Array(cap);opacity=new Float64Array(cap);
  offsets=new Uint32Array(cap);X=new Float32Array(cap);Y=new Float32Array(cap);Z=new Float32Array(cap);
  for(let j=0;j<c.height;j++){
   const y=j+.5-pad-h/2,b=abs(y)-ry;
   for(let i=0;i<c.width;i++){
    const x=i+.5-pad-w/2,a=abs(x)-rx;
    if(a<radius-18&&b<radius-18){i=Math.floor(w+pad-19);continue}
    const d=Math.hypot(Math.max(0,a),Math.max(0,b))+Math.min(0,Math.max(a,b))-radius;
    if(d< -17||d>1)continue;
    offsets[band]=(j*c.width+i)*4;X[band]=x*.045+phase;Y[band]=y*.053;Z[band]=-d;
    falloff[band]=.19*exp(-Z[band]*Z[band]);opacity[band]=clamp(1.45-Z[band]/20);band++;
   }
  }
 }
 return (level,t,w,h)=>{
  if(!w||!h)return;
  if(level!==4){if(active)ctx.clearRect(0,0,c.width,c.height);active=false;return}
  if(width!==w||height!==h)resize(w,h);
  else if(active&&t===last)return;
  active=true;last=t;const pixels=buffer.data;
  for(let i=0;i<band;i++){
   const x=X[i],y=Y[i],d=Z[i],p=offsets[i];
   const v=y+t*2.8,warp=noise(x*.8+t*.48,v*.76)-.5;
   const curl=noise(x+warp*.84+t*.21,v+warp*.46),fine=noise(x*2.7+warp*2.1,v*2.05);
   const intensity=.79+warp*.61+(curl-.5)*.89+(fine-.5)*.56;
   const distance=d>0?d/(8+3*sin(x*.51+y*.73-t*2.4)+4*push):(-d*.35);
   const heat=clamp(intensity-distance+falloff[i]);
   const color=ramp[(heat*255)|0];pixels[p]=color[0];pixels[p+1]=color[1];pixels[p+2]=color[2];pixels[p+3]=color[3]*opacity[i];
  }
  ctx.putImageData(buffer,0,0);
 }
}
function railFrame(n,t,f){
 const g=track,w=railW,h=railH,m=h/2,X=f*w;
 g.clearRect(0,0,w,h);g.save();g.globalCompositeOperation='lighter';
 for(const [a,b,k,s] of stars){
  const u=(a+t*(.024+n*.016)*(.4+k))%1;
  const opacity=(.29+.22*sin(k*19+3*t))*(u<=f?1.35:.45)*clamp(32*Math.min(u,1-u));
  dot(g,w*u,h*b,.35+k*.8,s>.55?'#ffffff':hot,opacity)
 }
 if(n===0){
  for(let k=0;k<3;k++){
   g.beginPath();for(let i=0;i<=96;i++){const u=i/96;g.lineTo(u*w,m+h*(.21*sin(u*15+t*2.1+k*1.6)+.09*cos(u*6-t+k)))}
   stroke(g,'#25baff',3,.18);stroke(g,'#77efff',1,.54);
  }
  for(let i=0;i<3;i++){
   const phase=(t*.55+i/3)%1;
   ring(g,X,m,14+phase*65,'#88deff',.92*(1-phase)*clamp(phase*14),m*(.45+phase*.86));
  }
 }else if(n===1){
  for(let i=0;i<7;i++){
   const u=(t*.08+i*.145)%1;
   shine(g,u*w,m+h*.27*sin(u*TAU+i),2+2*cos(i+t),'#ffd6ff',(.5+.35*sin(i+t*1.7))*clamp(24*Math.min(u,1-u)))
  }
  for(const sign of [-1,1]){
   const a=t*2.7*sign,rx=46,ry=m*.54;
   g.save();g.translate(X,m);g.rotate(sign*.14);
   ring(g,0,0,rx,'#d9b9ff',.78,ry);glow(g,rx*cos(a),ry*sin(a),10,5,'#e0c3ff',1);g.restore()
  }
 }else if(n===2){
  for(let j=0;j<2;j++)bolt(g,4,m,X,m,t,h*.54,42+j,false)
 }else if(n===3){
  for(let i=0;i<3;i++){
   g.beginPath();for(let j=0;j<=96;j++){const u=j/96;g.lineTo(u*w,m+sin(u*8+i*1.6+t*2)*m*.6*abs(1-u*2))}stroke(g,'#ffd792',1.3,.74)
  }
  const u=(t*.82)%1;glow(g,X*u,m,w*.18,h*.86,'#fff1b7',.85*sin(PI*u));
 }else{
  for(let j=0;j<2;j++){
   const u=(t*.67+j*.5)%1;
   glow(g,X*u,m,w*.14,h,'#ffd9ef',.47*sin(PI*u));
  }
 }
 glow(g,X,m,38+push*56,h,hot,.38+push*.42);g.restore()
}
// Scene-local beats in seconds, relative to the most recent level selection.
const accentPatterns=[
 {period:3.6,cues:[.12,.47,.82,2.05,2.34]},
 {period:4.8,cues:[.13,.48,.84,2.48,2.84]},
 {period:4.25,cues:[.16,.31,2.68]},
 {period:3.9,cues:[.1,.9,2.15,2.95]},
 {period:3.2,cues:[.12,.36,.53,.95,1.54,1.65,2.29,2.77]}
];
function accents(g,n,t){
 const s=accentPatterns[n],age=t-hit;
 if(age<0)return;
 for(let j=0;j<s.cues.length;j++){
  const dt=accentAge(age,s.period,s.cues[j]);if(dt<0||dt>=1)continue;
  const round=Math.floor((age-s.cues[j])/s.period);
  g.save();g.globalAlpha*=clamp(dt/.06)*clamp((1-dt)/.14);
  const pulse=exp(-dt*7),mid=-span*.51;
  if(n===0){
   const X=W*.46*[-.58,-.18,.45,.5,-.35][j];
   ring(g,X,mid,5+dt*62,'#84faff',pulse,3+dt*27);glow(g,X,mid-dt*34,22,22,'#61edff',pulse);
   dot(g,X,mid-dt*34,3,'#ddffff',pulse)
  }else if(n===1){
   const a=j*2.1+round+dt*.62,X=W*.32*cos(a),Y=mid+span*.13*sin(a)-X*.18;
   shine(g,X,Y,3+13*pulse,'#f0cbff',exp(-dt*3.3));glow(g,X,Y,39,32,'#c481ff',pulse)
  }else if(n===2){
   glow(g,0,mid,125,89,'#ffda44',pulse*.9);g.save();g.globalAlpha*=exp(-dt*13);
   bolt(g,0,mid,(j===1?.45:-.45)*W,mid+20,t,span*.29,56+j);g.restore()
  }else if(n===3){
   if(!(j%2)&&dt<.8){const u=dt/.8;for(const side of [-1,1]){const X=side*W*.43*(1-u);glow(g,X,mid-X*.115,28,5,'#ffca79',sin(PI*u))}}
   if(j%2)glow(g,0,mid,W*.38,12,'#ffd594',pulse)
  }else{
   const X=(stars[j+20][0]-.5)*W,Y=-span*(.5+dt*.74);
    glow(g,X,Y,35,28,'#ff5406',pulse);for(let k=0;k<6;k++)dot(g,X+cos(k*6.8)*dt*75,Y+sin(k*5)*dt*53,1.4,'#ffe6a4',exp(-dt*4))
  }
  g.restore();
 }
}

    return function painter(c,kind){
      const g=c.getContext('2d');
      if(!g)return ()=>{};
      if(kind==='frame'){
        const burn=edgePainter(c,31);
        return (n,t,w,h)=>{push=0;burn(n,t,w,h)};
      }
      return function paint(n,t,w,h,f,changed,d,still){
        if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){
          c.width=Math.round(w*d);c.height=Math.round(h*d);
        }
        g.setTransform(d,0,0,d,0,0);g.lineCap='round';g.lineJoin='round';
        hit=changed;push=still?0:Math.max(0,1-(t-hit)*1.48);hot=themes[n];
        if(kind==='track'){
          track=g;railW=w;railH=h;railFrame(n,t,(14+f*(w-28))/w);return;
        }
        const badge=kind==='badge';W=440;span=150;
        const height=badge?h*(n===4?.8:.76):h;
        g.clearRect(0,0,w,h);g.save();g.globalCompositeOperation='lighter';
        g.translate(w/2,h);g.scale(w/W,height/(span*1.08));
        scenes[n](g,t,badge);if(!still)accents(g,n,t);g.restore();
        if(badge){
          const x=w*(t*.29%1);
          glow(g,w*.5,h,w*.76,12,hot,.29);glow(g,x,h-1,26,3,hot,.72);
          if(x<26)glow(g,x+w,h-1,26,3,hot,.72);
          if(x>w-26)glow(g,x-w,h-1,26,3,hot,.72);
        }
      };
    };
    }
    const renderers=new WeakMap(),mainOnly=new WeakSet();
    function workerMain(){
      const render=makeRenderer(()=>new OffscreenCanvas(1,1),themes,accentAge);
      const send=motionLoop(fn=>self.requestAnimationFrame(fn),id=>self.cancelAnimationFrame(id),render);
      self.onmessage=e=>send(e.data);
    }
    function rendererPool(doc){
      if(renderers.has(doc))return renderers.get(doc);
      const win=doc.defaultView,clients=new Set();
      let worker,send,url;
      function failed(){
        if(!worker)return;
        worker.terminate();worker=null;mainOnly.add(doc);renderers.delete(doc);
        // A transferred canvas cannot get its main-thread context back. Remount
        // only our own canvases and keep the selector and chat state intact.
        for(const retry of clients)retry();
      }
      if(!mainOnly.has(doc)&&win.Worker&&win.OffscreenCanvas&&win.HTMLCanvasElement.prototype.transferControlToOffscreen){
        try{
          const source=`'use strict';const themes=${JSON.stringify(themes)};\n${accentAge}\n${motionLoop}\n${makeRenderer}\n(${workerMain})();`;
          url=win.URL.createObjectURL(new win.Blob([source],{type:'text/javascript'}));
          worker=new win.Worker(url,{name:'Violet Effort'});
          worker.onerror=failed;
        }catch{mainOnly.add(doc)}
      }
      if(!worker)send=motionLoop(fn=>win.requestAnimationFrame(fn),id=>win.cancelAnimationFrame(id),makeRenderer(()=>doc.createElement('canvas'),themes,accentAge));
      const pool={join(retry){clients.add(retry)},send(update){
        if(send)return send(update);
        if(!worker)return;
        try{
          if(update.canvas){
            const canvas=update.canvas.transferControlToOffscreen();
            worker.postMessage({...update,canvas},[canvas]);
          }else worker.postMessage(update);
        }catch{failed()}
      },leave(retry){
        clients.delete(retry);
        if(clients.size)return;
        worker?.terminate();worker=null;if(url)win.URL.revokeObjectURL(url);
        if(renderers.get(doc)===pool)renderers.delete(doc);
      }};
      renderers.set(doc,pool);return pool;
    }
    let nextLayer=0;
    function Art({kind,n,fraction=0}){
      const ref=R.useRef(null),state=R.useRef({n,fraction});
      const [revision,remount]=R.useState(0);
      R.useLayoutEffect(()=>{
        Object.assign(state.current,{n,fraction});state.current.draw?.();
      },[n,fraction]);
      R.useLayoutEffect(()=>{
        const c=ref.current,doc=c.ownerDocument,win=doc.defaultView;
        const pool=rendererPool(doc),id=++nextLayer,retry=()=>remount(v=>v+1);
        pool.join(retry);
        const media=win.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
        let mounted=false,visible=true,width=0,height=0,disposed=false;
        function draw(){
          if(disposed||(!mounted&&(!width||!height)))return;
          const {n,fraction}=state.current;
          pool.send({id,kind,n,fraction,width,height,visible:visible&&!doc.hidden,still:media.matches,
            dpr:Math.min(2,win.devicePixelRatio||1),canvas:mounted?undefined:c});
          mounted=true;
        }
        state.current.draw=draw;
        const resize=new win.ResizeObserver(()=>{width=c.clientWidth;height=c.clientHeight;draw()});resize.observe(c);
        const watch=new win.IntersectionObserver(([entry])=>{visible=entry.isIntersecting;draw()});watch.observe(c);
        doc.addEventListener('visibilitychange',draw);media.addEventListener('change',draw);
        return ()=>{disposed=true;state.current.draw=null;watch.disconnect();resize.disconnect();doc.removeEventListener('visibilitychange',draw);media.removeEventListener('change',draw);if(mounted)pool.send({id,remove:true});pool.leave(retry)};
      },[kind,revision]);
      const style=kind==='frame'?{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',borderRadius:'inherit'}:undefined;
      return h('canvas',{key:revision,ref,className:'ve-'+kind,style,'aria-hidden':true});
    }
    const css=`
/* Only replace the two direct native rows while our complete selector is present. */
[role=menu]:has(.ve26) > button[role=menuitem]:nth-of-type(-n+2){display:none!important}
@property --ve-accent {syntax:'<color>';inherits:true;initial-value:#9055ff}
@property --ve-mid {syntax:'<color>';inherits:true;initial-value:#b994ff}
@property --ve-start {syntax:'<color>';inherits:true;initial-value:#4f7dff}
[role=menu]:has(.ve26){box-sizing:border-box;width:min(410px,calc(100vw - 28px))!important;border-radius:18px!important}
[role=menu]:has(.ve26 .ve-head){padding:0!important;gap:0!important;border:1px solid color-mix(in srgb,currentColor 9%,transparent);box-shadow:0 6px 16px #00000012}
[role=menu]:has(.ve26 .ve-head) > :is([role=switch],:has([role=switch])):not(:has(.ve26)){border-block-start:1px solid color-mix(in srgb,currentColor 12%,transparent);margin:0 10px 5px}
@media(prefers-color-scheme:dark){[role=menu]:has(.ve26 .ve-head){background:color-mix(in srgb,#2c2c2c 97%,transparent)}}
.ve26{--ease:cubic-bezier(.22,.85,.3,1);min-width:0;position:relative;color:inherit;transition:--ve-accent .23s,--ve-mid .23s,--ve-start .23s}
.ve26 .ve-picker{padding:4px 3px 0}
.ve26 .ve-head{display:grid;grid-template-columns:34px minmax(0,1fr) 34px;gap:4px;align-items:start;text-align:center;height:49px;box-sizing:border-box;padding:3px 3px 0 0}
.ve26 .ve-head>button:not(.ve-model){width:34px;height:34px;opacity:.62}
.ve26 .ve-head>button:not(.ve-model) svg{width:15px;height:15px;stroke-width:1.6}
.ve26 .ve-head>button.ve-model{font:inherit;font-size:12px;line-height:17px;padding:7px 2px 1px;position:relative;left:1.5px;background:transparent}
.ve26 .ve-head button.ve-model{min-width:0;width:100%;height:auto;opacity:1;display:block;outline-offset:2px;border-radius:9px}
.ve26 .ve-head button.ve-model:focus-visible{outline:1px solid var(--ve-accent)}
.ve26 .ve-find{display:flex;gap:4px;align-items:center;padding:0 7px 0 0;border-radius:10px;background:color-mix(in srgb,currentColor 6%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ve-accent) 32%,transparent)}
.ve26 .ve-find button{width:32px;height:34px;border-radius:9px;flex:none}
.ve26 .ve-find input{background:none;border:0;min-width:0;width:100%;font:inherit;font-size:13px;padding:0;height:34px;color:inherit;outline:none;box-shadow:none;caret-color:var(--ve-accent)}
.ve26 .ve-find input::placeholder{color:currentColor;opacity:.6}
.ve26 .ve-find>svg{opacity:.55;flex:none;margin-right:3px}
.ve26 .ve-picker[aria-busy=true] .ve-results{opacity:.64;cursor:progress}
.ve26 .ve-picker[aria-busy=true] .ve-option{cursor:progress}
.ve26 .ve-picker[aria-busy=true] .ve-find{box-shadow:inset 0 -2px var(--ve-accent)}
.ve26 .ve-results{max-height:min(204px,34dvh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 20%,transparent) transparent;margin:5px -2px 4px;padding:0 2px 2px}
.ve26 .ve-provider{font-size:11px;line-height:16px;font-weight:550;opacity:.65;padding:6px 9px 4px;letter-spacing:.15px}
.ve26 .ve-option{display:flex;gap:6px;justify-content:space-between;align-items:center;min-height:33px;padding:0 10px;cursor:pointer;font-size:13px;border-radius:8px;transition:background .13s}
.ve26 .ve-option[data-active]{background:color-mix(in srgb,currentColor 7%,transparent)}
.ve26 .ve-option[aria-selected=true]{background:color-mix(in srgb,var(--ve-accent) 17%,transparent);font-weight:550}
.ve26 .ve-option svg{flex:none;color:color-mix(in srgb,currentColor 35%,var(--ve-accent))}
.ve26 .ve-nothing{font-size:13px;text-align:center;opacity:.72;padding:18px 2px}
@media(prefers-reduced-motion:no-preference){.ve26 .ve-picker{animation:ve-show .16s var(--ease)}@keyframes ve-show{from{opacity:.55;transform:translateY(3px)}to{opacity:1;transform:none}}}
.ve26 span,.ve26 b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ve26 b{font-size:14px;line-height:19px;letter-spacing:-.2px;color:color-mix(in srgb,currentColor 30%,var(--ve-mid));font-weight:650}
.ve26[data-top] b{color:color-mix(in srgb,currentColor 22%,#963aff)}
.ve26 .ve-name{display:flex;align-items:center;justify-content:center;gap:1px;opacity:.76;font-size:12px;line-height:18px;font-weight:450}
.ve26 .ve-name svg{flex:none;width:11px;height:11px;transition:transform .2s var(--ease)}
.ve26 .ve-model:hover svg{transform:translateX(2px)}
.ve26 button{display:grid;place-items:center;color:inherit;opacity:.8;background:none;border:0;border-radius:50%;height:38px;padding:0;cursor:pointer;transition:background .18s,opacity .18s,transform .2s var(--ease)}
.ve26 button:hover,.ve26 button[aria-pressed=true]{opacity:1;background:color-mix(in srgb,var(--ve-accent) 14%,transparent)}
.ve26 .ve-head>button.ve-speed[aria-pressed=true]{opacity:1;color:light-dark(#945000,#ffcf47);background:color-mix(in srgb,#ffc53a 14%,transparent)}
.ve26 .ve-speed[aria-pressed=true] svg{fill:currentColor;stroke:currentColor}
.ve26 .ve-speed[aria-busy=true]{cursor:progress}
.ve26 button[aria-disabled=true]{opacity:.52;cursor:default}
.ve26 button:not([aria-disabled=true]):active,.ve26 .ve-model:active{transform:scale(.96)}
.ve26 .ve-head>button:last-child svg{transition:transform .32s var(--ease)}
.ve26 .ve-head>button:last-child:not([aria-disabled=true]):hover svg{transform:rotate(-40deg)}
.ve26 :focus-visible,.ve26 .ve-model:has(:focus-visible){outline:2px solid currentColor;outline-offset:1px}
.ve26 .ve-rail{position:relative;height:46px;margin:0 11px 1px 12px;direction:ltr}
.ve26 .ve-art{position:absolute;inset:11px 0;border-radius:20px;overflow:hidden;background:radial-gradient(ellipse 24% 130% at 13% 40%,#ffffff36,transparent),linear-gradient(95deg,var(--ve-start),var(--ve-mid) 47%,var(--ve-accent) 90%);box-shadow:inset 0 1px 1px #ffffff20;pointer-events:none}
.ve26 .ve-art:after{content:'';position:absolute;inset:-6px;background:radial-gradient(circle at 25% 18%,#fff9 .5px,transparent 1.3px) 0 0/23px 17px,radial-gradient(ellipse 36% 95% at 40% 110%,#ffffff32,transparent),radial-gradient(ellipse 40% 90% at 25% -28%,#ffffff27,transparent)}
.ve26 .ve-art:before{content:'';position:absolute;inset:-6px;background:radial-gradient(circle at 32% 36%,#fffc .6px,transparent 1.4px) 0 0/41px 27px,radial-gradient(circle at 70% 69%,#fffb .6px,transparent 1.7px) 0 0/57px 21px}
@media(prefers-reduced-motion:no-preference){
  .ve26 .ve-rail:not(.ve-fixed) .ve-art:before{animation:ve-orbit 4.8s linear infinite}
  .ve26 .ve-rail:not(.ve-fixed) .ve-art:after{animation:ve-orbit 7s linear -2s infinite reverse}
  @keyframes ve-orbit{
    from{transform:rotate(0turn) translateX(4px) rotate(0turn)}
    to{transform:rotate(1turn) translateX(4px) rotate(-1turn)}
  }
}
.ve26 .ve-fixed{cursor:not-allowed}
.ve26 .ve-fixed .ve-art{opacity:.58;filter:saturate(.72)}
.ve26 .ve-lock{display:grid;place-items:center;position:absolute;inset:0;pointer-events:none}
.ve26 .ve-lock svg{width:14px;height:14px;stroke-width:2.2}
@media(forced-colors:active){.ve26 .ve-fixed{outline:1px solid GrayText;border-radius:20px}}
.ve26 .ve-path{position:absolute;inset:9px 14px;pointer-events:none}
.ve26 .ve-dot{position:absolute;top:13px;width:2px;height:2px;border-radius:50%;transform:translateX(-50%);background:#ffffff90;box-shadow:0 0 3px #ffffff80}
.ve26 .ve-orb{position:absolute;left:var(--pos);top:0;margin-left:-14px;width:28px;height:28px;border-radius:50%;background:white;box-shadow:0 1px 3px #20145647,0 2px 9px #20145630,0 0 0 1px #36247825;transition:left .25s var(--ease),transform .18s var(--ease)}
.ve26 .ve-rail:hover .ve-orb{transform:scale(1.045)}
.ve26 .ve-rail[data-drag] .ve-orb{transform:scale(.96);transition:transform .1s}
.ve26 input[type=range]{position:absolute;inset:0;appearance:none;width:100%;margin:0;padding:0;height:46px;border:none;background:none;cursor:grab;touch-action:pan-y;border-radius:16px;opacity:0}
.ve26 input[type=range]:active{cursor:grabbing}
.ve26 input::-webkit-slider-thumb{appearance:none;width:28px;height:28px}
.ve26 input::-moz-range-thumb{width:28px;height:28px;border:0}
.ve26 .ve-rail:has(:focus-visible) .ve-art{outline:2px solid currentColor;outline-offset:4px}
@media(prefers-reduced-motion:reduce){.ve26,.ve26 *,.ve26 *:before{transition:none!important}}
.ve26 .ve-tip{position:absolute;bottom:100%;left:0;max-width:100%;padding:5px 8px;font-size:12px;border-radius:6px;background:Canvas;color:CanvasText;box-shadow:0 1px 6px #0003;z-index:1;pointer-events:none}
@media(forced-colors:active){.ve26 input[type=range]{appearance:auto;opacity:1}.ve26 .ve-art,.ve26 .ve-path{display:none}}`;
    const icon=d=>h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.75,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true},h('path',{d}));
    const visuals=`
    .ve26 .ve-head{height:auto;align-items:center;text-align:start;padding:9px 9px 0;gap:6px}
    .ve26 .ve-head button.ve-model{padding:0;left:0;text-align:start}
    .ve26 .ve-name{justify-content:flex-start;font-size:15px;line-height:24px;font-weight:650;opacity:1;gap:6px}
    .ve26 .ve-caption{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:47px 16px 0;font-size:13px;line-height:22px}
    .ve26 .ve-caption b{font-size:17px;line-height:23px;color:light-dark(var(--ve-start),var(--ve-accent));font-weight:700}
    .ve26 .ve-rail{margin:5px 16px 10px}
    .ve26 .ve-art{background:color-mix(in srgb,currentColor 15%,transparent);isolation:isolate}
    .ve26 .ve-art:before,.ve26 .ve-art:after{display:none}
    .ve26 .ve-fill{position:absolute;inset:0 auto 0 0;transition:width .25s var(--ease);background:linear-gradient(95deg,var(--ve-start),var(--ve-mid));border-radius:inherit;box-shadow:inset 0 1px 0 #fff6}
    .ve26[data-top] .ve-fill{background:linear-gradient(#ff8460,#ff2039 32%,#df0a32 84%,#ff475b)}
    .ve26[data-top] .ve-rail:not([data-drag]) .ve-fill{width:100%!important}
    .ve26 [data-drag] .ve-fill{transition:none}
    .ve26 .ve-orb{box-shadow:0 1px 5px #10122452,0 0 14px var(--ve-accent)}
    .ve26 .ve-art canvas,.ve26 .ve-scene{position:absolute;pointer-events:none;inset:0;width:100%;height:100%;border-radius:inherit}
    .ve26 .ve-scene{z-index:-1;opacity:.9;height:calc(100% - 42px);mask-image:linear-gradient(#0004,#000 46%,#0009 76%,transparent)}
    .ve26:has(.ve-head){position:relative;isolation:isolate;border-radius:17px;box-shadow:inset 0 1px var(--ve-accent)}
    .ve26 .ve-art canvas{mix-blend-mode:screen}
    .ve26 .ve-head,.ve26 .ve-caption{text-shadow:0 0 5px light-dark(white,#101014),0 1px 8px light-dark(white,#101014)}
    .ve26 .ve-picker{padding:9px}
    .ve26 .ve-frame{position:absolute;inset:0;pointer-events:none;z-index:2;width:100%;height:100%;border-radius:inherit}
    @media(prefers-reduced-motion:reduce){.ve26 .ve-fill{transition:none}}
    @media(forced-colors:active){.ve26 canvas{display:none}}
    `;
    const badgeCSS=`
    .ve-badge{display:inline-flex;max-width:100%;min-width:0;align-items:center;gap:5px;vertical-align:middle;line-height:1.55;white-space:nowrap;pointer-events:none}
    .ve-badge span{overflow:hidden;text-overflow:ellipsis;min-width:0}
    button:has(.ve-badge){position:relative;isolation:isolate;border-radius:12px;text-shadow:0 1px 3px light-dark(white,#101014)}
    .ve-badge:before{content:'';position:absolute;inset:0;border-radius:12px;pointer-events:none;z-index:-1;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ve-accent) 44%,transparent);background:color-mix(in srgb,var(--ve-accent) 6%,transparent)}
    .ve-badge canvas{position:absolute;pointer-events:none;inset:0;width:100%;height:100%;border-radius:12px;z-index:-1;mask-image:linear-gradient(#0007,#0003 46%,#0004 65%,#000 92%)}
    @media(forced-colors:active){.ve-badge canvas{display:none}}
    `;
    function useSelection(dir,t){
      const state=R.useSyncExternalStore(cb=>dir.store.subscribe(cb),()=>dir.store.getSnapshot());
      const c=state.current,model=state.groups.find(g=>g.id===c?.provider)?.models.find(m=>m.id===c.model);
      if(!model)return null;
      const v=effortView(model,c.reasoningEffort,t('standard'),c.provider);
      const id=v.levels[v.index].id;
      return {model,provider:c.provider,n:v.needsSelection?-1:sceneFor(v.index,v.levels.length,id),style:palette(v.index,v.levels.length,id)};
    }
    function Badge({dir,t,model,provider,placement}){
      const selected=useSelection(dir,t);
      if(placement!=='trigger'||!selected||selected.model.id!==model.id||selected.provider!==provider.id||selected.n<0)return model.name;
      return h('span',{className:'ve-badge',style:selected.style},h('style',null,badgeCSS),
        h(Art,{kind:'badge',n:selected.n}),h('span',null,model.name));
    }
    const frameEnds=new Map();
    function FrameEnd({sessionId}){
      const ref=R.useRef(null);
      R.useLayoutEffect(()=>{
        const el=ref.current,ends=frameEnds.get(sessionId)??new Set();
        ends.add(el);frameEnds.set(sessionId,ends);
        return ()=>{ends.delete(el);if(!ends.size)frameEnds.delete(sessionId)};
      },[sessionId]);
      return h('span',{ref,'aria-hidden':true,style:{width:0,height:0,position:'absolute',alignSelf:'flex-start',pointerEvents:'none'}});
    }
    function ComposerEdge({dir,t,sessionId}){
      const selected=useSelection(dir,t);
      const ref=R.useRef(null),enabled=!!selected&&selected.n>=0;
      R.useLayoutEffect(()=>{
        if(!enabled)return;
        const el=ref.current,doc=el.ownerDocument,win=doc.defaultView;
        let last=-1;
        function measure(){
          if(doc.hidden)return;
          const r=el.getBoundingClientRect();let height=0;
          for(const end of frameEnds.get(sessionId)??[]){
            if(end.ownerDocument!==doc||!end.getClientRects().length)continue;
            const b=end.getBoundingClientRect();
            if(b.x<r.left-1||b.x>r.right+1)continue;
            const h=frameHeight(r.top,b.top);
            if(h>=42&&(!height||h<height))height=h;
          }
          if(last!==height){last=height;el.style.height=height+'px';el.style.visibility=height?'visible':'hidden'}
        }
        const initial=win.requestAnimationFrame(measure),timer=win.setInterval(measure,120);
        win.addEventListener('resize',measure);doc.addEventListener('visibilitychange',measure);
        return ()=>{win.cancelAnimationFrame(initial);win.clearInterval(timer);win.removeEventListener('resize',measure);doc.removeEventListener('visibilitychange',measure)};
      },[sessionId,enabled]);
      if(!enabled)return null;
      return h('div',{'aria-hidden':true,ref,style:{...selected.style,position:'absolute',inset:'0 0 auto',pointerEvents:'none',zIndex:3,borderRadius:20,boxShadow:'inset 0 0 0 1.5px color-mix(in srgb,var(--ve-accent) 78%,transparent),0 0 12px color-mix(in srgb,var(--ve-accent) 22%,transparent)'}},
        selected.n===4?h(Art,{kind:'frame',n:4}):null);
    }
    function Picker({groups,active,t,back,pick,busy}) {
      const [query,setQuery]=R.useState(''),[cursor,setCursor]=R.useState(0);
      const id=R.useId(), search=R.useRef(null), highlighted=R.useRef(null);
      const rows=R.useMemo(()=>results(groups,active,query),[groups,active,query]);
      const at=Math.min(cursor,rows.length-1);
      R.useLayoutEffect(()=>{search.current?.focus({preventScroll:true});},[]);
      R.useLayoutEffect(()=>{highlighted.current?.scrollIntoView({block:'nearest'});},[at,query]);
      function keys(e){
        e.stopPropagation();
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();back();return;}
        if(!rows.length)return;
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();setCursor((at+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length);
        }else if(e.key==='Enter'&&e.target===search.current){e.preventDefault();pick(rows[at]);}
      }
      return h('div',{className:'ve-picker',onKeyDown:keys,'aria-busy':busy},
        h('div',{className:'ve-find'},h('button',{type:'button','aria-label':t('back'),onClick:back},icon('m15 5-7 7 7 7')),
          h('input',{ref:search,role:'combobox','aria-label':t('search'),'aria-controls':id,'aria-expanded':true,'aria-autocomplete':'list','aria-activedescendant':at>=0?`${id}-${at}`:undefined,autoComplete:'off',spellCheck:false,placeholder:t('search'),value:query,onChange:e=>{setQuery(e.target.value);setCursor(0);}}),icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6')),
        h('div',{className:'ve-results',role:'listbox',id,'aria-label':t('model')},rows.map((row,i)=>h(R.Fragment,{key:JSON.stringify([row.group.id,row.model.id])},
          rows[i-1]?.group.id!==row.group.id&&h('div',{className:'ve-provider',role:'presentation'},row.group.name),
          h('div',{className:'ve-option',id:`${id}-${i}`,role:'option',ref:i===at?highlighted:null,'aria-selected':row.selected,'aria-label':`${row.group.name}: ${row.model.name}`,'data-active':i===at?'':undefined,
            title:row.model.name,onMouseMove:()=>{if(i!==at)setCursor(i);},onMouseDown:e=>e.preventDefault(),onClick:()=>pick(row)},h('span',null,row.model.name),row.selected&&icon('m5 12 4 4L19 6'))))),
        !rows.length&&h('div',{className:'ve-nothing',role:'status'},t('empty')));
    }
    function Speed({speed,c,t,busy,reportFailure}){
      const [tier,setTier]=R.useState(undefined),[working,setWorking]=R.useState(false);
      const flight=R.useRef(false),alive=R.useRef(false);
      R.useEffect(()=>{
        let disposed=false;alive.current=true;
        speed.read(c).then(value=>{if(!disposed)setTier(value);},()=>{if(!disposed)setTier('error');});
        return ()=>{alive.current=false;disposed=true;};
      },[c.provider,c.model]);
      async function click(){
        if(busy||flight.current||tier==null)return;
        flight.current=true;setWorking(true);
        try{
          const value=tier==='error'?await speed.read(c):await speed.toggle(c,tier);
          if(alive.current)setTier(value);
        }catch{
          if(alive.current){setTier('error');reportFailure(t('speedError'));}
        }finally{flight.current=false;if(alive.current)setWorking(false);}
      }
      const title=t(working||tier===undefined?'speedWait':tier===null?'unsupported':tier==='error'?'speedRetry':tier==='fast'?'fastOn':'fastOff');
      return h('button',{type:'button',className:'ve-speed',title,'aria-label':title,'aria-pressed':tier==='fast','aria-busy':working||tier===undefined,'aria-disabled':busy||working||tier==null,onClick:click},icon('M14 2 4 14h7l-1 8 10-12h-7z'));
    }
    function Panel({dir,speed,t,locked,reportFailure,sessionId}) {
      const [choosing,setChoosing]=R.useState(false), trigger=R.useRef(null), restore=R.useRef(false);
      R.useLayoutEffect(()=>{if(!choosing&&restore.current){trigger.current?.focus({preventScroll:true});restore.current=false;}},[choosing]);
      function back(){restore.current=true;setChoosing(false);}
      const state=R.useSyncExternalStore(cb=>dir.store.subscribe(cb),()=>dir.store.getSnapshot());
      const [draft,setDraft]=R.useState(null);
      const drag=R.useRef(null), sending=R.useRef(false);
      const c=state.current;
      const group=state.groups.find(g=>g.id===c?.provider);
      const model=group?.models.find(m=>m.id===c?.model);
      const r=model?.reasoning;
      const identity=JSON.stringify([c?.provider,c?.model]);
      const effective=c?.reasoningEffort??r?.defaultEffort;
      R.useEffect(()=>{
        if(!draft?.submitted)return;
        if(identity!==draft.identity||effective===draft.effort){setDraft(null);return;}
        if(state.pending)return;
        const timeout=setTimeout(()=>setDraft(null),1800);
        return ()=>clearTimeout(timeout);
      },[draft,identity,effective,state.pending]);
      if(!model)return null;
      const view=effortView(model,c.reasoningEffort,t('standard'),c.provider);
      const {levels,index,adjustable,needsSelection}=view;
      const busy=locked||!!state.pending||state.status==='loading';
      const current=draft?.identity===identity && levels[draft.i]?draft.i:index;
      const tracking=draft?.identity===identity && draft.moved && Number.isFinite(draft.raw);
      const position=tracking?Math.min(draft.raw,levels.length-1):current;
      const label=needsSelection&&draft?.identity!==identity?t('chooseEffort'):effortLabel(levels[current]);
      if(choosing)return h('div',{className:'ve26',style:palette(current,levels.length),onBlur:e=>{if(!e.relatedTarget)e.stopPropagation();},onMouseDown:e=>{if(!e.target.closest('input,button'))e.preventDefault();}},
        h('style',null,css),h(Picker,{groups:state.groups,active:c,t,back,busy,pick:row=>{
          if(busy||sending.current)return;
          if(row.selected&&!needsSelection){back();return;}
          submit(selection(row.group.id,row.model,row.model.reasoning?.defaultEffort)).then(ok=>{if(ok)back();});
        }}));
      async function submit(value) {
        const live=dir.store.getSnapshot();
        if(busy||sending.current||live.pending||live.current?.model!==c.model||live.current.provider!==c.provider) return;
        sending.current=true;
        try {
          const result=await dir.select(value);
          if(!result.ok){setDraft(null);reportFailure(result.error?.message||t('error'));}
          return result.ok;
        } catch(e) {setDraft(null);reportFailure(e.message||t('error'));}
        finally {sending.current=false;}
      }
      function commit(i) {
        if(busy||sending.current||!levels[i]||(i===index&&!needsSelection)){setDraft(null);return;}
        setDraft({identity,i,submitted:true,effort:levels[i].id});
        return submit(selection(c.provider,model,levels[i].id));
      }
      const reset=view.reset??levels.findIndex(l=>l.id===r?.defaultEffort);
      const n=needsSelection&&!draft?-1:sceneFor(current,levels.length,levels[current].id);
      const fraction=position/Math.max(1,levels.length-1);
      return h('div',{className:'ve26','data-top':n===4?'':undefined,style:palette(current,levels.length,levels[current].id),'aria-busy':!!state.pending,
        onMouseDown:e=>{if(!e.target.closest('input,select,button'))e.preventDefault();},
        onKeyDown:e=>{if(e.key!=='Escape')e.stopPropagation();},
        onBlur:e=>{if(e.relatedTarget===null)e.stopPropagation();}},
        h('style',null,css+visuals),n>=0?h(Art,{kind:'scene',n}):null,n===4?h(Art,{kind:'frame',n}):null,h('div',{className:'ve-head'},
          h(Speed,{key:sessionId+identity,speed,c,t,busy,reportFailure}),
          h('button',{type:'button',ref:trigger,className:'ve-model',title:`${t('model')} — ${model.name} (${label})`,'aria-label':`${t('model')}: ${model.name}, ${label}`,'aria-haspopup':'listbox','aria-disabled':busy,onClick:()=>{if(!busy)setChoosing(true);}},h('span',{className:'ve-name'},h('span',null,model.name),icon('m5 9 7 7 7-7'))),
          h('button',{type:'button',title:t('reset'),'aria-label':t('reset'),'aria-disabled':busy||reset<0||(reset===index&&!needsSelection),onClick:()=>commit(reset)},icon('M3 5v6h6M3 11a9 9 0 1 1 2 7'))),
        h('div',{className:'ve-caption'},h('span',null,t('effort')),h('b',{'aria-live':'polite',title:label},label)),
        !adjustable?h('div',{className:'ve-rail ve-fixed',role:'img',title:t('fixed'),'aria-label':`${label}: ${t('fixed')}`},
          h('div',{className:'ve-art','aria-hidden':true}),h('div',{className:'ve-lock'},icon('M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3'))):
        h('div',{className:'ve-rail','data-drag':tracking?'':undefined,style:{'--pos':`${100*position/(levels.length-1)}%`}},
          h('div',{className:'ve-art','aria-hidden':true},h('div',{className:'ve-fill',style:{width:`calc(${fraction*100}% + ${14-28*fraction}px)`}}),n>=0?h(Art,{kind:'track',n,fraction}):null),
          h('div',{className:'ve-path','aria-hidden':true},h('div',{className:'ve-orb'})),
          h('input',{type:'range',min:0,max:levels.length-1,step:'any',dir:'ltr',value:position,'aria-disabled':busy,'aria-label':t('effort'),'aria-valuetext':label,
            onKeyDown:e=>{const i={ArrowLeft:current-1,ArrowDown:current-1,ArrowRight:current+1,ArrowUp:current+1,Home:0,End:levels.length-1,PageUp:current+1,PageDown:current-1}[e.key];if(typeof i==='number'){e.preventDefault();if(!busy)commit(snap(i,levels.length));}},
            onPointerDown:e=>{if(busy||!e.isPrimary||e.button!==0){e.preventDefault();return;}drag.current={id:e.pointerId,x:e.clientX,moved:false};},
            onPointerMove:e=>{if(drag.current?.id===e.pointerId&&Math.abs(e.clientX-drag.current.x)>2)drag.current.moved=true;},
            onChange:e=>{if(busy)return;const raw=e.currentTarget.valueAsNumber,i=snap(raw,levels.length);if(drag.current!==null)setDraft({identity,i,raw,moved:drag.current.moved});else commit(i);},
            onPointerUp:e=>{if(drag.current?.id===e.pointerId){drag.current=null;commit(snap(e.currentTarget.valueAsNumber,levels.length));}},
            onPointerCancel:()=>{drag.current=null;setDraft(null);},
            onBlur:()=>{if(drag.current!==null){drag.current=null;setDraft(null);}}
          })));
    }
    return {inject:['slots','modelDirectories','locale','connection'],apply(ctx){
      ctx.effect(()=>ctx.locale.register(ns,{
        en:{chooseEffort:'Choose effort',fastOn:'Fast · Switch to Standard',fastOff:'Standard · Switch to Fast (may use more quota)',speedWait:'Checking speed…',speedRetry:'Speed unavailable · Click to retry',speedError:'Could not confirm speed. Click the lightning bolt to check again.',fixed:'This model has no adjustable reasoning levels.',back:'Back',search:'Search models',empty:'No matching models',standard:'Default',model:'Choose model',unsupported:'Fast mode is not available for this model.',reset:'Reset to default',effort:'Reasoning effort',error:'Could not save selection.'},
        th:{chooseEffort:'เลือกระดับการคิด',fastOn:'Fast · กดเพื่อใช้ Standard',fastOff:'Standard · กดเพื่อใช้ Fast (อาจใช้โควตาเพิ่ม)',speedWait:'กำลังตรวจความเร็ว…',speedRetry:'อ่านความเร็วไม่ได้ · กดเพื่อลองใหม่',speedError:'ยืนยันความเร็วไม่ได้ กดสายฟ้าเพื่อตรวจอีกครั้ง',fixed:'โมเดลนี้ไม่มีระดับการคิดให้ปรับ',back:'ย้อนกลับ',search:'ค้นหาโมเดล',empty:'ไม่พบโมเดลที่ตรงกัน',standard:'ค่าเริ่มต้น',model:'เลือกโมเดล',unsupported:'โมเดลนี้ไม่มีตัวเลือก Fast mode',reset:'คืนค่าเริ่มต้น',effort:'ระดับการคิด',error:'บันทึกการเลือกไม่ได้'},
        zh:{chooseEffort:'选择推理等级',fastOn:'快速 · 切换到标准',fastOff:'标准 · 切换到快速（可能消耗更多额度）',speedWait:'正在检查速度…',speedRetry:'速度不可用，点击重试',speedError:'无法确认速度，请点击闪电重试。',fixed:'此模型没有可调的推理等级。',back:'返回',search:'搜索模型',empty:'未找到模型',standard:'默认',model:'选择模型',unsupported:'此模型没有快速模式选项。',reset:'恢复默认',effort:'推理等级',error:'无法保存选择。'}
      }));
      const models=ctx.modelDirectories,connection=ctx.get('connection');
      const inject=sessionId=>({dir:models.directoryFor(sessionId)});
      const caption='conversation.input.model.label',overlay='conversation.input.overlay';
      const dock='conversation.composer.dock';
      ctx.slots.inject(dock,()=>ctx.slots.register({name:dock,id:'violet-effort-end',order:-100},FrameEnd));
      ctx.slots.inject(caption,()=>ctx.slots.register({name:caption,locale:ns,inject},Badge));
      ctx.slots.inject(overlay,()=>ctx.slots.register({name:overlay,id:'violet-effort-frame',order:-5,locale:ns,inject},ComposerEdge));
      ctx.slots.inject(name,()=>{
        ctx.slots.register({name,id:'violet-effort',order:-10,locale:ns,inject:sessionId=>{
          const dir=models.directoryFor(sessionId);
          return {dir,speed:speedControl(connection.rpc,sessionId,()=>dir.store.getSnapshot().current)};
        }},Panel);
        const right='conversation.input.right';
        ctx.slots.inject(right,()=>ctx.slots.register({name:right,id:'codex-speed',order:0,priority:-10},function VioletSpeedIntegrated(){return null;}));
      });
    }};
  }
});
})();
