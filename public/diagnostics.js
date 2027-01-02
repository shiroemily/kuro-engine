const consoleTab=document.createElement('button');consoleTab.className='tab';consoleTab.title='Console';consoleTab.setAttribute('aria-label','Console');consoleTab.innerHTML=`<span class="tab-icon">${typeof uiIcon==='function'?uiIcon('console'):''}</span><span class="tab-label"> Console</span>`;consoleTab.onclick=()=>switchTab('console');const _rightBtn=document.getElementById('mobile-right-btn');if(_rightBtn)_rightBtn.before(consoleTab);else document.querySelector('.tabs').append(consoleTab);
const consoleRoot=document.createElement('div');consoleRoot.id='tab-console';consoleRoot.className='tab-content';document.querySelector('#tab-settings').after(consoleRoot);
let consoleSelected='',consoleLive=true,consoleFilter='all',consoleSignature='',consoleFetching=false;
let consoleShowReasoning=localStorage.getItem('kuro-console-reasoning')!=='false';

function renderConsole(){
  consoleRoot.replaceChildren();consoleSignature='';
  const toolbar=document.createElement('div');toolbar.className='console-toolbar';
  const title=document.createElement('h2');title.textContent='Console';
  const filter=select([['all','All steps'],['error','Errors'],['running','Running']],consoleFilter);filter.setAttribute('aria-label','Filter traces');filter.onchange=()=>{consoleFilter=filter.value;consoleSignature='';refreshConsole()};
  const live=input('','checkbox');live.checked=consoleLive;live.onchange=()=>consoleLive=live.checked;
  const showReasoning=input('','checkbox');showReasoning.checked=consoleShowReasoning;showReasoning.onchange=()=>{consoleShowReasoning=showReasoning.checked;localStorage.setItem('kuro-console-reasoning',String(consoleShowReasoning));if(consoleSelected)showTrace(consoleSelected)};
  toolbar.append(title,filter,field('Live',live),field('Show reasoning',showReasoning),command('Refresh',()=>{consoleSignature='';return refreshConsole()}),command('Export',async()=>{
    const records=await api('/api/diagnostics/export');const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='kuro-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }),command('Clear logs',async()=>{await api('/api/diagnostics','DELETE');consoleSelected='';consoleSignature='';await refreshConsole()}));
  const layout=document.createElement('div');layout.className='console-layout';
  const list=document.createElement('div');list.id='console-list';list.setAttribute('aria-label','Recorded steps');
  const detail=document.createElement('div');detail.id='console-detail';
  const error=document.createElement('p');error.id='console-error';error.setAttribute('role','alert');
  layout.append(list,detail);consoleRoot.append(toolbar,error,layout);refreshConsole();
}

async function refreshConsole(){
  if(consoleFetching||!consoleRoot.classList.contains('active'))return;
  consoleFetching=true;
  try{
    const all=await api('/api/diagnostics');const records=all.filter(r=>consoleFilter==='all'||r.status===consoleFilter);
    const signature=JSON.stringify(records);if(signature===consoleSignature)return;consoleSignature=signature;
    const list=document.getElementById('console-list');list.replaceChildren();
    if(!records.some(r=>r.id===consoleSelected))consoleSelected=records[0]?.id||'';
    if(!records.length)list.textContent='No recorded steps.';
    for(const record of records){
      const button=document.createElement('button');button.className='trace-row'+(record.id===consoleSelected?' selected':'');button.dataset.status=record.status;
      const label=document.createElement('strong');label.textContent=record.stage;
      const tokPart=record.tokensIn?` | ${record.tokensIn.toLocaleString()}→${(record.tokensOut??0).toLocaleString()}t`:'';
      const cachePct=(record.tokensIn>0&&record.cachedTokens>0)?Math.round((record.cachedTokens/record.tokensIn)*1000)/10:0;
      const cachePart=record.cachedTokens>0?` | ⚡ ${cachePct}% cached (${record.cachedTokens.toLocaleString()}t)`:'';
      const meta=document.createElement('span');meta.textContent=`${new Date(record.startedAt).toLocaleTimeString()} | ${record.status} | ${record.durationMs??'...'} ms${record.model?' | '+record.model:''}${tokPart}${cachePart}`;
      button.append(label,meta);button.onclick=async()=>{consoleSelected=record.id;list.querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b===button));await showTrace(record.id)};list.append(button);
    }
    if(consoleSelected)await showTrace(consoleSelected);else document.getElementById('console-detail').replaceChildren();
    document.getElementById('console-error').textContent='';
  }catch(error){document.getElementById('console-error').textContent=error.message}finally{consoleFetching=false}
}

async function showTrace(id){
  try{
    const entry=await api('/api/diagnostics/'+id);if(id!==consoleSelected)return;
    const root=document.getElementById('console-detail');const opened=new Set([...root.querySelectorAll('details[open]')].map(d=>d.dataset.section));const same=root.dataset.trace===id;root.dataset.trace=id;root.replaceChildren();
    const title=document.createElement('h3');title.textContent=entry.stage;root.append(title);
    const cached=entry.cachedTokens??entry.response?.usageMetadata?.cachedContentTokenCount??entry.response?.body?.usageMetadata?.cachedContentTokenCount??0;
    const cacheLine=entry.tokensIn>0
      ? `\nCache: ${cached.toLocaleString()} / ${entry.tokensIn.toLocaleString()} cached (${Math.round((cached/entry.tokensIn)*1000)/10}% hit)`
      : '';
    const meta=document.createElement('p');meta.textContent=`Run: ${entry.runId}\n${entry.endpoint||''}\nTokens: ${entry.tokensIn!==undefined?entry.tokensIn.toLocaleString():'-'} in / ${entry.tokensOut!==undefined?entry.tokensOut.toLocaleString():'-'} out${cacheLine}`;meta.className='trace-meta';root.append(meta);
    for(const [key,label]of [['error','Error'],['reply','Model reply'],['reasoning','Returned reasoning'],['request','Request'],['response','Raw response'],['output','Parsed output']]){
      if(key==='reasoning'&&!consoleShowReasoning)continue;
      if(entry[key]===undefined&&key!=='reasoning')continue;
      const section=document.createElement('details');section.dataset.section=key;section.open=same?opened.has(key):['error','reply'].includes(key);
      const summary=document.createElement('summary');summary.textContent=label;const pre=document.createElement('pre');pre.textContent=entry[key]===undefined||entry[key]===''?'Not returned by provider':typeof entry[key]==='string'?entry[key]:JSON.stringify(entry[key],null,2);
      section.append(summary,pre);root.append(section);
    }
  }catch(error){document.getElementById('console-error').textContent=error.message}
}
setInterval(()=>{if(consoleLive)refreshConsole()},2000);
