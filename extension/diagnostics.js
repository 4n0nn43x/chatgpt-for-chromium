// Isolated-world fallback. Keep only origin, resource type, status and timing.
function diagnostics(origin,name){
  if(location.origin!==origin)return {error:'Origin changed'};
  if(name==='network'){
    const resources=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')];
    return {source:'Performance API',requests:resources.slice(-100).map(r=>{
      let host='';
      try{host=new URL(r.name).origin;}catch{}
      return {origin:host,type:r.initiatorType,status:r.responseStatus||null,durationMs:Math.round(r.duration)};
    })};
  }
  if(!globalThis.codexIssues){
    const ring=[];
    const push=entry=>{ring.push(entry);if(ring.length>50)ring.shift();};
    const abort=new AbortController();
    addEventListener('error',ev=>{
      if(!ev.isTrusted)return;
      push({kind:ev.target===window?'script':'resource',element:ev.target?.tagName,line:ev.lineno,column:ev.colno});
    },{capture:true,signal:abort.signal});
    addEventListener('securitypolicyviolation',ev=>{
      if(ev.isTrusted)push({kind:'policy',directive:ev.effectiveDirective});
    },{signal:abort.signal});
    globalThis.codexIssues={ring,abort};
  }
  return {source:'Page error events since first call',events:globalThis.codexIssues.ring};
}
