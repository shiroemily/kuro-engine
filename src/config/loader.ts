// Config loader — reads kuro-engine.json, resolves env vars

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import type { KuroEngineConfig } from '../types/index.js';
import { normalizeConnections } from '../models/connections.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createDefaultConfig(): KuroEngineConfig {
  return {
    api: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      key: '',
      endpoints: {
        google: '/v1beta',
        openai: '/v1',
        anthropic: '/v1',
      },
    },
    connections: {
      'default-gemini': {
        name: 'Google Gemini (configure API key in Settings)',
        provider: 'google',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
        auth: 'auto',
        modelsPath: '/models',
      },
    },
    models: {
      gemini: {
        endpoint: 'google',
        connection: 'default-gemini',
        modelId: 'gemini-2.5-pro',
        context: 1000000,
        reasoning: false,
        input: ['text'],
      },
    },
    toolModels: {
      'generate-reply': 'gemini',
      'bootstrap-world': 'gemini',
      'generate-opening': 'gemini',
      'update-framework': 'gemini',
      'summarize-scene': 'gemini',
      'celine-verify': 'gemini',
      'celine-command': 'gemini',
      'reconcile-equipment': 'gemini',
      'review-turn': 'gemini',
    },
    pipelines: {
      'new-game': ['bootstrap-world', 'generate-opening'],
      'game-turn': ['generate-reply', 'update-framework'],
    },
    pipelineOptions: {
      enableReconcileEquipment: false,
      reviewMode: 'off',
      useTwoCallStartup: true,
      streamReplies: true,
    },
  };
}

function resolveEnv(value: string): string {
  if (value.startsWith('env:')) {
    const varName = value.slice(4);
    const resolved = process.env[varName];
    if (!resolved) throw new Error(`Config references env:${varName} but it's not set`);
    return resolved;
  }
  return value;
}

export function loadConfig(explicitPath?: string): KuroEngineConfig {
  const configPaths = [
    ...(explicitPath ? [explicitPath] : []),
    resolve(__dirname, '../../config/kuro-engine.json'),
    resolve(process.cwd(), 'config/kuro-engine.json'),
  ];

  let configPath: string | null = null;
  for (const p of configPaths) {
    if (existsSync(p)) { configPath = p; break; }
  }
  if (!configPath) {
    if (process.env.KURO_CONFIG_PATH) throw new Error('No kuro-engine.json found');
    const target = explicitPath || resolve(process.cwd(), 'config/kuro-engine.json');
    mkdirSync(dirname(target), { recursive: true });
    const starter = createDefaultConfig();
    writeFileSync(target, JSON.stringify(starter, null, 2));
    console.log(`[KuroEngine] Created starter config at ${target} — open Settings to add your API key & models.`);
    configPath = target;
  }

  const raw = JSON.parse(readFileSync(configPath, 'utf8'));
  if (!raw.api || typeof raw.api.key !== 'string' || typeof raw.api.baseUrl !== 'string' || !raw.api.endpoints || !raw.models || !raw.toolModels || !raw.pipelines) {
    throw new Error('Invalid engine configuration');
  }

  // Resolve env vars in API key
  const config = normalizeConnections(raw as KuroEngineConfig);
  config.api.key = resolveEnv(config.api.key);
  for (const connection of Object.values(config.connections ?? {})) connection.apiKey = resolveEnv(connection.apiKey);
  return config;
}
