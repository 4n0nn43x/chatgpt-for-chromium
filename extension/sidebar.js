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
    if(current)await toggleShare(current).catch(e=>console.warn(e.message));
  }
});
async function panelAction(msg){
  const win=msg.windowId;
  if(!Number.isInteger(win))throw Error('Fenêtre indisponible');

  if(msg.op==='status')await syncGroups();
  const group=workGroups.get(win);
  const pages=await chrome.tabs.query({windowId:win});
  const active=pages.find(t=>t.active);
  const tabs=pages.filter(t=>!t.incognito&&t.groupId===group&&members.get(t.id)===group&&shared.has(t.id))
    .map(t=>({id:t.id,site:shared.get(t.id),active:t.active,title:t.title}));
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
    try{await toggleShare(active);}
    catch(e){throw Error('Partage impossible. '+e.message);}
    if(!shared.has(active.id))throw Error('Brave a interrompu la connexion pendant le partage.');
    return;
  }
  if(!tabs.some(t=>t.id===msg.id))throw Error('Cet onglet a quitté la session.');
  if(['threads','send','pick','undo'].includes(msg.op)){
    if(!current?.site||current.id!==msg.id||readOnly)throw Error('Sélection indisponible.');
    const native=data=>chrome.runtime.sendNativeMessage('local.brave_codex_panel',data);
    if(msg.op==='threads')return native({op:'threads'});
    const session=sessions.get(msg.id);
    if(msg.op==='send'){
      const {token,text,thread}=msg.value;
      if(!session||session.selection!==token)throw Error('Sélection expirée.');
      const check=await inDocument(msg.id,'validate',{token});
      const tab=await ensureMember(msg.id);
      if(!check?.ok||!tab.active||readOnly||sessions.get(msg.id)!==session||session.selection!==token)
        throw Error('Sélection expirée.');
      session.selection=null;
      return native({op:'send',tab:msg.id,token,text,thread});
    }
    const result=await inDocument(msg.id,msg.op,{token:msg.value});
    if(msg.op==='pick'&&result.token)session.selection=result.token;
    if(result.error)throw Error(result.error);
    return result;
  }
  if(!['activate','group_stop','release','clear_logs'].includes(msg.op))throw Error('Commande inconnue');
  return route({name:msg.op,args:{tab:msg.id}});
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(sender.id!==chrome.runtime.id||sender.url?.split('?')[0]!==panelURL)return;
  panelAction(msg).then(data=>respond({data})).catch(e=>respond({error:e.message}));
  return true;
});
