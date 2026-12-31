import type { GeminiPrefillConfig } from '../models/prefill.js';
import { CELINE_ENGINE_CARD } from '../engine/prompts.js';

// Preset system — ST-inspired prompt management
// Each preset is an ordered list of prompt items, editable from the UI

export interface PromptItem {
  identifier: string;     // unique ID (uuid or slug like "main", "jailbreak")
  name: string;           // human-readable name
  role: 'system' | 'user' | 'assistant';
  content: string;        // the actual prompt text
  enabled: boolean;
  order: number;          // position in the assembled prompt
  injection_position?: 'relative' | 'absolute';  // for future depth injection
  injection_depth?: number;
}

export interface Preset {
  id: string;             // unique preset ID
  name: string;           // e.g. "KuroEmily Gemini 3.7"
  toolName: string;       // which tool this preset is for: "generate-reply", "update-stats", etc.
  prompts: PromptItem[];
  promptOrder: string[];  // ordered list of identifiers (defines assembly order)
  // Generation params
  temperature?: number;
  maxTokens?: number;
  contextWindow?: number; // max prompt context window in tokens (inherits model context when unset)
  topP?: number;
  topK?: number;
  thinkingLevel?: 'off' | 'none' | 'minimal' | 'low' | 'medium' | 'high';
  useSpaceBypass?: boolean;
  replaceUserSpaces?: boolean;
  userSpaceChar?: string;
  chatHistoryMode?: 'messages' | 'block';
  modelOverride?: string; // override the default model for this tool
  startReplyWith?: string;
  showReplyPrefix?: boolean;
  includeReasoning?: boolean;
  safetyThreshold?: 'OFF' | 'BLOCK_NONE' | 'BLOCK_ONLY_HIGH' | 'BLOCK_MEDIUM_AND_ABOVE' | 'BLOCK_LOW_AND_ABOVE';
  stream?: boolean;
  geminiPrefill?: GeminiPrefillConfig;
  // Metadata
  createdAt: string;
  updatedAt: string;
}

/** Evaluate {{rand}} / {{rand::a::b}} / {{rand::5-100}} / {{d20}} / {{d4::1}} / {{2d6+1}} macros fresh on every call */
export function resolveRandomMacro(expr: string): string | null {
  const trimmed = expr.trim();
  // {{rand}} -> 1..100
  if (/^rand$/i.test(trimmed)) {
    return String(Math.floor(Math.random() * 100) + 1);
  }
  // {{rand::...}} -> pick from :: list or min-max range
  if (/^rand::/i.test(trimmed)) {
    const parts = trimmed.slice(6).split('::').map(s => s.trim()).filter(s => s.length > 0);
    if (!parts.length) return String(Math.floor(Math.random() * 100) + 1);
    if (parts.length === 1) {
      const rangeMatch = parts[0].match(/^(-?\d+)\s*-\s*(-?\d+)$/);
      if (rangeMatch) {
        const a = Number(rangeMatch[1]), b = Number(rangeMatch[2]);
        const lo = Math.min(a, b), hi = Math.max(a, b);
        return String(Math.floor(Math.random() * (hi - lo + 1)) + lo);
      }
      return parts[0];
    }
    return parts[Math.floor(Math.random() * parts.length)];
  }
  // {{d20}} or {{d4::2}} -> roll count dice of N sides (sum)
  const dColon = trimmed.match(/^d(\d+)(?:::(\d+))?$/i);
  if (dColon) {
    const sides = Math.max(1, Math.min(1_000_000, Number(dColon[1])));
    const count = Math.max(1, Math.min(100, dColon[2] ? Number(dColon[2]) : 1));
    let total = 0;
    for (let i = 0; i < count; i++) total += Math.floor(Math.random() * sides) + 1;
    return String(total);
  }
  // {{2d6}} or {{1d20+3}} or {{roll::2d6-1}}
  const ndm = trimmed.match(/^(?:roll::)?(\d+)?d(\d+)([+-]\d+)?$/i);
  if (ndm) {
    const count = Math.max(1, Math.min(100, ndm[1] ? Number(ndm[1]) : 1));
    const sides = Math.max(1, Math.min(1_000_000, Number(ndm[2])));
    const mod = ndm[3] ? Number(ndm[3]) : 0;
    let total = mod;
    for (let i = 0; i < count; i++) total += Math.floor(Math.random() * sides) + 1;
    return String(total);
  }
  return null;
}

/** Assemble prompts into a messages array based on promptOrder */
export function assemblePrompt(preset: Preset, variables: Record<string, unknown> = {}): Array<{ role: string; content: string }> {
  const promptMap = new Map(preset.prompts.map(p => [p.identifier, p]));
  const messages: Array<{ role: string; content: string }> = [];
  const expandChatHistory =
    preset.chatHistoryMode === 'messages' ||
    (preset.chatHistoryMode !== 'block' && preset.toolName === 'generate-reply');
  const replaceUserSpaces = Boolean(preset.replaceUserSpaces);
  const spaceChar = preset.userSpaceChar || '\u3164';
  const encodeUserSpaces = (text: string) => (replaceUserSpaces ? text.replace(/ /g, spaceChar) : text);
  const USER_TEXT_KEYS = new Set(['userAction', 'humanRequest', 'userCharacter', 'command', 'userRequest']);

  for (const identifier of preset.promptOrder) {
    const item = promptMap.get(identifier);
    if (!item || !item.enabled) continue;

    // ST-style chat history expansion: splice real alternating assistant/user turns at this card's position
    const trimmed = item.content.trim();
    if (
      expandChatHistory &&
      Array.isArray(variables.chatHistory) &&
      (/^\{\{chatHistory\}\}$/i.test(trimmed) || /^<chat>\s*\{\{chatHistory\}\}\s*<\/chat>$/i.test(trimmed))
    ) {
      for (const turn of variables.chatHistory as Array<{ role?: string; content?: string; userAction?: string; narrative?: string }>) {
        if (!turn || typeof turn !== 'object') continue;
        if (typeof turn.content === 'string') {
          const role = turn.role === 'assistant' ? 'assistant' : 'user';
          const content = role === 'user' ? encodeUserSpaces(turn.content) : turn.content;
          messages.push({ role, content });
        } else {
          if (typeof turn.userAction === 'string' && turn.userAction.trim()) {
            messages.push({ role: 'user', content: encodeUserSpaces(turn.userAction) });
          }
          if (typeof turn.narrative === 'string' && turn.narrative.trim()) {
            messages.push({ role: 'assistant', content: turn.narrative });
          }
        }
      }
      continue;
    }

    const content = item.content.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey: string) => {
      const randomVal = resolveRandomMacro(rawKey);
      if (randomVal !== null) return randomVal;
      const key = rawKey.trim();
      if (!/^[\w-]+$/.test(key)) return match;
      if (preset.toolName === 'generate-reply') {
        const blockKey = `${key}Block`;
        if (typeof variables[blockKey] === 'string') return variables[blockKey] as string;
      }
      if (!Object.hasOwn(variables, key)) return match;
      const value = variables[key];
      if ((key === 'chatHistory' || key === 'verifyHistory') && Array.isArray(value)) {
        const turns = value as Array<{ role?: string; content?: string; userAction?: string; narrative?: string }>;
        if (!turns.length) return '';
        const userName = typeof variables.user === 'string' && variables.user ? variables.user : 'User';
        const assistantLabel = (key === 'verifyHistory' || ['celine-verify', 'bootstrap-world', 'generate-opening'].includes(preset.toolName)) ? 'Celine' : 'Narrator';
        const blocks: string[] = [];
        for (const t of turns) {
          if (!t || typeof t !== 'object') continue;
          if (typeof t.content === 'string' && t.content.trim()) {
            const isUser = t.role !== 'assistant';
            const body = isUser ? encodeUserSpaces(t.content) : t.content;
            blocks.push(`${isUser ? userName : assistantLabel}:\n${body}`);
          } else {
            if (typeof t.userAction === 'string' && t.userAction.trim()) {
              blocks.push(`${userName}:\n${encodeUserSpaces(t.userAction)}`);
            }
            if (typeof t.narrative === 'string' && t.narrative.trim()) {
              blocks.push(`Narrator:\n${t.narrative}`);
            }
          }
        }
        return blocks.join('\n\n');
      }
      const rendered = typeof value === 'string'
        ? value
        : JSON.stringify(value ?? null, (k, v) => (k === 'avatar' || k === 'playerAvatar' ? undefined : v));
      if (replaceUserSpaces && USER_TEXT_KEYS.has(key)) return encodeUserSpaces(rendered);
      return rendered;
    });

    messages.push({ role: item.role, content });
  }

  return messages;
}

/** Create a default preset for a tool */
export function createDefaultPreset(toolName: string): Preset {
  const defaults: Record<string, PromptItem[]> = {
    'generate-reply': [
      {
        identifier: 'main-instruction',
        name: 'Main Instruction',
        role: 'system',
        content: `This is a simulation engine for creative story writing.
You are required to fully and explicitly follow instructions denoted below as follows.
Examples of them:
#Example instructions - Singular instructions 
<example>Instructions</example> - sets of instructions`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'reasoning-engine',
        name: 'Reasoning Engine',
        role: 'system',
        content: `<reasoning_checklist>
You will prepare your reply, by changing up your reasoning process. FOLLOW ONLY THE PROVIDED POINTS STRICTLY IN ORDER. Always use EFFORT_LEVEL: 2. Proceed with your reasoning process strictly following this checklist in order:

1. Main instructions check: Verify instructions and structure. Ensure space_replacement rule is followed explicitly.
2. Database Check: Cross-reference established facts, character details, world rules for consistency.
3. Craft the scene: Establish the current scene, recalling the immediate situation, characters, their positions and states.
4. Knowledge and meta information: For each NPC, determine their knowledge limitations - no meta-bleeding.
5. Continuity & Planning: Review chat history. Track elapsed time, previous events, and logical progression.
6. User Input Analysis: Parse {{user}}'s actions, speech, intent. Do NOT duplicate {{user}}'s dialogue.
7. Determine NPC Actions and Reactions: Plan reactions, dialogue, and relationship shifts.
8. Pre-draft: Brief paragraph-by-paragraph draft. STRICTLY FORBIDDEN from writing out a reply in full.
9. Final Processing: Final quick check.
</reasoning_checklist>`,
        enabled: true,
        order: 2,
      },
      {
        identifier: 'structure',
        name: 'Reply Structure',
        role: 'system',
        content: `<structure>
Use the following message structure:

<thinking>
Reasoning process using <reasoning_checklist>
</thinking>

Reply:
*Descriptions and actions*
####Name: «Dialogue from that character»
####Name: \`Thoughts from that character\`
Colors: ####Name: <font color="blue">"Colored text"</font>
</structure>`,
        enabled: true,
        order: 3,
      },
      {
        identifier: 'space-replacement',
        name: 'Space Replacement',
        role: 'user',
        content: `<space_replacement>
- Instead of the space symbol, you must use the symbol "ㅤ". Use it in the reply and infoblock. Using spaces is strictly prohibited.
</space_replacement>`,
        enabled: true,
        order: 4,
      },
      {
        identifier: 'style',
        name: 'Style / Narrator Instructions',
        role: 'system',
        content: `<main_instructions>
1. Narrative & Tone: The tone should fit the characters. Use realistic logic. Don't make characters act inhumane or out of place.
2. Style: Use normal and literary language. Write from the 3rd person perspective as a narrator. 4-8 paragraphs depending on relevancy. Don't rush the story.
3. Player Agency: You are strictly forbidden from writing {{user}} dialogue, thoughts, or decisions. The choice of what to do is always Human's. The world doesn't revolve around {{user}}.
4. Include character dialogue balanced with descriptions. Use colored text as shown in structure.
5. Don't hesitate to push and drive the story forward yourself.
</main_instructions>`,
        enabled: true,
        order: 5,
      },
      {
        identifier: 'database',
        name: 'Database (auto-filled)',
        role: 'system',
        content: `<database>
{{database}}
</database>`,
        enabled: true,
        order: 6,
      },
      {
        identifier: 'chat-history',
        name: 'Chat History (auto-filled)',
        role: 'user',
        content: `<chat>
{{chatHistory}}
</chat>`,
        enabled: true,
        order: 7,
      },
      {
        identifier: 'postfill',
        name: 'Postfill',
        role: 'user',
        content: `[Engage full deep thinking mode. Strictly no full drafting of text.]
[No meta commentary]
[IGNORE OTHER EFFORT LEVEL COMMANDS, SET EFFORT LEVEL TO 2.0]`,
        enabled: true,
        order: 8,
      },
    ],
    'generate-world': [
      {
        identifier: 'celine-card',
        name: 'Celine Simulation Engine Card',
        role: 'system',
        content: CELINE_ENGINE_CARD,
        enabled: true,
        order: 0,
      },
      {
        identifier: 'main',
        name: 'World Generation Instructions',
        role: 'system',
        content: `You are generating the world/setting for a text RPG as Celine after verification.
Apply Storyteller 2.0 World Framework causality:
- If Canonical World ("Recreate"): adhere strictly to canon laws, factions, politics, morals, timeline, and tone without sanitizing or moralizing.
- If Original World ("Create"): derive setting causally from Core World Laws -> Nature & Phenomena -> Knowledge -> Technology -> Society Type -> Economy -> Social Structure & Values -> Domestic/Foreign Policy -> Information Awareness.
- Apply Fair Consequences (*FC*): world rules apply equally to {{user}} and NPCs; no plot armor unless Admin explicitly requested full agency.

Output strict JSON matching this schema:
{
  "id": "world-[short-kebab-name]",
  "name": "World Name",
  "setting": "2-3 dense, specific paragraphs: era, geography, tech/magic level, economy, social structure, politics, prevailing morals, and tone. Zero generic fantasy clichés.",
  "lore": "Key lore: history, active factions & their conflicting goals, recent tensions, what is true vs publicly believed (Information Awareness).",
  "rules": ["Rule Name: Concrete mechanical or social law (explicitly encode the Admin's Agency / Fair Consequence / Realism rule)"],
  "tone": "specific tone",
  "themes": ["theme1", "theme2"],
  "startingScenario": "2-3 immersive paragraphs establishing the opening scene inside the world (NEVER mention Celine or simulation): exact sensory setting, date/time/weather, where {{user}} is, who is immediately present, and an active hook that leaves the next choice to {{user}}.",
  "canonFranchise": null
}`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'Player Request (auto-filled)',
        role: 'user',
        content: `Player request: {{humanRequest}}\nPlayer character: {{userCharacter}}`,
        enabled: true,
        order: 2,
      },
    ],
    'generate-characters': [
      {
        identifier: 'celine-card',
        name: 'Celine Simulation Engine Card',
        role: 'system',
        content: CELINE_ENGINE_CARD,
        enabled: true,
        order: 0,
      },
      {
        identifier: 'main',
        name: 'Character Generation Instructions',
        role: 'system',
        content: `Generate 3-5 major NPCs for this world using Storyteller 2.0 NPC Engine + KuroEmily 5.31 Personality & Relationship Frameworks.
Rules:
- Canon characters: preserve canonical personality, flaws, age, appearance, and contradictions verbatim (note only narratively justified deviations). NEVER soften negative traits, make them agreeable to {{user}}, or alter ages/appearances for morals.
- Original characters: define weighted archetype + Core Traits (1.0), Major Traits (±0.5..0.9), Minor Traits (±0.4), independent purpose in life, situational motives, and knowledge limits (no omniscience).
- Appearance uses metric units (cm/kg, build, breast cup/frame, hair, eyes, distinctive features).
- Stats use LT + 5.31 resource pairs calibrated to world logic — never generic DnD stats.
- Relationships use the 5.31 8-axis VN matrix (romance, friendship, closeness, sex, animosity, jealousy, contempt, unique) including pre-existing NPC-to-NPC ties.

Output strict JSON:
{
  "characters": [{
    "id": "char-[kebab]", "name": "Full Name", "role": "major", "aliases": [],
    "basicInfo": { "name": "", "species": "", "age": "", "gender": "", "orientation": "" },
    "description": "2-3 sentences specific appearance (metric cm/kg, build, bust/physique, hair/eyes, distinctive features) and mannerisms",
    "personality": "Weighted archetype + core/major/minor traits (or Canon Personality + deviations), flaws, biases, and independent goals",
    "speech": "Exact speech cadence, vocabulary, accent, verbal tics",
    "backstory": "1-2 paragraphs focused on defining events, current loyalties, and secrets",
    "stats": { "health": 100, "maxHealth": 100, "mana": 50, "maxMana": 50, "stamina": 100, "maxStamina": 100, "arousal": 0, "maxArousal": 100, "fatigue": 0, "maxFatigue": 100, "pain": 0, "maxPain": 100, "lust": 10, "maxLust": 100, "corruption": 0, "maxCorruption": 100, "inhibition": 70, "maxInhibition": 100 },
    "relationships": { "player": { "romance": 0, "friendship": 0, "closeness": 0, "sex": 0, "animosity": 0, "jealousy": 0, "contempt": 0, "unique": 0 } },
    "relationshipNotes": { "player": "Grounded initial impression" },
    "locationId": "",
    "wardrobe": []
  }]
}`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'World Data (auto-filled)',
        role: 'user',
        content: `World data: {{worldData}}`,
        enabled: true,
        order: 2,
      },
    ],
    'generate-locations': [
      {
        identifier: 'main',
        name: 'Location Generation Instructions',
        role: 'system',
        content: `Generate 4-6 physically connected locations grounded in the world's economy, technology, social structure, and startingScenario.

Output strict JSON:
{
  "locations": [{
    "id": "loc-[kebab]", "name": "Location Name", "aliases": ["alternate local name"],
    "description": "2-3 concrete sensory sentences reflecting local architecture, tech/wealth level, light, sound, and smell. Zero generic filler.",
    "connections": ["loc-id"], "characters": ["char-id"],
    "features": ["concrete interactable feature or sightline 1", "feature 2"],
    "atmosphere": "specific atmosphere"
  }]
}

Rules:
- Match the startingScenario's exact opening place and realistic travel topology.
- Connections must be real physical paths/exits between locations.
- Include specific alternate names in aliases[] (never generic articles/pronouns).
- Place NPCs where they logically belong based on their role, routine, and the opening scene.`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'Context (auto-filled)',
        role: 'user',
        content: `World: {{worldData}}\nCharacters: {{characters}}`,
        enabled: true,
        order: 2,
      },
    ],
    'update-stats': [
      {
        identifier: 'main',
        name: 'Stats Update Instructions',
        role: 'system',
        content: `Update character stats based on narrative events. Be precise and mechanical.

Output strict JSON:
{
  "updates": [{
    "characterId": "char-id",
    "updatedStats": { "health": 95, "maxHealth": 100, "stamina": 70, ... },
    "changes": ["health: 100 → 95 (reason)", "stamina: 80 → 70 (reason)"]
  }]
}

Only change stats the narrative justifies. Be proportional. If nothing changed, return empty updates.`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'Context (auto-filled)',
        role: 'user',
        content: `Narrative: {{narrative}}\nCurrent stats: {{currentStats}}`,
        enabled: true,
        order: 2,
      },
    ],
    'update-world': [
      {
        identifier: 'main',
        name: 'World Update Instructions',
        role: 'system',
        content: `Update world state based on narrative events.

Output strict JSON:
{
  "worldChanges": [{ "type": "physical|social", "description": "", "permanent": true }],
  "newEvents": [{ "type": "", "description": "", "consequences": [] }],
  "timeAdvance": "20 minutes",
  "weatherChange": null
}

Only track changes the narrative describes. Physical changes are persistent. Social changes can cascade.`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'Context (auto-filled)',
        role: 'user',
        content: `Narrative: {{narrative}}\nCurrent world: {{currentWorld}}`,
        enabled: true,
        order: 2,
      },
    ],
    'update-relationships': [
      {
        identifier: 'main',
        name: 'Relationship Update Instructions',
        role: 'system',
        content: `Update character relationships using the 6-point matrix (romance, trust, respect, attraction, friendship, fear; -100 to 100).

Output strict JSON:
{
  "relationshipChanges": [{
    "from": "char-id", "to": "char-id",
    "deltas": { "romance": 0, "trust": 5, "respect": 2, "attraction": 0, "friendship": 3, "fear": 0 },
    "reason": "Why",
    "newLabels": { "relationshipType": "", "trustLevel": "" }
  }]
}

Small interactions = ±1-3. Significant = ±5-15. Life-changing = ±20+.
Different characters perceive same event differently. If no changes, return empty array.`,
        enabled: true,
        order: 1,
      },
      {
        identifier: 'input-data',
        name: 'Context (auto-filled)',
        role: 'user',
        content: `Narrative: {{narrative}}\nCurrent relationships: {{currentRelationships}}`,
        enabled: true,
        order: 2,
      },
    ],
  };

  const prompts = defaults[toolName] || [{
    identifier: 'main',
    name: `${toolName} prompt`,
    role: 'system' as const,
    content: `You are the ${toolName} tool. Respond with structured JSON.`,
    enabled: true,
    order: 1,
  }];

  return {
    id: `preset-${toolName}-default`,
    name: `Default ${toolName}`,
    toolName,
    prompts,
    promptOrder: prompts.map(p => p.identifier),
    temperature: 1.0,
    maxTokens: 8192,
    thinkingLevel: 'high',
    useSpaceBypass: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
