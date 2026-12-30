// Render only at the display boundary; persisted narrative and outgoing prompts stay raw.
const AGE_MASK_MAP = {
  '⓪':'0','①':'1','②':'2','③':'3','④':'4','⑤':'5','⑥':'6','⑦':'7','⑧':'8','⑨':'9',
  '⑩':'10','⑪':'11','⑫':'12','⑬':'13','⑭':'14','⑮':'15','⑯':'16','⑰':'17','⑱':'18','⑲':'19','⑳':'20',
  '⓿':'0','❶':'1','❷':'2','❸':'3','❹':'4','❺':'5','❻':'6','❼':'7','❽':'8','❾':'9',
  '❿':'10','⓫':'11','⓬':'12','⓭':'13','⓮':'14','⓯':'15','⓰':'16','⓱':'17','⓲':'18','⓳':'19','⓴':'20',
};
function decodeAgeMaskDisplay(value) {
  const str = String(value ?? '');
  if (!str || !str.includes('¥')) return str;
  return str.replace(/¥\d+¥[\s\u3164]*\(([⓪①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳⓿❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴\s\u3164]+)\)/g, (_m, syms) => {
    let out = '';
    for (const ch of syms) {
      if (ch === ' ' || ch === '\u3164' || /\s/.test(ch)) continue;
      out += AGE_MASK_MAP[ch] ?? ch;
    }
    return out || _m;
  });
}

function protectKaomojisAndCode(source) {
  const codeTokens = [];
  const kaoTokens = [];
  const disableMdCode = typeof localStorage !== 'undefined' && localStorage.getItem('kuro-disable-md-code') === '1';
  // 1. Protect fenced code blocks, inline code (unless disabled in Advanced Settings), and real HTML tags from preprocessing.
  const codeOrTagRe = disableMdCode
    ? /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?\/?>/g
    : /```[\s\S]*?```|`[^`\n]+`|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?\/?>/g;
  let out = source.replace(codeOrTagRe, (m) => {
    const idx = codeTokens.length;
    codeTokens.push(m);
    return `\uE000CD${idx}\uE001`;
  });
  // 2. Protect kaomojis (parenthesized faces, shrug, and standalone ASCII/CJK emoticons)
  //    so marked/DOMPurify never mangle *, _, \, <, >, ~ inside them.
  const kaoRegex = new RegExp([
    String.raw`¯\\_\([^)\n]{1,20}\)_\/¯`,
    String.raw`[<>ヽヾ٩ง╰╭乁ノづつ⊂っ✧✦☆♡♪]*[\(（][^()（）\n]{1,28}[\)）][<>ﾉノงو╯╮厂づつ⊂っ✧✦☆♡♪~*;']*`,
    String.raw`(?<![\p{L}\p{N}])(?:[<>^~*oOxX0TQun;¬ಠ・\-=][_\.\-oOωд∀εз][<>^~*oOxX0TQun;¬ಠ・\-=][;']?)(?![\p{L}\p{N}])`,
  ].join('|'), 'gu');
  out = out.replace(kaoRegex, (match) => {
    // Reject pure repeated punctuation (e.g. "---" table dividers / HRs, "===", "***", "___")
    if (/^(.)\1+$/.test(match)) return match;
    // Only treat parenthesized matches as kaomojis if they actually look like a face/kaomoji
    // (contain face symbols or emoticon punctuation, not normal prose parentheticals like "(hello world)").
    if (/^[^()（）]*[\(（]/.test(match) && !match.includes('¯\\_')) {
      const inner = match.slice(match.search(/[\(（]/) + 1, match.search(/[\)）][^()（）]*$/));
      const hasKaoSymbol = /[°□▽ω≧≦・‿◕一；｀´`ツ益Д눈ಠ｡✿ﾟ益ﾉ¬^><*~]/.test(inner) ||
        /^[\s^><*~;_\.\-oOxX0TQ=+:\\/\\|'`]+$/.test(inner);
      if (!hasKaoSymbol) return match;
    }
    const idx = kaoTokens.length;
    kaoTokens.push(esc(match));
    return `\uE000KM${idx}\uE001`;
  });
  // 3. If Markdown code blocks/spans are disabled, shield remaining backticks so marked never turns ` or ``` into <code>/<pre>.
  if (disableMdCode && out.includes('`')) {
    out = out.replace(/`+/g, (m) => {
      const idx = kaoTokens.length;
      kaoTokens.push(esc(m));
      return `\uE000KM${idx}\uE001`;
    });
  }
  return { out, codeTokens, kaoTokens };
}

function fixNestedSingleAsterisks(line) {
  // Skip list items and horizontal rules
  if (/^\s*(?:\*\s*\*\s*\*|[-*+]\s+)/.test(line)) return line;
  // Find all single `*` (not part of `**` and not escaped `\*`)
  const stars = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && line[i + 1] === '*') { i++; continue; }
    if (line[i] === '*') {
      if (line[i + 1] === '*' || line[i - 1] === '*') continue;
      const prev = i > 0 ? line[i - 1] : '';
      const next = i + 1 < line.length ? line[i + 1] : '';
      const prevSpace = !prev || /[\s(\[{«"“'—–-]/.test(prev);
      const nextSpace = !next || /[\s)\]}»"”'.,!?;:—–-]/.test(next);
      const canOpen = !nextSpace && (prevSpace || !prev);
      const canClose = !prevSpace && (nextSpace || !next);
      stars.push({ i, canOpen, canClose });
    }
  }
  if (stars.length < 4) return line;
  const toDouble = new Set();
  let depth = 0;
  const innerStack = [];
  for (const st of stars) {
    if (depth === 0) {
      if (st.canOpen) depth = 1;
    } else if (depth === 1) {
      if (st.canOpen && !st.canClose) {
        depth = 2;
        innerStack.push(st.i);
      } else if (st.canClose) {
        depth = 0;
      }
    } else {
      if (st.canClose) {
        const openIdx = innerStack.pop();
        if (openIdx !== undefined) {
          toDouble.add(openIdx);
          toDouble.add(st.i);
        }
        depth--;
      } else if (st.canOpen) {
        depth++;
        innerStack.push(st.i);
      }
    }
  }
  if (!toDouble.size) return line;
  let result = '';
  for (let i = 0; i < line.length; i++) {
    result += toDouble.has(i) ? '**' : line[i];
  }
  return result;
}

let _rpScopeCounter = 0;
let _activeWidgetPrefix = '';

function sanitizeCssDeclarations(declBlock) {
  const safe = [];
  for (const part of declBlock.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim();
    if (!prop || !val) continue;
    if (!/^[a-z-]+$/.test(prop)) continue;
    if (prop === 'behavior' || prop === '-moz-binding' || prop === 'z-index') continue;
    if (prop === 'position' && /^(fixed|sticky)\b/i.test(val)) continue;
    if (/url\s*\(|expression\s*\(|javascript\s*:|@import|<|>/i.test(val)) continue;
    safe.push(`${prop}: ${val}`);
  }
  return safe.join('; ');
}

function sanitizeAndScopeCss(rawCss, scopeClass, idPrefix) {
  // Strip comments and any HTML tags/escapes
  let css = String(rawCss || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<\/?style[^>]*>/gi, '')
    .replace(/@(?:import|charset|namespace)\b[^;]*;?/gi, '');
  const out = [];
  let i = 0;
  const len = css.length;
  while (i < len) {
    while (i < len && /\s/.test(css[i])) i++;
    if (i >= len) break;
    // Handle @keyframes block
    if (css.slice(i).match(/^@(?:-\w+-)?keyframes\b/i)) {
      const braceStart = css.indexOf('{', i);
      if (braceStart < 0) break;
      const header = css.slice(i, braceStart).trim();
      let depth = 1, j = braceStart + 1;
      while (j < len && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      const body = css.slice(braceStart + 1, j - 1);
      const frames = [];
      const frameRe = /([^{}]+)\{([^{}]*)\}/g;
      let fm;
      while ((fm = frameRe.exec(body)) !== null) {
        const stop = fm[1].trim();
        const decls = sanitizeCssDeclarations(fm[2]);
        if (stop && decls) frames.push(`${stop} { ${decls} }`);
      }
      if (frames.length && /^@(?:-\w+-)?keyframes\s+[a-zA-Z_-][\w-]*$/i.test(header)) {
        out.push(`${header} { ${frames.join(' ')} }`);
      }
      i = j;
      continue;
    }
    // Skip other @-rules safely
    if (css[i] === '@') {
      const semi = css.indexOf(';', i);
      const brace = css.indexOf('{', i);
      if (semi >= 0 && (brace < 0 || semi < brace)) { i = semi + 1; continue; }
      if (brace >= 0) {
        let depth = 1, j = brace + 1;
        while (j < len && depth > 0) {
          if (css[j] === '{') depth++;
          else if (css[j] === '}') depth--;
          j++;
        }
        i = j;
        continue;
      }
      break;
    }
    const braceStart = css.indexOf('{', i);
    if (braceStart < 0) break;
    const rawSelector = css.slice(i, braceStart).trim();
    const braceEnd = css.indexOf('}', braceStart + 1);
    if (braceEnd < 0) break;
    const rawDecls = css.slice(braceStart + 1, braceEnd);
    i = braceEnd + 1;

    const cleanDecls = sanitizeCssDeclarations(rawDecls);
    if (!cleanDecls || !rawSelector) continue;

    const scopedSelectors = rawSelector
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .filter(s => !/^(?:html|body|:root|\*)\b/i.test(s))
      .map(s => {
        const rewritten = s.replace(/#([a-zA-Z_][\w-]*)/g, (_, idName) => `#${idPrefix}${idName}`);
        return `.${scopeClass} ${rewritten}`;
      });
    if (scopedSelectors.length) {
      out.push(`${scopedSelectors.join(', ')} { ${cleanDecls} }`);
    }
  }
  return out.join('\n');
}

function preprocessNarrativeMarkdown(source) {
  // 0. Extract <style>...</style> blocks outside fenced code blocks BEFORE marked/kaomoji processing.
  const fencedStash = [];
  let work = source.replace(/```[\s\S]*?```/g, (m) => {
    const idx = fencedStash.length;
    fencedStash.push(m);
    return `\uE000FC${idx}\uE001`;
  });
  const styleBlocks = [];
  work = work.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_m, css) => {
    styleBlocks.push(css);
    return '';
  });
  work = work.replace(/\uE000FC(\d+)\uE001/g, (_, n) => fencedStash[Number(n)] ?? '');

  const { out, codeTokens, kaoTokens } = protectKaomojisAndCode(work);
  const fixed = out.split('\n').map(fixNestedSingleAsterisks).join('\n');
  // Restore code/HTML tokens before marked.parse; keep kaomoji tokens until after DOMPurify.
  const restoredForMarked = fixed.replace(/\uE000CD(\d+)\uE001/g, (_, n) => codeTokens[Number(n)] ?? '');
  return { text: restoredForMarked, kaoTokens, styleBlocks };
}

let _dlgAvatarTokens = [];
function renderNarrative(value) {
  const source = decodeAgeMaskDisplay(value);
  if(!window.marked||!window.DOMPurify)return esc(source);
  const { text, kaoTokens, styleBlocks } = preprocessNarrativeMarkdown(source);
  const scopeId = ++_rpScopeCounter;
  const scopeClass = `rp-scope-${scopeId}`;
  const idPrefix = `rp${scopeId}-`;
  const scopedCss = styleBlocks
    .map(css => sanitizeAndScopeCss(css, scopeClass, idPrefix))
    .filter(Boolean)
    .join('\n');
  const hasWidget = Boolean(scopedCss) || /<input\b[^>]*type\s*=\s*["']?(?:radio|checkbox)/i.test(text);
  _activeWidgetPrefix = hasWidget ? idPrefix : '';
  _dlgAvatarTokens = [];
  let clean;
  try {
    clean = DOMPurify.sanitize(marked.parse(text,{gfm:true,breaks:true}),{
      ALLOWED_TAGS:['p','br','strong','b','em','i','u','s','del','blockquote','ul','ol','li','h1','h2','h3','h4','h5','h6','hr','pre','code','a','span','div','font','table','thead','tbody','tr','th','td','details','summary','sup','sub','label','input','section','article','header','footer','aside','small','mark','meter','progress'],
      ALLOWED_ATTR: hasWidget
        ? ['href','title','style','color','colspan','rowspan','start','open','class','id','for','type','name','checked','value','disabled','min','max','low','high','optimum']
        : ['href','title','style','color','colspan','rowspan','start','open'],
      ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
    });
  } finally {
    _activeWidgetPrefix = '';
  }
  const dlgAvatars = _dlgAvatarTokens;
  _dlgAvatarTokens = [];
  if (dlgAvatars.length) {
    clean = clean.replace(/\uE000AV(\d+)\uE001/g, (_, n) => dlgAvatars[Number(n)] ?? '');
  }
  if (kaoTokens.length) {
    clean = clean.replace(/\uE000KM(\d+)\uE001/g, (_, n) => kaoTokens[Number(n)] ?? '');
  }
  if (scopedCss) {
    return `<div class="${scopeClass}"><style>${scopedCss}</style>${clean}</div>`;
  }
  return clean;
}

// Look up a character's fixed dialogueColor (hex) and avatar from the active session by name or alias.
function resolveDialogueSpeaker(rawName) {
  if (typeof activeSession === 'undefined' || !activeSession) return null;
  const needle = String(rawName || '').trim().toLowerCase();
  if (!needle) return null;
  const actors = [activeSession.player, ...(activeSession.characters || [])].filter(Boolean);
  for (const a of actors) {
    const names = [a.name, ...(a.aliases || [])].map(s => String(s || '').trim().toLowerCase()).filter(Boolean);
    if (names.includes(needle)) return a;
    const first = (a.name || '').trim().toLowerCase().split(/\s+/)[0];
    if (first && first.length >= 2 && first === needle) {
      const unique = actors.filter(o => (o.name || '').trim().toLowerCase().split(/\s+/)[0] === first).length === 1;
      if (unique) return a;
    }
  }
  return null;
}

function resolveCharacterDialogueColor(rawName) {
  const actor = resolveDialogueSpeaker(rawName);
  if (!actor?.dialogueColor || !/^#[0-9a-fA-F]{6}$/.test(actor.dialogueColor)) return '';
  return actor.dialogueColor;
}

if(window.marked&&window.DOMPurify){
  marked.use({extensions:[{
    name:'rpDialogue',level:'block',
    tokenizer(source){
      const match=/^####([^\s#][^:\n]{0,100}):[ \t]*([^\n]*)(?:\n|$)/.exec(source);
      if(match)return {type:'rpDialogue',raw:match[0],name:match[1],tokens:this.lexer.inlineTokens(match[2])};
    },
    renderer(token){
      const actor = resolveDialogueSpeaker(token.name);
      const col = actor?.dialogueColor && /^#[0-9a-fA-F]{6}$/.test(actor.dialogueColor) ? actor.dialogueColor : '';
      let avToken = '';
      if (actor?.avatar && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(actor.avatar)) {
        const idx = _dlgAvatarTokens.length;
        _dlgAvatarTokens.push(`<img class="avatar-dlg" src="${esc(actor.avatar)}" alt="">`);
        avToken = `\uE000AV${idx}\uE001`;
      }
      if (col) {
        return `<p>${avToken}<strong style="color:${col}">${esc(token.name)}:</strong> <span style="color:${col}">${this.parser.parseInline(token.tokens)}</span></p>\n`;
      }
      return `<p>${avToken}<strong>${esc(token.name)}:</strong> ${this.parser.parseInline(token.tokens)}</p>\n`;
    },
  }]});
  DOMPurify.addHook('uponSanitizeElement', (node) => {
    if (node && node.tagName === 'INPUT') {
      const t = (node.getAttribute?.('type') || '').toLowerCase();
      if (t !== 'radio' && t !== 'checkbox') {
        node.parentNode?.removeChild(node);
      }
    }
  });
  const SAFE_INLINE_STYLE_PROPS = [
    'color', 'background', 'background-color', 'background-image',
    'font-weight', 'font-style', 'font-size', 'font-family', 'line-height', 'letter-spacing',
    'text-decoration', 'text-align', 'text-transform', 'white-space', 'word-break',
    'display', 'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap',
    'grid-template-columns', 'grid-template-rows',
    'width', 'max-width', 'min-width', 'height', 'max-height', 'min-height',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'border-color',
    'box-shadow', 'opacity', 'overflow', 'overflow-x', 'overflow-y',
    'cursor', 'transition', 'transform', 'animation', 'vertical-align', 'box-sizing', 'list-style',
  ];
  DOMPurify.addHook('uponSanitizeAttribute',(_node,data)=>{
    if(data.attrName==='style'){
      const parsed=document.createElement('span').style;parsed.cssText=data.attrValue;
      const safe=document.createElement('span').style;
      for(const property of SAFE_INLINE_STYLE_PROPS){
        const value=parsed.getPropertyValue(property);
        if(value&&!/url\s*\(|var\s*\(|env\s*\(|expression\s*\(|javascript\s*:/i.test(value))safe.setProperty(property,value);
      }
      data.attrValue=safe.cssText;data.keepAttr=!!data.attrValue;
    }
    if(data.attrName==='color')data.keepAttr=CSS.supports('color',data.attrValue)&&!/[();]/.test(data.attrValue);
    if(['colspan','rowspan','start'].includes(data.attrName))data.keepAttr=/^\d{1,2}$/.test(data.attrValue)&&Number(data.attrValue)>0;
    if(['id','for','name'].includes(data.attrName)){
      if(_activeWidgetPrefix && /^[a-zA-Z_][\w-]*$/.test(data.attrValue)){
        data.attrValue = _activeWidgetPrefix + data.attrValue;
      } else {
        data.keepAttr = false;
      }
    }
    if(data.attrName==='class'){
      if(!_activeWidgetPrefix){ data.keepAttr = false; }
      else {
        const RESERVED = new Set(['modal','modal-bg','btn','btn-accent','btn-sm','tab','tabs','sidebar','game-left','game-right','msg','narrator','player','system','error']);
        const kept = data.attrValue.split(/\s+/).filter(c => /^[a-zA-Z_][\w-]*$/.test(c) && !RESERVED.has(c));
        data.attrValue = kept.join(' ');
        data.keepAttr = !!data.attrValue;
      }
    }
    if(data.attrName==='href'){
      try{const url=new URL(data.attrValue);data.keepAttr=['https:','http:','mailto:'].includes(url.protocol)}catch{data.keepAttr=false}
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes',node=>{
    if(node.tagName==='A'&&node.hasAttribute('href')){node.setAttribute('target','_blank');node.setAttribute('rel','noopener noreferrer')}
  });
}
