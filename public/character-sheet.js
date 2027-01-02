let sheetActorId='player',sheetView='overview';
const sheetNode=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=typeof decodeAgeMaskDisplay==='function'?decodeAgeMaskDisplay(text):text;if(className)node.className=className;return node};
const sheetLabel=key=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,s=>s.toUpperCase());

const KW_SILHOUETTES = {
  female: 'M74 4 C62 4 59 12 60 24 C58 23 58 31 62 32 Q63 37 66 40 C66 51 64 53 51 57 C38 61 37 67 37 80 C37 101 38 107 36 115 C31 132 33 151 29 168 C27 177 25 184 29 190 Q31 193 35 196 Q37 196 35 192 Q32 187 33 182 C35 182 34 190 37 189 C38 185 39 180 36 174 C35 170 40 155 43 144 C48 128 46 110 51 100 C55 111 57 120 54 130 C48 146 42 160 44 185 C45 206 51 230 52 244 C52 253 49 259 52 278 C56 296 61 312 59 327 Q58 333 53 338 Q48 344 56 344 L68 344 Q71 344 70 338 C67 324 70 303 70 284 C70 271 68 261 70 251 C73 239 70 204 74 184 C78 204 75 239 78 251 C80 261 78 271 78 284 C78 303 81 324 78 338 Q77 344 80 344 L92 344 Q100 344 95 338 Q90 333 89 327 C87 312 92 296 96 278 C99 259 96 253 96 244 C97 230 103 206 104 185 C106 160 100 146 94 130 C91 120 93 111 97 100 C102 110 100 128 105 144 C108 155 113 170 112 174 C109 180 110 185 111 189 C114 190 113 182 115 182 Q116 187 113 192 Q111 196 113 196 Q117 193 119 190 C123 184 121 177 119 168 C115 151 117 132 112 115 C110 107 111 101 111 80 C111 67 110 61 97 57 C84 53 82 51 82 40 Q85 37 86 32 C90 31 90 23 88 24 C89 12 86 4 74 4Z',
  male: 'M74 3 C61 3 58 11 59 23 C57 22 57 30 61 32 Q62 38 64 41 C64 50 61 52 44 56 C30 60 28 68 29 84 C30 104 31 111 29 121 C25 139 27 158 24 174 C22 183 22 190 26 196 Q29 199 33 200 Q35 199 33 195 Q30 190 31 185 C33 185 33 192 36 191 C37 187 38 181 35 175 C35 169 40 153 43 141 C47 125 46 108 49 97 C51 113 51 131 50 148 C49 164 48 176 49 192 C50 212 52 232 52 246 C52 256 50 263 52 281 C55 299 58 314 56 329 Q55 335 49 340 Q44 345 53 345 L68 345 Q71 345 70 338 C68 323 70 301 70 282 C70 268 69 258 71 247 C73 233 71 205 74 188 C77 205 75 233 77 247 C79 258 78 268 78 282 C78 301 80 323 78 338 Q77 345 80 345 L95 345 Q104 345 99 340 Q93 335 92 329 C90 314 93 299 96 281 C98 263 96 256 96 246 C96 232 98 212 99 192 C100 176 99 164 98 148 C97 131 97 113 99 97 C102 108 101 125 105 141 C108 153 113 169 113 175 C110 181 111 187 112 191 C115 192 115 185 117 185 Q118 190 115 195 Q113 199 115 200 Q119 199 122 196 C126 190 126 183 124 174 C121 158 123 139 119 121 C117 111 118 104 119 84 C120 68 118 60 104 56 C87 52 84 50 84 41 Q86 38 87 32 C91 30 91 22 89 23 C90 11 87 3 74 3Z',
  neutral: 'M74 4 C62 4 59 12 60 24 C58 23 58 31 62 32 Q63 37 65 40 C65 50 63 53 48 57 C35 60 33 68 34 82 C34 102 35 109 33 118 C29 135 30 154 27 171 C25 180 24 187 28 193 Q31 196 34 198 Q36 197 34 193 Q31 188 32 183 C34 183 34 191 37 190 C38 186 39 180 36 174 C35 169 40 154 43 142 C48 126 47 109 50 98 C53 112 53 126 52 140 C49 156 46 170 47 188 C48 208 51 230 52 245 C52 254 50 261 52 280 C56 297 60 313 58 328 Q57 334 51 339 Q46 344 55 344 L68 344 Q71 344 70 338 C68 323 70 302 70 283 C70 270 69 259 71 249 C73 236 71 205 74 186 C77 205 75 236 77 249 C79 259 78 270 78 283 C78 302 80 323 78 338 Q77 344 80 344 L93 344 Q102 344 97 339 Q91 334 90 328 C88 313 92 297 96 280 C98 261 96 254 96 245 C97 230 100 208 101 188 C102 170 99 156 96 140 C95 126 95 112 98 98 C101 109 100 126 105 142 C108 154 113 169 112 174 C109 180 110 186 111 190 C114 191 114 183 116 183 Q117 188 114 193 Q112 197 114 198 Q117 196 120 193 C124 187 123 180 121 171 C118 154 119 135 115 118 C113 109 114 102 114 82 C115 68 113 60 100 57 C85 53 83 50 83 40 Q85 37 86 32 C90 31 90 23 88 24 C89 12 86 4 74 4Z',
};

const KW_ICONS = {
  head: 'M10 10Q1 2 2 7L3 15Q4 17 10 13M14 10Q23 2 22 7L21 15Q20 17 14 13M10 10H14V14H10ZM10 14L6 21L9 20L11 21L12 14L14 21L16 20L18 21L14 14',
  neck: 'M3 3Q4 11 12 13Q20 11 21 3M7 3Q8 8 12 9Q16 8 17 3M12 13L16 17L12 22L8 17Z',
  shoulders: 'M3 14Q4 7 12 6Q20 7 21 14L18 16Q15 11 12 11Q9 11 6 16ZM8 10L7 15M16 10L17 15',
  torso: 'M9 2Q12 4 15 2L19 5L21 13L18 14L15 8L14.5 11Q16 16 19 20Q12 23 5 20Q8 16 9.5 11L9 8L6 14L3 13L5 5ZM9.5 11H14.5M9 2Q12 8 15 2',
  shirt: 'M8 3L12 6L16 3L21 7L19 12L16 10V21H8V10L5 12L3 7ZM12 6V21',
  back: 'M8 8Q6 1 12 2Q18 1 16 8L19 10L22 20L14 22L12 13L10 22L2 20L5 10ZM8 8L12 11L16 8M9 6Q12 4 15 6M6 18L9 12M18 18L15 12',
  arms: 'M5 5L10 4L11 19L6 20ZM19 5L14 4L13 19L18 20ZM5 9H10M14 9H19M6 15H11M13 15H18',
  waist: 'M3 7Q12 4 21 7V16Q12 19 3 16ZM3 10L9 11M15 11L21 10M9 10H15V16H9ZM13 13H16M5 13H6M18 13H19',
  hands: 'M6 20Q6 17 3 12C2 9 4 9 5 10L8 13L7 5Q8 2 10 5L11 10L11 3Q12 1 14 3L14 10L15 5Q17 3 18 5L17 11L19 8Q21 7 21 10L18 17L17 21H6ZM6 18H17',
  legs: 'M4 3H20L18 21H14L12 10L10 21H6ZM5 6H19M8 3V6',
  feet: 'M7 2H17L16 13L21 17V20H12L10 18H9V20H5L6 14L7 11ZM7 5H17M7 12H16M6 16L10 16L13 18H21',
  'top-underwear': 'M6 4V11M18 4V11M3 12Q7 10 11 14Q12 15 13 14Q17 10 21 12L20 17Q16 19 12 16Q8 19 4 17Z',
  'bottom-underwear': 'M4 7H20V11Q15 12 13 19H11Q9 12 4 11ZM4 9H20',
  'male-underwear': 'M4 6H20V17H14L12 13L10 17H4ZM4 9H20',
  misc: 'M12 3L14.5 9L21 9.5L16 14L17.5 20.5L12 17L6.5 20.5L8 14L3 9.5L9.5 9Z',
};

const KW_ZONES_FEMALE = [
  { key: 'head',             label: 'Head',       slotX: 12.35, slotY: 11.8, pinX: 50.0, pinY: 10.0, wire: 'M42 46H80L146 39H170' },
  { key: 'neck',             label: 'Neck',       slotX: 87.65, slotY: 11.8, pinX: 50.0, pinY: 19.0, wire: 'M298 46H260L212 74H170' },
  { key: 'torso',            label: 'Torso',      slotX: 12.35, slotY: 30.3, pinX: 46.5, pinY: 28.7, wire: 'M42 118H80L132 112H158' },
  { key: 'shoulders',        label: 'Shoulders',  slotX: 87.65, slotY: 30.3, pinX: 58.2, pinY: 22.1, wire: 'M298 118H260L226 86H198' },
  { key: 'top-underwear',    label: 'Top Und.',   slotX: 12.35, slotY: 48.7, pinX: 48.2, pinY: 34.4, wire: 'M42 190H80L138 134H164' },
  { key: 'arms',             label: 'Arms',       slotX: 87.65, slotY: 48.7, pinX: 61.8, pinY: 35.9, wire: 'M298 190H260L234 140H210' },
  { key: 'bottom-underwear', label: 'Bot. Und.',  slotX: 12.35, slotY: 67.2, pinX: 48.8, pinY: 46.7, wire: 'M42 262H80L140 182H166' },
  { key: 'hands',            label: 'Hands',      slotX: 87.65, slotY: 67.2, pinX: 62.4, pinY: 50.3, wire: 'M298 262H260L234 196H212' },
  { key: 'legs',             label: 'Legs',       slotX: 12.35, slotY: 85.6, pinX: 45.3, pinY: 65.6, wire: 'M42 334H80L132 256H154' },
  { key: 'feet',             label: 'Feet',       slotX: 87.65, slotY: 85.6, pinX: 53.5, pinY: 88.7, wire: 'M298 334H260L206 346H182' },
];

const KW_ZONES_MALE = [
  { key: 'head',             label: 'Head',       slotX: 12.35, slotY: 11.8, pinX: 50.0, pinY: 10.0, wire: 'M42 46H80L146 39H170' },
  { key: 'neck',             label: 'Neck',       slotX: 87.65, slotY: 11.8, pinX: 50.0, pinY: 19.0, wire: 'M298 46H260L212 74H170' },
  { key: 'torso',            label: 'Torso',      slotX: 12.35, slotY: 30.3, pinX: 46.5, pinY: 30.3, wire: 'M42 118H80L132 118H158' },
  { key: 'shoulders',        label: 'Shoulders',  slotX: 87.65, slotY: 30.3, pinX: 59.4, pinY: 22.1, wire: 'M298 118H260L228 86H202' },
  { key: 'waist',            label: 'Waist',      slotX: 12.35, slotY: 48.7, pinX: 48.2, pinY: 41.0, wire: 'M42 190H80L138 160H164' },
  { key: 'arms',             label: 'Arms',       slotX: 87.65, slotY: 48.7, pinX: 62.9, pinY: 35.9, wire: 'M298 190H260L236 140H214' },
  { key: 'bottom-underwear', label: 'Underwear',  slotX: 12.35, slotY: 67.2, pinX: 48.8, pinY: 48.2, wire: 'M42 262H80L140 188H166' },
  { key: 'hands',            label: 'Hands',      slotX: 87.65, slotY: 67.2, pinX: 63.5, pinY: 50.3, wire: 'M298 262H260L236 196H216' },
  { key: 'legs',             label: 'Legs',       slotX: 12.35, slotY: 85.6, pinX: 45.3, pinY: 65.6, wire: 'M42 334H80L132 256H154' },
  { key: 'feet',             label: 'Feet',       slotX: 87.65, slotY: 85.6, pinX: 53.5, pinY: 88.7, wire: 'M298 334H260L206 346H182' },
];

const KW_LAYER_ORDER = ['base', 'middle', 'outer', 'armor', 'accessory'];
let kwSelectedZone = null;
let kwSelectedItemId = null;

function detectActorGender(actor) {
  if (actor?.gender === 'female' || actor?.gender === 'male' || actor?.gender === 'neutral') return actor.gender;
  const raw = String(actor?.basicInfo?.sex || actor?.basicInfo?.gender || actor?.sex || '').trim().toLowerCase();
  if (/^(f|female|woman|girl|she|жен|женск|девушк)/.test(raw)) return 'female';
  if (/^(m|male|man|boy|he|муж|мужск|парен)/.test(raw)) return 'male';
  if (actor?.state?.hState?.cycle?.totalDays) return 'female';
  return 'neutral';
}

function kwPrimaryZone(item, gender) {
  const n = (item.name || '').toLowerCase();
  const desc = (item.description || '').toLowerCase();
  const text = `${n} ${desc}`;
  const slots = Array.isArray(item.slots) ? item.slots : [];
  const isBase = item.layer === 'base';

  // Dedicated underwear classification (keeps bras & panties/briefs in their own slots)
  if (gender !== 'male' && (/\b(bra|bralette|bustier|pasties|bandeau|chemise|camisole)\b|бюстгальтер|лифчик|лиф\b/.test(n) || (isBase && slots.includes('torso') && !slots.includes('legs') && !slots.includes('waist')))) {
    return 'top-underwear';
  }
  if (/\b(panties|panty|briefs|boxers|boxer|thong|g-string|smallclothes|underpants|knickers|loincloth|jockstrap|lingerie|underwear)\b|трусы|трусик|плавки|нижн.*бель/.test(n) || (isBase && slots.includes('waist') && !slots.includes('torso') && !/belt|ремен|пояс|corset|корсет/.test(n))) {
    return 'bottom-underwear';
  }

  // Misc / Accessories & Back
  if (!slots.length) return 'misc';
  const onlyMiscSlots = slots.every(s => s === 'back' || s === 'other' || (gender !== 'male' && s === 'waist'));
  if (onlyMiscSlots) return 'misc';
  if (item.layer === 'accessory' && (slots.includes('other') || slots.includes('back') || (gender !== 'male' && slots.includes('waist') && !slots.includes('torso')))) {
    return 'misc';
  }

  // Single-slot garments map directly
  if (slots.length === 1) {
    const s = slots[0];
    if (s === 'back' || s === 'other') return 'misc';
    if (s === 'waist' && gender !== 'male') return 'misc';
    return s;
  }

  // Multi-slot garments (e.g., dress covering neck+shoulders+torso+arms+waist+legs) -> assign ONE primary slot!
  if (/cloak|cape|mantle|плащ|накид/.test(n) && slots.includes('back') && !slots.includes('torso')) return 'misc';
  if (slots.includes('torso') && (/dress|gown|shirt|blouse|top|coat|jacket|tunic|robe|vest|armor|sweater|hoodie|uniform|bodysuit|jumpsuit|overalls|плать|рубаш|блуз|куртк|пальто|жилет|брон|туник|комбинез/.test(text) || slots.length >= 3)) {
    return 'torso';
  }
  if (slots.includes('legs') && /pant|jean|trouser|skirt|short|stocking|tight|legging|sock|брюк|джинс|юбк|шорт|чулк|колгот|носк/.test(text)) {
    return 'legs';
  }
  const priority = gender === 'male'
    ? ['torso', 'legs', 'waist', 'feet', 'hands', 'head', 'neck', 'shoulders', 'arms']
    : ['torso', 'legs', 'feet', 'hands', 'head', 'neck', 'shoulders', 'arms'];
  for (const p of priority) {
    if (slots.includes(p)) return p;
  }
  return 'misc';
}

function kwPickIconKey(item, fallbackZone, gender) {
  if (!item) {
    if (fallbackZone === 'bottom-underwear' && gender === 'male') return 'male-underwear';
    if (fallbackZone === 'torso' && gender === 'male') return 'shirt';
    return KW_ICONS[fallbackZone] ? fallbackZone : 'misc';
  }
  const n = (item.name || '').toLowerCase();
  if (fallbackZone === 'top-underwear') return 'top-underwear';
  if (fallbackZone === 'bottom-underwear') return gender === 'male' ? 'male-underwear' : 'bottom-underwear';
  if (/cloak|cape|mantle|coat|плащ|накид|пальто/.test(n)) return 'back';
  if (/boot|shoe|sneaker|heel|sandal|сапог|ботин|туфл|кроссов/.test(n)) return 'feet';
  if (/glove|gauntlet|mitten|перчат|рукавиц/.test(n)) return 'hands';
  if (/belt|sash|corset|ремен|пояс|корсет/.test(n)) return 'waist';
  if (/neck|pendant|choker|collar|tie|scarf|подвеск|ожерел|галстук|шарф|чокер/.test(n)) return 'neck';
  if (/ribbon|hat|hood|crown|tiara|glasses|лент|шляп|капюш|очки|ободок/.test(n)) return 'head';
  if (/stocking|tight|sock|pant|jean|trouser|skirt|чулк|колгот|носк|брюк|джинс|юбк/.test(n)) return 'legs';
  if (/shirt|jacket|tunic|vest|sweater|hoodie|рубаш|куртк|жилет/.test(n)) return 'shirt';
  if (/dress|gown|blouse|плать|блуз/.test(n)) return 'torso';
  if (fallbackZone && KW_ICONS[fallbackZone]) return fallbackZone;
  return 'misc';
}

function kwIconSvg(key) {
  const path = KW_ICONS[key] || KW_ICONS.misc;
  return `<svg class="kw-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

function renderWardrobePanel(body, id, actor) {
  const allItems = [...(actor.wardrobe || [])].sort(
    (a, b) => KW_LAYER_ORDER.indexOf(a.layer) - KW_LAYER_ORDER.indexOf(b.layer)
  );
  let mode = localStorage.getItem('kuro-wardrobe-view') || 'silhouette';
  let statusFilter = 'all';
  let gender = detectActorGender(actor);

  const toolbar = sheetNode('div', undefined, 'kw-toolbar');
  const modeWrap = sheetNode('div', undefined, 'kw-mode-toggle');
  const btnSil = command('Silhouette', () => { mode = 'silhouette'; localStorage.setItem('kuro-wardrobe-view', mode); redraw(); });
  const btnList = command('List', () => { mode = 'list'; localStorage.setItem('kuro-wardrobe-view', mode); redraw(); });
  modeWrap.append(btnSil, btnList);

  const genderSel = select([['female', '♀ Female'], ['male', '♂ Male'], ['neutral', '○ Neutral']], gender);
  genderSel.setAttribute('aria-label', 'Body silhouette gender');
  genderSel.title = 'Character sex / silhouette (saved to character sheet)';
  genderSel.onchange = async () => {
    const nextGender = genderSel.value;
    gender = nextGender;
    kwSelectedZone = null;
    redraw();
    if (!busy && activeSession) {
      try {
        const updated = structuredClone(actor);
        updated.gender = nextGender;
        await saveSystems(id === 'player' ? { player: updated } : { characters: activeSession.characters.map(c => c.id === id ? updated : c) });
        actor.gender = nextGender;
      } catch {}
    }
  };

  const filter = select([['all','All clothing'],['worn','Worn'],['carried','Carried'],['stored','Stored'],['lost','Lost'],['destroyed','Destroyed']], 'all');
  filter.setAttribute('aria-label', 'Clothing status');
  filter.onchange = () => { statusFilter = filter.value; redraw(); };

  const wornCount = allItems.filter(g => (g.status || 'worn') === 'worn').length;
  const countBadge = sheetNode('span', `Worn · ${wornCount}${allItems.length > wornCount ? ` / ${allItems.length}` : ''}`, 'kw-count-pill');
  const addBtn = command('Add garment', () => editSheetItem(id, 'wardrobe'));

  toolbar.append(modeWrap, genderSel, filter, countBadge, addBtn);
  body.append(toolbar);

  const contentHost = sheetNode('div', undefined, 'kw-content-host');
  body.append(contentHost);

  function renderGarmentCard(item, zoneKey) {
    const card = sheetNode('article', undefined, 'kw-item');
    const head = sheetNode('div', undefined, 'kw-item-head');
    const iconWrap = document.createElement('div');
    iconWrap.innerHTML = kwIconSvg(kwPickIconKey(item, zoneKey, gender));
    const titleWrap = sheetNode('div', undefined, 'kw-item-titlewrap');
    titleWrap.append(
      sheetNode('h3', item.name),
      sheetNode('small', [sheetLabel(item.layer || 'middle'), item.status || 'worn', (item.slots || []).join(', ')].filter(Boolean).join(' / '))
    );
    const editBtn = command('Edit', () => editSheetItem(id, 'wardrobe', item));
    head.append(iconWrap.firstElementChild, titleWrap, editBtn);
    card.append(head);

    if (item.description) card.append(sheetNode('p', item.description, 'kw-item-desc'));

    const metrics = sheetNode('div', undefined, 'kw-metrics');
    for (const key of ['durability', 'cleanliness', 'wetness']) {
      const val = Number(item[key] ?? (key === 'wetness' ? 0 : 100));
      const col = sheetNode('div');
      const stat = sheetNode('div', undefined, 'kw-stat');
      stat.append(document.createTextNode(sheetLabel(key) + ' '), sheetNode('span', `${val}%`));
      const meter = document.createElement('progress');
      meter.max = 100; meter.value = Math.max(0, Math.min(100, val));
      meter.setAttribute('aria-label', sheetLabel(key));
      if (key === 'wetness' && val > 0) meter.classList.add('kw-wet');
      else if (key !== 'wetness' && val < 40) meter.classList.add('kw-low');
      col.append(stat, meter);
      metrics.append(col);
    }
    card.append(metrics);

    const extraEntries = Object.entries(item).filter(
      ([k, v]) => !['id','name','description','slots','layer','status','durability','cleanliness','wetness'].includes(k) && v !== '' && v !== undefined && v !== null
    );
    if (extraEntries.length) {
      const details = sheetNode('details', undefined, 'kw-facts');
      details.open = true;
      details.append(sheetNode('summary', 'Details'));
      const dl = sheetNode('dl', undefined, 'kw-fields');
      for (const [k, v] of extraEntries) {
        dl.append(sheetNode('dt', sheetLabel(k)), sheetNode('dd', Array.isArray(v) ? v.join(', ') : String(v)));
      }
      details.append(dl);
      card.append(details);
    }
    return card;
  }

  function redraw() {
    btnSil.classList.toggle('btn-accent', mode === 'silhouette');
    btnList.classList.toggle('btn-accent', mode === 'list');
    contentHost.replaceChildren();

    const filtered = statusFilter === 'all' ? allItems : allItems.filter(g => (g.status || 'worn') === statusFilter);

    if (mode === 'list') {
      const list = sheetNode('div', undefined, 'sheet-items');
      if (!filtered.length) list.append(sheetNode('p', 'No clothing records match this filter.', 'sheet-muted'));
      for (const item of filtered) {
        const entry = sheetNode('section', undefined, 'sheet-item');
        entry.dataset.status = item.status || '';
        const title = sheetNode('div', undefined, 'sheet-item-title');
        title.append(sheetNode('h3', item.name), command('Edit', () => editSheetItem(id, 'wardrobe', item)));
        entry.append(title);
        if (item.description) entry.append(sheetNode('p', item.description));
        entry.append(sheetNode('p', [sheetLabel(item.layer), item.status, (item.slots || []).join(', ')].filter(Boolean).join(' / '), 'sheet-muted'));
        const metrics = sheetNode('div', undefined, 'garment-metrics');
        for (const key of ['durability', 'cleanliness', 'wetness']) {
          const label = sheetNode('label', `${sheetLabel(key)} ${item[key]}%`);
          const meter = document.createElement('progress');
          meter.max = 100; meter.value = item[key]; meter.setAttribute('aria-label', sheetLabel(key));
          label.append(meter); metrics.append(label);
        }
        entry.append(metrics);
        const data = Object.fromEntries(Object.entries(item).filter(([key, value]) => !['id','name','description','slots','layer','status','durability','cleanliness','wetness'].includes(key) && value !== ''));
        entry.append(sheetData(data));
        list.append(entry);
      }
      contentHost.append(list);
      return;
    }

    // Silhouette + Layer Stack view (each worn garment placed in ONE primary slot)
    const zones = gender === 'male' ? KW_ZONES_MALE : KW_ZONES_FEMALE;
    const silPath = KW_SILHOUETTES[gender] || KW_SILHOUETTES.neutral;
    const onBody = statusFilter === 'all' ? allItems.filter(g => (g.status || 'worn') === 'worn') : filtered;
    const offBody = statusFilter === 'all' ? allItems.filter(g => (g.status || 'worn') !== 'worn') : [];

    const zoneMap = Object.fromEntries(zones.map(z => [z.key, []]));
    const miscItems = [];
    for (const g of onBody) {
      const target = kwPrimaryZone(g, gender);
      if (zoneMap[target]) zoneMap[target].push(g);
      else miscItems.push(g);
    }

    const validZones = new Set([...zones.map(z => z.key), 'misc', '__off__']);
    if (!kwSelectedZone || !validZones.has(kwSelectedZone)) {
      kwSelectedZone = zoneMap.torso.length ? 'torso' : (zones.find(z => zoneMap[z.key].length)?.key || (miscItems.length ? 'misc' : 'torso'));
    }

    const layout = sheetNode('div', undefined, 'kw-layout');
    const stageCol = sheetNode('div', undefined, 'kw-stage-col');
    const stage = sheetNode('div', undefined, 'kw-stage');

    const wiresSvg = zones.map(z => {
      const active = kwSelectedZone === z.key ? ' is-active' : '';
      const occupied = zoneMap[z.key].length ? ' is-occupied' : '';
      return `<path class="kw-wire${active}${occupied}" d="${z.wire}"/>`;
    }).join('');

    stage.innerHTML = `<svg class="kw-marks" viewBox="0 0 340 390" aria-hidden="true"><g transform="translate(96 18)"><path class="kw-body-shape" d="${silPath}"/></g>${wiresSvg}</svg>`;

    for (const z of zones) {
      const items = zoneMap[z.key];
      const primary = items.length ? items[items.length - 1] : null;
      const isSelected = kwSelectedZone === z.key;
      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = `kw-slot${items.length ? ' is-occupied' : ' is-empty'}${isSelected ? ' is-active' : ''}`;
      slotBtn.style.left = `${z.slotX}%`;
      slotBtn.style.top = `${z.slotY}%`;
      slotBtn.title = items.length ? `${z.label}: ${items.map(i => i.name).join(', ')}` : `${z.label}: bare`;
      const badge = items.length > 1 ? `<span class="kw-badge">&times;${items.length}</span>` : '';
      slotBtn.innerHTML = `<span class="kw-ico-wrap">${kwIconSvg(kwPickIconKey(primary, z.key, gender))}${badge}</span><span class="kw-slot-label">${esc(z.label)}</span>`;
      slotBtn.onclick = () => {
        kwSelectedZone = z.key;
        kwSelectedItemId = items.length ? items[items.length - 1].id : null;
        redraw();
      };
      stage.append(slotBtn);

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `kw-pin${items.length ? ' is-occupied' : ''}${isSelected ? ' is-active' : ''}`;
      pinBtn.style.left = `${z.pinX}%`;
      pinBtn.style.top = `${z.pinY}%`;
      pinBtn.setAttribute('aria-label', z.label);
      pinBtn.onclick = slotBtn.onclick;
      stage.append(pinBtn);
    }
    stageCol.append(stage);

    // Always-visible Misc / Accessories & Back bar (+ Non-Worn strip if present)
    const extraStrip = sheetNode('div', undefined, 'kw-extra-strip');
    const miscHead = sheetNode('div', `Misc / Accessories & Back (${miscItems.length})`, 'kw-extra-head');
    const miscChips = sheetNode('div', undefined, 'kw-extra-chips');
    if (!miscItems.length) {
      const emptyMisc = command('None equipped', () => { kwSelectedZone = 'misc'; kwSelectedItemId = null; redraw(); });
      emptyMisc.className = `kw-chip is-empty${kwSelectedZone === 'misc' ? ' is-active' : ''}`;
      miscChips.append(emptyMisc);
    } else {
      for (const item of miscItems) {
        const chip = command(item.name, () => { kwSelectedZone = 'misc'; kwSelectedItemId = item.id; redraw(); });
        chip.className = `kw-chip${kwSelectedZone === 'misc' && kwSelectedItemId === item.id ? ' is-active' : ''}`;
        miscChips.append(chip);
      }
    }
    extraStrip.append(miscHead, miscChips);

    if (offBody.length) {
      const offHead = sheetNode('div', `Not Worn (${offBody.length})`, 'kw-extra-head');
      offHead.style.marginTop = '4px';
      const offChips = sheetNode('div', undefined, 'kw-extra-chips');
      for (const item of offBody) {
        const chip = command(`${item.name} (${item.status})`, () => { kwSelectedZone = '__off__'; kwSelectedItemId = item.id; redraw(); });
        chip.className = `kw-chip${kwSelectedZone === '__off__' && kwSelectedItemId === item.id ? ' is-active' : ''}`;
        offChips.append(chip);
      }
      extraStrip.append(offHead, offChips);
    }
    stageCol.append(extraStrip);

    // Right column: Detail Inspector with Layer Stack tabs
    const inspector = sheetNode('div', undefined, 'kw-inspector');
    let zoneItems = [];
    let zoneTitle = '';
    if (kwSelectedZone === 'misc') {
      zoneItems = miscItems; zoneTitle = 'Misc / Accessories & Back';
    } else if (kwSelectedZone === '__off__') {
      zoneItems = offBody; zoneTitle = 'Not Worn';
    } else {
      const zDef = zones.find(z => z.key === kwSelectedZone);
      zoneItems = zoneMap[kwSelectedZone] || [];
      zoneTitle = zDef ? zDef.label : 'Clothing';
    }

    const inspHead = sheetNode('div', undefined, 'kw-insp-head');
    inspHead.append(
      sheetNode('span', zoneTitle, 'kw-insp-zone'),
      sheetNode('small', zoneItems.length ? `${zoneItems.length} ${zoneItems.length === 1 ? 'garment' : 'layers'}` : 'Bare')
    );
    inspector.append(inspHead);

    if (!zoneItems.length) {
      const empty = sheetNode('div', undefined, 'kw-empty');
      empty.append(sheetNode('p', `Nothing worn in ${zoneTitle.toLowerCase()}.`, 'sheet-muted'));
      empty.append(command('+ Add garment', () => editSheetItem(id, 'wardrobe')));
      inspector.append(empty);
    } else {
      let activeItem = zoneItems.find(g => g.id === kwSelectedItemId) || zoneItems[zoneItems.length - 1];
      kwSelectedItemId = activeItem.id;
      if (zoneItems.length > 1) {
        const layerBar = sheetNode('div', undefined, 'kw-layer-bar');
        for (const item of zoneItems) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `kw-layer-pill${item.id === activeItem.id ? ' is-active' : ''}`;
          btn.textContent = `${sheetLabel(item.layer || 'middle')}: ${item.name}`;
          btn.onclick = () => { kwSelectedItemId = item.id; redraw(); };
          layerBar.append(btn);
        }
        inspector.append(layerBar);
      }
      inspector.append(renderGarmentCard(activeItem, kwSelectedZone));
    }

    layout.append(stageCol, inspector);
    contentHost.append(layout);
  }

  redraw();
  if (actor.clothes) {
    const legacy = sheetNode('details');
    legacy.append(sheetNode('summary', 'Legacy clothing notes'), sheetData(actor.clothes));
    body.append(legacy);
  }
}

const KI_ICONS = {
  sword: 'M19 3L21 5L11 15L9 13ZM6 14L10 18M4 20L8 16M14 6L18 10',
  dagger: 'M18 4L20 6L12 14L10 12ZM8 12L12 16M5 19L9 15',
  gun: 'M3 9H17L19 7H21V11H16L14 14H10L8 20H5L7 13H3Z',
  bow: 'M5 19Q4 5 18 4M5 19L18 4M11 13L20 4M16 4H20V8',
  staff: 'M5 19L16 8M16 8A3 3 0 1 0 18 3A3 3 0 1 0 16 8ZM13 11L15 13',
  shield: 'M12 3L19 6V12Q19 18 12 21Q5 18 5 12V6ZM12 7V17',
  potion: 'M9 3H15M10 3V7L5 16Q4 20 8 20H16Q20 20 19 16L14 7V3M7 14H17',
  key: 'M8 15A4 4 0 1 1 11.5 9L20 9V12H18V14H15V12H11.8A4 4 0 0 1 8 15Z',
  book: 'M5 4H17Q19 4 19 6V20H7Q5 20 5 18ZM5 17H19M9 8H15M9 11H14',
  scroll: 'M6 4H18A2 2 0 0 1 18 8H17V18A2 2 0 0 1 15 20H6A2 2 0 0 1 6 16H7V6A2 2 0 0 1 6 4ZM10 10H14M10 13H14',
  coin: 'M12 4A8 8 0 1 0 12 20A8 8 0 1 0 12 4ZM12 8V16M9.5 10.5Q12 9 14.5 10.5M9.5 13.5Q12 15 14.5 13.5',
  gem: 'M6 4H18L21 9L12 20L3 9ZM3 9H21M9 4L7 9L12 20L17 9L15 4',
  phone: 'M7 3H17A1 1 0 0 1 18 4V20A1 1 0 0 1 17 21H7A1 1 0 0 1 6 20V4A1 1 0 0 1 7 3ZM11 18H13M6 6H18M6 16H18',
  card: 'M3 6H21V18H3ZM3 10H21M7 14H11',
  food: 'M4 14Q4 7 12 7Q20 7 20 14V16H4ZM6 16V18H18V16M9 10L10 12M14 10L15 12',
  drink: 'M8 3H16L15 9Q15 13 12 13Q9 13 9 9ZM12 13V20M8 20H16M9 8H15',
  medkit: 'M4 7H20V19H4ZM9 7V5H15V7M12 10V16M9 13H15',
  ring: 'M12 7A6 6 0 1 0 12 19A6 6 0 1 0 12 7ZM9 7L12 3L15 7',
  tool: 'M14.5 5.5A4 4 0 0 0 9.5 10.5L4 16L8 20L13.5 14.5A4 4 0 0 0 18.5 9.5L16 12L12 8Z',
  light: 'M9 18H15M10 21H14M12 3A5 5 0 0 0 8 11Q9 13 9 15H15Q15 13 16 11A5 5 0 0 0 12 3Z',
  bag: 'M5 8H19L20 20H4ZM8 8V6A4 4 0 0 1 16 6V8M9 12H15',
  ammo: 'M7 20V10L9 4L11 10V20ZM13 20V10L15 4L17 10V20ZM7 16H11M13 16H17',
  item: 'M4 8L12 4L20 8V16L12 20L4 16ZM4 8L12 12L20 8M12 12V20',
};

let kiSelectedItemId = null;

function kiPickIconKey(item) {
  if (!item) return 'item';
  const text = `${item.name || ''} ${item.description || ''} ${item.slot || ''}`.toLowerCase();
  if (/\b(dagger|knife|dirk|stiletto|scalpel|shiv)\b|кинжал|нож/.test(text)) return 'dagger';
  if (/\b(sword|blade|katana|saber|sabre|rapier|greatsword|claymore|axe|halberd|spear|glaive|scythe|mace|hammer|bat|club|whip|crop)\b|меч|клинок|катана|сабл|топор|копь|молот/.test(text)) return 'sword';
  if (/\b(gun|pistol|revolver|rifle|shotgun|carbine|blaster|smg|firearm)\b|пистолет|револьвер|винтовк|ружь|оружи/.test(text)) return 'gun';
  if (/\b(bow|crossbow|arrow|quiver)\b|лук\b|арбалет|стрел/.test(text)) return 'bow';
  if (/\b(staff|wand|rod|scepter|grimoire|talisman|focus)\b|посох|жезл|палочк/.test(text)) return 'staff';
  if (/\b(shield|buckler|aegis)\b|щит/.test(text)) return 'shield';
  if (/\b(potion|elixir|vial|flask|tonic|serum|syringe|drug|pill|medicine|antidote|phial)\b|зель|эликсир|флакон|сыворот|шприц|таблет/.test(text)) return 'potion';
  if (/\b(medkit|bandage|gauze|splint|salve|ointment|first aid|herb)\b|аптечк|бинт|мазь|трав/.test(text)) return 'medkit';
  if (/\b(key|keycard|lockpick|keyring|masterkey)\b|ключ|отмычк/.test(text)) return 'key';
  if (/\b(scroll|letter|note|map|contract|blueprint|parchment|document|dossier|file|ledger|manifest|envelope|paper)\b|свиток|письм|записк|карт|контракт|документ|досье|бумаг/.test(text)) return 'scroll';
  if (/\b(book|journal|diary|tome|codex|manual|notebook|novel|bible)\b|книг|дневник|журнал|блокнот|том\b/.test(text)) return 'book';
  if (/\b(phone|smartphone|comm|communicator|radio|tablet|datapad|laptop|device|scanner|tracker|watch|camera|headset|earpiece|terminal)\b|телефон|смартфон|рация|планшет|часы|устройств|сканер/.test(text)) return 'phone';
  if (/\b(card|badge|pass|id|license|ticket|tally|seal|token|emblem|crest|permit|passcard)\b|карта|пропуск|жетон|значок|билет|печат|удостоверен/.test(text)) return 'card';
  if (/\b(coin|gold|silver|cash|money|credit|bill|wallet|purse|pouch|ahn|yen|dollar|currency)\b|монет|золот|деньг|кошел|купюр/.test(text)) return 'coin';
  if (/\b(gem|crystal|diamond|ruby|emerald|sapphire|amethyst|shard|stone|orb|pearl|core)\b|кристалл|камен|самоцвет|алмаз|рубин|осколок|сфер/.test(text)) return 'gem';
  if (/\b(ring|amulet|pendant|locket|bracelet|necklace|brooch|charm|trinket|earring|crown)\b|кольц|амулет|кулон|браслет|брошь|талисман/.test(text)) return 'ring';
  if (/\b(wine|beer|ale|whiskey|vodka|tea|coffee|water|juice|milk|bottle|cup|mug|canteen|thermos|drink)\b|вино|пиво|вода|чай|кофе|бутылк|фляг|напиток/.test(text)) return 'drink';
  if (/\b(bread|ration|meat|apple|fruit|cake|candy|chocolate|food|meal|snack|sandwich|cheese|cookie)\b|еда|хлеб|паёк|яблок|фрукт|шоколад|конфет/.test(text)) return 'food';
  if (/\b(lantern|torch|flashlight|lamp|candle|lighter|flare|match)\b|фонар|факел|ламп|свеч|зажигалк/.test(text)) return 'light';
  if (/\b(wrench|hammer|screwdriver|crowbar|pliers|rope|chain|cuffs|handcuffs|toolkit|tool|wire|tape|compass|binoculars)\b|инструмент|веревк|цепь|наручник|компас|бинокл|лом\b/.test(text)) return 'tool';
  if (/\b(ammo|bullet|shell|magazine|clip|cartridge|grenade|bomb|explosive)\b|патрон|пул|магазин|гранат|бомб/.test(text)) return 'ammo';
  if (/\b(bag|pack|backpack|satchel|case|briefcase|box|chest|kit|pouch|sack|holster)\b|сумк|рюкзак|кейс|коробк|сундук|мешок/.test(text)) return 'bag';
  return 'item';
}

function kiIconSvg(key) {
  const path = KI_ICONS[key] || KI_ICONS.item;
  return `<svg class="kw-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

function renderInventoryPanel(body, id, actor) {
  const allItems = [...(actor.inventory || [])];
  let mode = localStorage.getItem('kuro-inventory-view') || 'grid';
  let eqFilter = 'all';

  const toolbar = sheetNode('div', undefined, 'kw-toolbar');
  const modeWrap = sheetNode('div', undefined, 'kw-mode-toggle');
  const btnGrid = command('Grid', () => { mode = 'grid'; localStorage.setItem('kuro-inventory-view', mode); redraw(); });
  const btnList = command('List', () => { mode = 'list'; localStorage.setItem('kuro-inventory-view', mode); redraw(); });
  modeWrap.append(btnGrid, btnList);

  const filter = select([['all', 'All items'], ['equipped', 'Equipped'], ['carried', 'Carried / Bag']], 'all');
  filter.setAttribute('aria-label', 'Inventory filter');
  filter.onchange = () => { eqFilter = filter.value; redraw(); };

  const eqCount = allItems.filter(i => i.equipped).length;
  const countBadge = sheetNode('span', `${eqCount ? `Eq · ${eqCount} / ` : ''}${allItems.length} items`, 'kw-count-pill');
  const addBtn = command('Add item', () => editSheetItem(id, 'inventory'));

  toolbar.append(modeWrap, filter, countBadge, addBtn);
  body.append(toolbar);

  const contentHost = sheetNode('div', undefined, 'kw-content-host');
  body.append(contentHost);

  function redraw() {
    btnGrid.classList.toggle('btn-accent', mode === 'grid');
    btnList.classList.toggle('btn-accent', mode === 'list');
    contentHost.replaceChildren();

    const filtered = eqFilter === 'equipped'
      ? allItems.filter(i => i.equipped)
      : eqFilter === 'carried'
        ? allItems.filter(i => !i.equipped)
        : allItems;

    if (mode === 'list') {
      const list = sheetNode('div', undefined, 'sheet-items');
      if (!filtered.length) list.append(sheetNode('p', 'No items match this filter.', 'sheet-muted'));
      for (const item of filtered) {
        const entry = sheetNode('section', undefined, 'sheet-item');
        const title = sheetNode('div', undefined, 'sheet-item-title');
        title.append(sheetNode('h3', item.name), command('Edit', () => editSheetItem(id, 'inventory', item)));
        entry.append(title);
        if (item.description) entry.append(sheetNode('p', item.description));
        const data = Object.fromEntries(Object.entries(item).filter(([k, v]) => !['id', 'name', 'description'].includes(k) && v !== ''));
        entry.append(sheetData(data));
        list.append(entry);
      }
      contentHost.append(list);
      return;
    }

    // LT-style Inventory Grid + Detail Inspector
    const layout = sheetNode('div', undefined, 'ki-layout');
    const gridWrap = sheetNode('div', undefined, 'ki-grid-wrap');
    const grid = sheetNode('div', undefined, 'ki-grid');

    // Keep equipped items first for quick scanning
    const sorted = [...filtered].sort((a, b) => Number(Boolean(b.equipped)) - Number(Boolean(a.equipped)));
    if (!kiSelectedItemId || !sorted.some(i => i.id === kiSelectedItemId)) {
      kiSelectedItemId = sorted[0]?.id || null;
    }

    const totalSlots = Math.max(15, Math.ceil(sorted.length / 5) * 5);
    for (let idx = 0; idx < totalSlots; idx++) {
      const item = sorted[idx];
      const cell = document.createElement('button');
      cell.type = 'button';
      if (item) {
        const isSel = item.id === kiSelectedItemId;
        const qty = Number(item.quantity ?? 1);
        cell.className = `ki-slot is-occupied${item.equipped ? ' is-equipped' : ''}${isSel ? ' is-active' : ''}`;
        cell.title = `${item.name}${qty > 1 ? ` (x${qty})` : ''}${item.equipped ? ' [Equipped]' : ''}`;
        cell.innerHTML =
          (item.equipped ? '<span class="ki-eq-pip" title="Equipped">E</span>' : '') +
          kiIconSvg(kiPickIconKey(item)) +
          `<span class="ki-slot-name">${esc(item.name)}</span>` +
          (qty > 1 ? `<span class="ki-qty">&times;${qty}</span>` : '');
        cell.onclick = () => { kiSelectedItemId = item.id; redraw(); };
      } else {
        cell.className = 'ki-slot is-empty';
        cell.title = 'Empty slot — click to add item';
        cell.setAttribute('aria-label', 'Empty inventory slot');
        cell.onclick = () => editSheetItem(id, 'inventory');
      }
      grid.append(cell);
    }
    gridWrap.append(grid);

    const inspector = sheetNode('div', undefined, 'kw-inspector');
    const activeItem = sorted.find(i => i.id === kiSelectedItemId) || null;
    const inspHead = sheetNode('div', undefined, 'kw-insp-head');
    inspHead.append(
      sheetNode('span', activeItem ? (activeItem.equipped ? 'Equipped Item' : 'Carried Item') : 'Inventory', 'kw-insp-zone'),
      sheetNode('small', activeItem ? `Qty ${activeItem.quantity ?? 1}` : 'Empty')
    );
    inspector.append(inspHead);

    if (!activeItem) {
      const empty = sheetNode('div', undefined, 'kw-empty');
      empty.append(sheetNode('p', 'No items recorded yet.', 'sheet-muted'));
      empty.append(command('+ Add item', () => editSheetItem(id, 'inventory')));
      inspector.append(empty);
    } else {
      const card = sheetNode('article', undefined, 'kw-item');
      const head = sheetNode('div', undefined, 'kw-item-head');
      const iconWrap = document.createElement('div');
      iconWrap.innerHTML = kiIconSvg(kiPickIconKey(activeItem));
      const titleWrap = sheetNode('div', undefined, 'kw-item-titlewrap');
      titleWrap.append(
        sheetNode('h3', activeItem.name),
        sheetNode('small', [activeItem.equipped ? 'Equipped' : 'Carried', activeItem.slot, activeItem.location].filter(Boolean).join(' / '))
      );
      const editBtn = command('Edit', () => editSheetItem(id, 'inventory', activeItem));
      head.append(iconWrap.firstElementChild, titleWrap, editBtn);
      card.append(head);

      if (activeItem.description) card.append(sheetNode('p', activeItem.description, 'kw-item-desc'));

      const quickRow = sheetNode('div', undefined, 'ki-quick-row');
      const toggleEq = command(activeItem.equipped ? 'Unequip' : 'Equip', async () => {
        if (busy || !activeSession) return;
        const updated = structuredClone(actor);
        const target = (updated.inventory || []).find(i => i.id === activeItem.id);
        if (!target) return;
        target.equipped = !target.equipped;
        await saveSystems(id === 'player' ? { player: updated } : { characters: activeSession.characters.map(c => c.id === id ? updated : c) });
        showCharacterSheet(id, 'inventory');
      });
      toggleEq.className = 'btn btn-sm';
      quickRow.append(toggleEq);
      card.append(quickRow);

      const extraEntries = Object.entries(activeItem).filter(
        ([k, v]) => !['id', 'name', 'description'].includes(k) && v !== '' && v !== undefined && v !== null
      );
      if (extraEntries.length) {
        const details = sheetNode('details', undefined, 'kw-facts');
        details.open = true;
        details.append(sheetNode('summary', 'Details'));
        const dl = sheetNode('dl', undefined, 'kw-fields');
        for (const [k, v] of extraEntries) {
          dl.append(sheetNode('dt', sheetLabel(k)), sheetNode('dd', typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)));
        }
        details.append(dl);
        card.append(details);
      }
      inspector.append(card);
    }

    layout.append(gridWrap, inspector);
    contentHost.append(layout);
  }

  redraw();
}

function renderSectionCustomStats(actor, targetSection, headingText) {
  const statCfg = activeSession?.statConfig || { mode: 'rpg-lite', customStats: [] };
  const isPlayer = actor.id === 'player';
  const defs = (statCfg.customStats || []).filter(s => {
    if (s.hidden) return false;
    if ((s.section || 'main') !== targetSection) return false;
    if (s.scope === 'player' && !isPlayer) return false;
    if (s.scope === 'npc' && isPlayer) return false;
    return true;
  });
  if (!defs.length) return null;
  const stats = actor.stats || {};
  const wrap = sheetNode('div', undefined, 'h-section-card');
  if (headingText) {
    const h = sheetNode('h3', headingText);
    h.style.marginTop = '0';
    wrap.append(h);
  }
  const bars = sheetNode('div', undefined, 'vital-grid');
  const vals = sheetNode('dl', undefined, 'attribute-grid');
  for (const def of defs) {
    const val = stats[def.key] ?? def.defaultValue ?? 0;
    const unit = def.unit ? ` ${def.unit}` : '';
    if (def.kind === 'bar') {
      const maxKey = 'max' + def.key[0].toUpperCase() + def.key.slice(1);
      const max = stats[maxKey] ?? def.max ?? 100;
      const min = def.min ?? 0;
      const colorCls = def.color ? ` bar-${def.color}` : '';
      const item = sheetNode('div', undefined, 'vital ' + def.key + colorCls);
      const cap = sheetNode('div', undefined, 'vital-caption');
      cap.append(sheetNode('span', def.label || sheetLabel(def.key)), sheetNode('strong', `${val} / ${max}${unit}`));
      const meter = document.createElement('progress');
      meter.max = max > min ? (max - min) : 1;
      meter.value = Math.max(0, val - min);
      meter.setAttribute('aria-label', def.label || def.key);
      item.append(cap, meter);
      bars.append(item);
    } else {
      const item = sheetNode('div');
      item.append(sheetNode('dt', def.label || sheetLabel(def.key)), sheetNode('dd', `${val}${unit}`));
      vals.append(item);
    }
  }
  if (bars.childElementCount) wrap.append(bars);
  if (vals.childElementCount) wrap.append(vals);
  return wrap;
}

function characterVitals(actor){
  const root=sheetNode('div',undefined,'vital-grid');const used=new Set();
  const inSex=Boolean(actor.state?.hState?.inSexualScene);
  const statCfg=activeSession?.statConfig||{mode:'rpg-lite',customStats:[]};
  const customMap=new Map((statCfg.customStats||[]).map(s=>[s.key.toLowerCase(),s]));
  const currencySym=statCfg.currency?.symbol||'';
  const SEXUAL_VITALS=new Set(['arousal','lust','corruption','inhibition']);
  for(const [key,value]of Object.entries(actor.stats||{})){
    const maximum='max'+key[0].toUpperCase()+key.slice(1);
    if(!(maximum in (actor.stats||{})))continue;
    used.add(key);used.add(maximum);
    const def=customMap.get(key.toLowerCase());
    if(def?.hidden)continue;
    if(def?.section && def.section !== 'main')continue;
    if(SEXUAL_VITALS.has(key.toLowerCase())&&!inSex)continue;
    const colorCls=def?.color?` bar-${def.color}`:'';
    const label=def?.label||sheetLabel(key);
    const unit=def?.unit?` ${def.unit}`:'';
    const item=sheetNode('div',undefined,'vital '+key+colorCls);const caption=sheetNode('div',undefined,'vital-caption');caption.append(sheetNode('span',label),sheetNode('strong',`${value} / ${actor.stats[maximum]}${unit}`));
    const meter=document.createElement('progress');meter.max=actor.stats[maximum]>0?actor.stats[maximum]:1;meter.value=Math.max(0,value);meter.setAttribute('aria-label',label);item.append(caption,meter);root.append(item);
  }
  const attributes=sheetNode('dl',undefined,'attribute-grid');
  for(const [key,value]of Object.entries(actor.stats||{}))if(!used.has(key)){
    const def=customMap.get(key.toLowerCase());
    if(def?.hidden)continue;
    if(def?.section && def.section !== 'main')continue;
    const label=def?.label||(key==='money'?(statCfg.currency?.name||'Wealth'):sheetLabel(key));
    const display=key==='money'&&currencySym?`${currencySym}${Number(value).toLocaleString()}`:def?.unit?`${value} ${def.unit}`:String(value);
    const item=sheetNode('div');item.append(sheetNode('dt',label),sheetNode('dd',display));attributes.append(item);
  }
  const gVal = detectActorGender(actor);
  const gItem = sheetNode('div');
  const gSel = select([['female', '♀ Female'], ['male', '♂ Male'], ['neutral', '○ Neutral']], gVal);
  gSel.setAttribute('aria-label', 'Sex / Gender');
  gSel.style.cssText = 'width:100%;margin-top:2px;padding:3px 6px;font-size:12px';
  gSel.onchange = async () => {
    const nextGender = gSel.value;
    if (!busy && activeSession) {
      try {
        const updated = structuredClone(actor);
        updated.gender = nextGender;
        await saveSystems(actor.id === 'player' ? { player: updated } : { characters: activeSession.characters.map(c => c.id === actor.id ? updated : c) });
        actor.gender = nextGender;
      } catch {}
    }
  };
  const gDd = sheetNode('dd'); gDd.append(gSel);
  gItem.append(sheetNode('dt', 'Sex / Gender'), gDd);
  attributes.prepend(gItem);
  if(attributes.childElementCount)root.append(attributes);
  if(!Object.keys(actor.stats||{}).length&&!attributes.childElementCount)root.append(sheetNode('p','No recorded stats.','sheet-muted'));
  return root;
}

function sheetData(value){
  if(value===null||value===undefined||value==='')return sheetNode('span','Not recorded','sheet-muted');
  if(typeof value!=='object')return sheetNode('span',String(value));
  if(Array.isArray(value)){const list=sheetNode('ul');for(const item of value){const row=sheetNode('li');row.append(sheetData(item));list.append(row)}return list}
  const list=sheetNode('dl',undefined,'sheet-facts');for(const [key,item]of Object.entries(value)){const dd=sheetNode('dd');dd.append(sheetData(item));list.append(sheetNode('dt',sheetLabel(key)),dd)}return list;
}

function showCharacterSheet(id,view=sheetView){
  const actor=[activeSession.player,...activeSession.characters].find(c=>c.id===id);if(!actor)return;
  if(sheetActorId!==id){kwSelectedZone=null;kwSelectedItemId=null;kiSelectedItemId=null;}
  sheetActorId=id;sheetView=view;
  const root=editorModal(actor.name);root.classList.add('character-sheet');document.querySelector('.modal').classList.add('sheet-modal');
  document.querySelector('#control-actions button').textContent='Close';
  const toolbar=sheetNode('div',undefined,'sheet-toolbar');
  if (actor.avatar) {
    const av = document.createElement('img');
    av.src = actor.avatar; av.alt = actor.name;
    av.className = 'avatar-thumb-lg img-clickable';
    av.title = 'Click to view full size & download';
    av.style.cssText = 'position:relative;z-index:2;pointer-events:auto';
    av.addEventListener('mousedown', (e) => { e.stopPropagation(); });
    av.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof openImageLightbox === 'function') openImageLightbox(actor.avatar, actor.name);
    });
    toolbar.append(av);
  }
  const picker=select([activeSession.player,...activeSession.characters].map(c=>[c.id,c.name]),id);picker.setAttribute('aria-label','Character sheet');picker.onchange=()=>showCharacterSheet(picker.value);toolbar.append(picker,command('Portrait',()=>{if(typeof showPortraitStudioModal==='function')showPortraitStudioModal(id)}),command('Edit character',()=>editCharacter(id)));root.append(toolbar);
  const meta=[id==='player'?'Player':actor.role,activeSession.locations.find(l=>l.id===actor.locationId)?.name].filter(Boolean).join(' / ');
  const metaEl = sheetNode('p',meta,'sheet-muted');
  if (actor.dialogueColor) {
    const sw = document.createElement('span');
    sw.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:50%;background:${actor.dialogueColor};margin-left:8px;vertical-align:middle;border:1px solid var(--border)`;
    sw.title = 'Fixed dialogue color: ' + actor.dialogueColor;
    metaEl.append(sw);
  }
  root.append(metaEl);
  const tabs=sheetNode('div',undefined,'sheet-tabs');tabs.setAttribute('role','tablist');
  const isNormalMode = activeSession?.statConfig?.mode === 'normal';
  const showAbilitiesTab = !isNormalMode || (Array.isArray(actor.abilities) && actor.abilities.length > 0);
  const sheetTabList = [
    ['overview','Overview'],['hstate','H-State'],['skills','Skills'],['wardrobe','Clothing'],['inventory','Inventory'],
    ...(showAbilitiesTab ? [['abilities','Abilities']] : []),
    ['conditions','Conditions'],['relationships','Relationships'],
  ];
  for(const [key,label]of sheetTabList){
    const tab=command(label,()=>showCharacterSheet(id,key));tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(view===key));tabs.append(tab);
  }root.append(tabs);
  const body=sheetNode('div',undefined,'sheet-body');root.append(body);
  if(view==='overview'){
    body.append(characterVitals(actor));
    const otherTrackers = renderSectionCustomStats(actor, 'other', 'Other Trackers');
    if (otherTrackers) body.append(otherTrackers);
    if(id==='player'&&!actor.sheetInitialized)body.append(command('Initialize player sheet',async()=>{
      if(busy)throw new Error('A turn is already running');busy=true;
      try{activeSession=await api(`/api/sessions/${activeSession.id}/initialize-player`,'POST',{revision:activeSession.revision});renderSession();renderSystems();showCharacterSheet(id)}finally{busy=false}
    }));
    const prefHead=sheetNode('div',undefined,'sheet-item-title');
    prefHead.style.marginTop='10px';
    prefHead.append(sheetNode('h3','Likes & Dislikes'),command('Edit Preferences',()=>editLikesDislikes(id)));
    body.append(prefHead);
    const likesArr=Array.isArray(actor.likes)?actor.likes:[];
    const dislikesArr=Array.isArray(actor.dislikes)?actor.dislikes:[];
    if(!likesArr.length&&!dislikesArr.length){
      body.append(sheetNode('p','No likes or dislikes recorded yet.','sheet-muted'));
    }else{
      if(likesArr.length){
        const row=sheetNode('div',undefined,'pref-pills');
        for(const item of likesArr)row.append(sheetNode('span','+ '+item,'like-pill'));
        body.append(row);
      }
      if(dislikesArr.length){
        const row=sheetNode('div',undefined,'pref-pills');
        for(const item of dislikesArr)row.append(sheetNode('span','− '+item,'dislike-pill'));
        body.append(row);
      }
    }
    for(const key of ['description','basicInfo','personality','speech','backstory','state']){
      if(!actor[key])continue;
      const val=key==='state'&&typeof actor[key]==='object'?Object.fromEntries(Object.entries(actor[key]).filter(([k])=>k!=='hState')):actor[key];
      if(val&&Object.keys(Object(val)).length){body.append(sheetNode('h3',sheetLabel(key)),sheetData(val));}
    }
  }else if(view==='hstate'){
    renderHStateTab(body, actor, id);
  }else if(view==='relationships'){
    const AXES=[
      ['romance','Rom','Romance','pos'],
      ['friendship','Fri','Friendship','pos'],
      ['closeness','Clo','Closeness','pos'],
      ['sex','Sex','Sex','pink'],
      ['animosity','Ani','Animosity','neg'],
      ['jealousy','Jea','Jealousy','neg'],
      ['contempt','Con','Contempt','neg'],
      ['unique','Uni','Unique','purple'],
    ];
    const renderRelMatrix=(entries)=>{
      const extraAxes=[...new Set(entries.flatMap(e=>Object.keys(e.rel||{})))].filter(k=>!AXES.some(a=>a[0]===k));
      const cols=[...AXES,...extraAxes.map(k=>[k,sheetLabel(k).slice(0,4),sheetLabel(k),'pos'])];
      const wrap=sheetNode('div',undefined,'table-scroll');
      const table=sheetNode('table',undefined,'rel-matrix');
      const thead=document.createElement('thead');
      const hrow=document.createElement('tr');
      hrow.append(sheetNode('th','Character'));
      for(const [,short,full]of cols){const th=sheetNode('th',short);th.title=full;hrow.append(th);}
      thead.append(hrow);table.append(thead);
      const tbody=document.createElement('tbody');
      for(const entry of entries){
        const tr=document.createElement('tr');
        const tdName=sheetNode('td',undefined,'rel-target');
        tdName.append(sheetNode('strong',entry.name));
        if(entry.isRef)tdName.append(sheetNode('span',' (ref)','sheet-muted'));
        tr.append(tdName);
        const rel=entry.rel||{};
        for(const [axis,,,tone]of cols){
          const v=rel[axis];
          const num=typeof v==='number'?v:0;
          const td=sheetNode('td',v===undefined?'—':String(v),'rel-cell'+(num>0?' rel-'+tone:num<0?' rel-neg':' rel-zero'));
          tr.append(td);
        }
        tbody.append(tr);
        if(entry.note||entry.legacyScore){
          const noteRow=document.createElement('tr');noteRow.className='rel-note-row';
          const tdNote=document.createElement('td');tdNote.colSpan=cols.length+1;
          tdNote.textContent=[entry.note,entry.legacyScore].filter(Boolean).join(' · ');
          noteRow.append(tdNote);tbody.append(noteRow);
        }
      }
      table.append(tbody);wrap.append(table);return wrap;
    };

    const allActors=[activeSession.player,...activeSession.characters];
    const outgoingTargets=[...new Set([...Object.keys(actor.relationships||{}),...Object.keys(actor.relationshipNotes||{}),...Object.keys(actor.relationshipScores||{})])];
    const outgoingEntries=outgoingTargets.map(target=>{
      const reference=activeSession.references?.find(r=>r.id===target);
      const name=allActors.find(c=>c.id===target)?.name||reference?.name||target;
      return {
        name, isRef: Boolean(reference),
        rel: actor.relationships?.[target]||{},
        note: actor.relationshipNotes?.[target]||'',
        legacyScore: target in (actor.relationshipScores||{}) ? `Untyped score: ${actor.relationshipScores[target]} (scale unspecified)` : '',
      };
    });
    const incomingEntries=allActors.filter(other=>other.id!==id&&(other.relationships?.[id]||other.relationshipNotes?.[id]||id in (other.relationshipScores||{}))).map(other=>({
      name: other.name, isRef: false,
      rel: other.relationships?.[id]||{},
      note: other.relationshipNotes?.[id]||'',
      legacyScore: id in (other.relationshipScores||{}) ? `Untyped score: ${other.relationshipScores[id]} (scale unspecified)` : '',
    }));

    const factionStandings = renderSectionCustomStats(actor, 'factions', 'Faction Standings');
    if (factionStandings) body.append(factionStandings);

    if(!outgoingEntries.length&&!incomingEntries.length){
      if (!factionStandings) body.append(sheetNode('p','No recorded relationships.','sheet-muted'));
    }else{
      if(outgoingEntries.length){
        body.append(sheetNode('h3',`${actor.name}'s View of Others`),renderRelMatrix(outgoingEntries));
      }
      if(incomingEntries.length){
        body.append(sheetNode('h3',`How Others View ${actor.name}`),renderRelMatrix(incomingEntries));
      }
    }
    const btnWrap=sheetNode('div',undefined,'btn-row');
    btnWrap.append(command('Edit relationship',editRelationship));
    body.append(btnWrap);
  }else if(view==='wardrobe'){
    renderWardrobePanel(body,id,actor);
  }else if(view==='inventory'){
    renderInventoryPanel(body,id,actor);
  }else{
    body.append(command('Add '+({skills:'skill',wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[view]),()=>editSheetItem(id,view)));
    let items=actor[view]||[];
    const list=sheetNode('div',undefined,'sheet-items');body.append(list);
    if(!items.length)list.append(sheetNode('p','No records yet.','sheet-muted'));
    for(const item of items){
      const entry=sheetNode('section',undefined,'sheet-item');entry.dataset.status=item.status||'';
      const title=sheetNode('div',undefined,'sheet-item-title');title.append(sheetNode('h3',item.name),command('Edit',()=>editSheetItem(id,view,item)));entry.append(title);
      if(view==='skills'){
        const lvl=Number(item.level??1);
        const maxLvl=lvl>10?100:10;
        if(item.category)entry.append(sheetNode('p',item.category,'sheet-muted'));
        const meterRow=sheetNode('div',undefined,'skill-meter');
        const meter=document.createElement('progress');meter.max=maxLvl;meter.value=Math.max(0,lvl);meter.setAttribute('aria-label',item.name);
        meterRow.append(meter,sheetNode('strong',`Lv ${lvl} / ${maxLvl}`));
        entry.append(meterRow);
        if(item.description)entry.append(sheetNode('p',item.description));
        list.append(entry);
        continue;
      }
      if(item.description)entry.append(sheetNode('p',item.description));
      if(view==='wardrobe'){
        entry.append(sheetNode('p',[sheetLabel(item.layer),item.status,item.slots.join(', ')].filter(Boolean).join(' / '),'sheet-muted'));
        const metrics=sheetNode('div',undefined,'garment-metrics');for(const key of ['durability','cleanliness','wetness']){const label=sheetNode('label',`${sheetLabel(key)} ${item[key]}%`);const meter=sheetNode('progress');meter.max=100;meter.value=item[key];meter.setAttribute('aria-label',sheetLabel(key));label.append(meter);metrics.append(label)}entry.append(metrics);
      }
      const data=Object.fromEntries(Object.entries(item).filter(([key,value])=>!['id','name','description','slots','layer','status','durability','cleanliness','wetness'].includes(key)&&value!==''));entry.append(sheetData(data));list.append(entry);
    }
    if(view==='wardrobe'&&actor.clothes){const legacy=sheetNode('details');legacy.append(sheetNode('summary','Legacy clothing notes'),sheetData(actor.clothes));body.append(legacy)}
  }
}

function editLikesDislikes(actorId){
  if(busy)return;
  const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===actorId));
  if(!actor)return;
  const root=editorModal(`Likes & Dislikes — ${actor.name}`);
  const likesInput=document.createElement('textarea');
  likesInput.rows=4;
  likesInput.placeholder='One item per line (or comma-separated)';
  likesInput.value=(actor.likes||[]).join('\n');
  const dislikesInput=document.createElement('textarea');
  dislikesInput.rows=4;
  dislikesInput.placeholder='One item per line (or comma-separated)';
  dislikesInput.value=(actor.dislikes||[]).join('\n');
  root.append(field('Likes',likesInput),field('Dislikes',dislikesInput));
  const parseList=val=>val.split(/[\n,]/).map(s=>s.trim()).filter(Boolean);
  document.getElementById('control-actions').append(command('Save',async()=>{
    if(busy)throw new Error('A turn is already running');
    actor.likes=parseList(likesInput.value);
    actor.dislikes=parseList(dislikesInput.value);
    await saveSystems(actorId==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===actorId?actor:c)});
    showCharacterSheet(actorId,'overview');
  }));
}

const sheetFields={
  skills:{name:'text',category:'text',level:'number',description:'text'},
  wardrobe:{name:'text',description:'text',slots:['head','neck','shoulders','torso','arms','hands','waist','legs','feet','back','other'],layer:['base','middle','outer','armor','accessory'],status:['worn','carried','stored','lost','destroyed'],material:'text',color:'text',fit:'text',coverage:'text',fastening:'text',alterations:'text',damage:'text',durability:'percent',cleanliness:'percent',wetness:'percent',location:'text',protection:'text',properties:'text'},
  inventory:{name:'text',description:'text',quantity:'number',equipped:'boolean',slot:'text',location:'text',condition:'text',effects:'text'},
  abilities:{name:'text',description:'text',kind:['skill','spell','passive','other'],cost:'text',limitations:'text'},
  conditions:{name:'text',description:'text',severity:['minor','moderate','severe'],duration:'text'},
};

function editSheetItem(actorId,collection,existing){
  if(busy)return;const actor=structuredClone([activeSession.player,...activeSession.characters].find(c=>c.id===actorId));
  const item=existing||{id:crypto.randomUUID(),level:1,quantity:1,durability:100,cleanliness:100,wetness:0,layer:'outer',status:'worn'};
  const root=editorModal(existing?'Edit '+existing.name:'New '+({skills:'skill',wardrobe:'garment',inventory:'item',abilities:'ability',conditions:'condition'}[collection]));
  const grid=sheetNode('div',undefined,'sheet-edit-grid');root.append(grid);const controls={};
  for(const [key,type]of Object.entries(sheetFields[collection])){
    if(key==='slots'){
      const group=sheetNode('fieldset');group.append(sheetNode('legend','Body slots'));const boxes=[];
      for(const slot of type){const box=input('','checkbox');box.checked=(item.slots||[]).includes(slot);box.value=slot;group.append(field(sheetLabel(slot),box));boxes.push(box)}
      grid.append(group);controls[key]=()=>boxes.filter(b=>b.checked).map(b=>b.value);continue;
    }
    let control;
    if(Array.isArray(type))control=select(type.map(v=>[v,sheetLabel(v)]),item[key]||type[0]);
    else if(type==='boolean'){control=input('','checkbox');control.checked=item[key]??false}
    else if(type==='percent'||type==='number'){control=input(item[key]??0,'number');control.min=0;control.max=type==='percent'?100:100000;control.step=type==='percent'?'any':'1'}
    else{control=key==='description'?document.createElement('textarea'):input();control.value=item[key]||''}
    grid.append(field(sheetLabel(key),control));controls[key]=()=>{
      if(type==='boolean')return control.checked;
      if(type==='percent'||type==='number'){if(!control.value||!control.checkValidity())throw new Error('Invalid '+sheetLabel(key));return Number(control.value)}return control.value;
    };
  }
  const save=async(remove=false)=>{
    if(busy)throw new Error('A turn is already running');
    const values=Object.fromEntries(Object.entries(controls).map(([key,read])=>[key,read()]));if(!remove&&!values.name.trim())throw new Error('Name is required');
    const items=(actor[collection]||[]).filter(i=>i.id!==item.id);if(!remove)items.push({id:item.id,...values});actor[collection]=items;
    await saveSystems(actorId==='player'?{player:actor}:{characters:activeSession.characters.map(c=>c.id===actorId?actor:c)});showCharacterSheet(actorId,collection);
  };
  const actions=document.getElementById('control-actions');actions.append(command('Save',()=>save()));
  if(existing)actions.append(command('Delete record',async()=>{if(confirm('Delete this record permanently?'))await save(true)}));
}

function defaultHState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    inSexualScene: Boolean(src.inSexualScene),
    orgasm: { current: Number(src.orgasm?.current ?? 0), count: Number(src.orgasm?.count ?? 0) },
    vitality: Number(src.vitality ?? 100),
    cycle: {
      day: Number(src.cycle?.day ?? 1),
      totalDays: Number(src.cycle?.totalDays ?? 28),
      phase: String(src.cycle?.phase ?? 'Follicular'),
      pregnancy: String(src.cycle?.pregnancy ?? 'No'),
      conceptionChance: Number(src.cycle?.conceptionChance ?? 0),
    },
    sexBody: {
      breasts: String(src.sexBody?.breasts ?? ''),
      pussy: String(src.sexBody?.pussy ?? ''),
      ass: String(src.sexBody?.ass ?? ''),
      thighs: String(src.sexBody?.thighs ?? ''),
      penis: String(src.sexBody?.penis ?? ''),
    },
    insertions: Array.isArray(src.insertions) ? src.insertions : [],
    fluidsInside: Array.isArray(src.fluidsInside) ? src.fluidsInside : [],
    sexSkills: Array.isArray(src.sexSkills) ? src.sexSkills : [],
    fetishes: Array.isArray(src.fetishes) ? src.fetishes : [],
    antiFetishes: Array.isArray(src.antiFetishes) ? src.antiFetishes : [],
  };
}

function renderHStateTab(body, actor, actorId, editing = false) {
  body.replaceChildren();
  const hs = defaultHState(actor.state?.hState);
  const saveH = async (nextHs) => {
    if (busy) throw new Error('A turn is already running');
    const copy = structuredClone(actor);
    copy.state = { ...(copy.state || {}), hState: nextHs };
    await saveSystems(actorId === 'player' ? { player: copy } : { characters: activeSession.characters.map(c => c.id === actorId ? copy : c) });
    showCharacterSheet(actorId, 'hstate');
  };

  const sceneStatus = sheetNode('div', hs.inSexualScene ? 'Sexual scene: Active (managed by engine)' : 'Sexual scene: Inactive (managed by engine)', 'status-pill' + (hs.inSexualScene ? ' active' : ''));

  if (!editing) {
    // Clean, balanced read-only H-State view with header Edit button
    const headBar = sheetNode('div', undefined, 'h-head-bar');
    headBar.append(sceneStatus, command('Edit H-State', () => renderHStateTab(body, actor, actorId, true)));
    body.append(headBar);

    const summary = sheetNode('div', undefined, 'h-summary-grid');
    const addCard = (lbl, mainVal, subVal = '') => {
      const card = sheetNode('div', undefined, 'h-summary-card');
      card.append(sheetNode('div', lbl, 'h-sum-label'), sheetNode('div', mainVal, 'h-sum-val'));
      if (subVal) card.append(sheetNode('div', subVal, 'h-sum-sub'));
      summary.append(card);
    };
    addCard('Sexual Vitality', `${hs.vitality} / 100`);
    addCard('Orgasm Meter', `${hs.orgasm.current} / 100`, `Climaxes: ${hs.orgasm.count}`);
    addCard('Cycle', `Day ${hs.cycle.day}/${hs.cycle.totalDays} · ${hs.cycle.phase}`, `Pregnancy: ${hs.cycle.pregnancy} (${hs.cycle.conceptionChance}%)`);
    body.append(summary);

    const sexStats = ['arousal', 'lust', 'corruption', 'inhibition'].filter(k => k in (actor.stats || {}));
    if (sexStats.length) {
      const vitalsCard = sheetNode('div', undefined, 'h-section-card');
      const vitals = sheetNode('div', undefined, 'vital-grid h-vitals');
      for (const key of sexStats) {
        const val = actor.stats[key];
        const max = actor.stats['max' + key[0].toUpperCase() + key.slice(1)] ?? 100;
        const item = sheetNode('div', undefined, 'vital ' + key);
        const cap = sheetNode('div', undefined, 'vital-caption');
        cap.append(sheetNode('span', sheetLabel(key)), sheetNode('strong', `${val} / ${max}`));
        const meter = document.createElement('progress');
        meter.max = max > 0 ? max : 100; meter.value = Math.max(0, val);
        item.append(cap, meter); vitals.append(item);
      }
      vitalsCard.append(vitals);
      body.append(vitalsCard);
    }
    const customH = renderSectionCustomStats(actor, 'h-state', 'Custom H-Trackers');
    if (customH) body.append(customH);

    const bodyParts = Object.entries(hs.sexBody).filter(([, v]) => v && v.trim() !== '');
    const bodyCard = sheetNode('div', undefined, 'h-section-card');
    bodyCard.append(sheetNode('h3', 'Sex Body'));
    if (bodyParts.length) {
      const grid = sheetNode('div', undefined, 'h-body-grid');
      for (const [k, v] of bodyParts) {
        const row = sheetNode('div', undefined, 'h-body-row');
        row.append(sheetNode('span', sheetLabel(k), 'h-body-k'), sheetNode('span', v, 'h-body-v'));
        grid.append(row);
      }
      bodyCard.append(grid);
    } else {
      bodyCard.append(sheetNode('p', 'No anatomical details recorded.', 'sheet-muted'));
    }
    body.append(bodyCard);

    if (hs.insertions.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      c.append(sheetNode('h3', 'Insertions (cm)'));
      const ul = sheetNode('ul');
      for (const x of hs.insertions) ul.append(sheetNode('li', `${x.canal}: ${x.depthCm}/${x.maxDepthCm}cm${x.comment ? ' (' + x.comment + ')' : ''}`));
      c.append(ul); body.append(c);
    }
    if (hs.fluidsInside.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      c.append(sheetNode('h3', 'Fluids Inside (ml)'));
      const ul = sheetNode('ul');
      for (const x of hs.fluidsInside) ul.append(sheetNode('li', `${x.canal}: ${x.currentMl}/${x.capacityMl}ml${x.fluidTypes ? ' ' + x.fluidTypes : ''}`));
      c.append(ul); body.append(c);
    }
    if (hs.sexSkills.length || hs.fetishes.length || hs.antiFetishes.length) {
      const c = sheetNode('div', undefined, 'h-section-card');
      if (hs.sexSkills.length) {
        c.append(sheetNode('h3', 'Sex Skills'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const s of hs.sexSkills) pills.append(sheetNode('span', `${s.name} Lv ${s.level ?? 0}`, 'persona-tag-pill'));
        c.append(pills);
      }
      if (hs.fetishes.length) {
        c.append(sheetNode('h3', 'Fetishes'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const f of hs.fetishes) pills.append(sheetNode('span', `${f.name} L${f.level ?? 1}`, 'like-pill'));
        c.append(pills);
      }
      if (hs.antiFetishes.length) {
        c.append(sheetNode('h3', 'Anti-Fetishes'));
        const pills = sheetNode('div', undefined, 'pref-pills');
        for (const f of hs.antiFetishes) pills.append(sheetNode('span', `${f.name} L${f.level ?? 1}`, 'dislike-pill'));
        c.append(pills);
      }
      body.append(c);
    }
    return;
  }
  body.append(sceneStatus);

  const orgasmVal = input(hs.orgasm.current, 'number'); orgasmVal.min = 0; orgasmVal.max = 100;
  const orgasmCount = input(hs.orgasm.count, 'number'); orgasmCount.min = 0;
  const vitality = input(hs.vitality, 'number'); vitality.min = 0; vitality.max = 100;
  const cycleDay = input(hs.cycle.day, 'number'); cycleDay.min = 1;
  const cycleTotal = input(hs.cycle.totalDays, 'number'); cycleTotal.min = 1;
  const cyclePhase = input(hs.cycle.phase);
  const pregnancy = input(hs.cycle.pregnancy);
  const conception = input(hs.cycle.conceptionChance, 'number'); conception.min = 0; conception.max = 100;

  const grid = sheetNode('div', undefined, 'sheet-edit-grid');
  grid.append(
    field('Sexual vitality (0-100)', vitality),
    field('Orgasm meter (0-100)', orgasmVal),
    field('Climax count', orgasmCount),
    field('Cycle day', cycleDay),
    field('Cycle total days', cycleTotal),
    field('Cycle phase', cyclePhase),
    field('Pregnancy status', pregnancy),
    field('Conception chance (%)', conception)
  );
  body.append(grid);

  const bodyHeading = sheetNode('h3', 'Sex Body');
  body.append(bodyHeading);
  const bodyGrid = sheetNode('div', undefined, 'sheet-edit-grid');
  const bodyInputs = {};
  for (const part of ['breasts', 'pussy', 'ass', 'thighs', 'penis']) {
    bodyInputs[part] = input(hs.sexBody[part]);
    bodyGrid.append(field(sheetLabel(part), bodyInputs[part]));
  }
  body.append(bodyGrid);

  const insJson = document.createElement('textarea');
  insJson.rows = 2;
  insJson.value = hs.insertions.map(x => `${x.canal}: ${x.depthCm}/${x.maxDepthCm}cm${x.comment ? ' (' + x.comment + ')' : ''}`).join('\n');
  insJson.placeholder = 'One per line: Vagina: 14/16cm (Deep)';
  const flJson = document.createElement('textarea');
  flJson.rows = 2;
  flJson.value = hs.fluidsInside.map(x => `${x.canal}: ${x.currentMl}/${x.capacityMl}ml ${x.fluidTypes || ''}`).join('\n');
  flJson.placeholder = 'One per line: Womb: 45/150ml Cum';
  body.append(field('Insertions (cm)', insJson), field('Fluids inside (ml)', flJson));

  const saveBtn = command('Save H-State', async () => {
    const parseIns = insJson.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^([^:]+):\s*([\d.]+)\s*\/\s*([\d.]+)\s*cm(?:\s*\(([^)]+)\))?/i);
      return m ? { canal: m[1].trim(), depthCm: Number(m[2]), maxDepthCm: Number(m[3]), comment: (m[4] || '').trim() } : { canal: l, depthCm: 0, maxDepthCm: 0, comment: '' };
    });
    const parseFl = flJson.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^([^:]+):\s*([\d.]+)\s*\/\s*([\d.]+)\s*ml(?:\s+(.*))?/i);
      return m ? { canal: m[1].trim(), currentMl: Number(m[2]), capacityMl: Number(m[3]), fluidTypes: (m[4] || 'Fluid').trim() } : { canal: l, currentMl: 0, capacityMl: 0, fluidTypes: '' };
    });
    await saveH({
      ...hs,
      inSexualScene: hs.inSexualScene,
      orgasm: { current: Number(orgasmVal.value) || 0, count: Number(orgasmCount.value) || 0 },
      vitality: Number(vitality.value) || 0,
      cycle: {
        day: Number(cycleDay.value) || 1,
        totalDays: Number(cycleTotal.value) || 28,
        phase: cyclePhase.value.trim(),
        pregnancy: pregnancy.value.trim() || 'No',
        conceptionChance: Number(conception.value) || 0,
      },
      sexBody: Object.fromEntries(Object.entries(bodyInputs).map(([k, el]) => [k, el.value.trim()])),
      insertions: parseIns,
      fluidsInside: parseFl,
    });
  });
  const climaxBtn = command('+ Record Climax', async () => {
    await saveH({ ...hs, orgasm: { current: 0, count: hs.orgasm.count + 1 } });
  });
  const btnRow = sheetNode('div', undefined, 'btn-row');
  btnRow.append(command('Cancel', () => renderHStateTab(body, actor, actorId, false)), climaxBtn, saveBtn);
  body.append(btnRow);
}
