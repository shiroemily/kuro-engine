import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const PREFILL_TOOL_NAME = 'kuro_prefill';
export const SKIP_VALIDATOR_SIGNATURE = 'skip_thought_signature_validator';
export const CONTEXT_ENGINEERING_SIGNATURE = 'context_engineering_is_the_way_to_go';
export const MAX_AUTO_HARVEST_SIGNATURE_LENGTH = 1000;

export type GeminiPrefillMode =
  | 'auto'
  | 'custom'
  | 'real_or_protobuf'
  | 'protobuf'
  | 'skip_validator'
  | 'context_engineering';

export interface GeminiPrefillConfig {
  enabled?: boolean;
  mode?: GeminiPrefillMode;
  signaturePool?: string;
  preFunctionMessage?: string;
  includeToolDeclaration?: boolean;
  toolName?: string;
  toolDescription?: string;
}

export interface CacheSignatureResult {
  saved: boolean;
  oversized: boolean;
  length: number;
  warning?: string;
}

export function buildOversizedSignatureWarning(length: number, model?: string): string {
  const modelLabel = model ? ` (${model})` : '';
  return (
    `Thought signature auto-harvest skipped${modelLabel}: trace is ${length} chars (limit ${MAX_AUTO_HARVEST_SIGNATURE_LENGTH}). ` +
    `Oversized traces usually mean CoT did not apply properly and contain hidden thoughts_tokens.`
  );
}

export function parseSignaturePool(raw?: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'));
}

let lastPoolIndex = -1;
export function pickFromSignaturePool(pool: string[]): string | null {
  if (!pool.length) return null;
  if (pool.length === 1) {
    lastPoolIndex = 0;
    return pool[0];
  }
  let idx = crypto.randomInt(0, pool.length);
  if (idx === lastPoolIndex) {
    idx = (idx + 1 + crypto.randomInt(0, pool.length - 1)) % pool.length;
  }
  lastPoolIndex = idx;
  return pool[idx];
}

// --- Tink-like Protobuf Signature Builder (matches kuro-prefill ST extension) ---
function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

export function generateProtobufThoughtSignature(type: 'gemini' | 'tink' = 'gemini'): string {
  const keyId = crypto.randomBytes(4);
  const iv = crypto.randomBytes(12);
  const ciphertext = crypto.randomBytes(type === 'gemini' ? 96 : 64);
  const tag = crypto.randomBytes(16);
  const payload = Buffer.concat([Buffer.from([0x01]), keyId, iv, ciphertext, tag]);

  const innerField = Buffer.concat([
    Buffer.from([0x12]),
    Buffer.from(encodeVarint(payload.length)),
    payload,
  ]);
  const outer = Buffer.concat([
    Buffer.from([0x12]),
    Buffer.from(encodeVarint(innerField.length)),
    innerField,
  ]);
  return outer.toString('base64');
}

// --- Persistent JSON signature cache (isolated per KURO_SIGNATURES_PATH for tests) ---
function getSignaturesFilePath(): string {
  if (process.env.KURO_SIGNATURES_PATH) {
    return resolve(process.env.KURO_SIGNATURES_PATH);
  }
  const dbDir = process.env.KURO_DB_PATH
    ? dirname(resolve(process.env.KURO_DB_PATH))
    : resolve(process.cwd(), 'data');
  return resolve(dbDir, 'thought-signatures.json');
}

export interface SignatureCacheStore {
  byModel: Record<string, string>;
  latest?: string;
  updatedAt?: string;
}

export function loadSignatureCache(): SignatureCacheStore {
  const filePath = getSignaturesFilePath();
  if (!existsSync(filePath)) return { byModel: {} };
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.byModel && typeof parsed.byModel === 'object') {
      return parsed as SignatureCacheStore;
    }
  } catch {}
  return { byModel: {} };
}

function saveSignatureCache(store: SignatureCacheStore): void {
  const filePath = getSignaturesFilePath();
  const dir = dirname(filePath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(filePath, JSON.stringify({ ...store, updatedAt: new Date().toISOString() }, null, 2));
}

export function getCachedSignature(model?: string): string | null {
  const store = loadSignatureCache();
  if (model && store.byModel[model]) return store.byModel[model];
  return store.latest || null;
}

export function cacheThoughtSignature(signature: string, model?: string): CacheSignatureResult {
  const clean = (signature || '').trim();
  const length = clean.length;
  if (!clean) {
    return { saved: false, oversized: false, length: 0 };
  }
  if (length > MAX_AUTO_HARVEST_SIGNATURE_LENGTH) {
    return {
      saved: false,
      oversized: true,
      length,
      warning: buildOversizedSignatureWarning(length, model),
    };
  }
  const store = loadSignatureCache();
  if (model) store.byModel[model] = clean;
  store.latest = clean;
  saveSignatureCache(store);
  return { saved: true, oversized: false, length };
}

export function clearSignatureCache(): void {
  saveSignatureCache({ byModel: {} });
}

export function resolveThoughtSignature(
  config: GeminiPrefillConfig | undefined,
  model?: string
): { signature: string; source: string } {
  const mode: GeminiPrefillMode = config?.mode || 'auto';
  const pool = parseSignaturePool(config?.signaturePool);
  const cached = getCachedSignature(model);

  if (mode === 'skip_validator') {
    return { signature: SKIP_VALIDATOR_SIGNATURE, source: 'skip_validator' };
  }
  if (mode === 'context_engineering') {
    return { signature: CONTEXT_ENGINEERING_SIGNATURE, source: 'context_engineering' };
  }
  if (mode === 'protobuf') {
    return { signature: generateProtobufThoughtSignature('gemini'), source: 'protobuf' };
  }
  if (mode === 'custom') {
    const picked = pickFromSignaturePool(pool);
    if (picked) return { signature: picked, source: 'custom_pool' };
    if (cached) return { signature: cached, source: 'cached' };
    return { signature: generateProtobufThoughtSignature('gemini'), source: 'protobuf_fallback' };
  }
  if (mode === 'real_or_protobuf') {
    if (cached) return { signature: cached, source: 'cached' };
    const picked = pickFromSignaturePool(pool);
    if (picked) return { signature: picked, source: 'custom_pool' };
    return { signature: generateProtobufThoughtSignature('gemini'), source: 'protobuf' };
  }

  // 'auto': custom pool -> cached real signature -> skip_validator
  const picked = pickFromSignaturePool(pool);
  if (picked) return { signature: picked, source: 'custom_pool' };
  if (cached) return { signature: cached, source: 'cached' };
  return { signature: SKIP_VALIDATOR_SIGNATURE, source: 'skip_validator' };
}

export const DEFAULT_PREFILL_TOOL_DESCRIPTION = 'Internal continuation prefill marker.';

export function buildPrefillToolDeclaration(toolName?: string, toolDescription?: string) {
  return {
    functionDeclarations: [
      {
        name: (toolName || PREFILL_TOOL_NAME).trim() || PREFILL_TOOL_NAME,
        description: (toolDescription || DEFAULT_PREFILL_TOOL_DESCRIPTION).trim() || DEFAULT_PREFILL_TOOL_DESCRIPTION,
        parameters: {
          type: 'OBJECT',
          properties: {
            text: { type: 'STRING' },
          },
        },
      },
    ],
  };
}

export const PREFILL_TOOL_DECLARATION = buildPrefillToolDeclaration();

// --- Streaming Reasoning Cover-Up Splitter ---
export class StreamingReasoningSplitter {
  private inReasoning = false;
  private closeTag = '</thinking>';
  private buffer = '';

  constructor(prefillText?: string) {
    if (prefillText) {
      const openMatch = prefillText.match(/<(thinking|think)>/i);
      if (openMatch && !prefillText.toLowerCase().includes(`</${openMatch[1].toLowerCase()}>`)) {
        this.inReasoning = true;
        this.closeTag = `</${openMatch[1].toLowerCase()}>`;
      }
    }
  }

  push(chunk: string): { text: string; thoughts: string } {
    this.buffer += chunk;
    let outText = '';
    let outThoughts = '';

    while (this.buffer.length > 0) {
      if (this.inReasoning) {
        const idx = this.buffer.toLowerCase().indexOf(this.closeTag);
        if (idx !== -1) {
          outThoughts += this.buffer.slice(0, idx);
          this.buffer = this.buffer.slice(idx + this.closeTag.length);
          this.inReasoning = false;
          continue;
        }
        // Keep tail in case closeTag is split across chunks
        const safeLen = Math.max(0, this.buffer.length - (this.closeTag.length - 1));
        if (safeLen > 0) {
          outThoughts += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
        }
        break;
      } else {
        const match = this.buffer.match(/<(thinking|think)>/i);
        if (match && match.index !== undefined) {
          outText += this.buffer.slice(0, match.index);
          this.closeTag = `</${match[1].toLowerCase()}>`;
          this.buffer = this.buffer.slice(match.index + match[0].length);
          this.inReasoning = true;
          continue;
        }
        // Keep up to 10 chars if buffer ends with a partial '<thinking'
        const lastLt = this.buffer.lastIndexOf('<');
        if (lastLt !== -1 && this.buffer.length - lastLt < 11) {
          outText += this.buffer.slice(0, lastLt);
          this.buffer = this.buffer.slice(lastLt);
        } else {
          outText += this.buffer;
          this.buffer = '';
        }
        break;
      }
    }

    return { text: outText, thoughts: outThoughts };
  }

  flush(): { text: string; thoughts: string } {
    if (!this.buffer) return { text: '', thoughts: '' };
    const rem = this.buffer;
    this.buffer = '';
    return this.inReasoning ? { text: '', thoughts: rem } : { text: rem, thoughts: '' };
  }
}
