// Browser APIs only. No debugger attachment or access to other windows.
async function snapshot(tabId,origin) {
  const target={tabId};
  async function verify(){
    const tab=await chrome.tabs.get(tabId);
    if(!tab.active || new URL(tab.url).origin!==origin || shared.get(tabId)!==origin)
      throw Error('Activate the shared tab first');
    return tab.windowId;
  }
  const windowId=await verify();
  const [before]=await chrome.scripting.executeScript({target,func:()=>({width:innerWidth,height:innerHeight,scale:devicePixelRatio})});
  await verify();
  const data=await chrome.tabs.captureVisibleTab(windowId,{format:'jpeg',quality:80});
  await verify();
  const [after]=await chrome.scripting.executeScript({target,func:()=>true});
  if(before.documentId!==after.documentId)throw Error('Document changed');
  const img=await createImageBitmap(await (await fetch(data)).blob());
  try{
    let ratio=Math.min(1,1600/img.width,1300/img.height);
    for(let i=0;i<5;i++,ratio*=0.75){
      const canvas=new OffscreenCanvas(Math.round(img.width*ratio),Math.round(img.height*ratio));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const blob=await canvas.convertToBlob({type:'image/jpeg',quality:0.79});
      if(blob.size>690000)continue;
      const bytes=new Uint8Array(await blob.arrayBuffer());
      let binary='';
      for(let j=0;j<bytes.length;j+=8192)binary+=String.fromCharCode(...bytes.subarray(j,j+8192));
      await verify();
      return {viewport:before.result,imageWidth:canvas.width,imageHeight:canvas.height,jpeg:btoa(binary)};
    }
    throw Error('Screenshot too large');
  }finally{img.close();}
}
async function documents(tabId,origin){
  const records=await chrome.scripting.executeScript({
    target:{tabId,allFrames:true},args:[origin],
    func:expected=>location.origin===expected?{
      title:document.title.slice(0,120),width:innerWidth,height:innerHeight,
      children:[...document.querySelectorAll('iframe')].slice(0,30).map(e=>{
        const r=e.getBoundingClientRect();
        return {name:e.title||e.name,accessible:!!e.contentDocument,x:r.left+e.clientLeft,y:r.top+e.clientTop,width:r.width,height:r.height};
      })
    }:null
  });
  return {frames:records.filter(f=>f.result).map(f=>({frame:f.documentId,main:f.frameId===0,...f.result}))};
}
