// Images Tab, Portrait Studio Modal (Upload + Generate), and Optional Auto-Portrait Generator

const imagesTab = document.createElement('button');
imagesTab.className = 'tab';
imagesTab.title = 'Images';
imagesTab.setAttribute('aria-label', 'Images');
imagesTab.innerHTML = `<span class="tab-icon">${typeof uiIcon === 'function' ? uiIcon('images') : ''}</span><span class="tab-label"> Images</span>`;
imagesTab.onclick = () => switchTab('images');
const _imgRightBtn = document.getElementById('mobile-right-btn');
if (_imgRightBtn) _imgRightBtn.before(imagesTab);
else document.querySelector('.tabs').append(imagesTab);

const imagesRoot = document.createElement('div');
imagesRoot.id = 'tab-images';
imagesRoot.className = 'tab-content';
document.querySelector('#tab-console')?.after(imagesRoot) || document.querySelector('#tab-settings').after(imagesRoot);

let cachedImageConfig = null;
let cachedImageConnections = [];
let autoPortraitRunning = false;
let imgTestState = {
  running: false,
  statusText: '',
  statusColor: '',
  dataUrl: '',
};

function openImageLightbox(dataUrl, caption = '') {
  const existing = document.getElementById('img-lightbox');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.id = 'img-lightbox';
  overlay.className = 'img-lightbox';
  const close = () => {
    document.removeEventListener('keydown', onEsc, true);
    overlay.remove();
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  };
  document.addEventListener('keydown', onEsc, true);
  overlay.addEventListener('mousedown', (e) => { e.stopPropagation(); });
  overlay.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === overlay) close(); });

  const box = document.createElement('div');
  box.className = 'img-lightbox-box';
  if (caption) {
    const cap = document.createElement('div');
    cap.className = 'img-lightbox-caption';
    cap.textContent = caption;
    box.append(cap);
  }
  const img = document.createElement('img');
  img.src = dataUrl;
  img.alt = caption || 'Full size image';

  const mimeMatch = String(dataUrl).match(/^data:image\/([a-z0-9+.-]+);/i);
  const rawExt = mimeMatch ? mimeMatch[1].toLowerCase() : 'png';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt.replace(/[^a-z0-9]/g, '') || 'png';
  const slug = String(caption || 'portrait').toLowerCase().replace(/[^a-z0-9\u0400-\u04ff]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'portrait';

  const bar = document.createElement('div');
  bar.className = 'img-lightbox-bar';
  const dl = document.createElement('a');
  dl.className = 'btn btn-sm btn-accent';
  dl.href = dataUrl;
  dl.download = `kuro-${slug}.${ext}`;
  dl.textContent = 'Download';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-sm';
  closeBtn.textContent = 'Close';
  closeBtn.onclick = close;
  bar.append(dl, closeBtn);

  box.append(img, bar);
  overlay.append(box);
  document.body.append(overlay);
}

function syncImgTestUi() {
  const statusEl = document.getElementById('img-test-status');
  const previewBox = document.getElementById('img-test-preview');
  const testBtn = document.getElementById('img-test-btn');
  if (testBtn) testBtn.disabled = imgTestState.running;
  if (statusEl) {
    statusEl.style.color = imgTestState.statusColor || 'var(--dim)';
    statusEl.textContent = imgTestState.statusText || '';
  }
  if (previewBox) {
    previewBox.replaceChildren();
    if (imgTestState.dataUrl) {
      const sq = document.createElement('img');
      sq.className = 'img-preview-sq img-clickable';
      sq.src = imgTestState.dataUrl;
      sq.alt = 'Test image';
      sq.title = 'Click to view full size';
      sq.onclick = () => openImageLightbox(imgTestState.dataUrl, 'Test image');
      const crop = document.createElement('img');
      crop.className = 'avatar-thumb-lg img-clickable';
      crop.src = imgTestState.dataUrl;
      crop.alt = 'Avatar crop';
      crop.title = 'Click to view full size';
      crop.onclick = () => openImageLightbox(imgTestState.dataUrl, 'Test image');
      previewBox.append(sq, crop);
    }
  }
}

async function fetchImageConfig(force = false) {
  if (cachedImageConfig && !force) return { imageGen: cachedImageConfig, connections: cachedImageConnections };
  const data = await api('/api/image-config');
  cachedImageConfig = data.imageGen;
  cachedImageConnections = data.connections || [];
  return data;
}

function resizeDataUrlToAvatar(dataUrl, maxDim = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const sx = Math.floor((img.width - side) / 2);
      const sy = Math.floor((img.height - side) / 2);
      const target = Math.min(maxDim, side);
      const canvas = document.createElement('canvas');
      canvas.width = target;
      canvas.height = target;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);
      const webp = canvas.toDataURL('image/webp', 0.86);
      resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => reject(new Error('Failed to decode generated image'));
    img.src = dataUrl;
  });
}

function buildCharacterPortraitPrompt(actor) {
  const parts = [];
  if (actor.name) parts.push(`Character: ${actor.name}`);
  const gender = typeof detectActorGender === 'function' ? detectActorGender(actor) : (actor.gender || '');
  if (gender && gender !== 'neutral') parts.push(`Gender: ${gender}`);
  if (actor.description) parts.push(`Appearance: ${String(actor.description).slice(0, 600)}`);
  if (actor.basicInfo && typeof actor.basicInfo === 'object') {
    const infoBits = Object.entries(actor.basicInfo)
      .filter(([k, v]) => v && !['age', 'birthday'].includes(k.toLowerCase()))
      .map(([k, v]) => `${k}: ${v}`)
      .slice(0, 8);
    if (infoBits.length) parts.push(`Details: ${infoBits.join(', ')}`);
  }
  const worn = (actor.wardrobe || []).filter(g => (g.status || 'worn') === 'worn' && g.layer !== 'base');
  if (worn.length) {
    parts.push(`Wearing: ${worn.slice(0, 5).map(g => g.name).join(', ')}`);
  }
  return parts.join('. ');
}

const IMAGE_QUICK_PRESETS = [
  { label: 'GPT Image 2.6 Flare (fast)', provider: 'openai-responses', modelId: 'gpt-image-2.6-flare' },
  { label: 'GPT Image 2.6 Sunburst (detail)', provider: 'openai-responses', modelId: 'gpt-image-2.6-sunburst' },
  { label: 'GPT Image 2.5 Flare', provider: 'openai-responses', modelId: 'gpt-image-2.5-flare' },
  { label: 'GPT Image 2.5 Sunburst', provider: 'openai-responses', modelId: 'gpt-image-2.5-sunburst' },
  { label: 'Wan 2.7 Pro', provider: 'alibaba-chat', modelId: 'wan2.7-image-pro' },
  { label: 'Qwen 3.0 Pro', provider: 'alibaba-chat', modelId: 'qwen-image-3.0-pro' },
  { label: 'Nano Banana 3', provider: 'google-gemini', modelId: 'gemini-nano-banana-3' },
];

async function renderImagesTab() {
  imagesRoot.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'settings-layout img-tab-wrap';
  wrap.innerHTML = '<div style="color:var(--dim);font-size:13px">Loading image generation settings...</div>';
  imagesRoot.append(wrap);

  try {
    const { imageGen, connections } = await fetchImageConfig(true);
    const draft = structuredClone(imageGen);
    wrap.replaceChildren();

    // --- Section 1: Image Model & Automation ---
    const modelSec = document.createElement('div');
    modelSec.className = 'settings-section';
    modelSec.innerHTML = '<h3>Image Model &amp; Portrait Automation</h3>';

    const quickRow = document.createElement('div');
    quickRow.className = 'img-quick-row';
    const quickLabel = document.createElement('span');
    quickLabel.className = 'img-quick-label';
    quickLabel.textContent = 'Quick presets:';
    quickRow.append(quickLabel);

    const connOpts = [['', '(Auto-detect from connections)'], ...connections.map(c => [c.id, `${c.name} (${c.provider})`])];
    const connSel = select(connOpts, draft.connection || '');
    const provSel = select([
      ['openai-responses', 'OpenAI Responses (GPT Image)'],
      ['alibaba-chat', 'Alibaba Chat (Qwen / Wan Image)'],
      ['google-gemini', 'Google Gemini (Nano Banana)'],
      ['openai-images', 'OpenAI /images/generations (Standard)'],
    ], draft.provider);
    const modelInput = input(draft.modelId || 'gpt-5.5', 'text');
    const sizeSel = select([['1024x1024', '1024x1024 (Square)'], ['512x512', '512x512']], draft.size || '1024x1024');
    const qualSel = select([['low', 'Low (fast)'], ['medium', 'Medium (recommended)'], ['high', 'High']], draft.quality || 'medium');

    for (const qp of IMAGE_QUICK_PRESETS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      b.textContent = qp.label;
      b.onclick = () => {
        provSel.value = qp.provider;
        modelInput.value = qp.modelId;
      };
      quickRow.append(b);
    }
    modelSec.append(quickRow);

    const grid = document.createElement('div');
    grid.className = 'img-config-grid';
    grid.append(
      field('Connection', connSel),
      field('Image Provider Format', provSel),
      field('Model ID', modelInput),
      field('Size', sizeSel),
      field('Quality (GPT Image)', qualSel),
    );
    modelSec.append(grid);

    const enabledCb = input('', 'checkbox'); enabledCb.checked = Boolean(draft.enabled);
    const autoStartCb = input('', 'checkbox'); autoStartCb.checked = Boolean(draft.autoGenerateOnStartup);
    const autoNewCb = input('', 'checkbox'); autoNewCb.checked = Boolean(draft.autoGenerateNewChars);
    modelSec.append(
      field('Enable portrait generation', enabledCb),
      field('Auto-generate portraits on new game startup (runs in background)', autoStartCb),
      field('Auto-generate portraits when new NPCs join mid-RP', autoNewCb),
    );

    const statusEl = document.createElement('div');
    statusEl.id = 'img-test-status';
    statusEl.className = 'img-status';
    const previewBox = document.createElement('div');
    previewBox.id = 'img-test-preview';
    previewBox.className = 'img-test-preview';

    const saveCfg = async () => {
      draft.enabled = enabledCb.checked;
      draft.autoGenerateOnStartup = autoStartCb.checked;
      draft.autoGenerateNewChars = autoNewCb.checked;
      draft.connection = connSel.value || undefined;
      draft.provider = provSel.value;
      draft.modelId = modelInput.value.trim() || 'gpt-5.5';
      draft.size = sizeSel.value;
      draft.quality = qualSel.value;
      const res = await api('/api/image-config', 'PUT', draft);
      cachedImageConfig = res.imageGen;
      imgTestState.statusColor = 'var(--green)';
      imgTestState.statusText = 'Image settings saved.';
      syncImgTestUi();
      return res.imageGen;
    };

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';
    btnRow.style.justifyContent = 'flex-start';
    const saveBtn = command('Save Image Settings', async () => {
      imgTestState.statusText = '';
      syncImgTestUi();
      try { await saveCfg(); } catch (e) { imgTestState.statusColor = 'var(--red)'; imgTestState.statusText = e.message; syncImgTestUi(); }
    });
    saveBtn.className = 'btn-accent';

    const testStyleOpts = [
      ['', '(No style wrapper — raw prompt)'],
      ...(draft.styles || []).map(s => [s.id, s.name]),
    ];
    const savedTestStyle = localStorage.getItem('kuro-img-test-style');
    const validStyleIds = new Set(testStyleOpts.map(o => o[0]));
    const initialTestStyle = savedTestStyle !== null && validStyleIds.has(savedTestStyle)
      ? savedTestStyle
      : (draft.defaultStyleId || '');
    const testStyleSel = select(testStyleOpts, initialTestStyle);
    testStyleSel.onchange = () => {
      try { localStorage.setItem('kuro-img-test-style', testStyleSel.value); } catch {}
    };
    const testPromptTa = document.createElement('textarea');
    testPromptTa.rows = 3;
    testPromptTa.placeholder = 'Enter any test prompt to send to the selected image model...';
    testPromptTa.value = localStorage.getItem('kuro-img-test-prompt')
      || 'Subject: A mysterious silver-haired mage with sharp violet eyes, wearing a high-collared dark cloak.';
    testPromptTa.oninput = () => {
      try { localStorage.setItem('kuro-img-test-prompt', testPromptTa.value); } catch {}
    };

    const testBox = document.createElement('div');
    testBox.className = 'img-studio-gen';
    testBox.style.marginTop = '12px';
    testBox.append(field('Test style', testStyleSel), field('Test prompt', testPromptTa));

    const testBtn = command('Test Generate', async () => {
      if (imgTestState.running) return;
      const promptText = testPromptTa.value.trim();
      if (!promptText) {
        imgTestState.statusColor = 'var(--red)';
        imgTestState.statusText = 'Enter a test prompt first.';
        syncImgTestUi();
        return;
      }
      imgTestState.running = true;
      imgTestState.dataUrl = '';
      imgTestState.statusColor = 'var(--dim)';
      imgTestState.statusText = `Saving settings & generating with ${modelInput.value.trim() || draft.modelId} (10-60s)...`;
      syncImgTestUi();
      try {
        await saveCfg();
        imgTestState.statusColor = 'var(--dim)';
        imgTestState.statusText = `Generating with ${modelInput.value.trim() || draft.modelId} (10-60s)...`;
        syncImgTestUi();
        const res = await api('/api/images/generate', 'POST', {
          prompt: promptText,
          styleId: testStyleSel.value || undefined,
        });
        imgTestState.dataUrl = res.dataUrl;
        imgTestState.statusColor = 'var(--green)';
        imgTestState.statusText = `Generated with ${res.modelId} in ${(res.latencyMs / 1000).toFixed(1)}s`;
      } catch (e) {
        imgTestState.statusColor = 'var(--red)';
        imgTestState.statusText = e.message;
      } finally {
        imgTestState.running = false;
        syncImgTestUi();
      }
    });
    testBtn.id = 'img-test-btn';
    btnRow.append(saveBtn, testBtn);
    testBox.append(btnRow, statusEl, previewBox);
    modelSec.append(testBox);
    wrap.append(modelSec);
    syncImgTestUi();

    // --- Section 2: Styling Prompts (Default + Custom) ---
    const styleSec = document.createElement('div');
    styleSec.className = 'settings-section';
    const styleHeader = document.createElement('div');
    styleHeader.className = 'img-style-head';
    styleHeader.innerHTML = '<h3>Portrait Styling Prompts</h3>';
    const addStyleBtn = command('+ Add Custom Style', () => {
      const id = 'custom-' + Date.now();
      draft.styles.push({
        id,
        name: 'Custom Style',
        prompt: 'Square 1:1 RPG character portrait avatar icon, head and shoulders centered for circular avatar crop, dark background, no text.',
        builtIn: false,
      });
      renderStylesList();
    });
    styleHeader.append(addStyleBtn);
    styleSec.append(styleHeader);

    const stylesList = document.createElement('div');
    stylesList.className = 'img-styles-list';
    styleSec.append(stylesList);

    function renderStylesList() {
      stylesList.replaceChildren();
      for (const st of draft.styles) {
        const card = document.createElement('div');
        card.className = `img-style-card${draft.defaultStyleId === st.id ? ' is-default' : ''}`;
        const top = document.createElement('div');
        top.className = 'img-style-top';
        const nameIn = input(st.name, 'text');
        nameIn.oninput = () => { st.name = nameIn.value; };
        const defBtn = command(draft.defaultStyleId === st.id ? '✓ Default' : 'Set Default', async () => {
          draft.defaultStyleId = st.id;
          renderStylesList();
          try { await saveCfg(); } catch {}
        });
        defBtn.className = draft.defaultStyleId === st.id ? 'btn btn-sm btn-accent' : 'btn btn-sm';
        top.append(nameIn, defBtn);
        if (!st.builtIn) {
          const delBtn = command('Delete', async () => {
            if (!confirm(`Delete style "${st.name}"?`)) return;
            draft.styles = draft.styles.filter(s => s.id !== st.id);
            if (draft.defaultStyleId === st.id && draft.styles[0]) draft.defaultStyleId = draft.styles[0].id;
            renderStylesList();
            try { await saveCfg(); } catch {}
          });
          delBtn.className = 'btn btn-sm';
          top.append(delBtn);
        }
        const promptTa = document.createElement('textarea');
        promptTa.rows = 3;
        promptTa.value = st.prompt;
        promptTa.oninput = () => { st.prompt = promptTa.value; };
        card.append(top, promptTa);
        stylesList.append(card);
      }
      const saveStylesBtn = command('Save Styles', async () => {
        try { await saveCfg(); } catch (e) { statusEl.style.color = 'var(--red)'; statusEl.textContent = e.message; }
      });
      saveStylesBtn.className = 'btn-accent';
      saveStylesBtn.style.marginTop = '8px';
      stylesList.append(saveStylesBtn);
    }

    renderStylesList();
    wrap.append(styleSec);
  } catch (e) {
    wrap.innerHTML = `<div style="color:var(--red);font-size:13px">Failed to load image settings: ${esc(e.message)}</div>`;
  }
}

// --- Portrait Studio Modal (Upload + Manual Generate for {{user}} & any NPC) ---
async function showPortraitStudioModal(actorId) {
  if (!activeSession) return;
  const actor = [activeSession.player, ...activeSession.characters].find(c => c.id === actorId);
  if (!actor) return;

  const root = editorModal(`Portrait — ${actor.name}`);
  document.querySelector('#control-actions button').textContent = 'Close';

  let imgCfg;
  try { imgCfg = (await fetchImageConfig(true)).imageGen; } catch { imgCfg = { defaultStyleId: '', styles: [] }; }

  let pendingAvatar = actor.avatar || '';

  const previewRow = document.createElement('div');
  previewRow.className = 'img-studio-preview';
  const renderPreview = () => {
    previewRow.replaceChildren();
    if (pendingAvatar) {
      previewRow.innerHTML =
        `<img class="img-preview-sq img-clickable" src="${esc(pendingAvatar)}" alt="${esc(actor.name)}" title="Click to view full size &amp; download">` +
        `<div class="img-studio-crops">` +
        `<img class="avatar-thumb-lg img-clickable" src="${esc(pendingAvatar)}" alt="" title="Click to view full size &amp; download">` +
        `<img class="avatar-thumb img-clickable" src="${esc(pendingAvatar)}" alt="" title="Click to view full size &amp; download">` +
        `<span style="font-size:11px;color:var(--dim)">Sheet / HUD / Dialogue crop (click to view)</span>` +
        `</div>`;
      previewRow.querySelectorAll('img').forEach(imgEl => {
        imgEl.onclick = () => openImageLightbox(pendingAvatar, actor.name);
      });
    } else {
      previewRow.innerHTML = '<div class="img-preview-empty">No portrait set yet</div>';
    }
  };
  renderPreview();
  root.append(previewRow);

  // Upload / Remove row
  const uploadRow = document.createElement('div');
  uploadRow.className = 'btn-row';
  uploadRow.style.justifyContent = 'flex-start';
  uploadRow.style.marginBottom = '12px';

  const fileLabel = document.createElement('label');
  fileLabel.className = 'btn btn-sm';
  fileLabel.style.cssText = 'margin:0;cursor:pointer;display:inline-flex;align-items:center';
  fileLabel.textContent = 'Upload Image';
  const fileIn = document.createElement('input');
  fileIn.type = 'file';
  fileIn.accept = 'image/*';
  fileIn.style.display = 'none';
  fileIn.onchange = async () => {
    const file = fileIn.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        pendingAvatar = await resizeDataUrlToAvatar(reader.result, 256);
        renderPreview();
        studioStatus.style.color = 'var(--green)';
        studioStatus.textContent = 'Uploaded & cropped to 256x256. Click "Apply Portrait" to save.';
      } catch (e) {
        studioStatus.style.color = 'var(--red)';
        studioStatus.textContent = e.message;
      }
    };
    reader.readAsDataURL(file);
  };
  fileLabel.append(fileIn);

  const clearBtn = command('Remove Portrait', () => {
    pendingAvatar = '';
    renderPreview();
    studioStatus.style.color = 'var(--dim)';
    studioStatus.textContent = 'Portrait cleared. Click "Apply Portrait" to save.';
  });
  clearBtn.className = 'btn btn-sm';
  uploadRow.append(fileLabel, clearBtn);
  root.append(uploadRow);

  // Manual Generation panel
  const genBox = document.createElement('div');
  genBox.className = 'img-studio-gen';
  const styleOpts = [
    ['', '(No style wrapper — use prompt below as-is)'],
    ...(imgCfg.styles || []).map(s => [s.id, s.name]),
  ];
  const styleSel = select(styleOpts, imgCfg.defaultStyleId || '');
  const promptTa = document.createElement('textarea');
  promptTa.rows = 4;
  promptTa.value = buildCharacterPortraitPrompt(actor);

  const studioStatus = document.createElement('div');
  studioStatus.className = 'img-status';

  const genBtn = command('✨ Generate Portrait', async () => {
    studioStatus.style.color = 'var(--dim)';
    studioStatus.textContent = `Generating with ${imgCfg.modelId || 'configured model'} (15-60s)...`;
    genBtn.disabled = true;
    try {
      const res = await api('/api/images/generate', 'POST', {
        prompt: promptTa.value.trim(),
        styleId: styleSel.value || undefined,
      });
      pendingAvatar = await resizeDataUrlToAvatar(res.dataUrl, 256);
      renderPreview();
      studioStatus.style.color = 'var(--green)';
      studioStatus.textContent = `Generated in ${(res.latencyMs / 1000).toFixed(1)}s. Click "Apply Portrait" to save.`;
    } catch (e) {
      studioStatus.style.color = 'var(--red)';
      studioStatus.textContent = e.message;
    } finally {
      genBtn.disabled = false;
    }
  });
  genBtn.className = 'btn btn-sm btn-accent';

  const cfgLink = command('Configure Image Models', () => { closeModal(); switchTab('images'); });
  cfgLink.className = 'btn btn-sm';

  const genBtns = document.createElement('div');
  genBtns.className = 'btn-row';
  genBtns.style.justifyContent = 'flex-start';
  genBtns.append(genBtn, cfgLink);

  genBox.append(field('Style preset', styleSel), field('Character prompt (editable)', promptTa), genBtns, studioStatus);
  root.append(genBox);

  document.getElementById('control-actions').append(command('Apply Portrait', async () => {
    if (busy) throw new Error('A turn is already running');
    const updated = structuredClone(actor);
    if (pendingAvatar) updated.avatar = pendingAvatar;
    else delete updated.avatar;
    await saveSystems(actorId === 'player' ? { player: updated } : { characters: activeSession.characters.map(c => c.id === actorId ? updated : c) });
    if (typeof renderSavedChat === 'function') renderSavedChat();
    if (typeof renderSession === 'function') renderSession();
    showCharacterSheet(actorId);
  }));
}

// --- Optional Background Auto-Portrait Generator (strictly serial, non-blocking) ---
let autoPortraitAbortCtrl = null;
let autoPortraitCancelled = false;
let autoPortraitTimer = null;

function updateAutoPortraitBanner(state) {
  let bar = document.getElementById('auto-portrait-bar');
  if (!state) {
    if (autoPortraitTimer) { clearInterval(autoPortraitTimer); autoPortraitTimer = null; }
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'auto-portrait-bar';
    bar.className = 'auto-portrait-bar';

    const main = document.createElement('div');
    main.className = 'auto-portrait-main';
    const text = document.createElement('span');
    text.id = 'auto-portrait-text';
    text.className = 'auto-portrait-text';
    const prog = document.createElement('progress');
    prog.id = 'auto-portrait-progress';
    prog.className = 'auto-portrait-progress';
    main.append(text, prog);

    const rightBtns = document.createElement('div');
    rightBtns.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'btn btn-sm btn-stop';
    stopBtn.dataset.keepEnabled = 'true';
    stopBtn.textContent = '⏹ Stop';
    stopBtn.title = 'Stop auto-portrait generation';
    stopBtn.onclick = () => {
      autoPortraitCancelled = true;
      try { autoPortraitAbortCtrl?.abort(); } catch {}
    };
    const consoleBtn = document.createElement('button');
    consoleBtn.type = 'button';
    consoleBtn.className = 'btn btn-sm';
    consoleBtn.dataset.keepEnabled = 'true';
    consoleBtn.textContent = 'View Console';
    consoleBtn.onclick = () => { if (typeof switchTab === 'function') switchTab('console'); };
    rightBtns.append(stopBtn, consoleBtn);

    bar.append(main, rightBtns);
    const liveBar = document.getElementById('live-stage-bar');
    if (liveBar) liveBar.before(bar);
    else document.getElementById('input-area')?.before(bar);
  }
  const renderText = () => {
    const textEl = document.getElementById('auto-portrait-text');
    const progEl = document.getElementById('auto-portrait-progress');
    const elapsed = state.startedAt ? Math.max(0, Math.round((Date.now() - state.startedAt) / 1000)) : 0;
    const modelTag = state.modelId ? ` (${state.modelId})` : '';
    if (textEl) {
      textEl.textContent = `Generating portrait (${state.index}/${state.total}): ${state.actorName}${modelTag} · ${elapsed}s`;
    }
    if (progEl) {
      progEl.max = Math.max(1, state.total);
      progEl.value = Math.max(0, state.completed);
    }
  };
  renderText();
  if (autoPortraitTimer) clearInterval(autoPortraitTimer);
  autoPortraitTimer = setInterval(renderText, 1000);
}

async function autoGenerateMissingPortraits(session, onlyIds = null) {
  if (!session || autoPortraitRunning) return;
  let imgCfg;
  try { imgCfg = (await fetchImageConfig()).imageGen; } catch { return; }
  if (!imgCfg?.enabled) return;
  if (!onlyIds && !imgCfg.autoGenerateOnStartup) return;
  if (onlyIds && !imgCfg.autoGenerateNewChars) return;

  const targets = [session.player, ...(session.characters || [])]
    .filter(a => a && !a.avatar && (!onlyIds || onlyIds.includes(a.id)));
  if (!targets.length) return;

  autoPortraitRunning = true;
  autoPortraitCancelled = false;
  let completed = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const actor = targets[i];
      if (autoPortraitCancelled || !activeSession || activeSession.id !== session.id) break;
      const bannerState = {
        index: i + 1,
        total: targets.length,
        completed,
        actorName: actor.name,
        modelId: imgCfg.modelId || '',
        startedAt: Date.now(),
      };
      updateAutoPortraitBanner(bannerState);
      autoPortraitAbortCtrl = new AbortController();
      try {
        const res = await api('/api/images/generate', 'POST', {
          prompt: buildCharacterPortraitPrompt(actor),
          styleId: imgCfg.defaultStyleId || undefined,
        }, { signal: autoPortraitAbortCtrl.signal });
        if (autoPortraitCancelled) break;
        const avatar = await resizeDataUrlToAvatar(res.dataUrl, 256);
        if (autoPortraitCancelled || !activeSession || activeSession.id !== session.id || busy) {
          completed++;
          continue;
        }
        const fresh = [activeSession.player, ...activeSession.characters].find(c => c.id === actor.id);
        if (!fresh) {
          completed++;
          continue;
        }
        const updated = structuredClone(fresh);
        updated.avatar = avatar;
        await saveSystems(actor.id === 'player' ? { player: updated } : { characters: activeSession.characters.map(c => c.id === actor.id ? updated : c) });
        completed++;
        bannerState.completed = completed;
        updateAutoPortraitBanner(bannerState);
        if (typeof renderSavedChat === 'function') renderSavedChat();
        if (typeof renderSession === 'function') renderSession();
        if (typeof notifyReplyFinished === 'function') notifyReplyFinished(`Portrait generated for ${actor.name}`, 'success');
      } catch (e) {
        completed++;
        if (autoPortraitCancelled || e?.name === 'AbortError') break;
        console.warn('Auto-portrait skipped for', actor.name, e?.message);
      } finally {
        autoPortraitAbortCtrl = null;
      }
    }
  } finally {
    autoPortraitRunning = false;
    autoPortraitCancelled = false;
    autoPortraitAbortCtrl = null;
    updateAutoPortraitBanner(null);
  }
}
