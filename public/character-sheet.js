let sheetActorId='player',sheetView='overview';
const sheetNode=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node};
const sheetLabel=key=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,s=>s.toUpperCase());

function characterVitals(actor){
  const root=sheetNode('div',undefined,'vital-grid');const used=new Set();
  for(const [key,value]of Object.entries(actor.stats)){
    const maximum='max'+key[0].toUpperCase()+key.slice(1);
    if(!(maximum in actor.stats))continue;
    used.add(key);used.add(maximum);
    const item=sheetNode('div',undefined,'vital '+key);const caption=sheetNode('div',undefined,'vital-caption');caption.append(sheetNode('span',sheetLabel(key)),sheetNode('strong',`${value} / ${actor.stats[maximum]}`));
    const meter=document.createElement('progress');meter.max=actor.stats[maximum]>0?actor.stats[maximum]:1;meter.value=Math.max(0,value);meter.setAttribute('aria-label',sheetLabel(key));item.append(caption,meter);root.append(item);
  }
  const attributes=sheetNode('dl',undefined,'attribute-grid');
  for(const [key,value]of Object.entries(actor.stats))if(!used.has(key)){const item=sheetNode('div');item.append(sheetNode('dt',sheetLabel(key)),sheetNode('dd',String(value)));attributes.append(item)}
  root.append(attributes);if(!Object.keys(actor.stats).length)root.append(sheetNode('p','No recorded stats.','sheet-muted'));return root;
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
  const toolbar=sheetNode('div',undefined,'sheet-toolbar');const picker=select([activeSession.player,...activeSession.characters].map(c=>[c.id,c.name]),id);picker.setAttribute('aria-label','Character sheet');picker.onchange=()=>showCharacterSheet(picker.value);toolbar.append(picker,command('Edit character',()=>editCharacter(id)));root.append(toolbar);
  const meta=[id==='player'?'Player':actor.role,activeSession.locations.find(l=>l.id===actor.locationId)?.name].filter(Boolean).join(' / ');root.append(sheetNode('p',meta,'sheet-muted'));
  const tabs=sheetNode('div',undefined,'sheet-tabs');tabs.setAttribute('role','tablist');
  for(const [key,label]of [['overview','Overview'],['hstate','H-State'],['wardrobe','Clothing'],['inventory','Inventory'],['abilities','Abilities'],['conditions','Conditions'],['relationships','Relationships']]){
    const tab=command(label,()=>showCharacterSheet(id,key));tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(view===key));tabs.append(tab);
  }root.append(tabs);
  const body=sheetNode('div',undefined,'sheet-body');root.append(body);
  if(view==='overview'){
    body.append(characterVitals(actor));
    if(id==='player'&&!actor.sheetInitialized)body.append(command('Initialize player sheet',async()=>{
      if(busy)throw new Error('A turn is already running');busy=true;
      try{activeSession=await api(`/api/sessions/${activeSession.id}/initialize-player`,'POST',{revision:activeSession.revision});renderSession();renderSystems();showCharacterSheet(id)}finally{busy=false}
    }));
    for(const key of ['description','basicInfo','personality','speech','backstory','state'])if(actor[key]&&Object.keys(Object(actor[key])).length){body.append(sheetNode('h3',sheetLabel(key)),sheetData(actor[key]))}
  }else if(view==='hstate'){
    renderHStateTab(body, actor, id);
  }else if(view==='relationships'){
    const targets=new Set([...Object.keys(actor.relationships),...Object.keys(actor.relationshipNotes||{}),...Object.keys(actor.relationshipScores||{})]);
    if(!targets.size)body.append(sheetNode('p','No recorded relationships.','sheet-muted'));
    for(const target of targets){const reference=activeSession.references?.find(r=>r.id===target);body.append(sheetNode('h3',[activeSession.player,...activeSession.characters].find(c=>c.id===target)?.name||reference?.name||target));if(reference)body.append(sheetNode('p','Referenced entity / no character sheet','sheet-muted'));body.append(sheetData(actor.relationships[target]||{}));if(actor.relationshipNotes?.[target])body.append(sheetNode('p',actor.relationshipNotes[target]));if(target in (actor.relationshipScores||{}))body.append(sheetNode('p',`Untyped score: ${actor.relationshipScores[target]} (scale unspecified)`))}
    body.append(command('Edit relationship',editRelationship));
  }else{
    body.append(command('Add '+({wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[view]),()=>editSheetItem(id,view)));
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

const sheetFields={
  wardrobe:{name:'text',description:'text',slots:['head','neck','shoulders','torso','arms','hands','waist','legs','feet','back','other'],layer:['base','middle','outer','armor','accessory'],status:['worn','carried','stored','lost','destroyed'],material:'text',color:'text',fit:'text',coverage:'text',fastening:'text',alterations:'text',damage:'text',durability:'percent',cleanliness:'percent',wetness:'percent',location:'text',protection:'text',properties:'text'},
  inventory:{name:'text',description:'text',quantity:'number',equipped:'boolean',slot:'text',location:'text',condition:'text',effects:'text'},
  abilities:{name:'text',description:'text',kind:['skill','spell','passive','other'],cost:'text',limitations:'text'},
  conditions:{name:'text',description:'text',severity:['minor','moderate','severe'],duration:'text'},
};

function editSheetItem(actorId,collection,existing){
  if(busy)return;const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===actorId));
  const item=existing||{id:crypto.randomUUID(),quantity:1,durability:100,cleanliness:100,wetness:0,layer:'outer',status:'worn'};
  const root=editorModal(existing?'Edit '+existing.name:'New '+({wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[collection]));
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

function renderHStateTab(body, actor, actorId) {
  const hs = defaultHState(actor.state?.hState);
  const saveH = async (nextHs) => {
    if (busy) throw new Error('A turn is already running');
    const copy = structuredClone(actor);
    copy.state = { ...(copy.state || {}), hState: nextHs };
    await saveSystems(actorId === 'player' ? { player: copy } : { characters: activeSession.characters.map(c => c.id === actorId ? copy : c) });
    showCharacterSheet(actorId, 'hstate');
  };

  const sceneStatus = sheetNode('div', hs.inSexualScene ? 'Sexual scene: Active (managed by engine)' : 'Sexual scene: Inactive (managed by engine)', 'status-pill' + (hs.inSexualScene ? ' active' : ''));
  const orgasmVal = input(hs.orgasm.current, 'number'); orgasmVal.min = 0; orgasmVal.max = 100;
  const orgasmCount = input(hs.orgasm.count, 'number'); orgasmCount.min = 0;
  const vitality = input(hs.vitality, 'number'); vitality.min = 0; vitality.max = 100;
  const cycleDay = input(hs.cycle.day, 'number'); cycleDay.min = 1;
  const cycleTotal = input(hs.cycle.totalDays, 'number'); cycleTotal.min = 1;
  const cyclePhase = input(hs.cycle.phase);
  const pregnancy = input(hs.cycle.pregnancy);
  const conception = input(hs.cycle.conceptionChance, 'number'); conception.min = 0; conception.max = 100;

  body.append(sceneStatus);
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
  btnRow.append(climaxBtn, saveBtn);
  body.append(btnRow);
}
