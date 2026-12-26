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

function renderNarrative(value) {
  const source = decodeAgeMaskDisplay(value);
  if(!window.marked||!window.DOMPurify)return esc(source);
  return DOMPurify.sanitize(marked.parse(source,{gfm:true,breaks:true}),{
    ALLOWED_TAGS:['p','br','strong','b','em','i','u','s','del','blockquote','ul','ol','li','h1','h2','h3','h4','h5','h6','hr','pre','code','a','span','div','font','table','thead','tbody','tr','th','td','details','summary','sup','sub'],
    ALLOWED_ATTR:['href','title','style','color','colspan','rowspan','start','open'],
    ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
  });
}

// Look up a character's fixed dialogueColor (hex) from the active session by name or alias.
function resolveCharacterDialogueColor(rawName) {
  if (typeof activeSession === 'undefined' || !activeSession) return '';
  const needle = String(rawName || '').trim().toLowerCase();
  if (!needle) return '';
  const actors = [activeSession.player, ...(activeSession.characters || [])].filter(Boolean);
  for (const a of actors) {
    if (!a.dialogueColor || !/^#[0-9a-fA-F]{6}$/.test(a.dialogueColor)) continue;
    const names = [a.name, ...(a.aliases || [])].map(s => String(s || '').trim().toLowerCase()).filter(Boolean);
    if (names.includes(needle)) return a.dialogueColor;
    const first = (a.name || '').trim().toLowerCase().split(/\s+/)[0];
    if (first && first.length >= 2 && first === needle) {
      const unique = actors.filter(o => (o.name || '').trim().toLowerCase().split(/\s+/)[0] === first).length === 1;
      if (unique) return a.dialogueColor;
    }
  }
  return '';
}

if(window.marked&&window.DOMPurify){
  marked.use({extensions:[{
    name:'rpDialogue',level:'block',
    tokenizer(source){
      const match=/^####([^\s#][^:\n]{0,100}):[ \t]*([^\n]*)(?:\n|$)/.exec(source);
      if(match)return {type:'rpDialogue',raw:match[0],name:match[1],tokens:this.lexer.inlineTokens(match[2])};
    },
    renderer(token){
      const col = resolveCharacterDialogueColor(token.name);
      if (col) {
        return `<p><strong style="color:${col}">${esc(token.name)}:</strong> <span style="color:${col}">${this.parser.parseInline(token.tokens)}</span></p>\n`;
      }
      return `<p><strong>${esc(token.name)}:</strong> ${this.parser.parseInline(token.tokens)}</p>\n`;
    },
  }]});
  DOMPurify.addHook('uponSanitizeAttribute',(_node,data)=>{
    if(data.attrName==='style'){
      const parsed=document.createElement('span').style;parsed.cssText=data.attrValue;
      const safe=document.createElement('span').style;
      for(const property of ['color','background-color','font-weight','font-style','text-decoration','text-align','white-space']){
        const value=parsed.getPropertyValue(property);
        if(value&&!/url\s*\(|var\s*\(|env\s*\(/i.test(value))safe.setProperty(property,value);
      }
      data.attrValue=safe.cssText;data.keepAttr=!!data.attrValue;
    }
    if(data.attrName==='color')data.keepAttr=CSS.supports('color',data.attrValue)&&!/[();]/.test(data.attrValue);
    if(['colspan','rowspan','start'].includes(data.attrName))data.keepAttr=/^\d{1,2}$/.test(data.attrValue)&&Number(data.attrValue)>0;
    if(data.attrName==='href'){
      try{const url=new URL(data.attrValue);data.keepAttr=['https:','http:','mailto:'].includes(url.protocol)}catch{data.keepAttr=false}
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes',node=>{
    if(node.tagName==='A'&&node.hasAttribute('href')){node.setAttribute('target','_blank');node.setAttribute('rel','noopener noreferrer')}
  });
}
