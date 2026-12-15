import { z } from 'zod';
import type { ConnectionProfile, KuroEngineConfig } from '../types/index.js';

export const nativeUrls = { google: 'https://generativelanguage.googleapis.com/v1beta',
  anthropic: 'https://api.anthropic.com/v1', openai: 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1' };
export const ConnectionSchema = z.object({
  name: z.string().min(1).max(150), provider: z.enum(['google','anthropic','openai','openai-responses']),
  baseUrl: z.string().refine(value => { try { const url = new URL(value); return ['http:','https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash; } catch { return value === ''; } }, 'Use an HTTP(S) API base URL without credentials or query parameters'),
  apiKey: z.string().max(5000), auth: z.enum(['auto','bearer','x-api-key','x-goog-api-key','none']).default('auto'),
  modelsPath: z.string().regex(/^\/[\w/.-]*$/).default('/models'),
});

export function normalizeConnections(config: KuroEngineConfig): KuroEngineConfig {
  const result = structuredClone(config);
  result.connections ??= {};
  const prefixes = Object.values(config.api.endpoints).map(p => p.split('/').filter(Boolean)[0]);
  for (const [endpoint, path] of Object.entries(config.api.endpoints)) {
    const id = `legacy-${endpoint}`;
    if (config.connections && !Object.values(config.models).some(model => (!model.connection && model.endpoint === endpoint) || model.connection === id)) continue;
    if (!result.connections[id]) {
      const url = new URL(config.api.baseUrl);
      const base = url.pathname.split('/').filter(Boolean);
      const suffix = path.split('/').filter(Boolean);
      // Old settings sometimes saved a provider URL in the shared base field.
      if (base.length === 1 && prefixes.includes(base[0]) && base[0] !== suffix[0]) base.pop();
      let overlap = Math.min(base.length, suffix.length);
      while (overlap && base.slice(-overlap).join('/') !== suffix.slice(0, overlap).join('/')) overlap--;
      url.pathname = '/' + [...base, ...suffix.slice(overlap)].join('/');
      result.connections[id] = { name: `${endpoint} (existing)`, provider: endpoint === 'google' ? 'google' : endpoint === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: url.toString().replace(/\/$/, ''), apiKey: config.api.key, auth: 'auto', modelsPath: '/models' };
    }
  }
  for (const model of Object.values(result.models)) model.connection ??= `legacy-${model.endpoint}`;
  return result;
}

export function connectionBase(profile: ConnectionProfile): string {
  let base = (profile.baseUrl || nativeUrls[profile.provider]).replace(/\/+$/, '');
  base = base.replace(/\/(?:chat\/completions|responses|messages|models(?:\/[^/]+:generateContent)?)$/, '');
  if (profile.provider === 'google' && !/\/v\d+(?:beta\d*)?$/.test(base)) base += '/v1beta';
  if (profile.provider === 'anthropic' && !/\/v\d+$/.test(base)) base += '/v1';
  return base;
}

export function connectionHeaders(profile: ConnectionProfile): Record<string, string> {
  let auth = profile.auth;
  if (auth === 'auto') {
    const host = new URL(connectionBase(profile)).hostname;
    auth = host === 'generativelanguage.googleapis.com' ? 'x-goog-api-key' : host === 'api.anthropic.com' ? 'x-api-key' : 'bearer';
  }
  return { 'Content-Type': 'application/json', ...(profile.provider === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
    ...(auth === 'none' || !profile.apiKey ? {} : auth === 'bearer' ? { Authorization: `Bearer ${profile.apiKey}` } : { [auth]: profile.apiKey }) };
}

export async function providerFetch(url: string, options: RequestInit, key: string): Promise<Response> {
  try {
    const response = await fetch(url, { ...options, signal: options.signal ?? AbortSignal.timeout(120000) });
    if (!response.ok) {
      const detail = (await response.text()).replaceAll(key || '\0', '[redacted]').slice(0, 700);
      throw new Error(`Provider HTTP ${response.status} at ${url}: ${detail}`);
    }
    return response;
  } catch (error: any) {
    if (error.message?.startsWith('Provider HTTP')) throw error;
    const cause = error.cause;
    const code = cause?.code || cause?.errors?.map((e: any) => e.code).join(', ') || error.name;
    throw new Error(`Connection failed at ${url} (${code}). ${code?.includes('EACCES') || code?.includes('EPERM') ? 'The process is blocked from network access.' : 'Check the API base URL, network access and proxy availability.'}`);
  }
}
