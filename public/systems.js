function switchTab(name) {
  if (typeof closeMobileDrawers === 'function') closeMobileDrawers();
  const names=['game','presets','settings','systems','variables','console','images'];
  document.querySelectorAll('.tab').forEach((tab,i)=>tab.classList.toggle('active',names[i]===name));
  document.querySelectorAll('.tab-content').forEach(tab=>tab.classList.toggle('active',tab.id==='tab-'+name));
  if(name==='presets')loadPresets();if(name==='settings')renderSettings();if(name==='systems')renderSystems();if(name==='variables')renderVariables();
  if(name==='console')renderConsole();if(name==='images'&&typeof renderImagesTab==='function')renderImagesTab();
}

const rightDrawerBtn = document.getElementById('mobile-right-btn');
for (const [name,label,icon] of [['systems','Systems','systems'],['variables','Variables','variables']]) {
  const tab=document.createElement('button');tab.className='tab';tab.title=label;tab.setAttribute('aria-label',label);
  const iconHtml=typeof uiIcon==='function'?uiIcon(icon):'';
  tab.innerHTML=`<span class="tab-icon">${iconHtml}</span><span class="tab-label"> ${label}</span>`;
  tab.onclick=()=>switchTab(name);
  if (rightDrawerBtn) rightDrawerBtn.before(tab); else document.querySelector('.tabs').append(tab);
  const panel=document.createElement('div');panel.id='tab-'+name;panel.className='tab-content';document.querySelector('#tab-settings').after(panel);
}

function showVariables(){switchTab('variables')}

async function previewAssembledPrompt(toolName = 'generate-reply', tokenizer = 'auto') {
  const root = editorModal(`Assembled Prompt & Token Breakdown (${toolName})`);
  const actionsCancel = document.querySelector('#control-actions button');
  if (actionsCancel) actionsCancel.textContent = 'Close';
  root.textContent = 'Counting tokens and assembling prompt...';
  try {
    const action = encodeURIComponent(document.getElementById('msg-input')?.value || '');
    const data = activeSession
      ? await api(`/api/sessions/${activeSession.id}/context?tool=${encodeURIComponent(toolName)}&tokenizer=${encodeURIComponent(tokenizer)}&action=${action}`)
      : await api(`/api/variables/sample?tool=${encodeURIComponent(toolName)}&tokenizer=${encodeURIComponent(tokenizer)}&action=${action}`);
    root.replaceChildren();

    const tu = data.tokenUsage;
    if (tu) {
      const box = document.createElement('div');
      box.className = 'token-summary-box';

      const topRow = document.createElement('div');
      topRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap';
      const pct = tu.contextLimit ? Math.min(100, Math.round((tu.totalTokens / tu.contextLimit) * 1000) / 10) : 0;
      const summaryText = document.createElement('div');
      summaryText.innerHTML = `<strong style="font-size:13px">${tu.totalTokens.toLocaleString()} tokens</strong> <span style="font-size:12px;color:var(--dim)">/ ${(tu.contextLimit || 0).toLocaleString()} ctx (${pct}%) &middot; ${tu.totalChars.toLocaleString()} chars &middot; ${data.messages.length} msg(s)${tu.model ? ' &middot; ' + esc(tu.model) : ''}</span>`;

      const tokSelect = select([
        ['auto', `Auto (${tu.tokenizer})`],
        ['gemma', 'Gemma / Gemini (SentencePiece)'],
        ['claude', 'Claude (WebTokenizer)'],
        ['o200k', 'GPT-4o / 5 / 6 (o200k)'],
        ['cl100k', 'GPT-4 / Legacy (cl100k)'],
      ], tokenizer);
      tokSelect.style.cssText = 'width:auto;padding:4px 8px;font-size:11px;margin:0';
      tokSelect.onchange = () => previewAssembledPrompt(toolName, tokSelect.value);
      topRow.append(summaryText, tokSelect);

      const bar = document.createElement('progress');
      bar.max = tu.contextLimit || 100000;
      bar.value = tu.totalTokens;
      bar.style.cssText = 'width:100%;height:8px;margin-top:8px;accent-color:' + (pct > 85 ? '#ef4444' : pct > 60 ? '#f59e0b' : 'var(--accent)');

      const secLabels = {
        chatHistory: 'Chat History',
        userStats: 'User Stats',
        charState: 'In-Scene Char State',
        charStats: 'Overall Char Stats',
        relationships: 'Relationships',
        charProfiles: 'Char Profiles',
        npcDirectory: 'NPC Directory',
        scene: 'Current Scene',
        locations: 'All Locations',
        references: 'References',
        worldState: 'World State',
        worldInfo: 'World Info',
        summaries: 'Summaries',
        events: 'Events',
        databaseLegacy: 'Legacy {{database}}',
      };
      const grid = document.createElement('div');
      grid.className = 'token-grid';
      for (const [k, label] of Object.entries(secLabels)) {
        const s = tu.sections?.[k];
        if (!s) continue;
        const chip = document.createElement('div');
        chip.className = 'token-chip';
        chip.title = `${s.tokens.toLocaleString()} tokens (${s.chars.toLocaleString()} chars)`;
        chip.innerHTML = `<span style="color:var(--dim)">${esc(label)}</span><strong>${s.tokens.toLocaleString()} t</strong>`;
        grid.append(chip);
      }

      const modeNote = document.createElement('div');
      modeNote.style.cssText = 'font-size:11px;color:var(--dim);margin-top:6px';
      modeNote.textContent = `${data.isSample ? 'Sample preview (no active session)' : 'Live session'} — tokenizer: ${tu.tokenizer}. Section counts show each variable block's size (only blocks included in your preset count toward the overall total above).`;
      box.append(topRow, bar, grid, modeNote);
      root.append(box);
    }

    for (let i = 0; i < data.messages.length; i++) {
      const m = data.messages[i];
      const msgTok = tu?.perMessage?.[i]?.tokens;
      const box = document.createElement('div');
      box.style.cssText = 'margin-bottom:8px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface2)';
      const head = document.createElement('div');
      head.style.cssText = 'font-size:11px;font-weight:600;color:var(--accent);margin-bottom:4px';
      head.textContent = `#${i + 1} [${m.role}] — ${msgTok !== undefined ? msgTok.toLocaleString() + ' tokens, ' : ''}${m.content.length.toLocaleString()} chars`;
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

  const formattable = new Set(['userStats','charState','charStats','userRelationships','charRelationships','currentRelationships','charProfiles','npcDirectory','scene','locations','references','worldState','worldInfo','summary','events','chatHistory']);
  const names = {
    userStats: 'Player stats, H-state, conditions, inventory & wardrobe (alias: {{userstats}})',
    charState: 'In-scene NPCs ONLY: full live state, vitals, H-state, conditions, inventory & wardrobe (alias: {{charstate}})',
    charStats: 'Overall NPCs: compact location, core stats & conditions without off-scene gear/H bloat (alias: {{charstats}})',
    userRelationships: 'Player outgoing relationships & notes',
    charRelationships: 'Relevant NPC relationships & notes (NPC -> user and NPC -> NPC)',
    currentRelationships: 'Combined clean relationships (player + relevant NPCs, no stats/wardrobe)',
    charProfiles: 'Relevant NPC static profiles (appearance, personality, speech, backstory)',
    npcDirectory: 'Compact directory of ALL known NPCs & their current locations',
    scene: 'Current location, time, weather, features & present NPCs',
    locations: 'All world locations, descriptions, connections, features & occupants',
    references: 'Off-scene / referenced entities (deities, factions, distant people without sheets)',
    worldState: 'World setting, lore & rules',
    worldInfo: 'Triggered World Info / Lorebook entries',
    summary: 'Retrieved scene summaries',
    events: 'Active & eligible pending events/routes',
    directorNotes: 'Hidden Stage 2 Director guidance for next turn',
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
  heading('Events & Routes (Active & Pending)');root.append(command('Add event or route',()=>editEvent()));
  const activeEvents = (activeSession.events || []).filter(e => e.status === 'active' || e.status === 'pending');
  const archivedEvents = (activeSession.events || []).filter(e => e.status === 'completed' || e.status === 'cancelled');
  const renderEventCard = (event) => {
    const entry=document.createElement('section');entry.className='system-event';
    const h=document.createElement('h4');
    const turnNote = (event.status === 'completed' || event.status === 'cancelled') && typeof event.completedTurn === 'number'
      ? ` (turn #${event.completedTurn})` : '';
    h.textContent=`${event.name} - ${event.kind}${event.category ? ` [${event.category}]` : ''} - ${event.status}${turnNote}`;
    const p=document.createElement('p');p.textContent=event.description;
    const conditions=document.createElement('p');conditions.textContent=(event.conditions||[]).map(c=>`${actors.find(a=>a.id===c.characterId)?.name||c.characterId}: ${c.axis} >= ${c.atLeast}`).join('; ');
    entry.append(h,p,conditions,command('Edit',()=>editEvent(event)));
    return entry;
  };
  if (!activeEvents.length) {
    const empty=document.createElement('p');empty.className='sheet-muted';empty.textContent='No active or pending events.';root.append(empty);
  } else {
    for (const event of activeEvents) root.append(renderEventCard(event));
  }
  if (archivedEvents.length) {
    const logDetails = document.createElement('details');
    logDetails.style.cssText = 'margin-top:12px;padding:8px 10px;background:var(--surface2);border:1px solid var(--border);border-radius:6px';
    const logSum = document.createElement('summary');
    logSum.style.cssText = 'cursor:pointer;font-weight:600;font-size:13px';
    logSum.textContent = `Completed / Archived Events Log (${archivedEvents.length})`;
    const note = document.createElement('p');
    note.className = 'sheet-muted';
    note.style.cssText = 'font-size:11px;margin:6px 0 8px';
    note.textContent = 'Completed events stay in AI context for 1–2 turns so the story can react, then remain here for reference without cluttering prompts.';
    logDetails.append(logSum, note);
    for (const event of archivedEvents) logDetails.append(renderEventCard(event));
    root.append(logDetails);
  }
}

async function saveSystems(patch) {
  activeSession=await api(`/api/sessions/${activeSession.id}/systems`,'PATCH',{revision:activeSession.revision,...patch});
  sessionVars.user=activeSession.player.name;updateUserDisplay();renderSession();renderSystems();closeModal();
}

function editCharacter(id) {
  if(busy)return;
  const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===id));
  const root=editorModal('Character');const name=input(actor.name);root.append(field('Character name',name));

  let avatarData = actor.avatar || '';
  const avRow = document.createElement('div'); avRow.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';
  const avPreview = document.createElement('img'); avPreview.className = 'avatar-thumb-lg';
  avPreview.style.display = avatarData ? 'block' : 'none';
  if (avatarData) avPreview.src = avatarData;
  const avFile = input('', 'file'); avFile.accept = 'image/*';
  avFile.onchange = async () => {
    const f = avFile.files?.[0]; if (!f) return;
    try {
      avatarData = await resizeAvatarFile(f, 256);
      avPreview.src = avatarData; avPreview.style.display = 'block';
    } catch (e) { showControlError(e.message); }
  };
  avRow.append(avPreview, avFile, command('Clear Avatar', async () => { avatarData = ''; avPreview.src = ''; avPreview.style.display = 'none'; avFile.value = ''; }));
  root.append(field('Avatar (optional)', avRow));

  const colorRow = document.createElement('div'); colorRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
  const colorToggle = input('', 'checkbox'); colorToggle.checked = Boolean(actor.dialogueColor);
  const colorPicker = input(actor.dialogueColor || '#e07a9a', 'color'); colorPicker.disabled = !colorToggle.checked;
  colorToggle.onchange = () => { colorPicker.disabled = !colorToggle.checked; };
  const colorLbl = document.createElement('span'); colorLbl.style.cssText = 'font-size:12px;color:var(--dim)'; colorLbl.textContent = 'Enable fixed dialogue color';
  colorRow.append(colorToggle, colorLbl, colorPicker);
  root.append(field('Dialogue Color (optional, fixed text color)', colorRow));

  const aliases=document.createElement('textarea');aliases.value=(actor.aliases||[]).join('\n');root.append(field('Aliases (one per line)',aliases));
  const description=document.createElement('textarea');description.value=typeof actor.description==='string'?actor.description:'';root.append(field('Description',description));
  const stats=document.createElement('div');root.append(stats);
  function addStat(key='',value=0){const row=document.createElement('div');row.className='stat-edit';const k=input(key),v=input(value,'number');v.step='any';row.append(k,v,command('Remove',()=>row.remove()));stats.append(row)}
  for(const [key,value]of Object.entries(actor.stats))addStat(key,value);
  root.append(command('Add stat',()=>addStat()));
  document.getElementById('control-actions').append(command('Save',async()=>{
    actor.aliases=[...new Set(aliases.value.split('\n').map(s=>s.trim()).filter(Boolean))];
    actor.name=name.value.trim();if(typeof actor.description!=='object'||description.value.trim())actor.description=description.value;
    if (avatarData) actor.avatar = avatarData; else delete actor.avatar;
    if (colorToggle.checked && colorPicker.value) actor.dialogueColor = colorPicker.value; else delete actor.dialogueColor;
    actor.stats={};for(const row of stats.children){const [key,value]=row.querySelectorAll('input');if(key.value.trim()){if(!value.value||!Number.isFinite(Number(value.value)))throw new Error('Enter a numeric stat value');if(key.value.trim() in actor.stats)throw new Error('Duplicate stat name');actor.stats[key.value.trim()]=Number(value.value)}}
    await saveSystems(id==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===id?actor:c)});
    if (typeof renderSavedChat === 'function') renderSavedChat();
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
