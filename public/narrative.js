// Render only at the display boundary; persisted narrative and outgoing prompts stay raw.
function renderNarrative(value) {
  const source=String(value??'');
  if(!window.marked||!window.DOMPurify)return esc(source);
  return DOMPurify.sanitize(marked.parse(source,{gfm:true,breaks:true}),{
    ALLOWED_TAGS:['p','br','strong','b','em','i','u','s','del','blockquote','ul','ol','li','h1','h2','h3','h4','h5','h6','hr','pre','code','a','span','div','font','table','thead','tbody','tr','th','td','details','summary','sup','sub'],
    ALLOWED_ATTR:['href','title','style','color','colspan','rowspan','start','open'],
    ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
  });
}

if(window.marked&&window.DOMPurify){
  marked.use({extensions:[{
    name:'rpDialogue',level:'block',
    tokenizer(source){
      const match=/^####([^\s#][^:\n]{0,100}):[ \t]*([^\n]*)(?:\n|$)/.exec(source);
      if(match)return {type:'rpDialogue',raw:match[0],name:match[1],tokens:this.lexer.inlineTokens(match[2])};
    },
    renderer(token){return `<p><strong>${esc(token.name)}:</strong> ${this.parser.parseInline(token.tokens)}</p>\n`},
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
