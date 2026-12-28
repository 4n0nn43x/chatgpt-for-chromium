// Only a toolbar gesture or a deliberate open call can enrol a tab.
// Group membership alone never grants access.
const members = new Map();
const workGroups = new Map();

function allowedURL(raw) {
  const url=new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw Error('Expected an ordinary HTTP(S) URL');
  return url;
}
async function enrol(tab, existing) {
  if(tab.incognito || tab.pinned)throw Error('Use an unpinned regular tab');
  if(tab.groupId>=0 && tab.groupId!==existing && existing!=null)
    throw Error('Remove this tab from its existing group first');
  if(existing==null && tab.groupId>=0){
    const prior=await chrome.tabGroups.get(tab.groupId);
    if(prior.title!=='Codex')throw Error('Select an ungrouped tab');
    existing=tab.groupId;
  }
  const id=await chrome.tabs.group({tabIds:[tab.id], ...(existing==null?{}:{groupId:existing})});
  workGroups.set(tab.windowId,id);
  members.set(tab.id,id);
  if(chrome.tabGroups)await chrome.tabGroups.update(id,{title:'Codex',color:'blue'}).catch(()=>{});
  return id;
}
async function ensureMember(id) {
  const group=members.get(id);
  if(group==null)throw Error('Outside Codex group');
  const tab=await chrome.tabs.get(id);
  if(tab.groupId!==group || members.get(id)!==group || tab.incognito) {
    release(id);
    throw Error('Tab left Codex group');
  }
  return tab;
}
function forget(id) {
  const group=members.get(id);
  members.delete(id);
  if(group!=null && !Array.from(members.values()).includes(group)){
    for (const [win,g] of workGroups)if(g===group)workGroups.delete(win);
  }
}
chrome.tabs.onUpdated.addListener((id,change)=>{
  if(members.has(id)&&change.groupId!==undefined&&members.get(id)!==change.groupId) release(id);
});
chrome.tabs.onDetached.addListener(id=>{if(members.has(id))release(id);});
chrome.tabs.onRemoved.addListener(id=>{if(members.has(id))release(id);});

async function groupCommand(name,args) {
  const tab=await ensureMember(args.tab);
  const group=tab.groupId;
  if(name==='ungroup'){
    await chrome.tabs.ungroup(tab.id);
    if(members.has(tab.id))release(tab.id);
    return {released:tab.id};
  }
  if(name==='group_stop'){
    const ids=[...members.keys()].filter(id=>members.get(id)===group);
    for(const id of ids)release(id);
    return {released:ids.length};
  }
  if(name==='activate'){
    await chrome.tabs.update(tab.id,{active:true});
    return {active:tab.id};
  }
  if(name==='open'){
    const url=allowedURL(args.url);
    const child=await chrome.tabs.create({windowId:tab.windowId,active:false,url:'about:blank'});
    try {
      await ensureMember(tab.id);
      await enrol(child,group);
      await ensureMember(child.id);
      await startWork(child.id,url.origin);
      await chrome.tabs.update(child.id,{url:url.href,active:true});
      return {tab:child.id,group,requiresShare:false};
    } catch(e) {
      release(child.id);
      const current=await chrome.tabs.get(child.id).catch(()=>null);
      if(current?.groupId===group && current?.url==='about:blank')
        await chrome.tabs.remove(child.id).catch(()=>{});
      throw e;
    }
  }
  if(name==='navigate'){
    const url=allowedURL(args.url);
    await chrome.tabs.update(tab.id,{url:url.href});
    return {navigating:true};
  }
  throw Error('Unknown group command');
}
