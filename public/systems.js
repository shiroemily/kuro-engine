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
async function renderVariables() {
  const root=document.getElementById('tab-variables');root.replaceChildren();root.classList.add('system-page');
  const title=document.createElement('h2');title.textContent='Prompt Variables';root.append(title);
  const names={user:'Player character name',char:'Narrator',persona:'Player description',scenario:'Scenario',userAction:'Current action',
    worldInfo:'Retrieved World Info',summary:'Retrieved scene summaries',chatHistory:'Recent chat and current action',characters:'Relevant characters',
    framework:'Scene, stats, relationships and events',database:'Combined context',worldState:'World definition',currentStats:'Character stats',
    currentWorld:'World definition',currentRelationships:'Relationships',directory:'Entity directory'};
  let values={};
  if(activeSession)try{values=(await api(`/api/sessions/${activeSession.id}/context?action=${encodeURIComponent(document.getElementById('msg-input').value)}`)).variables}catch(e){root.append(document.createTextNode(e.message))}
  for(const [name,label] of Object.entries(names)){
    const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent=`{{${name}}} - ${label}`;
    const pre=document.createElement('pre');pre.textContent=name in values?(typeof values[name]==='string'?values[name]:JSON.stringify(values[name],null,2)):'No active session';
    details.append(summary,pre);root.append(details);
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
