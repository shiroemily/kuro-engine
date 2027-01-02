import type { SessionData, Turn, Memory } from './schema.js';
import {
  loadVariableFormatConfig,
  filterContextWardrobe,
  formatUserStats,
  formatCharState,
  formatCharStats,
  formatUserRelationships,
  formatCharRelationships,
  formatAllRelationships,
  formatCharProfiles,
  formatScene,
  formatWorldState,
  formatWorldInfo,
  formatSummaries,
  formatEvents,
  formatLocations,
  formatReferences,
  formatNpcDirectory,
  formatChatHistoryBlock,
  type VariableFormatConfig,
} from './formatters.js';

function words(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu) ?? []);
}

const commonNameWords = new Set(['the','and','of','a','an','in','at','to','from','de','van','von']);
function phraseMatches(text: string, phrase: string): boolean {
  const normalize = (value: string) => ' ' + (value.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? []).join(' ') + ' ';
  return phrase.trim().length > 0 && normalize(text).includes(normalize(phrase));
}

export function entityMentioned(entity: { id: string; name: string; aliases?: string[] }, text: string,
  peers: Array<{ id: string; name: string }>): boolean {
  if (phraseMatches(text, entity.id) || phraseMatches(text, entity.name) || entity.aliases?.some(alias => phraseMatches(text, alias))) return true;
  return [...words(entity.name)].some(word => !commonNameWords.has(word) && phraseMatches(text, word) &&
    peers.filter(peer => words(peer.name).has(word)).length === 1);
}

export function buildContext(session: SessionData, turns: Turn[], memories: Memory[], action: string, formatConfig?: VariableFormatConfig) {
  // Never discard unsummarized turns. Retain the last exchange across a scene boundary.
  const recent = turns.filter(t => t.sequence > session.summarizedThrough || t === turns.at(-1) ||
    (t.sequence === 0 && session.summarizedThrough === 0));
  const queryText = action + ' ' + recent.slice(-2).map(t => t.userAction + ' ' + t.narrative).join(' ');
  const query = words(queryText);
  const mentioned = (name: string) => [...words(name)].some(word => query.has(word));
  const present = new Set(session.scene.characterIds);
  const mentionedLocations = new Set(session.locations.filter(l => phraseMatches(action,l.id) || phraseMatches(action,l.name) || l.aliases.some(alias => phraseMatches(action,alias))).map(l=>l.id));
  const characters = session.characters.filter(c => present.has(c.id) || (c.locationId !== null && mentionedLocations.has(c.locationId)) || entityMentioned(c,queryText,session.characters));
  if (characters.length > session.settings.maxCharacters) throw new Error('Too many relevant characters for the context limit; increase maxCharacters');
  const selectedIds = new Set(characters.map(c => c.id));
  const rankedMemories = memories.map(m => ({ m, score:
    m.characterIds.filter(id => selectedIds.has(id)).length * 4 +
    (m.locationIds.includes(session.scene.locationId) ? 2 : 0) +
    m.keywords.filter(mentioned).length,
  })).sort((a, b) => b.score - a.score || b.m.throughTurn - a.m.throughTurn);
  const latest = [...memories].sort((a, b) => b.throughTurn - a.throughTurn)[0];
  const summaries = [...(latest ? [latest] : []), ...rankedMemories.filter(entry => entry.score > 0 && entry.m.id !== latest?.id).map(entry => entry.m)]
    .slice(0, session.settings.maxSummaries)
    .sort((a, b) => a.fromTurn - b.fromTurn || a.throughTurn - b.throughTurn);
  // Lore keys are complete phrases, including short names; memory ranking above
  // deliberately uses looser word overlap instead. Ignore empty/punctuation keys.
  const worldInfo = session.worldInfo.filter(entry => entry.always || entry.keywords.some(keyword =>
    /[\p{L}\p{N}]/u.test(keyword) && phraseMatches(queryText, keyword)))
    .sort((a, b) => Number(b.always) - Number(a.always)).slice(0, session.settings.maxWorldInfo);
  const latestTurnSeq = turns.at(-1)?.sequence ?? 0;
  const relevantEvents = session.events.filter(event =>
    event.status === 'active' ||
    (event.status === 'pending' && (event.conditions.length === 0 || event.conditions.some(c => selectedIds.has(c.characterId)))) ||
    (event.status === 'completed' && typeof event.completedTurn === 'number' && latestTurnSeq >= event.completedTurn && latestTurnSeq - event.completedTurn < 2)
  );
  const eligibleEvents = relevantEvents.filter(event => event.status === 'pending' && event.conditions.every(condition => {
    const character = session.characters.find(c => c.id === condition.characterId);
    return (character?.relationships[condition.targetId]?.[condition.axis] ?? 0) >= condition.atLeast;
  }));
  const sceneLocation = session.locations.find(l => l.id === session.scene.locationId);
  const stripUiMedia = <T extends Record<string, unknown>>(actor: T): Omit<T, 'avatar'> => {
    const { avatar: _avatar, ...rest } = actor;
    return rest;
  };
  const cleanPlayerState = { ...(session.player.state || {}) };
  delete (cleanPlayerState as Record<string, unknown>).knowledge;
  const cleanPlayer = {
    ...stripUiMedia(session.player),
    state: cleanPlayerState,
    wardrobe: filterContextWardrobe(session.player.wardrobe, sceneLocation),
  };
  const cleanCharacters = characters.map(stripUiMedia);
  const profile = ({ stats, state, relationships, inventory, wardrobe, conditions, avatar: _avatar, ...definition }: SessionData['player']) => definition;
  const referencedIds = new Set([session.player, ...characters].flatMap(c => [...Object.keys(c.relationships), ...Object.keys(c.relationshipNotes), ...Object.keys(c.relationshipScores)]));
  const framework = { scene: session.scene, statConfig: session.statConfig, player: cleanPlayer, events: relevantEvents, eligibleEvents,
    references: session.references.filter(r => referencedIds.has(r.id) || mentioned(r.name)),
    characters: characters.map(c => ({ id: c.id, name: c.name, stats: c.stats, skills: c.skills, likes: c.likes, dislikes: c.dislikes, state: c.state, relationships: c.relationships, inventory: c.inventory, wardrobe: filterContextWardrobe(c.wardrobe, sceneLocation), conditions: c.conditions })) };
  const history = recent.flatMap(turn => [
    ...(turn.userAction ? [{ role: 'user', content: turn.userAction }] : []),
    ...(turn.narrative ? [{ role: 'assistant', content: turn.narrative }] : []),
  ]);
  if (action.trim()) history.push({ role: 'user', content: action });

  const fmtCfg = formatConfig ?? loadVariableFormatConfig();
  const inSceneCharacters = session.characters.filter(c => present.has(c.id));
  const userStats = formatUserStats(session.player, fmtCfg, session.statConfig, sceneLocation);
  const charState = formatCharState(inSceneCharacters, fmtCfg, session.statConfig, sceneLocation);
  const charStats = formatCharStats(session.characters, fmtCfg, session);
  const userRelationships = formatUserRelationships(session, fmtCfg);
  const charRelationships = formatCharRelationships(session, characters, fmtCfg);
  const formattedRelationships = formatAllRelationships(session, characters, fmtCfg);
  const charProfiles = formatCharProfiles(characters, fmtCfg);
  const sceneBlock = formatScene(session, characters, fmtCfg);
  const worldStateBlock = formatWorldState(session.world, fmtCfg);
  const worldInfoBlock = formatWorldInfo(worldInfo, fmtCfg);
  const summaryBlock = formatSummaries(summaries, fmtCfg);
  const eventsBlock = formatEvents(relevantEvents, fmtCfg);
  const locationsBlock = formatLocations(session, fmtCfg);
  const referencesBlock = formatReferences(session, fmtCfg);
  const npcDirectoryBlock = formatNpcDirectory(session, fmtCfg);
  const chatHistoryBlock = formatChatHistoryBlock(history, session.player.name, fmtCfg);
  const verifyHistory = Array.isArray(session.verifyHistory) ? session.verifyHistory : [];
  const verifyHistoryBlock = verifyHistory.length
    ? verifyHistory.map(t => `${t.role === 'assistant' ? 'Celine' : session.player.name}:\n${t.content}`).join('\n\n')
    : '';

  const variables = {
    user: session.player.name,
    char: 'Narrator',
    persona: session.persona,
    scenario: session.premise,
    verifyHistory,
    verifyHistoryBlock,
    userAction: action,
    // Clean, separated, formatted blocks (XML by default, configurable in Variables tab)
    userStats,
    userstats: userStats,
    charState,
    charstate: charState,
    charStats,
    charstats: charStats,
    userRelationships,
    charRelationships,
    currentRelationships: formattedRelationships,
    charProfiles,
    npcDirectory: npcDirectoryBlock,
    scene: sceneBlock,
    locations: locationsBlock,
    references: referencesBlock,
    location: sceneLocation,
    events: eventsBlock,
    directorNotes: session.directorNotes || '',
    worldState: session.world,
    worldStateBlock,
    worldInfo,
    worldInfoBlock,
    summary: summaries,
    summaryBlock,
    chatHistory: history,
    chatHistoryBlock,
    // Legacy & internal pipeline structured variables (kept for update-framework / review-turn / backward compat)
    characters: cleanCharacters,
    currentStats: framework.characters,
    currentWorld: session.world,
    framework,
    database: { world: session.world, player: profile(session.player), location: sceneLocation,
      characters: characters.map(profile), worldInfo, summaries, framework },
    // A compact directory lets the updater identify arrivals without loading every biography.
    directory: { references: session.references, characters: session.characters.map(c => ({ id: c.id, name: c.name, locationId: c.locationId })),
      locations: session.locations.map(l => ({ id: l.id, name: l.name, connections: l.connections })) },
  };
  return { variables, selected: { characters: [...selectedIds], memories: summaries.map(m => m.id), worldInfo: worldInfo.map(w => w.id) } };
}
