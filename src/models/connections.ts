import { z } from 'zod';
import type { ConnectionProfile, KuroEngineConfig } from '../types/index.js';
import type { ProviderObserver } from '../diagnostics.js';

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

export function combineAbortSignals(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
}

export async function providerFetch(url: string, options: RequestInit, key: string, observe?: ProviderObserver, timeoutMs = 300000, userSignal?: AbortSignal): Promise<Response> {
  try {
    if (userSignal?.aborted) {
      const abortErr = new Error('Generation stopped by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const signal = options.signal ?? combineAbortSignals(timeoutMs, userSignal);
    const response = await fetch(url, { ...options, signal });
    if (!response.ok) {
      const rawText = (await response.text()).replaceAll(key || '\0', '[redacted]');
      let parsedBody: unknown = rawText;
      try { parsedBody = JSON.parse(rawText); } catch {}
      observe?.({
        kind: 'response',
        endpoint: url,
        data: {
          httpStatus: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body: parsedBody,
        },
        secrets: [key],
      });
      let detail = rawText.slice(0, 1500);
      if (response.status === 524 && /<!doctype html|<html/i.test(rawText)) {
        detail = 'Cloudflare 524 origin timeout (proxy waited >100s with no first byte from upstream model — often caused by hidden CoT or slow proxy; please retry).';
      } else if (/<!doctype html|<html/i.test(rawText)) {
        const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        detail = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : rawText.slice(0, 300);
      }
      throw new Error(`Provider HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''} at ${url}: ${detail}`);
    }
    return response;
  } catch (error: any) {
    if (error.message?.startsWith('Provider HTTP')) throw error;
    if (userSignal?.aborted || error?.name === 'AbortError') {
      observe?.({
        kind: 'response',
        endpoint: url,
        data: { aborted: true, message: 'Generation stopped by user' },
        secrets: [key],
      });
      const abortErr = new Error('Generation stopped by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const cause = error.cause;
    const code = cause?.code || cause?.errors?.map((e: any) => e.code).join(', ') || error.name;
    observe?.({
      kind: 'response',
      endpoint: url,
      data: {
        errorName: error?.name,
        code,
        message: error?.message,
        cause: cause ? { name: cause.name, code: cause.code, message: cause.message } : undefined,
      },
      secrets: [key],
    });
    if (error?.name === 'TimeoutError' || code === 'TimeoutError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s at ${url} (TimeoutError). You can raise Request Timeout in Settings → Advanced Settings.`);
    }
    throw new Error(`Connection failed at ${url} (${code}). ${code?.includes('EACCES') || code?.includes('EPERM') ? 'The process is blocked from network access.' : 'Check the API base URL, network access and proxy availability.'}`);
  }
}
