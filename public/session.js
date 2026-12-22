let activeSession = null;
let savedTurns = [];
let sceneMemories = [];
let savedCheckpoints = [];

async function api(path, method = 'GET', body) {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

let livePipelineOptions = { streamReplies: true };

function toggleMobileDrawer(side) {
  const cur = document.body.dataset.drawer || '';
  if (cur === side) delete document.body.dataset.drawer;
  else document.body.dataset.drawer = side;
}
function closeMobileDrawers() {
  delete document.body.dataset.drawer;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMobileDrawers(); });

async function init() {
  try {
    const status = await api('/api/status');
    if (status.pipelineOptions) livePipelineOptions = status.pipelineOptions;
    renderPipeline(status.pipelines);
    const rightEl = document.querySelector('.game-right');
    const rightHead = rightEl.querySelector('.mobile-drawer-head');
    const topRightHtml =
      '<div style="display:flex;gap:6px;margin-bottom:8px">' +
      '<button class="btn btn-accent" style="flex:1;padding:7px 10px" onclick="closeMobileDrawers();showNewGameModal()">+ New Roleplay</button>' +
      '<button class="btn" style="padding:7px 10px" onclick="closeMobileDrawers();showTitleScreen()">Title</button>' +
      '</div>' +
      '<label class="panel-title" for="session-select">Saved Sessions</label><select id="session-select" aria-label="Saved sessions" onchange="closeMobileDrawers();chooseSession(this.value)"></select>';
    if (rightHead) rightHead.insertAdjacentHTML('afterend', topRightHtml);
    else rightEl.insertAdjacentHTML('afterbegin', topRightHtml);
    rightEl.insertAdjacentHTML('beforeend',
      '<div class="panel-title">Scene</div><div id="scene-info"></div><button class="btn session-command" onclick="closeMobileDrawers();endScene()">End scene</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showWorldKnowledge()">World Knowledge</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showContext()">Inspect context</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showContextSettings()">Context settings</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showWorldInfo()">World Info (Lorebook)</button>' +
      '<div class="panel-title">Memories</div><div id="memory-list"></div><div class="panel-title">Events &amp; Routes</div><div id="events-list"></div>');
    await refreshSessions();
  } catch (error) { addMsg('error', error.message); }
}

async function refreshSessions(preferred = localStorage.getItem('kuro-session')) {
  const sessions = await api('/api/sessions');
  const select = document.getElementById('session-select');
  select.replaceChildren(new Option('Select session', ''));
  for (const session of sessions) select.add(new Option(session.name, session.id));
  const id = sessions.some(s => s.id === preferred) ? preferred : sessions[0]?.id;
  if (id) await chooseSession(id);
}

function showTitleScreen() {
  if (busy) return;
  activeSession = null;
  savedTurns = [];
  sceneMemories = [];
  savedCheckpoints = [];
  localStorage.removeItem('kuro-session');
  const sel = document.getElementById('session-select');
  if (sel) sel.value = '';
  document.getElementById('input-area').style.display = 'none';
  document.getElementById('world-info').innerHTML = '<div style="color:var(--dim);font-size:12px">No world loaded</div>';
  document.getElementById('char-list').innerHTML = '<div style="color:var(--dim);font-size:12px">None yet</div>';
  document.getElementById('loc-list').innerHTML = '<div style="color:var(--dim);font-size:12px">None yet</div>';
  const sceneInfo = document.getElementById('scene-info'); if (sceneInfo) sceneInfo.textContent = '';
  const memList = document.getElementById('memory-list'); if (memList) memList.replaceChildren();
  const evList = document.getElementById('events-list'); if (evList) evList.replaceChildren();
  const area = document.getElementById('game-area');
  area.innerHTML = `<div class="empty-state" id="empty-state">
    <div style="font-size:44px">⚙️</div>
    <h2 style="color:var(--text);font-size:18px">Celine Simulation Engine</h2>
    <div style="max-width:440px;text-align:center;line-height:1.5;font-size:12px">
      Choose a saved session on the right, or initialize a new universe with Celine (Recreate / Create / Modify).
    </div>
    <button class="btn-accent" style="width:auto;margin-top:8px" onclick="showNewGameModal()">+ New Roleplay</button>
  </div>`;
}

async function chooseSession(id) {
  if (busy) return;
  if (!id) { showTitleScreen(); return; }
  try {
    const data = await api(`/api/sessions/${encodeURIComponent(id)}`);
    activeSession = data.session; savedTurns = data.turns; sceneMemories = data.memories;
    savedCheckpoints = data.checkpoints || [];
    document.getElementById('msg-input').value = activeSession.pendingAction || '';
    localStorage.setItem('kuro-session', id); document.getElementById('session-select').value = id;
    sessionVars.user = activeSession.player.name; updateUserDisplay(); renderSavedChat(); renderSession();
  } catch (error) { addMsg('error', error.message); }
}

function renderSavedChat() {
  gameState.messages = []; document.getElementById('game-area').replaceChildren();
  for (const turn of savedTurns) {
    if (turn.userAction) { addMsg('player', turn.userAction); addTurnTools(turn, 'before'); }
    addMsg('narrator', turn.narrative);
    addTurnTools(turn, 'after');
  }
  document.getElementById('input-area').style.display = 'flex';
}

function addTurnTools(turn, phase) {
  const bar = document.createElement('div'); bar.className = 'turn-tools';
  bar.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px';
  const available = p => savedCheckpoints.some(c => c.sequence === turn.sequence && c.phase === p);
  const button = (symbol, label, operation, enabled) => {
    const el = document.createElement('button'); el.className = 'btn'; el.textContent = symbol;
    el.style.cssText = 'width:36px;height:32px;padding:0;flex:none;font-size:18px;line-height:1';
    el.title = enabled ? label : `${label}: no saved state at this point`;
    el.setAttribute('aria-label', label); el.dataset.unavailable = String(!enabled); el.disabled = !enabled || busy;
    el.onclick = () => showHistoryAction(turn, phase, operation); bar.append(el);
  };
  button('\u2442', phase === 'after' ? 'Fork after this reply' : 'Fork before this action', 'fork', available(phase));
  if (turn.sequence > 0) {
    button(phase === 'after' ? '\u21bb' : '\u270e', phase === 'after' ? 'Regenerate reply' : 'Edit and regenerate turn', 'regenerate', available('before'));
    button('\u00d7', phase === 'after' ? 'Delete reply and later turns' : 'Delete action and later turns', phase === 'after' ? 'delete-reply' : 'delete-user', available('before'));
  }
  document.getElementById('game-area').lastElementChild.append(bar);
}

function showHistoryAction(turn, phase, operation) {
  if (busy) return;
  const sourceId = activeSession.id, revision = activeSession.revision;
  const root = editorModal(operation === 'fork' ? 'Fork Chat' : operation === 'regenerate' ? 'Regenerate Turn' : 'Delete Turn');
  const actions = document.getElementById('control-actions');
  const notice = document.createElement('p');
  notice.textContent = operation === 'fork' ? `Create a separate chat ${phase} turn ${turn.sequence}. This chat stays unchanged.` :
    operation === 'regenerate' ? `Replace turn ${turn.sequence} and discard all later turns. State and memories return to before this action. Nothing changes if generation fails.` :
    `Remove ${phase === 'after' ? 'this reply' : 'this action and reply'} and all later turns, restoring the earlier state and memories.${phase === 'after' ? ' The action returns to the composer.' : ''}`;
  root.append(notice);
  let value;
  if (operation === 'fork') {
    value = document.createElement('input'); value.value = `${activeSession.name} (branch)`; value.maxLength = 300;
    root.append(field('Chat name', value));
  } else if (operation === 'regenerate') {
    value = document.createElement('textarea'); value.value = turn.userAction; value.maxLength = 20000;
    root.append(field('User action', value));
  }
  actions.append(command(operation === 'fork' ? 'Create branch' : operation === 'regenerate' ? 'Regenerate' : 'Delete', async () => {
    if (busy) return;
    if (value && !value.value.trim()) throw new Error('Enter a value');
    const submittedValue = value ? value.value.trim() : undefined;
    closeModal();
    setBusy(true);
    try {
      const session = await api(`/api/sessions/${sourceId}/history`, 'POST', { revision, sequence: turn.sequence, operation, phase,
        ...(operation === 'fork' ? { name: submittedValue } : operation === 'regenerate' ? { userAction: submittedValue } : {}) });
      const warnings = Array.isArray(session.warnings) ? session.warnings : [];
      setBusy(false);
      await refreshSessions(session.id);
      if (warnings.length) showPipelineWarnings(warnings);
    } catch (error) {
      setBusy(false);
      addMsg('error', `${operation} failed: ${error.message}`);
    }
  }));
}

function showPipelineWarnings(warnings) {
  if (!Array.isArray(warnings) || !warnings.length) return;
  const area = document.getElementById('game-area');
  if (!area) return;
  const box = document.createElement('div');
  box.className = 'msg system';
  box.style.cssText = 'border-left:3px solid var(--orange,#f59e0b);background:rgba(245,158,11,0.1);padding:8px 12px;color:#fcd34d;font-size:12px';
  box.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px"><strong>⚠️ Model / Signature Warning</strong><button type="button" class="btn btn-sm" onclick="switchTab('console')">View Console</button></div>`
    + warnings.map(w => `<div style="margin-top:2px">${esc(w)}</div>`).join('');
  area.append(box);
  area.scrollTop = area.scrollHeight;
}

function renderSession() {
  if (!activeSession) return;
  const s = activeSession;
  gameState.world = s.world; gameState.characters = s.characters; gameState.locations = s.locations;

  // Player Status HUD (respects session.statConfig mode, currency, and custom bars/stats)
  const p = s.player;
  const stats = p.stats || {};
  const statCfg = s.statConfig || { mode: 'rpg-lite', customStats: [] };
  const isNormalMode = statCfg.mode === 'normal';
  const customList = Array.isArray(statCfg.customStats) ? statCfg.customStats : [];
  const customMap = new Map(customList.map(c => [c.key, c]));
  const currencySym = statCfg.currency?.symbol || '';
  const inSex = Boolean(p.state?.hState?.inSexualScene);
  const CORE_VITALS = isNormalMode ? new Set(['energy', 'stamina']) : new Set(['health', 'mana', 'stamina']);
  const SEXUAL_VITALS = new Set(['arousal', 'lust', 'corruption', 'inhibition']);
  const pairedBars = [];
  const usedBarKeys = new Set();
  const labelize = k => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  for (const [key, val] of Object.entries(stats)) {
    const maxKey = 'max' + key[0].toUpperCase() + key.slice(1);
    if (!(maxKey in stats)) continue;
    usedBarKeys.add(key);
    usedBarKeys.add(maxKey);
    const lk = key.toLowerCase();
    const customDef = customMap.get(key);
    if (customDef) {
      if (customDef.scope === 'npc') continue;
      if (customDef.showWhenZero === false && !(Number(val) > 0)) continue;
      pairedBars.push({
        key,
        cls: `${key}${customDef.color ? ` bar-${customDef.color}` : ''}`,
        label: customDef.label || labelize(key),
        val,
        max: stats[maxKey] > 0 ? stats[maxKey] : (customDef.max || 100),
        unit: customDef.unit ? ` ${customDef.unit}` : '',
      });
      continue;
    }
    if (isNormalMode && (lk === 'health' || lk === 'mana')) continue;
    if (SEXUAL_VITALS.has(lk)) {
      if (!inSex) continue;
    } else if (!CORE_VITALS.has(lk)) {
      if (!(Number(val) > 0)) continue;
    }
    pairedBars.push({ key, cls: key, label: labelize(key), val, max: stats[maxKey] > 0 ? stats[maxKey] : 100, unit: '' });
  }
  const scalarPills = [];
  if (typeof stats.money === 'number') {
    const moneyLabel = statCfg.currency?.name || 'Wealth';
    const moneyVal = currencySym ? `${currencySym}${stats.money.toLocaleString()}` : stats.money.toLocaleString();
    scalarPills.push({ label: moneyLabel, value: moneyVal });
  }
  for (const def of customList) {
    if (def.kind !== 'value' || def.scope === 'npc' || def.key === 'money') continue;
    if (!(def.key in stats) || usedBarKeys.has(def.key)) continue;
    const v = stats[def.key];
    if (def.showWhenZero === false && !(Number(v) > 0)) continue;
    scalarPills.push({ label: def.label, value: def.unit ? `${v} ${def.unit}` : String(v) });
  }
  const HUD_STATE_EXCLUDE = new Set(['hState', 'knowledge', 'intentions', 'memories', 'notes']);
  const stateEntries = Object.entries(p.state || {}).filter(([k, v]) =>
    !HUD_STATE_EXCLUDE.has(k) && v !== null && v !== undefined && !Array.isArray(v) && typeof v !== 'object' && String(v).trim() !== ''
  );
  const condTags = (p.conditions || []).map(c => `${c.name}${c.severity ? ` (${c.severity})` : ''}`);

  document.getElementById('world-info').innerHTML = `
    <div class="hud-card">
      <div class="hud-head">
        <div><strong>${esc(p.name)}</strong><span class="hud-mode-badge">${isNormalMode ? 'Normal' : 'RPG-Lite'}</span></div>
        <button class="btn btn-sm" style="padding:2px 7px;font-size:10px" onclick="closeMobileDrawers();showCharacterSheet('player')">Sheet</button>
      </div>
      ${pairedBars.length ? pairedBars.map(b => `
        <div class="hud-bar-row ${esc(b.cls)}">
          <div class="hud-bar-cap"><span>${esc(b.label)}</span><strong>${b.val}/${b.max}${esc(b.unit)}</strong></div>
          <progress max="${b.max}" value="${Math.max(0, b.val)}"></progress>
        </div>`).join('') : (!scalarPills.length ? '<div class="hud-meta">No tracked vital bars yet.</div>' : '')}
      ${scalarPills.length ? `<div class="hud-scalars">${scalarPills.map(sp => `<div class="hud-scalar-pill"><span>${esc(sp.label)}:</span><strong>${esc(sp.value)}</strong></div>`).join('')}</div>` : ''}
      ${stateEntries.length ? `<div class="hud-meta">${stateEntries.map(([k, v]) => `<div><strong>${esc(labelize(k))}:</strong> ${esc(typeof v === 'string' ? v : JSON.stringify(v))}</div>`).join('')}</div>` : ''}
      ${(condTags.length || inSex) ? `<div class="hud-tags">${inSex ? '<span class="hud-tag" style="border-color:#ec4899;color:#f472b6">Sexual Scene</span>' : ''}${condTags.map(t => `<span class="hud-tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </div>`;

  // Current Location & Environment (replaces full list of all locations)
  const curLoc = s.locations.find(l => l.id === s.scene.locationId);
  const locMap = new Map(s.locations.map(l => [l.id, l.name]));
  const exits = (curLoc?.connections || []).map(id => locMap.get(id) || id);
  document.getElementById('loc-list').innerHTML = `
    <div class="hud-card">
      <div class="location-row current" style="padding:0;font-weight:600">${esc(curLoc?.name || s.scene.locationId)}</div>
      ${(s.scene.time || s.scene.weather) ? `<div class="hud-meta">${esc([s.scene.time, s.scene.weather].filter(Boolean).join(' · '))}</div>` : ''}
      ${curLoc?.description ? `<div class="hud-meta">${esc(curLoc.description)}</div>` : ''}
      ${exits.length ? `<div class="hud-tags">${exits.map(ex => `<span class="hud-tag">→ ${esc(ex)}</span>`).join('')}</div>` : ''}
    </div>
    ${s.locations.length > 1 ? `<details style="margin:4px 0"><summary style="font-size:11px;color:var(--dim)">All locations (${s.locations.length})</summary>${s.locations.map(l => `<div class="location-row${s.scene.locationId === l.id ? ' current' : ''}">${esc(l.name)}</div>`).join('')}</details>` : ''}`;

  const list = document.getElementById('char-list'); list.replaceChildren();
  for (const character of [s.player, ...s.characters]) {
    const button = document.createElement('button'); button.className = 'btn character-row';
    const present = character.id === 'player' || s.scene.characterIds.includes(character.id);
    button.textContent = `${character.name}${present ? ' · Present' : ''}`;
    button.onclick = () => { closeMobileDrawers(); showCharacterSheet(character.id); }; list.append(button);
  }
  document.getElementById('scene-info').textContent = [curLoc?.name, s.scene.time, s.scene.weather].filter(Boolean).join(' · ');
  const memories = document.getElementById('memory-list'); memories.replaceChildren();
  for (const memory of [...sceneMemories].reverse()) {
    const details = document.createElement('details'); const summary = document.createElement('summary');
    summary.textContent = `Turns ${memory.fromTurn}-${memory.throughTurn}`;
    const text = document.createElement('p'); text.textContent = memory.summary;
    details.append(summary, text); memories.append(details);
  }
  document.getElementById('events-list').innerHTML = s.events.map(e =>
    `<details><summary>${esc(e.name)} (${esc(e.status)})</summary><p>${esc(e.description)}</p></details>`).join('');
}

function showTextModal(title, text) {
  document.getElementById('modal-container').innerHTML = '<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal wide"><div class="modal-header"><h2 id="detail-title"></h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><pre id="detail-text"></pre><div class="btn-row"><button class="btn" onclick="closeModal()">Close</button></div></div></div>';
  document.getElementById('detail-title').textContent = title; document.getElementById('detail-text').textContent = text;
}

function showWorldKnowledge() {
  if (!activeSession) return;
  const w = activeSession.world || {};
  const locs = activeSession.locations || [];
  const refs = activeSession.references || [];
  const fmtList = items => Array.isArray(items) && items.length
    ? `<ul style="padding-left:18px;margin:4px 0 0">${items.map(x => `<li style="margin:3px 0">${esc(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('')}</ul>`
    : '<div style="color:var(--dim)">None recorded.</div>';
  const locHtml = locs.length
    ? locs.map(l => `<div class="world-kb-card"><strong>${esc(l.name)}</strong>${l.id === activeSession.scene?.locationId ? ' <span class="hud-tag" style="border-color:var(--green);color:var(--green)">Current</span>' : ''}${l.description ? `<p style="margin:4px 0 0;color:var(--dim)">${esc(l.description)}</p>` : ''}${Array.isArray(l.features) && l.features.length ? `<div style="margin-top:4px;font-size:11px;color:var(--dim)"><strong>Features:</strong> ${esc(l.features.join(', '))}</div>` : ''}</div>`).join('')
    : '<div style="color:var(--dim)">No locations recorded.</div>';
  const refHtml = refs.length
    ? refs.map(r => `<div class="world-kb-card"><strong>${esc(r.name || r.id)}</strong>${r.kind ? ` <span style="color:var(--dim);font-size:11px">(${esc(r.kind)})</span>` : ''}${r.description ? `<p style="margin:4px 0 0;color:var(--dim)">${esc(r.description)}</p>` : ''}</div>`).join('')
    : '<div style="color:var(--dim)">No off-scene references recorded yet.</div>';

  document.getElementById('modal-container').innerHTML = `
    <div class="modal-bg" onclick="if(event.target===this)closeModal()">
      <div class="modal wide">
        <div class="modal-header">
          <h2>World Knowledge — ${esc(w.name || activeSession.name || 'World')}</h2>
          <button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button>
        </div>
        <div class="world-kb-body">
          ${w.setting ? `<div class="world-kb-section"><h3>Setting</h3><p>${esc(w.setting)}</p></div>` : ''}
          ${w.lore ? `<div class="world-kb-section"><h3>Lore &amp; History</h3>${Array.isArray(w.lore) ? fmtList(w.lore) : `<p>${esc(String(w.lore))}</p>`}</div>` : ''}
          ${w.rules ? `<div class="world-kb-section"><h3>World Rules</h3>${Array.isArray(w.rules) ? fmtList(w.rules) : `<p>${esc(String(w.rules))}</p>`}</div>` : ''}
          ${w.startingScenario ? `<div class="world-kb-section"><h3>Starting Scenario</h3><p>${esc(w.startingScenario)}</p></div>` : ''}
          <div class="world-kb-section"><h3>Known Locations (${locs.length})</h3>${locHtml}</div>
          <div class="world-kb-section"><h3>Off-Scene References &amp; Factions (${refs.length})</h3>${refHtml}</div>
        </div>
        <div class="btn-row"><button class="btn" onclick="closeModal()">Close</button></div>
      </div>
    </div>`;
}

let cachedPersonas = [];
let pendingCustomStats = [];
const NEW_GAME_DRAFT_KEY = 'kuro-engine-new-game-draft';
const BUILTIN_STAT_KEYS = new Set([
  'health', 'maxhealth', 'mana', 'maxmana', 'stamina', 'maxstamina',
  'energy', 'maxenergy', 'stress', 'maxstress',
  'arousal', 'maxarousal', 'lust', 'maxlust', 'corruption', 'maxcorruption',
  'inhibition', 'maxinhibition', 'fatigue', 'maxfatigue', 'pain', 'maxpain',
  'hunger', 'maxhunger', 'thirst', 'maxthirst', 'cleanliness', 'maxcleanliness',
  'bladder', 'maxbladder', 'money', 'wealth',
]);

function loadNewGameDraft() {
  try {
    const raw = localStorage.getItem(NEW_GAME_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveNewGameDraft() {
  const modeEl = document.getElementById('new-mode');
  if (!modeEl) return;
  try {
    const verifyBox = document.getElementById('celine-verify-box');
    const draft = {
      command: modeEl.value,
      statMode: document.getElementById('new-stat-mode')?.value || 'rpg-lite',
      personaId: document.getElementById('new-persona-select')?.value || '',
      user: document.getElementById('new-user')?.value || '',
      userCharacter: document.getElementById('new-game-char')?.value || '',
      worldInput: document.getElementById('new-game-input')?.value || '',
      agency: document.getElementById('new-agency')?.value || '',
      rules: document.getElementById('new-rules')?.value || '',
      currencyName: document.getElementById('new-currency-name')?.value || '',
      currencySymbol: document.getElementById('new-currency-symbol')?.value || '',
      customStats: pendingCustomStats,
      verifyHtml: verifyBox && verifyBox.style.display !== 'none' ? verifyBox.innerHTML : '',
      verifyAnswers: document.getElementById('new-verify-answers')?.value || '',
    };
    localStorage.setItem(NEW_GAME_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

function clearNewGameDraft(resetUi = false) {
  try { localStorage.removeItem(NEW_GAME_DRAFT_KEY); } catch {}
  if (resetUi) {
    pendingCustomStats = [];
    showNewGameModal();
  }
}

function slugifyStatKey(label) {
  const parts = String(label || '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.map((w, i) => i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join('').replace(/^[^a-zA-Z]+/, '');
}

function renderCustomStatsList() {
  const list = document.getElementById('custom-stats-list');
  if (!list) return;
  if (!pendingCustomStats.length) {
    list.innerHTML = '<div style="font-size:11px;color:var(--dim);margin-top:4px">No custom bars/stats yet — click "Verify with Celine" to auto-propose scenario trackers, or add one manually below.</div>';
    return;
  }
  list.innerHTML = pendingCustomStats.map((st, idx) => {
    const meta = st.kind === 'bar'
      ? `bar ${st.min ?? 0}..${st.max ?? 100}${st.unit ? ' ' + st.unit : ''} · ${st.color || 'blue'} · ${st.scope || 'all'}`
      : `value${st.unit ? ' (' + st.unit + ')' : ''} · ${st.scope || 'all'}`;
    return `<div class="custom-stat-item">
      <label>
        <input type="checkbox" ${st.enabled !== false ? 'checked' : ''} onchange="pendingCustomStats[${idx}].enabled=this.checked;saveNewGameDraft()">
        <div>
          <strong>${esc(st.label)}</strong> <span style="color:var(--dim)">(${esc(st.key)} · ${esc(meta)})</span>
          ${st.reason ? `<div style="color:var(--dim);margin-top:2px">${esc(st.reason)}</div>` : ''}
        </div>
      </label>
      <button type="button" class="btn btn-sm" onclick="pendingCustomStats.splice(${idx},1);renderCustomStatsList();saveNewGameDraft()" title="Remove">&times;</button>
    </div>`;
  }).join('');
}

function addManualCustomStat() {
  const labelEl = document.getElementById('cs-add-label');
  const kindEl = document.getElementById('cs-add-kind');
  const maxEl = document.getElementById('cs-add-max');
  const unitEl = document.getElementById('cs-add-unit');
  const colorEl = document.getElementById('cs-add-color');
  const scopeEl = document.getElementById('cs-add-scope');
  const label = labelEl?.value.trim() || '';
  const key = slugifyStatKey(label);
  if (!label || !key) return;
  if (pendingCustomStats.some(s => s.key.toLowerCase() === key.toLowerCase())) return;
  const kind = kindEl?.value === 'value' ? 'value' : 'bar';
  pendingCustomStats.push({
    key,
    label,
    kind,
    min: 0,
    ...(kind === 'bar' ? { max: Number(maxEl?.value) || 100 } : {}),
    unit: unitEl?.value.trim() || '',
    color: colorEl?.value || 'blue',
    scope: scopeEl?.value || 'all',
    showWhenZero: true,
    enabled: true,
  });
  if (labelEl) labelEl.value = '';
  if (unitEl) unitEl.value = '';
  renderCustomStatsList();
  saveNewGameDraft();
}

function readStatConfigFromModal() {
  const mode = document.getElementById('new-stat-mode')?.value === 'normal' ? 'normal' : 'rpg-lite';
  const currName = document.getElementById('new-currency-name')?.value.trim() || '';
  const currSym = document.getElementById('new-currency-symbol')?.value.trim() || '';
  const customStats = pendingCustomStats
    .filter(s => s.enabled !== false && s.key && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(s.key))
    .map(({ enabled, reason, ...clean }) => clean);
  return {
    mode,
    ...(currName || currSym ? { currency: { name: currName, symbol: currSym } } : {}),
    customStats,
  };
}

async function showNewGameModal() {
  if (busy) return;
  const draft = loadNewGameDraft();
  pendingCustomStats = Array.isArray(draft?.customStats) ? draft.customStats : [];
  cachedPersonas = await api('/api/personas').catch(() => []);
  const personaOptions = ['<option value="">-- Custom / Manual --</option>']
    .concat(cachedPersonas.map(p => {
      const tagSuffix = Array.isArray(p.tags) && p.tags.length ? ` [${p.tags.join(', ')}]` : '';
      return `<option value="${esc(p.id)}">${esc(p.name + tagSuffix)}</option>`;
    }))
    .join('');

  document.getElementById('modal-container').innerHTML = `
    <div class="modal-bg" onclick="if(event.target===this)closeModal()"><form id="new-game-form" class="modal wide" onsubmit="event.preventDefault();startNewGame()" oninput="saveNewGameDraft()" onchange="saveNewGameDraft()">
      <div class="modal-header"><h2>Celine Simulation Setup</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <label>Command<select id="new-mode"><option>Create</option><option>Recreate</option><option>Modify</option></select></label>
        <label>Simulation Mode
          <select id="new-stat-mode">
            <option value="rpg-lite">RPG-Lite (Health, Mana, Stamina + Skills)</option>
            <option value="normal">Normal (Grounded — Skills, Wealth, Likes/Dislikes; no HP/Mana)</option>
          </select>
        </label>
      </div>
      <label>Saved Persona
        <div style="display:flex;gap:6px;align-items:center;margin-top:4px">
          <select id="new-persona-select" style="flex:1;margin-top:0" onchange="applySelectedPersona(this.value)">${personaOptions}</select>
          <button type="button" class="btn" onclick="saveCurrentAsPersona()">Save Persona</button>
        </div>
      </label>
      <label>Player character name<input id="new-user" required maxlength="300"></label>
      <label>Player character<textarea id="new-game-char" placeholder="Appearance (metric cm/kg), personality, background, skills, likes/dislikes, starting H-details..."></textarea></label>
      <label>World and starting scenario<textarea id="new-game-input" required placeholder="Universe/franchise (for Recreate) or original setting + starting situation..."></textarea></label>
      <label>Player Agency Mode
        <select id="new-agency">
          <option value="Independent World (No Agency / World Rules & Logic — actions can fail; player can be hurt, captured, or killed; world does not revolve around player)">Independent World (No Agency — strict world logic, no plot armor)</option>
          <option value="Full Player Agency (Admin maintains narrative influence and agency over the launched simulation)">Full Player Agency (Admin influence over simulation)</option>
        </select>
      </label>
      <label>World rules, canon adherence, danger and parameters<textarea id="new-rules" placeholder="Canon strictness, timeframe, danger level, dark themes, mechanics, H-systems..."></textarea></label>
      <details id="custom-stats-details" style="margin:8px 0;padding:8px 10px;background:var(--surface2);border:1px solid var(--border);border-radius:6px">
        <summary style="cursor:pointer;font-size:12px;font-weight:600">Stat System, Wealth &amp; Custom Bars</summary>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:8px;margin-top:8px">
          <label style="margin:0;font-size:11px">Currency name (optional)<input id="new-currency-name" placeholder="e.g. Yen, USD, Gold"></label>
          <label style="margin:0;font-size:11px">Symbol<input id="new-currency-symbol" placeholder="e.g. ¥, $, G" maxlength="12"></label>
        </div>
        <div id="custom-stats-list" style="margin-top:6px"></div>
        <div class="custom-stat-add" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
          <input id="cs-add-label" placeholder="Custom stat (e.g. Sanity, Stress, Fame)" style="flex:2;min-width:140px;margin:0">
          <select id="cs-add-kind" style="width:82px;margin:0"><option value="bar">Bar</option><option value="value">Value</option></select>
          <input id="cs-add-max" type="number" value="100" title="Max value (for bars)" style="width:66px;margin:0">
          <input id="cs-add-unit" placeholder="Unit" style="width:56px;margin:0">
          <select id="cs-add-color" style="width:76px;margin:0"><option value="blue">Blue</option><option value="green">Green</option><option value="purple">Purple</option><option value="orange">Orange</option><option value="red">Red</option><option value="pink">Pink</option><option value="gold">Gold</option></select>
          <select id="cs-add-scope" style="width:74px;margin:0"><option value="all">All</option><option value="player">Player</option><option value="npc">NPC</option></select>
          <button type="button" class="btn btn-sm" onclick="addManualCustomStat()">+ Add</button>
        </div>
      </details>
      <div id="celine-verify-box" style="display:none;margin:10px 0;padding:10px;background:var(--surface2);border:1px solid var(--accent);border-radius:6px;font-size:12px;line-height:1.5;max-height:45vh;overflow-y:auto;-webkit-overflow-scrolling:touch;word-break:break-word"></div>
      <div id="celine-answers-wrap" style="display:none">
        <label>Your answers to Celine's verification questions<textarea id="new-verify-answers" placeholder="Answer Celine's questions before launching..."></textarea></label>
      </div>
      <div id="new-game-error" role="alert"></div>
      <div class="btn-row">
        <button type="button" class="btn" onclick="clearNewGameDraft(true)" title="Clear saved setup draft">Clear Draft</button>
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="button" class="btn" id="verify-celine-btn" onclick="verifyWithCeline()">Verify with Celine</button>
        <button class="btn-accent" type="submit">Confirm &amp; Create</button>
      </div>
    </form></div>`;
  if (draft) {
    if (draft.command) document.getElementById('new-mode').value = draft.command;
    if (draft.statMode) document.getElementById('new-stat-mode').value = draft.statMode;
    if (draft.personaId) document.getElementById('new-persona-select').value = draft.personaId;
    if (draft.user) document.getElementById('new-user').value = draft.user;
    if (draft.userCharacter) document.getElementById('new-game-char').value = draft.userCharacter;
    if (draft.worldInput) document.getElementById('new-game-input').value = draft.worldInput;
    if (draft.agency) document.getElementById('new-agency').value = draft.agency;
    if (draft.rules) document.getElementById('new-rules').value = draft.rules;
    if (draft.currencyName) document.getElementById('new-currency-name').value = draft.currencyName;
    if (draft.currencySymbol) document.getElementById('new-currency-symbol').value = draft.currencySymbol;
    if (draft.verifyAnswers) document.getElementById('new-verify-answers').value = draft.verifyAnswers;
    if (draft.verifyHtml) {
      const box = document.getElementById('celine-verify-box');
      const wrap = document.getElementById('celine-answers-wrap');
      if (box) { box.innerHTML = draft.verifyHtml; box.style.display = 'block'; }
      if (wrap) wrap.style.display = 'block';
    }
    if (pendingCustomStats.length || draft.currencyName || draft.currencySymbol) {
      const details = document.getElementById('custom-stats-details');
      if (details) details.open = true;
    }
  } else if (cachedPersonas.length === 1) {
    document.getElementById('new-persona-select').value = cachedPersonas[0].id;
    applySelectedPersona(cachedPersonas[0].id);
  }
  renderCustomStatsList();
}

function applySelectedPersona(personaId) {
  const found = cachedPersonas.find(p => p.id === personaId);
  if (!found) return;
  document.getElementById('new-user').value = found.name || '';
  document.getElementById('new-game-char').value = found.description || '';
}

async function saveCurrentAsPersona() {
  const name = document.getElementById('new-user').value.trim();
  const description = document.getElementById('new-game-char').value.trim();
  const errEl = document.getElementById('new-game-error');
  if (!name) { errEl.textContent = 'Enter a player character name first.'; return; }
  try {
    const created = await api('/api/personas', 'POST', { name, description });
    cachedPersonas.push(created);
    const sel = document.getElementById('new-persona-select');
    sel.add(new Option(created.name, created.id));
    sel.value = created.id;
    errEl.textContent = '';
  } catch (error) {
    errEl.textContent = error.message;
  }
}

function buildHumanRequestFromModal() {
  const mode = document.getElementById('new-mode').value;
  const worldInput = document.getElementById('new-game-input').value.trim();
  const agency = document.getElementById('new-agency')?.value || '';
  const rules = document.getElementById('new-rules').value.trim();
  const answers = document.getElementById('new-verify-answers')?.value.trim() || '';
  return [
    mode,
    worldInput,
    agency ? `Agency setting: ${agency}` : '',
    rules ? `Scenario parameters:\n${rules}` : '',
    answers ? `Admin verification answers:\n${answers}` : '',
  ].filter(Boolean).join('\n');
}

async function verifyWithCeline() {
  if (busy) return;
  const errEl = document.getElementById('new-game-error');
  const box = document.getElementById('celine-verify-box');
  const wrap = document.getElementById('celine-answers-wrap');
  const btn = document.getElementById('verify-celine-btn');
  const user = document.getElementById('new-user').value.trim() || 'User';
  const userCharacter = document.getElementById('new-game-char').value.trim();
  const humanRequest = buildHumanRequestFromModal();
  if (!document.getElementById('new-game-input').value.trim()) {
    errEl.textContent = 'Enter a world/scenario first.';
    return;
  }
  errEl.textContent = '';
  btn.disabled = true;
  btn.textContent = 'Verifying...';
  try {
    const selectedMode = document.getElementById('new-stat-mode')?.value === 'normal' ? 'normal' : 'rpg-lite';
    const res = await api('/api/sessions/verify', 'POST', { humanRequest, user, userCharacter, mode: selectedMode });
    const lines = [];
    if (res.summary) lines.push(`<strong>Celine:</strong> ${esc(res.summary)}`);
    if (res.recommendedMode === 'rpg-lite' || res.recommendedMode === 'normal') {
      const modeLabel = res.recommendedMode === 'normal' ? 'Normal (Grounded)' : 'RPG-Lite';
      const mismatch = res.recommendedMode !== selectedMode;
      lines.push(`<div style="margin-top:6px;padding:6px 8px;background:var(--surface);border:1px solid var(--border);border-radius:5px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><strong>Recommended Mode:</strong> ${esc(modeLabel)}${res.modeReason ? ` — <span style="color:var(--dim)">${esc(res.modeReason)}</span>` : ''}</div>${mismatch ? `<button type="button" class="btn btn-sm btn-accent" onclick="document.getElementById('new-stat-mode').value='${res.recommendedMode}';this.textContent='Switched ✓';this.disabled=true">Switch to ${esc(modeLabel)}</button>` : ''}</div>`);
    }
    if (res.currency && (res.currency.name || res.currency.symbol)) {
      const cName = document.getElementById('new-currency-name');
      const cSym = document.getElementById('new-currency-symbol');
      if (cName && !cName.value.trim() && res.currency.name) cName.value = res.currency.name;
      if (cSym && !cSym.value.trim() && res.currency.symbol) cSym.value = res.currency.symbol;
      lines.push(`<div style="margin-top:6px;font-size:11px;color:var(--dim)"><strong>Suggested currency:</strong> ${esc(res.currency.name || '')} ${esc(res.currency.symbol ? `(${res.currency.symbol})` : '')}</div>`);
    }
    if (Array.isArray(res.proposedStats) && res.proposedStats.length) {
      let added = 0;
      for (const raw of res.proposedStats) {
        if (!raw || !raw.label) continue;
        const key = (raw.key && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(raw.key)) ? raw.key : slugifyStatKey(raw.label);
        if (!key || BUILTIN_STAT_KEYS.has(key.toLowerCase()) || pendingCustomStats.some(s => s.key.toLowerCase() === key.toLowerCase())) continue;
        pendingCustomStats.push({
          key,
          label: String(raw.label),
          kind: raw.kind === 'value' ? 'value' : 'bar',
          min: Number.isFinite(Number(raw.min)) ? Number(raw.min) : 0,
          ...(raw.kind !== 'value' ? { max: Number.isFinite(Number(raw.max)) ? Number(raw.max) : 100 } : {}),
          ...(raw.defaultValue !== undefined && Number.isFinite(Number(raw.defaultValue)) ? { defaultValue: Number(raw.defaultValue) } : {}),
          unit: String(raw.unit || ''),
          color: String(raw.color || 'blue'),
          scope: ['all', 'player', 'npc'].includes(raw.scope) ? raw.scope : 'all',
          showWhenZero: raw.showWhenZero !== false,
          reason: String(raw.reason || ''),
          enabled: true,
        });
        added++;
      }
      renderCustomStatsList();
      const details = document.getElementById('custom-stats-details');
      if (details) details.open = true;
      if (added) {
        lines.push(`<div style="margin-top:6px;color:var(--green,#69c69d)"><strong>Proposed ${added} custom bar/stat tracker${added > 1 ? 's' : ''}</strong> — toggle or customize them in "Stat System, Wealth &amp; Custom Bars" above.</div>`);
      }
    }
    if (Array.isArray(res.warnings) && res.warnings.length) {
      lines.push(`<div style="margin-top:6px;color:var(--orange)"><strong>Notes for Admin confirmation:</strong><ul>${res.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`);
    }
    if (Array.isArray(res.questions) && res.questions.length) {
      lines.push(`<div style="margin-top:6px"><strong>Verification Questions:</strong><ol style="padding-left:18px;margin-top:4px">${res.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ol></div>`);
    }
    if (res.suggestedParameters) {
      lines.push(`<div style="margin-top:6px;color:var(--dim)"><strong>Suggested parameters:</strong> ${esc(res.suggestedParameters)}</div>`);
    }
    box.innerHTML = lines.join('') || 'Celine verified parameters — ready to launch.';
    box.style.display = 'block';
    box.scrollTop = 0;
    wrap.style.display = 'block';
    saveNewGameDraft();
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    errEl.textContent = error.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Verify with Celine';
  }
}

async function startNewGame() {
  if (busy) return;
  saveNewGameDraft();
  const humanRequest = buildHumanRequestFromModal();
  const user = document.getElementById('new-user').value.trim();
  const userCharacter = document.getElementById('new-game-char').value.trim();
  const statConfig = readStatConfigFromModal();
  if (!user) return;
  document.getElementById('startup-error-banner')?.remove();
  closeModal();
  setBusy(true);
  try {
    const session = await api('/api/sessions', 'POST', { humanRequest, user, userCharacter, statConfig });
    clearNewGameDraft(false);
    setBusy(false); await refreshSessions(session.id);
  } catch (error) {
    setBusy(false);
    const banner = document.createElement('div');
    banner.id = 'startup-error-banner';
    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;margin:10px 14px 0;background:rgba(196,69,54,0.14);border:1px solid rgba(196,69,54,0.45);border-radius:6px;color:#fca5a5;font-size:12px';
    const msg = document.createElement('span');
    msg.textContent = 'World creation failed (your setup draft was saved): ' + error.message;
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
    const reopenBtn = document.createElement('button');
    reopenBtn.type = 'button'; reopenBtn.className = 'btn btn-sm btn-accent'; reopenBtn.textContent = 'Reopen Setup (Draft Saved)';
    reopenBtn.onclick = () => { banner.remove(); showNewGameModal(); };
    const consoleBtn = document.createElement('button');
    consoleBtn.type = 'button'; consoleBtn.className = 'btn btn-sm'; consoleBtn.textContent = 'View Console';
    consoleBtn.onclick = () => switchTab('console');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button'; closeBtn.className = 'btn btn-sm'; closeBtn.textContent = 'Dismiss';
    closeBtn.onclick = () => banner.remove();
    actions.append(reopenBtn, consoleBtn, closeBtn);
    banner.append(msg, actions);
    (document.getElementById('game-area') || document.getElementById('chat-area'))?.prepend(banner);
  }
}

async function retryTurnState(sequence) {
  if (!activeSession || busy) return;
  setBusy(true);
  try {
    const result = await api(`/api/sessions/${activeSession.id}/turns/${sequence}/retry-state`, 'POST', { revision: activeSession.revision });
    activeSession = result.session;
    const idx = savedTurns.findIndex(t => t.sequence === sequence);
    if (idx >= 0) savedTurns[idx] = result.turn;
    if (result.memory) sceneMemories.push(result.memory);
    renderSavedChat(); renderSession();
  } catch (error) {
    addMsg('error', 'Retry State Update failed: ' + error.message);
  } finally {
    setBusy(false);
  }
}

async function sendAction() {
  const input = document.getElementById('msg-input'); const action = input.value.trim();
  if (!action || busy || !activeSession) return;
  const replyPreset = presets['generate-reply'];
  const shouldStream = replyPreset?.stream !== undefined
    ? replyPreset.stream
    : ((serverConfig?.pipelineOptions?.streamReplies ?? livePipelineOptions.streamReplies) !== false);
  setBusy(true);
  if (!shouldStream) {
    try {
      const result = await api(`/api/sessions/${activeSession.id}/turns`, 'POST', { userAction: action, revision: activeSession.revision });
      activeSession = result.session; savedTurns.push(result.turn);
      if (result.memory) sceneMemories.push(result.memory);
      savedCheckpoints.push({ sequence: result.turn.sequence, phase: 'before' }, { sequence: result.turn.sequence, phase: 'after' });
      input.value = ''; renderSavedChat(); renderSession();
      if (result.warnings?.length) showPipelineWarnings(result.warnings);
    } catch (error) { addMsg('error', error.message); }
    finally { setBusy(false); }
    return;
  }

  // Live SSE streaming mode: prose streams immediately with <thinking> hidden in collapsible drawer
  const area = document.getElementById('game-area');
  addMsg('player', action);
  const streamBox = document.createElement('div');
  streamBox.className = 'msg narrator';
  const reasonDetails = document.createElement('details');
  reasonDetails.style.cssText = 'display:none;margin-bottom:8px;padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--surface2);font-size:11px;color:var(--dim)';
  const reasonSum = document.createElement('summary');
  reasonSum.textContent = 'Reasoning (live...)';
  const reasonPre = document.createElement('pre');
  reasonPre.style.cssText = 'white-space:pre-wrap;margin:6px 0 0;font-size:11px;max-height:220px;overflow:auto';
  reasonDetails.append(reasonSum, reasonPre);
  const contentDiv = document.createElement('div');
  contentDiv.className = 'content';
  contentDiv.textContent = '...';
  const statusPill = document.createElement('div');
  statusPill.style.cssText = 'font-size:11px;color:var(--accent);margin-top:8px';
  statusPill.textContent = 'Streaming reply...';
  streamBox.append(reasonDetails, contentDiv, statusPill);
  area.append(streamBox);
  area.scrollTop = area.scrollHeight;

  let proseAccum = '';
  let reasoningAccum = '';
  try {
    const resp = await fetch(`/api/sessions/${activeSession.id}/turns/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userAction: action, revision: activeSession.revision }),
    });
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
      throw new Error(errJson.error || `HTTP ${resp.status}`);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let eventName = 'message';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split('\n\n');
      buf = blocks.pop() ?? '';
      for (const block of blocks) {
        eventName = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
        }
        if (!dataStr) continue;
        let payload;
        try { payload = JSON.parse(dataStr); } catch { continue; }
        if (eventName === 'reasoning') {
          reasoningAccum += payload.text || '';
          reasonDetails.style.display = 'block';
          reasonSum.textContent = `Reasoning (${reasoningAccum.length} chars)`;
          reasonPre.textContent = reasoningAccum;
        } else if (eventName === 'chunk') {
          proseAccum += payload.text || '';
          contentDiv.innerHTML = typeof renderNarrative === 'function' ? renderNarrative(proseAccum) : esc(proseAccum).replace(/\n/g, '<br>');
          area.scrollTop = area.scrollHeight;
        } else if (eventName === 'status') {
          statusPill.textContent = payload.stage === 'update-framework'
            ? 'Updating world state (stats, H-state, relationships, scene)...'
            : `Running ${payload.stage}...`;
        } else if (eventName === 'done') {
          activeSession = payload.session;
          savedTurns.push(payload.turn);
          if (payload.memory) sceneMemories.push(payload.memory);
          savedCheckpoints.push({ sequence: payload.turn.sequence, phase: 'before' }, { sequence: payload.turn.sequence, phase: 'after' });
          input.value = '';
          renderSavedChat();
          renderSession();
          if (payload.stateError) {
            const warn = document.createElement('div');
            warn.className = 'msg system';
            warn.style.cssText = 'border-left:3px solid var(--orange);padding:8px 12px';
            warn.innerHTML = `<div><strong>State update failed (reply preserved):</strong> ${esc(payload.stateError)}</div>`;
            const retryBtn = document.createElement('button');
            retryBtn.className = 'btn btn-sm btn-accent';
            retryBtn.style.marginTop = '6px';
            retryBtn.textContent = 'Retry State Update';
            retryBtn.onclick = () => retryTurnState(payload.turn.sequence);
            warn.append(retryBtn);
            area.append(warn);
            area.scrollTop = area.scrollHeight;
          } else if (payload.reviewWarnings?.length) {
            addMsg('system', 'Review notes: ' + payload.reviewWarnings.join('; '));
          }
          if (payload.warnings?.length) showPipelineWarnings(payload.warnings);
        } else if (eventName === 'error') {
          throw new Error(payload.error || 'Streaming failed');
        }
      }
    }
  } catch (error) {
    streamBox.remove();
    addMsg('error', error.message);
  } finally {
    setBusy(false);
  }
}

async function endScene() {
  if (!activeSession || busy) return;
  setBusy(true);
  try {
    const result = await api(`/api/sessions/${activeSession.id}/end-scene`, 'POST', { revision: activeSession.revision });
    activeSession = result.session; sceneMemories.push(result.memory); renderSession();
  } catch (error) { addMsg('error', error.message); }
  finally { setBusy(false); }
}

async function showContext() {
  if (!activeSession) return;
  await previewAssembledPrompt('generate-reply');
}

async function showContextSettings() {
  if (!activeSession || busy) return;
  const labels = {
    recentTurns: 'Recent turns before auto-summary',
    maxSummaries: 'Max retrieved summaries',
    maxWorldInfo: 'Max World Info entries',
    maxCharacters: 'Max relevant characters',
  };
  document.getElementById('modal-container').innerHTML = `<div class="modal-bg" onclick="if(event.target===this)closeModal()"><form class="modal" onsubmit="event.preventDefault();saveContextSettings()"><div class="modal-header"><h2>Context Settings</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><div id="ctx-live-usage" class="token-summary-box" style="font-size:12px">Calculating current token usage...</div>${Object.entries(labels).map(([key,label]) =>
    `<label>${label}<input id="ctx-${key}" type="number" required value="${activeSession.settings[key]}"></label>`).join('')}<div style="font-size:11px;color:var(--dim);margin:6px 0 10px;line-height:1.4">Context window limits are measured in <strong>tokens</strong> (using the model's tokenizer) and configured per preset in the <a href="#" style="color:var(--accent)" onclick="event.preventDefault();closeModal();switchTab('presets')">Presets</a> tab (inheriting the assigned model's context size by default).</div><div id="context-error" role="alert"></div><div class="btn-row"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn-accent">Save</button></div></form></div>`;
  try {
    const res = await api(`/api/sessions/${activeSession.id}/context?action=${encodeURIComponent(document.getElementById('msg-input')?.value || '')}`);
    const tu = res.tokenUsage;
    const box = document.getElementById('ctx-live-usage');
    if (box && tu) {
      const pct = tu.contextLimit ? Math.round((tu.totalTokens / tu.contextLimit) * 1000) / 10 : 0;
      box.innerHTML = `<div><strong>Current prompt: ${tu.totalTokens.toLocaleString()} tokens</strong> <span style="color:var(--dim)">/ ${(tu.contextLimit || 0).toLocaleString()} ctx (${pct}%) &middot; ${tu.tokenizer}</span></div><div style="font-size:11px;color:var(--dim);margin-top:4px">Chat: ${tu.sections.chatHistory?.tokens ?? 0}t &middot; User: ${tu.sections.userStats?.tokens ?? 0}t &middot; NPCs: ${tu.sections.charStats?.tokens ?? 0}t &middot; Rel: ${tu.sections.relationships?.tokens ?? 0}t &middot; World/Loc: ${(tu.sections.worldState?.tokens ?? 0) + (tu.sections.locations?.tokens ?? 0)}t &middot; WI: ${tu.sections.worldInfo?.tokens ?? 0}t</div>`;
    }
  } catch {}
}

async function saveContextSettings() {
  const settings = { ...activeSession.settings };
  for (const key of ['recentTurns', 'maxSummaries', 'maxWorldInfo', 'maxCharacters']) {
    const el = document.getElementById('ctx-' + key);
    if (el) settings[key] = Number(el.value);
  }
  try { activeSession = await api(`/api/sessions/${activeSession.id}`, 'PATCH', { revision: activeSession.revision, settings }); closeModal(); }
  catch (error) { document.getElementById('context-error').textContent = error.message; }
}

function showWorldInfo() {
  if (!activeSession || busy) return;
  document.getElementById('modal-container').innerHTML = '<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal wide"><div class="modal-header"><h2>World Info</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><div id="world-entries"></div><button class="btn" onclick="addWorldInfoEntry()">Add Entry</button><div id="world-info-error" role="alert"></div><div class="btn-row"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn-accent" onclick="saveWorldInfo()">Save</button></div></div></div>';
  for (const entry of activeSession.worldInfo) addWorldInfoEntry(entry);
}

function addWorldInfoEntry(entry = { id: crypto.randomUUID(), name: '', content: '', keywords: [], always: false }) {
  const fieldset = document.createElement('fieldset'); fieldset.dataset.id = entry.id;
  fieldset.innerHTML = '<label>Name<input class="wi-name"></label><label>Keywords<input class="wi-keywords"></label><label>Content<textarea class="wi-content"></textarea></label><label class="inline"><input class="wi-always" type="checkbox">Always include</label><button class="btn wi-remove" type="button">Remove</button>';
  fieldset.querySelector('.wi-name').value = entry.name; fieldset.querySelector('.wi-content').value = entry.content;
  fieldset.querySelector('.wi-keywords').value = entry.keywords.join(', '); fieldset.querySelector('.wi-always').checked = entry.always;
  fieldset.querySelector('.wi-remove').onclick = () => fieldset.remove(); document.getElementById('world-entries').append(fieldset);
}

async function saveWorldInfo() {
  const worldInfo = [...document.querySelectorAll('#world-entries fieldset')].map(el => ({ id: el.dataset.id,
    name: el.querySelector('.wi-name').value, content: el.querySelector('.wi-content').value,
    keywords: el.querySelector('.wi-keywords').value.split(',').map(k => k.trim()).filter(Boolean), always: el.querySelector('.wi-always').checked }));
  try { activeSession = await api(`/api/sessions/${activeSession.id}`, 'PATCH', { revision: activeSession.revision, worldInfo }); closeModal(); }
  catch (error) { document.getElementById('world-info-error').textContent = error.message; }
}

let liveStageTimer = null;
function updateLiveStageBanner(active) {
  let bar = document.getElementById('live-stage-bar');
  if (!active) {
    if (liveStageTimer) { clearInterval(liveStageTimer); liveStageTimer = null; }
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'live-stage-bar';
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 14px;background:var(--surface2);border-top:1px solid var(--border);border-left:3px solid var(--accent);font-size:12px;color:var(--text)';
    const label = document.createElement('span'); label.id = 'live-stage-text'; label.textContent = 'Running pipeline...';
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-sm'; btn.dataset.keepEnabled = 'true'; btn.textContent = 'View Console';
    btn.onclick = () => switchTab('console');
    bar.append(label, btn);
    document.getElementById('input-area')?.before(bar);
  }
  const poll = async () => {
    try {
      const records = await api('/api/diagnostics');
      const running = records.filter(r => r.status === 'running');
      const leaf = running.find(r => !r.stage.startsWith('POST ')) || running[0];
      const textEl = document.getElementById('live-stage-text');
      if (textEl && leaf) {
        const elapsed = leaf.startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(leaf.startedAt)) / 1000)) : 0;
        textEl.textContent = `Running stage: ${leaf.stage}${leaf.model ? ` (${leaf.model})` : ''} · ${elapsed}s`;
      }
    } catch {}
  };
  void poll();
  if (!liveStageTimer) liveStageTimer = setInterval(poll, 1200);
}

function setBusy(value) {
  busy = value; document.getElementById('send-btn').textContent = value ? 'Working...' : 'Act';
  updateLiveStageBanner(value);
  document.querySelectorAll('#tab-game button,#session-select,.modal button').forEach(el => {
    if (el.dataset.keepEnabled === 'true') { el.disabled = false; return; }
    el.disabled = value || el.dataset.unavailable === 'true';
  });
}

async function updateSession(vars) {
  if (activeSession && vars.user) {
    try { activeSession = await api(`/api/sessions/${activeSession.id}`, 'PATCH', { revision: activeSession.revision, user: vars.user }); }
    catch (error) { addMsg('error', error.message); return; }
  }
  Object.assign(sessionVars, vars); updateUserDisplay();
}

async function movePrompt(id, delta) {
  const preset = presets[currentPresetTool];
  const index = preset.promptOrder.indexOf(id), destination = index + delta;
  if (destination < 0 || destination >= preset.promptOrder.length) return;
  const order = [...preset.promptOrder];
  [order[index], order[destination]] = [order[destination], order[index]];
  try {
    await api(`/api/presets/${currentPresetTool}/order`, 'PUT', { order });
    preset.promptOrder = order; renderPresetEditor(preset);
  } catch (error) { alert(error.message); }
}

init();
