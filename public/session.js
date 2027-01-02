let activeSession = null;
let savedTurns = [];
let chatVisibleTurns = 0;

function getChatChunkSize() {
  const raw = localStorage.getItem('kuro-chat-chunk-size');
  if (raw === null || raw === '') return 20;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 20;
}
let sceneMemories = [];
let savedCheckpoints = [];
let activeAbortController = null;

function msgDraftKey(sessionId) {
  return `kuro-engine-msg-draft:${sessionId}`;
}

function autoResizeMsgInput() {
  const el = document.getElementById('msg-input');
  if (!el) return;
  el.style.height = 'auto';
  const maxH = Math.max(140, Math.round(window.innerHeight * 0.42));
  el.style.height = Math.max(46, Math.min(el.scrollHeight, maxH)) + 'px';
}
function saveMsgDraft() {
  autoResizeMsgInput();
  if (!activeSession?.id) return;
  const el = document.getElementById('msg-input');
  if (!el) return;
  try {
    if (el.value) localStorage.setItem(msgDraftKey(activeSession.id), el.value);
    else localStorage.removeItem(msgDraftKey(activeSession.id));
  } catch {}
}

function clearMsgDraft(sessionId) {
  if (!sessionId) return;
  try { localStorage.removeItem(msgDraftKey(sessionId)); } catch {}
}

async function stopGeneration() {
  const textEl = document.getElementById('live-stage-text');
  if (textEl) textEl.textContent = 'Stopping generation...';
  try { activeAbortController?.abort(); } catch {}
  try {
    await fetch('/api/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: activeSession?.id || '' }),
    });
  } catch {}
}

async function api(path, method = 'GET', body, opts = {}) {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(opts.signal ? { signal: opts.signal } : {}) });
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
      '<label class="panel-title" for="session-select">Saved Sessions</label>' +
      '<div class="session-select-row"><select id="session-select" aria-label="Saved sessions" onchange="closeMobileDrawers();chooseSession(this.value)"></select>' +
      '<button type="button" class="btn btn-sm" id="delete-session-btn" title="Delete selected chat" aria-label="Delete selected chat" style="padding:5px 8px;flex:none" onclick="closeMobileDrawers();confirmDeleteActiveSession()">🗑</button></div>' +
      '<div style="display:flex;gap:6px;margin-bottom:8px">' +
      '<button type="button" class="btn btn-sm" style="flex:1" onclick="closeMobileDrawers();exportActiveSession()">Export Chat</button>' +
      '<label class="btn btn-sm" style="flex:1;margin:0;text-align:center;cursor:pointer">Import Chat<input type="file" accept=".json,application/json" style="display:none" onchange="closeMobileDrawers();importSessionFile(this)"></label>' +
      '</div>';
    if (rightHead) rightHead.insertAdjacentHTML('afterend', topRightHtml);
    else rightEl.insertAdjacentHTML('afterbegin', topRightHtml);
    rightEl.insertAdjacentHTML('beforeend',
      '<div class="panel-title">Scene</div><div id="scene-info"></div><button class="btn session-command" onclick="closeMobileDrawers();endScene()">End scene</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showSummariesModal()">Summaries / Memories</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showWorldKnowledge()">World Knowledge</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showTuneStatsModal()">Celine Console / Stats</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showContext()">Inspect context</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showContextSettings()">Context settings</button>' +
      '<button class="btn session-command" onclick="closeMobileDrawers();showWorldInfo()">World Info (Lorebook)</button>' +
      '<div class="panel-title">Memories</div><div id="memory-list"></div><div class="panel-title">Events &amp; Routes</div><div id="events-list"></div>');
    document.getElementById('msg-input')?.addEventListener('input', saveMsgDraft);
    window.addEventListener('resize', autoResizeMsgInput);
    document.getElementById('game-area')?.addEventListener('click', (e) => {
      const img = e.target?.closest?.('img.avatar-dlg, img.avatar-msg');
      if (img && img.src && typeof openImageLightbox === 'function') {
        e.preventDefault();
        e.stopPropagation();
        openImageLightbox(img.src, img.alt || 'Portrait');
      }
    });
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
  else showTitleScreen();
}

function confirmDeleteActiveSession() {
  if (!activeSession || busy) return;
  confirmDeleteSession(activeSession.id, activeSession.name);
}

async function exportSessionById(id, name) {
  if (!id) return;
  try {
    const bundle = await api(`/api/sessions/${encodeURIComponent(id)}/export`);
    const slug = String(name || bundle?.session?.name || 'chat').toLowerCase().replace(/[^a-z0-9\u0400-\u04ff]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'chat';
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuro-session-${slug}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    alert('Export failed: ' + e.message);
  }
}

function exportActiveSession() {
  if (!activeSession) { alert('Select a session to export first.'); return; }
  exportSessionById(activeSession.id, activeSession.name);
}

async function importSessionFile(fileInput) {
  const file = fileInput?.files?.[0];
  if (!file || busy) return;
  try {
    const raw = JSON.parse(await file.text());
    const imported = await api('/api/sessions/import', 'POST', raw);
    await refreshSessions(imported.id);
    addMsg('system', `Imported chat "${imported.name}".`);
  } catch (e) {
    alert('Import failed: ' + e.message);
  } finally {
    if (fileInput) fileInput.value = '';
  }
}

function confirmDeleteSession(id, name) {
  if (busy || !id) return;
  const root = editorModal('Delete Chat');
  const actions = document.getElementById('control-actions');
  const p = document.createElement('p');
  p.textContent = `Permanently delete "${name || id}"? All turns, memories, and state checkpoints for this chat will be removed.`;
  root.append(p);
  actions.append(command('Delete permanently', async () => {
    await api(`/api/sessions/${encodeURIComponent(id)}`, 'DELETE');
    clearMsgDraft(id);
    if (localStorage.getItem('kuro-session') === id) localStorage.removeItem('kuro-session');
    if (activeSession?.id === id) activeSession = null;
    closeModal();
    await refreshSessions();
  }));
}

async function showTitleScreen() {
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
  area.innerHTML = `<div class="empty-state" id="empty-state" style="max-width:680px;margin:24px auto;padding:12px 18px">
    <p style="font-style:italic;color:var(--dim);font-size:13px;line-height:1.65;text-align:left;width:100%;margin:0 0 12px">
      A slight noise announced the loading of all systems. A soft beeping sounded, and the screen of the huge artificial interface named Celine started up, illuminating the surroundings. The first thing it did was give a brief instruction, announcing its capabilities and basic commands, and the screen lit up:
    </p>
    <div style="width:100%;border:1.5px solid #f4a3c1;background:linear-gradient(135deg,rgba(66,182,245,0.22),rgba(164,66,245,0.16) 55%,rgba(16,20,34,0.92));box-shadow:0 0 24px rgba(244,163,193,0.18),inset 0 0 18px rgba(66,182,245,0.12);padding:16px 18px;border-radius:12px;font-family:var(--font-sans,system-ui,sans-serif);text-align:left;line-height:1.6">
      <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(244,163,193,0.35);padding-bottom:8px;margin-bottom:10px">
        <span style="font-weight:700;font-size:15px;letter-spacing:0.04em;color:#f8d4e3">⚙️ Celine</span>
        <span style="font-size:11px;color:#42b6f5;font-family:monospace;letter-spacing:0.06em">● ONLINE · ADMIN ACCESS</span>
      </div>
      <div style="color:#d8b4fe;font-weight:600;font-size:13px;margin-bottom:10px">Admin Access Detected. Awaiting input commands</div>
      <div style="display:flex;flex-direction:column;gap:7px;font-size:12.5px;color:#e9d5ff">
        <div><strong style="color:#7dd3fc">"Recreate"</strong> — Choose the universe you want, and dive into it fully.</div>
        <div><strong style="color:#7dd3fc">"Create"</strong> — Select the desired parameters to create a completely new world following your parameters already. Complete freedom of choice and an unforgettable experience.</div>
        <div><strong style="color:#7dd3fc">"Modify"</strong> — Admin command, in order to fix the plot to the branch of development you want at any time. Ginny will try to make the changes as gently as possible so that you continue to enjoy the experience.</div>
      </div>
      <div style="margin-top:12px;padding-top:8px;border-top:1px dashed rgba(244,163,193,0.3);font-size:12px;color:#f4a3c1">
        Please input initial request before additional settings and confirmations appear.
      </div>
    </div>
    <p style="font-style:italic;color:var(--dim);font-size:13px;line-height:1.65;text-align:left;width:100%;margin:12px 0 14px">
      After the instruction was read, the screen blinked welcoming, awaiting initial input before requesting additional parameters and confirmations.
    </p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
      <button class="btn-accent" style="width:auto;padding:8px 20px;font-size:13px" onclick="showNewGameModal()">+ New Roleplay</button>
      <label class="btn" style="width:auto;padding:8px 16px;font-size:13px;margin:0;cursor:pointer;display:inline-flex;align-items:center">Import Chat (.json)<input type="file" accept=".json,application/json" style="display:none" onchange="importSessionFile(this)"></label>
    </div>
    <div id="title-sessions-list" class="title-sessions" style="width:100%;margin-top:16px"></div>
  </div>`;
  try {
    const sessions = await api('/api/sessions');
    const host = document.getElementById('title-sessions-list');
    if (host && sessions.length) {
      host.innerHTML = '';
      for (const s of sessions) {
        const row = document.createElement('div');
        row.className = 'title-session-row';
        const meta = document.createElement('div');
        meta.className = 'title-session-meta';
        meta.innerHTML = `<div class="title-session-name">${esc(s.name)}</div><div class="title-session-sub">${esc(s.user || 'Player')} · ${s.updatedAt ? new Date(s.updatedAt).toLocaleString() : ''}</div>`;
        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
        const openBtn = document.createElement('button');
        openBtn.type = 'button'; openBtn.className = 'btn btn-sm'; openBtn.textContent = 'Open';
        openBtn.onclick = () => chooseSession(s.id);
        const expBtn = document.createElement('button');
        expBtn.type = 'button'; expBtn.className = 'btn btn-sm'; expBtn.textContent = 'Export';
        expBtn.onclick = () => exportSessionById(s.id, s.name);
        const delBtn = document.createElement('button');
        delBtn.type = 'button'; delBtn.className = 'btn btn-sm'; delBtn.textContent = 'Delete';
        delBtn.onclick = () => confirmDeleteSession(s.id, s.name);
        btns.append(openBtn, expBtn, delBtn);
        row.append(meta, btns);
        host.append(row);
      }
    }
  } catch {}
}

async function chooseSession(id) {
  if (busy) return;
  if (!id) { showTitleScreen(); return; }
  try {
    const data = await api(`/api/sessions/${encodeURIComponent(id)}`);
    activeSession = data.session; savedTurns = data.turns; sceneMemories = data.memories;
    savedCheckpoints = data.checkpoints || [];
    chatVisibleTurns = getChatChunkSize();
    const savedDraft = (() => { try { return localStorage.getItem(msgDraftKey(id)) || ''; } catch { return ''; } })();
    document.getElementById('msg-input').value = activeSession.pendingAction || savedDraft;
    autoResizeMsgInput();
    localStorage.setItem('kuro-session', id); document.getElementById('session-select').value = id;
    sessionVars.user = activeSession.player.name; updateUserDisplay(); renderSavedChat(); renderSession();
  } catch (error) { addMsg('error', error.message); }
}

function getNextMessageNumber() {
  let n = 0;
  for (const turn of savedTurns) {
    if (turn.userAction) n++;
    if (turn.narrative) n++;
  }
  return n + 1;
}

function renderSavedChat(opts = {}) {
  const area = document.getElementById('game-area');
  const prevScrollHeight = opts.preserveScroll ? area.scrollHeight : 0;
  const prevScrollTop = opts.preserveScroll ? area.scrollTop : 0;
  gameState.messages = []; area.replaceChildren();
  const chunkSize = getChatChunkSize();
  const visibleLimit = chatVisibleTurns > 0 ? chatVisibleTurns : (chunkSize > 0 ? chunkSize : 0);
  const startIdx = visibleLimit > 0 && savedTurns.length > visibleLimit ? savedTurns.length - visibleLimit : 0;
  let msgNum = 0;
  for (let i = 0; i < startIdx; i++) {
    if (savedTurns[i].userAction) msgNum++;
    if (savedTurns[i].narrative) msgNum++;
  }
  if (startIdx > 0) {
    const bar = document.createElement('div');
    bar.className = 'chat-chunk-bar';
    const step = chunkSize > 0 ? chunkSize : 20;
    const nextLoad = Math.min(step, startIdx);
    bar.innerHTML = `<span>Showing latest ${savedTurns.length - startIdx} of ${savedTurns.length} turns (${startIdx} older hidden)</span>`
      + `<div class="chat-chunk-actions">`
      + `<button type="button" class="btn btn-sm" onclick="loadOlderTurns(${step})">Load ${nextLoad} older</button>`
      + `<button type="button" class="btn btn-sm" onclick="loadOlderTurns(0)">Load all (${startIdx})</button>`
      + `</div>`;
    area.append(bar);
  }
  for (let i = startIdx; i < savedTurns.length; i++) {
    const turn = savedTurns[i];
    if (turn.userAction) { addMsg('player', turn.userAction, ++msgNum, turn.createdAt); addTurnTools(turn, 'before'); }
    if (!turn.narrative) continue;
    addMsg('narrator', turn.narrative, ++msgNum, turn.createdAt);
    if (Array.isArray(turn.warnings) && turn.warnings.length) {
      const hasStage2Warn = turn.warnings.some(w => /\[update-framework\]/i.test(w));
      const hasSummaryWarn = turn.warnings.some(w => /\[summarize-scene\]/i.test(w));
      const canRerollState = turn.sequence > 0 && savedCheckpoints.some(c => c.sequence === turn.sequence && c.phase === 'before') && turn === savedTurns[savedTurns.length - 1];
      const strip = document.createElement('div');
      strip.className = 'turn-warning-strip';
      strip.innerHTML = `<div class="turn-warning-head"><span>⚠️ CoT / Thought Signature Warning</span><div style="display:flex;gap:6px;flex-wrap:wrap">${hasStage2Warn && canRerollState ? `<button type="button" class="btn btn-sm btn-accent" onclick="retryTurnState(${turn.sequence})">Reroll State Update</button>` : ''}${hasSummaryWarn ? `<button type="button" class="btn btn-sm btn-accent" onclick="showSummariesModal()">Reroll Summary</button>` : ''}<button type="button" class="btn btn-sm" onclick="switchTab('console')">View Console</button></div></div>`
        + turn.warnings.map(w => `<div>${esc(w)}</div>`).join('');
      area.lastElementChild.append(strip);
    }
    if (turn.sequence > 0 && turn.update === null) {
      const warn = document.createElement('div');
      warn.className = 'turn-warning-strip';
      warn.dataset.stateErrSeq = String(turn.sequence);
      warn.innerHTML = `<div class="turn-warning-head"><span>⚠️ State update failed (reply preserved)</span><button type="button" class="btn btn-sm btn-accent" onclick="retryTurnState(${turn.sequence})">Retry State Update</button></div>`
        + `<div class="state-err-body">${turn.stateError ? esc(turn.stateError) : 'World state was not updated for this reply.'}</div>`;
      area.lastElementChild.append(warn);
    }
    addTurnTools(turn, 'after');
  }
  if (opts.preserveScroll) {
    area.scrollTop = prevScrollTop + (area.scrollHeight - prevScrollHeight);
  }
  document.getElementById('input-area').style.display = 'flex';
}

function loadOlderTurns(count) {
  if (count <= 0) {
    chatVisibleTurns = savedTurns.length;
  } else {
    const base = chatVisibleTurns > 0 ? chatVisibleTurns : getChatChunkSize();
    chatVisibleTurns = Math.min(savedTurns.length, base + count);
  }
  renderSavedChat({ preserveScroll: true });
}

async function generateReplyFromUserTurn(turn) {
  if (!activeSession || busy) return;
  const freshTurn = savedTurns.find(t => t.sequence === turn.sequence) || turn;
  const sourceId = activeSession.id, revision = activeSession.revision;
  setBusy(true);
  activeAbortController = new AbortController();
  try {
    const session = await api(`/api/sessions/${sourceId}/history`, 'POST', {
      revision, sequence: freshTurn.sequence, operation: 'regenerate', phase: 'before', userAction: freshTurn.userAction,
    }, { signal: activeAbortController.signal });
    const warnings = Array.isArray(session.warnings) ? session.warnings : [];
    activeAbortController = null;
    setBusy(false);
    await refreshSessions(session.id);
    if (warnings.length) showPipelineWarnings(warnings);
    if (typeof notifyReplyFinished === 'function') notifyReplyFinished('Reply finished generating ✓', 'success');
  } catch (error) {
    activeAbortController = null;
    setBusy(false);
    if (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '')) {
      addMsg('system', 'Generation stopped by user.');
    } else {
      addMsg('error', `Generate reply failed: ${error.message}`);
    }
  }
}

async function switchTurnVariant(turn, nextIdx) {
  if (!activeSession || busy) return;
  const maxSeq = savedTurns.at(-1)?.sequence ?? 0;
  if (turn.sequence < maxSeq) {
    if (typeof showToast === 'function') showToast('Fork this turn first to switch its reroll variants.', 'warn');
    return;
  }
  const msgEl = document.getElementById('msg-input');
  const liveDraft = msgEl ? msgEl.value : '';
  setBusy(true);
  try {
    await api(`/api/sessions/${activeSession.id}/turns/${turn.sequence}/variant`, 'POST', {
      revision: activeSession.revision,
      variantIndex: nextIdx,
    });
    setBusy(false);
    await chooseSession(activeSession.id);
    if (liveDraft && msgEl && !msgEl.value) {
      msgEl.value = liveDraft;
      saveMsgDraft();
    }
  } catch (error) {
    setBusy(false);
    addMsg('error', `Switch variant failed: ${error.message}`);
  }
}

async function copyTextToClipboard(text) {
  const str = String(text ?? '');
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(str); return true; } catch {}
  }
  const ta = document.createElement('textarea');
  ta.value = str;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  return ok;
}

function addTurnTools(turn, phase) {
  const bar = document.createElement('div'); bar.className = 'turn-tools';
  bar.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px';
  const available = p => savedCheckpoints.some(c => c.sequence === turn.sequence && c.phase === p);
  const copyText = phase === 'after' ? turn.narrative : turn.userAction;
  if (copyText) {
    const cpBtn = document.createElement('button');
    cpBtn.type = 'button'; cpBtn.className = 'btn';
    cpBtn.textContent = '📋';
    cpBtn.style.cssText = 'width:36px;height:32px;padding:0;flex:none;font-size:15px;line-height:1';
    cpBtn.title = phase === 'after' ? 'Copy full AI reply' : 'Copy full player message';
    cpBtn.setAttribute('aria-label', cpBtn.title);
    cpBtn.dataset.keepEnabled = 'true';
    cpBtn.onclick = async () => {
      const ok = await copyTextToClipboard(copyText);
      cpBtn.textContent = ok ? '✓' : '!';
      setTimeout(() => { cpBtn.textContent = '📋'; }, 1400);
    };
    bar.append(cpBtn);
  }
  const button = (symbol, label, operation, enabled, disabledReason) => {
    const el = document.createElement('button'); el.className = 'btn'; el.textContent = symbol;
    el.style.cssText = 'width:36px;height:32px;padding:0;flex:none;font-size:18px;line-height:1';
    el.title = enabled ? label : (disabledReason || `${label}: no saved state at this point`);
    el.setAttribute('aria-label', label); el.dataset.unavailable = String(!enabled); el.disabled = !enabled || busy;
    el.onclick = () => showHistoryAction(turn, phase, operation); bar.append(el);
  };
  const isLatest = turn === savedTurns[savedTurns.length - 1];
  button('\u2442', phase === 'after' ? 'Fork after this reply' : 'Fork at this player message (keeps message in composer)', 'fork', available(phase));
  const editBtn = document.createElement('button');
  editBtn.type = 'button'; editBtn.className = 'btn'; editBtn.textContent = '\u270e';
  editBtn.style.cssText = 'width:36px;height:32px;padding:0;flex:none;font-size:16px;line-height:1';
  editBtn.title = phase === 'after' ? 'Edit AI reply in-place' : 'Edit player message';
  editBtn.setAttribute('aria-label', editBtn.title);
  editBtn.disabled = busy;
  editBtn.onclick = () => showEditTurnModal(turn, phase);
  bar.append(editBtn);
  if (turn.sequence === 0 && phase === 'after') {
    button('\u21bb', 'Regenerate opening narrative (keeps bootstrapped world)', 'regenerate', isLatest && available('after'),
      !isLatest ? 'Fork this turn first to regenerate it as the latest message' : undefined);
  }
  if (turn.sequence > 0) {
    if (phase === 'before' && isLatest && available('before')) {
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = !turn.narrative ? 'btn btn-accent' : 'btn';
      genBtn.textContent = !turn.narrative ? '\u25b6 Generate AI Reply' : '\u25b6';
      genBtn.style.cssText = !turn.narrative
        ? 'height:32px;padding:0 12px;flex:none;font-size:12px;font-weight:600;line-height:1'
        : 'width:36px;height:32px;padding:0;flex:none;font-size:14px;line-height:1';
      genBtn.title = !turn.narrative ? 'Generate AI reply for this user message' : 'Generate a new AI reply from this user message';
      genBtn.setAttribute('aria-label', genBtn.title);
      genBtn.disabled = busy;
      genBtn.onclick = () => generateReplyFromUserTurn(turn);
      bar.append(genBtn);
    }
    if (phase === 'after') {
      button('\u21bb', 'Regenerate reply', 'regenerate', isLatest && available('before'),
        !isLatest ? 'Fork this turn first to regenerate it as the latest message' : undefined);
    }
    if (phase === 'after' && isLatest && available('before')) {
      const stBtn = document.createElement('button');
      stBtn.type = 'button'; stBtn.className = 'btn';
      stBtn.textContent = '\u21bb State';
      stBtn.style.cssText = 'height:32px;padding:0 10px;flex:none;font-size:12px;line-height:1';
      stBtn.title = 'Reroll only Stage 2 (update-framework) without regenerating the narrative reply';
      stBtn.disabled = busy;
      stBtn.onclick = () => retryTurnState(turn.sequence);
      bar.append(stBtn);
    }
    button('\u00d7', phase === 'after' ? 'Delete reply and later turns' : 'Delete action and later turns', phase === 'after' ? 'delete-reply' : 'delete-user', available('before'));
  }
  if (phase === 'after' && isLatest && Array.isArray(turn.variants) && turn.variants.length > 1) {
    const total = turn.variants.length;
    const activeIdx = typeof turn.activeVariant === 'number' ? turn.activeVariant : total - 1;
    const activeVar = turn.variants[activeIdx];
    const sw = document.createElement('div');
    sw.className = 'variant-switcher';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button'; prevBtn.className = 'btn'; prevBtn.textContent = '◀';
    prevBtn.title = 'Previous reroll variant';
    prevBtn.disabled = busy || activeIdx <= 0;
    prevBtn.onclick = () => switchTurnVariant(turn, activeIdx - 1);
    const lbl = document.createElement('span');
    lbl.className = 'variant-label';
    lbl.innerHTML = `${activeIdx + 1} / ${total}${activeVar?.warnings?.length ? '<span class="variant-warn-dot" title="CoT / signature warning on this variant">⚠</span>' : ''}`;
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button'; nextBtn.className = 'btn'; nextBtn.textContent = '▶';
    nextBtn.title = 'Next reroll variant';
    nextBtn.disabled = busy || activeIdx >= total - 1;
    nextBtn.onclick = () => switchTurnVariant(turn, activeIdx + 1);
    sw.append(prevBtn, lbl, nextBtn);
    bar.append(sw);
  }
  document.getElementById('game-area').lastElementChild.append(bar);
}

function computeNextBranchName(baseName) {
  const root = String(baseName || 'Session')
    .replace(/(?:\s*(?:\(branch(?:\s+\d+)?\)|[—–-]\s*branch\s+\d+))+$/i, '')
    .trim() || 'Session';
  const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}\\s*[—–-]\\s*branch\\s+(\\d+)$`, 'i');
  const sel = document.getElementById('session-select');
  const existing = sel ? [...sel.options].map(o => o.textContent || '') : [];
  let max = 0;
  for (const name of existing) {
    const m = name.trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${root} — Branch ${max + 1}`;
}

function showEditTurnModal(turn, phase) {
  if (busy || !activeSession) return;
  const sourceId = activeSession.id, revision = activeSession.revision;
  const isAi = phase === 'after';
  const root = editorModal(isAi ? `Edit AI Reply (Turn #${turn.sequence})` : `Edit Player Message (Turn #${turn.sequence})`);
  const actions = document.getElementById('control-actions');
  const notice = document.createElement('p');
  notice.textContent = isAi
    ? 'Edit this AI message in-place. Later turns and world state stay untouched.'
    : 'Edit this player message in-place (keeps later turns), or choose Save & Regenerate to reroll from here.';
  root.append(notice);
  const ta = document.createElement('textarea');
  ta.rows = isAi ? 12 : 6;
  ta.value = isAi ? (turn.narrative || '') : (turn.userAction || '');
  ta.maxLength = 500000;
  root.append(field(isAi ? 'AI Reply' : 'Player Message', ta));

  actions.append(command('Save Edit', async () => {
    if (busy) return;
    const text = ta.value.trim();
    if (!text) throw new Error('Message cannot be empty');
    const body = { revision, ...(isAi ? { narrative: text } : { userAction: text }) };
    const updated = await api(`/api/sessions/${sourceId}/turns/${turn.sequence}`, 'PUT', body);
    if (updated?.session) activeSession = updated.session;
    if (updated?.turn) {
      const idx = savedTurns.findIndex(t => t.sequence === turn.sequence);
      if (idx >= 0) savedTurns[idx] = updated.turn;
    }
    closeModal();
    renderSavedChat();
    await chooseSession(sourceId);
    if (typeof showToast === 'function') showToast('Message updated ✓', 'success');
  }));

  const isLatestTurn = turn === savedTurns[savedTurns.length - 1];
  if (!isAi && isLatestTurn && turn.sequence > 0 && savedCheckpoints.some(c => c.sequence === turn.sequence && c.phase === 'before')) {
    actions.append(command('Save & Regenerate', async () => {
      if (busy) return;
      const text = ta.value.trim();
      if (!text) throw new Error('Message cannot be empty');
      closeModal();
      setBusy(true);
      activeAbortController = new AbortController();
      try {
        let rev = revision;
        if (text !== (turn.userAction || '').trim()) {
          const edited = await api(`/api/sessions/${sourceId}/turns/${turn.sequence}`, 'PUT', { revision: rev, userAction: text });
          if (edited?.session) { activeSession = edited.session; rev = edited.session.revision; }
          if (edited?.turn) {
            const idx = savedTurns.findIndex(t => t.sequence === turn.sequence);
            if (idx >= 0) savedTurns[idx] = edited.turn;
            renderSavedChat();
          }
        }
        const session = await api(`/api/sessions/${sourceId}/history`, 'POST', {
          revision: rev, sequence: turn.sequence, operation: 'regenerate', phase: 'before', userAction: text,
        }, { signal: activeAbortController.signal });
        const warnings = Array.isArray(session.warnings) ? session.warnings : [];
        activeAbortController = null;
        setBusy(false);
        await refreshSessions(session.id);
        if (warnings.length) showPipelineWarnings(warnings);
        if (typeof notifyReplyFinished === 'function') notifyReplyFinished('Reply regenerated ✓', 'success');
      } catch (error) {
        activeAbortController = null;
        setBusy(false);
        if (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '')) {
          addMsg('system', 'Regenerate stopped by user.');
        } else {
          addMsg('error', `Regenerate failed: ${error.message}`);
        }
      }
    }));
  }
}

function showHistoryAction(turn, phase, operation) {
  if (busy) return;
  const freshTurn = savedTurns.find(t => t.sequence === turn.sequence) || turn;
  const sourceId = activeSession.id, revision = activeSession.revision;
  const isOpeningRegen = freshTurn.sequence === 0 && operation === 'regenerate';
  const root = editorModal(operation === 'fork' ? 'Fork Chat' : isOpeningRegen ? 'Regenerate Opening' : operation === 'regenerate' ? 'Regenerate Turn' : 'Delete Turn');
  const actions = document.getElementById('control-actions');
  const notice = document.createElement('p');
  notice.textContent = operation === 'fork'
    ? (phase === 'before'
        ? `Create a new branch at player message (turn ${freshTurn.sequence}). Your message will be placed in the composer ready to edit or send. This chat stays unchanged.`
        : `Create a separate branch after turn ${freshTurn.sequence}. This chat stays unchanged.`)
    : isOpeningRegen ? 'Regenerate only the opening narrative using the existing bootstrapped world (no re-bootstrap). Previous openings are kept as swipeable variants; any later turns will be discarded.'
    : operation === 'regenerate' ? `Replace turn ${freshTurn.sequence} and discard all later turns. State and memories return to before this action. Nothing changes if generation fails.`
    : `Remove ${phase === 'after' ? 'this AI reply' : 'this user message and AI reply'} and all later turns, restoring the earlier state and memories.${phase === 'after' ? ' Your user message stays in the chat so you can edit it or generate a new AI reply.' : ''}`;
  root.append(notice);
  let value;
  if (operation === 'fork') {
    value = document.createElement('input'); value.value = computeNextBranchName(activeSession.name); value.maxLength = 300;
    root.append(field('Branch name', value));
  } else if (operation === 'regenerate' && !isOpeningRegen) {
    value = document.createElement('textarea'); value.value = freshTurn.userAction; value.maxLength = 500000;
    root.append(field('User action', value));
  }
  actions.append(command(operation === 'fork' ? 'Create branch' : operation === 'regenerate' ? 'Regenerate' : 'Delete', async () => {
    if (busy) return;
    if (value && !value.value.trim()) throw new Error('Enter a value');
    const submittedValue = value ? value.value.trim() : undefined;
    closeModal();
    setBusy(true);
    activeAbortController = new AbortController();
    try {
      let rev = revision;
      if (operation === 'regenerate' && !isOpeningRegen && submittedValue !== undefined && submittedValue !== (freshTurn.userAction || '').trim()) {
        const edited = await api(`/api/sessions/${sourceId}/turns/${freshTurn.sequence}`, 'PUT', { revision: rev, userAction: submittedValue });
        if (edited?.session) { activeSession = edited.session; rev = edited.session.revision; }
        if (edited?.turn) {
          const idx = savedTurns.findIndex(t => t.sequence === freshTurn.sequence);
          if (idx >= 0) savedTurns[idx] = edited.turn;
          renderSavedChat();
        }
      }
      const session = await api(`/api/sessions/${sourceId}/history`, 'POST', { revision: rev, sequence: freshTurn.sequence, operation, phase,
        ...(operation === 'fork' ? { name: submittedValue } : (operation === 'regenerate' && submittedValue !== undefined) ? { userAction: submittedValue } : {}) }, { signal: activeAbortController.signal });
      const warnings = Array.isArray(session.warnings) ? session.warnings : [];
      activeAbortController = null;
      setBusy(false);
      await refreshSessions(session.id);
      if (warnings.length) showPipelineWarnings(warnings);
      if (operation === 'regenerate' && typeof notifyReplyFinished === 'function') {
        notifyReplyFinished(isOpeningRegen ? 'Opening regenerated ✓' : 'Reply regenerated ✓', 'success');
      } else if (operation === 'fork' && typeof showToast === 'function') {
        showToast(`Created branch: ${session.name}`, 'success');
      }
    } catch (error) {
      activeAbortController = null;
      setBusy(false);
      if (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '')) {
        addMsg('system', `${operation} stopped by user.`);
      } else {
        addMsg('error', `${operation} failed: ${error.message}`);
      }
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
  const customMap = new Map(customList.map(c => [c.key.toLowerCase(), c]));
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
    const customDef = customMap.get(lk);
    if (customDef) {
      if (customDef.hidden) continue;
      if (customDef.scope === 'npc') continue;
      const sec = customDef.section || 'main';
      if (sec === 'factions' || sec === 'other') continue;
      if (sec === 'h-state' && !inSex) continue;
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
  if (typeof stats.money === 'number' && !customMap.get('money')?.hidden) {
    const moneyLabel = customMap.get('money')?.label || statCfg.currency?.name || 'Wealth';
    const moneyVal = currencySym ? `${currencySym}${stats.money.toLocaleString()}` : stats.money.toLocaleString();
    scalarPills.push({ label: moneyLabel, value: moneyVal });
  }
  for (const def of customList) {
    if (def.hidden || def.kind !== 'value' || def.scope === 'npc' || def.key === 'money') continue;
    const sec = def.section || 'main';
    if (sec === 'factions' || sec === 'other') continue;
    if (sec === 'h-state' && !inSex) continue;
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
        <div style="display:flex;align-items:center;gap:6px;min-width:0">${p.avatar ? `<img id="hud-player-avatar" class="avatar-thumb img-clickable" src="${esc(p.avatar)}" alt="${esc(p.name)}" title="Click to view full size &amp; download">` : ''}<strong${p.dialogueColor ? ` style="color:${esc(p.dialogueColor)}"` : ''}>${esc(p.name)}</strong><span class="hud-mode-badge">${isNormalMode ? 'Normal' : 'RPG-Lite'}</span></div>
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
  const hudAv = document.getElementById('hud-player-avatar');
  if (hudAv && p.avatar) {
    hudAv.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (typeof openImageLightbox === 'function') openImageLightbox(p.avatar, p.name);
    });
  }

  // Current Location & Environment (replaces full list of all locations)
  const curLoc = s.locations.find(l => l.id === s.scene.locationId);
  const locMap = new Map(s.locations.map(l => [l.id, l.name]));
  const exits = (curLoc?.connections || []).map(id => locMap.get(id) || id);
  const curLocIdLower = String(curLoc?.id || s.scene.locationId || '').toLowerCase();
  const curLocNameLower = String(curLoc?.name || '').toLowerCase();
  const locItems = curLoc?.items || [];
  const storedClothesHere = [s.player, ...(s.characters || [])].flatMap(actor =>
    (actor.wardrobe || [])
      .filter(g => {
        if (g.status !== 'stored') return false;
        const gl = String(g.location || '').trim().toLowerCase();
        return gl && ((curLocIdLower && (gl === curLocIdLower || gl.includes(curLocIdLower))) || (curLocNameLower && (gl === curLocNameLower || gl.includes(curLocNameLower))));
      })
      .map(g => `${g.name}${actor.id !== 'player' ? ` (${actor.name})` : ''}`)
  );
  document.getElementById('loc-list').innerHTML = `
    <div class="hud-card">
      <div class="location-row current" style="padding:0;font-weight:600">${esc(curLoc?.name || s.scene.locationId)}</div>
      ${(s.scene.time || s.scene.weather) ? `<div class="hud-meta">${esc([s.scene.time, s.scene.weather].filter(Boolean).join(' · '))}</div>` : ''}
      ${curLoc?.description ? `<div class="hud-meta">${esc(curLoc.description)}</div>` : ''}
      ${locItems.length ? `<div class="hud-meta"><strong>Items here:</strong> ${locItems.map(it => esc(it.name + (it.quantity > 1 ? ` x${it.quantity}` : ''))).join(', ')}</div>` : ''}
      ${storedClothesHere.length ? `<div class="hud-meta"><strong>Stored clothes:</strong> ${storedClothesHere.map(c => esc(c)).join(', ')}</div>` : ''}
      ${exits.length ? `<div class="hud-tags">${exits.map(ex => `<span class="hud-tag">→ ${esc(ex)}</span>`).join('')}</div>` : ''}
    </div>
    ${s.locations.length > 1 ? `<details style="margin:4px 0"><summary style="font-size:11px;color:var(--dim)">All locations (${s.locations.length})</summary>${s.locations.map(l => `<div class="location-row${s.scene.locationId === l.id ? ' current' : ''}">${esc(l.name)}${(l.items?.length) ? ` <span style="opacity:.65;font-size:10px">(${l.items.length} item${l.items.length === 1 ? '' : 's'})</span>` : ''}</div>`).join('')}</details>` : ''}`;

  const list = document.getElementById('char-list'); list.replaceChildren();
  for (const character of [s.player, ...s.characters]) {
    const button = document.createElement('button'); button.className = 'btn character-row';
    button.style.cssText = 'display:flex;align-items:center;gap:6px;text-align:left';
    const present = character.id === 'player' || s.scene.characterIds.includes(character.id);
    if (character.avatar) {
      const av = document.createElement('img'); av.className = 'avatar-thumb img-clickable'; av.src = character.avatar; av.alt = character.name;
      av.title = 'Click to view full size & download';
      av.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (typeof openImageLightbox === 'function') openImageLightbox(character.avatar, character.name);
      });
      button.append(av);
    }
    if (character.dialogueColor) {
      const dot = document.createElement('span'); dot.className = 'char-color-dot'; dot.style.background = character.dialogueColor;
      button.append(dot);
    }
    const lbl = document.createElement('span');
    lbl.textContent = `${character.name}${present ? ' · Present' : ''}`;
    button.append(lbl);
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
  const activeEv = (s.events || []).filter(e => e.status === 'active' || e.status === 'pending');
  const archivedEv = (s.events || []).filter(e => e.status === 'completed' || e.status === 'cancelled');
  document.getElementById('events-list').innerHTML = activeEv.map(e =>
    `<details><summary>${esc(e.name)} (${esc(e.status)})</summary><p>${esc(e.description)}</p></details>`).join('')
    + (archivedEv.length ? `<details style="margin-top:4px"><summary style="color:var(--dim)">Completed log (${archivedEv.length})</summary>${archivedEv.map(e => `<div style="font-size:11px;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.05)"><strong>${esc(e.name)}</strong>${typeof e.completedTurn === 'number' ? ` <span style="color:var(--dim)">(#${e.completedTurn})</span>` : ''}<div style="color:var(--dim)">${esc(e.description)}</div></div>`).join('')}</details>` : '');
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

let tuneStatsList = [];

const STAT_SECTION_LABELS = { main: 'Main HUD', 'h-state': 'H-State', factions: 'Factions', other: 'Other' };

function renderTuneCustomStats() {
  const host = document.getElementById('tune-custom-stats-list');
  if (!host) return;
  if (!tuneStatsList.length) {
    host.innerHTML = '<div style="font-size:11px;color:var(--dim)">No custom stats configured yet. Add one below or ask Celine to propose trackers for this world.</div>';
    return;
  }
  host.innerHTML = tuneStatsList.map((s, idx) => {
    const isBase = BUILTIN_STAT_KEYS.has((s.key || '').toLowerCase());
    const sec = s.section || 'main';
    const secBadge = sec !== 'main' ? ` <span class="hud-mode-badge">${esc(STAT_SECTION_LABELS[sec] || sec)}</span>` : '';
    return `
    <div class="custom-stat-pill">
      <span><strong>${esc(s.label)}</strong> <code>${esc(s.key)}</code>${isBase ? ' <span class="hud-mode-badge">Base</span>' : ''}${secBadge}${s.hidden ? ' <span class="hud-mode-badge" style="color:var(--red)">Hidden</span>' : ''} · ${esc(s.kind)}${s.kind === 'bar' ? ` (${s.min ?? 0}..${s.max ?? 100})` : ''}${s.unit ? ' ' + esc(s.unit) : ''} · ${esc(s.scope || 'all')}</span>
      <span style="display:flex;gap:4px">
        <button type="button" class="btn btn-sm" style="padding:1px 6px" title="Toggle hidden" onclick="tuneStatsList[${idx}].hidden=!tuneStatsList[${idx}].hidden;renderTuneCustomStats()">${s.hidden ? 'Show' : 'Hide'}</button>
        <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="tuneStatsList.splice(${idx},1);renderTuneCustomStats()">&times;</button>
      </span>
    </div>`;
  }).join('');
}

function prefillBaseStatOverride(key, defaultLabel, color) {
  const existing = tuneStatsList.find(s => s.key.toLowerCase() === key.toLowerCase());
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('tune-cs-key', key);
  setVal('tune-cs-label', existing?.label || defaultLabel);
  setVal('tune-cs-kind', existing?.kind || 'bar');
  setVal('tune-cs-max', String(existing?.max ?? 100));
  setVal('tune-cs-unit', existing?.unit || '');
  setVal('tune-cs-scope', existing?.scope || 'all');
  setVal('tune-cs-section', existing?.section || 'main');
  setVal('tune-cs-color', existing?.color || color || 'blue');
  document.getElementById('tune-cs-label')?.focus();
}

function addTuneCustomStat() {
  const rawLabel = (document.getElementById('tune-cs-label')?.value || '').trim();
  const rawKey = (document.getElementById('tune-cs-key')?.value || '').trim();
  const kind = document.getElementById('tune-cs-kind')?.value || 'bar';
  const maxVal = Number(document.getElementById('tune-cs-max')?.value || 100);
  const unit = (document.getElementById('tune-cs-unit')?.value || '').trim();
  const scope = document.getElementById('tune-cs-scope')?.value || 'all';
  const section = document.getElementById('tune-cs-section')?.value || 'main';
  const color = document.getElementById('tune-cs-color')?.value || 'blue';
  if (!rawLabel && !rawKey) return;
  const key = (rawKey || rawLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '') || 'custom_stat').slice(0, 60);
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key)) return;
  const err = document.getElementById('tune-stats-error');
  if (err) err.textContent = '';
  const existing = tuneStatsList.findIndex(s => s.key.toLowerCase() === key.toLowerCase());
  const prevHidden = existing >= 0 ? Boolean(tuneStatsList[existing].hidden) : false;
  const def = { key, label: rawLabel || key, kind, min: 0, ...(kind === 'bar' ? { max: Number.isFinite(maxVal) && maxVal > 0 ? maxVal : 100 } : {}), defaultValue: 0, unit, color, scope, section, showWhenZero: true, hidden: prevHidden };
  if (existing >= 0) tuneStatsList[existing] = def;
  else tuneStatsList.push(def);
  ['tune-cs-label', 'tune-cs-key', 'tune-cs-unit'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  renderTuneCustomStats();
}

let pendingCelineCommandPatch = null;
let lastCelineCommandText = '';

function switchCelineModalTab(tab) {
  const isLog = tab === 'log';
  const pConsole = document.getElementById('celine-pane-console');
  const pLog = document.getElementById('celine-pane-log');
  const bConsole = document.getElementById('celine-tab-console');
  const bLog = document.getElementById('celine-tab-log');
  if (pConsole) pConsole.style.display = isLog ? 'none' : '';
  if (pLog) pLog.style.display = isLog ? '' : 'none';
  if (bConsole) bConsole.className = 'btn btn-sm' + (isLog ? '' : ' btn-accent');
  if (bLog) bLog.className = 'btn btn-sm' + (isLog ? ' btn-accent' : '');
}

function renderCelineLogList() {
  const host = document.getElementById('celine-log-list');
  if (!host || !activeSession) return;
  const entries = [...(activeSession.celineLog || [])].reverse();
  if (!entries.length) {
    host.innerHTML = '<p style="font-size:12px;color:var(--dim);margin:8px 0">No Celine admin changes logged in this session yet. Whenever you apply a Celine Live Admin Command, the command, summary, and exact patch will be recorded here.</p>';
    return;
  }
  host.innerHTML = entries.map((e, i) => `
    <div style="margin-bottom:10px;padding:10px;background:var(--surface2);border:1px solid var(--border);border-radius:6px;font-size:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
        <strong>#${entries.length - i} · ${esc(e.ts ? new Date(e.ts).toLocaleString() : '')}</strong>
      </div>
      ${e.command ? `<div style="margin-bottom:6px;color:var(--dim)"><strong>Command:</strong> <span style="white-space:pre-wrap;color:var(--text)">${esc(e.command)}</span></div>` : ''}
      <div style="white-space:pre-wrap;margin-bottom:6px">${esc(e.summary || 'Applied Celine admin command')}</div>
      ${e.patch ? `<details><summary style="cursor:pointer;font-size:11px;color:var(--dim)">Inspect JSON patch</summary><pre style="white-space:pre-wrap;font-size:11px;margin:6px 0 0;max-height:30vh;overflow:auto">${esc(JSON.stringify(e.patch, null, 2))}</pre></details>` : ''}
    </div>
  `).join('');
}

function showTuneStatsModal(initialTab = 'console') {
  if (!activeSession || busy) return;
  const sc = activeSession.statConfig || { mode: 'rpg-lite', customStats: [] };
  tuneStatsList = JSON.parse(JSON.stringify(sc.customStats || []));
  pendingCelineCommandPatch = null;
  const logCount = (activeSession.celineLog || []).length;
  document.getElementById('modal-container').innerHTML = `
    <div class="modal-bg" onclick="if(event.target===this)closeModal()">
      <div class="modal wide">
        <div class="modal-header">
          <h2>Celine Console &amp; Stat Tuner — ${esc(activeSession.name)}</h2>
          <button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button>
        </div>
        <div style="display:flex;gap:6px;margin:0 0 12px;border-bottom:1px solid var(--border);padding-bottom:8px">
          <button type="button" id="celine-tab-console" class="btn btn-sm btn-accent" onclick="switchCelineModalTab('console')">Console &amp; Stats</button>
          <button type="button" id="celine-tab-log" class="btn btn-sm" onclick="switchCelineModalTab('log')">Celine Log (${logCount})</button>
        </div>
        <div id="celine-pane-log" style="display:none;max-height:62vh;overflow-y:auto">
          <div id="celine-log-list"></div>
          <div class="btn-row"><button type="button" class="btn" onclick="closeModal()">Close</button></div>
        </div>
        <div id="celine-pane-console">
        <div style="margin:0 0 12px;padding:10px;background:var(--surface2);border:1px solid var(--accent);border-radius:6px">
          <div style="font-size:13px;font-weight:600;margin-bottom:4px">Celine Live Admin Command (affects RP, stats, relationships, scene, lore, director notes)</div>
          <label style="margin:0 0 6px">Give Celine a direct command to modify the active RP
            <textarea id="celine-cmd-input" rows="3" placeholder="e.g. Give player +5000 yen, add a Sanity bar, update Mai's mood to flustered and raise closeness +10, move everyone to the shrine, or set director notes..."></textarea>
          </label>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">
            <button type="button" id="celine-cmd-run-btn" class="btn btn-sm btn-accent" onclick="runCelineLiveCommand()">Run Celine Command</button>
            <button type="button" id="celine-cmd-apply-btn" class="btn btn-sm btn-accent" style="display:none" onclick="applyCelineLiveCommand()">Apply Proposed Changes</button>
            <span style="font-size:11px;color:var(--dim)">Previews exact state changes first; nothing mutates until you click Apply.</span>
          </div>
          <div id="celine-cmd-error" role="alert" style="color:var(--red);font-size:12px;margin-top:6px"></div>
          <div id="celine-cmd-preview" style="display:none;margin-top:8px;padding:10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;font-size:12px;line-height:1.5;max-height:38vh;overflow-y:auto;-webkit-overflow-scrolling:touch"></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 100px;gap:8px;margin-bottom:8px">
          <label>Simulation Mode
            <select id="tune-mode">
              <option value="rpg-lite"${sc.mode !== 'normal' ? ' selected' : ''}>RPG-Lite (HP/Mana/Stamina + H-RPG)</option>
              <option value="normal"${sc.mode === 'normal' ? ' selected' : ''}>Normal (Grounded — Energy/Stress/Wealth)</option>
            </select>
          </label>
          <label>Currency Name<input id="tune-curr-name" value="${esc(sc.currency?.name || '')}" placeholder="e.g. Yen, Credits, Gold"></label>
          <label>Symbol<input id="tune-curr-sym" value="${esc(sc.currency?.symbol || '')}" placeholder="¥ / $"></label>
        </div>
        <div style="margin-bottom:8px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <span style="font-size:12px;font-weight:600">Custom Stats &amp; Base-Stat Overrides</span>
            <span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;font-size:11px;color:var(--dim)">
              Override base:
              <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="prefillBaseStatOverride('health','Health','red')">HP</button>
              <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="prefillBaseStatOverride('mana','Mana','blue')">Mana</button>
              <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="prefillBaseStatOverride('stamina','Stamina','green')">Stamina</button>
              <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="prefillBaseStatOverride('energy','Energy','cyan')">Energy</button>
              <button type="button" class="btn btn-sm" style="padding:1px 6px" onclick="prefillBaseStatOverride('stress','Stress','orange')">Stress</button>
            </span>
          </div>
          <div id="tune-custom-stats-list" style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px"></div>
          <div class="custom-stat-add" style="display:grid;grid-template-columns:1.2fr 1fr 74px 66px 64px 72px 86px 76px auto;gap:5px;align-items:center">
            <input id="tune-cs-label" placeholder="Label (e.g. Sanity)">
            <input id="tune-cs-key" placeholder="key (optional)">
            <select id="tune-cs-kind"><option value="bar">Bar</option><option value="value">Value</option></select>
            <input id="tune-cs-max" type="number" value="100" title="Max value for bar">
            <input id="tune-cs-unit" placeholder="unit">
            <select id="tune-cs-scope"><option value="all">All</option><option value="player">Player</option><option value="npc">NPCs</option></select>
            <select id="tune-cs-section" title="Where to show this stat"><option value="main">Main HUD</option><option value="h-state">H-State</option><option value="factions">Factions</option><option value="other">Other</option></select>
            <select id="tune-cs-color"><option value="blue">Blue</option><option value="green">Green</option><option value="purple">Purple</option><option value="pink">Pink</option><option value="orange">Orange</option><option value="red">Red</option><option value="cyan">Cyan</option></select>
            <button type="button" class="btn btn-sm" onclick="addTuneCustomStat()">+ Add</button>
          </div>
        </div>
        <div style="margin:10px 0;padding:10px;background:var(--surface2);border:1px solid var(--border);border-radius:6px">
          <label style="margin:0 0 6px">Ask Celine to propose or modify stats for this live session (optional instructions)
            <textarea id="tune-celine-prompt" rows="2" placeholder="e.g. Add a Reputation bar, a Suspicion tracker for NPCs, or switch to grounded Normal mode..."></textarea>
          </label>
          <div style="display:flex;gap:8px;align-items:center;margin-top:6px">
            <button type="button" id="tune-celine-btn" class="btn btn-sm" onclick="verifyTuneStatsWithCeline()">Verify / Propose Stats with Celine</button>
            <span style="font-size:11px;color:var(--dim)">Uses current world, characters, and your notes above.</span>
          </div>
          <div id="celine-verify-box" style="display:none;margin-top:8px;padding:10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;font-size:12px;line-height:1.5;max-height:45vh;overflow-y:auto;-webkit-overflow-scrolling:touch"></div>
        </div>
        <div id="tune-stats-error" role="alert" style="color:var(--red);font-size:12px;min-height:16px"></div>
        <div class="btn-row">
          <button type="button" class="btn" onclick="closeModal()">Cancel</button>
          <button type="button" class="btn-accent" onclick="saveTunedStats()">Apply Stat Changes</button>
        </div>
        </div>
      </div>
    </div>`;
  renderTuneCustomStats();
  renderCelineLogList();
  if (initialTab === 'log') switchCelineModalTab('log');
}

async function runCelineLiveCommand() {
  if (!activeSession) return;
  const inputEl = document.getElementById('celine-cmd-input');
  const command = (inputEl?.value || '').trim();
  const errEl = document.getElementById('celine-cmd-error') || document.getElementById('tune-stats-error');
  const previewEl = document.getElementById('celine-cmd-preview');
  const runBtn = document.getElementById('celine-cmd-run-btn');
  const applyBtn = document.getElementById('celine-cmd-apply-btn');
  errEl.textContent = '';
  if (!command) { errEl.textContent = 'Enter a command for Celine first.'; return; }
  pendingCelineCommandPatch = null;
  lastCelineCommandText = command;
  applyBtn.style.display = 'none';
  runBtn.disabled = true; runBtn.textContent = 'Running Celine...';
  activeAbortController = new AbortController();
  try {
    const res = await api(`/api/sessions/${activeSession.id}/celine-command`, 'POST', { command }, { signal: activeAbortController.signal });
    pendingCelineCommandPatch = res.patch;
    const { summary: _s, ...diffObj } = res.patch || {};
    previewEl.innerHTML = `<div style="font-weight:600;color:var(--green,#69c69d);margin-bottom:6px">Proposed Changes:</div>`
      + `<div style="white-space:pre-wrap;margin-bottom:8px">${esc(res.summary || 'Ready to apply.')}</div>`
      + `<details><summary style="cursor:pointer;font-size:11px;color:var(--dim)">Inspect raw JSON patch</summary><pre style="white-space:pre-wrap;font-size:11px;margin:6px 0 0">${esc(JSON.stringify(diffObj, null, 2))}</pre></details>`;
    previewEl.style.display = 'block';
    applyBtn.style.display = 'inline-block';
  } catch (e) {
    errEl.textContent = e.message;
  } finally {
    activeAbortController = null;
    runBtn.disabled = false; runBtn.textContent = 'Run Celine Command';
  }
}

async function applyCelineLiveCommand() {
  if (!activeSession || !pendingCelineCommandPatch) return;
  const errEl = document.getElementById('celine-cmd-error') || document.getElementById('tune-stats-error');
  const applyBtn = document.getElementById('celine-cmd-apply-btn');
  errEl.textContent = '';
  applyBtn.disabled = true; applyBtn.textContent = 'Applying...';
  try {
    activeSession = await api(`/api/sessions/${activeSession.id}/celine-apply`, 'POST', {
      revision: activeSession.revision,
      patch: pendingCelineCommandPatch,
      command: lastCelineCommandText,
    });
    pendingCelineCommandPatch = null;
    lastCelineCommandText = '';
    closeModal();
    renderSession();
    renderSavedChat();
    if (document.getElementById('tab-systems')?.classList.contains('active')) renderSystems();
    addMsg('system', 'Celine Admin Command applied to live RP state.');
    if (typeof showToast === 'function') showToast('Celine Admin Command applied ✓', 'success');
  } catch (e) {
    errEl.textContent = 'Apply failed: ' + e.message;
    errEl.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    applyBtn.disabled = false; applyBtn.textContent = 'Apply Proposed Changes';
  }
}

async function verifyTuneStatsWithCeline() {
  if (!activeSession) return;
  const btn = document.getElementById('tune-celine-btn');
  const box = document.getElementById('celine-verify-box');
  const errEl = document.getElementById('tune-stats-error');
  errEl.textContent = '';
  const mode = document.getElementById('tune-mode')?.value || 'rpg-lite';
  const note = (document.getElementById('tune-celine-prompt')?.value || '').trim();
  const existingKeys = tuneStatsList.map(s => `${s.label} (${s.key})`).join(', ') || 'none';
  const humanRequest = [
    `[MODIFY / TUNE LIVE SESSION STATS]`,
    `World: ${activeSession.world?.name || activeSession.name}`,
    `Setting: ${activeSession.world?.setting || activeSession.premise || ''}`,
    `Current mode: ${mode}. Existing custom stats: ${existingKeys}.`,
    note ? `User tuning request: ${note}` : 'Propose any fitting additional custom stats, bars, or currency adjustments for this live simulation without duplicating built-in or existing stats.',
  ].join('\n');
  btn.disabled = true;
  btn.textContent = 'Asking Celine...';
  activeAbortController = new AbortController();
  try {
    const res = await api('/api/sessions/verify', 'POST', {
      humanRequest,
      user: activeSession.player?.name || activeSession.user || 'Player',
      userCharacter: activeSession.persona || activeSession.player?.description || '',
      mode,
    }, { signal: activeAbortController.signal });
    const lines = [];
    if (res.understood) lines.push(`<div><strong>Celine:</strong> ${esc(res.understood)}</div>`);
    if (res.recommendedMode && res.recommendedMode !== mode) {
      lines.push(`<div style="margin-top:6px;color:var(--accent)"><strong>Recommended mode:</strong> ${esc(res.recommendedMode)} <button type="button" class="btn btn-sm" style="margin-left:6px" onclick="document.getElementById('tune-mode').value='${esc(res.recommendedMode)}'">Use ${esc(res.recommendedMode)}</button></div>`);
    }
    if (res.currency && (res.currency.name || res.currency.symbol)) {
      lines.push(`<div style="margin-top:6px"><strong>Suggested currency:</strong> ${esc(res.currency.name || '')} ${esc(res.currency.symbol || '')} <button type="button" class="btn btn-sm" style="margin-left:6px" onclick="document.getElementById('tune-curr-name').value=${JSON.stringify(res.currency.name || '')};document.getElementById('tune-curr-sym').value=${JSON.stringify(res.currency.symbol || '')}">Apply</button></div>`);
    }
    const proposed = (Array.isArray(res.proposedStats) ? res.proposedStats : []).filter(p =>
      p && typeof p.key === 'string' && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.key)
    );
    if (proposed.length) {
      window._tuneProposedStats = proposed;
      lines.push(`<div style="margin-top:8px"><strong>Proposed stats &amp; base overrides (click Add to include):</strong></div>`);
      proposed.forEach((p, i) => {
        const isBase = BUILTIN_STAT_KEYS.has(p.key.toLowerCase());
        const sec = ['main', 'h-state', 'factions', 'other'].includes(p.section) ? p.section : 'main';
        const secBadge = sec !== 'main' ? ` <span class="hud-mode-badge">${esc(STAT_SECTION_LABELS[sec] || sec)}</span>` : '';
        lines.push(`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06)"><span><strong>${esc(p.label || p.key)}</strong> <code>${esc(p.key)}</code>${isBase ? ' <span class="hud-mode-badge">Base override</span>' : ''}${secBadge} (${esc(p.kind || 'bar')}${p.reason ? ' — ' + esc(p.reason) : ''})</span><button type="button" class="btn btn-sm" onclick="const s=window._tuneProposedStats[${i}];if(s){const def={key:s.key,label:s.label||s.key,kind:s.kind==='value'?'value':'bar',min:Number(s.min)||0,max:s.kind==='value'?undefined:(Number(s.max)||100),defaultValue:Number(s.defaultValue)||0,unit:s.unit||'',color:s.color||'blue',scope:s.scope||'all',section:['main','h-state','factions','other'].includes(s.section)?s.section:'main',showWhenZero:s.showWhenZero!==false,hidden:Boolean(s.hidden)};const idx=tuneStatsList.findIndex(x=>x.key.toLowerCase()===s.key.toLowerCase());if(idx>=0)tuneStatsList[idx]=def;else tuneStatsList.push(def);renderTuneCustomStats();this.textContent='Added';this.disabled=true;}">+ Add</button></div>`);
      });
    } else {
      lines.push(`<div style="margin-top:6px;color:var(--dim)">No additional custom stats needed beyond built-in and existing trackers.</div>`);
    }
    box.innerHTML = lines.join('');
    box.style.display = 'block';
    box.scrollTop = 0;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    errEl.textContent = error?.name === 'AbortError' ? 'Stopped by user.' : error.message;
  } finally {
    activeAbortController = null;
    btn.disabled = false;
    btn.textContent = 'Verify / Propose Stats with Celine';
  }
}

async function saveTunedStats() {
  if (!activeSession || busy) return;
  const errEl = document.getElementById('tune-stats-error');
  errEl.textContent = '';
  const mode = document.getElementById('tune-mode')?.value || 'rpg-lite';
  const currName = (document.getElementById('tune-curr-name')?.value || '').trim();
  const currSym = (document.getElementById('tune-curr-sym')?.value || '').trim();
  const statConfig = {
    mode,
    ...(currName || currSym ? { currency: { name: currName, symbol: currSym } } : {}),
    customStats: tuneStatsList,
  };
  try {
    activeSession = await api(`/api/sessions/${activeSession.id}/stat-config`, 'PUT', {
      revision: activeSession.revision,
      statConfig,
    });
    closeModal();
    renderSession();
    addMsg('system', `Session stats updated (${mode}, ${tuneStatsList.length} custom tracker${tuneStatsList.length === 1 ? '' : 's'}).`);
  } catch (error) {
    errEl.textContent = error.message;
  }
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

let lastCelineVerifyData = null;

function formatCelineVerifyText(data) {
  if (!data) return '';
  const parts = [];
  if (data.summary) parts.push(data.summary);
  if (Array.isArray(data.warnings) && data.warnings.length) {
    parts.push('Notes:\n' + data.warnings.map(w => `- ${w}`).join('\n'));
  }
  if (Array.isArray(data.questions) && data.questions.length) {
    parts.push('Verification Questions:\n' + data.questions.map((q, i) => `${i + 1}. ${q}`).join('\n'));
  }
  if (data.suggestedParameters) parts.push(`Suggested parameters:\n${data.suggestedParameters}`);
  return parts.join('\n\n');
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
      verifyData: lastCelineVerifyData,
      verifyAnswers: document.getElementById('new-verify-answers')?.value || '',
    };
    localStorage.setItem(NEW_GAME_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

function clearNewGameDraft(resetUi = false) {
  try { localStorage.removeItem(NEW_GAME_DRAFT_KEY); } catch {}
  lastCelineVerifyData = null;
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
    const sec = st.section || 'main';
    const secTag = sec !== 'main' ? ` <span class="hud-mode-badge">${esc(STAT_SECTION_LABELS[sec] || sec)}</span>` : '';
    const meta = st.kind === 'bar'
      ? `bar ${st.min ?? 0}..${st.max ?? 100}${st.unit ? ' ' + st.unit : ''} · ${st.color || 'blue'} · ${st.scope || 'all'}`
      : `value${st.unit ? ' (' + st.unit + ')' : ''} · ${st.scope || 'all'}`;
    return `<div class="custom-stat-item">
      <label>
        <input type="checkbox" ${st.enabled !== false ? 'checked' : ''} onchange="pendingCustomStats[${idx}].enabled=this.checked;saveNewGameDraft()">
        <div>
          <strong>${esc(st.label)}</strong>${secTag} <span style="color:var(--dim)">(${esc(st.key)} · ${esc(meta)})</span>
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
  const sectionEl = document.getElementById('cs-add-section');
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
    section: sectionEl?.value || 'main',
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
  lastCelineVerifyData = draft?.verifyData || null;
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
          <select id="cs-add-section" title="Where to display this stat" style="width:88px;margin:0"><option value="main">Main HUD</option><option value="h-state">H-State</option><option value="factions">Factions</option><option value="other">Other</option></select>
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

function buildBaseRequestFromModal() {
  const mode = document.getElementById('new-mode').value;
  const worldInput = document.getElementById('new-game-input').value.trim();
  const agency = document.getElementById('new-agency')?.value || '';
  const rules = document.getElementById('new-rules').value.trim();
  return [
    mode,
    worldInput,
    agency ? `Agency setting: ${agency}` : '',
    rules ? `Scenario parameters:\n${rules}` : '',
  ].filter(Boolean).join('\n');
}

function buildHumanRequestFromModal() {
  const base = buildBaseRequestFromModal();
  const answers = document.getElementById('new-verify-answers')?.value.trim() || '';
  const verifyText = formatCelineVerifyText(lastCelineVerifyData);
  return [
    base,
    verifyText && answers ? `Celine verification questions:\n${verifyText}` : '',
    answers ? `Admin verification answers:\n${answers}` : '',
  ].filter(Boolean).join('\n\n');
}

const CELINE_INTRO_MESSAGE = `*A slight noise announced the loading of all systems. A soft beeping sounded, and the screen of the huge artificial interface named Celine started up, illuminating the surroundings. The first thing it did was give a brief instruction, announcing its capabilities and basic commands, and the screen lit up:*

<div style="border:1px solid #f4a3c1;background:#42b6f5;padding:8px;border-radius:8px;font-family:sans-serif;">
<b>Celine</b><br/>
<span style="color:#a442f5;">Admin Access Detected. Awaiting input commands</span><br/>
<span style="color:#a442f5;">"Recreate" - Choose the universe you want, and dive into it fully.</span><br/>
<span style="color:#a442f5;">"Create" - Select the desired parameters to create a completely new world following your parameters already. Complete freedom of choice and an unforgettable experience.</span><br/>
<span style="color:#a442f5;">"Modify" - Admin command, in order to fix the plot to the branch of development you want at any time. Ginny will try to make the changes as gently as possible so that you continue to enjoy the experience.</span><br/>
<span style="color:#a442f5;">Please input initial request before additional settings and confirmations appear.</span>
</div>

*After the instruction was read, the screen blinked welcoming, awaiting initial input before requesting additional parameters and confirmations*`;

function buildVerifyHistoryFromModal() {
  const base = buildBaseRequestFromModal();
  const answers = document.getElementById('new-verify-answers')?.value.trim() || '';
  const verifyText = formatCelineVerifyText(lastCelineVerifyData);
  const turns = [{ role: 'assistant', content: CELINE_INTRO_MESSAGE }];
  if (base) turns.push({ role: 'user', content: base });
  if (verifyText) turns.push({ role: 'assistant', content: verifyText });
  if (answers) turns.push({ role: 'user', content: answers });
  return turns;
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
    lastCelineVerifyData = {
      summary: res.summary || '',
      warnings: Array.isArray(res.warnings) ? res.warnings : [],
      questions: Array.isArray(res.questions) ? res.questions : [],
      suggestedParameters: res.suggestedParameters || '',
    };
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
        if (!key || pendingCustomStats.some(s => s.key.toLowerCase() === key.toLowerCase())) continue;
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
          section: ['main', 'h-state', 'factions', 'other'].includes(raw.section) ? raw.section : 'main',
          showWhenZero: raw.showWhenZero !== false,
          hidden: Boolean(raw.hidden),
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
  const verifyHistory = buildVerifyHistoryFromModal();
  const user = document.getElementById('new-user').value.trim();
  const userCharacter = document.getElementById('new-game-char').value.trim();
  const statConfig = readStatConfigFromModal();
  const selectedPersonaId = document.getElementById('new-persona-select')?.value || '';
  const selectedPersona = cachedPersonas.find(p => p.id === selectedPersonaId);
  const playerAvatar = selectedPersona?.avatar || undefined;
  const playerDialogueColor = selectedPersona?.dialogueColor || undefined;
  if (!user) return;
  document.getElementById('startup-error-banner')?.remove();
  closeModal();
  setBusy(true);
  activeAbortController = new AbortController();
  try {
    const session = await api('/api/sessions', 'POST', { humanRequest, verifyHistory, user, userCharacter, statConfig, ...(playerAvatar ? { playerAvatar } : {}), ...(playerDialogueColor ? { playerDialogueColor } : {}) }, { signal: activeAbortController.signal });
    activeAbortController = null;
    clearNewGameDraft(false);
    setBusy(false); await refreshSessions(session.id);
    if (typeof notifyReplyFinished === 'function') notifyReplyFinished('World & opening generated ✓', 'success');
    if (typeof autoGenerateMissingPortraits === 'function' && activeSession) autoGenerateMissingPortraits(activeSession);
  } catch (error) {
    activeAbortController = null;
    setBusy(false);
    const stopped = error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '');
    const banner = document.createElement('div');
    banner.id = 'startup-error-banner';
    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;margin:10px 14px 0;background:rgba(196,69,54,0.14);border:1px solid rgba(196,69,54,0.45);border-radius:6px;color:#fca5a5;font-size:12px';
    const msg = document.createElement('span');
    msg.textContent = stopped
      ? 'World creation stopped by user (your setup draft was saved).'
      : 'World creation failed (your setup draft was saved): ' + error.message;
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
  activeAbortController = new AbortController();
  try {
    const result = await api(`/api/sessions/${activeSession.id}/turns/${sequence}/retry-state`, 'POST', { revision: activeSession.revision }, { signal: activeAbortController.signal });
    activeSession = result.session;
    const idx = savedTurns.findIndex(t => t.sequence === sequence);
    if (idx >= 0) savedTurns[idx] = result.turn;
    if (result.memory) sceneMemories.push(result.memory);
    renderSavedChat(); renderSession();
  } catch (error) {
    const errText = (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || ''))
      ? 'State update stopped by user.'
      : error.message;
    const existingBody = document.querySelector(`.turn-warning-strip[data-state-err-seq="${sequence}"] .state-err-body`);
    if (existingBody) {
      existingBody.textContent = `Retry failed (${new Date().toLocaleTimeString()}): ${errText}`;
    } else {
      addMsg('error', 'Retry State Update failed: ' + errText);
    }
  } finally {
    activeAbortController = null;
    setBusy(false);
  }
}

function showSendError(message, failedAction) {
  const area = document.getElementById('game-area');
  if (!area) return;
  area.querySelectorAll('.send-error-box').forEach(el => el.remove());
  const box = document.createElement('div');
  box.className = 'msg error send-error-box';
  const msgDiv = document.createElement('div');
  msgDiv.textContent = message || 'Request failed';
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px';
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'btn btn-sm btn-accent';
  retryBtn.textContent = 'Retry Send';
  retryBtn.onclick = () => {
    const input = document.getElementById('msg-input');
    if (input && failedAction && !input.value.trim()) input.value = failedAction;
    box.remove();
    sendAction();
  };
  const syncBtn = document.createElement('button');
  syncBtn.type = 'button';
  syncBtn.className = 'btn btn-sm';
  syncBtn.title = 'Reload saved turns from server in case the reply finished after disconnect';
  syncBtn.textContent = 'Sync Chat';
  syncBtn.onclick = () => {
    box.remove();
    if (activeSession?.id) chooseSession(activeSession.id);
  };
  const consoleBtn = document.createElement('button');
  consoleBtn.type = 'button';
  consoleBtn.className = 'btn btn-sm';
  consoleBtn.textContent = 'View Console';
  consoleBtn.onclick = () => switchTab('console');
  actions.append(retryBtn, syncBtn, consoleBtn);
  box.append(msgDiv, actions);
  area.append(box);
  area.scrollTop = area.scrollHeight;
}

async function sendAction() {
  const input = document.getElementById('msg-input'); const action = input.value.trim();
  if (!action || busy || !activeSession) return;
  const area = document.getElementById('game-area');
  if (area) area.querySelectorAll('.send-error-box').forEach(el => el.remove());
  const replyPreset = presets['generate-reply'];
  const shouldStream = replyPreset?.stream !== undefined
    ? replyPreset.stream
    : ((serverConfig?.pipelineOptions?.streamReplies ?? livePipelineOptions.streamReplies) !== false);
  setBusy(true);
  activeAbortController = new AbortController();
  if (!shouldStream) {
    try {
      const result = await api(`/api/sessions/${activeSession.id}/turns`, 'POST', { userAction: action, revision: activeSession.revision }, { signal: activeAbortController.signal });
      activeSession = result.session; savedTurns.push(result.turn);
      if (chatVisibleTurns > 0) chatVisibleTurns++;
      if (result.memory) sceneMemories.push(result.memory);
      savedCheckpoints.push({ sequence: result.turn.sequence, phase: 'before' }, { sequence: result.turn.sequence, phase: 'after' });
      input.value = ''; autoResizeMsgInput(); clearMsgDraft(activeSession.id); renderSavedChat(); renderSession();
      if (result.warnings?.length) showPipelineWarnings(result.warnings);
      if (typeof notifyReplyFinished === 'function') notifyReplyFinished('Reply finished generating ✓', 'success');
    } catch (error) {
      if (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '')) addMsg('system', 'Generation stopped by user.');
      else showSendError(error.message, action);
    }
    finally { activeAbortController = null; setBusy(false); }
    return;
  }

  // Live SSE streaming mode: prose streams immediately with <thinking> hidden in collapsible drawer
  const nextNum = getNextMessageNumber();
  const sentAt = new Date().toISOString();
  addMsg('player', action, nextNum, sentAt);
  const optimisticPlayer = area.lastElementChild;
  const streamBox = document.createElement('div');
  streamBox.className = 'msg narrator';
  const streamTs = typeof formatMsgTimestamp === 'function' ? formatMsgTimestamp(sentAt) : null;
  const streamTimeTag = streamTs ? `<span class="msg-time" title="${esc(streamTs.full)}">${esc(streamTs.short)}</span>` : '';
  streamBox.innerHTML = `<div class="label nl"><span>Narrator</span><span class="msg-meta">${streamTimeTag}<span class="msg-num">#${nextNum + 1}</span></span></div>`;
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
  let receivedDone = false;
  try {
    const resp = await fetch(`/api/sessions/${activeSession.id}/turns/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userAction: action, revision: activeSession.revision }),
      signal: activeAbortController.signal,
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
          receivedDone = true;
          const prevCharIds = new Set((activeSession?.characters || []).map(c => c.id));
          activeSession = payload.session;
          savedTurns.push(payload.turn);
          if (chatVisibleTurns > 0) chatVisibleTurns++;
          if (payload.memory) sceneMemories.push(payload.memory);
          savedCheckpoints.push({ sequence: payload.turn.sequence, phase: 'before' }, { sequence: payload.turn.sequence, phase: 'after' });
          input.value = '';
          autoResizeMsgInput();
          clearMsgDraft(activeSession.id);
          renderSavedChat();
          renderSession();
          const addedCharIds = (activeSession?.characters || []).filter(c => !prevCharIds.has(c.id)).map(c => c.id);
          if (addedCharIds.length && typeof autoGenerateMissingPortraits === 'function') {
            autoGenerateMissingPortraits(activeSession, addedCharIds);
          }
          if (!payload.stateError && payload.reviewWarnings?.length) {
            addMsg('system', 'Review notes: ' + payload.reviewWarnings.join('; '));
          }
          if (payload.warnings?.length) showPipelineWarnings(payload.warnings);
          if (typeof notifyReplyFinished === 'function') {
            notifyReplyFinished(
              payload.stateError ? 'Reply generated (state update failed)' : 'Reply finished generating ✓',
              payload.stateError ? 'warn' : 'success'
            );
          }
        } else if (eventName === 'error') {
          throw new Error(payload.error || 'Streaming failed');
        }
      }
    }
    if (!receivedDone) {
      throw new Error('Connection closed before the reply finished (network error or proxy timeout). Click Retry Send to try again or Sync Chat to check saved state.');
    }
  } catch (error) {
    if (optimisticPlayer) optimisticPlayer.remove();
    streamBox.remove();
    if (error?.name === 'AbortError' || /stopped by user/i.test(error?.message || '')) {
      addMsg('system', 'Generation stopped by user.');
    } else {
      showSendError(error.message, action);
    }
  } finally {
    activeAbortController = null;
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
    summaryOverlap: 'Turns kept in chat after auto-summary (overlap)',
    maxSummaries: 'Max retrieved summaries',
    maxWorldInfo: 'Max World Info entries',
    maxCharacters: 'Max relevant characters',
  };
  document.getElementById('modal-container').innerHTML = `<div class="modal-bg" onclick="if(event.target===this)closeModal()"><form class="modal" onsubmit="event.preventDefault();saveContextSettings()"><div class="modal-header"><h2>Context Settings</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><div id="ctx-live-usage" class="token-summary-box" style="font-size:12px">Calculating current token usage...</div>${Object.entries(labels).map(([key,label]) =>
    `<label>${label}<input id="ctx-${key}" type="number" required value="${activeSession.settings[key] ?? (key === 'summaryOverlap' ? 2 : 0)}"></label>`).join('')}<div style="font-size:11px;color:var(--dim);margin:6px 0 10px;line-height:1.4">Context window limits are measured in <strong>tokens</strong> (using the model's tokenizer) and configured per preset in the <a href="#" style="color:var(--accent)" onclick="event.preventDefault();closeModal();switchTab('presets')">Presets</a> tab (inheriting the assigned model's context size by default).</div><div id="context-error" role="alert"></div><div class="btn-row"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn-accent">Save</button></div></form></div>`;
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
  for (const key of ['recentTurns', 'summaryOverlap', 'maxSummaries', 'maxWorldInfo', 'maxCharacters']) {
    const el = document.getElementById('ctx-' + key);
    if (el) settings[key] = Number(el.value);
  }
  try { activeSession = await api(`/api/sessions/${activeSession.id}`, 'PATCH', { revision: activeSession.revision, settings }); closeModal(); }
  catch (error) { document.getElementById('context-error').textContent = error.message; }
}

function showSummariesModal() {
  if (!activeSession || busy) return;
  const sorted = [...(sceneMemories || [])].sort((a, b) => (a.fromTurn || 0) - (b.fromTurn || 0));
  const bodyHtml = !sorted.length
    ? '<p style="font-size:12px;color:var(--dim);margin:8px 0">No scene summaries saved yet. Summaries are created automatically once recent turns reach your Context Settings threshold, or manually via "End scene".</p>'
    : sorted.map(m => `
      <fieldset data-mem-id="${esc(m.id)}" style="margin-bottom:10px;padding:10px;border:1px solid var(--border);border-radius:6px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
          <strong style="font-size:12px">Turns #${m.fromTurn}–#${m.throughTurn}${(m.warnings && m.warnings.length) ? ' <span style="color:#f59e0b;font-weight:600" title="' + esc(m.warnings.join(' | ')) + '">⚠ CoT Warning</span>' : ''}</strong>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn btn-sm" title="Regenerate this summary from turns #${m.fromTurn}–#${m.throughTurn}" onclick="rerollSummaryEntry('${esc(m.id)}')">↻ Reroll</button>
            <button type="button" class="btn btn-sm btn-accent" onclick="saveSummaryEntry('${esc(m.id)}')">Save</button>
            <button type="button" class="btn btn-sm" onclick="deleteSummaryEntry('${esc(m.id)}')">Delete</button>
          </div>
        </div>
        ${(m.warnings && m.warnings.length) ? `<div class="turn-warning-strip" style="margin:0 0 8px"><strong>⚠ Summary Warning:</strong> ${esc(m.warnings.join(' · '))}</div>` : ''}
        <label style="font-size:11px">Keywords (comma-separated)<input class="mem-keywords" value="${esc((m.keywords || []).join(', '))}"></label>
        <label style="font-size:11px">Summary<textarea class="mem-summary" rows="5">${esc(m.summary || '')}</textarea></label>
        <div class="mem-status" style="font-size:11px;min-height:14px"></div>
      </fieldset>
    `).join('');
  document.getElementById('modal-container').innerHTML = `<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal wide"><div class="modal-header"><h2>Summaries &amp; Scene Memories (${sorted.length})</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><p style="font-size:12px;color:var(--dim);margin:0 0 10px">Summarized through turn #${activeSession.summarizedThrough || 0}. Edit or delete any inconsistent summary below; changes apply immediately to future context retrieval.</p><div id="summaries-list">${bodyHtml}</div><div class="btn-row"><button type="button" class="btn" onclick="closeModal()">Close</button></div></div></div>`;
}

async function saveSummaryEntry(memId) {
  const fs = document.querySelector(`#summaries-list fieldset[data-mem-id="${CSS.escape(memId)}"]`);
  if (!fs || !activeSession) return;
  const statusEl = fs.querySelector('.mem-status');
  const summary = fs.querySelector('.mem-summary').value.trim();
  const keywords = fs.querySelector('.mem-keywords').value.split(',').map(s => s.trim()).filter(Boolean);
  if (!summary) { statusEl.style.color = 'var(--red)'; statusEl.textContent = 'Summary cannot be empty.'; return; }
  try {
    const updated = await api(`/api/sessions/${activeSession.id}/memories/${encodeURIComponent(memId)}`, 'PUT', { summary, keywords });
    const idx = sceneMemories.findIndex(m => m.id === memId);
    if (idx >= 0) sceneMemories[idx] = updated;
    statusEl.style.color = 'var(--green)'; statusEl.textContent = 'Saved.';
  } catch (e) {
    statusEl.style.color = 'var(--red)'; statusEl.textContent = e.message;
  }
}

async function rerollSummaryEntry(memId) {
  const fs = document.querySelector(`#summaries-list fieldset[data-mem-id="${CSS.escape(memId)}"]`);
  if (!fs || !activeSession) return;
  const statusEl = fs.querySelector('.mem-status');
  const btns = [...fs.querySelectorAll('button')];
  btns.forEach(b => { b.disabled = true; });
  statusEl.style.color = 'var(--dim)';
  statusEl.textContent = 'Rerolling summary...';
  try {
    const res = await api(`/api/sessions/${activeSession.id}/memories/${encodeURIComponent(memId)}/reroll`, 'POST');
    const updated = res?.memory || res;
    const idx = sceneMemories.findIndex(m => m.id === memId);
    if (idx >= 0) sceneMemories[idx] = updated;
    showSummariesModal();
    const freshFs = document.querySelector(`#summaries-list fieldset[data-mem-id="${CSS.escape(memId)}"]`);
    if (freshFs) {
      const st = freshFs.querySelector('.mem-status');
      if (st) {
        st.style.color = (updated.warnings && updated.warnings.length) ? '#f59e0b' : 'var(--green)';
        st.textContent = (updated.warnings && updated.warnings.length)
          ? 'Rerolled (warning detected — you can reroll again).'
          : 'Summary rerolled cleanly.';
      }
    }
  } catch (e) {
    btns.forEach(b => { b.disabled = false; });
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = e.message;
  }
}

async function deleteSummaryEntry(memId) {
  if (!activeSession || !confirm('Delete this scene summary?')) return;
  try {
    const res = await api(`/api/sessions/${activeSession.id}/memories/${encodeURIComponent(memId)}`, 'DELETE');
    if (res?.session) activeSession = res.session;
    sceneMemories = sceneMemories.filter(m => m.id !== memId);
    showSummariesModal();
  } catch (e) {
    alert(e.message);
  }
}

function showWorldInfo() {
  if (!activeSession || busy) return;
  document.getElementById('modal-container').innerHTML = '<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal wide"><div class="modal-header"><h2>World Info (Lorebook)</h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px"><button type="button" class="btn btn-sm" onclick="addWorldInfoEntry()">+ Add Entry</button><label class="btn btn-sm" style="margin:0;cursor:pointer;display:inline-flex;align-items:center;gap:6px">Import ST Lorebook (.json)<input type="file" accept=".json,application/json" style="display:none" onchange="importStLorebookFile(this)"></label><button type="button" class="btn btn-sm" onclick="exportStLorebookFile()">Export ST Lorebook</button></div><div id="world-info-status" style="font-size:12px;color:var(--green);margin-bottom:6px"></div><div id="world-entries"></div><div id="world-info-error" role="alert"></div><div class="btn-row"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn-accent" onclick="saveWorldInfo()">Save</button></div></div></div>';
  for (const entry of activeSession.worldInfo) addWorldInfoEntry(entry);
}

async function importStLorebookFile(fileInput) {
  const file = fileInput?.files?.[0];
  if (!file || !activeSession) return;
  const errEl = document.getElementById('world-info-error');
  const statusEl = document.getElementById('world-info-status');
  errEl.textContent = ''; statusEl.textContent = '';
  try {
    const raw = JSON.parse(await file.text());
    const res = await api(`/api/sessions/${activeSession.id}/world-info/import-st`, 'POST', {
      revision: activeSession.revision,
      lorebook: raw,
    });
    activeSession = res.session;
    document.getElementById('world-entries').replaceChildren();
    for (const entry of activeSession.worldInfo) addWorldInfoEntry(entry);
    statusEl.textContent = `Imported ${res.importedCount} ST lorebook entries${res.skippedDisabled ? ` (${res.skippedDisabled} disabled skipped)` : ''} and saved.`;
  } catch (e) {
    errEl.textContent = 'ST Lorebook import failed: ' + e.message;
  } finally {
    fileInput.value = '';
  }
}

function exportStLorebookFile() {
  if (!activeSession) return;
  const entries = {};
  activeSession.worldInfo.forEach((e, idx) => {
    entries[String(idx)] = {
      uid: idx,
      key: e.keywords || [],
      keysecondary: [],
      comment: e.name || '',
      content: e.content || '',
      constant: Boolean(e.always),
      selective: false,
      order: 100,
      position: 0,
      disable: false,
    };
  });
  const blob = new Blob([JSON.stringify({ entries }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(activeSession.name || 'kuro-lorebook').replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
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
    const rightBtns = document.createElement('div'); rightBtns.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
    const stopBtn = document.createElement('button'); stopBtn.type = 'button'; stopBtn.className = 'btn btn-sm btn-stop'; stopBtn.dataset.keepEnabled = 'true'; stopBtn.textContent = '⏹ Stop';
    stopBtn.title = 'Stop generation at the current stage';
    stopBtn.onclick = () => stopGeneration();
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-sm'; btn.dataset.keepEnabled = 'true'; btn.textContent = 'View Console';
    btn.onclick = () => switchTab('console');
    rightBtns.append(stopBtn, btn);
    bar.append(label, rightBtns);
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
