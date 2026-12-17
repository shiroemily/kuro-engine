function switchTab(name) {
  const names=['game','presets','settings','systems','variables','console'];
  document.querySelectorAll('.tab').forEach((tab,i)=>tab.classList.toggle('active',names[i]===name));
  document.querySelectorAll('.tab-content').forEach(tab=>tab.classList.toggle('active',tab.id==='tab-'+name));
  if(name==='presets')loadPresets();if(name==='settings')renderSettings();if(name==='systems')renderSystems();if(name==='variables')renderVariables();
  if(name==='console')renderConsole();
}

for (const [name,label] of [['systems','Systems'],['variables','Variables']]) {
  const tab=document.createElement('button');tab.className='tab';tab.textContent=label;tab.onclick=()=>switchTab(name);document.querySelector('.tabs').append(tab);
  const panel=document.createElement('div');panel.id='tab-'+name;panel.className='tab-content';document.querySelector('#tab-settings').after(panel);
}

function showVariables(){switchTab('variables')}

async function previewAssembledPrompt(toolName = 'generate-reply') {
  const root = editorModal(`Assembled Prompt Preview (${toolName})`);
  root.textContent = 'Loading preview...';
  try {
    const action = encodeURIComponent(document.getElementById('msg-input')?.value || '');
    const data = activeSession
      ? await api(`/api/sessions/${activeSession.id}/context?tool=${encodeURIComponent(toolName)}&action=${action}`)
      : await api(`/api/variables/sample?tool=${encodeURIComponent(toolName)}&action=${action}`);
    root.replaceChildren();
    const note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--dim);margin-bottom:10px';
    note.textContent = `${data.isSample ? 'Sample preview (no active session)' : 'Live session'} — ${data.messages.length} message(s) in final API payload.`;
    root.append(note);
    for (let i = 0; i < data.messages.length; i++) {
      const m = data.messages[i];
      const box = document.createElement('div');
      box.style.cssText = 'margin-bottom:8px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface2)';
      const head = document.createElement('div');
      head.style.cssText = 'font-size:11px;font-weight:600;color:var(--accent);margin-bottom:4px';
      head.textContent = `#${i + 1} [${m.role}] (${m.content.length} chars)`;
      const pre = document.createElement('pre');
      pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;font-size:11px;margin:0;max-height:260px;overflow:auto';
      pre.textContent = m.content;
      box.append(head, pre);
      root.append(box);
    }
  } catch (e) {
    root.textContent = e.message;
  }
}

async function renderVariables() {
  const root=document.getElementById('tab-variables');root.replaceChildren();root.classList.add('system-page');
  const title=document.createElement('h2');title.textContent='Prompt Variables & Templates';root.append(title);

  const fmtRes = await api('/api/variable-formats').catch(() => ({ config: { defaultMode: 'xml', overrides: {} }, defaults: {} }));
  let fmtCfg = fmtRes.config || { defaultMode: 'xml', overrides: {} };
  const defaults = fmtRes.defaults || {};

  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface2)';
  const modeSelect = select([
    ['xml', 'XML Infoblocks (5.31 / LT)'],
    ['text', 'Compact Plain Text'],
    ['json', 'Raw JSON'],
  ], fmtCfg.defaultMode || 'xml');
  modeSelect.onchange = async () => {
    fmtCfg.defaultMode = modeSelect.value;
    await api('/api/variable-formats', 'PUT', fmtCfg);
    await renderVariables();
  };
  toolbar.append(
    field('Default variable format', modeSelect),
    command('Preview Assembled Prompt', () => previewAssembledPrompt(currentPresetTool || 'generate-reply')),
    command('Reset Format Defaults', async () => {
      await api('/api/variable-formats/reset', 'POST', {});
      await renderVariables();
    })
  );
  root.append(toolbar);

  const formattable = new Set(['userStats','charStats','userRelationships','charRelationships','currentRelationships','charProfiles','scene','worldState','worldInfo','summary','events','chatHistory']);
  const names = {
    userStats: 'Player stats, H-state, conditions, inventory & wardrobe (alias: {{userstats}})',
    charStats: 'Present/relevant NPC stats, H-state, conditions, inventory & wardrobe (alias: {{charstats}})',
    userRelationships: 'Player outgoing relationships & notes',
    charRelationships: 'Relevant NPC relationships & notes (NPC -> user and NPC -> NPC)',
    currentRelationships: 'Combined clean relationships (player + relevant NPCs, no stats/wardrobe)',
    charProfiles: 'Relevant NPC static profiles (appearance, personality, speech, backstory)',
    scene: 'Current location, time, weather, features & present NPCs',
    worldState: 'World setting, lore & rules',
    worldInfo: 'Triggered World Info / Lorebook entries',
    summary: 'Retrieved scene summaries',
    events: 'Active & eligible pending events/routes',
    chatHistory: 'Turn history (expands into real alternating turns in ST mode; shown as block here)',
    user: 'Player character name',
    persona: 'Player persona description',
    scenario: 'Initial premise / scenario',
    userAction: 'Current user action',
    database: 'Legacy combined JSON context (internal pipeline & backward compat)',
    framework: 'Legacy structured framework JSON',
    directory: 'Compact entity ID directory (internal pipeline)',
  };

  let values = {};
  let isSample = false;
  try {
    const action = encodeURIComponent(document.getElementById('msg-input')?.value || '');
    const res = activeSession
      ? await api(`/api/sessions/${activeSession.id}/context?action=${action}`)
      : await api(`/api/variables/sample?action=${action}`);
    values = res.variables || {};
    isSample = !!res.isSample;
  } catch (e) {
    root.append(document.createTextNode(e.message));
  }

  const badge = document.createElement('p');
  badge.style.cssText = 'font-size:12px;color:var(--dim);margin-bottom:10px';
  badge.textContent = isSample
    ? 'Showing realistic Sample Preview (no active session loaded yet). Edit any tag/prefix/suffix below to see it update live.'
    : `Showing Live Session: ${activeSession.name}`;
  root.append(badge);

  for (const [name, label] of Object.entries(names)) {
    const details = document.createElement('details');
    if (['userStats','charStats','charRelationships'].includes(name)) details.open = true;
    const summary = document.createElement('summary');
    summary.textContent = `{{${name}}} — ${label}`;
    details.append(summary);

    if (formattable.has(name)) {
      const ov = fmtCfg.overrides?.[name] || {};
      const editBar = document.createElement('div');
      editBar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0;padding:6px;border:1px solid var(--border);border-radius:4px;background:var(--surface)';
      const varMode = select([['', 'Default (' + fmtCfg.defaultMode + ')'], ['xml', 'XML'], ['text', 'Text'], ['json', 'JSON']], ov.mode || '');
      const tagIn = input(ov.tag ?? defaults[name] ?? ''); tagIn.style.width = '120px'; tagIn.placeholder = defaults[name] || name;
      const preIn = input(ov.prefix || ''); preIn.style.width = '150px'; preIn.placeholder = 'Optional prefix line';
      const sufIn = input(ov.suffix || ''); sufIn.style.width = '150px'; sufIn.placeholder = 'Optional suffix line';
      const saveBtn = command('Apply', async () => {
        fmtCfg.overrides = fmtCfg.overrides || {};
        const nextOv = {};
        if (varMode.value) nextOv.mode = varMode.value;
        if (tagIn.value.trim() !== (defaults[name] || '')) nextOv.tag = tagIn.value.trim();
        if (preIn.value) nextOv.prefix = preIn.value;
        if (sufIn.value) nextOv.suffix = sufIn.value;
        if (Object.keys(nextOv).length) fmtCfg.overrides[name] = nextOv;
        else delete fmtCfg.overrides[name];
        await api('/api/variable-formats', 'PUT', fmtCfg);
        await renderVariables();
      });
      editBar.append(field('Mode', varMode), field('XML tag', tagIn), field('Prefix', preIn), field('Suffix', sufIn), saveBtn);
      details.append(editBar);
    }

    const pre = document.createElement('pre');
    const blockVal = values[name + 'Block'];
    const displayVal = typeof blockVal === 'string' ? blockVal : values[name];
    pre.textContent = displayVal !== undefined && displayVal !== ''
      ? (typeof displayVal === 'string' ? displayVal : JSON.stringify(displayVal, null, 2))
      : '(empty in current context)';
    details.append(pre);
    root.append(details);
  }
}

function renderSystems() {
  const root=document.getElementById('tab-systems');root.replaceChildren();root.classList.add('system-page');
  const title=document.createElement('h2');title.textContent='World Systems';root.append(title);
  if(!activeSession){root.append(document.createTextNode('Select or create a session.'));return;}
  const heading=title=>{const h=document.createElement('h3');h.textContent=title;root.append(h)};
  heading('Characters');
  for(const character of [activeSession.player,...activeSession.characters]){
    const section=document.createElement('section');section.className='system-character';
    const name=document.createElement('h4');name.textContent=character.name;section.append(name,command('Edit character',()=>editCharacter(character.id)));
    const table=document.createElement('table');const tbody=document.createElement('tbody');table.append(tbody);
    for(const [key,value] of Object.entries(character.stats)){const row=document.createElement('tr');for(const text of [key,String(value)]){const cell=document.createElement('td');cell.textContent=text;row.append(cell)}tbody.append(row)}
    if(!Object.keys(character.stats).length)section.append(document.createTextNode('No tracked stats'));
    section.append(characterVitals(character),command('Open sheet',()=>showCharacterSheet(character.id)));
    const state=document.createElement('dl');for(const [key,value] of Object.entries(character.state)){const term=document.createElement('dt');term.textContent=key;const detail=document.createElement('dd');detail.textContent=typeof value==='string'?value:JSON.stringify(value);state.append(term,detail)}section.append(state);root.append(section);
  }
  heading('Relationships');
  const table=document.createElement('table');table.className='relationship-table';
  const axes=['romance','friendship','closeness','sex','animosity','jealousy','contempt','unique'];
  const header=document.createElement('tr');for(const text of ['From','To',...axes]){const th=document.createElement('th');th.textContent=text;header.append(th)}table.append(header);
  const actors=[activeSession.player,...activeSession.characters];
  if(activeSession.references?.length){const refs=document.createElement('p');refs.textContent='Referenced entities: '+activeSession.references.map(r=>r.name+' (no character sheet)').join(', ');root.append(refs)}
  for(const actor of actors)for(const [to,matrix] of Object.entries(actor.relationships)){
    const row=document.createElement('tr');for(const text of [actor.name,actors.find(c=>c.id===to)?.name||to,...axes.map(a=>matrix[a]??0)]){const td=document.createElement('td');td.textContent=String(text);row.append(td)}table.append(row);
  }
  const wrap=document.createElement('div');wrap.className='table-scroll';wrap.append(table);root.append(wrap,command('Edit relationship',editRelationship));
  for(const actor of actors)for(const [to,note]of Object.entries(actor.relationshipNotes||{})){
    const p=document.createElement('p');p.textContent=`${actor.name} -> ${actors.find(c=>c.id===to)?.name||to}: ${note}`;root.append(p);
  }
  for(const actor of actors)for(const [to,score]of Object.entries(actor.relationshipScores||{})){
    const p=document.createElement('p');p.textContent=`${actor.name} -> ${actors.find(c=>c.id===to)?.name||to}: untyped relationship score ${score} (scale unspecified)`;root.append(p);
  }
  heading('Events & Routes');root.append(command('Add event or route',()=>editEvent()));
  for(const event of activeSession.events){const entry=document.createElement('section');entry.className='system-event';const h=document.createElement('h4');h.textContent=`${event.name} - ${event.kind} - ${event.status}`;const p=document.createElement('p');p.textContent=event.description;
    const conditions=document.createElement('p');conditions.textContent=event.conditions.map(c=>`${actors.find(a=>a.id===c.characterId)?.name||c.characterId}: ${c.axis} >= ${c.atLeast}`).join('; ');
    entry.append(h,p,conditions,command('Edit',()=>editEvent(event)));root.append(entry)}
}

async function saveSystems(patch) {
  activeSession=await api(`/api/sessions/${activeSession.id}/systems`,'PATCH',{revision:activeSession.revision,...patch});
  sessionVars.user=activeSession.player.name;updateUserDisplay();renderSession();renderSystems();closeModal();
}

function editCharacter(id) {
  if(busy)return;
  const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===id));
  const root=editorModal('Character');const name=input(actor.name);root.append(field('Character name',name));
  const aliases=document.createElement('textarea');aliases.value=(actor.aliases||[]).join('\n');root.append(field('Aliases (one per line)',aliases));
  const description=document.createElement('textarea');description.value=typeof actor.description==='string'?actor.description:'';root.append(field('Description',description));
  const stats=document.createElement('div');root.append(stats);
  function addStat(key='',value=0){const row=document.createElement('div');row.className='stat-edit';const k=input(key),v=input(value,'number');v.step='any';row.append(k,v,command('Remove',()=>row.remove()));stats.append(row)}
  for(const [key,value]of Object.entries(actor.stats))addStat(key,value);
  root.append(command('Add stat',()=>addStat()));
  document.getElementById('control-actions').append(command('Save',async()=>{
    actor.aliases=[...new Set(aliases.value.split('\n').map(s=>s.trim()).filter(Boolean))];
    actor.name=name.value.trim();if(typeof actor.description!=='object'||description.value.trim())actor.description=description.value;actor.stats={};for(const row of stats.children){const [key,value]=row.querySelectorAll('input');if(key.value.trim()){if(!value.value||!Number.isFinite(Number(value.value)))throw new Error('Enter a numeric stat value');if(key.value.trim() in actor.stats)throw new Error('Duplicate stat name');actor.stats[key.value.trim()]=Number(value.value)}}
    await saveSystems(id==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===id?actor:c)});
  }));
}

function editRelationship() {
  if(busy)return;const root=editorModal('Relationship');const actors=[activeSession.player,...activeSession.characters];const options=actors.map(c=>[c.id,c.name]);
  const from=select(options,activeSession.characters[0]?.id||'player'),to=select([...options,...(activeSession.references||[]).map(r=>[r.id,r.name+' (referenced)'])],'player');root.append(field('From',from),field('To',to));
  const fields={};for(const axis of ['romance','friendship','closeness','sex','animosity','jealousy','contempt','unique']){const control=input(0,'number');control.min=['sex','unique'].includes(axis)?-100:0;control.max=100;fields[axis]=control;root.append(field(axis,control))}
  const populate=()=>{const matrix=actors.find(c=>c.id===from.value).relationships[to.value]||{};for(const [axis,control]of Object.entries(fields))control.value=matrix[axis]??0};from.onchange=populate;to.onchange=populate;populate();
  document.getElementById('control-actions').append(command('Save',async()=>{
    if(from.value===to.value)throw new Error('Choose two different characters');
    const actor=structuredClone(actors.find(c=>c.id===from.value));actor.relationships[to.value]={...actor.relationships[to.value],...Object.fromEntries(Object.entries(fields).map(([axis,c])=>[axis,Number(c.value)]))};
    await saveSystems(actor.id==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===actor.id?actor:c)});
  }));
}

function editEvent(existing) {
  if(busy)return;const event=structuredClone(existing||{id:crypto.randomUUID(),name:'',description:'',kind:'event',status:'pending',conditions:[]});
  const root=editorModal('Event or Route');const name=input(event.name),description=document.createElement('textarea');description.value=event.description;
  const kind=select([['event','Event'],['route','Route']],event.kind),status=select([['pending','Pending'],['active','Active'],['completed','Completed'],['cancelled','Cancelled']],event.status);
  const category=input(event.category||'');category.maxLength=300;
  root.append(field('Name',name),field('Description',description),field('Type',kind),field('Category',category),field('Status',status));
  const conditions=document.createElement('div');root.append(conditions);
  function addCondition(value={}){const row=document.createElement('div');row.className='condition-edit';
    const who=select(activeSession.characters.map(c=>[c.id,c.name]),value.characterId||activeSession.characters[0]?.id);
    const target=select([activeSession.player,...activeSession.characters].map(c=>[c.id,c.name]),value.targetId||'player');
    const axis=select(['romance','friendship','closeness','sex','animosity','jealousy','contempt','unique'].map(a=>[a,a]),value.axis||'closeness');const minimum=input(value.atLeast??20,'number');
    row.append(field('Character',who),field('Toward',target),field('Axis',axis),field('At least',minimum),command('Remove',()=>row.remove()));conditions.append(row)}
  event.conditions.forEach(addCondition);root.append(command('Add threshold',()=>addCondition()));
  document.getElementById('control-actions').append(command('Save',async()=>{
    Object.assign(event,{name:name.value,description:description.value,kind:kind.value,category:category.value,status:status.value,
      conditions:[...conditions.children].map(row=>{const [who,target,axis]=row.querySelectorAll('select');return {characterId:who.value,targetId:target.value,axis:axis.value,atLeast:Number(row.querySelector('input').value)}})});
    await saveSystems({events:[...activeSession.events.filter(e=>e.id!==event.id),event]});
  }));
}
