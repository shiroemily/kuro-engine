let sheetActorId='player',sheetView='overview';
const sheetNode=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=typeof decodeAgeMaskDisplay==='function'?decodeAgeMaskDisplay(text):text;if(className)node.className=className;return node};
const sheetLabel=key=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,s=>s.toUpperCase());

function renderSectionCustomStats(actor, targetSection, headingText) {
  const statCfg = activeSession?.statConfig || { mode: 'rpg-lite', customStats: [] };
  const isPlayer = actor.id === 'player';
  const defs = (statCfg.customStats || []).filter(s => {
    if (s.hidden) return false;
    if ((s.section || 'main') !== targetSection) return false;
    if (s.scope === 'player' && !isPlayer) return false;
    if (s.scope === 'npc' && isPlayer) return false;
    return true;
  });
  if (!defs.length) return null;
  const stats = actor.stats || {};
  const wrap = sheetNode('div', undefined, 'h-section-card');
  if (headingText) {
    const h = sheetNode('h3', headingText);
    h.style.marginTop = '0';
    wrap.append(h);
  }
  const bars = sheetNode('div', undefined, 'vital-grid');
  const vals = sheetNode('dl', undefined, 'attribute-grid');
  for (const def of defs) {
    const val = stats[def.key] ?? def.defaultValue ?? 0;
    const unit = def.unit ? ` ${def.unit}` : '';
    if (def.kind === 'bar') {
      const maxKey = 'max' + def.key[0].toUpperCase() + def.key.slice(1);
      const max = stats[maxKey] ?? def.max ?? 100;
      const min = def.min ?? 0;
      const colorCls = def.color ? ` bar-${def.color}` : '';
      const item = sheetNode('div', undefined, 'vital ' + def.key + colorCls);
      const cap = sheetNode('div', undefined, 'vital-caption');
      cap.append(sheetNode('span', def.label || sheetLabel(def.key)), sheetNode('strong', `${val} / ${max}${unit}`));
      const meter = document.createElement('progress');
      meter.max = max > min ? (max - min) : 1;
      meter.value = Math.max(0, val - min);
      meter.setAttribute('aria-label', def.label || def.key);
      item.append(cap, meter);
      bars.append(item);
    } else {
      const item = sheetNode('div');
      item.append(sheetNode('dt', def.label || sheetLabel(def.key)), sheetNode('dd', `${val}${unit}`));
      vals.append(item);
    }
  }
  if (bars.childElementCount) wrap.append(bars);
  if (vals.childElementCount) wrap.append(vals);
  return wrap;
}

function characterVitals(actor){
  const root=sheetNode('div',undefined,'vital-grid');const used=new Set();
  const inSex=Boolean(actor.state?.hState?.inSexualScene);
  const statCfg=activeSession?.statConfig||{mode:'rpg-lite',customStats:[]};
  const customMap=new Map((statCfg.customStats||[]).map(s=>[s.key.toLowerCase(),s]));
  const currencySym=statCfg.currency?.symbol||'';
  const SEXUAL_VITALS=new Set(['arousal','lust','corruption','inhibition']);
  for(const [key,value]of Object.entries(actor.stats||{})){
    const maximum='max'+key[0].toUpperCase()+key.slice(1);
    if(!(maximum in (actor.stats||{})))continue;
    used.add(key);used.add(maximum);
    const def=customMap.get(key.toLowerCase());
    if(def?.hidden)continue;
    if(def?.section && def.section !== 'main')continue;
    if(SEXUAL_VITALS.has(key.toLowerCase())&&!inSex)continue;
    const colorCls=def?.color?` bar-${def.color}`:'';
    const label=def?.label||sheetLabel(key);
    const unit=def?.unit?` ${def.unit}`:'';
    const item=sheetNode('div',undefined,'vital '+key+colorCls);const caption=sheetNode('div',undefined,'vital-caption');caption.append(sheetNode('span',label),sheetNode('strong',`${value} / ${actor.stats[maximum]}${unit}`));
    const meter=document.createElement('progress');meter.max=actor.stats[maximum]>0?actor.stats[maximum]:1;meter.value=Math.max(0,value);meter.setAttribute('aria-label',label);item.append(caption,meter);root.append(item);
  }
  const attributes=sheetNode('dl',undefined,'attribute-grid');
  for(const [key,value]of Object.entries(actor.stats||{}))if(!used.has(key)){
    const def=customMap.get(key.toLowerCase());
    if(def?.hidden)continue;
    if(def?.section && def.section !== 'main')continue;
    const label=def?.label||(key==='money'?(statCfg.currency?.name||'Wealth'):sheetLabel(key));
    const display=key==='money'&&currencySym?`${currencySym}${Number(value).toLocaleString()}`:def?.unit?`${value} ${def.unit}`:String(value);
    const item=sheetNode('div');item.append(sheetNode('dt',label),sheetNode('dd',display));attributes.append(item);
  }
  if(attributes.childElementCount)root.append(attributes);
  if(!Object.keys(actor.stats||{}).length)root.append(sheetNode('p','No recorded stats.','sheet-muted'));
  return root;
}

function sheetData(value){
  if(value===null||value===undefined||value==='')return sheetNode('span','Not recorded','sheet-muted');
  if(typeof value!=='object')return sheetNode('span',String(value));
  if(Array.isArray(value)){const list=sheetNode('ul');for(const item of value){const row=sheetNode('li');row.append(sheetData(item));list.append(row)}return list}
  const list=sheetNode('dl',undefined,'sheet-facts');for(const [key,item]of Object.entries(value)){const dd=sheetNode('dd');dd.append(sheetData(item));list.append(sheetNode('dt',sheetLabel(key)),dd)}return list;
}

function showCharacterSheet(id,view=sheetView){
  const actor=[activeSession.player,...activeSession.characters].find(c=>c.id===id);if(!actor)return;
  sheetActorId=id;sheetView=view;
  const root=editorModal(actor.name);root.classList.add('character-sheet');document.querySelector('.modal').classList.add('sheet-modal');
  document.querySelector('#control-actions button').textContent='Close';
  const toolbar=sheetNode('div',undefined,'sheet-toolbar');
  if (actor.avatar) {
    const av = document.createElement('img');
    av.src = actor.avatar; av.alt = actor.name;
    av.className = 'avatar-thumb-lg';
    toolbar.append(av);
  }
  const picker=select([activeSession.player,...activeSession.characters].map(c=>[c.id,c.name]),id);picker.setAttribute('aria-label','Character sheet');picker.onchange=()=>showCharacterSheet(picker.value);toolbar.append(picker,command('Edit character',()=>editCharacter(id)));root.append(toolbar);
  const meta=[id==='player'?'Player':actor.role,activeSession.locations.find(l=>l.id===actor.locationId)?.name].filter(Boolean).join(' / ');
  const metaEl = sheetNode('p',meta,'sheet-muted');
  if (actor.dialogueColor) {
    const sw = document.createElement('span');
    sw.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:50%;background:${actor.dialogueColor};margin-left:8px;vertical-align:middle;border:1px solid var(--border)`;
    sw.title = 'Fixed dialogue color: ' + actor.dialogueColor;
    metaEl.append(sw);
  }
  root.append(metaEl);
  const tabs=sheetNode('div',undefined,'sheet-tabs');tabs.setAttribute('role','tablist');
  const isNormalMode = activeSession?.statConfig?.mode === 'normal';
  const showAbilitiesTab = !isNormalMode || (Array.isArray(actor.abilities) && actor.abilities.length > 0);
  const sheetTabList = [
    ['overview','Overview'],['hstate','H-State'],['skills','Skills'],['wardrobe','Clothing'],['inventory','Inventory'],
    ...(showAbilitiesTab ? [['abilities','Abilities']] : []),
    ['conditions','Conditions'],['relationships','Relationships'],
  ];
  for(const [key,label]of sheetTabList){
    const tab=command(label,()=>showCharacterSheet(id,key));tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(view===key));tabs.append(tab);
  }root.append(tabs);
  const body=sheetNode('div',undefined,'sheet-body');root.append(body);
  if(view==='overview'){
    body.append(characterVitals(actor));
    const otherTrackers = renderSectionCustomStats(actor, 'other', 'Other Trackers');
    if (otherTrackers) body.append(otherTrackers);
    if(id==='player'&&!actor.sheetInitialized)body.append(command('Initialize player sheet',async()=>{
      if(busy)throw new Error('A turn is already running');busy=true;
      try{activeSession=await api(`/api/sessions/${activeSession.id}/initialize-player`,'POST',{revision:activeSession.revision});renderSession();renderSystems();showCharacterSheet(id)}finally{busy=false}
    }));
    const prefHead=sheetNode('div',undefined,'sheet-item-title');
    prefHead.style.marginTop='10px';
    prefHead.append(sheetNode('h3','Likes & Dislikes'),command('Edit Preferences',()=>editLikesDislikes(id)));
    body.append(prefHead);
    const likesArr=Array.isArray(actor.likes)?actor.likes:[];
    const dislikesArr=Array.isArray(actor.dislikes)?actor.dislikes:[];
    if(!likesArr.length&&!dislikesArr.length){
      body.append(sheetNode('p','No likes or dislikes recorded yet.','sheet-muted'));
    }else{
      if(likesArr.length){
        const row=sheetNode('div',undefined,'pref-pills');
        for(const item of likesArr)row.append(sheetNode('span','+ '+item,'like-pill'));
        body.append(row);
      }
      if(dislikesArr.length){
        const row=sheetNode('div',undefined,'pref-pills');
        for(const item of dislikesArr)row.append(sheetNode('span','− '+item,'dislike-pill'));
        body.append(row);
      }
    }
    for(const key of ['description','basicInfo','personality','speech','backstory','state']){
      if(!actor[key])continue;
      const val=key==='state'&&typeof actor[key]==='object'?Object.fromEntries(Object.entries(actor[key]).filter(([k])=>k!=='hState')):actor[key];
      if(val&&Object.keys(Object(val)).length){body.append(sheetNode('h3',sheetLabel(key)),sheetData(val));}
    }
  }else if(view==='hstate'){
    renderHStateTab(body, actor, id);
  }else if(view==='relationships'){
    const AXES=[
      ['romance','Rom','Romance','pos'],
      ['friendship','Fri','Friendship','pos'],
      ['closeness','Clo','Closeness','pos'],
      ['sex','Sex','Sex','pink'],
      ['animosity','Ani','Animosity','neg'],
      ['jealousy','Jea','Jealousy','neg'],
      ['contempt','Con','Contempt','neg'],
      ['unique','Uni','Unique','purple'],
    ];
    const renderRelMatrix=(entries)=>{
      const extraAxes=[...new Set(entries.flatMap(e=>Object.keys(e.rel||{})))].filter(k=>!AXES.some(a=>a[0]===k));
      const cols=[...AXES,...extraAxes.map(k=>[k,sheetLabel(k).slice(0,4),sheetLabel(k),'pos'])];
      const wrap=sheetNode('div',undefined,'table-scroll');
      const table=sheetNode('table',undefined,'rel-matrix');
      const thead=document.createElement('thead');
      const hrow=document.createElement('tr');
      hrow.append(sheetNode('th','Character'));
      for(const [,short,full]of cols){const th=sheetNode('th',short);th.title=full;hrow.append(th);}
      thead.append(hrow);table.append(thead);
      const tbody=document.createElement('tbody');
      for(const entry of entries){
        const tr=document.createElement('tr');
        const tdName=sheetNode('td',undefined,'rel-target');
        tdName.append(sheetNode('strong',entry.name));
        if(entry.isRef)tdName.append(sheetNode('span',' (ref)','sheet-muted'));
        tr.append(tdName);
        const rel=entry.rel||{};
        for(const [axis,,,tone]of cols){
          const v=rel[axis];
          const num=typeof v==='number'?v:0;
          const td=sheetNode('td',v===undefined?'—':String(v),'rel-cell'+(num>0?' rel-'+tone:num<0?' rel-neg':' rel-zero'));
          tr.append(td);
        }
        tbody.append(tr);
        if(entry.note||entry.legacyScore){
          const noteRow=document.createElement('tr');noteRow.className='rel-note-row';
          const tdNote=document.createElement('td');tdNote.colSpan=cols.length+1;
          tdNote.textContent=[entry.note,entry.legacyScore].filter(Boolean).join(' · ');
          noteRow.append(tdNote);tbody.append(noteRow);
        }
      }
      table.append(tbody);wrap.append(table);return wrap;
    };

    const allActors=[activeSession.player,...activeSession.characters];
    const outgoingTargets=[...new Set([...Object.keys(actor.relationships||{}),...Object.keys(actor.relationshipNotes||{}),...Object.keys(actor.relationshipScores||{})])];
    const outgoingEntries=outgoingTargets.map(target=>{
      const reference=activeSession.references?.find(r=>r.id===target);
      const name=allActors.find(c=>c.id===target)?.name||reference?.name||target;
      return {
        name, isRef: Boolean(reference),
        rel: actor.relationships?.[target]||{},
        note: actor.relationshipNotes?.[target]||'',
        legacyScore: target in (actor.relationshipScores||{}) ? `Untyped score: ${actor.relationshipScores[target]} (scale unspecified)` : '',
      };
    });
    const incomingEntries=allActors.filter(other=>other.id!==id&&(other.relationships?.[id]||other.relationshipNotes?.[id]||id in (other.relationshipScores||{}))).map(other=>({
      name: other.name, isRef: false,
      rel: other.relationships?.[id]||{},
      note: other.relationshipNotes?.[id]||'',
      legacyScore: id in (other.relationshipScores||{}) ? `Untyped score: ${other.relationshipScores[id]} (scale unspecified)` : '',
    }));

    const factionStandings = renderSectionCustomStats(actor, 'factions', 'Faction Standings');
    if (factionStandings) body.append(factionStandings);

    if(!outgoingEntries.length&&!incomingEntries.length){
      if (!factionStandings) body.append(sheetNode('p','No recorded relationships.','sheet-muted'));
    }else{
      if(outgoingEntries.length){
        body.append(sheetNode('h3',`${actor.name}'s View of Others`),renderRelMatrix(outgoingEntries));
      }
      if(incomingEntries.length){
        body.append(sheetNode('h3',`How Others View ${actor.name}`),renderRelMatrix(incomingEntries));
      }
    }
    const btnWrap=sheetNode('div',undefined,'btn-row');
    btnWrap.append(command('Edit relationship',editRelationship));
    body.append(btnWrap);
  }else{
    body.append(command('Add '+({skills:'skill',wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[view]),()=>editSheetItem(id,view)));
    let items=actor[view]||[];
    if(view==='wardrobe'){
      const filter=select([['all','All clothing'],['worn','Worn'],['carried','Carried'],['stored','Stored'],['lost','Lost'],['destroyed','Destroyed']],'all');filter.setAttribute('aria-label','Clothing status');body.append(filter);
      filter.onchange=()=>list.querySelectorAll('[data-status]').forEach(row=>row.hidden=filter.value!=='all'&&row.dataset.status!==filter.value);
      items=[...items].sort((a,b)=>['base','middle','outer','armor','accessory'].indexOf(a.layer)-['base','middle','outer','armor','accessory'].indexOf(b.layer));
    }
    const list=sheetNode('div',undefined,'sheet-items');body.append(list);
    if(!items.length)list.append(sheetNode('p','No records yet.','sheet-muted'));
    for(const item of items){
      const entry=sheetNode('section',undefined,'sheet-item');entry.dataset.status=item.status||'';
      const title=sheetNode('div',undefined,'sheet-item-title');title.append(sheetNode('h3',item.name),command('Edit',()=>editSheetItem(id,view,item)));entry.append(title);
      if(view==='skills'){
        const lvl=Number(item.level??1);
        const maxLvl=lvl>10?100:10;
        if(item.category)entry.append(sheetNode('p',item.category,'sheet-muted'));
        const meterRow=sheetNode('div',undefined,'skill-meter');
        const meter=document.createElement('progress');meter.max=maxLvl;meter.value=Math.max(0,lvl);meter.setAttribute('aria-label',item.name);
        meterRow.append(meter,sheetNode('strong',`Lv ${lvl} / ${maxLvl}`));
        entry.append(meterRow);
        if(item.description)entry.append(sheetNode('p',item.description));
        list.append(entry);
        continue;
      }
      if(item.description)entry.append(sheetNode('p',item.description));
      if(view==='wardrobe'){
        entry.append(sheetNode('p',[sheetLabel(item.layer),item.status,item.slots.join(', ')].filter(Boolean).join(' / '),'sheet-muted'));
        const metrics=sheetNode('div',undefined,'garment-metrics');for(const key of ['durability','cleanliness','wetness']){const label=sheetNode('label',`${sheetLabel(key)} ${item[key]}%`);const meter=sheetNode('progress');meter.max=100;meter.value=item[key];meter.setAttribute('aria-label',sheetLabel(key));label.append(meter);metrics.append(label)}entry.append(metrics);
      }
      const data=Object.fromEntries(Object.entries(item).filter(([key,value])=>!['id','name','description','slots','layer','status','durability','cleanliness','wetness'].includes(key)&&value!==''));entry.append(sheetData(data));list.append(entry);
    }
    if(view==='wardrobe'&&actor.clothes){const legacy=sheetNode('details');legacy.append(sheetNode('summary','Legacy clothing notes'),sheetData(actor.clothes));body.append(legacy)}
  }
}

function editLikesDislikes(actorId){
  if(busy)return;
  const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===actorId));
  if(!actor)return;
  const root=editorModal(`Likes & Dislikes — ${actor.name}`);
  const likesInput=document.createElement('textarea');
  likesInput.rows=4;
  likesInput.placeholder='One item per line (or comma-separated)';
  likesInput.value=(actor.likes||[]).join('\n');
  const dislikesInput=document.createElement('textarea');
  dislikesInput.rows=4;
  dislikesInput.placeholder='One item per line (or comma-separated)';
  dislikesInput.value=(actor.dislikes||[]).join('\n');
  root.append(field('Likes',likesInput),field('Dislikes',dislikesInput));
  const parseList=val=>val.split(/[\n,]/).map(s=>s.trim()).filter(Boolean);
  document.getElementById('control-actions').append(command('Save',async()=>{
    if(busy)throw new Error('A turn is already running');
    actor.likes=parseList(likesInput.value);
    actor.dislikes=parseList(dislikesInput.value);
    await saveSystems(actorId==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===actorId?actor:c)});
    showCharacterSheet(actorId,'overview');
  }));
}

const sheetFields={
  skills:{name:'text',category:'text',level:'number',description:'text'},
  wardrobe:{name:'text',description:'text',slots:['head','neck','shoulders','torso','arms','hands','waist','legs','feet','back','other'],layer:['base','middle','outer','armor','accessory'],status:['worn','carried','stored','lost','destroyed'],material:'text',color:'text',fit:'text',coverage:'text',fastening:'text',alterations:'text',damage:'text',durability:'percent',cleanliness:'percent',wetness:'percent',location:'text',protection:'text',properties:'text'},
  inventory:{name:'text',description:'text',quantity:'number',equipped:'boolean',slot:'text',location:'text',condition:'text',effects:'text'},
  abilities:{name:'text',description:'text',kind:['skill','spell','passive','other'],cost:'text',limitations:'text'},
  conditions:{name:'text',description:'text',severity:['minor','moderate','severe'],duration:'text'},
};

function editSheetItem(actorId,collection,existing){
  if(busy)return;const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===actorId));
  const item=existing||{id:crypto.randomUUID(),level:1,quantity:1,durability:100,cleanliness:100,wetness:0,layer:'outer',status:'worn'};
  const root=editorModal(existing?'Edit '+existing.name:'New '+({skills:'skill',wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[collection]));
  const grid=sheetNode('div',undefined,'sheet-edit-grid');root.append(grid);const controls={};
  for(const [key,type]of Object.entries(sheetFields[collection])){
    if(key==='slots'){
      const group=sheetNode('fieldset');group.append(sheetNode('legend','Body slots'));const boxes=[];
      for(const slot of type){const box=input('','checkbox');box.checked=(item.slots||[]).includes(slot);box.value=slot;group.append(field(sheetLabel(slot),box));boxes.push(box)}
      grid.append(group);controls[key]=()=>boxes.filter(b=>b.checked).map(b=>b.value);continue;
    }
    let control;
    if(Array.isArray(type))control=select(type.map(v=>[v,sheetLabel(v)]),item[key]||type[0]);
    else if(type==='boolean'){control=input('','checkbox');control.checked=item[key]??false}
    else if(type==='percent'||type==='number'){control=input(item[key]??0,'number');control.min=0;control.max=type==='percent'?100:100000;control.step=type==='percent'?'any':'1'}
    else{control=key==='description'?document.createElement('textarea'):input();control.value=item[key]||''}
    grid.append(field(sheetLabel(key),control));controls[key]=()=>{
      if(type==='boolean')return control.checked;
      if(type==='percent'||type==='number'){if(!control.value||!control.checkValidity())throw new Error('Invalid '+sheetLabel(key));return Number(control.value)}return control.value;
    };
  }
  const save=async(remove=false)=>{
    if(busy)throw new Error('A turn is already running');
    const values=Object.fromEntries(Object.entries(controls).map(([key,read])=>[key,read()]));if(!remove&&!values.name.trim())throw new Error('Name is required');
    const items=(actor[collection]||[]).filter(i=>i.id!==item.id);if(!remove)items.push({id:item.id,...values});actor[collection]=items;
    await saveSystems(actorId==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===actorId?actor:c)});showCharacterSheet(actorId,collection);
  };
  const actions=document.getElementById('control-actions');actions.append(command('Save',()=>save()));
  if(existing)actions.append(command('Delete record',async()=>{if(confirm('Delete this record permanently?'))await save(true)}));
}

function defaultHState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    inSexualScene: Boolean(src.inSexualScene),
    orgasm: { current: Number(src.orgasm?.current ?? 0), count: Number(src.orgasm?.count ?? 0) },
    vitality: Number(src.vitality ?? 100),
    cycle: {
      day: Number(src.cycle?.day ?? 1),
      totalDays: Number(src.cycle?.totalDays ?? 28),
      phase: String(src.cycle?.phase ?? 'Follicular'),
      pregnancy: String(src.cycle?.pregnancy ?? 'No'),
      conceptionChance: Number(src.cycle?.conceptionChance ?? 0),
    },
    sexBody: {
      breasts: String(src.sexBody?.breasts ?? ''),
      pussy: String(src.sexBody?.pussy ?? ''),
      ass: String(src.sexBody?.ass ?? ''),
      thighs: String(src.sexBody?.thighs ?? ''),
      penis: String(src.sexBody?.penis ?? ''),
    },
    insertions: Array.isArray(src.insertions) ? src.insertions : [],
    fluidsInside: Array.isArray(src.fluidsInside) ? src.fluidsInside : [],
    sexSkills: Array.isArray(src.sexSkills) ? src.sexSkills : [],
    fetishes: Array.isArray(src.fetishes) ? src.fetishes : [],
    antiFetishes: Array.isArray(src.antiFetishes) ? src.antiFetishes : [],
  };
}

function renderHStateTab(body, actor, actorId, editing = false) {
  body.replaceChildren();
  const hs = defaultHState(actor.state?.hState);
  const saveH = async (nextHs) => {
    if (busy) throw new Error('A turn is already running');
    const copy = structuredClone(actor);
    copy.state = { ...(copy.state || {}), hState: nextHs };
    await saveSystems(actorId === 'player' ? { player: copy } : { characters: activeSession.characters.map(c => c.id === actorId ? copy : c) });
    showCharacterSheet(actorId, 'hstate');
  };

  const sceneStatus = sheetNode('div', hs.inSexualScene ? 'Sexual scene: Active (managed by engine)' : 'Sexual scene: Inactive (managed by engine)', 'status-pill' + (hs.inSexualScene ? ' active' : ''));

  if (!editing) {
    // Clean, balanced read-only H-State view with header Edit button
    const headBar = sheetNode('div', undefined, 'h-head-bar');
    headBar.append(sceneStatus, command('Edit H-State', () => renderHStateTab(body, actor, actorId, true)));
    body.append(headBar);

    const summary = sheetNode('div', undefined, 'h-summary-grid');
    const addCard = (lbl, mainVal, subVal = '') => {
      const card = sheetNode('div', undefined, 'h-summary-card');
      card.append(sheetNode('div', lbl, 'h-sum-label'), sheetNode('div', mainVal, 'h-sum-val'));
      if (subVal) card.append(sheetNode('div', subVal, 'h-sum-sub'));
      summary.append(card);
    };
    addCard('Sexual Vitality', `${hs.vitality} / 100`);
    addCard('Orgasm Meter', `${hs.orgasm.current} / 100`, `Climaxes: ${hs.orgasm.count}`);
    addCard('Cycle', `Day ${hs.cycle.day}/${hs.cycle.totalDays} · ${hs.cycle.phase}`, `Pregnancy: ${hs.cycle.pregnancy} (${hs.cycle.conceptionChance}%)`);
    body.append(summary);

    const sexStats = ['arousal', 'lust', 'corruption', 'inhibition'].filter(k => k in (actor.stats || {}));
    if (sexStats.length) {
      const vitalsCard = sheetNode('div', undefined, 'h-section-card');
      const vitals = sheetNode('div', undefined, 'vital-grid h-vitals');
      for (const key of sexStats) {
        const val = actor.stats[key];
        const max = actor.stats['max' + key[0].toUpperCase() + key.slice(1)] ?? 100;
        const item = sheetNode('div', undefined, 'vital ' + key);
        const cap = sheetNode('div', undefined, 'vital-caption');
        cap.append(sheetNode('span', sheetLabel(key)), sheetNode('strong', `${val} / ${max}`));
        const meter = document.createElement('progress');
        meter.max = max > 0 ? max : 100; meter.value = Math.max(0, val);
        item.append(cap, meter); vitals.append(item);
      }
      vitalsCard.append(vitals);
      body.append(vitalsCard);
    }
    const customH = renderSectionCustomStats(actor, 'h-state', 'Custom H-Trackers');
    if (customH) body.append(customH);

    const bodyParts = Object.entries(hs.sexBody).filter(([, v]) => v && v.trim() !== '');
    const bodyCard = sheetNode('div', undefined, 'h-section-card');
    bodyCard.append(sheetNode('h3', 'Sex Body'));
    if (bodyParts.length) {
      const grid = sheetNode('div', undefined, 'h-body-grid');
      for (const [k, v] of bodyParts) {
        const row = sheetNode('div', undefined, 'h-body-row');
        row.append(sheetNode('span', sheetLabel(k), 'h-body-k'), sheetNode('span', v, 'h-body-v'));
        grid.append(row);
      }
      bodyCard.append(grid);
    } else {
      bodyCard.append(sheetNode('p', 'No anatomical details recorded.', 'sheet-muted'));
    }
    body.append(bodyCard);

    if (hs.insertions.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      c.append(sheetNode('h3', 'Insertions (cm)'));
      const ul = sheetNode('ul');
      for (const x of hs.insertions) ul.append(sheetNode('li', `${x.canal}: ${x.depthCm}/${x.maxDepthCm}cm${x.comment ? ' (' + x.comment + ')' : ''}`));
      c.append(ul); body.append(c);
    }
    if (hs.fluidsInside.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      c.append(sheetNode('h3', 'Fluids Inside (ml)'));
      const ul = sheetNode('ul');
      for (const x of hs.fluidsInside) ul.append(sheetNode('li', `${x.canal}: ${x.currentMl}/${x.capacityMl}ml${x.fluidTypes ? ' ' + x.fluidTypes : ''}`));
      c.append(ul); body.append(c);
    }
    if (hs.sexSkills.length || hs.fetishes.length || hs.antiFetishes.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      if (hs.sexSkills.length) {
        c.append(sheetNode('h3', 'Sex Skills'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const s of hs.sexSkills) pills.append(sheetNode('span', `${s.name} Lv ${s.level ?? 0}`, 'persona-tag-pill'));
        c.append(pills);
      }
      if (hs.fetishes.length) {
        c.append(sheetNode('h3', 'Fetishes'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const f of hs.fetishes) pills.append(sheetNode('span', `${f.name} L${f.level ?? 1}`, 'like-pill'));
        c.append(pills);
      }
      if (hs.antiFetishes.length) {
        c.append(sheetNode('h3', 'Anti-Fetishes'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const f of hs.antiFetishes) pills.append(sheetNode('span', `${f.name} L${f.level ?? 1}`, 'dislike-pill'));
        c.append(pills);
      }
      body.append(c);
    }
    return;
  }
  body.append(sceneStatus);

  const orgasmVal = input(hs.orgasm.current, 'number'); orgasmVal.min = 0; orgasmVal.max = 100;
  const orgasmCount = input(hs.orgasm.count, 'number'); orgasmCount.min = 0;
  const vitality = input(hs.vitality, 'number'); vitality.min = 0; vitality.max = 100;
  const cycleDay = input(hs.cycle.day, 'number'); cycleDay.min = 1;
  const cycleTotal = input(hs.cycle.totalDays, 'number'); cycleTotal.min = 1;
  const cyclePhase = input(hs.cycle.phase);
  const pregnancy = input(hs.cycle.pregnancy);
  const conception = input(hs.cycle.conceptionChance, 'number'); conception.min = 0; conception.max = 100;

  const grid = sheetNode('div', undefined, 'sheet-edit-grid');
  grid.append(
    field('Sexual vitality (0-100)', vitality),
    field('Orgasm meter (0-100)', orgasmVal),
    field('Climax count', orgasmCount),
    field('Cycle day', cycleDay),
    field('Cycle total days', cycleTotal),
    field('Cycle phase', cyclePhase),
    field('Pregnancy status', pregnancy),
    field('Conception chance (%)', conception)
  );
  body.append(grid);

  const bodyHeading = sheetNode('h3', 'Sex Body');
  body.append(bodyHeading);
  const bodyGrid = sheetNode('div', undefined, 'sheet-edit-grid');
  const bodyInputs = {};
  for (const part of ['breasts', 'pussy', 'ass', 'thighs', 'penis']) {
    bodyInputs[part] = input(hs.sexBody[part]);
    bodyGrid.append(field(sheetLabel(part), bodyInputs[part]));
  }
  body.append(bodyGrid);

  const insJson = document.createElement('textarea');
  insJson.rows = 2;
  insJson.value = hs.insertions.map(x => `${x.canal}: ${x.depthCm}/${x.maxDepthCm}cm${x.comment ? ' (' + x.comment + ')' : ''}`).join('\n');
  insJson.placeholder = 'One per line: Vagina: 14/16cm (Deep)';
  const flJson = document.createElement('textarea');
  flJson.rows = 2;
  flJson.value = hs.fluidsInside.map(x => `${x.canal}: ${x.currentMl}/${x.capacityMl}ml ${x.fluidTypes || ''}`).join('\n');
  flJson.placeholder = 'One per line: Womb: 45/150ml Cum';
  body.append(field('Insertions (cm)', insJson), field('Fluids inside (ml)', flJson));

  const saveBtn = command('Save H-State', async () => {
    const parseIns = insJson.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^([^:]+):\s*([\d.]+)\s*\/\s*([\d.]+)\s*cm(?:\s*\(([^)]+)\))?/i);
      return m ? { canal: m[1].trim(), depthCm: Number(m[2]), maxDepthCm: Number(m[3]), comment: (m[4] || '').trim() } : { canal: l, depthCm: 0, maxDepthCm: 0, comment: '' };
    });
    const parseFl = flJson.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^([^:]+):\s*([\d.]+)\s*\/\s*([\d.]+)\s*ml(?:\s+(.*))?/i);
      return m ? { canal: m[1].trim(), currentMl: Number(m[2]), capacityMl: Number(m[3]), fluidTypes: (m[4] || 'Fluid').trim() } : { canal: l, currentMl: 0, capacityMl: 0, fluidTypes: '' };
    });
    await saveH({
      ...hs,
      inSexualScene: hs.inSexualScene,
      orgasm: { current: Number(orgasmVal.value) || 0, count: Number(orgasmCount.value) || 0 },
      vitality: Number(vitality.value) || 0,
      cycle: {
        day: Number(cycleDay.value) || 1,
        totalDays: Number(cycleTotal.value) || 28,
        phase: cyclePhase.value.trim(),
        pregnancy: pregnancy.value.trim() || 'No',
        conceptionChance: Number(conception.value) || 0,
      },
      sexBody: Object.fromEntries(Object.entries(bodyInputs).map(([k, el]) => [k, el.value.trim()])),
      insertions: parseIns,
      fluidsInside: parseFl,
    });
  });
  const climaxBtn = command('+ Record Climax', async () => {
    await saveH({ ...hs, orgasm: { current: 0, count: hs.orgasm.count + 1 } });
  });
  const btnRow = sheetNode('div', undefined, 'btn-row');
  btnRow.append(command('Cancel', () => renderHStateTab(body, actor, actorId, false)), climaxBtn, saveBtn);
  body.append(btnRow);
}
