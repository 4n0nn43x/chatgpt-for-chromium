let readOnly=false;
const safeCommands=new Set(['tabs','read','find','frames','console','network','issues','screenshot','group_stop','ungroup','release']);
const panelURL=chrome.runtime.getURL('panel.html');
async function openPanel(tab) {
  if(chrome.sidePanel?.open){
    try{await chrome.sidePanel.open({windowId:tab.windowId});return;}catch{}
  }
  await chrome.windows.create({url:panelURL+'?window='+tab.windowId,type:'popup',width:380,height:740});
}
chrome.action.onClicked.addListener(openPanel);
chrome.commands.onCommand.addListener(async(name,tab)=>{
  if(name==="show-panel"&&tab)return openPanel(tab);
  if(name==='toggle-share'){
    const current=tab||(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0];
    if(current)await toggleShare(current);
  }
});
async function panelAction(msg){
  const win=msg.windowId;
  if(!Number.isInteger(win))throw Error('Fenêtre indisponible');
  const [active]=await chrome.tabs.query({windowId:win,active:true});
  if(msg.op==='status')await syncGroups();
  const group=workGroups.get(win);
  const tabs=[];
  for(const [id,site] of shared){
    if(members.get(id)!==group)continue;
    try{
      const t=await ensureMember(id);
      if(t.windowId===win)tabs.push({id,site,active:t.active});
    }catch{release(id);}
  }
  const current=tabs.find(t=>t.active);
  if(msg.op==='status'){
    let site=current?.site;
    if(!site&&active?.url)site=originOf(active.url);
    const selected=tabs.find(t=>t.id===msg.id)||current||tabs[0];
    const state=sessions.get(selected?.id);
    const entries=msg.view==='console'?state?.logs:msg.view==='network'?state?.net:null;
    return {tabs,site,active:active?.id,readOnly,connected:!!port,selected:selected?.id,entries:entries||[]};
  }
  if(msg.op==='mode'){readOnly=msg.value===true;return;}
  if(msg.op==='share'){
    if(!active||active.id!==msg.id||shared.has(active.id))throw Error('Onglet modifié. Réessaie.');
    if(!originOf(active.url))throw Error('Utilise Ctrl + Maj + Y sur une page web ordinaire.');
    await toggleShare(active);
    if(!shared.has(active.id))throw Error('Partage impossible. Vérifie le groupe et les permissions de Brave.');
    return;
  }
  if(!tabs.some(t=>t.id===msg.id))throw Error('Cet onglet a quitté la session.');
  if(!['activate','group_stop','release','clear_logs'].includes(msg.op))throw Error('Commande inconnue');
  return route({name:msg.op,args:{tab:msg.id}});
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(sender.id!==chrome.runtime.id||sender.url?.split('?')[0]!==panelURL)return;
  panelAction(msg).then(data=>respond({data})).catch(e=>respond({error:e.message}));
  return true;
});
