import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { SessionData, Turn, Memory, SessionStatConfigData } from './schema.js';

export type VariableFormatMode = 'xml' | 'text' | 'json';

export interface VariableOverride {
  tag?: string;
  prefix?: string;
  suffix?: string;
  mode?: VariableFormatMode;
}

export interface VariableFormatConfig {
  defaultMode: VariableFormatMode;
  overrides: Record<string, VariableOverride>;
}

export const DEFAULT_VARIABLE_TAGS: Record<string, string> = {
  userStats: 'user_stats',
  charState: 'char_state',
  charStats: 'char_stats',
  userRelationships: 'vn_stats',
  charRelationships: 'vn_stats',
  currentRelationships: 'vn_stats',
  charProfiles: 'characters',
  npcDirectory: 'npcs',
  scene: 'scene',
  locations: 'locations',
  references: 'references',
  worldState: 'world',
  worldInfo: 'lorebook',
  summary: 'summaries',
  events: 'events',
  chatHistory: 'chat',
};

export function createDefaultVariableFormatConfig(): VariableFormatConfig {
  return {
    defaultMode: 'xml',
    overrides: {},
  };
}

function getFormatConfigPath(): string {
  if (process.env.KURO_VARIABLE_FORMATS_PATH) {
    return resolve(process.env.KURO_VARIABLE_FORMATS_PATH);
  }
  const dbDir = process.env.KURO_DB_PATH
    ? dirname(resolve(process.env.KURO_DB_PATH))
    : resolve(process.cwd(), 'data');
  return resolve(dbDir, 'variable-formats.json');
}

export function loadVariableFormatConfig(): VariableFormatConfig {
  const filePath = getFormatConfigPath();
  if (!existsSync(filePath)) return createDefaultVariableFormatConfig();
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    const defaultMode: VariableFormatMode =
      parsed?.defaultMode === 'text' || parsed?.defaultMode === 'json' ? parsed.defaultMode : 'xml';
    const overrides = parsed?.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {};
    return { defaultMode, overrides };
  } catch {
    return createDefaultVariableFormatConfig();
  }
}

export function saveVariableFormatConfig(config: VariableFormatConfig): VariableFormatConfig {
  const clean: VariableFormatConfig = {
    defaultMode: config.defaultMode === 'text' || config.defaultMode === 'json' ? config.defaultMode : 'xml',
    overrides: config.overrides && typeof config.overrides === 'object' ? config.overrides : {},
  };
  const filePath = getFormatConfigPath();
  const dir = dirname(filePath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(filePath, JSON.stringify(clean, null, 2));
  return clean;
}

function getEffectiveConfig(key: string, cfg: VariableFormatConfig) {
  const ov = cfg.overrides[key] || {};
  return {
    mode: ov.mode || cfg.defaultMode || 'xml',
    tag: (ov.tag ?? DEFAULT_VARIABLE_TAGS[key] ?? key).trim(),
    prefix: ov.prefix ?? '',
    suffix: ov.suffix ?? '',
  };
}

function wrapBlock(body: string, tag: string, mode: VariableFormatMode, prefix: string, suffix: string, attrs = ''): string {
  const trimmed = body.trim();
  if (!trimmed) return '';
  const open = tag ? `<${tag}${attrs ? ' ' + attrs : ''}>` : '';
  const close = tag ? `</${tag}>` : '';
  const core = mode === 'xml' && tag ? `${open}\n${trimmed}\n${close}` : trimmed;
  return [prefix.trim(), core, suffix.trim()].filter(Boolean).join('\n');
}

// --- Stat & H-State Helpers ---

function formatStatsPairs(stats: Record<string, number>, statConfig?: SessionStatConfigData, sectionFilter?: 'main-other' | 'h-state' | 'factions'): string[] {
  const lines: string[] = [];
  const entries = Object.entries(stats || {});
  if (!entries.length) return lines;
  const customMap = new Map((statConfig?.customStats || []).map(s => [s.key.toLowerCase(), s]));
  const currencySym = statConfig?.currency?.symbol || '';
  const maxMap = new Map<string, number>();
  const used = new Set<string>();
  for (const [k, v] of entries) {
    if (k.startsWith('max') && k.length > 3) {
      const base = k[3].toLowerCase() + k.slice(4);
      maxMap.set(base, v);
    }
  }
  const parts: string[] = [];
  for (const [k, v] of entries) {
    if (k.startsWith('max') && k.length > 3) {
      const base = k[3].toLowerCase() + k.slice(4);
      if (Object.hasOwn(stats, base)) continue;
      if (customMap.get(base.toLowerCase())?.hidden) continue;
    }
    const custom = customMap.get(k.toLowerCase());
    if (custom?.hidden) continue;
    const sec = custom?.section || 'main';
    if (sectionFilter === 'h-state' && sec !== 'h-state') continue;
    if (sectionFilter === 'factions' && sec !== 'factions') continue;
    if (sectionFilter === 'main-other' && (sec === 'h-state' || sec === 'factions')) continue;
    used.add(k);
    const maxVal = maxMap.get(k);
    const label = custom?.label || k;
    if (maxVal !== undefined) {
      parts.push(`${label}: ${v}/${maxVal}${custom?.unit ? custom.unit : ''}`);
    } else if (k === 'money' && currencySym) {
      parts.push(`Wealth: ${currencySym}${v.toLocaleString()}`);
    } else if (custom?.unit) {
      parts.push(`${label}: ${v}${custom.unit}`);
    } else {
      parts.push(`${label}: ${v}`);
    }
  }
  const prefix = sectionFilter === 'h-state' ? 'Custom H-Stats' : sectionFilter === 'factions' ? 'Faction Standings' : 'Stats';
  if (parts.length) lines.push(`${prefix}: ${parts.join(' | ')}`);
  return lines;
}

function formatHStateLines(hState: any): string[] {
  if (!hState || typeof hState !== 'object') return [];
  const lines: string[] = [];
  if (typeof hState.inSexualScene === 'boolean') lines.push(`In Sexual Scene: ${hState.inSexualScene}`);
  if (hState.orgasm && typeof hState.orgasm === 'object') {
    const cur = hState.orgasm.current ?? 0;
    const cnt = hState.orgasm.count ?? 0;
    lines.push(`Orgasm: ${cur}/100 (count: ${cnt})`);
  }
  if (typeof hState.vitality === 'number') lines.push(`Vitality: ${hState.vitality}/100`);
  if (hState.cycle && typeof hState.cycle === 'object') {
    const c = hState.cycle;
    const cParts = [
      c.day !== undefined ? `day ${c.day}${c.totalDays ? '/' + c.totalDays : ''}` : '',
      c.phase ? `phase: ${c.phase}` : '',
      c.pregnancy ? `pregnancy: ${c.pregnancy}` : '',
      c.conceptionChance !== undefined ? `conception: ${c.conceptionChance}%` : '',
    ].filter(Boolean);
    if (cParts.length) lines.push(`Cycle: ${cParts.join(', ')}`);
  }
  if (hState.sexBody && typeof hState.sexBody === 'object') {
    const bParts = Object.entries(hState.sexBody)
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
      .map(([k, v]) => `${k}: ${v}`);
    if (bParts.length) lines.push(`Sex Body: ${bParts.join(' | ')}`);
  }
  if (Array.isArray(hState.insertions) && hState.insertions.length) {
    lines.push(
      `Insertions: ${hState.insertions
        .map((ins: any) => `${ins.canal || 'canal'} ${ins.depthCm ?? 0}/${ins.maxDepthCm ?? '?'}cm${ins.comment ? ` (${ins.comment})` : ''}`)
        .join('; ')}`
    );
  }
  if (Array.isArray(hState.fluidsInside) && hState.fluidsInside.length) {
    lines.push(
      `Fluids Inside: ${hState.fluidsInside
        .map((f: any) => `${f.canal || 'canal'} ${f.currentMl ?? 0}/${f.capacityMl ?? '?'}ml${Array.isArray(f.fluidTypes) && f.fluidTypes.length ? ` [${f.fluidTypes.join(', ')}]` : ''}`)
        .join('; ')}`
    );
  }
  if (Array.isArray(hState.sexSkills) && hState.sexSkills.length) {
    lines.push(`Sex Skills: ${hState.sexSkills.map((s: any) => `${s.name} L${s.level ?? 0}`).join(', ')}`);
  }
  if (Array.isArray(hState.fetishes) && hState.fetishes.length) {
    lines.push(`Fetishes: ${hState.fetishes.map((f: any) => `${f.name} L${f.level ?? 1}`).join(', ')}`);
  }
  if (Array.isArray(hState.antiFetishes) && hState.antiFetishes.length) {
    lines.push(`Anti-Fetishes: ${hState.antiFetishes.map((f: any) => `${f.name} L${f.level ?? 1}`).join(', ')}`);
  }
  return lines;
}

export function garmentMatchesLocation(
  g: { location?: string },
  currentLocation?: { id?: string; name?: string } | null
): boolean {
  if (!currentLocation) return false;
  const loc = String(g.location || '').trim().toLowerCase();
  if (!loc) return false;
  const id = String(currentLocation.id || '').trim().toLowerCase();
  const name = String(currentLocation.name || '').trim().toLowerCase();
  return Boolean((id && (loc === id || loc.includes(id))) || (name && (loc === name || loc.includes(name))));
}

export function filterContextWardrobe<T extends { status?: string; location?: string }>(
  wardrobe: T[] | undefined,
  currentLocation?: { id?: string; name?: string } | null
): T[] {
  return (wardrobe || []).filter(g => {
    if (g.status === 'worn' || g.status === 'carried') return true;
    if (g.status === 'stored') {
      if (!currentLocation) return true;
      return garmentMatchesLocation(g, currentLocation);
    }
    return false;
  });
}

function formatCharacterStatsCore(
  c: SessionData['player'],
  includeNameHeader = true,
  statConfig?: SessionStatConfigData,
  currentLocation?: { id?: string; name?: string } | null
): { main: string; horny: string } {
  const lines: string[] = [];
  if (includeNameHeader) lines.push(`Name: ${c.name} (${c.id})`);
  lines.push(...formatStatsPairs(c.stats, statConfig, 'main-other'));
  lines.push(...formatStatsPairs(c.stats, statConfig, 'factions'));

  if (c.skills?.length) {
    lines.push(
      `Skills: ${c.skills
        .map(sk => `${sk.name} (Lv ${sk.level}${sk.category ? ', ' + sk.category : ''})`)
        .join('; ')}`
    );
  }
  if (c.likes?.length) {
    lines.push(`Likes: ${c.likes.join(', ')}`);
  }
  if (c.dislikes?.length) {
    lines.push(`Dislikes: ${c.dislikes.join(', ')}`);
  }

  // Non-hState freeform state entries
  const otherState = Object.entries(c.state || {}).filter(([k]) => k !== 'hState' && !(c.id === 'player' && k === 'knowledge'));
  if (otherState.length) {
    lines.push(
      `State: ${otherState
        .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
        .join(' | ')}`
    );
  }

  if (c.conditions?.length) {
    lines.push(
      `Conditions: ${c.conditions
        .map(cond => `${cond.name} [${cond.severity}${cond.duration ? ', ' + cond.duration : ''}]${cond.description ? ': ' + cond.description : ''}`)
        .join('; ')}`
    );
  }

  if (c.abilities?.length) {
    lines.push(
      `Abilities: ${c.abilities
        .map(ab => `${ab.name} (${ab.kind}${ab.cost ? ', cost: ' + ab.cost : ''})`)
        .join('; ')}`
    );
  }

  const activeWardrobe = filterContextWardrobe(c.wardrobe, currentLocation);
  const worn = activeWardrobe.filter(g => g.status === 'worn');
  const carriedCloth = activeWardrobe.filter(g => g.status !== 'worn');
  if (worn.length) {
    lines.push(
      `Wardrobe (worn): ${worn
        .map(g => {
          const flags = [
            g.layer,
            g.slots?.length ? g.slots.join('/') : '',
            g.fastening ? `fastening: ${g.fastening}` : '',
            g.damage ? `damage: ${g.damage}` : '',
            g.durability < 100 ? `dur:${g.durability}%` : '',
            g.cleanliness < 100 ? `clean:${g.cleanliness}%` : '',
            g.wetness > 0 ? `wet:${g.wetness}%` : '',
          ].filter(Boolean);
          return `${g.name}${flags.length ? ` (${flags.join(', ')})` : ''}`;
        })
        .join('; ')}`
    );
  }
  if (carriedCloth.length) {
    lines.push(`Wardrobe (other): ${carriedCloth.map(g => `${g.name} [${g.status}]`).join('; ')}`);
  }

  if (c.inventory?.length) {
    lines.push(
      `Inventory: ${c.inventory
        .map(item => `${item.name}${item.quantity > 1 ? ` x${item.quantity}` : ''}${item.equipped ? ' [equipped]' : ''}${item.condition ? ` (${item.condition})` : ''}`)
        .join('; ')}`
    );
  }

  const hornyLines = [
    ...formatStatsPairs(c.stats, statConfig, 'h-state'),
    ...formatHStateLines((c.state as any)?.hState),
  ];
  return {
    main: lines.join('\n'),
    horny: hornyLines.join('\n'),
  };
}

function buildNameLookup(session: SessionData): Map<string, string> {
  const map = new Map<string, string>();
  map.set('player', session.player.name);
  for (const c of session.characters) map.set(c.id, c.name);
  for (const r of session.references || []) map.set(r.id, r.name);
  return map;
}

function formatActorRelationships(
  actors: SessionData['player'][],
  nameMap: Map<string, string>,
  mode: VariableFormatMode,
  tag: string,
  prefix: string,
  suffix: string
): string {
  if (mode === 'json') {
    const obj = actors.map(a => ({
      id: a.id,
      name: a.name,
      relationships: a.relationships,
      relationshipNotes: a.relationshipNotes,
    }));
    return [prefix.trim(), JSON.stringify(obj, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const lines: string[] = [];
  for (const actor of actors) {
    const targets = new Set([
      ...Object.keys(actor.relationships || {}),
      ...Object.keys(actor.relationshipNotes || {}),
    ]);
    if (!targets.size) continue;
    for (const targetId of targets) {
      const targetName = nameMap.get(targetId) || targetId;
      const axes = actor.relationships?.[targetId];
      const note = actor.relationshipNotes?.[targetId];
      const axisStr = axes
        ? Object.entries(axes)
            .map(([k, v]) => `${k}:${v}`)
            .join(', ')
        : '';
      const line = `${actor.name} -> ${targetName}: ${axisStr || '(no numeric axes)'}${note ? ` | Note: ${note}` : ''}`;
      lines.push(line);
    }
  }
  if (!lines.length) return '';
  return wrapBlock(lines.join('\n'), tag, mode, prefix, suffix);
}

// --- Public Formatters ---

export function formatUserStats(
  player: SessionData['player'],
  cfg: VariableFormatConfig,
  statConfig?: SessionStatConfigData,
  currentLocation?: { id?: string; name?: string } | null
): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('userStats', cfg);
  const cleanState = { ...(player.state || {}) };
  delete (cleanState as Record<string, unknown>).knowledge;
  const activeWardrobe = filterContextWardrobe(player.wardrobe, currentLocation);
  if (mode === 'json') {
    const raw = {
      id: player.id,
      name: player.name,
      stats: player.stats,
      skills: player.skills,
      likes: player.likes,
      dislikes: player.dislikes,
      state: cleanState,
      conditions: player.conditions,
      abilities: player.abilities,
      inventory: player.inventory,
      wardrobe: activeWardrobe,
    };
    return [prefix.trim(), JSON.stringify(raw, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const { main, horny } = formatCharacterStatsCore(player, true, statConfig, currentLocation);
  const blocks: string[] = [];
  if (main) blocks.push(wrapBlock(main, tag, mode, '', ''));
  if (horny) {
    const hornyTag = tag === 'user_stats' ? 'user_horny' : `${tag}_horny`;
    blocks.push(wrapBlock(horny, hornyTag, mode, '', ''));
  }
  return [prefix.trim(), blocks.join('\n'), suffix.trim()].filter(Boolean).join('\n');
}

export function formatCharState(
  inSceneCharacters: SessionData['player'][],
  cfg: VariableFormatConfig,
  statConfig?: SessionStatConfigData,
  currentLocation?: { id?: string; name?: string } | null
): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('charState', cfg);
  if (mode === 'json') {
    const raw = inSceneCharacters.map(c => ({
      id: c.id,
      name: c.name,
      stats: c.stats,
      skills: c.skills,
      likes: c.likes,
      dislikes: c.dislikes,
      state: c.state,
      conditions: c.conditions,
      abilities: c.abilities,
      inventory: c.inventory,
      wardrobe: filterContextWardrobe(c.wardrobe, currentLocation),
    }));
    return [prefix.trim(), JSON.stringify(raw, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const blocks: string[] = [];
  for (const c of inSceneCharacters) {
    const { main, horny } = formatCharacterStatsCore(c, false, statConfig, currentLocation);
    const attr = `name="${c.name.replace(/"/g, '&quot;')}" id="${c.id}"`;
    if (main) {
      blocks.push(
        mode === 'xml'
          ? wrapBlock(main, tag, mode, '', '', attr)
          : `[${c.name} (${c.id})]\n${main}`
      );
    }
    if (horny) {
      const hornyTag = tag === 'char_state' ? 'char_horny' : `${tag}_horny`;
      blocks.push(
        mode === 'xml'
          ? wrapBlock(horny, hornyTag, mode, '', '', attr)
          : `[${c.name} H-State]\n${horny}`
      );
    }
  }
  return [prefix.trim(), blocks.join('\n'), suffix.trim()].filter(Boolean).join('\n');
}

export function formatCharStats(allCharacters: SessionData['player'][], cfg: VariableFormatConfig, session?: SessionData): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('charStats', cfg);
  const locNames = new Map((session?.locations || []).map(l => [l.id, l.name]));
  const presentIds = new Set(session?.scene?.characterIds || []);
  if (mode === 'json') {
    const raw = allCharacters.map(c => ({
      id: c.id,
      name: c.name,
      location: c.locationId ? locNames.get(c.locationId) || c.locationId : null,
      present: presentIds.has(c.id),
      stats: c.stats,
      skills: c.skills,
      conditions: c.conditions,
    }));
    return [prefix.trim(), JSON.stringify(raw, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const blocks: string[] = [];
  for (const c of allCharacters) {
    const lines: string[] = [];
    const loc = c.locationId ? locNames.get(c.locationId) || c.locationId : 'Off-scene';
    lines.push(`Location: ${loc}${presentIds.has(c.id) ? ' (in scene)' : ''}`);
    lines.push(...formatStatsPairs(c.stats, session?.statConfig));
    if (c.conditions?.length) {
      lines.push(`Conditions: ${c.conditions.map(cond => `${cond.name} [${cond.severity}]`).join('; ')}`);
    }
    const body = lines.filter(Boolean).join('\n');
    const attr = `name="${c.name.replace(/"/g, '&quot;')}" id="${c.id}"`;
    blocks.push(
      mode === 'xml'
        ? wrapBlock(body, tag, mode, '', '', attr)
        : `[${c.name} (${c.id})]\n${body}`
    );
  }
  return [prefix.trim(), blocks.join('\n'), suffix.trim()].filter(Boolean).join('\n');
}

export function formatUserRelationships(session: SessionData, cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('userRelationships', cfg);
  return formatActorRelationships([session.player], buildNameLookup(session), mode, tag, prefix, suffix);
}

export function formatCharRelationships(session: SessionData, relevantChars: SessionData['player'][], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('charRelationships', cfg);
  return formatActorRelationships(relevantChars, buildNameLookup(session), mode, tag, prefix, suffix);
}

export function formatAllRelationships(session: SessionData, relevantChars: SessionData['player'][], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('currentRelationships', cfg);
  return formatActorRelationships([session.player, ...relevantChars], buildNameLookup(session), mode, tag, prefix, suffix);
}

export function formatCharProfiles(characters: SessionData['player'][], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('charProfiles', cfg);
  if (mode === 'json') {
    const raw = characters.map(({ stats, state, relationships, inventory, wardrobe, conditions, ...def }) => def);
    return [prefix.trim(), JSON.stringify(raw, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const parts: string[] = [];
  for (const c of characters as any[]) {
    const lines: string[] = [`Name: ${c.name} (${c.id})`];
    if (c.basicInfo && typeof c.basicInfo === 'object') {
      const bi = Object.entries(c.basicInfo).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ');
      if (bi) lines.push(`Info: ${bi}`);
    }
    if (c.description) lines.push(`Appearance: ${c.description}`);
    if (c.personality) lines.push(`Personality: ${c.personality}`);
    if (c.speech) lines.push(`Speech: ${c.speech}`);
    if (c.backstory) lines.push(`Backstory: ${c.backstory}`);
    parts.push(lines.join('\n'));
  }
  return wrapBlock(parts.join('\n\n'), tag, mode, prefix, suffix);
}

export function formatScene(session: SessionData, relevantChars: SessionData['player'][], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('scene', cfg);
  const loc = session.locations.find(l => l.id === session.scene.locationId);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify({ scene: session.scene, location: loc }, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const presentNames = session.scene.characterIds
    .map(id => relevantChars.find(c => c.id === id)?.name || session.characters.find(c => c.id === id)?.name || id);
  const lines = [
    loc ? `Location: ${loc.name} (${loc.id})` : `Location ID: ${session.scene.locationId}`,
    loc?.description ? `Description: ${loc.description}` : '',
    (loc as any)?.atmosphere ? `Atmosphere: ${(loc as any).atmosphere}` : '',
    loc?.features?.length ? `Features: ${loc.features.join(', ')}` : '',
    session.scene.time ? `Time: ${session.scene.time}` : '',
    session.scene.weather ? `Weather: ${session.scene.weather}` : '',
    `Present NPCs: ${presentNames.length ? presentNames.join(', ') : 'None'}`,
  ].filter(Boolean);
  return wrapBlock(lines.join('\n'), tag, mode, prefix, suffix);
}

export function formatWorldState(world: SessionData['world'], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('worldState', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(world, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const lines = [
    `World: ${world.name}`,
    world.setting ? `Setting: ${world.setting}` : '',
    world.lore ? `Lore: ${world.lore}` : '',
    world.rules?.length ? `Rules:\n${world.rules.map(r => `- ${r}`).join('\n')}` : '',
  ].filter(Boolean);
  return wrapBlock(lines.join('\n'), tag, mode, prefix, suffix);
}

export function formatWorldInfo(entries: SessionData['worldInfo'], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('worldInfo', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(entries, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!entries.length) return '';
  const body = entries.map(e => `[${e.name}]\n${e.content}`).join('\n\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

export function formatSummaries(memories: Memory[], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('summary', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(memories, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!memories.length) return '';
  const body = memories.map(m => `[Turns ${m.fromTurn}-${m.throughTurn}]\n${m.summary}`).join('\n\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

export function formatEvents(events: SessionData['events'], cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('events', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(events, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!events.length) return '';
  const body = events
    .map(e => `[${e.name}] (${e.kind}${e.category ? '/' + e.category : ''}, ${e.status}): ${e.description}`)
    .join('\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

export function formatLocations(session: SessionData, cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('locations', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(session.locations, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!session.locations?.length) return '';
  const locNames = new Map(session.locations.map(l => [l.id, l.name]));
  const charNames = buildNameLookup(session);
  const parts = session.locations.map(loc => {
    const isCurrent = loc.id === session.scene.locationId;
    const conns = (loc.connections || []).map(id => locNames.get(id) || id);
    const chars = (loc.characters || []).map(id => charNames.get(id) || id);
    const storedClothesHere = isCurrent
      ? [session.player, ...session.characters].flatMap(actor =>
          (actor.wardrobe || [])
            .filter(g => g.status === 'stored' && garmentMatchesLocation(g, loc))
            .map(g => `${g.name} (${actor.name}'s, stored)`)
        )
      : [];
    const locItems = isCurrent ? (loc.items || []) : [];
    const lines = [
      `[${loc.name} (${loc.id})]${isCurrent ? ' (current)' : ''}`,
      loc.description ? `Description: ${loc.description}` : '',
      (loc as any).atmosphere ? `Atmosphere: ${(loc as any).atmosphere}` : '',
      conns.length ? `Connections: ${conns.join(', ')}` : '',
      loc.features?.length ? `Features: ${loc.features.join(', ')}` : '',
      locItems.length ? `Items here: ${locItems.map(it => `${it.name}${it.quantity > 1 ? ` x${it.quantity}` : ''}${it.description ? ` — ${it.description}` : ''}`).join('; ')}` : '',
      storedClothesHere.length ? `Stored clothes here: ${storedClothesHere.join('; ')}` : '',
      chars.length ? `Characters here: ${chars.join(', ')}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  });
  return wrapBlock(parts.join('\n\n'), tag, mode, prefix, suffix);
}

export function formatReferences(session: SessionData, cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('references', cfg);
  const refs = session.references || [];
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(refs, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!refs.length) return '';
  const body = refs.map(r => `- ${r.name} (${r.id})${r.description ? `: ${r.description}` : ''}`).join('\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

export function formatNpcDirectory(session: SessionData, cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('npcDirectory', cfg);
  const locNames = new Map(session.locations.map(l => [l.id, l.name]));
  const entries = session.characters.map(c => ({
    id: c.id,
    name: c.name,
    role: (c as any).role || '',
    location: c.locationId ? locNames.get(c.locationId) || c.locationId : 'Unknown / off-scene',
    present: session.scene.characterIds.includes(c.id),
  }));
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(entries, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  if (!entries.length) return '';
  const body = entries
    .map(e => `- ${e.name} (${e.id})${e.role ? ` [${e.role}]` : ''} — Location: ${e.location}${e.present ? ' (present)' : ''}`)
    .join('\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

export function formatChatHistoryBlock(history: Array<{ role: string; content: string }>, userName: string, cfg: VariableFormatConfig): string {
  const { mode, tag, prefix, suffix } = getEffectiveConfig('chatHistory', cfg);
  if (mode === 'json') {
    return [prefix.trim(), JSON.stringify(history, null, 2), suffix.trim()].filter(Boolean).join('\n');
  }
  const body = history
    .map(m => `${m.role === 'user' ? userName : 'Narrator'}: ${m.content}`)
    .join('\n\n');
  return wrapBlock(body, tag, mode, prefix, suffix);
}

// --- Sample Session for Live Preview when no session is active ---

export function createSampleSessionData(): { session: SessionData; turns: Turn[]; memories: Memory[]; action: string } {
  const now = new Date().toISOString();
  const session: SessionData = {
    id: 'sample-session',
    revision: 1,
    name: 'Sample Preview World',
    user: 'Emily',
    persona: '168cm, 54kg. Calm observer with sharp instincts.',
    premise: 'A dark fantasy border town where old pacts are unraveling.',
    world: {
      id: 'world-sample',
      name: 'Ashen Vale',
      setting: 'A rain-slicked frontier town under an iron sky, ruled by merchant guilds and quiet inquisitors.',
      lore: 'The Ash Compact forbids blood magic within the walls.',
      rules: ['Independent World: NPCs act on their own motives; actions can fail realistically.'],
      startingScenario: 'Rain hammers the tavern shutters as the hearth crackles low. Mira sets a tin mug down across from you, watching the door.',
    },
    player: {
      id: 'player',
      name: 'Emily',
      aliases: [],
      skills: [{ id: 'skill-observation', name: 'Observation', category: 'Perception', level: 5, description: 'Reads micro-expressions and room exits.' }],
      likes: ['Black tea', 'Quiet rain'],
      dislikes: ['Loud drunks'],
      stats: { health: 100, maxHealth: 100, stamina: 88, maxStamina: 100, arousal: 15, maxArousal: 100, fatigue: 12, maxFatigue: 100, lust: 10, maxLust: 100, inhibition: 65, maxInhibition: 100 },
      state: {
        mood: 'alert',
        hState: {
          inSexualScene: false,
          orgasm: { current: 0, count: 0 },
          vitality: 100,
          cycle: { day: 12, totalDays: 28, phase: 'fertile', pregnancy: 'none' },
        },
      },
      relationships: { 'char-mira': { friendship: 25, closeness: 18, romance: 5 } },
      relationshipNotes: { 'char-mira': 'Cautious ally from the road.' },
      relationshipScores: {},
      abilities: [{ id: 'ab-keen-eye', name: 'Keen Eye', description: 'Spot concealed weapons and tells.', kind: 'passive', cost: '', limitations: '' }],
      conditions: [],
      inventory: [{ id: 'item-dagger', name: 'Steel Dagger', description: 'Short utilitarian blade.', quantity: 1, equipped: true, slot: 'belt', location: 'carried', condition: 'sharp', effects: '' }],
      wardrobe: [
        { id: 'cloth-cloak', name: 'Wool Cloak', description: 'Dark grey travel cloak', slots: ['shoulders', 'back'], layer: 'outer', material: 'wool', color: 'charcoal', fit: 'loose', coverage: 'full', status: 'worn', fastening: 'clasped', alterations: '', damage: '', durability: 95, cleanliness: 80, wetness: 35, location: '', protection: '', properties: '' },
      ],
      locationId: 'loc-tavern',
      sheetInitialized: true,
    },
    characters: [
      {
        id: 'char-mira',
        name: 'Mira Vance',
        aliases: ['the informant'],
        description: '164cm, 52kg, sharp hazel eyes, dark braid tucked into a leather collar.',
        personality: 'Guarded, dry humor, loyal only when paid or cornered.',
        speech: 'Clipped, practical, rarely wastes a word.',
        backstory: 'Former guild courier who saw too much in the lower vaults.',
        stats: { health: 95, maxHealth: 100, stamina: 80, maxStamina: 100, arousal: 0, maxArousal: 100, lust: 5, maxLust: 100, inhibition: 75, maxInhibition: 100 },
        state: { posture: 'leaning against the table' },
        relationships: {
          player: { friendship: 22, closeness: 15, animosity: 0, romance: 0 },
        },
        relationshipNotes: { player: 'Useful partner, still testing trust.' },
        relationshipScores: {},
        abilities: [],
        conditions: [],
        inventory: [],
        wardrobe: [
          { id: 'mira-coat', name: 'Leather Coat', description: 'Worn courier coat', slots: ['torso', 'arms'], layer: 'outer', material: 'leather', color: 'brown', fit: 'fitted', coverage: 'upper', status: 'worn', fastening: 'buckled', alterations: '', damage: '', durability: 90, cleanliness: 85, wetness: 10, location: '', protection: '', properties: '' },
        ],
        locationId: 'loc-tavern',
        sheetInitialized: true,
      } as any,
    ],
    locations: [
      {
        id: 'loc-tavern',
        name: 'The Cinder Hearth',
        aliases: ['tavern'],
        description: 'Low-beamed frontier tavern smelling of damp wool, peat smoke, and cheap cider.',
        connections: [],
        characters: ['char-mira'],
        features: ['stone hearth', 'back stairwell', 'rain-streaked shutters'],
        items: [],
      },
    ],
    references: [],
    worldInfo: [
      { id: 'wi-compact', name: 'The Ash Compact', content: 'Blood magic is punishable by immediate guild seizure.', keywords: ['compact', 'magic'], always: true },
    ],
    events: [
      { id: 'ev-patrol', name: 'Night Watch Sweep', description: 'Inquisitor patrol checks the tavern before midnight.', kind: 'event', status: 'active', conditions: [] },
    ],
    scene: { id: 'scene-1', locationId: 'loc-tavern', characterIds: ['char-mira'], time: 'Late evening', weather: 'Heavy rain' },
    settings: { recentTurns: 12, summaryOverlap: 2, maxSummaries: 6, maxWorldInfo: 12, maxCharacters: 12, maxPromptChars: 80000 },
    statConfig: { mode: 'rpg-lite', customStats: [] },
    verifyHistory: [],
    celineLog: [],
    summarizedThrough: 0,
    pendingAction: '',
    directorNotes: '',
    createdAt: now,
    updatedAt: now,
  };
  const turns: Turn[] = [
    { sequence: 0, sceneId: 'scene-1', userAction: '', narrative: session.world.startingScenario, createdAt: now, update: null, tokensIn: 0, tokensOut: 0 },
  ];
  const memories: Memory[] = [
    { id: 'mem-1', sceneId: 'scene-0', fromTurn: 0, throughTurn: 0, summary: 'Emily arrived in Ashen Vale and arranged a quiet meeting with Mira at The Cinder Hearth.', characterIds: ['player', 'char-mira'], locationIds: ['loc-tavern'], keywords: ['mira', 'tavern'], createdAt: now },
  ];
  return { session, turns, memories, action: 'I pull back my hood and ask Mira what the patrol is looking for.' };
}
