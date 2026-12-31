importScripts('groups.js','diagnostics.js','inspection.js','sidebar.js');
const shared = new Map();
let port;
const badge = (tabId,text) => chrome.action.setBadgeText({tabId,text}).catch(()=>{});
function release(id,exclude=true) {
  if(exclude&&members.has(id))excluded.add(id);
  stopInspect(id);
  forget(id);
  shared.delete(id);
  badge(id,'');
}
async function startWork(id,origin) {
  shared.set(id,origin);
  await inspect(id);
  await badge(id,'ON');
}
async function toggleShare(tab){
  if (shared.has(tab.id)) return release(tab.id);
  const group=workGroups.get(tab.windowId);
  if(tab.incognito||(tab.url?!originOf(tab.url):group==null||tab.groupId!==group))
    throw Error('Utilise Ctrl + Maj + Y sur une page web ordinaire.');
  try {
    await enrol(tab,group);
    await restore(tab.id);
  }catch(e){
    release(tab.id);
    await badge(tab.id,'NO');
    throw e;
  }
  connectHost();
}
let retryDelay=500;
function connectHost(){
  if(port||!shared.size)return;
  const p=chrome.runtime.connectNative('local.brave_codex');
  port=p;
  function disconnected(reason){
    if(port!==p)return;
    console.warn(reason||'Disconnected');
    port=null;
    if(!shared.size)return;
    for(const id of shared.keys())badge(id,'ERR');
    setTimeout(connectHost,retryDelay);
    retryDelay=Math.min(10000,retryDelay*2);
  }
  p.onDisconnect.addListener(()=>disconnected(chrome.runtime.lastError?.message));
  p.onMessage.addListener(async req=>{
    if(port!==p)return;
    if(retryDelay!==500){
      retryDelay=500;
      for(const id of shared.keys())badge(id,'ON');
    }
    // One reply per request. Never replay a click or forward a late result.
    let replied=false;
    function reply(data){
      if(replied||port!==p)return;
      replied=true;
      clearTimeout(timer);
      try{p.postMessage(data);}
      catch(err){
        disconnected(err.message);
        try{p.disconnect();}catch{}
      }
    }
    const timer=setTimeout(()=>reply({error:'Délai dépassé. Résultat incertain, vérifie la page avant de réessayer.'}),15000);
    try {
      if(readOnly&&!safeCommands.has(req.name))throw Error('Lecture seule activée dans le panneau latéral.');
      const response=await route(req);
      if(new TextEncoder().encode(JSON.stringify(response)).length>960000)
        throw Error('Page too large. Use find or a screenshot.');
      reply(response);
    }
    catch(err){reply({error:err.message});}
  });
}
async function route({name,args}) {
  if(name==='tabs'){
    await syncGroups();
    return {tabs:Array.from(shared,([tab,origin])=>({tab,origin,group:members.get(tab)}))};
  }
  const tab=args.tab;
  if(!shared.has(tab))throw Error('Tab not shared');
  await ensureMember(tab);
  if(name==='release'){release(tab);return {released:true};}
  if(['ungroup','group_stop','activate'].includes(name))return groupCommand(name,args);
  if(!sessions.has(tab)||restoring.has(tab))await restore(tab);
  const origin=shared.get(tab);
  if(!origin)throw Error('Partage en pause. Reviens sur une page HTTP(S).');
  if(name==='open'||name==='navigate')return groupCommand(name,args);
  const state=sessions.get(tab);
  if(!state)throw Error('Debugger disconnected');
  if(name==='close'){
    const current=await inDocument(tab,'read',{});
    const target=await ensureMember(tab);
    if(!args.title||current.title!==args.title||shared.get(tab)!==origin)
      throw Error('Page changed. Read the tab again.');
    if(target.active||target.pinned||target.audible||target.status!=='complete')
      throw Error('Only inactive, loaded, silent and unpinned tabs can be closed.');
    await chrome.tabs.remove(tab);
    release(tab,false);
    return {closed:tab};
  }
  if(name==='console')return {entries:state.logs};
  if(name==='clear_logs'){state.logs.length=0;state.net.length=0;return {cleared:true};}
  if(name==='network')return {entries:state.net};
  if(name==='screenshot')return imageOf(tab);
  if((name==='mouse'||name==='drag')&&!args.frame)return pointer(tab,name,args);
  if(!['preview','frames','issues','find','read','click','select','fill','upload','scroll','mouse','drag'].includes(name))throw Error('Unsupported command');
  const result=await inDocument(tab,name,args);
  await ensureMember(tab);
  return result;
}
async function page(origin,name,args) {
  if(location.origin!==origin) return {error:'Origin changed'};
  const visible=e=>e.isConnected && (e.type==="file" || (e.getClientRects().length>0 && getComputedStyle(e).visibility==="visible"));
  const blocked=e=>e.matches('[type=password],[type=hidden]')||
    /password|otp|one-time|cc-|cardnumber|cvc|cvv|passcode/i.test([e.autocomplete,e.name,e.id].join(' '));
  const label=e=>(e.getAttribute('aria-label')||e.labels?.[0]?.innerText||e.placeholder||e.innerText||e.title||e.name||'').trim().slice(0,120);
  function overlay(){
    const node=document.createElement('div');
    node.setAttribute('aria-hidden','true');
    node.style.cssText='all:initial;position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647';
    document.documentElement.append(node);
    return node;
  }
  async function glide(x,y,duration){
    const marker=globalThis.codexCursor??=overlay();
    if(!marker.isConnected)document.documentElement.append(marker);
    marker.style.cssText+=';width:20px;height:24px;background:#1463ff;clip-path:polygon(0 0,100% 60%,58% 63%,34% 100%);';
    const start=marker.style.transform||'translate('+innerWidth/2+'px,'+innerHeight/2+'px)';
    const end='translate('+x+'px,'+y+'px)';
    const ms=matchMedia('(prefers-reduced-motion: reduce)').matches?0:duration??320;
    marker.style.transform=end;
    clearTimeout(marker.timer);
    marker.timer=setTimeout(()=>marker.remove(),ms+750);
    const animation=marker.animate([{transform:start},{transform:end}],{duration:ms,easing:duration?'linear':'cubic-bezier(.25,.1,.25,1)'});
    if(!duration)await animation.finished;
    return marker;
  }
  if(name==='cursor'){
    await glide(args.x,args.y,args.duration);
    return {ok:true};
  }
  if(name==='pick')return new Promise(resolve=>{
    globalThis.cancelPick?.();
    const cover=overlay(),box=overlay(),controller=new AbortController();
    cover.style.cssText+=';inset:0;pointer-events:auto;cursor:crosshair';
    box.style.cssText+=';outline:2px solid #1463ff;background:#1463ff18';
    function finish(result){
      clearTimeout(timer);
      controller.abort();
      cover.remove();box.remove();delete globalThis.cancelPick;
      resolve(result);
    }
    globalThis.cancelPick=()=>finish({error:'Sélection annulée.'});
    const timer=setTimeout(globalThis.cancelPick,30000);
    window.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();globalThis.cancelPick();}
    },{capture:true,signal:controller.signal});
    cover.onpointermove=cover.onclick=event=>{
      if(!event.isTrusted)return;
      event.stopPropagation();event.preventDefault();
      cover.style.pointerEvents='none';
      const e=document.elementFromPoint(event.clientX,event.clientY);
      cover.style.pointerEvents='auto';
      if(!e||blocked(e)||e.closest('iframe,input,textarea,select,[contenteditable]')){
        box.style.width=box.style.height='0';
        if(event.type==='click')finish({error:'Choisis un élément hors formulaire et iframe.'});
        return;
      }
      const {x,y,width,height}=e.getBoundingClientRect();
      Object.assign(box.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
      if(event.type!=='click')return;
      const path=[];
      for(let node=e;node;node=node.parentElement){
        const index=node.parentElement?[...node.parentElement.children].indexOf(node)+1:1;
        path.unshift(':nth-child('+index+')');
      }
      const token=crypto.getRandomValues(new Uint32Array(4)).join("-");
      globalThis.codexPick={e,token};
      finish({token,selector:path.join(' > '),size:Math.round(width)+' × '+Math.round(height)});
    };
  });
  if(name==='preview'||name==='undo'||name==='validate'){
    const pick=globalThis.codexPick;
    if(!pick||pick.token!==args.token||!pick.e.isConnected)throw Error('Sélection expirée.');
    if(name==='validate')return {ok:true};
    const {e}=pick;
    if(name==='undo'){
      for(const [key,value,priority] of pick.before||[])e.style.setProperty(key,value,priority);
      delete pick.before;
      return {ok:true};
    }
    const entries=Object.entries(args.styles||{});
    const allowed=['color','background-color','font-size','font-weight','text-align','border-radius','padding','margin','line-height','letter-spacing','gap'];
    if(!entries.length||entries.some(([k,v])=>!allowed.includes(k)||typeof v!=='string'||!CSS.supports(k,v)))throw Error('Style invalide.');
    const changes=document.createElement('div').style;
    for(const [k,v] of entries)changes.setProperty(k,v,'important');
    pick.before??=[];
    // CSSOM expands shorthand properties so undo preserves each side.
    for(const key of changes){
      if(!pick.before.some(row=>row[0]===key))pick.before.push([key,e.style.getPropertyValue(key),e.style.getPropertyPriority(key)]);
    }
    for(const [k,v] of entries)e.style.setProperty(k,v,'important');
    return {ok:true};
  }
  if(name==='mouse'||name==='drag'){
    function hit(x,y){
      if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=innerWidth||y>=innerHeight)
        throw Error('Outside viewport');
      const e=document.elementFromPoint(x,y);
      if(!e||blocked(e)||e.matches('iframe,input[type=file],:disabled')||e.closest('label')?.control?.type==='file')
        throw Error('Restricted target or nested frame');
      return e;
    }
    const {x,y,toX,toY,action}=args;
    const start=hit(x,y);
    const send=(e,type,px,py,buttons=0,detail=0)=>{
      const init={clientX:px,clientY:py,buttons,button:0,detail,bubbles:true,cancelable:true,composed:true,view:window};
      if(type.startsWith('mouse'))e.dispatchEvent(new PointerEvent(type.replace('mouse','pointer'),{...init,pointerId:1,pointerType:'mouse',isPrimary:true}));
      e.dispatchEvent(new MouseEvent(type,init));
    };
    const marker=await glide(x,y);
    const move=(px,py)=>{
      const e=hit(px,py);
      if(globalThis.lastHover!==e){
        if(globalThis.lastHover?.isConnected)send(globalThis.lastHover,'mouseout',px,py);
        send(e,'mouseover',px,py);globalThis.lastHover=e;
      }
      send(e,'mousemove',px,py);
    };
    if(name==='drag')hit(toX,toY);
    if(hit(x,y)!==start)throw Error('Target changed');
    move(x,y);
    if(name==='drag'){
      send(start,'mousedown',x,y,1);
      let px=x,py=y;
      try{
        for(let i=1;i<=18;i++){
          px=x+(toX-x)*i/18;py=y+(toY-y)*i/18;
          marker.style.transform='translate('+px+'px,'+py+'px)';
          send(hit(px,py),'mousemove',px,py,1);
          await new Promise(resolve=>setTimeout(resolve,12));
        }
      }finally{send(document.elementFromPoint(px,py)||start,'mouseup',px,py);}
    }else if(action==='click'||action==='doubleClick'){
      for(let n=1;n<=(action==='click'?1:2);n++){
        if(hit(x,y)!==start)throw Error('Target changed');
        send(start,'mousedown',x,y,1,n);start.focus?.({preventScroll:true});
        send(start,'mouseup',x,y,0,n);send(start,'click',x,y,0,n);
      }
      if(action==='doubleClick')send(start,'dblclick',x,y,0,2);
    }else if(action!=='move')throw Error('Unknown mouse action');
    return {ok:true,target:start.tagName};
  }
  if(name==='find'){
    const query=String(args.query||'').trim().toLowerCase();
    if(!query)return {error:'Missing search'};
    const text=document.body.innerText, lower=text.toLowerCase(), matches=[];
    let offset=0;
    while(matches.length<30){
      const at=lower.indexOf(query,offset);
      if(at<0)break;
      matches.push(text.slice(Math.max(0,at-90),at+query.length+140));
      offset=at+query.length;
    }
    return {matches};
  }
  if(name==='read'){
    const nodes=[...document.querySelectorAll('a[href],button,select,input,textarea,[role=button],[role=link],[contenteditable=true]')].filter(e=>visible(e)&&!blocked(e)).slice(0,300);
    globalThis.braveRefs=nodes.map(e=>({e,label:label(e),href:e.href}));
    return {title:document.title.slice(0,150),text:document.body.innerText.slice(0,30000),controls:nodes.map((e,ref)=>({ref,box:e.getBoundingClientRect().toJSON(),accept:e.accept,type:e.type||e.tagName,label:label(e),options:e.tagName==="SELECT"?Array.from(e.options).slice(0,40).map(o=>o.label.slice(0,80)):undefined}))};
  }
  if(name==='scroll'){window.scrollBy(0,Number(args.pixels));return {ok:true};}
  const saved=globalThis.braveRefs?.[args.ref], e=saved?.e;
  if(!e||!visible(e)||blocked(e)||e.disabled||e.href!==saved.href||label(e)!==saved.label)return {error:'Read the page again'};
  if(name==='upload'){
    if(!args.file?.filename)throw Error('No file payload');
    if(e.type!=='file'||e.webkitdirectory||e.files.length)return {error:'Expected empty file input'};
    const {filename,mime,data}=args.file;
    const accepts=e.accept.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
    if(accepts.length&&!accepts.some(x=>x===mime||x==='*/*'||(x.startsWith('.')&&filename.toLowerCase().endsWith(x))||x===mime.split('/')[0]+'/*'))
      return {error:'Rejected by file type filter'};
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const dt=new DataTransfer();
    dt.items.add(new File([bytes],filename,{type:mime}));
    e.files=dt.files;
    e.dispatchEvent(new Event('input',{bubbles:true}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
    return {attached:filename,bytes:bytes.length};
  }
  e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  const rect=e.getBoundingClientRect();
  await glide(rect.x+rect.width/2,rect.y+rect.height/2);
  if(!visible(e)||blocked(e)||e.disabled||e.href!==saved.href||label(e)!==saved.label)return {error:'Read the page again'};
  if(e.type==='file')return {error:'Use upload'};
  if(name==='select'){
    if(e.tagName!=='SELECT'||e.multiple)return {error:'Expected single select'};
    const choices=Array.from(e.options).filter(o=>!o.matches(':disabled')&&o.label===args.label);
    if(choices.length!==1)return {error:'Choose an exact, unique option'};
    e.selectedIndex=choices[0].index;
    e.dispatchEvent(new Event('input',{bubbles:true}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
  } else if(name==='click'){
    if(e.tagName==='A'&&!/^https?:/.test(e.href))return {error:'Unsupported link'};
    e.click();
  } else if(name==='fill'){
    if(typeof args.text!=='string'||e.readOnly)return {error:'Invalid field'};
    if(e.isContentEditable){e.focus();e.innerText=args.text;}
    else {
      if(!['text','email','url','tel','search','textarea'].includes(e.type))return {error:'Unsupported input'};
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,args.text);
    }
    e.dispatchEvent(new Event('input',{bubbles:true}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
  } else return {error:'Unknown tool'};
  return {ok:true};
}
