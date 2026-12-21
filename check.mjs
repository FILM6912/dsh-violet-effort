import assert from 'node:assert/strict';
import './client.js';
const {palette,speedControl,selection,snap,results,effortView,effortLabel}=globalThis.violetTest;
const supported=['none','minimal','low','medium','high','xhigh','max'];
const {sceneFor}=globalThis.violetTest;
const {frameHeight}=globalThis.violetTest;
const {motionLoop,accentAge}=globalThis.violetTest;
// Replay a 117ms stall while both the panel and the composer are visible.
{
  let queued=null;
  const seen={scene:[],frame:[]};
  const send=motionLoop(fn=>{assert.equal(queued,null);queued=fn;return 1},()=>{queued=null},
    (_,kind)=>(n,t,w,h,f,changed)=>seen[kind].push({t,n,changed}));
  function step(ms){const run=queued;queued=null;run(ms)}
  for(const kind of Object.keys(seen))send({id:kind,kind,canvas:{},width:400,height:100,n:4,visible:true,still:false});
  for(const ms of [0,16.7,33.4,150.4,167.1,183.8])step(ms);
  assert.deepEqual(seen.scene,seen.frame,'all layers use the same clock');
  assert.equal(seen.frame.length,6);
  const dt=seen.scene.slice(1).map(({t},i)=>t-seen.scene[i].t);
  assert.ok(dt.every(d=>d>0&&d<=.034),'a stall must not skip a chunk of motion');
  send({id:'scene',visible:false});send({id:'frame',still:true});step(200);
  assert.equal(queued,null,'no idle frames for hidden or reduced-motion layers');
  const paused=seen.frame.at(-1).t;
  send({id:'frame',still:false});step(50000);
  assert.equal(seen.frame.at(-1).t,paused,'no catch-up after hiding');
  send({id:'scene',remove:true});step(50016.7);
  assert.ok(seen.frame.at(-1).t>paused,'closing the menu keeps the active composer clock');
  send({id:'frame',n:2});step(50033.4);
  const change=seen.frame.at(-1).changed;
  send({id:'frame',n:2,width:620});step(50050.1);
  assert.equal(seen.frame.at(-1).changed,change,'resizing is not an effort change');
  send({id:'frame',remove:true});assert.equal(queued,null);
  assert.ok(Math.abs(accentAge(3.21,3.2,2.77)-.44)<1e-8,'last ember crosses the loop boundary');
  assert.ok(accentAge(.01,3.2,2.77)<0,'no ember before the first cue');
  console.log('Shared timeline, dropped frames, pause/resume and loop seams passed');
}
for(const hz of [60,90,120,144]){
  let queued,prev=-1,draws=0;
  const update=motionLoop(fn=>{queued=fn;return 0},()=>{queued=null},()=>((n,t)=>{
    assert.ok(t>prev);prev=t;draws++;
  }));
  update({id:1,kind:'badge',canvas:{},width:150,height:28,n:4,visible:true,still:false});
  for(let i=0;i<=hz*12;i++)queued(i*1000/hz);
  assert.ok(Math.abs(draws-721)<=1,`cadence drift on ${hz}Hz screen: ${draws}`);
  update({id:1,remove:true});assert.equal(queued,null);
}
assert.equal(frameHeight(902,1006),100,'zero-height overlay must span the composer');
assert.equal(frameHeight(812,1006),190,'multiline composer');
assert.equal(frameHeight(902,850),0,'ignore unrelated dock above this composer');
for (const [ids,expected] of [
  [supported,[0,0,0,1,2,3,4]],
  [['low','high','max'],[0,2,4]],
  [['low','medium','high','xhigh'],[0,1,2,4]],
  [['low','high'],[0,4]],
  [['high'],[-1]]
]) assert.deepEqual(ids.map((id,i)=>sceneFor(i,ids.length,id)),expected);
assert.equal(palette(2,3,'max')['--ve-accent'],'#ff5364');
assert.equal(palette(1,3,'high')['--ve-accent'],'#ffdb52');
console.log('Scene mapping, terminal-only fire and fixed models passed');
const astra=(ids,defaultEffort)=>({id:'gpt-6.3-astra',reasoning:{efforts:ids.map(id=>({id,name:id})),defaultEffort}});
const mixed=astra([...supported,'persistent'],'medium');
for(const model of [mixed,astra(supported,'medium'),astra([...supported,'persistent'],'persistent')]){
  const view=effortView(model,'persistent','Default','codex');
  assert.deepEqual(view.levels.map(l=>l.id),supported);
  assert.equal(view.needsSelection,true);
  const reset=model.reasoning.defaultEffort==='medium'?'medium':'high';
  assert.equal(view.levels[view.reset].id,reset);
  assert.equal(selection('codex',model,'persistent').reasoningEffort,reset);
  for(const id of supported){
    const saved=effortView(model,id,'Default','codex');
    assert.ok(!saved.needsSelection);
    assert.equal(saved.levels[saved.index].id,id);
    assert.equal(selection('codex',model,id).reasoningEffort,id);
  }
}
const fixedCodex=astra(['persistent'],'persistent');
assert.equal(effortView(fixedCodex,'persistent','Default','codex').adjustable,false);
assert.deepEqual(selection('codex',fixedCodex,'persistent'),{provider:'codex',model:fixedCodex.id});
assert.equal(selection('other',mixed,'persistent').reasoningEffort,'persistent');
assert.equal(selection('codex',astra(['low','persistent'],'persistent'),'persistent').reasoningEffort,'low');
assert.equal(selection('codex',astra(['high','persistent']),undefined).reasoningEffort,undefined);
console.log('Codex slider, stale session reset, model defaults and provider isolation passed');
const glm={id:'glm-5.4',reasoning:{efforts:['low','high','max'].map(id=>({id,name:id}))}};
assert.equal(selection('zai',glm,glm.reasoning.defaultEffort).reasoningEffort,'low');
for(const saved of [undefined,'off','medium','low','high','max']){
  const view=effortView(glm,saved,'Default','zai');
  assert.deepEqual(view.levels.map(l=>l.id),['low','high','max']);
  assert.equal(view.needsSelection,!['low','high','max'].includes(saved));
  assert.equal(selection('zai',glm,saved).reasoningEffort,view.levels[view.index].id);
}
assert.equal(selection('other',glm,undefined).reasoningEffort,undefined);
assert.equal(selection('zai',{...glm,reasoning:{...glm.reasoning,defaultEffort:'high'}},undefined).reasoningEffort,'high');
for(const name of ['XHigh','Extra High','Max','Ultra','สูงสุด',undefined,'  ']){
  const efforts=[{id:'low',name:'Low'},{id:'xhigh',name}];
  const model={id:'sample',reasoning:{efforts,defaultEffort:'low'}};
  const {levels,index}=effortView(model,'xhigh','Default');
  assert.equal(effortLabel(levels[index]),name?.trim()||'xhigh');
  assert.equal(selection('test',model,levels[index].id).reasoningEffort,'xhigh');
}
for(const provider of ['glm','codex','other']){
  const model={id:provider+'-test'};
  const view=(reasoning,saved)=>effortView({...model,reasoning},saved,'Default');
  const efforts=[{id:'low',name:'Low'},{id:'high',name:'High'}];
  for(const reasoning of [undefined,{}, {efforts:[]},{efforts:[efforts[0]],defaultEffort:'low'}]){
    const fixed=view(reasoning);
    assert.equal(fixed.adjustable,false);assert.equal(fixed.levels.length,1);
    assert.ok(fixed.levels[fixed.index].name);
  }
  assert.deepEqual(selection(provider,model,'high'),{provider,model:model.id});
  assert.equal(view({efforts}).levels.length,3);
  assert.equal(view({efforts,defaultEffort:'high'}).index,1);
  assert.equal(view({efforts,defaultEffort:'high'},'low').index,0);
  assert.equal(view({efforts},'old').levels[0].retained,true);
  assert.equal(view({efforts},'high').adjustable,true);
}
console.log('Multi-provider, fixed level, absent metadata, retained and adjustable states passed');
const groups=[{id:'glm',name:'glm',models:[{id:'glm-5',name:'glm-5'}]},{id:'codex',name:'OpenAI Codex',models:[{id:'sol',name:'GPT-6.2 Sol'},{id:'astra',name:'GPT-6.3 Astra'}]}];
const find=q=>results(groups,{provider:'codex',model:'astra'},q);
assert.equal(find('')[0].selected,true);
assert.equal(find('gPt63')[0].model.id,'astra');
assert.equal(find('glm').length,1);
assert.equal(find('openai').length,2);
assert.equal(find('zzzz').length,0);
assert.equal(groups[1].models[0].id,'sol');
console.log('Model filter, active-first ordering and catalog immutability passed');
for(let count=2;count<=20;count++) {
  for(let i=0;i<count;i++) {
    assert.equal(snap(i-.49,count),i);
    assert.equal(snap(i+.49,count),i);
    assert.equal(snap(i+.51,count),Math.min(i+1,count-1));
  }
}
console.log('Continuous slider snap and endpoint checks passed');
for(let count=2;count<=20;count++) assert.equal(new Set(Array.from({length:count},(_,i)=>palette(i,count)['--ve-accent'])).size,count);
const a={id:'test',reasoning:{efforts:[{id:'low'},{id:'high'}]}}, b={...a,id:'test-fast'};
const c=Object.freeze({provider:'codex',model:'gpt-6.3-astra',reasoningEffort:'medium'});
let live=c,tier='fast',fail=false,ignore=false;
const writes=[];
const rpc={async call(channel,method,payload){
  assert.equal(channel,'/api');
  assert.equal(payload.sessionId,'test-session');
  if(method==='subscriptions-auth.speed')return {ok:true,value:{tier,fastModels:[c.model]}};
  assert.equal(method,'subscriptions-auth.setSpeed');
  if(fail)return {ok:false,error:{message:'write failed'}};
  writes.push(payload);if(!ignore)tier=payload.tier;
  return {ok:true};
}};
const control=speedControl(rpc,'test-session',()=>live);
assert.equal(await control.read(c),'fast');
assert.equal(writes.length,0);
assert.equal(await control.toggle(c,'fast'),'standard');
assert.equal(await control.toggle(c,'standard'),'fast');
assert.deepEqual(writes,['standard','fast'].map(tier=>({sessionId:'test-session',model:c.model,tier})));
assert.equal(live.reasoningEffort,'medium');
live={...c,provider:'glm'};assert.equal(await control.read(live),null);
await assert.rejects(control.toggle(c,'fast'));
live={...c,model:'unsupported'};assert.equal(await control.read(live),null);
await assert.rejects(control.toggle(live,'fast'));assert.equal(writes.length,2);
live=c;fail=true;await assert.rejects(control.toggle(c,'fast'));
fail=false;ignore=true;await assert.rejects(control.toggle(c,'fast'));
assert.equal(await control.read(c),'fast');
console.log('Session speed, readback, model guard and failure checks passed');
assert.deepEqual(selection('x',b,'high'),{provider:'x',model:'test-fast',reasoningEffort:'high'});
for(const id of [undefined,'not-supported']) assert.deepEqual(selection('x',a,id),{provider:'x',model:'test'});
console.log('Color, effort preservation and default checks passed');
