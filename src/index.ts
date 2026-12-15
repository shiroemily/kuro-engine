// KuroEngine — MCP Server entrypoint

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

import { loadConfig } from './config/loader.js';
import { ModelCaller } from './models/caller.js';
import { GameDatabase } from './db/database.js';
import { PipelineRunner } from './pipeline/runner.js';
import { getPipeline } from './pipeline/definitions.js';
import type { ToolResult, KuroEngineConfig } from './types/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- Boot ---

const config = loadConfig();
const modelCaller = new ModelCaller(config);
const db = new GameDatabase();
await db.init();

const server = new McpServer({
  name: 'kuro-engine',
  version: '0.1.0',
});

// --- Helper: load prompt template ---

function loadPrompt(promptFile: string): string {
  const path = resolve(__dirname, '../prompts', promptFile);
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf8');
}

// --- Helper: execute a tool that requires a model ---

async function executeModelTool(
  toolName: string,
  input: Record<string, any>,
  promptFile: string | undefined,
): Promise<ToolResult> {
  const modelName = modelCaller.resolveToolModel(toolName);
  const promptTemplate = promptFile ? loadPrompt(promptFile) : '';

  // Build messages: system prompt + user message with input context
  const systemMsg = promptTemplate || `You are the "${toolName}" tool in a text RPG engine. Respond with structured JSON.`;
  const userMsg = JSON.stringify(input, null, 2);

  const { content, tokensIn, tokensOut } = await modelCaller.call(modelName, [
    { role: 'system', content: systemMsg },
    { role: 'user', content: userMsg },
  ], { responseFormat: 'json' });

  // Try to parse as JSON
  let output: any = content;
  try {
    output = JSON.parse(content);
  } catch {
    // Not JSON, return raw
  }

  // Calculate cost
  const modelConfig = config.models[modelName];
  const costIn = tokensIn * (modelConfig ? 0.001 : 0);  // placeholder, use real costs
  const costOut = tokensOut * (modelConfig ? 0.001 : 0);

  return {
    output,
    modelUsed: modelName,
    tokenUsage: { in: tokensIn, out: tokensOut, cost: costIn + costOut },
  };
}

// --- Tool: startup_pipeline ---

server.tool(
  'startup_pipeline',
  'Run the full startup pipeline: generate world → characters → locations',
  {
    humanRequest: z.string().describe('The player request / game premise'),
    userCharacter: z.string().optional().describe('Player character description or name'),
  },
  async ({ humanRequest, userCharacter }) => {
    const pipeline = getPipeline('startup', config);
    const runner = new PipelineRunner(async (toolName, input) => {
      return executeModelTool(toolName, input, undefined);
    });

    const result = await runner.run(pipeline, { humanRequest, userCharacter: userCharacter ?? '' });

    // Persist generated world state to DB
    if (result.finalContext['generate-world']) {
      const world = result.finalContext['generate-world'];
      db.run(
        `INSERT OR REPLACE INTO worlds (id, name, setting, lore, rules, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`,
        [world.id ?? 'default', world.name ?? 'Untitled World', world.setting ?? '', world.lore ?? '', JSON.stringify(world.rules ?? [])]
      );
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// --- Tool: reply_pipeline ---

server.tool(
  'reply_pipeline',
  'Run the reply pipeline: generate narrative → update stats/world/relationships',
  {
    userAction: z.string().describe('What the player does/says'),
    worldState: z.string().optional().describe('Current world state JSON'),
    characters: z.string().optional().describe('Current characters JSON'),
    currentStats: z.string().optional().describe('Current stats JSON'),
    currentWorld: z.string().optional().describe('Current world JSON'),
    currentRelationships: z.string().optional().describe('Current relationships JSON'),
  },
  async (input) => {
    const pipeline = getPipeline('reply', config);
    const runner = new PipelineRunner(async (toolName, toolInput) => {
      return executeModelTool(toolName, toolInput, undefined);
    });

    const result = await runner.run(pipeline, input);

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// --- Individual tools ---

server.tool(
  'generate_world',
  'Generate a new world with setting, lore, and rules',
  { humanRequest: z.string(), userCharacter: z.string().optional() },
  async (input) => {
    const result = await executeModelTool('generate-world', input, 'generate-world.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'generate_characters',
  'Generate major NPCs for the world',
  { humanRequest: z.string().optional(), worldData: z.string() },
  async (input) => {
    const result = await executeModelTool('generate-characters', input, 'generate-characters.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'generate_locations',
  'Generate connected locations for the world',
  { worldData: z.string(), characters: z.string().optional() },
  async (input) => {
    const result = await executeModelTool('generate-locations', input, 'generate-locations.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'generate_reply',
  'Generate a narrative reply to player action',
  { userAction: z.string(), worldState: z.string().optional(), characters: z.string().optional() },
  async (input) => {
    const result = await executeModelTool('generate-reply', input, 'generate-reply.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'update_stats',
  'Recalculate character stats based on narrative events',
  { narrative: z.string(), currentStats: z.string() },
  async (input) => {
    const result = await executeModelTool('update-stats', input, 'update-stats.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'update_world',
  'Update world state based on narrative events',
  { narrative: z.string(), currentWorld: z.string() },
  async (input) => {
    const result = await executeModelTool('update-world', input, 'update-world.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  'update_relationships',
  'Update character relationships based on narrative events',
  { narrative: z.string(), currentRelationships: z.string() },
  async (input) => {
    const result = await executeModelTool('update-relationships', input, 'update-relationships.md');
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
  }
);

// --- Pure tools (no model) ---

server.tool(
  'roll_dice',
  'Roll dice (d20, d100, or custom NdS)',
  { notation: z.string().describe('Dice notation like "1d20", "2d6", "1d100"') },
  async ({ notation }) => {
    const match = notation.match(/^(\d+)d(\d+)$/i);
    if (!match) return { content: [{ type: 'text' as const, text: 'Invalid notation. Use NdS format like 1d20, 2d6' }] };

    const count = parseInt(match[1]);
    const sides = parseInt(match[2]);
    const rolls = Array.from({ length: count }, () => Math.floor(Math.random() * sides) + 1);
    const total = rolls.reduce((a, b) => a + b, 0);

    const isCrit = sides === 20 && count === 1;
    const critLabel = isCrit ? (rolls[0] === 20 ? ' 🎉 CRITICAL SUCCESS!' : rolls[0] === 1 ? ' 💀 CRITICAL FAILURE!' : '') : '';

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({ notation, rolls, total, critLabel: critLabel || undefined }),
      }],
    };
  }
);

server.tool(
  'query_world',
  'Query the current world state from the database',
  { query: z.string().describe('What to look up: "world", "characters", "locations", or a specific entity ID') },
  async ({ query }) => {
    let result: any;

    switch (query.toLowerCase()) {
      case 'world': {
        const rows = db.all('SELECT * FROM worlds ORDER BY updated_at DESC LIMIT 1');
        result = rows[0] ?? null;
        break;
      }
      case 'characters': {
        const rows = db.all('SELECT * FROM characters');
        result = rows;
        break;
      }
      case 'locations': {
        const rows = db.all('SELECT * FROM locations');
        result = rows;
        break;
      }
      default: {
        // Try as an ID
        const world = db.get('SELECT * FROM worlds WHERE id = ?', [query]);
        const character = db.get('SELECT * FROM characters WHERE id = ?', [query]);
        const location = db.get('SELECT * FROM locations WHERE id = ?', [query]);
        result = world ?? character ?? location ?? null;
      }
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      }],
    };
  }
);

// --- Tool: list_models ---

server.tool(
  'list_models',
  'List available models and their current tool assignments',
  {},
  async () => {
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          models: Object.keys(config.models),
          toolAssignments: config.toolModels,
          pipelines: config.pipelines,
        }, null, 2),
      }],
    };
  }
);

// --- Start ---

const transport = new StdioServerTransport();
await server.connect(transport);
