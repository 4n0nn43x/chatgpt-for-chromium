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
  if (!/^https?:/.test(tab.url||'') || tab.incognito) return badge(tab.id,'NO');
  try {
    await enrol(tab,workGroups.get(tab.windowId));
    await startWork(tab.id,new URL(tab.url).origin);
  }catch(e){console.warn(e.message);release(tab.id);return badge(tab.id,'NO');}
  if (port) return;
  const p=chrome.runtime.connectNative('local.brave_codex');
  port=p;
  p.onDisconnect.addListener(()=>{
    console.warn(chrome.runtime.lastError?.message||'Disconnected');
    workGroups.clear();
    for(const id of members.keys()){release(id,false);badge(id,'ERR');}
    shared.clear();
    port=null;
  });
  p.onMessage.addListener(async req=>{
    try {
      if(readOnly&&!safeCommands.has(req.name))throw Error('Lecture seule activée dans le panneau Brave.');
      const response=await route(req);
      if(new TextEncoder().encode(JSON.stringify(response)).length>960000)
        throw Error('Page too large. Use find or a screenshot.');
      p.postMessage(response);
    }
    catch(err){p.postMessage({error:err.message});}
  });
}
async function route({name,args}) {
  if(name==='tabs'){
    await syncGroups();
    return {tabs:Array.from(shared,([tab,origin])=>({tab,origin,group:members.get(tab)}))};
  }
  const tab=args.tab, origin=shared.get(tab);
  if(!origin) throw Error('Tab not shared');
  await ensureMember(tab);
  if(['ungroup','group_stop','activate','open','navigate'].includes(name))return groupCommand(name,args);
  if(name==='release'){release(tab);return {released:true};}
  const state=sessions.get(tab);
  if(!state)throw Error('Debugger disconnected');
  if(name==='console')return {entries:state.logs};
  if(name==='clear_logs'){state.logs.length=0;state.net.length=0;return {cleared:true};}
  if(name==='network')return {entries:state.net};
  if(name==='screenshot')return imageOf(tab);
  if((name==='mouse'||name==='drag')&&!args.frame)return pointer(tab,name,args);
  if(!['frames','issues','find','read','click','select','fill','upload','scroll','mouse','drag'].includes(name))throw Error('Unsupported command');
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
    const marker=document.createElement('div');
    marker.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;width:16px;height:16px;border:2px solid #005de8;border-radius:50%;background:#56c6ff55;transform:translate(-50%,-50%)';
    const move=(px,py)=>{
      marker.style.left=px+'px';marker.style.top=py+'px';
      const e=hit(px,py);
      if(globalThis.lastHover!==e){
        if(globalThis.lastHover?.isConnected)send(globalThis.lastHover,'mouseout',px,py);
        send(e,'mouseover',px,py);globalThis.lastHover=e;
      }
      send(e,'mousemove',px,py);
    };
    if(name==='drag')hit(toX,toY);
    document.documentElement.append(marker);
    setTimeout(()=>marker.remove(),800);
    move(x,y);
    if(name==='drag'){
      send(start,'mousedown',x,y,1);
      let px=x,py=y;
      try{
        for(let i=1;i<=18;i++){
          px=x+(toX-x)*i/18;py=y+(toY-y)*i/18;
          marker.style.left=px+'px';marker.style.top=py+'px';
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
