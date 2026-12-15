// Config loader — reads kuro-engine.json, resolves env vars

import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import type { KuroEngineConfig } from '../types/index.js';
import { normalizeConnections } from '../models/connections.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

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
  if (!configPath) throw new Error('No kuro-engine.json found');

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
