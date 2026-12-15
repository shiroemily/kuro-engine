let connectionCatalog = {};
let nativeEndpoints = {};

function field(label, element) {
  element.setAttribute('aria-label', label);
  const row = document.createElement('label'); row.className = 'control-field';
  const caption = document.createElement('span'); caption.textContent = label; row.append(caption, element); return row;
}
function input(value = '', type = 'text') { const el = document.createElement('input'); el.type = type; el.value = value; return el; }
function select(options, value) {
  const el = document.createElement('select');
  for (const [id, label] of options) el.add(new Option(label, id)); el.value = value; return el;
}
function command(label, action) {
  const el = document.createElement('button'); el.className = 'btn'; el.type = 'button'; el.textContent = label;
  el.onclick = async () => { el.disabled = true; try { await action(); } catch (error) { showControlError(error.message); } finally { el.disabled = false; } }; return el;
}
function showControlError(message) {
  const target = document.querySelector('.modal #control-error') || document.getElementById('settings-error');
  if (target) target.textContent = message; else alert(message);
}
function editorModal(title) {
  document.getElementById('modal-container').innerHTML = '<div class="modal-bg"><div class="modal wide"><h2></h2><div id="control-editor"></div><p id="control-error" role="alert"></p><div class="btn-row" id="control-actions"></div></div></div>';
  document.querySelector('.modal h2').textContent = title;
  document.getElementById('control-actions').append(command('Cancel', closeModal));
  return document.getElementById('control-editor');
}

async function renderSettings() {
  const root = document.getElementById('settings-content'); root.replaceChildren();
  const error = document.createElement('p'); error.id = 'settings-error'; error.setAttribute('role','alert'); root.append(error);
  try {
    serverConfig = await api('/api/config');
    const response = await api('/api/connections'); connectionCatalog = response.connections; nativeEndpoints = response.nativeUrls;
    const section = title => { const el = document.createElement('section'); el.className='settings-section'; const h=document.createElement('h3'); h.textContent=title; el.append(h); root.append(el); return el; };
    const connections = section('Connections');
    connections.append(command('Add connection', () => editConnection()));
    for (const [id, profile] of Object.entries(connectionCatalog)) {
      const row = document.createElement('div'); row.className = 'connection-row';
      const title = document.createElement('strong'); title.textContent = profile.name;
      const detail = document.createElement('span'); detail.className='connection-url'; detail.textContent=profile.effectiveBase;
      row.append(title, detail, command('Edit', () => editConnection(id)), command('Fetch models', () => discoverModels(id)));
      connections.append(row);
    }
    const models = section('Models'); models.append(command('Add model', () => editModel()));
    for (const [id, model] of Object.entries(serverConfig.models)) {
      const row=document.createElement('div'); row.className='connection-row';
      const title=document.createElement('strong'); title.textContent=id;
      const detail=document.createElement('span'); detail.className='connection-url'; detail.textContent=connectionCatalog[model.connection]?.name || model.connection;
      row.append(title,detail,command('Edit',()=>editModel(id))); models.append(row);
    }
    const assignments=section('Tool Models');
    for (const [tool, model] of Object.entries(serverConfig.toolModels)) {
      const control=select(Object.keys(serverConfig.models).map(id=>[id,id]),model);
      control.onchange=async()=>{try{await api('/api/config','PATCH',{toolModels:{[tool]:control.value}});serverConfig.toolModels[tool]=control.value;}catch(e){showControlError(e.message)}};
      assignments.append(field(tool,control));
    }
    const data=section('Presets'); data.append(command('Export presets',exportPresets));
    const upload=input('','file'); upload.accept='.json'; upload.onchange=()=>importPresets(upload); data.append(field('Import presets',upload));
  } catch(e) { error.textContent=e.message; }
}

function editConnection(id) {
  const existing = connectionCatalog[id];
  const profile = existing || { name:'New connection',provider:'google',baseUrl:'',auth:'auto',modelsPath:'/models' };
  const root=editorModal(existing?'Edit Connection':'Add Connection');
  const name=input(profile.name), provider=select([['google','Gemini native'],['anthropic','Anthropic native'],['openai','OpenAI compatible']],profile.provider);
  const endpoint=input(profile.baseUrl || nativeEndpoints[profile.provider]); endpoint.id='connection-url';
  const mode=select([['native','Native endpoint'],['custom','Custom endpoint']],profile.baseUrl && profile.baseUrl!==nativeEndpoints[profile.provider]?'custom':'native');
  const key=input('','password'); key.placeholder=existing?.keyConfigured?'Saved key retained':'API key or env:VARIABLE'; key.autocomplete='off';
  const clear=input('','checkbox');
  const auth=select([['auto','Automatic'],['bearer','Bearer token'],['x-api-key','x-api-key'],['x-goog-api-key','x-goog-api-key'],['none','No authentication']],profile.auth);
  const modelsPath=input(profile.modelsPath);
  const updateMode=()=>{endpoint.disabled=mode.value==='native';if(mode.value==='native')endpoint.value=nativeEndpoints[provider.value]};
  mode.onchange=updateMode; provider.onchange=updateMode; updateMode();
  root.append(field('Name',name),field('API format',provider),field('Endpoint',mode),field('API base URL',endpoint),field('API key',key),field('Clear saved key',clear),field('Authentication',auth),field('Model list path',modelsPath));
  document.getElementById('control-actions').append(command('Save',async()=>{
    const body={name:name.value,provider:provider.value,baseUrl:mode.value==='native'?'':endpoint.value.trim(),auth:auth.value,modelsPath:modelsPath.value};
    if(clear.checked||key.value)body.apiKey=clear.checked?'':key.value;
    await api('/api/connections/'+(id||crypto.randomUUID()),'PUT',body);closeModal();await renderSettings();
  }));
}

function editModel(id, suggested, connectionId) {
  const model=serverConfig.models[id] || { modelId:suggested||'',connection:connectionId||Object.keys(connectionCatalog)[0],context:100000,reasoning:false };
  const root=editorModal(id?'Edit Model':'Add Model');
  const alias=input(id||suggested||''); alias.disabled=!!id;
  const remote=input(model.modelId||id||'');
  const connection=select(Object.entries(connectionCatalog).map(([key,c])=>[key,c.name]),model.connection);
  const context=input(model.context,'number'), reasoning=input('','checkbox');reasoning.checked=model.reasoning;
  root.append(field('Model name in KuroEngine',alias),field('Provider model ID',remote),field('Connection',connection),field('Context size',context),field('Reasoning model',reasoning));
  document.getElementById('control-actions').append(command('Save',async()=>{
    if(!alias.value.trim())throw new Error('Enter a model name');
    await api('/api/models/'+encodeURIComponent(alias.value.trim()),'PUT',{modelId:remote.value.trim(),connection:connection.value,context:Number(context.value),reasoning:reasoning.checked});
    closeModal();await renderSettings();
  }));
  if(id)document.getElementById('control-actions').append(command('Delete model',async()=>{await api('/api/models/'+encodeURIComponent(id),'DELETE');closeModal();await renderSettings()}));
}

async function discoverModels(id) {
  const root=editorModal('Available Models'); root.textContent='Loading...';
  const result=await api('/api/connections/'+id+'/models'); root.replaceChildren();
  if(!result.models.length){root.textContent='No models returned';return;}
  const filter=input();filter.placeholder='Filter models';root.append(field('Search',filter));
  const list=document.createElement('div');list.className='discovered-models';root.append(list);
  const render=()=>{list.replaceChildren();for(const model of result.models.filter(m=>m.id.toLowerCase().includes(filter.value.toLowerCase()))){
    const row=document.createElement('div');row.className='connection-row';const label=document.createElement('span');label.textContent=model.id;
    row.append(label,command('Add',()=>editModel(undefined,model.id,id)));list.append(row);
  }};filter.oninput=render;render();
}

const basePresetEditor = renderPresetEditor;
renderPresetEditor = function(preset) {
  basePresetEditor(preset);
  const root=document.createElement('div');root.className='preset-generation';
  const prefix=document.createElement('textarea');prefix.id='start-reply-with';prefix.rows=2;prefix.value=preset.startReplyWith||'';
  prefix.onchange=()=>updatePresetField('startReplyWith',prefix.value);
  const thinking=select([['none','Provider default'],['low','Low'],['medium','Medium'],['high','High']],preset.thinkingLevel||'none');
  thinking.onchange=()=>updatePresetField('thinkingLevel',thinking.value);
  const showPrefix=input('','checkbox');showPrefix.checked=preset.showReplyPrefix??false;showPrefix.onchange=()=>updatePresetField('showReplyPrefix',showPrefix.checked);
  const reasoning=input('','checkbox');reasoning.checked=preset.includeReasoning??false;reasoning.onchange=()=>updatePresetField('includeReasoning',reasoning.checked);
  const safety=select([['OFF','Off'],['BLOCK_NONE','Block none'],['BLOCK_ONLY_HIGH','Block high'],['BLOCK_MEDIUM_AND_ABOVE','Block medium and high'],['BLOCK_LOW_AND_ABOVE','Block low and above']],preset.safetyThreshold||'OFF');safety.onchange=()=>updatePresetField('safetyThreshold',safety.value);
  root.append(field('Start reply with',prefix),field('Show reply prefix',showPrefix),field('Include Gemini reasoning',reasoning),field('Gemini thinking level',thinking),field('Gemini safety filters',safety),command('Prompt variables',showVariables));
  document.querySelector('.preset-header').after(root);
};

updatePresetField = async function(key,value) {
  const preset=presets[currentPresetTool];if(!preset)return;
  const next={...preset,[key]:value};
  try{await api('/api/presets/'+currentPresetTool,'PUT',next);presets[currentPresetTool]=next;}catch(e){showControlError(e.message)}
};
