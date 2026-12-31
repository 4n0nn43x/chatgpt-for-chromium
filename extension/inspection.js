// Fixed debugger commands only. Untrusted page data never supplies executable code.
const sessions=new Map();
const originOf=value=>{try{return allowedURL(value).origin;}catch{return null;}};
function record(list,item) {
  list.push(item);
  if(list.length>100)list.shift();
}
function clean(text){
  return String(text).slice(0,500)
    .replace(/https?:[^\s]+/gi,'[url]')
    .replace(/(?:cookie|bearer|authorization|password|secret|token|api[_-]?key|session|credential).*/ig,'[private]')
    .replace(/[\w.+-]+@[\w.-]+|[\w-]{25,}/g,'[redacted]');
}
async function command(tab,method,params={},sessionId){
  const s=sessions.get(tab);
  if(!s)throw Error('Debugger unavailable');
  await ensureMember(tab);
  if(sessions.get(tab)!==s || (sessionId&&!s.children.has(sessionId)))throw Error('Access ended');
  const result=await chrome.debugger.sendCommand({tabId:tab,...(sessionId?{sessionId}:{})},method,params);
  if(sessions.get(tab)!==s)throw Error('Access ended');
  return result;
}
function stopInspect(tab){
  if(sessions.delete(tab))chrome.debugger.detach({tabId:tab}).catch(()=>{});
}
chrome.debugger.onDetach.addListener(({tabId},reason)=>{
  if(!sessions.delete(tabId))return;
  if(reason!=='target_closed'||!shared.has(tabId))return release(tabId);
  // The target can disappear before its tab. Never reconnect after user cancellation.
  shared.set(tabId,null);
  badge(tabId,'...');
});
const restoring=new Map();
function restore(id){
  if(!restoring.has(id)){
    const task=inspect(id).then(async()=>{
      const {frameTree}=await command(id,'Page.getFrameTree');
      await ensureMember(id);
      const site=originOf(frameTree.frame.url);
      if(!site)throw Error('Page HTTP(S) indisponible.');
      shared.set(id,site);
      await badge(id,'ON');
    }).catch(error=>{
      stopInspect(id);
      throw error;
    }).finally(()=>restoring.delete(id));
    restoring.set(id,task);
  }
  return restoring.get(id);
}
const auto={autoAttach:true,waitForDebuggerOnStart:false,flatten:true,filter:[{type:'iframe',exclude:false},{exclude:true}]};
async function enable(tab,sid){
  for(const method of ['Page.enable','Runtime.enable','Network.enable','Log.enable'])
    await command(tab,method,{},sid);
  await command(tab,'Target.setAutoAttach',auto,sid);
}
async function inspect(tab){
  await ensureMember(tab);
  await chrome.debugger.attach({tabId:tab},'1.3');
  if(!members.has(tab)){
    await chrome.debugger.detach({tabId:tab}).catch(()=>{});
    throw Error('Tab released during attach');
  }
  sessions.set(tab,{logs:[],net:[],children:new Set(),worlds:new Map()});
  try{await enable(tab);}catch(e){stopInspect(tab);throw e;}
}
chrome.debugger.onEvent.addListener((source,method,p)=>{
  const id=source.tabId,s=sessions.get(id);
  if(!s||!members.has(id))return;
  if(method==='Target.attachedToTarget'&&p.targetInfo.type==='iframe'){
    s.children.add(p.sessionId);
    enable(id,p.sessionId).catch(()=>s.children.delete(p.sessionId));
    return;
  }
  if(method==='Target.detachedFromTarget'){s.children.delete(p.sessionId);return;}
  if(method==='Page.frameNavigated'){
    s.worlds.delete(p.frame.id);
    if(!source.sessionId&&!p.frame.parentId){
      const site=originOf(p.frame.url);
      if(!site&&p.frame.url!=='about:blank'&&!p.frame.unreachableUrl){release(id);return;}
      if(!shared.has(id))return;
      s.selection=null;
      shared.set(id,site);
      badge(id,site?'ON':'...');
    }
  }
  if(method==='Network.responseReceived'||method==='Network.requestWillBeSent'){
    const response=p.response;
    const origin=originOf((response||p.request).url);
    if(origin)record(s.net,{origin,type:p.type,status:response?.status,method:p.request?.method,time:Date.now()});
  }
  if(method==='Network.loadingFailed')record(s.net,{type:p.type,failed:true,time:Date.now()});
  if(method==='Runtime.consoleAPICalled'){
    const text=p.args.slice(0,5).map(a=>a.type==='string'?clean(a.value):'['+a.type+']').join(' ').slice(0,500);
    record(s.logs,{level:p.type,text,time:Date.now()});
  } else if(method==='Runtime.exceptionThrown'){
    const err=p.exceptionDetails;
    record(s.logs,{level:'exception',text:clean(err.exception?.description||err.text),line:err.lineNumber});
  } else if(method==='Log.entryAdded'){
    record(s.logs,{level:p.entry.level,text:clean(p.entry.text)});
  }
});
async function frameList(tab){
  const frames=new Map();
  function walk(tree,sid){
    const f=tree.frame,origin=originOf(f.url);
    if(origin)frames.set(f.id,{frame:f.id,origin,main:!sid&&!f.parentId,sid,loader:f.loaderId});
    for(const child of tree.childFrames||[])walk(child,sid);
  }
  walk((await command(tab,'Page.getFrameTree')).frameTree);
  for(const sid of sessions.get(tab).children){
    try{walk((await command(tab,'Page.getFrameTree',{},sid)).frameTree,sid);}catch{}
  }
  return [...frames.values()];
}
async function inDocument(tab,name,args){
  const s=sessions.get(tab),frames=await frameList(tab);
  if(name==='frames')return {frames:frames.map(({frame,origin,main})=>({frame,origin,main}))};
  const f=frames.find(item=>args.frame?item.frame===args.frame:item.main);
  if(!f)throw Error('Frame unavailable. Refresh frames.');
  let world=s.worlds.get(f.frame);
  if(!world||world.loader!==f.loader||world.sid!==f.sid){
    const {executionContextId}=await command(tab,'Page.createIsolatedWorld',{frameId:f.frame,worldName:'codex-form'},f.sid);
    world={loader:f.loader,sid:f.sid,executionContextId};
    s.worlds.set(f.frame,world);
  }
  const fn=name==='issues'?diagnostics:page;
  const out=await command(tab,'Runtime.callFunctionOn',{
    executionContextId:world.executionContextId,functionDeclaration:fn.toString(),
    arguments:[f.origin,name,args].map(value=>({value})),returnByValue:true,awaitPromise:true
  },f.sid);
  if(out.exceptionDetails)throw Error(clean(out.exceptionDetails.exception?.description||'Page action failed'));
  return out.result.value;
}
async function imageOf(tab){
  const {cssVisualViewport:v}=await command(tab,'Page.getLayoutMetrics');
  for(const quality of [74,42,18]){
    const {data}=await command(tab,'Page.captureScreenshot',{format:'jpeg',quality,captureBeyondViewport:false});
    if(data.length>910000)continue;
    const image=await createImageBitmap(await (await fetch('data:image/jpeg;base64,'+data)).blob());
    const result={viewport:{width:v.clientWidth,height:v.clientHeight},imageWidth:image.width,imageHeight:image.height,jpeg:data};
    image.close();
    return result;
  }
  throw Error('Reduce the viewport size');
}
async function pointer(tab,name,a){
  const {cssVisualViewport:v}=await command(tab,'Page.getLayoutMetrics');
  const valid=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<v.clientWidth&&y<v.clientHeight;
  if(!valid(a.x,a.y)||name==='drag'&&!valid(a.toX,a.toY))throw Error('Outside viewport');
  const send=(type,x,y,buttons,clickCount=0)=>command(tab,'Input.dispatchMouseEvent',
    {type,x,y,buttons,clickCount,button:buttons||clickCount?'left':'none'});
  let {x,y}=a;
  const cursor=await inDocument(tab,'cursor',{x,y});
  if(cursor.error||readOnly)throw Error(cursor.error||'Lecture seule');
  await send('mouseMoved',x,y,0);
  if(name==='drag'||['click','doubleClick'].includes(a.action)){
    for(let count=1;count<=(a.action==='doubleClick'?2:1);count++){
      await send('mousePressed',x,y,1,count);
      try{
        if(name==='drag')await inDocument(tab,'cursor',{x:a.toX,y:a.toY,duration:260});
        if(name==='drag')for(let i=1;i<=16;i++){
          x=a.x+(a.toX-a.x)*i/16;y=a.y+(a.toY-a.y)*i/16;
          await send('mouseMoved',x,y,1);
          await new Promise(resolve=>setTimeout(resolve,14));
        }
      }finally{await send('mouseReleased',x,y,0,count);}
    }
  } else if(a.action!=='move')throw Error('Unknown action');
  return {ok:true};
}
