const UI_THEMES = [
  { id: 'st-neutral', name: 'SillyTavern Neutral', desc: 'Clean charcoal & slate-blue', swatches: ['#17181c', '#1e2026', '#6b8afd'] },
  { id: 'obsidian-crimson', name: 'Obsidian Crimson', desc: 'Deep ink & crimson', swatches: ['#0f0f13', '#16161d', '#e94560'] },
  { id: 'lilith-nocturne', name: 'Lilith Nocturne', desc: 'Plum-black & violet', swatches: ['#130f1a', '#1b1526', '#c084fc'] },
  { id: 'ginny-terminal', name: 'Ginny Terminal', desc: 'Teal-black & cyan', swatches: ['#061114', '#0a1b1f', '#2dd4bf'] },
];
const APPEARANCE_KEY = 'kuro-custom-appearance';
const NOTIF_SETTINGS_KEY = 'kuro-notifications';
function loadNotificationSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTIF_SETTINGS_KEY) || '{}') || {};
    return {
      toast: raw.toast !== false,
      sound: Boolean(raw.sound),
      soundPreset: ['chime', 'bell', 'ping', 'pop'].includes(raw.soundPreset) ? raw.soundPreset : 'chime',
      soundVolume: Number.isFinite(Number(raw.soundVolume)) ? Math.max(5, Math.min(100, Number(raw.soundVolume))) : 50,
    };
  } catch {
    return { toast: true, sound: false, soundPreset: 'chime', soundVolume: 50 };
  }
}
function saveNotificationSettings(patch) {
  const next = { ...loadNotificationSettings(), ...patch };
  try { localStorage.setItem(NOTIF_SETTINGS_KEY, JSON.stringify(next)); } catch {}
  return next;
}
function showToast(message, tone = 'success', durationMs = 4200) {
  let box = document.getElementById('kuro-toast-container');
  if (!box) {
    box = document.createElement('div');
    box.id = 'kuro-toast-container';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = 'kuro-toast' + (tone && tone !== 'success' ? ' ' + tone : '');
  el.textContent = String(message || '');
  el.onclick = () => el.remove();
  box.appendChild(el);
  setTimeout(() => {
    el.classList.add('fade-out');
    setTimeout(() => el.remove(), 250);
  }, durationMs);
}
function playReplyNotificationSound(presetOverride, volumeOverride) {
  try {
    const cfg = loadNotificationSettings();
    const preset = presetOverride || cfg.soundPreset || 'chime';
    const vol = Math.max(0.02, Math.min(1, ((volumeOverride ?? cfg.soundVolume ?? 50) / 100) * 0.35));
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const tone = (freq, start, dur, type = 'sine', peak = vol) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(peak, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    };
    if (preset === 'bell') {
      tone(880, 0, 0.45, 'sine', vol);
      tone(1320, 0.01, 0.35, 'triangle', vol * 0.4);
    } else if (preset === 'ping') {
      tone(660, 0, 0.14, 'sine', vol);
      tone(990, 0.09, 0.24, 'sine', vol * 0.9);
    } else if (preset === 'pop') {
      tone(520, 0, 0.09, 'triangle', vol);
      tone(740, 0.11, 0.12, 'triangle', vol * 0.9);
    } else {
      // Soft Chime (default)
      tone(587.33, 0, 0.28, 'sine', vol * 0.85);
      tone(880, 0.11, 0.38, 'sine', vol);
    }
    setTimeout(() => { try { ctx.close(); } catch {} }, 800);
  } catch {}
}
function notifyReplyFinished(message = 'Reply finished generating ✓', tone = 'success') {
  const cfg = loadNotificationSettings();
  if (cfg.toast) showToast(message, tone);
  if (cfg.sound) playReplyNotificationSound();
}
const CUSTOM_COLOR_KEYS = [
  { key: 'bg', css: '--bg', label: 'Background' },
  { key: 'surface', css: '--surface', label: 'Sidebars / Panels' },
  { key: 'surface2', css: '--surface2', label: 'Message Cards' },
  { key: 'accent', css: '--accent', label: 'Accent' },
  { key: 'text', css: '--text', label: 'Main Text' },
  { key: 'dim', css: '--dim', label: 'Muted Text' },
  { key: 'border', css: '--border', label: 'Borders' },
];
function loadCustomAppearance() {
  try { return JSON.parse(localStorage.getItem(APPEARANCE_KEY) || '{}') || {}; } catch { return {}; }
}
function saveCustomAppearance(patch) {
  const next = { ...loadCustomAppearance(), ...patch };
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next)); } catch (e) { throw new Error('Storage full — try a smaller background image.'); }
  applySavedAppearance();
  return next;
}
function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lightenHex(hex, amount = 24) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return '#' + rgb.map(v => Math.min(255, v + amount).toString(16).padStart(2, '0')).join('');
}
function applySavedAppearance() {
  const root = document.documentElement;
  const theme = localStorage.getItem('kuro-theme') || 'st-neutral';
  const size = Number(localStorage.getItem('kuro-prose-size') || 14);
  const avatarPct = Math.min(250, Math.max(70, Number(localStorage.getItem('kuro-avatar-scale') || 100)));
  root.dataset.theme = theme;
  root.style.setProperty('--prose-size', `${size}px`);
  root.style.setProperty('--avatar-scale', String(avatarPct / 100));
  root.classList.toggle('user-color-dlg-only', localStorage.getItem('kuro-user-color-dialogue-only') === '1');
  root.classList.toggle('dlg-avatar-offset', localStorage.getItem('kuro-dlg-avatar-offset') === '1');

  const custom = loadCustomAppearance();
  const colors = custom.colors || {};
  for (const { key, css } of CUSTOM_COLOR_KEYS) {
    if (colors[key]) root.style.setProperty(css, colors[key]);
    else root.style.removeProperty(css);
  }
  if (colors.dim) root.style.setProperty('--text2', colors.dim);
  else root.style.removeProperty('--text2');
  if (colors.accent) root.style.setProperty('--accent2', lightenHex(colors.accent, 22));
  else root.style.removeProperty('--accent2');

  const computed = getComputedStyle(root);
  const surfaceHex = colors.surface || computed.getPropertyValue('--surface').trim() || '#1e2026';
  const surface2Hex = colors.surface2 || computed.getPropertyValue('--surface2').trim() || '#272a33';
  const accentHex = colors.accent || computed.getPropertyValue('--accent').trim() || '#6b8afd';

  const msgOpacity = typeof custom.msgOpacity === 'number' ? custom.msgOpacity : 100;
  const panelOpacity = typeof custom.panelOpacity === 'number' ? custom.panelOpacity : 100;
  const textOpacity = typeof custom.textOpacity === 'number' ? custom.textOpacity : 100;
  const uiBlur = typeof custom.uiBlur === 'number' ? custom.uiBlur : 0;

  root.style.setProperty('--prose-opacity', String(Math.max(0.3, Math.min(1, textOpacity / 100))));
  root.style.setProperty('--ui-blur', `${Math.max(0, Math.min(24, uiBlur))}px`);

  const hasAlpha = msgOpacity < 100 || panelOpacity < 100 || uiBlur > 0 || Boolean(custom.bgImage);
  if (document.body) {
    document.body.classList.toggle('has-custom-alpha', hasAlpha);
    document.body.classList.toggle('has-bg-image', Boolean(custom.bgImage));
  }
  if (hasAlpha) {
    const sRgb = hexToRgb(surfaceHex) || [30, 32, 38];
    const s2Rgb = hexToRgb(surface2Hex) || [39, 42, 51];
    const aRgb = hexToRgb(accentHex) || [107, 138, 253];
    const mA = Math.max(0, Math.min(1, msgOpacity / 100));
    const pA = Math.max(0.15, Math.min(1, panelOpacity / 100));
    root.style.setProperty('--panel-bg', `rgba(${sRgb[0]},${sRgb[1]},${sRgb[2]},${pA})`);
    root.style.setProperty('--msg-bg-narrator', `rgba(${s2Rgb[0]},${s2Rgb[1]},${s2Rgb[2]},${mA})`);
    root.style.setProperty('--msg-bg-player', `rgba(${s2Rgb[0]},${s2Rgb[1]},${s2Rgb[2]},${mA})`);
  } else {
    root.style.removeProperty('--panel-bg');
    root.style.removeProperty('--msg-bg-narrator');
    root.style.removeProperty('--msg-bg-player');
  }

  if (custom.bgImage) {
    const safeUrl = String(custom.bgImage).replace(/["\\]/g, '\\$&');
    root.style.setProperty('--bg-image', `url("${safeUrl}")`);
    const fit = custom.bgFit || 'cover';
    root.style.setProperty('--bg-fit', fit === 'tile' ? 'auto' : fit === 'center' ? 'auto' : fit);
    root.style.setProperty('--bg-repeat', fit === 'tile' ? 'repeat' : 'no-repeat');
    root.style.setProperty('--bg-dim', String(Math.max(0, Math.min(0.92, (custom.bgDim ?? 35) / 100))));
    root.style.setProperty('--bg-blur', `${Math.max(0, Math.min(24, custom.bgBlur ?? 0))}px`);
  } else {
    root.style.removeProperty('--bg-image');
    root.style.removeProperty('--bg-dim');
    root.style.removeProperty('--bg-blur');
  }

  let cssEl = document.getElementById('kuro-custom-css');
  if (custom.customCss && String(custom.customCss).trim()) {
    if (!cssEl) {
      cssEl = document.createElement('style');
      cssEl.id = 'kuro-custom-css';
      document.head.appendChild(cssEl);
    }
    cssEl.textContent = String(custom.customCss);
  } else if (cssEl) {
    cssEl.remove();
  }

  if (document.body) {
    let htmlEl = document.getElementById('kuro-custom-html');
    if (custom.customHtml && String(custom.customHtml).trim()) {
      if (!htmlEl) {
        htmlEl = document.createElement('div');
        htmlEl.id = 'kuro-custom-html';
        document.body.appendChild(htmlEl);
      }
      htmlEl.innerHTML = String(custom.customHtml);
    } else if (htmlEl) {
      htmlEl.remove();
    }
  }
}
applySavedAppearance();
document.addEventListener('DOMContentLoaded', applySavedAppearance);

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
  document.getElementById('modal-container').innerHTML = '<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal wide"><div class="modal-header"><h2></h2><button type="button" class="modal-close-x" aria-label="Close" title="Close (Esc)" onclick="closeModal()">&times;</button></div><div id="control-editor"></div><p id="control-error" role="alert"></p><div class="btn-row" id="control-actions"></div></div></div>';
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
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-bottom:6px';
      const row=document.createElement('div'); row.className='connection-row';
      row.style.marginBottom = '0';
      const title=document.createElement('strong'); title.textContent=id;
      const detail=document.createElement('span'); detail.className='connection-url'; detail.textContent=connectionCatalog[model.connection]?.name || model.connection;
      const pingStatus = document.createElement('div');
      pingStatus.style.cssText = 'font-size:11px;padding:0 4px;display:none;word-break:break-word';
      row.append(title, detail, command('Test Ping', () => pingModel(id, pingStatus)), command('Edit',()=>editModel(id)));
      wrap.append(row, pingStatus);
      models.append(wrap);
    }
    const assignments=section('Tool Models');
    for (const [tool, model] of Object.entries(serverConfig.toolModels)) {
      const control=select(Object.keys(serverConfig.models).map(id=>[id,id]),model);
      control.onchange=async()=>{try{await api('/api/config','PATCH',{toolModels:{[tool]:control.value}});serverConfig.toolModels[tool]=control.value;}catch(e){showControlError(e.message)}};
      assignments.append(field(tool,control));
    }
    const appearance = section('Appearance & Themes');
    const themeGrid = document.createElement('div'); themeGrid.className = 'theme-grid';
    const currentTheme = localStorage.getItem('kuro-theme') || 'st-neutral';
    for (const t of UI_THEMES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'theme-card' + (t.id === currentTheme ? ' active' : '');
      const swatches = document.createElement('div'); swatches.className = 'theme-swatches';
      for (const hex of t.swatches) {
        const dot = document.createElement('span'); dot.className = 'theme-swatch'; dot.style.background = hex; swatches.append(dot);
      }
      const title = document.createElement('strong'); title.style.fontSize = '12px'; title.textContent = t.name;
      const desc = document.createElement('span'); desc.style.cssText = 'font-size:11px;color:var(--dim)'; desc.textContent = t.desc;
      card.append(swatches, title, desc);
      card.onclick = () => {
        localStorage.setItem('kuro-theme', t.id);
        const cur = loadCustomAppearance();
        if (cur.colors) { delete cur.colors; localStorage.setItem(APPEARANCE_KEY, JSON.stringify(cur)); }
        applySavedAppearance();
        themeGrid.querySelectorAll('.theme-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        renderSettings();
      };
      themeGrid.append(card);
    }
    const fontSize = input(Number(localStorage.getItem('kuro-prose-size') || 14), 'range');
    fontSize.min = 12; fontSize.max = 20;
    const fontRow = document.createElement('div'); fontRow.className = 'range-row';
    const fontVal = document.createElement('span'); fontVal.className = 'range-val'; fontVal.textContent = `${fontSize.value}px`;
    fontSize.oninput = () => { fontVal.textContent = `${fontSize.value}px`; localStorage.setItem('kuro-prose-size', fontSize.value); applySavedAppearance(); };
    fontRow.append(fontSize, fontVal);
    appearance.append(themeGrid, field('Prose font size (12-20px)', fontRow));

    const savedAvatarPct = Math.min(250, Math.max(70, Number(localStorage.getItem('kuro-avatar-scale') || 100)));
    const avatarScale = input('', 'range');
    avatarScale.min = 70; avatarScale.max = 250; avatarScale.step = 5; avatarScale.value = savedAvatarPct;
    const avatarRow = document.createElement('div'); avatarRow.className = 'range-row';
    const avatarVal = document.createElement('span'); avatarVal.className = 'range-val'; avatarVal.textContent = `${savedAvatarPct}%`;
    avatarScale.oninput = () => { avatarVal.textContent = `${avatarScale.value}%`; localStorage.setItem('kuro-avatar-scale', avatarScale.value); applySavedAppearance(); };
    avatarRow.append(avatarScale, avatarVal);
    appearance.append(field('Character icon scale (70-250%)', avatarRow));

    const chunkSel = document.createElement('select');
    const savedChunk = localStorage.getItem('kuro-chat-chunk-size') ?? '20';
    for (const [val, label] of [['10', '10 turns'], ['20', '20 turns (Default)'], ['30', '30 turns'], ['50', '50 turns'], ['100', '100 turns'], ['0', 'All turns (no chunking)']]) {
      const opt = document.createElement('option'); opt.value = val; opt.textContent = label;
      if (String(savedChunk) === val) opt.selected = true;
      chunkSel.append(opt);
    }
    chunkSel.onchange = () => {
      localStorage.setItem('kuro-chat-chunk-size', chunkSel.value);
      if (typeof chatVisibleTurns !== 'undefined') chatVisibleTurns = Number(chunkSel.value) || 0;
      if (typeof activeSession !== 'undefined' && activeSession && typeof renderSavedChat === 'function') renderSavedChat();
    };
    appearance.append(field('Chat turns per load (prevents lag on long RPs)', chunkSel));

    const customApp = loadCustomAppearance();
    const makeRange = (label, min, max, initial, unit, onChange) => {
      const r = input('', 'range'); r.min = min; r.max = max; r.value = initial;
      const row = document.createElement('div'); row.className = 'range-row';
      const val = document.createElement('span'); val.className = 'range-val'; val.textContent = `${initial}${unit}`;
      r.oninput = () => { val.textContent = `${r.value}${unit}`; onChange(Number(r.value)); };
      row.append(r, val);
      return field(label, row);
    };

    // Custom Colors subsection
    const colorDetails = document.createElement('details'); colorDetails.className = 'appearance-details';
    const colorSum = document.createElement('summary'); colorSum.textContent = 'Custom Colors';
    colorDetails.append(colorSum);
    const colorGrid = document.createElement('div'); colorGrid.className = 'color-picker-grid';
    const computedColors = getComputedStyle(document.documentElement);
    for (const cDef of CUSTOM_COLOR_KEYS) {
      const item = document.createElement('label'); item.className = 'color-picker-item';
      const cap = document.createElement('span'); cap.textContent = cDef.label;
      const currentHex = (customApp.colors && customApp.colors[cDef.key]) || computedColors.getPropertyValue(cDef.css).trim() || '#1e2026';
      const picker = input(/^#[0-9a-f]{6}$/i.test(currentHex) ? currentHex : '#1e2026', 'color');
      picker.oninput = () => {
        const cur = loadCustomAppearance();
        saveCustomAppearance({ colors: { ...(cur.colors || {}), [cDef.key]: picker.value } });
      };
      item.append(cap, picker);
      colorGrid.append(item);
    }
    const resetColorsBtn = command('Reset Custom Colors', async () => {
      const cur = loadCustomAppearance();
      delete cur.colors;
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(cur));
      applySavedAppearance();
      await renderSettings();
    });
    colorDetails.append(colorGrid, resetColorsBtn);

    // Transparency & Background Image subsection
    const bgDetails = document.createElement('details'); bgDetails.className = 'appearance-details';
    if (customApp.bgImage || (customApp.msgOpacity ?? 100) < 100 || (customApp.panelOpacity ?? 100) < 100) bgDetails.open = true;
    const bgSum = document.createElement('summary'); bgSum.textContent = 'Transparency & Background Image';
    bgDetails.append(bgSum);

    const previewBox = document.createElement('div'); previewBox.className = 'bg-preview-box';
    const syncPreview = (url) => {
      if (url) { previewBox.style.backgroundImage = `url("${String(url).replace(/["\\]/g, '\\$&')}")`; previewBox.textContent = ''; }
      else { previewBox.style.backgroundImage = 'none'; previewBox.textContent = 'No background image set'; }
    };
    syncPreview(customApp.bgImage || '');

    const bgFile = input('', 'file'); bgFile.accept = 'image/*';
    bgFile.onchange = () => {
      const file = bgFile.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 1920;
          let w = img.width, h = img.height;
          if (w > maxSide || h > maxSide) {
            const ratio = Math.min(maxSide / w, maxSide / h);
            w = Math.round(w * ratio); h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          let dataUrl = canvas.toDataURL('image/webp', 0.85);
          if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          try {
            const cur = loadCustomAppearance();
            const patch = { bgImage: dataUrl };
            if (cur.msgOpacity === undefined) patch.msgOpacity = 82;
            if (cur.panelOpacity === undefined) patch.panelOpacity = 85;
            saveCustomAppearance(patch);
            syncPreview(dataUrl);
            bgUrlInput.value = '';
          } catch (err) { showControlError(err.message); }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    };

    const bgUrlRow = document.createElement('div'); bgUrlRow.style.cssText = 'display:flex;gap:6px;align-items:center';
    const bgUrlInput = input(customApp.bgImage && !customApp.bgImage.startsWith('data:') ? customApp.bgImage : '', 'url');
    bgUrlInput.placeholder = 'https://example.com/wallpaper.jpg';
    const applyUrlBtn = command('Apply URL', async () => {
      const u = bgUrlInput.value.trim();
      if (!u) return;
      const cur = loadCustomAppearance();
      const patch = { bgImage: u };
      if (cur.msgOpacity === undefined) patch.msgOpacity = 82;
      if (cur.panelOpacity === undefined) patch.panelOpacity = 85;
      saveCustomAppearance(patch);
      syncPreview(u);
    });
    const clearBgBtn = command('Clear Background', async () => {
      saveCustomAppearance({ bgImage: '' });
      bgUrlInput.value = '';
      syncPreview('');
    });
    bgUrlRow.append(bgUrlInput, applyUrlBtn, clearBgBtn);

    const fitSelect = select([['cover', 'Cover (fill screen)'], ['contain', 'Contain (fit whole image)'], ['center', 'Center (original size)'], ['tile', 'Tile (repeat)']], customApp.bgFit || 'cover');
    fitSelect.onchange = () => saveCustomAppearance({ bgFit: fitSelect.value });

    const resetAllAppBtn = command('Reset All Appearance', async () => {
      localStorage.removeItem(APPEARANCE_KEY);
      localStorage.removeItem('kuro-theme');
      localStorage.removeItem('kuro-prose-size');
      localStorage.removeItem('kuro-avatar-scale');
      applySavedAppearance();
      await renderSettings();
    });

    bgDetails.append(
      previewBox,
      field('Upload background image (auto-resized for browser storage)', bgFile),
      field('Or paste background image URL', bgUrlRow),
      field('Background fit', fitSelect),
      makeRange('Background dim overlay (improves readability)', 0, 90, customApp.bgDim ?? 35, '%', v => saveCustomAppearance({ bgDim: v })),
      makeRange('Background blur', 0, 20, customApp.bgBlur ?? 0, 'px', v => saveCustomAppearance({ bgBlur: v })),
      makeRange('Message box opacity', 0, 100, customApp.msgOpacity ?? 100, '%', v => saveCustomAppearance({ msgOpacity: v })),
      makeRange('Sidebar & panel opacity', 20, 100, customApp.panelOpacity ?? 100, '%', v => saveCustomAppearance({ panelOpacity: v })),
      makeRange('Prose text opacity', 50, 100, customApp.textOpacity ?? 100, '%', v => saveCustomAppearance({ textOpacity: v })),
      makeRange('UI glass blur (backdrop blur on cards/sidebars)', 0, 20, customApp.uiBlur ?? 0, 'px', v => saveCustomAppearance({ uiBlur: v })),
      resetAllAppBtn
    );

    const codeDetails = document.createElement('details'); codeDetails.className = 'appearance-details';
    const codeSum = document.createElement('summary'); codeSum.textContent = 'Custom CSS & HTML';
    codeDetails.append(codeSum);
    const codeNote = document.createElement('p');
    codeNote.style.cssText = 'font-size:12px;color:var(--dim);margin:0 0 8px;line-height:1.45';
    codeNote.textContent = 'Inject your own CSS rules (<style id="kuro-custom-css">) and optional HTML markup (<div id="kuro-custom-html">) locally in this browser. Saved across reloads.';
    const cssArea = document.createElement('textarea');
    cssArea.rows = 7;
    cssArea.style.cssText = 'font-family:monospace;font-size:12px';
    cssArea.placeholder = '/* Example:\n.msg.narrator { border-left: 3px solid var(--accent); }\nbody { font-family: Georgia, serif; }\n*/';
    cssArea.value = customApp.customCss || '';
    const htmlArea = document.createElement('textarea');
    htmlArea.rows = 5;
    htmlArea.style.cssText = 'font-family:monospace;font-size:12px';
    htmlArea.placeholder = '<!-- Optional custom HTML overlay / widgets / links -->';
    htmlArea.value = customApp.customHtml || '';
    const codeStatus = document.createElement('div');
    codeStatus.style.cssText = 'font-size:11px;color:var(--green);min-height:16px;margin-top:4px';
    const codeBtnRow = document.createElement('div');
    codeBtnRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:6px';
    const saveCodeBtn = command('Apply & Save CSS / HTML', async () => {
      saveCustomAppearance({ customCss: cssArea.value, customHtml: htmlArea.value });
      codeStatus.style.color = 'var(--green)';
      codeStatus.textContent = 'Custom CSS / HTML applied and saved.';
    });
    const exportCssBtn = command('Export .css', async () => {
      const cssText = cssArea.value || '';
      if (!cssText.trim()) {
        codeStatus.style.color = 'var(--dim)';
        codeStatus.textContent = 'Nothing to export — Custom CSS is empty.';
        return;
      }
      const blob = new Blob([cssText], { type: 'text/css;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kuro-custom-theme.css';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      codeStatus.style.color = 'var(--green)';
      codeStatus.textContent = 'Exported kuro-custom-theme.css ✓';
    });
    const cssFileInput = document.createElement('input');
    cssFileInput.type = 'file';
    cssFileInput.accept = '.css,text/css,text/plain';
    cssFileInput.style.display = 'none';
    cssFileInput.onchange = async () => {
      const file = cssFileInput.files?.[0];
      cssFileInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        cssArea.value = text;
        saveCustomAppearance({ customCss: text, customHtml: htmlArea.value });
        codeStatus.style.color = 'var(--green)';
        codeStatus.textContent = `Imported ${file.name} (${text.length} chars) and applied ✓`;
      } catch (err) {
        codeStatus.style.color = '#fca5a5';
        codeStatus.textContent = `Import failed: ${err.message}`;
      }
    };
    const importCssBtn = command('Import .css', async () => {
      cssFileInput.click();
    });
    const clearCodeBtn = command('Clear CSS / HTML', async () => {
      cssArea.value = ''; htmlArea.value = '';
      saveCustomAppearance({ customCss: '', customHtml: '' });
      codeStatus.style.color = 'var(--dim)';
      codeStatus.textContent = 'Cleared custom CSS / HTML.';
    });
    codeBtnRow.append(saveCodeBtn, exportCssBtn, importCssBtn, clearCodeBtn, cssFileInput);
    codeDetails.append(
      codeNote,
      field('Custom CSS', cssArea),
      field('Custom HTML', htmlArea),
      codeBtnRow,
      codeStatus
    );

    appearance.append(colorDetails, bgDetails, codeDetails);

    const notifSection = section('Notifications & Sound');
    const notifCfg = loadNotificationSettings();
    const toastToggle = document.createElement('input');
    toastToggle.type = 'checkbox';
    toastToggle.checked = notifCfg.toast !== false;
    const toastLbl = document.createElement('label');
    toastLbl.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12.5px;margin-bottom:6px;cursor:pointer';
    toastLbl.append(toastToggle, document.createTextNode('Show small toast notification when a reply finishes generating'));
    toastToggle.onchange = () => saveNotificationSettings({ toast: toastToggle.checked });

    const soundToggle = document.createElement('input');
    soundToggle.type = 'checkbox';
    soundToggle.checked = Boolean(notifCfg.sound);
    const soundLbl = document.createElement('label');
    soundLbl.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12.5px;margin-bottom:8px;cursor:pointer';
    soundLbl.append(soundToggle, document.createTextNode('Play sound notification when a reply finishes generating'));
    soundToggle.onchange = () => saveNotificationSettings({ sound: soundToggle.checked });

    const soundRow = document.createElement('div');
    soundRow.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:4px';
    const presetSel = select([
      ['chime', 'Soft Chime'],
      ['bell', 'Bell Ding'],
      ['ping', 'Sci-Fi Ping'],
      ['pop', 'Double Pop'],
    ], notifCfg.soundPreset || 'chime');
    presetSel.style.width = 'auto';
    presetSel.onchange = () => saveNotificationSettings({ soundPreset: presetSel.value });
    const volRange = document.createElement('input');
    volRange.type = 'range'; volRange.min = '5'; volRange.max = '100'; volRange.value = String(notifCfg.soundVolume ?? 50);
    volRange.style.width = '110px';
    const volVal = document.createElement('span');
    volVal.style.cssText = 'font-size:11px;color:var(--dim);min-width:34px';
    volVal.textContent = `${volRange.value}%`;
    volRange.oninput = () => {
      volVal.textContent = `${volRange.value}%`;
      saveNotificationSettings({ soundVolume: Number(volRange.value) });
    };
    const testSoundBtn = command('Test Sound', async () => {
      playReplyNotificationSound(presetSel.value, Number(volRange.value));
      showToast('Reply finished generating ✓', 'success');
    });
    soundRow.append(document.createTextNode('Tone:'), presetSel, document.createTextNode('Volume:'), volRange, volVal, testSoundBtn);
    notifSection.append(toastLbl, soundLbl, soundRow);

    const personasSection = section('Personas');
    personasSection.append(command('Add persona', () => editPersona()));
    const savedPersonas = await api('/api/personas').catch(() => []);
    if (!savedPersonas.length) {
      const none = document.createElement('p'); none.style.cssText = 'font-size:12px;color:var(--dim)'; none.textContent = 'No saved personas yet.';
      personasSection.append(none);
    }
    for (const p of savedPersonas) {
      const row = document.createElement('div'); row.className = 'connection-row';
      const titleWrap = document.createElement('div');
      titleWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap';
      if (p.avatar) {
        const av = document.createElement('img');
        av.src = p.avatar; av.alt = p.name;
        av.className = 'avatar-thumb';
        titleWrap.append(av);
      }
      if (p.dialogueColor) {
        const sw = document.createElement('span');
        sw.style.cssText = `width:10px;height:10px;border-radius:50%;display:inline-block;background:${p.dialogueColor};border:1px solid var(--border)`;
        sw.title = 'Dialogue color: ' + p.dialogueColor;
        titleWrap.append(sw);
      }
      const title = document.createElement('strong'); title.textContent = p.name;
      titleWrap.append(title);
      for (const tag of (p.tags || [])) {
        const badge = document.createElement('span');
        badge.className = 'persona-tag-pill';
        badge.textContent = tag;
        titleWrap.append(badge);
      }
      const detail = document.createElement('span'); detail.className = 'connection-url'; detail.textContent = (p.description || '').slice(0, 120) || '(no description)';
      row.append(titleWrap, detail, command('Edit', () => editPersona(p)), command('Delete', async () => {
        if (!confirm(`Delete persona "${p.name}"?`)) return;
        await api('/api/personas/' + encodeURIComponent(p.id), 'DELETE');
        await renderSettings();
      }));
      personasSection.append(row);
    }

    const data=section('Presets');
    const presetExportRow = document.createElement('div');
    presetExportRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px';
    const presetList = await api('/api/presets').catch(() => []);
    const singleSel = select(presetList.map(p => [p.toolName, `${p.name} (${p.toolName})`]), presetList[0]?.toolName || 'generate-reply');
    singleSel.style.maxWidth = '280px';
    presetExportRow.append(
      command('Export all presets', exportPresets),
      singleSel,
      command('Export selected preset', () => exportSinglePreset(singleSel.value))
    );
    data.append(presetExportRow);
    const upload=input('','file'); upload.accept='.json'; upload.onchange=()=>importPresets(upload); data.append(field('Import presets (single or all — auto-saves last 3 versions)',upload));

    const pipelineSection = section('Pipeline & Streaming');
    const popts = serverConfig.pipelineOptions || { enableReconcileEquipment: false, reviewMode: 'off', useTwoCallStartup: true, streamReplies: true, summarizeOnSceneChange: false };
    const savePopts = async (patch) => {
      const next = { ...(serverConfig.pipelineOptions || popts), ...patch };
      await api('/api/config', 'PATCH', { pipelineOptions: next });
      serverConfig.pipelineOptions = next;
    };
    const streamToggle = input('', 'checkbox'); streamToggle.checked = popts.streamReplies !== false;
    streamToggle.onchange = () => savePopts({ streamReplies: streamToggle.checked });
    const twoCallToggle = input('', 'checkbox'); twoCallToggle.checked = popts.useTwoCallStartup !== false;
    twoCallToggle.onchange = () => savePopts({ useTwoCallStartup: twoCallToggle.checked });
    const sumSceneToggle = input('', 'checkbox'); sumSceneToggle.checked = !!popts.summarizeOnSceneChange;
    sumSceneToggle.onchange = () => savePopts({ summarizeOnSceneChange: sumSceneToggle.checked });
    const reconcileToggle = input('', 'checkbox'); reconcileToggle.checked = !!popts.enableReconcileEquipment;
    reconcileToggle.onchange = () => savePopts({ enableReconcileEquipment: reconcileToggle.checked });
    const reviewSelect = select([
      ['off', 'Off (fastest — 2-call turn)'],
      ['warn', 'Warn only (never discards reply)'],
      ['strict', 'Strict veto (rejects turn on issues)'],
    ], popts.reviewMode || 'off');
    reviewSelect.onchange = () => savePopts({ reviewMode: reviewSelect.value });
    pipelineSection.append(
      field('Stream replies live (SSE, hides <thinking> & <proposed_changes>)', streamToggle),
      field('2-Call Startup (bootstrap-world → generate-opening)', twoCallToggle),
      field('Auto-summarize on scene/location change (off = summarize only at recentTurns or End Scene)', sumSceneToggle),
      field('Enable separate reconcile-equipment stage', reconcileToggle),
      field('Turn review stage', reviewSelect)
    );

    const geminiDefSection = section('Gemini Prefill Defaults (kuro_prefill)');
    const gNote = document.createElement('p');
    gNote.style.cssText = 'font-size:12px;color:var(--dim);margin-bottom:8px';
    gNote.textContent = 'Shared defaults inherited by every Gemini preset unless that preset switches to "Custom override".';
    geminiDefSection.append(gNote);
    const saveGlobalGp = async (patch) => {
      const next = { ...(serverConfig.geminiPrefillDefaults || {}), ...patch };
      await api('/api/config', 'PATCH', { geminiPrefillDefaults: next });
      serverConfig.geminiPrefillDefaults = next;
    };
    geminiDefSection.append(buildGeminiPrefillControls(serverConfig.geminiPrefillDefaults || {}, saveGlobalGp));

    // Collapsible Advanced Settings (hidden by default for niche tuning like local AI timeouts)
    const advDetails = document.createElement('details');
    advDetails.className = 'advanced-settings';
    const advSum = document.createElement('summary');
    advSum.textContent = 'Advanced Settings';
    advDetails.append(advSum);
    const advNote = document.createElement('p');
    advNote.style.cssText = 'font-size:12px;color:var(--dim);margin:0 0 10px;line-height:1.45';
    advNote.textContent = 'Niche runtime controls (e.g. raising client request timeout for slow local LLMs).';
    advDetails.append(advNote);
    const advOpts = serverConfig.advancedOptions || {};
    const timeoutInput = input(String(advOpts.requestTimeoutSec ?? 300), 'number');
    timeoutInput.min = '30'; timeoutInput.max = '3600'; timeoutInput.step = '10';
    const advStatus = document.createElement('div');
    advStatus.style.cssText = 'font-size:11px;color:var(--green);min-height:16px;margin-top:4px';
    const saveTimeoutBtn = command('Save Advanced Settings', async () => {
      const sec = Math.max(30, Math.min(3600, Math.round(Number(timeoutInput.value) || 300)));
      timeoutInput.value = String(sec);
      const next = { ...(serverConfig.advancedOptions || {}), requestTimeoutSec: sec };
      await api('/api/config', 'PATCH', { advancedOptions: next });
      serverConfig.advancedOptions = next;
      advStatus.style.color = 'var(--green)';
      advStatus.textContent = `Saved — request timeout set to ${sec}s.`;
    });
    const userDlgOnlyCb = input('', 'checkbox');
    userDlgOnlyCb.checked = localStorage.getItem('kuro-user-color-dialogue-only') === '1';
    userDlgOnlyCb.onchange = () => {
      localStorage.setItem('kuro-user-color-dialogue-only', userDlgOnlyCb.checked ? '1' : '0');
      applySavedAppearance();
    };
    const disableMdCodeCb = input('', 'checkbox');
    disableMdCodeCb.checked = localStorage.getItem('kuro-disable-md-code') === '1';
    disableMdCodeCb.onchange = () => {
      localStorage.setItem('kuro-disable-md-code', disableMdCodeCb.checked ? '1' : '0');
      if (typeof activeSession !== 'undefined' && activeSession && typeof renderSavedChat === 'function') renderSavedChat();
    };
    const dlgOffsetCb = input('', 'checkbox');
    dlgOffsetCb.checked = localStorage.getItem('kuro-dlg-avatar-offset') === '1';
    dlgOffsetCb.onchange = () => {
      localStorage.setItem('kuro-dlg-avatar-offset', dlgOffsetCb.checked ? '1' : '0');
      applySavedAppearance();
    };
    advDetails.append(
      field('Only color {{user}} dialogue (leave *italic actions* uncolored)', userDlgOnlyCb),
      field('Dialogue icon text offset (float icon so line spacing stays uniform at large icon sizes)', dlgOffsetCb),
      field('Disable Markdown code blocks/spans (` and ``` — prevents breaking kaomojis)', disableMdCodeCb),
      field('Request / Stream Timeout (seconds, 30–3600, default 300)', timeoutInput),
      saveTimeoutBtn,
      advStatus
    );
    root.append(advDetails);
  } catch(e) { error.textContent=e.message; }
}

function editConnection(id) {
  const existing = connectionCatalog[id];
  const profile = existing || { name:'New connection',provider:'google',baseUrl:'',auth:'auto',modelsPath:'/models' };
  const root=editorModal(existing?'Edit Connection':'Add Connection');
  const name=input(profile.name), provider=select([['google','Gemini native'],['anthropic','Anthropic native'],['openai','OpenAI Chat Completions'],['openai-responses','OpenAI Responses API (/responses)']],profile.provider);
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
  if(existing)document.getElementById('control-actions').append(command('Delete connection',async()=>{
    if(!confirm(`Delete connection "${existing.name}"?`))return;
    await api('/api/connections/'+encodeURIComponent(id),'DELETE');closeModal();await renderSettings();
  }));
}

async function pingModel(modelId, statusEl) {
  if (!modelId) return;
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.style.color = 'var(--dim)';
    statusEl.textContent = `Pinging "${modelId}" with "Hello"...`;
  }
  try {
    const res = await fetch(`${API}/api/models/${encodeURIComponent(modelId)}/test`, { method: 'POST' });
    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    const sec = typeof data.latencyMs === 'number' ? `${(data.latencyMs / 1000).toFixed(2)}s` : '';
    if (res.ok && data.ok) {
      const preview = String(data.reply || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (statusEl) {
        statusEl.style.color = 'var(--green, #69c69d)';
        statusEl.textContent = `✓ OK (${sec}) — "${preview || '(empty)'}"`;
      }
    } else {
      const errMsg = data.error || `HTTP ${res.status}`;
      if (statusEl) {
        statusEl.style.color = '#fca5a5';
        statusEl.textContent = `✗ Failed${sec ? ` (${sec})` : ''}: ${errMsg}`;
      }
    }
  } catch (e) {
    if (statusEl) {
      statusEl.style.color = '#fca5a5';
      statusEl.textContent = `✗ Failed: ${e.message}`;
    }
  }
}

async function showPresetHistory(toolName) {
  const root = editorModal(`Preset History — ${toolName}`);
  root.textContent = 'Loading saved variations...';
  try {
    const data = await api(`/api/presets/${encodeURIComponent(toolName)}/history`);
    const versions = data.versions || [];
    root.replaceChildren();
    if (!versions.length) {
      const p = document.createElement('p');
      p.style.cssText = 'font-size:12px;color:var(--dim)';
      p.textContent = 'No previous variations saved yet. The last 3 variations are automatically saved whenever this preset is edited or overwritten.';
      root.append(p);
      return;
    }
    const intro = document.createElement('p');
    intro.style.cssText = 'font-size:12px;color:var(--dim);margin:0 0 10px';
    intro.textContent = `Showing the last ${versions.length} previous variation(s) (newest first). Restoring saves your current preset into History too, so nothing is lost.`;
    root.append(intro);
    for (const v of versions) {
      const card = document.createElement('div');
      card.style.cssText = 'border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:8px;background:var(--surface2);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap';
      const info = document.createElement('div');
      info.style.cssText = 'flex:1;min-width:220px';
      const when = v.savedAt ? new Date(v.savedAt).toLocaleString() : 'Unknown time';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:12px;font-weight:600;color:var(--text);margin-bottom:4px';
      title.textContent = `#${v.index + 1} · ${when} (${v.reason || 'edit'})`;
      const meta = document.createElement('div');
      meta.style.cssText = 'font-size:11px;color:var(--dim);margin-bottom:4px';
      meta.textContent = `${v.enabledCount}/${v.promptCount} prompts enabled · temp ${v.temperature ?? 1}`;
      const names = document.createElement('div');
      names.style.cssText = 'font-size:11px;color:var(--text2, var(--dim))';
      names.textContent = (v.promptNames || []).join(' → ') + (v.promptCount > (v.promptNames || []).length ? ' …' : '');
      info.append(title, meta, names);
      const restoreBtn = command('Restore', async () => {
        const res = await api(`/api/presets/${encodeURIComponent(toolName)}/history/${v.index}/restore`, 'POST');
        closeModal();
        if (res.preset) {
          presets[toolName] = res.preset;
          if (typeof syncPresetSidebarItem === 'function') syncPresetSidebarItem(res.preset);
          if (currentPresetTool === toolName) renderPresetEditor(res.preset);
          if (typeof showPresetStatus === 'function') showPresetStatus('✓ Restored previous variation');
        }
      });
      card.append(info, restoreBtn);
      root.append(card);
    }
  } catch (e) {
    root.textContent = 'Error loading history: ' + e.message;
  }
}

function editModel(id, suggested, connectionId) {
  const model=serverConfig.models[id] || { modelId:suggested||'',connection:connectionId||Object.keys(connectionCatalog)[0],context:100000,reasoning:false };
  const root=editorModal(id?'Edit Model':'Add Model');
  const alias=input(id||suggested||''); alias.disabled=!!id;
  const remote=input(model.modelId||id||'');
  const connection=select(Object.entries(connectionCatalog).map(([key,c])=>[key,c.name]),model.connection);
  const context=input(model.context,'number'), reasoning=input('','checkbox');reasoning.checked=model.reasoning;
  const pingStatus = document.createElement('div');
  pingStatus.style.cssText = 'font-size:11px;margin-top:6px;display:none;word-break:break-word';
  root.append(field('Model name in KuroEngine',alias),field('Provider model ID',remote),field('Connection',connection),field('Context size (tokens)',context),field('Reasoning model',reasoning), pingStatus);
  document.getElementById('control-actions').append(command('Save',async()=>{
    if(!alias.value.trim())throw new Error('Enter a model name');
    await api('/api/models/'+encodeURIComponent(alias.value.trim()),'PUT',{modelId:remote.value.trim(),connection:connection.value,context:Number(context.value),reasoning:reasoning.checked});
    closeModal();await renderSettings();
  }));
  if(id)document.getElementById('control-actions').append(command('Test Ping',()=>pingModel(id, pingStatus)));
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

function resizeAvatarFile(file, maxDim = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/webp', 0.85);
        if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', 0.85);
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function editPersona(existing) {
  const root = editorModal(existing ? 'Edit Persona' : 'Add Persona');
  const name = input(existing?.name || '');
  const tagsInput = input((existing?.tags || []).join(', '));
  tagsInput.placeholder = 'Human-only labels (e.g. fantasy, modern, priestess — never sent to AI)';
  let avatarData = existing?.avatar || '';
  const avatarRow = document.createElement('div');
  avatarRow.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap';
  const avPreview = document.createElement('img');
  avPreview.className = 'avatar-thumb-lg';
  avPreview.style.display = avatarData ? 'block' : 'none';
  if (avatarData) avPreview.src = avatarData;
  const avFile = input('', 'file'); avFile.accept = 'image/*';
  let avatarCleared = false;
  avFile.onchange = async () => {
    const f = avFile.files?.[0]; if (!f) return;
    try {
      avatarData = await resizeAvatarFile(f, 256);
      avatarCleared = false;
      avPreview.src = avatarData; avPreview.style.display = 'block';
    } catch (e) { showControlError(e.message); }
  };
  const clearAvBtn = command('Clear Avatar', async () => { avatarData = ''; avatarCleared = true; avPreview.src = ''; avPreview.style.display = 'none'; avFile.value = ''; });
  avatarRow.append(avPreview, avFile, clearAvBtn);

  let colorVal = existing?.dialogueColor || '';
  const colorRow = document.createElement('div');
  colorRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
  const colorToggle = input('', 'checkbox'); colorToggle.checked = Boolean(colorVal);
  const colorPicker = input(colorVal || '#e07a9a', 'color');
  colorPicker.disabled = !colorToggle.checked;
  colorToggle.onchange = () => { colorPicker.disabled = !colorToggle.checked; colorVal = colorToggle.checked ? colorPicker.value : ''; };
  colorPicker.oninput = () => { if (colorToggle.checked) colorVal = colorPicker.value; };
  const colorLbl = document.createElement('span'); colorLbl.style.cssText = 'font-size:12px;color:var(--dim)'; colorLbl.textContent = 'Enable fixed dialogue color';
  colorRow.append(colorToggle, colorLbl, colorPicker);

  const desc = document.createElement('textarea');
  desc.rows = 6;
  desc.placeholder = 'Appearance (metric cm/kg), background, personality, starting H-details...';
  desc.value = existing?.description || '';
  root.append(
    field('Persona Name', name),
    field('Avatar (optional, auto-resized to 256px)', avatarRow),
    field('Dialogue Color (optional, fixed text color for this character)', colorRow),
    field('Tags (human-only, comma-separated)', tagsInput),
    field('Persona Description', desc)
  );
  let syncActiveToggle = null;
  if (typeof activeSession !== 'undefined' && activeSession?.player && !busy) {
    const activePlayerName = (activeSession.player.name || '').trim().toLowerCase();
    const matchesActive = Boolean(activePlayerName && existing?.name && activePlayerName === existing.name.trim().toLowerCase());
    syncActiveToggle = input('', 'checkbox');
    syncActiveToggle.checked = Boolean(matchesActive);
    const syncRow = document.createElement('label');
    syncRow.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12px;margin-top:8px;cursor:pointer';
    syncRow.append(syncActiveToggle, document.createTextNode(`Also apply avatar & dialogue color to active RP player (${activeSession.player.name})`));
    root.append(syncRow);
  }
  document.getElementById('control-actions').append(command('Save', async () => {
    if (!name.value.trim()) throw new Error('Persona name is required');
    const tags = tagsInput.value.split(',').map(t => t.trim()).filter(Boolean);
    const nextColor = colorToggle.checked ? colorPicker.value : '';
    const payload = {
      name: name.value.trim(),
      description: desc.value,
      tags,
      avatar: avatarData,
      dialogueColor: nextColor,
    };
    if (existing) {
      await api('/api/personas/' + encodeURIComponent(existing.id), 'PUT', payload);
    } else {
      await api('/api/personas', 'POST', payload);
    }
    if (syncActiveToggle?.checked && typeof activeSession !== 'undefined' && activeSession?.player && !busy) {
      const updatedPlayer = structuredClone(activeSession.player);
      if (avatarData) updatedPlayer.avatar = avatarData;
      else if (avatarCleared) delete updatedPlayer.avatar;
      if (nextColor) updatedPlayer.dialogueColor = nextColor; else delete updatedPlayer.dialogueColor;
      activeSession = await api(`/api/sessions/${activeSession.id}/systems`, 'PATCH', {
        revision: activeSession.revision,
        player: updatedPlayer,
      });
      if (typeof renderSession === 'function') renderSession();
      if (typeof renderSavedChat === 'function') renderSavedChat();
    }
    closeModal();
    await renderSettings();
  }));
}

const DEFAULT_GEMINI_TOOL_DESC = 'The tool result is assistant text that has already been emitted at the start of this reply. Continue writing immediately from the exact end of the tool result without repeating it, acknowledging the tool call, or restarting the scene.';

function buildGeminiPrefillControls(gp, saveGp) {
  const wrap = document.createElement('div');
  const gpEnabled = input('', 'checkbox'); gpEnabled.checked = !!gp.enabled; gpEnabled.onchange = () => saveGp({ enabled: gpEnabled.checked });
  const gpMode = select([
    ['auto', 'Auto (pool → cached → skip_validator)'],
    ['custom', 'Custom Pool (random rotation)'],
    ['real_or_protobuf', 'Cached Real → Protobuf'],
    ['protobuf', 'Synthetic Protobuf'],
    ['skip_validator', 'skip_thought_signature_validator'],
    ['context_engineering', 'context_engineering_is_the_way_to_go'],
  ], gp.mode || 'auto');
  gpMode.onchange = () => saveGp({ mode: gpMode.value });
  const gpPool = document.createElement('textarea');
  gpPool.rows = 3; gpPool.placeholder = 'One thoughtSignature per line (# or // comments ignored; supports "1st reply ..." prefixes)';
  gpPool.value = gp.signaturePool || '';
  gpPool.onchange = () => saveGp({ signaturePool: gpPool.value });
  const gpAutoHarvest = input('', 'checkbox');
  gpAutoHarvest.checked = !!gp.autoHarvestToPool;
  gpAutoHarvest.onchange = () => saveGp({ autoHarvestToPool: gpAutoHarvest.checked });

  const gpUsePre = input('', 'checkbox');
  gpUsePre.checked = gp.usePreFunctionMessage ?? Boolean(gp.preFunctionMessage?.trim());
  const gpPreRole = select([
    ['assistant', 'Assistant (model)'],
    ['user', 'User'],
    ['system', 'System'],
  ], gp.preFunctionMessageRole || 'assistant');
  const gpMergePre = input('', 'checkbox');
  gpMergePre.checked = gp.mergePreFunctionAssistant !== false;
  const gpPreMsg = document.createElement('textarea');
  gpPreMsg.rows = 2;
  gpPreMsg.placeholder = 'Optional text sent right before the synthetic functionCall';
  gpPreMsg.value = gp.preFunctionMessage || '';

  const syncPreUi = () => {
    const active = gpUsePre.checked;
    gpPreRole.disabled = !active;
    gpPreMsg.disabled = !active;
    gpMergePre.disabled = !active || gpPreRole.value !== 'assistant';
  };
  gpUsePre.onchange = () => { syncPreUi(); saveGp({ usePreFunctionMessage: gpUsePre.checked }); };
  gpPreRole.onchange = () => { syncPreUi(); saveGp({ preFunctionMessageRole: gpPreRole.value }); };
  gpMergePre.onchange = () => saveGp({ mergePreFunctionAssistant: gpMergePre.checked });
  gpPreMsg.onchange = () => saveGp({ preFunctionMessage: gpPreMsg.value });
  syncPreUi();

  const gpDecl = input('', 'checkbox'); gpDecl.checked = !!gp.includeToolDeclaration;
  gpDecl.onchange = () => saveGp({ includeToolDeclaration: gpDecl.checked });
  const gpToolName = input(gp.toolName || 'kuro_prefill');
  gpToolName.placeholder = 'kuro_prefill';
  gpToolName.onchange = () => saveGp({ toolName: gpToolName.value });
  const gpToolDesc = document.createElement('textarea');
  gpToolDesc.rows = 2;
  gpToolDesc.placeholder = DEFAULT_GEMINI_TOOL_DESC;
  gpToolDesc.value = gp.toolDescription || DEFAULT_GEMINI_TOOL_DESC;
  gpToolDesc.onchange = () => saveGp({ toolDescription: gpToolDesc.value });
  const gpStatus = document.createElement('div');
  gpStatus.style.cssText = 'font-size:11px;color:var(--dim);margin-top:4px';
  const gpBtns = document.createElement('div');
  gpBtns.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px';
  const collectAll = () => ({
    enabled: gpEnabled.checked,
    mode: gpMode.value,
    signaturePool: gpPool.value,
    autoHarvestToPool: gpAutoHarvest.checked,
    usePreFunctionMessage: gpUsePre.checked,
    preFunctionMessageRole: gpPreRole.value,
    mergePreFunctionAssistant: gpMergePre.checked,
    preFunctionMessage: gpPreMsg.value,
    includeToolDeclaration: gpDecl.checked,
    toolName: gpToolName.value.trim() || 'kuro_prefill',
    toolDescription: gpToolDesc.value,
  });
  const saveAllBtn = command('Save Prefill Settings', async () => {
    await saveGp(collectAll());
    gpStatus.textContent = '✓ Saved Gemini prefill settings';
    gpStatus.style.color = 'var(--green,#69c69d)';
  });
  saveAllBtn.classList.add('btn-accent');
  gpBtns.append(
    saveAllBtn,
    command('Fetch Real Signature', async () => {
      gpStatus.textContent = 'Fetching real signature...';
      const res = await api('/api/signatures/fetch', 'POST', {});
      if (res.warning) gpStatus.textContent = '⚠ ' + res.warning;
      else if (res.signature) {
        gpPool.value = (gpPool.value.trim() ? gpPool.value.trim() + '\n' : '') + res.signature;
        await saveGp({ signaturePool: gpPool.value });
        gpStatus.textContent = `✓ Harvested & cached (${res.length} chars)`;
      }
    }),
    command('+ Gemini Protobuf', async () => {
      const res = await api('/api/signatures/protobuf', 'POST', { type: 'gemini' });
      gpPool.value = (gpPool.value.trim() ? gpPool.value.trim() + '\n' : '') + res.signature;
      await saveGp({ signaturePool: gpPool.value });
      gpStatus.textContent = `Added protobuf signature (${res.signature.length} chars)`;
    }),
    command('Clear Cache', async () => {
      await api('/api/signatures', 'DELETE');
      gpStatus.textContent = 'Cleared cached thought signatures.';
    })
  );
  wrap.append(
    field('Use kuro_prefill tool call', gpEnabled),
    field('Signature mode', gpMode),
    field('Signature pool', gpPool),
    field('Auto-harvest real signatures to pool', gpAutoHarvest),
    field('Use pre-function message', gpUsePre),
    field('Pre-function message role', gpPreRole),
    field('Merge pre-function into assistant tool-call turn', gpMergePre),
    field('Pre-function text', gpPreMsg),
    field('Declare tool in tools[]', gpDecl),
    field('Tool name', gpToolName),
    field('Tool declaration description', gpToolDesc),
    gpBtns,
    gpStatus
  );
  return wrap;
}

function resolvePresetProviderInfo(toolName, preset, cfg) {
  if (!cfg || !cfg.models) return null;
  const fallbackTool = toolName === 'bootstrap-world' ? 'generate-world'
    : toolName === 'generate-opening' ? 'generate-reply'
    : toolName === 'initialize-player' ? 'generate-characters'
    : toolName === 'initialize-scene' ? 'generate-locations'
    : ['update-framework', 'review-turn', 'summarize-scene', 'reconcile-equipment'].includes(toolName) ? 'update-world'
    : 'generate-reply';
  const modelKey = (preset?.modelOverride && cfg.models[preset.modelOverride])
    ? preset.modelOverride
    : (cfg.toolModels?.[toolName] && cfg.models[cfg.toolModels[toolName]])
      ? cfg.toolModels[toolName]
      : (cfg.toolModels?.[fallbackTool] && cfg.models[cfg.toolModels[fallbackTool]])
        ? cfg.toolModels[fallbackTool]
        : Object.keys(cfg.models)[0];
  const model = modelKey ? cfg.models[modelKey] : null;
  const conn = model?.connection ? cfg.connections?.[model.connection] : null;
  const provider = conn?.provider || (model?.endpoint === 'google' ? 'google' : model?.endpoint === 'anthropic' ? 'anthropic' : 'openai');
  const remoteModel = model?.modelId || modelKey || '';
  const isReasoningOpenAI = !!(model?.reasoning || /(?:^|\/)(?:o1|o3|o4|gpt-5|gpt-6)/i.test(remoteModel));
  const labels = {
    google: 'Google Gemini',
    anthropic: 'Anthropic (Claude)',
    'openai-responses': 'OpenAI Responses (GPT)',
    openai: 'OpenAI Chat Completions',
  };
  return { modelKey, remoteModel, model, conn, provider, isReasoningOpenAI, providerLabel: labels[provider] || provider };
}

const basePresetEditor = renderPresetEditor;
renderPresetEditor = function(preset) {
  basePresetEditor(preset);
  const root=document.createElement('div');root.className='preset-generation';
  const modelBanner=document.createElement('div');
  modelBanner.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 10px;margin-bottom:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface2);font-size:11px';
  const modelBannerText=document.createElement('span');
  modelBannerText.style.color='var(--dim)';
  modelBannerText.textContent='Resolving assigned model...';
  const modelBannerActions=document.createElement('div');
  modelBannerActions.style.cssText='display:flex;gap:6px;align-items:center;flex-wrap:wrap';
  const modelPingStatus=document.createElement('div');
  modelPingStatus.style.cssText='width:100%;font-size:11px;display:none;word-break:break-word';
  const pingAssignedBtn=command('Test Ping',async()=>{
    const info = resolvePresetProviderInfo(preset.toolName, preset, serverConfig);
    if(!info?.modelKey){ modelPingStatus.style.display='block'; modelPingStatus.style.color='#fca5a5'; modelPingStatus.textContent='No model assigned.'; return; }
    await pingModel(info.modelKey, modelPingStatus);
  });
  const changeModelBtn=command('Change model in Settings',()=>switchTab('settings'));
  modelBannerActions.append(pingAssignedBtn, changeModelBtn);
  modelBanner.append(modelBannerText, modelBannerActions, modelPingStatus);

  const prefix=document.createElement('textarea');prefix.id='start-reply-with';prefix.rows=2;prefix.value=preset.startReplyWith||'';
  prefix.onchange=()=>updatePresetField('startReplyWith',prefix.value);
  const showPrefix=input('','checkbox');showPrefix.id='preset-show-prefix';showPrefix.checked=preset.showReplyPrefix??false;showPrefix.onchange=()=>updatePresetField('showReplyPrefix',showPrefix.checked);
  const chatMode=select([['messages','Real alternating turns (ST-style)'],['block','Single formatted text block']],preset.chatHistoryMode||(preset.toolName==='generate-reply'?'messages':'block'));
  chatMode.id='preset-chat-mode';
  chatMode.onchange=()=>updatePresetField('chatHistoryMode',chatMode.value);
  const streamMode=select([['inherit','Inherit global Settings default'],['on','Enabled (SSE streaming)'],['off','Disabled (non-streaming)']],preset.stream===true?'on':preset.stream===false?'off':'inherit');
  streamMode.id='preset-stream';
  streamMode.onchange=()=>updatePresetField('stream',streamMode.value==='inherit'?undefined:streamMode.value==='on');
  const replaceUserSpaces=input('','checkbox');replaceUserSpaces.id='preset-replace-user-spaces';replaceUserSpaces.checked=!!preset.replaceUserSpaces;
  replaceUserSpaces.onchange=()=>updatePresetField('replaceUserSpaces',replaceUserSpaces.checked);
  const userSpaceChar=input(preset.userSpaceChar||'\u3164');
  userSpaceChar.id='preset-user-space-char';
  userSpaceChar.style.width='64px';
  userSpaceChar.title='Replacement character for spaces in {{user}} turns (default U+3164 Hangul Filler)';
  userSpaceChar.onchange=()=>updatePresetField('userSpaceChar',userSpaceChar.value||'\u3164');

  const providerSlot=document.createElement('div');
  providerSlot.id='preset-provider-controls';
  const actionsRow=document.createElement('div');
  actionsRow.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-top:8px';
  const historyBtn = command('History', () => showPresetHistory(preset.toolName));
  api(`/api/presets/${encodeURIComponent(preset.toolName)}/history`).then(d => {
    const n = (d.versions || []).length;
    historyBtn.textContent = n ? `History (${n})` : 'History';
  }).catch(() => {});
  const singleImportInput = input('', 'file');
  singleImportInput.accept = '.json';
  singleImportInput.style.display = 'none';
  singleImportInput.onchange = () => importPresets(singleImportInput);
  actionsRow.append(
    command('Prompt variables & templates',showVariables),
    command('Preview assembled prompt',()=>previewAssembledPrompt(preset.toolName)),
    command('Export preset',()=>exportSinglePreset(preset.toolName)),
    command('Import preset',()=>singleImportInput.click()),
    historyBtn,
    singleImportInput
  );

  root.append(
    modelBanner,
    field('Start reply with',prefix),
    field('Show reply prefix',showPrefix),
    field('Streaming',streamMode),
    field('Chat history format',chatMode),
    field('Replace spaces in {{user}} turns (prompt-only)',replaceUserSpaces),
    field('User space replacement char',userSpaceChar),
    providerSlot,
    actionsRow
  );

  const renderProviderSection = (cfg) => {
    if (currentPresetTool !== preset.toolName) return;
    const info = resolvePresetProviderInfo(preset.toolName, preset, cfg);
    const provider = info?.provider || 'openai';
    const topKWrap = document.getElementById('preset-top-k-wrap');
    if (topKWrap) topKWrap.style.display = (provider === 'google' || provider === 'anthropic') ? 'inline-flex' : 'none';
    const ctxWinEl = document.getElementById('preset-context-window');
    if (ctxWinEl) {
      const inherited = info?.model?.context || 200000;
      ctxWinEl.placeholder = `${inherited.toLocaleString()} (model)`;
      ctxWinEl.title = `Prompt context window in tokens. Leave blank to inherit the assigned model's context size (${inherited.toLocaleString()} tokens).`;
    }

    if (info?.modelKey) {
      modelBannerText.replaceChildren();
      const lbl = document.createElement('span');
      lbl.textContent = 'Model: ';
      const modelSel = select(Object.keys(cfg.models).map(id => [id, id]), info.modelKey);
      modelSel.style.cssText = 'background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:3px 6px;color:var(--text);font-size:11px;margin:0 6px 0 2px';
      modelSel.onchange = async () => {
        try {
          await api('/api/config', 'PATCH', { toolModels: { [preset.toolName]: modelSel.value } });
          serverConfig.toolModels = { ...(serverConfig.toolModels || {}), [preset.toolName]: modelSel.value };
          if (typeof showPresetStatus === 'function') showPresetStatus(`✓ Model -> ${modelSel.value}`);
          renderProviderSection(serverConfig);
        } catch (e) {
          if (typeof showPresetStatus === 'function') showPresetStatus('Error: ' + e.message, true);
        }
      };
      const meta = document.createElement('span');
      meta.innerHTML = (info.remoteModel && info.remoteModel !== info.modelKey ? `(${esc(info.remoteModel)}) ` : '')
        + `· <span style="color:var(--accent);font-weight:600">${esc(info.providerLabel)}</span>`;
      modelBannerText.append(lbl, modelSel, meta);
    } else {
      modelBannerText.textContent = 'No model assigned yet — configure one in Settings.';
    }

    providerSlot.replaceChildren();
    const section = document.createElement('div');
    section.style.cssText = 'margin-top:8px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface2)';
    const title = document.createElement('div');
    title.style.cssText = 'font-size:11px;font-weight:600;color:var(--accent);margin-bottom:6px;text-transform:uppercase;letter-spacing:.3px';
    title.textContent = `${info?.providerLabel || provider} Settings`;
    section.append(title);

    if (provider === 'google') {
      const reasoning=input('','checkbox');reasoning.id='preset-include-reasoning';reasoning.checked=preset.includeReasoning??false;reasoning.onchange=()=>updatePresetField('includeReasoning',reasoning.checked);
      const thinking=select([['none','Provider default'],['off','Off (thinkingBudget: 0)'],['minimal','Minimal'],['low','Low'],['medium','Medium'],['high','High']],preset.thinkingLevel||'none');
      thinking.id='preset-thinking-level';
      thinking.onchange=()=>updatePresetField('thinkingLevel',thinking.value);
      const safety=select([['OFF','Off'],['BLOCK_NONE','Block none'],['BLOCK_ONLY_HIGH','Block high'],['BLOCK_MEDIUM_AND_ABOVE','Block medium and high'],['BLOCK_LOW_AND_ABOVE','Block low and above']],preset.safetyThreshold||'OFF');
      safety.id='preset-safety-threshold';
      safety.onchange=()=>updatePresetField('safetyThreshold',safety.value);
      section.append(
        field('Include Gemini reasoning',reasoning),
        field('Gemini thinking level',thinking),
        field('Gemini safety filters',safety)
      );

      // Gemini Tool-Call Prefill (kuro_prefill) — inherits global Settings defaults unless Custom override is selected
      const gp = preset.geminiPrefill || {};
      const isCustom = gp.useCustom === true || (gp.useCustom === undefined && gp.enabled !== undefined);
      const saveGp = (patch) => updatePresetField('geminiPrefill', { ...(presets[currentPresetTool]?.geminiPrefill || {}), useCustom: true, ...patch });
      const gpDetails = document.createElement('details');
      gpDetails.style.cssText = 'margin-top:8px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--surface)';
      if (isCustom && gp.enabled) gpDetails.open = true;
      const gpSummary = document.createElement('summary');
      gpSummary.style.cssText = 'cursor:pointer;font-size:12px;font-weight:600;color:var(--accent)';
      gpSummary.textContent = `Gemini Tool-Call Prefill (kuro_prefill) — ${isCustom ? 'Custom override' : 'Using global Settings defaults'}`;
      gpDetails.append(gpSummary);

      const sourceSelect = select([
        ['default', 'Use global Settings defaults (shared across presets)'],
        ['custom', 'Custom override for this preset only'],
      ], isCustom ? 'custom' : 'default');
      const gpBody = document.createElement('div');
      const renderGpBody = () => {
        gpBody.replaceChildren();
        if (sourceSelect.value === 'custom') {
          gpBody.append(buildGeminiPrefillControls(presets[currentPresetTool]?.geminiPrefill || {}, saveGp));
        } else {
          const def = cfg?.geminiPrefillDefaults || {};
          const infoP = document.createElement('p');
          infoP.style.cssText = 'font-size:11px;color:var(--dim);margin:6px 0';
          infoP.textContent = def.enabled
            ? `Inheriting global defaults: enabled (${def.mode || 'auto'}), tool=${def.toolName || 'kuro_prefill'}, pre-function=${def.usePreFunctionMessage ? (def.preFunctionMessageRole || 'assistant') : 'off'}.`
            : 'Inheriting global defaults (currently disabled in Settings).';
          gpBody.replaceChildren(infoP, command('Edit Global Defaults in Settings', () => switchTab('settings')));
        }
      };
      sourceSelect.onchange = async () => {
        const custom = sourceSelect.value === 'custom';
        const nextGp = custom
          ? { ...(serverConfig?.geminiPrefillDefaults || {}), ...(presets[currentPresetTool]?.geminiPrefill || {}), useCustom: true }
          : { ...(presets[currentPresetTool]?.geminiPrefill || {}), useCustom: false };
        await updatePresetField('geminiPrefill', nextGp);
        gpSummary.textContent = `Gemini Tool-Call Prefill (kuro_prefill) — ${custom ? 'Custom override' : 'Using global Settings defaults'}`;
        renderGpBody();
      };
      gpDetails.append(field('Prefill config source', sourceSelect), gpBody);
      renderGpBody();
      section.append(gpDetails);
    } else if (provider === 'anthropic') {
      const anthropicThinkingVal = ['none','low','medium','high'].includes(preset.thinkingLevel) ? preset.thinkingLevel : 'none';
      const thinking=select([['none','Disabled'],['low','Low (1024 tokens)'],['medium','Medium (4096 tokens)'],['high','High (10000 tokens)']],anthropicThinkingVal);
      thinking.id='preset-thinking-level';
      thinking.onchange=()=>updatePresetField('thinkingLevel',thinking.value);
      const hint=document.createElement('div');
      hint.style.cssText='font-size:11px;color:var(--dim);margin-top:4px';
      hint.textContent='Uses Temperature, Top P, Top K, and Max Tokens. When Extended Thinking is enabled, Anthropic ignores temperature and ensures max_tokens exceeds the thinking budget.';
      section.append(field('Claude extended thinking',thinking), hint);
    } else if (provider === 'openai-responses') {
      const gptEffortVal = ['none','minimal','low','medium','high'].includes(preset.thinkingLevel) ? preset.thinkingLevel : 'none';
      const thinking=select([['none','Provider default'],['minimal','Minimal'],['low','Low'],['medium','Medium'],['high','High']],gptEffortVal);
      thinking.id='preset-thinking-level';
      thinking.onchange=()=>updatePresetField('thinkingLevel',thinking.value);
      const hint=document.createElement('div');
      hint.style.cssText='font-size:11px;color:var(--dim);margin-top:4px';
      hint.textContent = info?.isReasoningOpenAI
        ? 'Reasoning model detected (o1/o3/o4/gpt-5/gpt-6): /responses uses Reasoning Effort and Max Tokens (temperature & Top P are omitted).'
        : 'Standard /responses model: uses Temperature, Top P, and Max Tokens (Top K is not supported by OpenAI).';
      section.append(field('Reasoning effort',thinking), hint);
    } else {
      const hint=document.createElement('div');
      hint.style.cssText='font-size:11px;color:var(--dim)';
      hint.textContent='Generic OpenAI Chat Completions: uses Temperature, Top P, and Max Tokens. Gemini, Claude, and OpenAI Responses controls are hidden for this model.';
      section.append(hint);
    }

    providerSlot.append(section);
  };

  document.querySelector('.preset-header').after(root);
  if (serverConfig) {
    renderProviderSection(serverConfig);
  } else {
    api('/api/config').then(cfg => { serverConfig = cfg; renderProviderSection(cfg); }).catch(() => renderProviderSection(null));
  }
};

updatePresetField = async function(key,value) {
  const preset=presets[currentPresetTool];if(!preset)return;
  const next={...preset};
  if (value === undefined || (typeof value === 'number' && Number.isNaN(value))) delete next[key];
  else next[key] = value;
  try{
    await api('/api/presets/'+currentPresetTool,'PUT',next);
    presets[currentPresetTool]=next;
    if (typeof syncPresetSidebarItem === 'function') syncPresetSidebarItem(next);
    if (typeof showPresetStatus === 'function') showPresetStatus('✓ Saved');
  }catch(e){
    if (typeof showPresetStatus === 'function') showPresetStatus('Error: '+e.message,true);
    else showControlError(e.message);
  }
};
