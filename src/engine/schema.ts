import { z } from 'zod';

const id = z.string().min(1).max(150);
const text = z.string().max(500000);
export const Stats = z.record(z.string(), z.number().finite());
// Normalize explicit numeric strings in model stat patches ("85" -> 85), never blanks/booleans/prose.
const GeneratedStatValue = z.preprocess(value => typeof value === 'string' &&
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?[0-9]+)?$/.test(value.trim()) ? Number(value.trim()) : value,
z.number().finite());
export const GeneratedStats = z.record(z.string(), GeneratedStatValue);
export const Entity = z.object({ id, name: z.string().min(1).max(300) }).passthrough();
export const Skill = z.object({
  id,
  name: z.string().min(1).max(300),
  category: text.default(''),
  level: z.number().finite().min(0).max(100).default(1),
  description: text.default(''),
});
const GeneratedSkill = z.object({
  id: id.optional(),
  name: z.string().min(1).max(300),
  category: text.default(''),
  level: GeneratedStatValue.pipe(z.number().min(0).max(100)).default(1),
  description: text.default(''),
}).transform(s => ({
  ...s,
  id: s.id || ('skill-' + s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill'),
}));
export const CustomStatDef = z.object({
  key: z.string().min(1).max(80).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  label: z.string().min(1).max(120),
  kind: z.enum(['bar', 'value']).default('bar'),
  min: z.number().finite().default(0),
  max: z.number().finite().optional(),
  defaultValue: z.number().finite().optional(),
  unit: z.string().max(24).default(''),
  color: z.string().max(32).default('blue'),
  scope: z.enum(['all', 'player', 'npc']).default('all'),
  section: z.enum(['main', 'h-state', 'factions', 'other']).default('main'),
  showWhenZero: z.boolean().default(true),
  hidden: z.boolean().default(false),
});
export const SessionStatConfig = z.object({
  mode: z.enum(['rpg-lite', 'normal']).default('rpg-lite'),
  currency: z.object({
    name: z.string().max(60).default(''),
    symbol: z.string().max(12).default(''),
  }).optional(),
  customStats: z.array(CustomStatDef).max(20).default([]),
});
export type CustomStatDefData = z.infer<typeof CustomStatDef>;
export type SessionStatConfigData = z.infer<typeof SessionStatConfig>;
export const Ability = z.object({ id, name: text, description: text.default(''), kind: z.enum(['skill','spell','passive','other']).default('skill'), cost: text.default(''), limitations: text.default('') });
export const Condition = z.object({ id, name: text, description: text.default(''), severity: z.enum(['minor','moderate','severe']).default('minor'), duration: text.default('') });
const CONDITION_SEVERITY_MAP: Record<string, 'minor' | 'moderate' | 'severe'> = {
  minor: 'minor', mild: 'minor', low: 'minor', light: 'minor', slight: 'minor', negligible: 'minor',
  trivial: 'minor', subtle: 'minor', faint: 'minor', weak: 'minor', none: 'minor', minimal: 'minor',
  gentle: 'minor', soft: 'minor',
  moderate: 'moderate', medium: 'moderate', average: 'moderate', normal: 'moderate',
  noticeable: 'moderate', significant: 'moderate', notable: 'moderate', mid: 'moderate',
  intermittent: 'moderate', elevated: 'moderate',
  severe: 'severe', high: 'severe', major: 'severe', critical: 'severe', extreme: 'severe',
  intense: 'severe', heavy: 'severe', acute: 'severe', debilitating: 'severe', serious: 'severe',
  strong: 'severe', deep: 'severe', overwhelming: 'severe', fatal: 'severe', lethal: 'severe',
  permanent: 'severe',
};
const GeneratedConditionSeverity = z.preprocess(value => {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return CONDITION_SEVERITY_MAP[key] ?? value;
}, z.enum(['minor', 'moderate', 'severe'])).default('minor');
function makeConditionId(name: string): string {
  const ascii = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (ascii) return `cond-${ascii}`;
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return `cond-${(h >>> 0).toString(36)}`;
}
export const GeneratedCondition = z.preprocess(raw => {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    return { id: makeConditionId(trimmed), name: trimmed, severity: 'minor' };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if ((!obj.id || typeof obj.id !== 'string' || !obj.id.trim()) && typeof obj.name === 'string' && obj.name.trim()) {
      return { ...obj, id: makeConditionId(obj.name.trim()) };
    }
  }
  return raw;
}, Condition.extend({ severity: GeneratedConditionSeverity }));
export const InventoryItem = z.object({ id, name: text, description: text.default(''), quantity: z.number().int().min(0).max(100000).default(1), equipped: z.boolean().default(false), slot: text.default(''), location: text.default('carried'), condition: text.default(''), effects: text.default('') });
export const Garment = z.object({
  id, name: text, description: text.default(''), slots: z.array(z.enum(['head','neck','shoulders','torso','arms','hands','waist','legs','feet','back','other'])).default([]),
  layer: z.enum(['base','middle','outer','armor','accessory']).default('outer'),
  material: text.default(''), color: text.default(''), fit: text.default(''), coverage: text.default(''),
  status: z.enum(['worn','carried','stored','lost','destroyed']).default('worn'),
  fastening: text.default(''), alterations: text.default(''), damage: text.default(''),
  durability: z.number().min(0).max(100).default(100), cleanliness: z.number().min(0).max(100).default(100), wetness: z.number().min(0).max(100).default(0),
  location: text.default(''), protection: text.default(''), properties: text.default(''),
});
// Normalize only explicit numeric strings from models, never blanks, booleans or prose.
const GeneratedPercent = z.preprocess(value => typeof value === 'string' &&
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()) ? Number(value.trim()) : value,
z.number().finite().min(0).max(100));
const GARMENT_STATUS_MAP: Record<string, 'worn' | 'carried' | 'stored' | 'lost' | 'destroyed'> = {
  worn: 'worn', equipped: 'worn', on: 'worn', wearing: 'worn', displaced: 'worn', 'pulled aside': 'worn', 'partially worn': 'worn',
  summoned: 'worn', manifested: 'worn',
  carried: 'carried', in_bag: 'carried', held: 'carried', holding: 'carried',
  stored: 'stored', removed: 'stored', off: 'stored', unworn: 'stored', taken_off: 'stored', 'taken off': 'stored',
  unequipped: 'stored', stashed: 'stored', placed: 'stored', folded: 'stored', hanging: 'stored',
  dropped: 'stored', discarded: 'stored', undressed: 'stored', aside: 'stored', 'set aside': 'stored',
  reshaped: 'stored', transformed: 'stored', transmuted: 'stored', morphed: 'stored', reformed: 'stored',
  merged: 'stored', absorbed: 'stored', assimilated: 'stored', replaced: 'stored', overwritten: 'stored',
  dismissed: 'stored', dispelled: 'stored', unsummoned: 'stored', retracted: 'stored', concealed: 'stored', hidden: 'stored',
  lost: 'lost', missing: 'lost', stolen: 'lost', vanished: 'lost',
  destroyed: 'destroyed', ruined: 'destroyed', shredded: 'destroyed', broken: 'destroyed',
  dissolved: 'destroyed', consumed: 'destroyed', vaporized: 'destroyed', burned: 'destroyed', incinerated: 'destroyed',
};
const GeneratedGarmentStatusBase = z.preprocess(value => {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  if (GARMENT_STATUS_MAP[key]) return GARMENT_STATUS_MAP[key];
  if (/(destroy|ruin|shred|burn|vapor|dissolv|consum|incinerat|torn)/.test(key)) return 'destroyed';
  if (/(lost|miss|stol|vanish)/.test(key)) return 'lost';
  if (/(carr|bag|held|hold|pocket)/.test(key)) return 'carried';
  if (/(wear|worn|equip|summon|manifest)/.test(key)) return 'worn';
  return 'stored';
}, z.enum(['worn', 'carried', 'stored', 'lost', 'destroyed']));
const GeneratedGarmentStatus = GeneratedGarmentStatusBase.default('worn');
export const GeneratedGarment = Garment.extend({
  status: GeneratedGarmentStatus,
  durability: GeneratedPercent.default(100), cleanliness: GeneratedPercent.default(100), wetness: GeneratedPercent.default(0),
});
// Partial patch schemas for FrameworkUpdate: models often emit delta patches by id (omitting unchanged name/description/slots).
export const GeneratedGarmentPatch = z.object({
  id,
  name: text.optional(), description: text.optional(),
  slots: z.array(z.enum(['head','neck','shoulders','torso','arms','hands','waist','legs','feet','back','other'])).optional(),
  layer: z.enum(['base','middle','outer','armor','accessory']).optional(),
  material: text.optional(), color: text.optional(), fit: text.optional(), coverage: text.optional(),
  status: GeneratedGarmentStatusBase.optional(),
  fastening: text.optional(), alterations: text.optional(), damage: text.optional(),
  durability: GeneratedPercent.optional(), cleanliness: GeneratedPercent.optional(), wetness: GeneratedPercent.optional(),
  location: text.optional(), protection: text.optional(), properties: text.optional(),
});
export const GeneratedInventoryItemPatch = z.object({
  id,
  name: text.optional(), description: text.optional(),
  quantity: z.number().int().min(0).max(100000).optional(),
  equipped: z.boolean().optional(),
  slot: text.optional(), location: text.optional(), condition: text.optional(), effects: text.optional(),
});
export const GeneratedSkillPatch = z.object({
  id: id.optional(),
  name: z.string().min(1).max(300).optional(),
  category: text.optional(),
  level: GeneratedStatValue.pipe(z.number().min(0).max(100)).optional(),
  description: text.optional(),
}).refine(s => Boolean(s.id || s.name), 'Skill patch must include id or name').transform(s => ({
  ...s,
  id: s.id || ('skill-' + (s.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill'),
}));
export const CharacterGender = z.preprocess(value => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return value;
  const v = value.trim().toLowerCase();
  if (/^(f|female|woman|girl|she|her|жен|женск|девушк)/.test(v)) return 'female';
  if (/^(m|male|man|boy|he|him|муж|мужск|парен)/.test(v)) return 'male';
  if (/^(neutral|undefined|androgynous|nonbinary|non-binary|nb|other|unknown|средн|неопред)/.test(v)) return 'neutral';
  return 'neutral';
}, z.enum(['female', 'male', 'neutral']).optional());

export const Character = Entity.extend({
  aliases: z.array(z.string().min(1).max(150)).max(30).default([]),
  gender: CharacterGender,
  skills: z.array(Skill).max(100).default([]),
  likes: z.array(z.string().min(1).max(200)).max(50).default([]),
  dislikes: z.array(z.string().min(1).max(200)).max(50).default([]),
  abilities: z.array(Ability).max(100).default([]), conditions: z.array(Condition).max(100).default([]),
  inventory: z.array(InventoryItem).max(200).default([]), wardrobe: z.array(Garment).max(200).default([]),
  sheetInitialized: z.boolean().default(false),
  stats: Stats.default({}),
  relationships: z.record(z.string(), Stats).default({}),
  relationshipNotes: z.record(z.string(), text).default({}),
  relationshipScores: Stats.default({}),
  locationId: z.string().nullable().default(null),
  state: z.record(z.string(), z.unknown()).default({}),
  avatar: z.string().max(400000).optional(),
  dialogueColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal('')).optional(),
});
// Creation may return prose ties; retain them without inventing numerical scores.
export const GeneratedCharacter = Character.extend({
  skills: z.array(GeneratedSkill).max(100).default([]),
  conditions: z.array(GeneratedCondition).max(100).default([]),
  stats: GeneratedStats.default({}),
  wardrobe: z.array(GeneratedGarment).max(200).default([]),
  relationships: z.record(z.string(), z.union([GeneratedStats, text, GeneratedStatValue])).default({}),
}).transform(value => {
  const relationships: Record<string, Record<string, number>> = {};
  const relationshipNotes = { ...value.relationshipNotes };
  const relationshipScores = { ...value.relationshipScores };
  for (const [target, relationship] of Object.entries(value.relationships)) {
    if (typeof relationship === 'string') relationshipNotes[target] = relationship;
    else if (typeof relationship === 'number') relationshipScores[target] = relationship;
    else relationships[target] = relationship;
  }
  return { ...value, relationships, relationshipNotes, relationshipScores };
});
export const World = Entity.extend({
  setting: text, lore: text.default(''), rules: z.array(text).default([]),
  startingScenario: z.string().min(1).max(500000),
});
export const Location = Entity.extend({
  aliases: z.array(z.string().min(1).max(150)).max(30).default([]),
  description: text.default(''), connections: z.array(id).default([]),
  characters: z.array(id).default([]), features: z.array(text).default([]),
  items: z.array(InventoryItem).max(200).default([]),
});
export const GeneratedLocationPatch = z.object({
  id,
  name: text.optional(),
  description: text.optional(),
  features: z.array(text).optional(),
  connections: z.array(id).optional(),
  items: z.array(GeneratedInventoryItemPatch).max(200).optional(),
});
export const WorldInfo = z.object({
  id, name: text, content: text, keywords: z.array(z.string()).default([]),
  always: z.boolean().default(false),
});

export function parseStLorebook(raw: unknown): { entries: Array<z.infer<typeof WorldInfo>>; skippedDisabled: number } {
  const root = raw as Record<string, any>;
  let rawEntries: any[] = [];
  if (Array.isArray(raw)) {
    rawEntries = raw;
  } else if (root && typeof root === 'object') {
    if (Array.isArray(root.entries)) rawEntries = root.entries;
    else if (root.entries && typeof root.entries === 'object') rawEntries = Object.values(root.entries);
    else if (Array.isArray(root.character_book?.entries)) rawEntries = root.character_book.entries;
    else if (Array.isArray(root.data?.character_book?.entries)) rawEntries = root.data.character_book.entries;
  }
  if (!rawEntries.length) throw new Error('No SillyTavern lorebook entries found in JSON');

  const entries: Array<z.infer<typeof WorldInfo>> = [];
  let skippedDisabled = 0;
  const usedIds = new Set<string>();
  const toKeyList = (v: unknown): string[] => {
    if (Array.isArray(v)) return v.map(x => String(x ?? '').trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(',').map(x => x.trim()).filter(Boolean);
    return [];
  };

  for (let i = 0; i < rawEntries.length; i++) {
    const item = rawEntries[i];
    if (!item || typeof item !== 'object') continue;
    if (item.disable === true || item.enabled === false) { skippedDisabled++; continue; }
    const content = String(item.content ?? '').trim();
    if (!content) continue;
    const keys = [...new Set([...toKeyList(item.key), ...toKeyList(item.keys), ...toKeyList(item.keysecondary), ...toKeyList(item.secondary_keys)])].slice(0, 80);
    const name = String(item.comment || item.name || keys[0] || `Lore Entry ${i + 1}`).trim().slice(0, 300);
    const rawId = item.uid !== undefined ? `st-wi-${item.uid}` : item.id !== undefined ? `st-wi-${item.id}` : `st-wi-${i}`;
    let entryId = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 140) || `st-wi-${i}`;
    let suffix = 1;
    while (usedIds.has(entryId)) entryId = `${rawId.slice(0, 130)}-${suffix++}`;
    usedIds.add(entryId);
    entries.push(WorldInfo.parse({
      id: entryId,
      name,
      content,
      keywords: keys,
      always: Boolean(item.constant),
    }));
  }
  return { entries, skippedDisabled };
}
export const Threshold = z.object({ characterId: id, targetId: id, axis: id, atLeast: z.number() });
export const Event = z.object({
  id, name: text, description: text,
  kind: z.enum(['event', 'route']).default('event'),
  category: z.string().max(300).optional(),
  status: z.enum(['pending', 'active', 'completed', 'cancelled']).default('pending'),
  conditions: z.array(Threshold).default([]),
  completedTurn: z.number().int().nonnegative().optional(),
});
// Some models put descriptive RPG categories (combat, arc, quest, etc.) in kind;
// normalize known aliases to canonical 'event' while preserving the label in category.
const EVENT_KIND_ALIASES = [
  'combat', 'arc', 'quest', 'plot', 'story', 'encounter', 'scene', 'milestone', 'crisis',
  'romance', 'relationship', 'major', 'minor', 'side', 'main', 'personal', 'social',
  'intimate', 'intimacy', 'slice-of-life', 'slice_of_life', 'world', 'faction', 'mystery', 'drama',
  'ending', 'bad_end', 'good_end', 'true_end', 'normal_end', 'secret_route',
  'dialogue', 'conversation', 'discovery', 'exploration', 'travel', 'ritual', 'training',
  'character', 'npc', 'background', 'rumor', 'rumour', 'gossip', 'secret', 'consequence',
  'conflict', 'intrigue', 'political', 'politics', 'economic', 'economy', 'trade', 'stealth',
  'investigation', 'heist', 'chase', 'escape', 'rescue', 'betrayal', 'revelation', 'twist',
  'climax', 'epilogue', 'prologue', 'interlude', 'downtime', 'daily', 'routine', 'work',
  'school', 'academy', 'club', 'festival', 'ceremony', 'date', 'flirt', 'seduction',
  'erotic', 'nsfw', 'lewd', 'fetish', 'corruption', 'transformation', 'magic', 'supernatural',
  'horror', 'survival', 'danger', 'threat', 'ambush', 'duel', 'battle', 'war', 'siege',
  'mission', 'task', 'objective', 'goal', 'contract', 'bounty', 'errand', 'chore',
  'chain', 'branch', 'choice', 'decision', 'turning_point', 'turning-point',
  'status', 'condition', 'medical', 'injury', 'recovery', 'opportunity', 'hook', 'lead', 'clue',
  'reputation', 'progression', 'development', 'growth', 'side_quest', 'side-quest',
  'main_quest', 'main-quest', 'sub_plot', 'subplot', 'narrative', 'lore', 'history',
  'flashback', 'dream', 'vision', 'prophecy', 'omen', 'weather', 'environmental', 'environment',
  'hazard', 'trap', 'accident', 'incident', 'scandal', 'affair', 'rivalry', 'alliance',
  'truce', 'treaty', 'negotiation', 'bargain', 'deal', 'debt', 'favor', 'obligation',
  'promise', 'vow', 'oath', 'deadline', 'countdown', 'timer', 'scheduled', 'appointment',
  'meeting', 'gathering', 'party', 'banquet', 'tournament', 'competition', 'contest',
  'exam', 'test', 'trial', 'hearing', 'verdict', 'punishment', 'reward', 'unlock',
  'trigger', 'passive', 'ongoing', 'recurring', 'random', 'special', 'unique', 'hidden',
] as const;
const EVENT_STATUS_MAP: Record<string, 'pending' | 'active' | 'completed' | 'cancelled'> = {
  pending: 'pending', upcoming: 'pending', locked: 'pending', queued: 'pending', dormant: 'pending', future: 'pending', potential: 'pending', prospective: 'pending',
  active: 'active', ongoing: 'active', in_progress: 'active', 'in-progress': 'active', started: 'active', triggered: 'active', running: 'active', open: 'active', current: 'active',
  completed: 'completed', complete: 'completed', done: 'completed', finished: 'completed', resolved: 'completed', succeeded: 'completed', success: 'completed', cleared: 'completed', closed: 'completed', achieved: 'completed',
  cancelled: 'cancelled', canceled: 'cancelled', failed: 'cancelled', fail: 'cancelled', expired: 'cancelled', abandoned: 'cancelled', missed: 'cancelled', bypassed: 'cancelled', skipped: 'cancelled', void: 'cancelled', dropped: 'cancelled', inactive: 'cancelled',
};
const GeneratedEventStatusBase = z.preprocess(value => {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return EVENT_STATUS_MAP[key] ?? value;
}, z.enum(['pending', 'active', 'completed', 'cancelled']));
const GeneratedEventKindBase = z.preprocess(
  value => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.enum(['event', 'route', ...EVENT_KIND_ALIASES])
);
const GeneratedEventKind = GeneratedEventKindBase.default('event');
export const GeneratedEvent = Event.extend({
  kind: GeneratedEventKind,
  status: GeneratedEventStatusBase.default('pending'),
})
  .transform((event): z.infer<typeof Event> => {
    const isAlias = event.kind !== 'event' && event.kind !== 'route';
    const kind: 'event' | 'route' = event.kind === 'route' ? 'route' : 'event';
    return {
      ...event,
      kind,
      ...(isAlias ? { category: event.category || event.kind } : {}),
    };
  });
export const GeneratedEventPatch = z.object({
  id,
  name: text.optional(),
  description: text.optional(),
  kind: GeneratedEventKindBase.optional(),
  category: z.string().max(300).optional(),
  status: GeneratedEventStatusBase.optional(),
  conditions: z.array(Threshold).optional(),
  completedTurn: z.preprocess(v => (v === null ? undefined : v), z.number().int().nonnegative().optional()),
}).transform(event => {
  if (event.kind === undefined) return event;
  const isAlias = event.kind !== 'event' && event.kind !== 'route';
  const kind: 'event' | 'route' = event.kind === 'route' ? 'route' : 'event';
  return {
    ...event,
    kind,
    ...(isAlias ? { category: event.category || event.kind } : {}),
  };
});
export const Scene = z.object({
  id, locationId: id, characterIds: z.array(id).max(30),
  time: text.default(''), weather: text.default(''),
});
export const EntityReference = z.object({ id, name: z.string().min(1).max(300), description: text.default(''), status: z.literal('referenced').default('referenced') });
export const InitialScene = Scene.omit({ id: true }).transform(scene => ({ ...scene, characterIds: scene.characterIds.filter(id => id !== 'player') }));
export const EquipmentReconciliation = z.object({ corrections: z.array(z.object({
  id, inventory: z.array(InventoryItem).max(200).optional(), wardrobe: z.array(GeneratedGarment).max(200).optional(),
  reason: z.string().min(1).max(2000),
}).strict().refine(c => c.inventory !== undefined || c.wardrobe !== undefined, 'Correction must include inventory or wardrobe')).max(31) }).strict();
export const ContextSettings = z.object({
  recentTurns: z.number().int().min(2).max(40).default(12),
  summaryOverlap: z.number().int().min(0).max(10).default(2),
  maxSummaries: z.number().int().min(1).max(20).default(6),
  maxWorldInfo: z.number().int().min(1).max(40).default(12),
  maxCharacters: z.number().int().min(1).max(30).default(12),
  // Legacy field retained for backwards compatibility with saved sessions; prompt limits are now token-based per preset.
  maxPromptChars: z.number().int().min(8000).max(20000000).default(80000),
});
export const CelineLogEntry = z.object({
  id: z.string().min(1),
  ts: z.string(),
  command: z.string().default(''),
  summary: z.string().default(''),
  patch: z.record(z.string(), z.unknown()).optional(),
});

export const Session = z.object({
  id, revision: z.number().int().nonnegative(), name: text,
  user: z.string().min(1).max(300), persona: text,
  premise: text, world: World, characters: z.array(Character), locations: z.array(Location),
  player: Character,
  references: z.array(EntityReference).max(200).default([]),
  worldInfo: z.array(WorldInfo), events: z.array(Event), scene: Scene,
  settings: ContextSettings, summarizedThrough: z.number().int().nonnegative(),
  statConfig: SessionStatConfig.default(() => SessionStatConfig.parse({})),
  verifyHistory: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).default([]),
  celineLog: z.array(CelineLogEntry).default([]),
  pendingAction: z.string().max(500000).default(''),
  directorNotes: z.string().max(4000).default(''),
  createdAt: z.string(), updatedAt: z.string(),
});
const FrameworkCharacterPatch = z.object({
  id, stats: GeneratedStats.default({}), state: z.record(z.string(), z.unknown()).default({}),
  locationId: id.nullable().optional(),
  relationshipNotes: z.record(z.string(), text).optional(),
  skills: z.array(GeneratedSkillPatch).max(100).optional(),
  likes: z.array(z.string().min(1).max(200)).max(50).optional(),
  dislikes: z.array(z.string().min(1).max(200)).max(50).optional(),
  abilities: z.array(Ability).max(100).optional(), conditions: z.array(GeneratedCondition).max(100).optional(),
  inventory: z.array(GeneratedInventoryItemPatch).max(200).optional(), wardrobe: z.array(GeneratedGarmentPatch).max(200).optional(),
});
const FrameworkUpdateObject = z.object({
  references: z.array(EntityReference).max(200).optional(),
  newCharacters: z.array(GeneratedCharacter).max(15).default([]),
  newLocations: z.array(Location).max(15).default([]),
  characters: z.array(FrameworkCharacterPatch).default([]),
  relationships: z.array(z.object({
    from: id, to: id, deltas: GeneratedStats, reason: z.string().min(1).max(2000),
    note: z.string().max(2000).optional(),
  })).default([]),
  events: z.array(GeneratedEventPatch).default([]),
  locations: z.array(GeneratedLocationPatch).max(50).default([]),
  worldInfo: z.array(WorldInfo).default([]),
  directorNotes: z.string().max(4000).optional(),
  // The player is implicitly present; model participant lists may include it explicitly.
  scene: Scene.omit({ id: true }).transform(scene => ({ ...scene, characterIds: scene.characterIds.filter(id => id !== 'player') })),
  sceneEnded: z.boolean(),
}).strict();
// Models frequently emit top-level "player": { ... } instead of putting { id: "player", ... } inside characters[],
// and occasionally emit two complementary patches for the same character ID (e.g., one with state and one with relationshipNotes).
function mergeDuplicateCharacterPatches(chars: unknown[]): unknown[] {
  const byId = new Map<string, number>();
  const merged: unknown[] = [];
  for (const item of chars) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof (item as Record<string, unknown>).id !== 'string') {
      merged.push(item);
      continue;
    }
    const patch = item as Record<string, unknown>;
    const existingIdx = byId.get(patch.id as string);
    if (existingIdx === undefined) {
      byId.set(patch.id as string, merged.length);
      merged.push({ ...patch });
    } else {
      const prev = merged[existingIdx] as Record<string, unknown>;
      const next: Record<string, unknown> = { ...prev, ...patch };
      if (prev.stats && patch.stats && typeof prev.stats === 'object' && typeof patch.stats === 'object') {
        next.stats = { ...(prev.stats as Record<string, unknown>), ...(patch.stats as Record<string, unknown>) };
      }
      if (prev.state && patch.state && typeof prev.state === 'object' && typeof patch.state === 'object') {
        next.state = { ...(prev.state as Record<string, unknown>), ...(patch.state as Record<string, unknown>) };
      }
      if (prev.relationshipNotes && patch.relationshipNotes && typeof prev.relationshipNotes === 'object' && typeof patch.relationshipNotes === 'object') {
        next.relationshipNotes = { ...(prev.relationshipNotes as Record<string, unknown>), ...(patch.relationshipNotes as Record<string, unknown>) };
      }
      merged[existingIdx] = next;
    }
  }
  return merged;
}

export const FrameworkUpdate = z.preprocess(raw => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  let rest: Record<string, unknown> = obj;
  let chars = Array.isArray(obj.characters) ? [...obj.characters] : undefined;
  if ('player' in obj && obj.player && typeof obj.player === 'object' && !Array.isArray(obj.player)) {
    const { player, ...withoutPlayer } = obj;
    rest = withoutPlayer;
    const playerPatch: Record<string, unknown> = { ...(player as Record<string, unknown>), id: 'player' };
    chars = chars ? [playerPatch, ...chars] : [playerPatch];
  }
  if ('relationshipNotes' in rest && rest.relationshipNotes && typeof rest.relationshipNotes === 'object' && !Array.isArray(rest.relationshipNotes)) {
    const { relationshipNotes, ...withoutRelNotes } = rest;
    rest = withoutRelNotes;
    const rn = relationshipNotes as Record<string, unknown>;
    const extraPatches: Record<string, unknown>[] = [];
    const flatForPlayer: Record<string, string> = {};
    for (const [k, v] of Object.entries(rn)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        extraPatches.push({ id: k, relationshipNotes: v });
      } else if (typeof v === 'string') {
        flatForPlayer[k] = v;
      }
    }
    if (Object.keys(flatForPlayer).length) extraPatches.push({ id: 'player', relationshipNotes: flatForPlayer });
    if (extraPatches.length) chars = chars ? [...chars, ...extraPatches] : extraPatches;
  }
  if (chars) {
    return { ...rest, characters: mergeDuplicateCharacterPatches(chars) };
  }
  return rest;
}, FrameworkUpdateObject);
export const Review = z.object({ accepted: z.boolean(), issues: z.array(text) }).strict();
export const Summary = z.object({
  summary: z.string().min(1).max(10000),
  characterIds: z.array(id), locationIds: z.array(id),
  keywords: z.array(z.string()).max(40),
}).strict();
export const CelineCommandCharacterPatch = FrameworkCharacterPatch.extend({
  name: z.string().min(1).max(300).optional(),
  aliases: z.array(z.string().min(1).max(150)).max(30).optional(),
  gender: CharacterGender,
  avatar: z.string().max(400000).optional(),
  dialogueColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal('')).optional(),
}).passthrough();
export const CelineCommandRelationshipPatch = z.object({
  from: id,
  to: id,
  deltas: GeneratedStats.optional(),
  set: GeneratedStats.optional(),
  reason: text.default('Celine admin command'),
  note: text.optional(),
});
export const CelineCommandPatch = z.preprocess(raw => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  if (!('player' in obj) || !obj.player || typeof obj.player !== 'object' || Array.isArray(obj.player)) return raw;
  const { player, ...rest } = obj;
  const playerPatch: Record<string, unknown> = { ...(player as Record<string, unknown>), id: 'player' };
  const chars = Array.isArray(rest.characters) ? [...(rest.characters as Record<string, unknown>[])] : [];
  const existingIdx = chars.findIndex(c => c && typeof c === 'object' && (c as Record<string, unknown>).id === 'player');
  if (existingIdx >= 0) {
    const existing = chars[existingIdx] as Record<string, unknown>;
    chars[existingIdx] = { ...playerPatch, ...existing, id: 'player' };
  } else {
    chars.push(playerPatch);
  }
  return { ...rest, characters: chars };
}, z.object({
  summary: z.string().max(4000).default('Celine command changes'),
  statConfig: SessionStatConfig.optional(),
  world: z.object({
    name: text.optional(),
    setting: text.optional(),
    lore: text.optional(),
    rules: z.array(text).optional(),
  }).optional(),
  references: z.array(EntityReference).max(200).optional(),
  newCharacters: z.array(GeneratedCharacter).max(15).optional(),
  newLocations: z.array(Location).max(15).optional(),
  characters: z.array(CelineCommandCharacterPatch).optional(),
  relationships: z.array(CelineCommandRelationshipPatch).optional(),
  events: z.array(GeneratedEventPatch).optional(),
  worldInfo: z.array(WorldInfo).optional(),
  directorNotes: z.string().max(4000).optional(),
  scene: Scene.omit({ id: true }).transform(scene => ({ ...scene, characterIds: scene.characterIds.filter(id => id !== 'player') })).optional(),
}));
export type CelineCommandData = z.infer<typeof CelineCommandPatch>;
export type SessionData = z.infer<typeof Session>;
export type UpdateData = z.infer<typeof FrameworkUpdate>;
export type TurnVariant = {
  id: string;
  narrative: string;
  update: UpdateData | null;
  createdAt: string;
  tokensIn: number;
  tokensOut: number;
  warnings?: string[];
  stateError?: string;
  checkpoint?: { session: SessionData; memories: Memory[] };
};
export type Turn = {
  sequence: number; sceneId: string; userAction: string; narrative: string;
  createdAt: string; update: UpdateData | null; tokensIn: number; tokensOut: number;
  warnings?: string[];
  stateError?: string;
  variants?: TurnVariant[];
  activeVariant?: number;
};
export type Memory = z.infer<typeof Summary> & {
  id: string; sceneId: string; fromTurn: number; throughTurn: number; createdAt: string;
  warnings?: string[];
};

export function assertReferences(session: SessionData): void {
  for (const list of [session.characters, session.locations, session.worldInfo, session.events, session.references]) {
    if (new Set(list.map(item => item.id)).size !== list.length) throw new Error('Duplicate entity IDs');
  }
  const characters = new Set(session.characters.map(c => c.id));
  const locations = new Set(session.locations.map(l => l.id));
  const references = new Set(session.references.map(r => r.id));
  if (session.references.some(r => r.id === 'player' || characters.has(r.id))) throw new Error('Reference ID conflicts with a character');
  const actor = (value: string) => value === 'player' || characters.has(value) || references.has(value);
  if (!locations.has(session.scene.locationId)) throw new Error('Unknown scene location');
  if (new Set(session.scene.characterIds).size !== session.scene.characterIds.length) throw new Error('Duplicate scene characters');
  for (const value of session.scene.characterIds) if (!characters.has(value)) throw new Error(`Unknown scene character: ${value}`);
  if (session.characters.some(c => c.id === 'player') || session.player.id !== 'player') throw new Error('The player ID is reserved');
  for (const c of [session.player, ...session.characters]) {
    for (const items of [c.skills ?? [], c.abilities ?? [], c.conditions ?? [], c.inventory ?? [], c.wardrobe ?? []]) {
      if (new Set(items.map(item => item.id)).size !== items.length) throw new Error(`Duplicate sheet item IDs for ${c.id}`);
    }
    if (c.locationId && !locations.has(c.locationId)) throw new Error(`Unknown location for ${c.id}`);
    for (const target of Object.keys(c.relationships)) if (!actor(target)) throw new Error(`Unknown relationship target: ${target}`);
    for (const target of Object.keys(c.relationshipNotes)) if (!actor(target)) throw new Error(`Unknown relationship note target: ${target}`);
    for (const target of Object.keys(c.relationshipScores)) if (!actor(target)) throw new Error(`Unknown relationship score target: ${target}`);
  }
  for (const location of session.locations) {
    for (const target of location.connections) if (!locations.has(target)) throw new Error(`Unknown connection: ${target}`);
    for (const target of location.characters) if (!characters.has(target)) throw new Error(`Unknown location character: ${target}`);
  }
  for (const event of session.events) for (const condition of event.conditions) {
    if (!actor(condition.characterId) || !actor(condition.targetId)) {
      throw new Error(`Unknown event participant: ${condition.characterId} -> ${condition.targetId}`);
    }
  }
}
