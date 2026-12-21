;(()=>{
// Pure catalogue helpers are also exercised by the offline regression checks.
function palette(i, count) {
  const p=i/Math.max(1,count-1), hue=Math.round(192+75*p);
  if(i===count-1 && count>1)return {'--ve-accent':'#805fff','--ve-start':'#82a1ff','--ve-mid':'#7843e5'};
  if(i===0)return {'--ve-accent':'#7469f6','--ve-start':'#779eff','--ve-mid':'#5965e9'};
  return {'--ve-accent':`hsl(${hue} 95% 66%)`,'--ve-start':`hsl(${180+44*p} 92% 71%)`,'--ve-mid':`hsl(${hue+8} 76% 57%)`};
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
if (typeof window==='undefined') {
  globalThis.violetTest = {palette,speedControl,selection,snap,results,effortView,effortLabel};
} else window.__ModuleLoader__.load({
  id:'@local/violet-effort',
  factory(require) {
    const R=require('react'), h=R.createElement;
    const name='conversation.input.model.options',ns='violetEffort';
    const css=`
/* Only replace the two direct native rows while our complete selector is present. */
[role=menu]:has(.ve26) > button[role=menuitem]:nth-of-type(-n+2){display:none!important}
@property --ve-accent {syntax:'<color>';inherits:true;initial-value:#9055ff}
@property --ve-mid {syntax:'<color>';inherits:true;initial-value:#b994ff}
@property --ve-start {syntax:'<color>';inherits:true;initial-value:#4f7dff}
[role=menu]:has(.ve26){box-sizing:border-box;width:min(256px,calc(100vw - 24px))!important;border-radius:18px!important}
[role=menu]:has(.ve26 .ve-head){padding:0!important;gap:0!important;border:1px solid color-mix(in srgb,currentColor 9%,transparent);box-shadow:0 6px 16px #00000012}
[role=menu]:has(.ve26 .ve-head) > :is([role=switch],:has([role=switch])):not(:has(.ve26)){display:none!important}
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
      return h('div',{className:'ve26','data-top':adjustable&&current===levels.length-1?'':undefined,style:palette(current,levels.length),'aria-busy':!!state.pending,
        onMouseDown:e=>{if(!e.target.closest('input,select,button'))e.preventDefault();},
        onKeyDown:e=>{if(e.key!=='Escape')e.stopPropagation();},
        onBlur:e=>{if(e.relatedTarget===null)e.stopPropagation();}},
        h('style',null,css),h('div',{className:'ve-head'},
          h(Speed,{key:sessionId+identity,speed,c,t,busy,reportFailure}),
          h('button',{type:'button',ref:trigger,className:'ve-model',title:`${t('model')} · Teamwork — ${model.name} (${label})`,'aria-label':`${t('model')} · Teamwork: ${model.name}, ${label}`,'aria-haspopup':'listbox','aria-disabled':busy,onClick:()=>{if(!busy)setChoosing(true);}},h('b',{'aria-live':'polite'},label),h('span',{className:'ve-name'},h('span',null,model.name),icon('m9 5 7 7-7 7'))),
          h('button',{type:'button',title:t('reset'),'aria-label':t('reset'),'aria-disabled':busy||reset<0||(reset===index&&!needsSelection),onClick:()=>commit(reset)},icon('M3 5v6h6M3 11a9 9 0 1 1 2 7'))),
        !adjustable?h('div',{className:'ve-rail ve-fixed',role:'img',title:t('fixed'),'aria-label':`${label}: ${t('fixed')}`},
          h('div',{className:'ve-art','aria-hidden':true}),h('div',{className:'ve-lock'},icon('M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3'))):
        h('div',{className:'ve-rail','data-drag':tracking?'':undefined,style:{'--pos':`${100*position/(levels.length-1)}%`}},
          h('div',{className:'ve-art','aria-hidden':true}),
          h('div',{className:'ve-path','aria-hidden':true},levels.map((l,i)=>h('i',{className:'ve-dot',key:i,style:{left:`${100*i/(levels.length-1)}%`}})),h('div',{className:'ve-orb'})),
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
