// Pipeline definitions — maps pipeline names to their steps

import type { PipelineDefinition } from '../types/index.js';
import type { KuroEngineConfig } from '../types/index.js';

// Default input mappings — how context flows between steps
const STARTUP_STEPS: PipelineDefinition = {
  name: 'startup',
  steps: [
    {
      toolName: 'generate-world',
      inputMapping: { humanRequest: 'humanRequest', userCharacter: 'userCharacter' },
    },
    {
      toolName: 'generate-characters',
      inputMapping: { humanRequest: 'humanRequest', worldData: 'generate-world' },
    },
    {
      toolName: 'generate-locations',
      inputMapping: { worldData: 'generate-world', characters: 'generate-characters' },
    },
  ],
};

const REPLY_STEPS: PipelineDefinition = {
  name: 'reply',
  steps: [
    {
      toolName: 'generate-reply',
      inputMapping: { userAction: 'userAction', worldState: 'worldState', characters: 'characters' },
    },
    {
      toolName: 'update-stats',
      inputMapping: { narrative: 'generate-reply', currentStats: 'currentStats' },
    },
    {
      toolName: 'update-world',
      inputMapping: { narrative: 'generate-reply', currentWorld: 'currentWorld' },
    },
    {
      toolName: 'update-relationships',
      inputMapping: { narrative: 'generate-reply', currentRelationships: 'currentRelationships' },
    },
  ],
};

export function getPipeline(name: string, config?: KuroEngineConfig): PipelineDefinition {
  // Start with default step definitions
  switch (name) {
    case 'startup': return STARTUP_STEPS;
    case 'reply': return REPLY_STEPS;
    default:
      // For custom pipelines from config, build a simple linear pipeline
      if (config?.pipelines?.[name]) {
        const toolNames = config.pipelines[name];
        return {
          name,
          steps: toolNames.map(t => ({
            toolName: t,
            inputMapping: { context: 'context' },
          })),
        };
      }
      throw new Error(`Unknown pipeline: ${name}`);
  }
}
