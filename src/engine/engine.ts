import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { buildContext } from './context.js';
import { SessionStore, type Phase } from './store.js';
import { World, Character, GeneratedCharacter, Location, Session, FrameworkUpdate, Review, Summary, ContextSettings, SessionStatConfig, InitialScene, EquipmentReconciliation,
  Garment, InventoryItem, Skill, Event, CelineCommandPatch,
  assertReferences, type SessionData, type UpdateData, type Turn, type TurnVariant, type Memory, type SessionStatConfigData } from './schema.js';
import { extractProposedChanges, extractOpeningScene } from '../models/reply.js';
import type { PipelineOptions } from '../types/index.js';

export type Executor = (tool: string, variables: Record<string, unknown>, maxPromptChars?: number) => Promise<{
  output: unknown; tokenUsage?: { in: number; out: number; cost: number };
}>;

export function formatStatSystemGuide(statConfig?: SessionStatConfigData): string {
  const cfg = statConfig ?? SessionStatConfig.parse({});
  const lines: string[] = [];
  if (cfg.mode === 'normal') {
    lines.push('Simulation Mode: NORMAL (grounded / slice-of-life / drama / romance).');
    lines.push('- DO NOT assign health/maxHealth, mana/maxMana, stamina/maxStamina, or RPG mana-cost spells/abilities to characters.');
    lines.push('- Use grounded vitals such as energy/maxEnergy (0..100) and stress/maxStress (0..100), plus skills[] (0..10 levels), likes[], dislikes[], and numeric stats.money for wealth (do NOT put currency solely in inventory).');
    lines.push('- Leave abilities[] empty in normal mode unless the setting explicitly involves non-mana special traits; track talents in skills[] instead.');
  } else {
    lines.push('Simulation Mode: RPG-LITE.');
    lines.push('- Use world-appropriate resource pairs (health/maxHealth, mana/maxMana if magic exists, stamina/maxStamina, fatigue/maxFatigue, pain/maxPain, and LT/5.31 H-vitals), plus skills[] (0..10 levels), likes[], and dislikes[].');
  }
  if (cfg.currency && (cfg.currency.name || cfg.currency.symbol)) {
    lines.push(`- Currency / Wealth: ALWAYS initialize and track numeric stats.money in ${cfg.currency.name || 'currency'}${cfg.currency.symbol ? ` (${cfg.currency.symbol})` : ''} (not just coins in inventory).`);
  } else if (cfg.mode === 'normal') {
    lines.push('- Currency / Wealth: ALWAYS initialize and track numeric stats.money in world-appropriate currency.');
  }
  if (cfg.customStats?.length) {
    lines.push('- Custom Stats, Bars & Base-Stat Overrides configured for this session:');
    for (const s of cfg.customStats) {
      if (s.hidden) {
        lines.push(`  * ${s.key}: HIDDEN / DISABLED — DO NOT assign or track stats.${s.key} on characters.`);
        continue;
      }
      const secTag = s.section && s.section !== 'main' ? `, section=${s.section}` : '';
      if (s.kind === 'bar') {
        const maxKey = 'max' + s.key[0].toUpperCase() + s.key.slice(1);
        lines.push(`  * ${s.label} [bar, scope=${s.scope}${secTag}]: stats.${s.key} / stats.${maxKey} (${s.min}..${s.max ?? 100}${s.unit ? ' ' + s.unit : ''}${s.defaultValue !== undefined ? `, default ${s.defaultValue}` : ''})`);
      } else {
        lines.push(`  * ${s.label} [value, scope=${s.scope}${secTag}]: stats.${s.key}${s.unit ? ` (unit: ${s.unit})` : ''}${s.defaultValue !== undefined ? ` (default ${s.defaultValue})` : ''}`);
      }
    }
  }
  return lines.join('\n');
}

export function normalizeActorForStatConfig(actor: { id: string; stats: Record<string, number> }, statConfig?: SessionStatConfigData, seedDefaults = false): void {
  if (!statConfig) return;
  const activeCustomKeys = new Set((statConfig.customStats || []).filter(s => !s.hidden).map(s => s.key.toLowerCase()));
  if (statConfig.mode === 'normal') {
    for (const blocked of ['health', 'maxHealth', 'mana', 'maxMana', 'stamina', 'maxStamina']) {
      if (!activeCustomKeys.has(blocked.toLowerCase())) delete actor.stats[blocked];
    }
  }
  for (const s of statConfig.customStats || []) {
    if (!s.hidden) continue;
    const isPlayer = actor.id === 'player';
    if (s.scope === 'player' && !isPlayer) continue;
    if (s.scope === 'npc' && isPlayer) continue;
    delete actor.stats[s.key];
    const maxKey = 'max' + s.key[0].toUpperCase() + s.key.slice(1);
    delete actor.stats[maxKey];
  }
  if (!seedDefaults) return;
  const isPlayer = actor.id === 'player';
  if (isPlayer && (statConfig.mode === 'normal' || (statConfig.currency && (statConfig.currency.name || statConfig.currency.symbol)))) {
    if (typeof actor.stats.money !== 'number') actor.stats.money = 0;
  }
  for (const s of statConfig.customStats || []) {
    if (s.hidden) continue;
    if (s.scope === 'player' && !isPlayer) continue;
    if (s.scope === 'npc' && isPlayer) continue;
    if (typeof actor.stats[s.key] !== 'number') {
      actor.stats[s.key] = s.defaultValue ?? s.min ?? 0;
    }
    if (s.kind === 'bar') {
      const maxKey = 'max' + s.key[0].toUpperCase() + s.key.slice(1);
      if (typeof actor.stats[maxKey] !== 'number') {
        actor.stats[maxKey] = s.max ?? 100;
      }
    }
  }
}

export const NewSession = z.object({
  humanRequest: z.string().min(1),
  user: z.string().min(1).max(300).default('Player'),
  userCharacter: z.string().default(''),
  verifyHistory: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).default([]),
  playerAvatar: z.string().max(400000).optional(),
  playerDialogueColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal('')).optional(),
  settings: ContextSettings.default(() => ContextSettings.parse({})),
  statConfig: SessionStatConfig.default(() => SessionStatConfig.parse({})),
});

// A mention establishes a reference, not an NPC biography, location or reciprocal tie.
export function registerInitialReferences(session: SessionData): void {
  const known = new Set(['player', ...session.characters.map(c => c.id), ...session.references.map(r => r.id)]);
  for (const character of [session.player, ...session.characters]) {
    for (const target of new Set([...Object.keys(character.relationships), ...Object.keys(character.relationshipNotes), ...Object.keys(character.relationshipScores)])) {
      if (known.has(target)) continue;
      session.references.push({ id: target, name: target, description: '', status: 'referenced' });
      known.add(target);
    }
  }
  Session.parse(session);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as Partial<T>;
}

function formatStateError(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues.map(issue => `${issue.path.join('.') || 'Input'}: ${issue.message}`).join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

export function nextBranchName(baseName: string, existingNames: string[]): string {
  const root = String(baseName || 'Session')
    .replace(/(?:\s*(?:\(branch(?:\s+\d+)?\)|[—–-]\s*branch\s+\d+))+$/i, '')
    .trim() || 'Session';
  const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}\\s*[—–-]\\s*branch\\s+(\\d+)$`, 'i');
  let max = 0;
  for (const name of existingNames) {
    const m = String(name || '').trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${root} — Branch ${max + 1}`;
}

export function applyUpdate(before: SessionData, update: UpdateData, currentTurn?: number): SessionData {
  const next = structuredClone(before);
  for (const loc of update.newLocations ?? []) {
    if (!next.locations.some(l => l.id === loc.id)) {
      next.locations.push(loc);
    }
  }
  for (const newChar of update.newCharacters ?? []) {
    if (newChar.id === 'player' || next.characters.some(c => c.id === newChar.id)) continue;
    const validLoc = newChar.locationId && next.locations.some(l => l.id === newChar.locationId) ? newChar.locationId : next.scene.locationId;
    next.characters.push({ ...newChar, locationId: validLoc });
  }
  const referenceIds = new Set<string>();
  for (const reference of update.references ?? []) {
    if (referenceIds.has(reference.id)) throw new Error('Duplicate reference update');
    referenceIds.add(reference.id);
    const index = next.references.findIndex(r => r.id === reference.id);
    if (index < 0) next.references.push(reference); else next.references[index] = reference;
  }
  const changed = new Set<string>();
  for (const patch of update.characters) {
    if (changed.has(patch.id)) throw new Error('Duplicate character update');
    changed.add(patch.id);
    const c = [next.player, ...next.characters].find(c => c.id === patch.id);
    if (!c) throw new Error(`Unknown updated character: ${patch.id}`);
    Object.assign(c.stats, patch.stats);
    const prevHState = c.state?.hState && typeof c.state.hState === 'object' ? (c.state.hState as Record<string, any>) : null;
    const nextHStatePatch = patch.state?.hState && typeof patch.state.hState === 'object' ? (patch.state.hState as Record<string, any>) : null;
    Object.assign(c.state, patch.state);
    if (c.id === 'player') delete (c.state as Record<string, unknown>).knowledge;
    if (prevHState && nextHStatePatch) {
      c.state.hState = {
        ...prevHState,
        ...nextHStatePatch,
        ...(prevHState.orgasm || nextHStatePatch.orgasm ? { orgasm: { ...(prevHState.orgasm || {}), ...(nextHStatePatch.orgasm || {}) } } : {}),
        ...(prevHState.cycle || nextHStatePatch.cycle ? { cycle: { ...(prevHState.cycle || {}), ...(nextHStatePatch.cycle || {}) } } : {}),
        ...(prevHState.sexBody || nextHStatePatch.sexBody ? { sexBody: { ...(prevHState.sexBody || {}), ...(nextHStatePatch.sexBody || {}) } } : {}),
      };
    }
    const mergeParsers = {
      wardrobe: Garment,
      inventory: InventoryItem,
      skills: Skill,
    } as const;
    for (const field of ['wardrobe', 'inventory', 'skills'] as const) {
      if (patch[field] !== undefined) {
        const incoming = patch[field] as Array<Record<string, unknown> & { id: string }>;
        if (new Set(incoming.map(item => item.id)).size !== incoming.length) {
          throw new Error(`Duplicate sheet item IDs for ${c.id}`);
        }
        const merged = structuredClone((c[field] ?? []) as Array<Record<string, unknown> & { id: string }>);
        const activeLocId = update.scene?.locationId || next.scene.locationId || '';
        for (const item of incoming) {
          const idx = merged.findIndex(existing => existing.id === item.id);
          const clean = stripUndefined(item);
          let nextItem: Record<string, unknown> & { id: string };
          if (idx >= 0) {
            nextItem = mergeParsers[field].parse({ ...merged[idx], ...clean }) as Record<string, unknown> & { id: string };
          } else {
            nextItem = mergeParsers[field].parse(clean) as Record<string, unknown> & { id: string };
          }
          if (field === 'wardrobe' && nextItem.status === 'stored' && !String(nextItem.location || '').trim() && activeLocId) {
            nextItem.location = activeLocId;
          }
          if (idx >= 0) merged[idx] = nextItem;
          else merged.push(nextItem);
        }
        (c[field] as unknown[]) = merged;
      }
    }
    for (const field of ['likes','dislikes','abilities','conditions'] as const) {
      if (patch[field] !== undefined) (c[field] as unknown[]) = structuredClone(patch[field]);
    }
    normalizeActorForStatConfig(c, next.statConfig, false);
    if (patch.locationId !== undefined) c.locationId = patch.locationId;
    if (patch.relationshipNotes) {
      c.relationshipNotes = { ...(c.relationshipNotes || {}), ...patch.relationshipNotes };
    }
  }
  const relationshipPairs = new Set<string>();
  for (const patch of update.relationships) {
    const pair = JSON.stringify([patch.from, patch.to]);
    if (relationshipPairs.has(pair)) throw new Error('Duplicate relationship update');
    relationshipPairs.add(pair);
    const c = [next.player, ...next.characters].find(c => c.id === patch.from);
    if (!c) throw new Error(`Unknown relationship owner: ${patch.from}`);
    const matrix = c.relationships[patch.to] ??= {};
    for (const [axis, delta] of Object.entries(patch.deltas)) {
      if (Math.abs(delta) > 35) throw new Error('Relationship change exceeds the per-scene limit');
      const minimum = ['sex', 'unique'].includes(axis) ? -100 : 0;
      matrix[axis] = Math.max(minimum, Math.min(100, (matrix[axis] ?? 0) + delta));
    }
    if (typeof patch.note === 'string' && patch.note.trim()) {
      c.relationshipNotes[patch.to] = patch.note.trim();
    } else if (patch.note === undefined && patch.reason.trim()) {
      c.relationshipNotes[patch.to] = patch.reason.trim();
    }
  }
  const eventIds = new Set<string>();
  for (const patch of update.events) {
    if (eventIds.has(patch.id)) throw new Error('Duplicate framework update');
    eventIds.add(patch.id);
    const index = next.events.findIndex(item => item.id === patch.id);
    const clean = stripUndefined(patch as Record<string, unknown>);
    const prev = index >= 0 ? next.events[index] : undefined;
    const merged = Event.parse(prev ? { ...prev, ...clean } : clean);
    if (merged.status === 'completed' || merged.status === 'cancelled') {
      if (merged.completedTurn === undefined && typeof currentTurn === 'number') {
        merged.completedTurn = currentTurn;
      }
    } else {
      delete merged.completedTurn;
    }
    if (index >= 0) next.events[index] = merged;
    else next.events.push(merged);
  }
  for (const locPatch of update.locations ?? []) {
    const loc = next.locations.find(l => l.id === locPatch.id);
    if (!loc) throw new Error(`Unknown updated location: ${locPatch.id}`);
    if (locPatch.name !== undefined) loc.name = locPatch.name;
    if (locPatch.description !== undefined) loc.description = locPatch.description;
    if (locPatch.features !== undefined) loc.features = structuredClone(locPatch.features);
    if (locPatch.connections !== undefined) loc.connections = structuredClone(locPatch.connections);
    if (locPatch.items !== undefined) {
      const mergedItems = structuredClone(loc.items ?? []);
      for (const item of locPatch.items) {
        const idx = mergedItems.findIndex(existing => existing.id === item.id);
        const clean = stripUndefined(item as Record<string, unknown>);
        if (clean.quantity === 0) {
          if (idx >= 0) mergedItems.splice(idx, 1);
          continue;
        }
        if (idx >= 0) {
          mergedItems[idx] = InventoryItem.parse({ ...mergedItems[idx], ...clean });
        } else {
          mergedItems.push(InventoryItem.parse({ location: loc.id, ...clean }));
        }
      }
      loc.items = mergedItems;
    }
  }
  if (next.player.state && typeof next.player.state === 'object') {
    delete (next.player.state as Record<string, unknown>).knowledge;
  }
  const wiIds = new Set<string>();
  for (const patch of update.worldInfo) {
    if (wiIds.has(patch.id)) throw new Error('Duplicate framework update');
    wiIds.add(patch.id);
    const index = next.worldInfo.findIndex(item => item.id === patch.id);
    if (index >= 0) next.worldInfo[index] = patch;
    else next.worldInfo.push(patch);
  }
  const moved = update.scene.locationId !== before.scene.locationId;
  next.scene = { ...update.scene, id: update.sceneEnded || moved ? randomUUID() : before.scene.id };
  next.player.locationId = next.scene.locationId;
  for (const id of next.scene.characterIds) {
    const character = next.characters.find(c => c.id === id);
    if (character) character.locationId = next.scene.locationId;
  }
  for (const location of next.locations) location.characters = next.characters.filter(c => c.locationId === location.id).map(c => c.id);
  if (typeof update.directorNotes === 'string') next.directorNotes = update.directorNotes;
  if ((update.newCharacters ?? []).length > 0) registerInitialReferences(next);
  assertReferences(next);
  return Session.parse(next);
}

export class RoleplayEngine {
  private busy = new Set<string>();
  constructor(
    readonly store: SessionStore,
    private execute: Executor,
    private getOptions?: () => PipelineOptions,
    private peekWarnings?: () => string[]
  ) {}

  isBusy(id: string): boolean {
    return this.busy.has(id);
  }

  async updateStatConfig(id: string, expectedRevision: number, statConfigInput: z.input<typeof SessionStatConfig>): Promise<SessionData> {
    return this.exclusive(id, async () => {
      const session = this.store.get(id);
      if (session.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const parsed = SessionStatConfig.parse(statConfigInput);
      session.statConfig = parsed;
      for (const actor of [session.player, ...session.characters]) {
        normalizeActorForStatConfig(actor, parsed, true);
      }
      assertReferences(session);
      Session.parse(session);
      session.revision++;
      session.updatedAt = new Date().toISOString();
      this.store.commit(session, expectedRevision);
      return session;
    });
  }

  async applyCelineCommand(id: string, expectedRevision: number, rawPatch: unknown, command = ''): Promise<SessionData> {
    return this.exclusive(id, async () => {
      const current = this.store.get(id);
      if (current.revision !== expectedRevision) throw new Error('Session changed; reload before applying Celine command');
      const parsed = CelineCommandPatch.parse(rawPatch);
      let next = structuredClone(current);
      if (parsed.statConfig) {
        next.statConfig = SessionStatConfig.parse(parsed.statConfig);
        for (const actor of [next.player, ...next.characters]) {
          normalizeActorForStatConfig(actor, next.statConfig, true);
        }
      }
      if (parsed.world) {
        if (parsed.world.name !== undefined) next.world.name = parsed.world.name;
        if (parsed.world.setting !== undefined) next.world.setting = parsed.world.setting;
        if (parsed.world.lore !== undefined) next.world.lore = parsed.world.lore;
        if (parsed.world.rules !== undefined) next.world.rules = parsed.world.rules;
      }
      const FRAMEWORK_CHAR_KEYS = new Set([
        'id', 'stats', 'state', 'locationId', 'relationshipNotes',
        'skills', 'likes', 'dislikes', 'abilities', 'conditions', 'inventory', 'wardrobe',
      ]);
      const frameworkChars = (parsed.characters ?? []).map(c => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(c)) {
          if (FRAMEWORK_CHAR_KEYS.has(k) && v !== undefined) out[k] = v;
        }
        return out;
      });
      const hasFrameworkDelta = Boolean(
        parsed.references || parsed.newCharacters?.length || parsed.newLocations?.length ||
        frameworkChars.length || parsed.events?.length ||
        parsed.worldInfo?.length || parsed.scene || parsed.directorNotes !== undefined
      );
      const currentTurnSeq = this.store.turns(id).at(-1)?.sequence ?? 0;
      if (hasFrameworkDelta) {
        const updatePayload = FrameworkUpdate.parse({
          ...(parsed.references ? { references: parsed.references } : {}),
          newCharacters: parsed.newCharacters ?? [],
          newLocations: parsed.newLocations ?? [],
          characters: frameworkChars,
          relationships: [],
          events: parsed.events ?? [],
          worldInfo: parsed.worldInfo ?? [],
          ...(parsed.directorNotes !== undefined ? { directorNotes: parsed.directorNotes } : {}),
          scene: parsed.scene ?? {
            locationId: next.scene.locationId,
            characterIds: next.scene.characterIds,
            time: next.scene.time,
            weather: next.scene.weather,
          },
          sceneEnded: false,
        });
        next = applyUpdate(next, updatePayload, currentTurnSeq);
      }
      // Admin relationship overrides: allow unlimited deltas, direct exact `set`, and multiple patches per pair.
      for (const patch of parsed.relationships ?? []) {
        const owner = [next.player, ...next.characters].find(c => c.id === patch.from);
        if (!owner) throw new Error(`Unknown relationship owner: ${patch.from}`);
        const matrix = owner.relationships[patch.to] ??= {};
        if (patch.set) {
          for (const [axis, val] of Object.entries(patch.set)) {
            const minimum = ['sex', 'unique'].includes(axis) ? -100 : 0;
            matrix[axis] = Math.max(minimum, Math.min(100, val));
          }
        }
        if (patch.deltas) {
          for (const [axis, delta] of Object.entries(patch.deltas)) {
            const minimum = ['sex', 'unique'].includes(axis) ? -100 : 0;
            matrix[axis] = Math.max(minimum, Math.min(100, (matrix[axis] ?? 0) + delta));
          }
        }
        if (typeof patch.note === 'string' && patch.note.trim()) {
          owner.relationshipNotes[patch.to] = patch.note.trim();
        } else if (patch.note === undefined && patch.reason && patch.reason.trim() && patch.reason !== 'Celine admin command') {
          owner.relationshipNotes[patch.to] = patch.reason.trim();
        }
      }
      // Apply profile & passthrough character fields (basicInfo, description, name, aliases, personality, etc.)
      for (const charPatch of parsed.characters ?? []) {
        const target = charPatch.id === 'player'
          ? (next.player as Record<string, unknown>)
          : (next.characters.find(c => c.id === charPatch.id) as Record<string, unknown> | undefined);
        if (!target) continue;
        for (const [k, v] of Object.entries(charPatch)) {
          if (FRAMEWORK_CHAR_KEYS.has(k) || v === undefined) continue;
          const prev = target[k];
          if (prev && typeof prev === 'object' && !Array.isArray(prev) && v && typeof v === 'object' && !Array.isArray(v)) {
            target[k] = { ...(prev as Record<string, unknown>), ...(v as Record<string, unknown>) };
          } else {
            target[k] = v;
          }
        }
      }
      if (parsed.statConfig) {
        for (const actor of [next.player, ...next.characters]) {
          normalizeActorForStatConfig(actor, next.statConfig, false);
        }
      }
      next.revision = current.revision + 1;
      next.updatedAt = new Date().toISOString();
      const logEntry = {
        id: randomUUID(),
        ts: next.updatedAt,
        command: String(command || '').trim(),
        summary: String(parsed.summary || 'Applied Celine admin command').trim(),
        patch: (rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch))
          ? (rawPatch as Record<string, unknown>)
          : undefined,
      };
      next.celineLog = [...(next.celineLog ?? []), logEntry].slice(-100);
      assertReferences(next);
      const valid = Session.parse(next);
      this.store.commit(valid, expectedRevision);
      return valid;
    });
  }

  private opts(): Required<PipelineOptions> {
    const raw = this.getOptions?.();
    return {
      enableReconcileEquipment: raw?.enableReconcileEquipment ?? true,
      reviewMode: raw?.reviewMode ?? 'strict',
      useTwoCallStartup: raw?.useTwoCallStartup ?? false,
      streamReplies: raw?.streamReplies ?? false,
      summarizeOnSceneChange: raw?.summarizeOnSceneChange ?? true,
    };
  }

  private async exclusive<T>(id: string, operation: () => Promise<T>): Promise<T> {
    if (this.busy.has(id)) throw new Error('Session is busy');
    this.busy.add(id);
    try { return await operation(); } finally { this.busy.delete(id); }
  }

  async create(input: z.input<typeof NewSession>): Promise<SessionData> {
    const request = NewSession.parse(input);
    if (this.opts().useTwoCallStartup) {
      return this.createTwoCall(request);
    }
    const statSystemGuide = formatStatSystemGuide(request.statConfig);
    const world = World.parse((await this.execute('generate-world', { ...request, statSystemGuide }, request.settings.maxPromptChars)).output);
    const characterResult = (await this.execute('generate-characters', { ...request, statSystemGuide, worldData: world }, request.settings.maxPromptChars)).output;
    const characters = z.object({ characters: z.array(GeneratedCharacter).min(1).max(30) }).parse(characterResult).characters;
    const player = await this.generatePlayer(request.user, request.userCharacter, world, characters, request.settings.maxPromptChars, statSystemGuide);
    const locationResult = (await this.execute('generate-locations', { worldData: world, characters }, request.settings.maxPromptChars)).output;
    const locations = z.object({ locations: z.array(Location).min(1).max(50) }).parse(locationResult).locations;
    for (const c of characters) {
      const placement = locations.find(l => l.characters.includes(c.id));
      c.locationId = placement?.id ?? (locations.some(l => l.id === c.locationId) ? c.locationId : null);
    }
    const opening = InitialScene.parse((await this.execute('initialize-scene', { worldData: world, player, characters, locations,
      startingScenario: world.startingScenario }, request.settings.maxPromptChars)).output);
    if (!locations.some(l => l.id === opening.locationId) || opening.characterIds.some(id => !characters.some(c => c.id === id))) throw new Error('Opening scene references unknown entities');
    for (const c of characters) if (opening.characterIds.includes(c.id)) c.locationId = opening.locationId;
    for (const location of locations) location.characters = characters.filter(c => c.locationId === location.id).map(c => c.id);
    for (const actor of [player, ...characters]) normalizeActorForStatConfig(actor, request.statConfig, true);
    const now = new Date().toISOString();
    const session = Session.parse({
      id: randomUUID(), revision: 0, name: world.name, user: request.user, persona: request.userCharacter,
      premise: request.humanRequest, world, characters, locations, worldInfo: [], events: [],
      player: { ...player, locationId: opening.locationId },
      scene: { id: randomUUID(), ...opening },
      settings: request.settings, statConfig: request.statConfig, verifyHistory: request.verifyHistory ?? [], summarizedThrough: 0, createdAt: now, updatedAt: now,
    });
    registerInitialReferences(session);
    assertReferences(session);
    this.store.commit(session, null, { sequence: 0, sceneId: session.scene.id, userAction: '',
      narrative: world.startingScenario, createdAt: now, update: null, tokensIn: 0, tokensOut: 0 });
    return session;
  }

  private async createTwoCall(request: z.infer<typeof NewSession>): Promise<SessionData> {
    const statSystemGuide = formatStatSystemGuide(request.statConfig);
    const verifyHistory = request.verifyHistory ?? [];
    // Call 1: bootstrap-world (world + locations + characters + player in one coherent JSON pass)
    const bootRaw = (await this.execute('bootstrap-world', { ...request, statSystemGuide, chatHistory: verifyHistory, verifyHistory }, request.settings.maxPromptChars)).output;
    const boot = z.object({
      world: World.extend({ startingScenario: z.string().max(500000).default('') }),
      locations: z.array(Location).min(1).max(50),
      characters: z.array(GeneratedCharacter).min(1).max(30),
      player: GeneratedCharacter,
    }).parse(bootRaw);

    const locations = boot.locations;
    const characters = boot.characters;
    for (const c of characters) {
      const placement = locations.find(l => l.characters.includes(c.id));
      c.locationId = placement?.id ?? (locations.some(l => l.id === c.locationId) ? c.locationId : locations[0].id);
    }
    const player = Character.parse({
      ...boot.player,
      id: 'player',
      name: request.user,
      description: (boot.player as any).description || request.userCharacter,
      ...(request.playerAvatar ? { avatar: request.playerAvatar } : {}),
      ...(request.playerDialogueColor ? { dialogueColor: request.playerDialogueColor } : {}),
      sheetInitialized: true,
    });
    for (const actor of [player, ...characters]) normalizeActorForStatConfig(actor, request.statConfig, true);

    // Call 2: generate-opening (narrative prose in main RP style + <opening_scene> JSON)
    const openingRaw = z.string().min(1).max(50000).parse((await this.execute('generate-opening', {
      user: request.user,
      userCharacter: request.userCharacter,
      humanRequest: request.humanRequest,
      chatHistory: verifyHistory,
      verifyHistory,
      statSystemGuide,
      worldData: boot.world,
      player,
      characters,
      locations,
    }, request.settings.maxPromptChars)).output);
    const { text: openingProse, sceneJson } = extractOpeningScene(openingRaw);
    const openingNarrative = openingProse || boot.world.startingScenario || openingRaw;
    let opening = { locationId: locations[0].id, characterIds: locations[0].characters.filter(id => characters.some(c => c.id === id)), time: 'Day 1', weather: '' };
    if (sceneJson) {
      try {
        const parsed = InitialScene.parse(JSON.parse(sceneJson));
        if (locations.some(l => l.id === parsed.locationId)) {
          opening = {
            ...parsed,
            characterIds: parsed.characterIds.filter(id => characters.some(c => c.id === id)),
          };
        }
      } catch {}
    }

    for (const c of characters) if (opening.characterIds.includes(c.id)) c.locationId = opening.locationId;
    for (const location of locations) location.characters = characters.filter(c => c.locationId === location.id).map(c => c.id);
    const now = new Date().toISOString();
    const world = World.parse({ ...boot.world, startingScenario: openingNarrative });
    const session = Session.parse({
      id: randomUUID(), revision: 0, name: world.name, user: request.user, persona: request.userCharacter,
      premise: request.humanRequest, world, characters, locations, worldInfo: [], events: [],
      player: { ...player, locationId: opening.locationId },
      scene: { id: randomUUID(), ...opening },
      settings: request.settings, statConfig: request.statConfig, verifyHistory, summarizedThrough: 0, createdAt: now, updatedAt: now,
    });
    registerInitialReferences(session);
    assertReferences(session);
    this.store.commit(session, null, { sequence: 0, sceneId: session.scene.id, userAction: '',
      narrative: openingNarrative, createdAt: now, update: null, tokensIn: 0, tokensOut: 0 });
    return session;
  }

  private async generatePlayer(name: string, description: string, world: unknown, characters: unknown, maxPromptChars: number, statSystemGuide = '') {
    const result = await this.execute('initialize-player', { user: name, userCharacter: description, worldData: world, characters, statSystemGuide }, maxPromptChars);
    const generated = GeneratedCharacter.parse(result.output);
    if (!Object.keys(generated.stats).length && !generated.skills.length) throw new Error('Player initialization returned no stats');
    return Character.parse({ ...generated, id: 'player', name, description, sheetInitialized: true });
  }

  async initializePlayer(id: string, revision: number) {
    return this.exclusive(id, async () => {
      const before = this.store.get(id);
      if (before.revision !== revision) throw new Error('Session changed; reload before retrying');
      if (before.player.sheetInitialized) throw new Error('Player sheet already initialized');
      const generated = await this.generatePlayer(before.player.name, before.persona, before.world, before.characters, before.settings.maxPromptChars);
      // Backfill only missing sheet data; preserve all existing tracked values.
      const old = before.player;
      before.player = { ...generated, ...old, sheetInitialized: true, stats: { ...generated.stats, ...old.stats } };
      for (const field of ['abilities','conditions','inventory','wardrobe'] as const) {
        if (!old[field].length) (before.player[field] as unknown[]) = generated[field];
      }
      before.player.relationships = { ...generated.relationships, ...old.relationships };
      before.player.relationshipNotes = { ...generated.relationshipNotes, ...old.relationshipNotes };
      before.player.relationshipScores = { ...generated.relationshipScores, ...old.relationshipScores };
      registerInitialReferences(before);
      assertReferences(before);
      before.revision++; before.updatedAt = new Date().toISOString();
      this.store.commit(before, revision); return before;
    });
  }

  async reply(id: string, action: string, expectedRevision: number) {
    return this.exclusive(id, async () => {
      const before = this.store.get(id);
      if (before.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const turns = this.store.turns(id, before.summarizedThrough - 1);
      const result = await this.generateTurn(before, action, turns, this.store.memories(id));
      const warnings = this.peekWarnings?.() ?? [];
      if (warnings.length) result.turn.warnings = [...warnings];
      this.store.commit(result.session, before.revision, result.turn, result.memory);
      return result;
    });
  }

  async historyAction(id: string, revision: number, sequence: number, operation: 'fork' | 'delete-user' | 'delete-reply' | 'regenerate',
    phase: Phase = 'after', name?: string, action?: string) {
    return this.exclusive(id, async () => {
      const current = this.store.get(id);
      if (current.revision !== revision) throw new Error('Session changed; reload before retrying');
      const turn = this.store.turns(id).find(t => t.sequence === sequence);
      if (!turn) throw new Error('Turn not found');
      if (operation !== 'fork' && sequence === 0) {
        if (operation !== 'regenerate') throw new Error('The opening has no earlier state to restore');
        let existingAfter: { session: SessionData; memories: Memory[] } | undefined;
        try { existingAfter = this.store.checkpoint(id, 0, 'after'); } catch {}
        const base = structuredClone(existingAfter?.session ?? current);
        const priorVariants: TurnVariant[] = Array.isArray(turn.variants) && turn.variants.length
          ? structuredClone(turn.variants)
          : [{
              id: randomUUID(),
              narrative: turn.narrative,
              update: null,
              createdAt: turn.createdAt,
              tokensIn: turn.tokensIn,
              tokensOut: turn.tokensOut,
              ...(turn.warnings?.length ? { warnings: [...turn.warnings] } : {}),
              ...(existingAfter ? { checkpoint: existingAfter } : { checkpoint: { session: structuredClone(base), memories: [] } }),
            }];
        const activeIdx = typeof turn.activeVariant === 'number' ? turn.activeVariant : priorVariants.length - 1;
        if (priorVariants[activeIdx] && !priorVariants[activeIdx].checkpoint) {
          priorVariants[activeIdx].checkpoint = existingAfter ?? { session: structuredClone(base), memories: [] };
        }
        const statSystemGuide = formatStatSystemGuide(base.statConfig);
        const verifyHistory = base.verifyHistory ?? [];
        const openingRes = await this.execute('generate-opening', {
          user: base.user,
          userCharacter: base.persona,
          humanRequest: base.premise,
          chatHistory: verifyHistory,
          verifyHistory,
          statSystemGuide,
          worldData: base.world,
          player: base.player,
          characters: base.characters,
          locations: base.locations,
        }, base.settings.maxPromptChars);
        const openingRaw = z.string().min(1).max(50000).parse(openingRes.output);
        let openingNarrative = openingRaw;
        let openingScene = {
          locationId: base.scene.locationId,
          characterIds: [...base.scene.characterIds],
          time: base.scene.time,
          weather: base.scene.weather,
        };
        const tagMatch = openingRaw.match(/<opening_scene>\s*([\s\S]*?)\s*<\/opening_scene>/i);
        if (tagMatch) {
          openingNarrative = openingRaw.replace(tagMatch[0], '').trim() || openingRaw;
          try {
            const parsedScene = InitialScene.parse(JSON.parse(tagMatch[1]));
            if (base.locations.some(l => l.id === parsedScene.locationId)) {
              openingScene = {
                ...parsedScene,
                characterIds: parsedScene.characterIds.filter(cid => base.characters.some(c => c.id === cid)),
              };
            }
          } catch {}
        }
        const now = new Date().toISOString();
        const nextSession = structuredClone(base);
        nextSession.id = id;
        nextSession.name = current.name;
        nextSession.revision = current.revision + 1;
        nextSession.updatedAt = now;
        nextSession.pendingAction = '';
        nextSession.summarizedThrough = 0;
        nextSession.world.startingScenario = openingNarrative;
        nextSession.player.locationId = openingScene.locationId;
        nextSession.scene = { id: base.scene.id, ...openingScene };
        for (const c of nextSession.characters) {
          if (openingScene.characterIds.includes(c.id)) c.locationId = openingScene.locationId;
        }
        for (const loc of nextSession.locations) {
          loc.characters = nextSession.characters.filter(c => c.locationId === loc.id).map(c => c.id);
        }
        assertReferences(nextSession);
        const validSession = Session.parse(nextSession);
        const newWarnings = this.peekWarnings?.() ?? [];
        const newVariant: TurnVariant = {
          id: randomUUID(),
          narrative: openingNarrative,
          update: null,
          createdAt: now,
          tokensIn: openingRes.tokenUsage?.in ?? 0,
          tokensOut: openingRes.tokenUsage?.out ?? 0,
          ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
          checkpoint: { session: structuredClone(validSession), memories: [] },
        };
        priorVariants.push(newVariant);
        const updatedTurn0: Turn = {
          sequence: 0,
          sceneId: validSession.scene.id,
          userAction: '',
          narrative: openingNarrative,
          createdAt: now,
          update: null,
          tokensIn: openingRes.tokenUsage?.in ?? 0,
          tokensOut: openingRes.tokenUsage?.out ?? 0,
          ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
          variants: priorVariants,
          activeVariant: priorVariants.length - 1,
        };
        this.store.replace(id, revision, { session: validSession, memories: [] }, -1, updatedTurn0);
        return validSession;
      }
      const point = this.store.checkpoint(id, sequence, operation === 'fork' ? phase : 'before');
      const through = operation === 'fork' && phase === 'after' ? sequence : sequence - 1;
      const before = point.session;
      before.id = operation === 'fork' ? randomUUID() : id;
      before.name = operation === 'fork'
        ? name?.trim() || nextBranchName(current.name, this.store.list().map(s => s.name))
        : current.name;
      before.revision = operation === 'fork' ? 0 : current.revision + 1;
      before.updatedAt = new Date().toISOString();
      if (operation === 'fork') {
        before.createdAt = before.updatedAt;
        if (phase === 'before' && turn.userAction) before.pendingAction = turn.userAction;
      }
      if (operation === 'delete-reply') before.pendingAction = '';
      if (operation === 'delete-user') before.pendingAction = '';
      if (operation === 'regenerate') {
        const turns = this.store.turns(id).filter(t => t.sequence <= through && t.sequence >= before.summarizedThrough);
        // Preserve existing turn (and its prior variants) + post-turn checkpoint so user can swipe back anytime!
        let existingAfter: { session: SessionData; memories: Memory[] } | undefined;
        try { existingAfter = this.store.checkpoint(id, sequence, 'after'); } catch {}
        const priorVariants: TurnVariant[] = Array.isArray(turn.variants) && turn.variants.length
          ? structuredClone(turn.variants)
          : turn.narrative
            ? [{
                id: randomUUID(),
                narrative: turn.narrative,
                update: turn.update,
                createdAt: turn.createdAt,
                tokensIn: turn.tokensIn,
                tokensOut: turn.tokensOut,
                ...(turn.warnings?.length ? { warnings: [...turn.warnings] } : {}),
                ...(existingAfter ? { checkpoint: existingAfter } : {}),
              }]
            : [];
        const activeIdx = typeof turn.activeVariant === 'number' ? turn.activeVariant : priorVariants.length - 1;
        if (priorVariants[activeIdx] && !priorVariants[activeIdx].checkpoint && existingAfter) {
          priorVariants[activeIdx].checkpoint = existingAfter;
        }
        // Generate against historical state without touching the live save until Stage 1 succeeds.
        before.revision = current.revision;
        const userAct = action ?? turn.userAction;
        if (this.opts().reviewMode === 'strict') {
          const result = await this.generateTurn(before, userAct, turns, point.memories);
          const newWarnings = this.peekWarnings?.() ?? [];
          const newMemories = [...point.memories, ...(result.memory ? [result.memory] : [])];
          const newVariant: TurnVariant = {
            id: randomUUID(),
            narrative: result.turn.narrative,
            update: result.turn.update,
            createdAt: result.turn.createdAt,
            tokensIn: result.turn.tokensIn,
            tokensOut: result.turn.tokensOut,
            ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
            checkpoint: { session: structuredClone(result.session), memories: structuredClone(newMemories) },
          };
          priorVariants.push(newVariant);
          result.turn.variants = priorVariants;
          result.turn.activeVariant = priorVariants.length - 1;
          if (newWarnings.length) result.turn.warnings = [...newWarnings];
          this.store.replace(id, revision, { session: result.session, memories: point.memories }, through, result.turn, result.memory, before);
          return result.session;
        }
        // Non-strict mode: run Stage 1 first, then Stage 2; if Stage 2 fails, preserve the regenerated
        // reply as a new variant with stateError so the user can Retry State Update or swipe back!
        const ctx = buildContext(before, turns, point.memories, userAct);
        const replyRes = await this.execute('generate-reply', ctx.variables, before.settings.maxPromptChars);
        const rawNarrative = z.string().min(1).max(50000).parse(replyRes.output);
        const { text: cleanNarrative, proposedChanges } = extractProposedChanges(rawNarrative);
        const narrative = z.string().min(1).max(50000).parse(cleanNarrative || rawNarrative);
        const replyTokens = { in: replyRes.tokenUsage?.in ?? 0, out: replyRes.tokenUsage?.out ?? 0 };
        try {
          const result = await this.finalizeTurnWithNarrative(before, userAct, turns, point.memories, narrative, proposedChanges, replyTokens);
          const newWarnings = this.peekWarnings?.() ?? [];
          const newMemories = [...point.memories, ...(result.memory ? [result.memory] : [])];
          const newVariant: TurnVariant = {
            id: randomUUID(),
            narrative: result.turn.narrative,
            update: result.turn.update,
            createdAt: result.turn.createdAt,
            tokensIn: result.turn.tokensIn,
            tokensOut: result.turn.tokensOut,
            ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
            checkpoint: { session: structuredClone(result.session), memories: structuredClone(newMemories) },
          };
          priorVariants.push(newVariant);
          result.turn.variants = priorVariants;
          result.turn.activeVariant = priorVariants.length - 1;
          if (newWarnings.length) result.turn.warnings = [...newWarnings];
          this.store.replace(id, revision, { session: result.session, memories: point.memories }, through, result.turn, result.memory, before);
          return result.session;
        } catch (err: any) {
          const stateErrMsg = formatStateError(err);
          const now = new Date().toISOString();
          const fallbackSession = structuredClone(before);
          fallbackSession.pendingAction = '';
          fallbackSession.revision = current.revision + 1;
          fallbackSession.updatedAt = now;
          const newWarnings = this.peekWarnings?.() ?? [];
          const newVariant: TurnVariant = {
            id: randomUUID(),
            narrative,
            update: null,
            createdAt: now,
            tokensIn: replyTokens.in,
            tokensOut: replyTokens.out,
            stateError: stateErrMsg,
            ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
            checkpoint: { session: structuredClone(fallbackSession), memories: structuredClone(point.memories) },
          };
          priorVariants.push(newVariant);
          const fallbackTurn: Turn = {
            sequence,
            sceneId: before.scene.id,
            userAction: userAct,
            narrative,
            createdAt: now,
            update: null,
            tokensIn: replyTokens.in,
            tokensOut: replyTokens.out,
            stateError: stateErrMsg,
            ...(newWarnings.length ? { warnings: [...newWarnings] } : {}),
            variants: priorVariants,
            activeVariant: priorVariants.length - 1,
          };
          this.store.replace(id, revision, { session: fallbackSession, memories: point.memories }, through, fallbackTurn, undefined, before);
          return fallbackSession;
        }
      }
      if (operation === 'delete-reply') {
        const pendingTurn: Turn = {
          sequence,
          sceneId: before.scene.id,
          userAction: turn.userAction,
          narrative: '',
          createdAt: turn.createdAt,
          update: null,
          tokensIn: 0,
          tokensOut: 0,
        };
        this.store.replace(id, revision, point, through, pendingTurn, undefined, before);
        return before;
      }
      this.store.replace(id, revision, point, through);
      return before;
    });
  }

  async switchVariant(id: string, revision: number, sequence: number, variantIndex: number): Promise<{ session: SessionData; turn: Turn }> {
    return this.exclusive(id, async () => {
      const current = this.store.get(id);
      if (current.revision !== revision) throw new Error('Session changed; reload before retrying');
      const turn = this.store.turns(id).find(t => t.sequence === sequence);
      if (!turn) throw new Error('Turn not found');
      const variants = turn.variants;
      if (!Array.isArray(variants) || variantIndex < 0 || variantIndex >= variants.length) {
        throw new Error('Variant not found');
      }
      const target = variants[variantIndex];
      const beforePoint = sequence === 0 ? null : this.store.checkpoint(id, sequence, 'before');
      const fallbackPoint = beforePoint ?? this.store.checkpoint(id, 0, 'after');
      const restoredSession = structuredClone(target.checkpoint?.session ?? fallbackPoint.session);
      restoredSession.id = id;
      restoredSession.name = current.name;
      restoredSession.revision = current.revision + 1;
      restoredSession.updatedAt = new Date().toISOString();
      if (sequence === 0) restoredSession.world.startingScenario = target.narrative;
      const restoredMemories = structuredClone(target.checkpoint?.memories ?? fallbackPoint.memories);
      const updatedTurn: Turn = {
        ...turn,
        narrative: target.narrative,
        update: target.update,
        createdAt: target.createdAt,
        tokensIn: target.tokensIn,
        tokensOut: target.tokensOut,
        ...(target.warnings?.length ? { warnings: [...target.warnings] } : { warnings: undefined }),
        ...(target.stateError ? { stateError: target.stateError } : { stateError: undefined }),
        variants,
        activeVariant: variantIndex,
      };
      this.store.replace(id, revision, { session: restoredSession, memories: restoredMemories }, sequence - 1, updatedTurn, undefined, beforePoint?.session);
      return { session: restoredSession, turn: updatedTurn };
    });
  }

  async editTurn(
    id: string,
    expectedRevision: number,
    sequence: number,
    patch: { userAction?: string; narrative?: string }
  ): Promise<{ session: SessionData; turn: Turn }> {
    return this.exclusive(id, async () => {
      const current = this.store.get(id);
      if (current.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const turn = this.store.turns(id).find(t => t.sequence === sequence);
      if (!turn) throw new Error('Turn not found');
      const updatedTurn: Turn = structuredClone(turn);
      const nextSession = structuredClone(current);
      if (typeof patch.userAction === 'string') {
        if (sequence === 0) throw new Error('Opening turn has no player message to edit');
        const trimmed = patch.userAction.trim();
        if (!trimmed) throw new Error('Player message cannot be empty');
        updatedTurn.userAction = trimmed;
      }
      if (typeof patch.narrative === 'string') {
        const trimmed = patch.narrative.trim();
        if (!trimmed) throw new Error('Narrator message cannot be empty');
        updatedTurn.narrative = trimmed;
        if (Array.isArray(updatedTurn.variants) && updatedTurn.variants.length) {
          const idx = typeof updatedTurn.activeVariant === 'number' ? updatedTurn.activeVariant : updatedTurn.variants.length - 1;
          if (updatedTurn.variants[idx]) updatedTurn.variants[idx].narrative = trimmed;
        }
        if (sequence === 0) {
          nextSession.world.startingScenario = trimmed;
        }
      }
      nextSession.revision = current.revision + 1;
      nextSession.updatedAt = new Date().toISOString();
      const valid = Session.parse(nextSession);
      this.store.updateTurn(valid, expectedRevision, updatedTurn);
      return { session: valid, turn: updatedTurn };
    });
  }

  async commitStreamedTurn(
    id: string,
    action: string,
    expectedRevision: number,
    rawNarrative: string,
    replyTokens: { in: number; out: number },
    onStage?: (stage: string) => void
  ): Promise<{ session: SessionData; turn: Turn; memory?: Memory; stateError?: string; reviewWarnings?: string[] }> {
    return this.exclusive(id, async () => {
      const before = this.store.get(id);
      if (before.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const turns = this.store.turns(id, before.summarizedThrough - 1);
      const memories = this.store.memories(id);
      const { text: cleanNarrative, proposedChanges } = extractProposedChanges(rawNarrative);
      const narrative = z.string().min(1).max(50000).parse(cleanNarrative || rawNarrative);
      try {
        onStage?.('update-framework');
        const result = await this.finalizeTurnWithNarrative(before, action, turns, memories, narrative, proposedChanges, replyTokens);
        const warnings = this.peekWarnings?.() ?? [];
        if (warnings.length) result.turn.warnings = [...warnings];
        this.store.commit(result.session, before.revision, result.turn, result.memory);
        return result;
      } catch (err: any) {
        // Keep the generated narrative turn even if Stage 2 state update fails, so the user never loses a reply!
        const now = new Date().toISOString();
        const fallbackSession = structuredClone(before);
        fallbackSession.pendingAction = '';
        fallbackSession.revision++;
        fallbackSession.updatedAt = now;
        const stateError = formatStateError(err);
        const warnings = this.peekWarnings?.() ?? [];
        const turn: Turn = {
          sequence: (turns.at(-1)?.sequence ?? 0) + 1,
          sceneId: before.scene.id,
          userAction: action,
          narrative,
          createdAt: now,
          update: null,
          tokensIn: replyTokens.in,
          tokensOut: replyTokens.out,
          stateError,
          ...(warnings.length ? { warnings: [...warnings] } : {}),
        };
        // Snowball guard: still summarize when Stage 2 fails, otherwise summarizedThrough never advances
        // and {{chatHistory}} grows every turn. Token limits are enforced per preset (contextWindow) in execute().
        let memory: Memory | undefined;
        const unsummarized = [...turns.filter(t => t.sequence > before.summarizedThrough), turn];
        if (unsummarized.length >= before.settings.recentTurns) {
          try {
            const overlap = before.settings.recentTurns <= 3 ? 0
              : Math.min(before.settings.summaryOverlap ?? 2, Math.max(0, unsummarized.length - 2));
            const toSummarize = overlap > 0 ? unsummarized.slice(0, unsummarized.length - overlap) : unsummarized;
            memory = await this.summarize(before, toSummarize, this.execute, fallbackSession, memories);
            fallbackSession.summarizedThrough = toSummarize.at(-1)!.sequence;
          } catch (summaryErr: any) {
            turn.warnings = [...(turn.warnings ?? []), `[summarize] ${summaryErr?.message ?? summaryErr}`];
          }
        }
        this.store.commit(fallbackSession, before.revision, turn, memory);
        return { session: fallbackSession, turn, stateError, ...(memory ? { memory } : {}) };
      }
    });
  }

  async retryStateUpdate(id: string, sequence: number, expectedRevision: number): Promise<{ session: SessionData; turn: Turn; memory?: Memory; reviewWarnings?: string[] }> {
    return this.exclusive(id, async () => {
      const current = this.store.get(id);
      if (current.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const allTurns = this.store.turns(id);
      const turn = allTurns.find(t => t.sequence === sequence);
      if (!turn || sequence === 0) throw new Error('Turn not found');
      const point = this.store.checkpoint(id, sequence, 'before');
      const before = point.session;
      before.revision = current.revision;
      const priorTurns = allTurns.filter(t => t.sequence < sequence && t.sequence >= before.summarizedThrough);
      const result = await this.finalizeTurnWithNarrative(
        before, turn.userAction, priorTurns, point.memories, turn.narrative, '',
        { in: turn.tokensIn, out: turn.tokensOut }
      );
      const keptStage1Warnings = (turn.warnings ?? []).filter(w => !w.startsWith('[update-framework]'));
      const freshStage2Warnings = this.peekWarnings?.() ?? [];
      const mergedWarnings = [...keptStage1Warnings, ...freshStage2Warnings];
      result.turn.warnings = mergedWarnings.length ? mergedWarnings : undefined;
      if (Array.isArray(turn.variants) && turn.variants.length) {
        const variants = structuredClone(turn.variants);
        const activeIdx = typeof turn.activeVariant === 'number' ? turn.activeVariant : variants.length - 1;
        const newMemories = [...point.memories, ...(result.memory ? [result.memory] : [])];
        if (variants[activeIdx]) {
          variants[activeIdx] = {
            ...variants[activeIdx],
            update: result.turn.update,
            tokensIn: result.turn.tokensIn,
            tokensOut: result.turn.tokensOut,
            warnings: mergedWarnings.length ? [...mergedWarnings] : undefined,
            stateError: undefined,
            checkpoint: { session: structuredClone(result.session), memories: structuredClone(newMemories) },
          };
        }
        result.turn.variants = variants;
        result.turn.activeVariant = activeIdx;
      }
      this.store.replace(id, expectedRevision, { session: result.session, memories: point.memories }, sequence - 1, result.turn, result.memory, before);
      return result;
    });
  }

  private async generateTurn(before: SessionData, action: string, turns: Turn[], memories: Memory[]) {
      const context = buildContext(before, turns, memories, action);
      const replyRes = await this.execute('generate-reply', context.variables, before.settings.maxPromptChars);
      const rawNarrative = z.string().min(1).max(50000).parse(replyRes.output);
      const { text: cleanNarrative, proposedChanges } = extractProposedChanges(rawNarrative);
      const narrative = z.string().min(1).max(50000).parse(cleanNarrative || rawNarrative);
      return this.finalizeTurnWithNarrative(before, action, turns, memories, narrative, proposedChanges, {
        in: replyRes.tokenUsage?.in ?? 0,
        out: replyRes.tokenUsage?.out ?? 0,
      });
  }

  private async finalizeTurnWithNarrative(
    before: SessionData,
    action: string,
    turns: Turn[],
    memories: Memory[],
    narrative: string,
    proposedChanges: string,
    initialTokens: { in: number; out: number }
  ) {
      const opts = this.opts();
      const context = buildContext(before, turns, memories, action);
      let tokensIn = initialTokens.in, tokensOut = initialTokens.out;
      const call: Executor = async (tool, variables) => {
        const result = await this.execute(tool, variables, before.settings.maxPromptChars);
        tokensIn += result.tokenUsage?.in ?? 0; tokensOut += result.tokenUsage?.out ?? 0;
        return result;
      };
      const updateContext = buildContext(before, turns, memories, action + '\n' + narrative);
      updateContext.variables.userAction = action;
      updateContext.variables.chatHistory = context.variables.chatHistory;
      const update = FrameworkUpdate.parse((await call('update-framework', {
        ...updateContext.variables,
        userAction: action,
        narrative,
        proposedChanges: proposedChanges || '(none)',
      })).output);
      const affected = new Set([...updateContext.selected.characters, ...update.characters.map(c => c.id), ...update.scene.characterIds]);
      const equipmentBefore = [before.player, ...before.characters.filter(c => affected.has(c.id))];
      const proposed = applyUpdate(before, update);

      if (opts.enableReconcileEquipment) {
        const equipmentAfter = [proposed.player, ...proposed.characters.filter(c => affected.has(c.id))];
        const equipment = (c: SessionData['player']) => ({ id: c.id, name: c.name, state: c.state, inventory: c.inventory, wardrobe: c.wardrobe });
        const reconciliation = EquipmentReconciliation.parse((await call('reconcile-equipment', {
          narrative, userAction: action, beforeCharacters: equipmentBefore.map(equipment), afterCharacters: equipmentAfter.map(equipment),
        })).output);
        const corrected = new Set<string>();
        for (const correction of reconciliation.corrections) {
          if (!equipmentBefore.some(c => c.id === correction.id) || corrected.has(correction.id)) throw new Error('Invalid equipment correction character');
          corrected.add(correction.id);
          let patch = update.characters.find(c => c.id === correction.id);
          if (!patch) { patch = { id: correction.id, stats: {}, state: {} }; update.characters.push(patch); }
          if (correction.inventory !== undefined) patch.inventory = correction.inventory;
          if (correction.wardrobe !== undefined) patch.wardrobe = correction.wardrobe;
        }
      }

      const nextSeq = (turns.at(-1)?.sequence ?? 0) + 1;
      const next = applyUpdate(before, update, nextSeq);
      let reviewWarnings: string[] | undefined;
      if (opts.reviewMode !== 'off') {
        const review = Review.parse((await call('review-turn', {
          ...updateContext.variables, narrative, update, beforeState: { scene: before.scene, characters: equipmentBefore },
          resultingState: { scene: next.scene, player: next.player, characters: next.characters.filter(c =>
            affected.has(c.id) || update.characters.some(p => p.id === c.id) || next.scene.characterIds.includes(c.id)),
            events: next.events.filter(e => e.status === 'pending' || e.status === 'active'), worldInfo: update.worldInfo },
        })).output);
        if (!review.accepted || review.issues.length) {
          if (opts.reviewMode === 'strict') {
            throw new Error(`Turn validation failed: ${review.issues.join('; ') || 'Review rejected the turn'}`);
          }
          reviewWarnings = review.issues.length ? review.issues : ['Review flagged potential inconsistency'];
        }
      }

      const turn: Turn = { sequence: (turns.at(-1)?.sequence ?? 0) + 1, sceneId: before.scene.id,
        userAction: action, narrative, update, createdAt: new Date().toISOString(), tokensIn, tokensOut };
      const unsummarized = [...turns.filter(t => t.sequence > before.summarizedThrough), turn];
      let memory: Memory | undefined;
      const shouldSummarizeScene = opts.summarizeOnSceneChange && next.scene.id !== before.scene.id;
      if (shouldSummarizeScene || unsummarized.length >= before.settings.recentTurns) {
        const rawOverlap = before.settings.summaryOverlap ?? 2;
        const effectiveOverlap = shouldSummarizeScene || before.settings.recentTurns <= 3
          ? 0
          : Math.min(rawOverlap, Math.max(0, unsummarized.length - 2));
        const toSummarize = effectiveOverlap > 0 ? unsummarized.slice(0, unsummarized.length - effectiveOverlap) : unsummarized;
        memory = await this.summarize(before, toSummarize, call, next, memories);
        next.summarizedThrough = toSummarize.at(-1)!.sequence;
      }
      turn.tokensIn = tokensIn; turn.tokensOut = tokensOut;
      next.pendingAction = '';
      next.revision++; next.updatedAt = turn.createdAt;
      return { session: next, turn, memory, context: context.selected, ...(reviewWarnings ? { reviewWarnings } : {}) };
  }

  private async summarize(session: SessionData, turns: Turn[], call = this.execute, after = session, priorMemories: Memory[] = []): Promise<Memory> {
    const transitions = turns.filter(t => t.update).map(t => ({ sequence: t.sequence, scene: t.update!.scene }));
    const involved = new Set(['player', ...session.scene.characterIds, ...after.scene.characterIds,
      ...turns.flatMap(t => [...(t.update?.scene.characterIds ?? []), ...(t.update?.characters.map(c => c.id) ?? [])])]);
    const visited = new Set([session.scene.locationId, after.scene.locationId, ...transitions.map(t => t.scene.locationId)]);
    const recentPrior = [...priorMemories]
      .sort((a, b) => a.fromTurn - b.fromTurn)
      .slice(-6)
      .map(m => `[Turns ${m.fromTurn}-${m.throughTurn}] ${m.summary}`);
    const warnBefore = (this.peekWarnings?.() ?? []).length;
    const summary = Summary.parse((await call('summarize-scene', {
      user: session.player.name, scene: { before: session.scene, after: after.scene, transitions,
        involvedCharacterIds: [...involved], visitedLocationIds: [...visited] },
      directory: { characters: [session.player, ...session.characters].map(c => ({ id: c.id, name: c.name })),
        locations: session.locations.map(l => ({ id: l.id, name: l.name })) },
      previousSummaries: recentPrior.length ? recentPrior.join('\n\n') : '(none yet)',
      chatHistory: turns.map(t => ({ userAction: t.userAction, narrative: t.narrative })),
    }, session.settings.maxPromptChars)).output);
    const sumWarnings = (this.peekWarnings?.() ?? []).slice(warnBefore);
    if (summary.characterIds.some(id => id !== 'player' && !session.characters.some(c => c.id === id)) ||
      summary.locationIds.some(id => !session.locations.some(l => l.id === id))) throw new Error('Summary references unknown entities');
    summary.characterIds = [...new Set([...summary.characterIds, ...involved])];
    summary.locationIds = [...new Set([...summary.locationIds, ...visited])];
    return { ...summary, id: randomUUID(), sceneId: session.scene.id,
      fromTurn: turns[0].sequence, throughTurn: turns.at(-1)!.sequence, createdAt: new Date().toISOString(),
      ...(sumWarnings.length ? { warnings: sumWarnings } : {}) };
  }

  async rerollMemory(id: string, memId: string): Promise<{ memory: Memory }> {
    return this.exclusive(id, async () => {
      const session = this.store.get(id);
      const allMemories = this.store.memories(id);
      const existing = allMemories.find(m => m.id === memId);
      if (!existing) throw new Error('Summary not found');
      const allTurns = this.store.turns(id, -1, false);
      const targetTurns = allTurns.filter(t => t.sequence >= existing.fromTurn && t.sequence <= existing.throughTurn);
      if (!targetTurns.length) throw new Error(`No turns found for summary range #${existing.fromTurn}-#${existing.throughTurn}`);
      const priorMemories = allMemories.filter(m => m.id !== memId && m.throughTurn < existing.fromTurn);
      const fresh = await this.summarize(session, targetTurns, this.execute, session, priorMemories);
      const updated: Memory = {
        ...fresh,
        id: existing.id,
        sceneId: existing.sceneId,
        fromTurn: existing.fromTurn,
        throughTurn: existing.throughTurn,
      };
      this.store.replaceMemory(id, updated);
      return { memory: updated };
    });
  }

  async endScene(id: string, expectedRevision: number) {
    return this.exclusive(id, async () => {
      const session = this.store.get(id);
      if (session.revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const turns = this.store.turns(id, session.summarizedThrough);
      if (!turns.length) throw new Error('No new turns to summarize');
      const memory = await this.summarize(session, turns, this.execute, session, this.store.memories(id));
      session.summarizedThrough = memory.throughTurn;
      session.scene.id = randomUUID(); session.revision++; session.updatedAt = new Date().toISOString();
      this.store.commit(session, expectedRevision, undefined, memory);
      return { session, memory };
    });
  }
}
