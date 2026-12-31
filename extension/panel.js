const $=id=>document.getElementById(id);
const paths={
 moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
 sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
 shield:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
 tabs:'M4 7h13v13H4zM8 4h12v12M4 11h13M7 9h.1',
 close:'M6 6l12 12M18 6 6 18',
 share:'M12 5v14M5 12h14',
 stop:'M6 6h12v12H6z',
 log:'M4 4h16v16H4ZM7 9l3 3-3 3m6 0h4'
};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
function el(tag,cls='',text=''){
  const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;
}
function theme(dark){
  document.documentElement.classList.toggle('dark',dark);
  $('theme').replaceChildren(icon(dark?'sun':'moon'));
}
theme(localStorage.theme?localStorage.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches);
$('theme').onclick=()=>{const dark=!document.documentElement.classList.contains('dark');localStorage.theme=dark?'dark':'light';theme(dark);};
$('shield').append(icon('shield'));
for(let i=0;i<9;i++)$('signal').append(el('i'));
let win,view='work',selected,state={},seq=0,cache='';
const domain=s=>s?new URL(s).host:'Onglet actuel';
function empty(title,help){
  const n=el('div','empty');n.append(icon(view==='work'?'tabs':'log'),el('b','',title),el('small','',help));return n;
}
function notice(message=''){
  $('notice').textContent=message;$('notice').hidden=!message;
}
async function send(op,id,value){
  const result=await chrome.runtime.sendMessage({windowId:win,op,id,value,view});
  if(result?.error)throw Error(result.error);
  return result.data;
}
async function act(op,id,value){
  try{notice();await send(op,id,value);await refresh();}
  catch(e){notice(e.message);}
}
function render(data){
  const fingerprint=JSON.stringify([data,view,$('filter').value]);
  if(fingerprint===cache)return;
  cache=fingerprint;
  state=data;selected=data.selected;
  const active=data.tabs.find(t=>t.active);
  $("design").hidden=!active?.site||data.readOnly;
  if(pick?.tab!==active?.id||data.readOnly){pick=null;$("editor").hidden=true;}
  $('status').textContent=data.tabs.length&&!data.connected?'Reconnexion…':active?(data.readOnly?'Lecture seule':'Onglet partagé'):data.tabs.length?'Session en cours':'En attente';
  if(active&&!active.site)$('status').textContent='Partage en pause';
  $('hero').classList.toggle('live',!!active);
  $('current').textContent=domain(data.site);
  $('hint').textContent=active?(data.readOnly?'Codex peut lire et capturer cette page.':'Codex peut lire et modifier les pages web partagées du groupe.'):'Le partage inclut les pages web du groupe Codex, sauf les onglets retirés.';
  if(active&&!active.site)$('hint').textContent='En attente d’une page web accessible dans ce groupe.';
  $('share').disabled=!data.active;
  $('share').replaceChildren(icon(active?'stop':'share'),active?'Retirer cet onglet':'Partager cet onglet');
  $('readonly').setAttribute('aria-checked',String(data.readOnly));
  $('readonly').disabled=false;
  $('count').textContent=data.tabs.length;
  $('stop').disabled=!data.tabs.length;
  $('tabs').replaceChildren();$('source').replaceChildren();
  for(const t of data.tabs){
    const name=domain(t.site);
    const row=el('div',t.active?'tab active':'tab');
    const open=el('button','open'),tag=el('span','mark',name[0].toUpperCase());
    const label=el('span','site',t.title||name);
    open.title=t.title||name;
    label.append(el('small','',t.title?name:'Onglet '+t.id));
    open.append(tag,label);open.onclick=()=>act('activate',t.id);
    const off=el('button','icon');off.append(icon('close'));
    off.title='Retirer '+name;off.setAttribute('aria-label',off.title);off.onclick=()=>act('release',t.id);
    row.append(open,off);$('tabs').append(row);
    const option=el('option','',(t.title||name)+' · '+t.id);option.value=t.id;option.selected=t.id===selected;$('source').append(option);
  }
  if(!data.tabs.length)$('tabs').append(empty('Aucun onglet partagé','Partage une page pour démarrer ton groupe de travail.'));
  $('source').hidden=!selected;$('clear').disabled=!selected;
  const filter=$('filter').value.toLowerCase();
  $('entries').replaceChildren();
  for(const item of [...data.entries].reverse()){
    const status=item.level||item.status||item.method||(item.failed?'Échec':'…');
    const text=item.text||[item.type,item.origin].filter(Boolean).join(' · ');
    if(!(status+' '+text).toLowerCase().includes(filter))continue;
    const bad=item.failed||item.status>=400||['error','exception'].includes(item.level);
    const row=el('div',bad?'entry bad':'entry');
    row.append(el('b','',String(status)+'  '),document.createTextNode(text));$('entries').append(row);
  }
  if(!$('entries').childElementCount)$('entries').append(empty('Aucun événement',selected?'Les nouveaux événements apparaîtront ici.':'Partage un onglet pour voir ses diagnostics.'));
}
async function refresh(){
  const request=++seq;
  try{const data=await send('status',selected);if(request===seq)render(data);}
  catch(e){notice('Panneau déconnecté. Rouvre l’extension.');}
}
$('readonly').disabled=true;
$('readonly').onclick=()=>act('mode',null,!state.readOnly);
$('share').onclick=()=>act(state.tabs.some(t=>t.active)?'release':'share',state.active);
$('stop').onclick=()=>act('group_stop',state.tabs[0].id);
$('clear').onclick=()=>act('clear_logs',selected);
$('filter').oninput=()=>render(state);
$('source').onchange=()=>{selected=Number($('source').value);refresh();};
for(const button of document.querySelectorAll('nav button'))button.onclick=()=>{
  view=button.id;
  for(const other of document.querySelectorAll('nav button'))other.setAttribute('aria-pressed',String(other===button));
  $('workview').hidden=view!=='work';$('logs').hidden=view==='work';
  $('filter').value='';$('entries').replaceChildren();refresh();
};
async function init(){
  win=Number(new URLSearchParams(location.search).get('window'))||(await chrome.windows.getCurrent()).id;
  await refresh();
  function schedule(){
    setTimeout(async()=>{
      if(!document.hidden)await refresh();
      schedule();
    },view==='work'?5000:1200);
  }
  schedule();
  chrome.tabs.onActivated.addListener(()=>{if(!document.hidden)refresh();});
  document.addEventListener('visibilitychange',refresh);
}
let pick;
$('pick').onclick=async()=>{
  const tab=state.active;
  $('pick').disabled=true;
  $('pick').textContent='Clique sur la page · Échap pour annuler';
  try{
    notice();
    const result=await send('pick',tab);
    if(tab!==state.active||state.readOnly)return;
    pick={tab,...result};
    $('target').textContent=pick.selector+' · '+pick.size;
    $('editor').hidden=false;
    $('feedback').textContent='';
    conversations();
    $('request').focus();
  }catch(e){notice(e.message);}
  finally{$('pick').disabled=false;$('pick').textContent='Sélectionner un élément';}
};
async function conversations(){
  const current=pick;
  if(!current)return;
  $('thread').replaceChildren(new Option('Choisir une conversation',''));
  $('submit').disabled=true;
  try{
    const result=await send('threads',current.tab);
    if(current!==pick)return;
    if(result.error)throw Error(result.error);
    for(const t of result.threads)
      $('thread').add(new Option(t.project+' · '+t.id.slice(-8)+' · '+t.name,t.id));
    $('feedback').textContent=result.threads.length?'Seules les conversations libres sont proposées.':'Ouvre une conversation Codex et attends la fin du tour.';
  }catch(e){if(current===pick)notice(e.message);}
}
$('reload').onclick=conversations;
$('thread').onchange=()=>{$('submit').disabled=!$('thread').value;};
$('submit').onclick=async event=>{
  const text=$('request').value.trim(),thread=$('thread').value;
  if(!event.isTrusted||!pick||!thread||$('submit').disabled)return;
  if(!text)return $('request').focus();
  const current=pick;
  $('submit').disabled=true;
  $('thread').disabled=$('reload').disabled=true;
  $('feedback').textContent='Envoi en cours…';
  try{
    const result=await send('send',current.tab,{token:current.token,text,thread});
    if(!result?.sent)throw Error(result?.error||'Envoi incertain.');
    if(current===pick){
      $('feedback').textContent='Demande envoyée à Codex.';
      if($('request').value.trim()===text)$('request').value='';
    }
  }catch(e){
    if(current===pick)$('feedback').textContent=e.message+' Vérifie le fil puis sélectionne à nouveau.';
  }finally{
    $('thread').disabled=$('reload').disabled=false;
  }
};
$('undo').onclick=async()=>{
  if(!pick)return;
  try{await send('undo',pick.tab,pick.token);$('feedback').textContent='Aperçu annulé.';}
  catch(e){notice(e.message);}
};
init();
