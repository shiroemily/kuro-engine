// HTTP server — KuroEngine REST API + web UI
// Config hot-reloads on every API call. No restart needed.

import http from 'http';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync, renameSync } from 'fs';
import { resolve, extname, join, dirname } from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Diagnostics, type TraceEntry } from './diagnostics.js';

import { loadConfig } from './config/loader.js';
import { ModelCaller } from './models/caller.js';
import { GameDatabase } from './db/database.js';
import { PipelineRunner } from './pipeline/runner.js';
import { getPipeline } from './pipeline/definitions.js';
import { createDefaultPreset, assemblePrompt } from './presets/index.js';
import type { Preset, PromptItem } from './presets/index.js';
import type { ToolResult } from './types/index.js';
import { z } from 'zod';
import { RoleplayEngine, NewSession } from './engine/engine.js';
import { SessionStore } from './engine/store.js';
import { ContextSettings, WorldInfo, Character, Event, Session, SessionStatConfig, CelineCommandPatch, assertReferences, parseStLorebook } from './engine/schema.js';
import { buildContext } from './engine/context.js';
import { createEnginePreset, engineTools, sheetContract, CELINE_INTRO_MESSAGE } from './engine/prompts.js';
import { ConnectionSchema, normalizeConnections, connectionBase, nativeUrls } from './models/connections.js';
import { ImageGenConfigSchema, normalizeImageGenConfig, generatePortraitImage } from './models/image-gen.js';
import {
  clearSignatureCache,
  generateProtobufThoughtSignature,
  loadSignatureCache,
  parseSignaturePool,
  MAX_AUTO_HARVEST_SIGNATURE_LENGTH,
} from './models/prefill.js';
import {
  loadVariableFormatConfig,
  saveVariableFormatConfig,
  createDefaultVariableFormatConfig,
  createSampleSessionData,
  DEFAULT_VARIABLE_TAGS,
} from './engine/formatters.js';
import { countTokens, countMessagesTokens, type TokenizerKind } from './models/tokenizer.js';
import { extractJsonFromModelOutput } from './models/reply.js';

const PROJECT_ROOT = process.cwd();
const PORT = parseInt(process.env.KURO_PORT || '3828');
const PRESETS_DIR = resolve(process.env.KURO_PRESETS_DIR || resolve(PROJECT_ROOT, 'data/presets'));
const CONFIG_PATH = resolve(process.env.KURO_CONFIG_PATH || resolve(PROJECT_ROOT, 'config/kuro-engine.json'));
const diagnostics = new Diagnostics(process.env.KURO_DIAGNOSTICS_PATH || resolve(dirname(process.env.KURO_DB_PATH || resolve(PROJECT_ROOT, 'data/kuro-engine.db')), 'diagnostics.json'));
const traceContext = new AsyncLocalStorage<string>();
const abortContext = new AsyncLocalStorage<AbortController>();
const activeControllers = new Map<string, Set<AbortController>>();

function registerActiveController(key: string, controller: AbortController): () => void {
  let set = activeControllers.get(key);
  if (!set) { set = new Set(); activeControllers.set(key, set); }
  set.add(controller);
  return () => {
    set?.delete(controller);
    if (set && set.size === 0) activeControllers.delete(key);
  };
}

function abortActiveControllers(sessionId?: string): number {
  let count = 0;
  const targets = sessionId ? [sessionId, '__global__'] : [...activeControllers.keys()];
  for (const key of targets) {
    const set = activeControllers.get(key);
    if (!set) continue;
    for (const ctrl of set) {
      if (!ctrl.signal.aborted) { ctrl.abort(); count++; }
    }
  }
  return count;
}

function getEffectiveTimeoutMs(): number {
  const sec = getConfig().advancedOptions?.requestTimeoutSec;
  if (typeof sec === 'number' && Number.isFinite(sec)) {
    return Math.max(30, Math.min(3600, Math.round(sec))) * 1000;
  }
  return 300000;
}

function getEffectivePipelineOptions() {
  const cfg = getConfig();
  if (cfg.pipelineOptions) {
    return {
      enableReconcileEquipment: cfg.pipelineOptions.enableReconcileEquipment ?? false,
      reviewMode: cfg.pipelineOptions.reviewMode ?? 'off',
      useTwoCallStartup: cfg.pipelineOptions.useTwoCallStartup ?? true,
      streamReplies: cfg.pipelineOptions.streamReplies ?? true,
      summarizeOnSceneChange: cfg.pipelineOptions.summarizeOnSceneChange ?? false,
    };
  }
  // Keep legacy defaults for isolated test configs that don't specify pipelineOptions
  if (process.env.KURO_CONFIG_PATH) {
    return { enableReconcileEquipment: true, reviewMode: 'strict' as const, useTwoCallStartup: false, streamReplies: false, summarizeOnSceneChange: true };
  }
  return { enableReconcileEquipment: false, reviewMode: 'off' as const, useTwoCallStartup: true, streamReplies: true, summarizeOnSceneChange: false };
}

// --- Boot ---
const modelCaller = new ModelCaller(loadConfig(CONFIG_PATH), CONFIG_PATH);
const db = new GameDatabase(process.env.KURO_DB_PATH);
await db.init();
const store = new SessionStore(db);
store.compactIfNeeded();
const engine = new RoleplayEngine(store, executeToolWithPreset, getEffectivePipelineOptions, peekRunWarnings);

if (!existsSync(PRESETS_DIR)) mkdirSync(PRESETS_DIR, { recursive: true });

// --- Preset cache ---
const presetCache = new Map<string, Preset>();

function loadPreset(toolName: string): Preset {
  if (!allToolNames.includes(toolName)) throw new Error('Unknown tool');
  if (presetCache.has(toolName)) return presetCache.get(toolName)!;
  const filePath = resolve(PRESETS_DIR, `${toolName}.json`);
  if (existsSync(filePath)) {
    const preset = JSON.parse(readFileSync(filePath, 'utf8')) as Preset;
    presetCache.set(toolName, preset);
    return preset;
  }
  const preset = createEnginePreset(toolName) ?? createDefaultPreset(toolName);
  writeFileSync(filePath, JSON.stringify(preset, null, 2));
  presetCache.set(toolName, preset);
  return preset;
}

const PRESET_HISTORY_DIR = resolve(PRESETS_DIR, '.history');
const MAX_PRESET_HISTORY = 3;

interface PresetHistoryEntry {
  savedAt: string;
  reason: string;
  preset: Preset;
}

function presetSnapshotKey(preset: Preset): string {
  const { updatedAt: _ignored, ...rest } = preset as Preset & { updatedAt?: string };
  return JSON.stringify(rest);
}

function loadPresetHistory(toolName: string): PresetHistoryEntry[] {
  if (!allToolNames.includes(toolName)) return [];
  const filePath = resolve(PRESET_HISTORY_DIR, `${toolName}.json`);
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PRESET_HISTORY) : [];
  } catch {
    return [];
  }
}

function pushPresetHistory(toolName: string, previous: Preset, reason = 'edit') {
  mkdirSync(PRESET_HISTORY_DIR, { recursive: true });
  const history = loadPresetHistory(toolName);
  const prevKey = presetSnapshotKey(previous);
  if (history.length > 0 && presetSnapshotKey(history[0].preset) === prevKey) return;
  const entry: PresetHistoryEntry = {
    savedAt: new Date().toISOString(),
    reason,
    preset: JSON.parse(JSON.stringify(previous)),
  };
  const next = [entry, ...history].slice(0, MAX_PRESET_HISTORY);
  writeFileSync(resolve(PRESET_HISTORY_DIR, `${toolName}.json`), JSON.stringify(next, null, 2));
}

function savePreset(toolName: string, preset: Preset, reason = 'edit') {
  if (!allToolNames.includes(toolName)) throw new Error('Unknown tool');
  z.object({ id: z.string(), name: z.string(), toolName: z.literal(toolName),
    prompts: z.array(z.object({ identifier: z.string().regex(/^[\w-]+$/), name: z.string(),
      role: z.enum(['system','user','assistant']), content: z.string().max(100000), enabled: z.boolean(), order: z.number() })),
    promptOrder: z.array(z.string()), temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().min(128).max(65536).optional(),
    contextWindow: z.number().int().min(1024).max(4000000).optional(),
    topP: z.number().min(0).max(1).optional(),
    topK: z.number().int().min(0).max(1000).optional(),
    useSpaceBypass: z.boolean().optional(),
    replaceUserSpaces: z.boolean().optional(),
    userSpaceChar: z.string().min(1).max(8).optional(),
    chatHistoryMode: z.enum(['messages', 'block']).optional(),
    startReplyWith: z.string().max(10000).optional(),
    showReplyPrefix: z.boolean().optional(), includeReasoning: z.boolean().optional(),
    thinkingLevel: z.enum(['off','none','minimal','low','medium','high']).optional(),
    safetyThreshold: z.enum(['OFF','BLOCK_NONE','BLOCK_ONLY_HIGH','BLOCK_MEDIUM_AND_ABOVE','BLOCK_LOW_AND_ABOVE']).optional(),
    stream: z.boolean().optional(),
    geminiPrefill: z.object({
      useCustom: z.boolean().optional(),
      enabled: z.boolean().optional(),
      mode: z.enum(['auto','custom','real_or_protobuf','protobuf','skip_validator','context_engineering']).optional(),
      signaturePool: z.string().max(100000).optional(),
      usePreFunctionMessage: z.boolean().optional(),
      preFunctionMessage: z.string().max(4000).optional(),
      preFunctionMessageRole: z.enum(['assistant','user','system']).optional(),
      mergePreFunctionAssistant: z.boolean().optional(),
      includeToolDeclaration: z.boolean().optional(),
      toolName: z.string().max(120).optional(),
      toolDescription: z.string().max(2000).optional(),
      autoHarvestToPool: z.boolean().optional(),
    }).optional(),
  }).parse(preset);
  if (new Set(preset.prompts.map(p => p.identifier)).size !== preset.prompts.length ||
      new Set(preset.promptOrder).size !== preset.promptOrder.length ||
      preset.promptOrder.some(id => !preset.prompts.some(p => p.identifier === id))) throw new Error('Invalid prompt order');
  const existing = presetCache.get(toolName) ?? (() => {
    const fp = resolve(PRESETS_DIR, `${toolName}.json`);
    if (!existsSync(fp)) return undefined;
    try { return JSON.parse(readFileSync(fp, 'utf8')) as Preset; } catch { return undefined; }
  })();
  if (existing && presetSnapshotKey(existing) !== presetSnapshotKey(preset)) {
    pushPresetHistory(toolName, existing, reason);
  }
  preset.updatedAt = new Date().toISOString();
  writeFileSync(resolve(PRESETS_DIR, `${toolName}.json`), JSON.stringify(preset, null, 2));
  presetCache.set(toolName, preset);
}

// Invalidate preset cache entry so next load reads from disk
function invalidatePreset(toolName: string) {
  presetCache.delete(toolName);
}

const allToolNames = [
  'generate-reply', 'generate-world', 'generate-characters', 'generate-locations',
  'update-stats', 'update-world', 'update-relationships',
  ...engineTools,
];
allToolNames.forEach(t => loadPreset(t));

// --- Game session state (user name, etc.) ---
let sessionState: Record<string, string> = {
  user: '',  // set from Settings or New Game dialog
};

// --- Config hot-reload helper ---
function getConfig() {
  const config = modelCaller.getCurrentConfig();
  for (const tool of engineTools) config.toolModels[tool] ??= modelCaller.resolveToolModel(tool);
  return config;
}

function updateConfig(patch: Record<string, any>) {
  const current = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  // Deep merge for nested objects
  for (const [key, val] of Object.entries(patch)) {
    if (val && typeof val === 'object' && !Array.isArray(val) && current[key] && typeof current[key] === 'object') {
      Object.assign(current[key], val);
    } else {
      current[key] = val;
    }
  }
  writeFileSync(CONFIG_PATH, JSON.stringify(current, null, 2));
  // ModelCaller reads from disk on every call, so changes apply instantly
}

function rawConfig() { return normalizeConnections(JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))); }
function saveRawConfig(config: ReturnType<typeof rawConfig>) {
  writeFileSync(CONFIG_PATH + '.tmp', JSON.stringify(config, null, 2));
  renameSync(CONFIG_PATH + '.tmp', CONFIG_PATH);
}
function publicConfig() {
  const config = rawConfig();
  for (const tool of engineTools) config.toolModels[tool] ??= modelCaller.resolveToolModel(tool);
  return { ...config, api: { ...config.api, key: '' }, connections: Object.fromEntries(
    Object.entries(config.connections ?? {}).map(([id, profile]) => [id, { ...profile, apiKey: '', keyConfigured: !!profile.apiKey, effectiveBase: connectionBase(profile) }])) };
}

function resolvePresetContextLimit(toolName: string, preset: Preset): {
  modelName: string;
  remoteModel: string;
  provider: string;
  contextLimit: number;
} {
  let modelName = '';
  let remoteModel = '';
  let provider = '';
  let modelContext = 0;
  try {
    const cfg = getConfig();
    modelName = preset.modelOverride || modelCaller.resolveToolModel(toolName);
    const modelCfg = cfg.models[modelName];
    if (modelCfg) {
      remoteModel = modelCfg.modelId || modelName;
      modelContext = modelCfg.context || 0;
      provider = cfg.connections?.[modelCfg.connection || '']?.provider || '';
    }
  } catch {}
  const contextLimit = preset.contextWindow || modelContext || 200000;
  return { modelName, remoteModel, provider, contextLimit };
}

async function assertPromptWithinTokenLimit(
  toolName: string,
  preset: Preset,
  messages: Array<{ role: string; content: string }>
): Promise<{ totalTokens: number; contextLimit: number; tokenizer: string }> {
  const { modelName, remoteModel, provider, contextLimit } = resolvePresetContextLimit(toolName, preset);
  const breakdown = await countMessagesTokens(messages, 'auto', remoteModel || modelName, provider);
  if (breakdown.totalTokens > contextLimit) {
    throw new Error(
      `Prompt exceeds ${toolName} preset context window (${breakdown.totalTokens.toLocaleString()} / ${contextLimit.toLocaleString()} tokens via ${breakdown.tokenizer}); shorten context or increase Context Window in the preset settings`
    );
  }
  return { totalTokens: breakdown.totalTokens, contextLimit, tokenizer: breakdown.tokenizer };
}

async function buildContextTokenReport(
  toolName: string,
  messages: Array<{ role: string; content: string }>,
  variables: Record<string, any>,
  tokenizerParam: TokenizerKind = 'auto'
) {
  let modelName = '';
  let remoteModel = '';
  let provider = '';
  let contextLimit = 200000;
  try {
    const preset = loadPreset(toolName);
    const resolved = resolvePresetContextLimit(toolName, preset);
    modelName = resolved.modelName;
    remoteModel = resolved.remoteModel;
    provider = resolved.provider;
    contextLimit = resolved.contextLimit;
  } catch {}

  const validKinds = new Set<TokenizerKind>(['auto', 'gemma', 'claude', 'o200k', 'cl100k']);
  const kind: TokenizerKind = validKinds.has(tokenizerParam) ? tokenizerParam : 'auto';
  const breakdown = await countMessagesTokens(messages, kind, remoteModel || modelName, provider);
  const tok = breakdown.tokenizer;

  const sectionInputs: Record<string, string> = {
    userStats: typeof variables.userStats === 'string' ? variables.userStats : '',
    charState: typeof variables.charState === 'string' ? variables.charState : '',
    charStats: typeof variables.charStats === 'string' ? variables.charStats : '',
    relationships: typeof variables.currentRelationships === 'string' ? variables.currentRelationships : '',
    charProfiles: typeof variables.charProfiles === 'string' ? variables.charProfiles : '',
    npcDirectory: typeof variables.npcDirectory === 'string' ? variables.npcDirectory : '',
    scene: typeof variables.scene === 'string' ? variables.scene : '',
    locations: typeof variables.locations === 'string' ? variables.locations : '',
    references: typeof variables.references === 'string' ? variables.references : '',
    worldState: typeof variables.worldStateBlock === 'string' ? variables.worldStateBlock : '',
    worldInfo: typeof variables.worldInfoBlock === 'string' ? variables.worldInfoBlock : '',
    summaries: typeof variables.summaryBlock === 'string' ? variables.summaryBlock : '',
    events: typeof variables.events === 'string' ? variables.events : '',
    chatHistory: typeof variables.chatHistoryBlock === 'string' ? variables.chatHistoryBlock : '',
    databaseLegacy: variables.database ? JSON.stringify(variables.database) : '',
  };

  const sections: Record<string, { tokens: number; chars: number }> = {};
  for (const [key, text] of Object.entries(sectionInputs)) {
    const { tokens } = await countTokens(text, tok);
    sections[key] = { tokens, chars: text.length };
  }

  return {
    tokenizer: tok,
    model: modelName,
    contextLimit,
    totalTokens: breakdown.totalTokens,
    totalChars: breakdown.totalChars,
    perMessage: breakdown.perMessage,
    sections,
  };
}

const runWarnings = new Map<string, string[]>();
function recordRunWarnings(toolName: string, warnings?: string[]) {
  const runId = traceContext.getStore();
  if (!runId || !warnings?.length) return;
  const list = runWarnings.get(runId) ?? [];
  for (const w of warnings) list.push(`[${toolName}] ${w}`);
  runWarnings.set(runId, list);
}
function peekRunWarnings(): string[] {
  const runId = traceContext.getStore();
  if (!runId) return [];
  return [...(runWarnings.get(runId) ?? [])];
}
function consumeRunWarnings(): string[] {
  const runId = traceContext.getStore();
  if (!runId) return [];
  const list = runWarnings.get(runId) ?? [];
  runWarnings.delete(runId);
  return list;
}

// --- Execute tool ---
async function executeToolWithPreset(
  toolName: string,
  variables: Record<string, unknown>,
  maxPromptChars = 80000,
): Promise<ToolResult> {
  const trace = diagnostics.begin(traceContext.getStore() || randomUUID(), toolName);
  try {
  const preset = loadPreset(toolName);
  const modelName = preset.modelOverride || modelCaller.resolveToolModel(toolName);
  diagnostics.update(trace.id, { model: modelName });

  // Inject session-level variables ({{user}}, etc.) into all tool calls
  // If user is empty, use 'User' as default so prompts don't break
  const mergedVars = { ...sessionState, user: sessionState.user || 'User', ...variables };

  // Assemble messages transparently from preset cards only (no hidden runtime injections)
  const messages = assemblePrompt(preset, mergedVars);
  await assertPromptWithinTokenLimit(toolName, preset, messages);

  const currentCfg = getConfig();
  const usePresetPrefill = preset.geminiPrefill?.useCustom === true ||
    (preset.geminiPrefill?.useCustom === undefined && preset.geminiPrefill?.enabled !== undefined);
  const rawEffectivePrefill = usePresetPrefill ? preset.geminiPrefill : currentCfg.geminiPrefillDefaults;
  const effectivePrefill = rawEffectivePrefill?.preFunctionMessage
    ? {
        ...rawEffectivePrefill,
        preFunctionMessage: assemblePrompt({ ...preset, prompts: [{ identifier: 'prefunc', name: 'PreFunc', role: 'assistant', content: rawEffectivePrefill.preFunctionMessage, enabled: true, order: 0 }], promptOrder: ['prefunc'] }, mergedVars)[0].content,
      }
    : rawEffectivePrefill;
  const defaultStream = currentCfg.pipelineOptions?.streamReplies ?? (!process.env.KURO_CONFIG_PATH);
  const effectiveStream = preset.stream !== undefined ? preset.stream : defaultStream;

  const callResult = await modelCaller.call(
    modelName,
    messages,
    {
      observe: event => diagnostics.update(trace.id, { endpoint: event.endpoint, [event.kind]: event.data }, event.secrets),
      temperature: preset.temperature ?? 1.0,
      maxTokens: preset.maxTokens ?? 8192,
      responseFormat: (toolName === 'generate-reply' || toolName === 'generate-opening') ? 'text' : 'json',
      topP: preset.topP, topK: preset.topK, thinkingLevel: preset.thinkingLevel,
      includeReasoning: preset.includeReasoning ?? false, showReplyPrefix: preset.showReplyPrefix ?? false,
      safetyThreshold: preset.safetyThreshold,
      stream: effectiveStream,
      useSpaceBypass: false,
      geminiPrefill: effectivePrefill,
      timeoutMs: getEffectiveTimeoutMs(),
      signal: abortContext.getStore()?.signal,
      startReplyWith: preset.startReplyWith ? assemblePrompt({ ...preset, prompts: [{ identifier: 'prefix', name: 'Prefix', role: 'assistant', content: preset.startReplyWith, enabled: true, order: 0 }], promptOrder: ['prefix'] }, mergedVars)[0].content : undefined,
    }
  );
  let { content, reasoning } = callResult;
  const { tokensIn, tokensOut } = callResult;
  // Always normalize U+3164 Hangul Filler back to regular spaces so JSON & saved state never break.
  // Keep custom age masks (e.g. ¥22¥ (❶❼)) intact in persisted state & outgoing prompts; UI decodes them for display only.
  if (content.includes('\u3164')) content = content.split('\u3164').join(' ');
  if (reasoning.includes('\u3164')) reasoning = reasoning.split('\u3164').join(' ');
  if (preset.replaceUserSpaces) {
    const ch = preset.userSpaceChar || '\u3164';
    if (ch && ch !== ' ' && ch !== '\u3164') {
      content = content.split(ch).join(' ');
      reasoning = reasoning.split(ch).join(' ');
    }
  }
  if (
    callResult.thoughtSignature &&
    callResult.thoughtSignature.length <= MAX_AUTO_HARVEST_SIGNATURE_LENGTH &&
    effectivePrefill?.autoHarvestToPool
  ) {
    const existing = parseSignaturePool(effectivePrefill.signaturePool);
    if (!existing.includes(callResult.thoughtSignature)) {
      const nextPool = [...existing, callResult.thoughtSignature].join('\n');
      if (usePresetPrefill && preset.geminiPrefill) {
        preset.geminiPrefill.signaturePool = nextPool;
        try { savePreset(toolName, preset); } catch {}
      } else {
        try { updateConfig({ geminiPrefillDefaults: { ...(currentCfg.geminiPrefillDefaults || {}), signaturePool: nextPool } }); } catch {}
      }
    }
  }
  recordRunWarnings(toolName, callResult.warnings);
  const warningNote = callResult.warnings?.length ? `[Warnings]\n${callResult.warnings.join('\n')}` : '';
  const combinedReasoning = [reasoning, warningNote].filter(Boolean).join('\n\n');
  diagnostics.update(trace.id, { reply: content, reasoning: combinedReasoning, tokensIn, tokensOut });

  // Parse JSON response (for non-reply tools)
  let output: any = content;
  if (toolName !== 'generate-reply' && toolName !== 'generate-opening') {
    try {
      output = extractJsonFromModelOutput(content);
    } catch { throw new Error(`${toolName} returned invalid JSON`); }
  }

  diagnostics.finish(trace.id, { status: 'success', output });
  return {
    output,
    modelUsed: modelName,
    tokenUsage: { in: tokensIn, out: tokensOut, cost: 0 },
  };
  } catch (error) {
    diagnostics.finish(trace.id, { status: 'error', error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

// --- HTTP ---
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

function serveStatic(filePath: string): { content: Buffer | string; mime: string } | null {
  const fullPath = resolve(PROJECT_ROOT, filePath);
  if (!existsSync(fullPath)) return null;
  const stat = statSync(fullPath);
  if (stat.isDirectory()) {
    const indexPath = join(fullPath, 'index.html');
    if (existsSync(indexPath)) return serveStatic(indexPath);
    return null;
  }
  const ext = extname(fullPath);
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  return { content: readFileSync(fullPath), mime };
}

const server = http.createServer((req, res) => traceContext.run(randomUUID(), () => {
  const reqAbort = new AbortController();
  return abortContext.run(reqAbort, async () => {
  let trace: TraceEntry | undefined;
  let unregisterAbort: (() => void) | undefined;
  res.on('close', () => { if (!res.writableEnded && !reqAbort.signal.aborted) reqAbort.abort(); });
  try {
  if (req.headers.host !== `localhost:${PORT}` && req.headers.host !== `127.0.0.1:${PORT}`) {
    json(res, { error: 'Invalid host' }, 403); return;
  }
  if (req.headers.origin && ![`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`].includes(req.headers.origin)) {
    json(res, { error: 'Origin not allowed' }, 403); return;
  }
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const path = url.pathname;
  if (path === '/api/abort' && req.method === 'POST') {
    const body: Record<string, any> = await readBody(req).catch(() => ({}));
    const aborted = abortActiveControllers(typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : undefined);
    json(res, { ok: true, aborted }); return;
  }
  if (req.method === 'POST' && /^\/api\/(sessions|pipeline|tools)(\/|$)/.test(path)) {
    const sessMatch = path.match(/^\/api\/sessions\/([\w-]+)/);
    unregisterAbort = registerActiveController(sessMatch ? sessMatch[1] : '__global__', reqAbort);
    trace = diagnostics.begin(traceContext.getStore()!, `${req.method} ${path}`);
    res.on('finish', () => { if (trace?.status === 'running') diagnostics.finish(trace.id, { status: res.statusCode < 400 ? 'success' : 'error' }); });
  }
  if (path === '/api/diagnostics' && req.method === 'GET') { json(res, diagnostics.list()); return; }
  if (path === '/api/diagnostics' && req.method === 'DELETE') { diagnostics.clear(); json(res, { ok: true }); return; }
  if (path === '/api/diagnostics/export' && req.method === 'GET') { json(res, diagnostics.export()); return; }
  if (path.startsWith('/api/diagnostics/') && req.method === 'GET') {
    const entry = diagnostics.get(path.slice('/api/diagnostics/'.length));
    json(res, entry || { error: 'Trace not found' }, entry ? 200 : 404); return;
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // === STATUS ===
  if (path === '/api/status' && req.method === 'GET') {
    const cfg = getConfig();
    const popts = getEffectivePipelineOptions();
    const startupSteps = popts.useTwoCallStartup
      ? ['bootstrap-world', 'generate-opening']
      : ['generate-world', 'generate-characters', 'initialize-player', 'generate-locations', 'initialize-scene'];
    const replySteps = [
      'retrieve-context',
      'generate-reply',
      'update-framework',
      ...(popts.enableReconcileEquipment ? ['reconcile-equipment'] : []),
      ...(popts.reviewMode !== 'off' ? ['review-turn'] : []),
      'summarize-if-needed',
      'commit',
    ];
    json(res, {
      status: 'ok', version: '0.2.0',
      models: Object.keys(cfg.models),
      toolModels: cfg.toolModels,
      pipelineOptions: popts,
      pipelines: { startup: startupSteps, reply: replySteps },
      session: sessionState,
    });
    return;
  }

  // === CONFIG (hot-reload) ===
  if (path === '/api/config' && req.method === 'GET') {
    json(res, publicConfig());
    return;
  }

  if (path === '/api/image-config' && req.method === 'GET') {
    const cfg = getConfig();
    const conns = Object.entries(cfg.connections || {}).map(([id, c]) => ({
      id, name: c.name, provider: c.provider, baseUrl: c.baseUrl, hasKey: Boolean(c.apiKey),
    }));
    json(res, { imageGen: normalizeImageGenConfig(cfg.imageGen), connections: conns });
    return;
  }

  if (path === '/api/image-config' && req.method === 'PUT') {
    const body = await readBody(req);
    const nextImgCfg = ImageGenConfigSchema.parse(body);
    const cfg = rawConfig();
    cfg.imageGen = nextImgCfg;
    saveRawConfig(cfg);
    json(res, { ok: true, imageGen: normalizeImageGenConfig(cfg.imageGen) });
    return;
  }

  if (path === '/api/images/generate' && req.method === 'POST') {
    const body = z.object({
      prompt: z.string().trim().min(1).max(8000),
      styleId: z.string().max(80).optional(),
      provider: z.enum(['openai-responses', 'google-gemini', 'alibaba-chat', 'openai-images']).optional(),
      modelId: z.string().max(200).optional(),
      connection: z.string().max(120).optional(),
      size: z.string().max(40).optional(),
      quality: z.enum(['low', 'medium', 'high']).optional(),
    }).parse(await readBody(req));
    const cfg = getConfig();
    const imgCfg = normalizeImageGenConfig(cfg.imageGen);
    const style = body.styleId ? imgCfg.styles.find(s => s.id === body.styleId) : undefined;
    const finalPrompt = style ? `${style.prompt}\n\n${body.prompt}` : body.prompt;
    const imgTrace = diagnostics.begin(traceContext.getStore() || randomUUID(), 'image-generate', body.modelId || imgCfg.modelId);
    try {
      const result = await generatePortraitImage({
        config: cfg,
        prompt: finalPrompt,
        provider: body.provider,
        modelId: body.modelId,
        connection: body.connection,
        size: body.size,
        quality: body.quality,
        timeoutMs: Math.max(150_000, getEffectiveTimeoutMs()),
        signal: abortContext.getStore()?.signal,
        observe: (event: any) => diagnostics.update(
          imgTrace.id,
          event.kind === 'request' ? { endpoint: event.endpoint, request: event.data } : { endpoint: event.endpoint, response: event.data },
          event.secrets || [],
        ),
      });
      diagnostics.finish(imgTrace.id, { status: 'success', reply: `Generated ${result.mimeType} portrait in ${result.latencyMs}ms` });
      json(res, { ok: true, ...result, prompt: finalPrompt });
    } catch (err: any) {
      const msg = err?.message || String(err);
      diagnostics.finish(imgTrace.id, { status: 'error', error: msg });
      json(res, { ok: false, error: msg }, 502);
    }
    return;
  }

  if (path === '/api/config' && req.method === 'PATCH') {
    const body = await readBody(req);
    updateConfig(body);
    json(res, { ok: true, message: 'Config updated — changes apply immediately' });
    return;
  }

  if (path === '/api/connections' && req.method === 'GET') {
    json(res, { connections: publicConfig().connections, nativeUrls }); return;
  }
  const connectionMatch = path.match(/^\/api\/connections\/([\w-]+)(\/models)?$/);
  if (connectionMatch) {
    const id = connectionMatch[1], config = rawConfig();
    if (connectionMatch[2] && req.method === 'GET') { json(res, await modelCaller.discover(id)); return; }
    if (!connectionMatch[2] && req.method === 'PUT') {
      const body = await readBody(req);
      const profile = ConnectionSchema.parse({ ...body, apiKey: body.apiKey ?? config.connections?.[id]?.apiKey ?? '' });
      config.connections![id] = profile; saveRawConfig(config); json(res, { ok: true }); return;
    }
    if (!connectionMatch[2] && req.method === 'DELETE') {
      if (Object.values(config.models).some(model => model.connection === id)) throw new Error('Reassign or remove models using this connection first');
      delete config.connections![id]; saveRawConfig(config); json(res, { ok: true }); return;
    }
  }
  const modelTestMatch = path.match(/^\/api\/models\/(.+)\/test$/);
  if (modelTestMatch && req.method === 'POST') {
    const id = decodeURIComponent(modelTestMatch[1]);
    const config = getConfig();
    const modelCfg = config.models[id];
    if (!modelCfg) { json(res, { ok: false, error: `Unknown model: ${id}` }, 404); return; }
    const started = Date.now();
    const trace = diagnostics.begin(randomUUID(), 'model-test', id);
    try {
      const result = await modelCaller.call(id, [{ role: 'user', content: 'Hello' }], {
        maxTokens: 2048,
        thinkingLevel: modelCfg.reasoning ? 'low' : 'off',
        temperature: 0.2,
        stream: false,
        timeoutMs: 30000,
        observe: event => diagnostics.update(
          trace.id,
          event.kind === 'request'
            ? { endpoint: event.endpoint, request: event.data }
            : { endpoint: event.endpoint, response: event.data },
          event.secrets || [],
        ),
      });
      const latencyMs = Date.now() - started;
      diagnostics.finish(trace.id, {
        status: 'success',
        reply: result.content,
        reasoning: result.reasoning,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      });
      json(res, {
        ok: true,
        model: id,
        modelId: modelCfg.modelId || id,
        latencyMs,
        reply: (result.content || '').slice(0, 300),
        reasoning: (result.reasoning || '').slice(0, 200),
      });
    } catch (err: any) {
      const latencyMs = Date.now() - started;
      const msg = err?.message || String(err);
      diagnostics.finish(trace.id, { status: 'error', error: msg });
      json(res, { ok: false, model: id, modelId: modelCfg.modelId || id, latencyMs, error: msg }, 502);
    }
    return;
  }

  const modelEditMatch = path.match(/^\/api\/models\/(.+)$/);
  if (modelEditMatch && ['PUT','DELETE'].includes(req.method || '')) {
    const id = decodeURIComponent(modelEditMatch[1]), config = rawConfig();
    if (req.method === 'PUT') {
      const model = z.object({ modelId: z.string().min(1).max(200), connection: z.string(),
        context: z.number().int().min(1024).max(10000000).default(100000), reasoning: z.boolean().default(false) }).parse(await readBody(req));
      const connection = config.connections?.[model.connection];
      if (!connection) throw new Error('Unknown connection');
      config.models[id] = { ...model, endpoint: connection.provider, input: ['text'] };
    } else {
      if (Object.values(config.toolModels).includes(id)) throw new Error('Reassign tools using this model first');
      delete config.models[id];
    }
    saveRawConfig(config); json(res, { ok: true }); return;
  }

  // === SESSION STATE ({{user}}, etc.) ===
  if (path === '/api/session' && req.method === 'GET') {
    json(res, sessionState);
    return;
  }

  if (path === '/api/session' && req.method === 'PATCH') {
    const body = await readBody(req);
    Object.assign(sessionState, body);
    json(res, { ok: true, session: sessionState });
    return;
  }

  // === PRESETS ===
  if (path === '/api/presets' && req.method === 'GET') {
    const presets = allToolNames.map(t => {
      const p = loadPreset(t);
      return {
        toolName: t, name: p.name,
        promptCount: p.prompts.length,
        enabledCount: p.prompts.filter(pr => pr.enabled).length,
        modelOverride: p.modelOverride,
        temperature: p.temperature,
      };
    });
    json(res, presets);
    return;
  }

  const presetGetMatch = path.match(/^\/api\/presets\/([a-z-]+)$/);
  if (presetGetMatch && req.method === 'GET') {
    json(res, loadPreset(presetGetMatch[1]));
    return;
  }

  if (presetGetMatch && req.method === 'PUT') {
    const toolName = presetGetMatch[1];
    const body = await readBody(req);
    const reason = (url.searchParams.get('reason') || 'edit').slice(0, 32);
    savePreset(toolName, body as Preset, reason);
    json(res, { ok: true, historyCount: loadPresetHistory(toolName).length });
    return;
  }

  const presetHistoryMatch = path.match(/^\/api\/presets\/([a-z-]+)\/history$/);
  if (presetHistoryMatch && req.method === 'GET') {
    const toolName = presetHistoryMatch[1];
    if (!allToolNames.includes(toolName)) { json(res, { error: 'Unknown tool' }, 404); return; }
    const versions = loadPresetHistory(toolName).map((entry, index) => ({
      index,
      savedAt: entry.savedAt,
      reason: entry.reason,
      name: entry.preset.name,
      promptCount: entry.preset.prompts.length,
      enabledCount: entry.preset.prompts.filter(pr => pr.enabled).length,
      temperature: entry.preset.temperature,
      updatedAt: entry.preset.updatedAt,
      promptNames: entry.preset.promptOrder
        .map(pid => entry.preset.prompts.find(pr => pr.identifier === pid)?.name || pid)
        .slice(0, 8),
    }));
    json(res, { toolName, versions });
    return;
  }

  const presetRestoreMatch = path.match(/^\/api\/presets\/([a-z-]+)\/history\/(\d+)\/restore$/);
  if (presetRestoreMatch && req.method === 'POST') {
    const toolName = presetRestoreMatch[1];
    const index = Number(presetRestoreMatch[2]);
    if (!allToolNames.includes(toolName)) { json(res, { error: 'Unknown tool' }, 404); return; }
    const history = loadPresetHistory(toolName);
    const target = history[index];
    if (!target) { json(res, { error: 'History variation not found' }, 404); return; }
    const restored: Preset = JSON.parse(JSON.stringify(target.preset));
    savePreset(toolName, restored, 'restore');
    json(res, { ok: true, preset: loadPreset(toolName), historyCount: loadPresetHistory(toolName).length });
    return;
  }

  const promptPatchMatch = path.match(/^\/api\/presets\/([a-z-]+)\/prompts\/([^/]+)$/);
  if (promptPatchMatch && req.method === 'PATCH') {
    const toolName = promptPatchMatch[1];
    const identifier = decodeURIComponent(promptPatchMatch[2]);
    const body = await readBody(req);
    const preset = loadPreset(toolName);
    const item = preset.prompts.find(p => p.identifier === identifier);
    if (!item) { json(res, { error: 'Prompt not found' }, 404); return; }
    Object.assign(item, body);
    savePreset(toolName, preset);
    json(res, item);
    return;
  }

  const promptAddMatch = path.match(/^\/api\/presets\/([a-z-]+)\/prompts$/);
  if (promptAddMatch && req.method === 'POST') {
    const toolName = promptAddMatch[1];
    const body = await readBody(req) as Partial<PromptItem>;
    const preset = loadPreset(toolName);
    const newItem: PromptItem = {
      identifier: body.identifier || `custom-${Date.now()}`,
      name: body.name || 'Custom Prompt',
      role: body.role || 'user',
      content: body.content || '',
      enabled: body.enabled ?? true,
      order: body.order ?? preset.prompts.length,
    };
    preset.prompts.push(newItem);
    preset.promptOrder.push(newItem.identifier);
    savePreset(toolName, preset);
    json(res, newItem);
    return;
  }

  if (promptPatchMatch && req.method === 'DELETE') {
    const toolName = promptPatchMatch[1];
    const identifier = decodeURIComponent(promptPatchMatch[2]);
    const preset = loadPreset(toolName);
    preset.prompts = preset.prompts.filter(p => p.identifier !== identifier);
    preset.promptOrder = preset.promptOrder.filter(id => id !== identifier);
    savePreset(toolName, preset);
    json(res, { ok: true });
    return;
  }

  const orderMatch = path.match(/^\/api\/presets\/([a-z-]+)\/order$/);
  if (orderMatch && req.method === 'PUT') {
    const toolName = orderMatch[1];
    const body = await readBody(req);
    const preset = loadPreset(toolName);
    preset.promptOrder = body.order as string[];
    savePreset(toolName, preset);
    json(res, { ok: true });
    return;
  }

  // === WORLD STATE ===
  if (path === '/api/sessions' && req.method === 'GET') { json(res, store.list()); return; }
  if (path === '/api/sessions' && req.method === 'POST') {
    json(res, await engine.create(NewSession.parse(await readBody(req))), 201); return;
  }
  // === STREAMING TURN (SSE) ===
  const streamTurnMatch = path.match(/^\/api\/sessions\/([\w-]+)\/turns\/stream$/);
  if (streamTurnMatch && req.method === 'POST') {
    const id = streamTurnMatch[1];
    const body = z.object({ userAction: z.string().trim().min(1).max(500000), revision: z.number().int().nonnegative() }).parse(await readBody(req));
    const before = store.get(id);
    if (before.revision !== body.revision) { json(res, { error: 'Session changed; reload before retrying' }, 409); return; }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
    });
    const sendSse = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let replyTraceId: string | null = null;
    let replyTraceDone = false;
    try {
      const turns = store.turns(id, before.summarizedThrough - 1);
      const memories = store.memories(id);
      const context = buildContext(before, turns, memories, body.userAction);
      const preset = loadPreset('generate-reply');
      const modelName = preset.modelOverride || modelCaller.resolveToolModel('generate-reply');
      const mergedVars = { ...sessionState, ...context.variables, user: context.variables.user || sessionState.user || 'User' };
      const messages = assemblePrompt(preset, mergedVars);
      await assertPromptWithinTokenLimit('generate-reply', preset, messages);

      const replyTrace = diagnostics.begin(traceContext.getStore() || randomUUID(), 'generate-reply');
      replyTraceId = replyTrace.id;
      diagnostics.update(replyTrace.id, { model: modelName });
      sendSse('status', { stage: 'generate-reply', model: modelName });

      const currentCfg = getConfig();
      const usePresetPrefill = preset.geminiPrefill?.useCustom === true ||
        (preset.geminiPrefill?.useCustom === undefined && preset.geminiPrefill?.enabled !== undefined);
      const rawEffectivePrefill = usePresetPrefill ? preset.geminiPrefill : currentCfg.geminiPrefillDefaults;
  const effectivePrefill = rawEffectivePrefill?.preFunctionMessage
    ? {
        ...rawEffectivePrefill,
        preFunctionMessage: assemblePrompt({ ...preset, prompts: [{ identifier: 'prefunc', name: 'PreFunc', role: 'assistant', content: rawEffectivePrefill.preFunctionMessage, enabled: true, order: 0 }], promptOrder: ['prefunc'] }, mergedVars)[0].content,
      }
    : rawEffectivePrefill;

      const callResult = await modelCaller.callStream(
        modelName,
        messages,
        {
          observe: event => diagnostics.update(replyTrace.id, { endpoint: event.endpoint, [event.kind]: event.data }, event.secrets),
          temperature: preset.temperature ?? 1.0,
          maxTokens: preset.maxTokens ?? 8192,
          responseFormat: 'text',
          topP: preset.topP, topK: preset.topK, thinkingLevel: preset.thinkingLevel,
          includeReasoning: preset.includeReasoning ?? false, showReplyPrefix: preset.showReplyPrefix ?? false,
          safetyThreshold: preset.safetyThreshold,
          useSpaceBypass: false,
          geminiPrefill: effectivePrefill,
          timeoutMs: getEffectiveTimeoutMs(),
          signal: abortContext.getStore()?.signal,
          startReplyWith: preset.startReplyWith ? assemblePrompt({ ...preset, prompts: [{ identifier: 'prefix', name: 'Prefix', role: 'assistant', content: preset.startReplyWith, enabled: true, order: 0 }], promptOrder: ['prefix'] }, mergedVars)[0].content : undefined,
        },
        (evt) => {
          let txt = evt.text;
          if (txt.includes('\u3164')) txt = txt.split('\u3164').join(' ');
          if (preset.replaceUserSpaces) {
            const ch = preset.userSpaceChar || '\u3164';
            if (ch && ch !== ' ' && ch !== '\u3164') txt = txt.split(ch).join(' ');
          }
          sendSse(evt.type, { text: txt });
        }
      );

      let { content, reasoning } = callResult;
      if (content.includes('\u3164')) content = content.split('\u3164').join(' ');
      if (reasoning.includes('\u3164')) reasoning = reasoning.split('\u3164').join(' ');
      if (preset.replaceUserSpaces) {
        const ch = preset.userSpaceChar || '\u3164';
        if (ch && ch !== ' ' && ch !== '\u3164') {
          content = content.split(ch).join(' ');
          reasoning = reasoning.split(ch).join(' ');
        }
      }
      if (
        callResult.thoughtSignature &&
        callResult.thoughtSignature.length <= MAX_AUTO_HARVEST_SIGNATURE_LENGTH &&
        effectivePrefill?.autoHarvestToPool
      ) {
        const existing = parseSignaturePool(effectivePrefill.signaturePool);
        if (!existing.includes(callResult.thoughtSignature)) {
          const nextPool = [...existing, callResult.thoughtSignature].join('\n');
          if (usePresetPrefill && preset.geminiPrefill) {
            preset.geminiPrefill.signaturePool = nextPool;
            try { savePreset('generate-reply', preset); } catch {}
          } else {
            try { updateConfig({ geminiPrefillDefaults: { ...(currentCfg.geminiPrefillDefaults || {}), signaturePool: nextPool } }); } catch {}
          }
        }
      }
      recordRunWarnings('generate-reply', callResult.warnings);
      const warningNote = callResult.warnings?.length ? `[Warnings]\n${callResult.warnings.join('\n')}` : '';
      diagnostics.update(replyTrace.id, { reply: content, reasoning: [reasoning, warningNote].filter(Boolean).join('\n\n'), tokensIn: callResult.tokensIn, tokensOut: callResult.tokensOut });
      diagnostics.finish(replyTrace.id, { status: 'success', output: content });
      replyTraceDone = true;

      sendSse('reply_done', { narrative: content, reasoning });
      const committed = await engine.commitStreamedTurn(
        id,
        body.userAction,
        body.revision,
        content,
        { in: callResult.tokensIn, out: callResult.tokensOut },
        (stage) => sendSse('status', { stage })
      );
      const warnings = consumeRunWarnings();
      sendSse('done', warnings.length ? { ...committed, warnings } : committed);
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (replyTraceId && !replyTraceDone) {
        diagnostics.finish(replyTraceId, { status: 'error', error: errMsg });
      }
      sendSse('error', { error: errMsg });
    }
    res.end();
    return;
  }

  // === SWITCH TURN VARIANT (SWIPE) ===
  const variantMatch = path.match(/^\/api\/sessions\/([\w-]+)\/turns\/(\d+)\/variant$/);
  if (variantMatch && req.method === 'POST') {
    const id = variantMatch[1], seq = Number(variantMatch[2]);
    const body = z.object({ revision: z.number().int().nonnegative(), variantIndex: z.number().int().nonnegative() }).parse(await readBody(req));
    json(res, await engine.switchVariant(id, body.revision, seq, body.variantIndex));
    return;
  }

  const editTurnMatch = path.match(/^\/api\/sessions\/([\w-]+)\/turns\/(\d+)$/);
  if (editTurnMatch && req.method === 'PUT') {
    const id = editTurnMatch[1], seq = Number(editTurnMatch[2]);
    const body = z.object({
      revision: z.number().int().nonnegative(),
      userAction: z.string().max(500000).optional(),
      narrative: z.string().max(500000).optional(),
    }).refine(v => v.userAction !== undefined || v.narrative !== undefined, 'Provide userAction or narrative').parse(await readBody(req));
    json(res, await engine.editTurn(id, body.revision, seq, { userAction: body.userAction, narrative: body.narrative }));
    return;
  }

  // === UPDATE SESSION STAT CONFIG (TUNE STATS / CELINE) ===
  const statCfgMatch = path.match(/^\/api\/sessions\/([\w-]+)\/stat-config$/);
  if (statCfgMatch && req.method === 'PUT') {
    const id = statCfgMatch[1];
    const body = z.object({ revision: z.number().int().nonnegative(), statConfig: SessionStatConfig }).parse(await readBody(req));
    json(res, await engine.updateStatConfig(id, body.revision, body.statConfig));
    return;
  }

  // === CELINE LIVE ADMIN COMMAND (PREVIEW + APPLY) ===
  const celineCmdMatch = path.match(/^\/api\/sessions\/([\w-]+)\/celine-(command|apply)$/);
  if (celineCmdMatch && req.method === 'POST') {
    const [, id, op] = celineCmdMatch;
    const body = await readBody(req);
    if (op === 'command') {
      const parsed = z.object({ command: z.string().trim().min(1) }).parse(body);
      const session = store.get(id);
      const turns = store.turns(id, session.summarizedThrough - 1);
      const memories = store.memories(id);
      const ctx = buildContext(session, turns, memories, parsed.command);
      const result = await executeToolWithPreset('celine-command', {
        ...ctx.variables,
        command: parsed.command,
        statConfig: session.statConfig,
      });
      const validated = CelineCommandPatch.parse(result.output);
      json(res, { summary: validated.summary, patch: validated });
      return;
    } else {
      const parsed = z.object({ revision: z.number().int().nonnegative(), patch: z.record(z.string(), z.unknown()), command: z.string().max(20000).optional() }).parse(body);
      json(res, await engine.applyCelineCommand(id, parsed.revision, parsed.patch, parsed.command || ''));
      return;
    }
  }

  // === SESSION MEMORIES / SUMMARIES CRUD ===
  const memRerollMatch = path.match(/^\/api\/sessions\/([\w-]+)\/memories\/([\w-]+)\/reroll$/);
  if (memRerollMatch && req.method === 'POST') {
    const [, sid, mid] = memRerollMatch;
    json(res, await engine.rerollMemory(sid, mid));
    return;
  }
  const memMatch = path.match(/^\/api\/sessions\/([\w-]+)\/memories\/([\w-]+)$/);
  if (memMatch && req.method === 'PUT') {
    const [, sid, mid] = memMatch;
    const body = z.object({
      summary: z.string().min(1).max(20000).optional(),
      keywords: z.array(z.string().min(1).max(150)).max(60).optional(),
    }).parse(await readBody(req));
    json(res, store.updateMemory(sid, mid, body));
    return;
  }
  if (memMatch && req.method === 'DELETE') {
    const [, sid, mid] = memMatch;
    const session = store.deleteMemory(sid, mid);
    json(res, { ok: true, session });
    return;
  }

  // === IMPORT SILLYTAVERN LOREBOOK INTO WORLD INFO ===
  const wiImportMatch = path.match(/^\/api\/sessions\/([\w-]+)\/world-info\/import-st$/);
  if (wiImportMatch && req.method === 'POST') {
    const sid = wiImportMatch[1];
    const body = await readBody(req);
    const { entries, skippedDisabled } = parseStLorebook(body.lorebook ?? body);
    const session = store.get(sid);
    const expectedRev = typeof body.revision === 'number' ? body.revision : session.revision;
    if (body.replace === true) {
      session.worldInfo = entries;
    } else {
      const existingById = new Map(session.worldInfo.map(e => [e.id, e]));
      for (const e of entries) existingById.set(e.id, e);
      session.worldInfo = [...existingById.values()];
    }
    session.revision++; session.updatedAt = new Date().toISOString();
    store.commit(session, expectedRev);
    json(res, { session, importedCount: entries.length, skippedDisabled });
    return;
  }

  // === CHAT EXPORT / IMPORT ===
  if (path === '/api/sessions/import' && req.method === 'POST') {
    const body = await readBody(req, 50_000_000);
    const imported = store.importSession(body);
    json(res, imported, 201);
    return;
  }
  const exportMatch = path.match(/^\/api\/sessions\/([\w-]+)\/export$/);
  if (exportMatch && req.method === 'GET') {
    const bundle = store.exportSession(exportMatch[1]);
    const slug = (bundle.session.name || 'chat').toLowerCase().replace(/[^a-z0-9\u0400-\u04ff]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'chat';
    res.setHeader('Content-Disposition', `attachment; filename="kuro-session-${slug}.json"`);
    json(res, bundle);
    return;
  }

  // === RETRY STAGE 2 STATE UPDATE ===
  const retryStateMatch = path.match(/^\/api\/sessions\/([\w-]+)\/turns\/(\d+)\/retry-state$/);
  if (retryStateMatch && req.method === 'POST') {
    const id = retryStateMatch[1], seq = Number(retryStateMatch[2]);
    const body = z.object({ revision: z.number().int().nonnegative() }).parse(await readBody(req));
    const result = await engine.retryStateUpdate(id, seq, body.revision);
    const warnings = consumeRunWarnings();
    json(res, warnings.length ? { ...result, warnings } : result);
    return;
  }

  const sessionMatch = path.match(/^\/api\/sessions\/([\w-]+)(?:\/(turns|end-scene|context|systems|initialize-player|history))?$/);
  if (sessionMatch) {
    const id = sessionMatch[1], operation = sessionMatch[2];
    if (operation === 'systems' && req.method === 'PATCH') {
      const body = z.object({ revision: z.number().int(), characters: z.array(Character).optional(), player: Character.optional(), events: z.array(Event).optional() }).strict().parse(await readBody(req));
      const session = store.get(id);
      if (body.characters) {
        if (body.characters.length !== session.characters.length || body.characters.some(c => !session.characters.some(old => old.id === c.id))) throw new Error('Character IDs must remain unchanged');
        session.characters = body.characters;
      }
      if (body.player) { session.player = body.player; session.user = body.player.name; if (typeof body.player.description === 'string') session.persona = body.player.description; }
      if (body.events) session.events = body.events;
      assertReferences(session); Session.parse(session);
      session.revision++; session.updatedAt = new Date().toISOString();
      store.commit(session, body.revision); json(res, session); return;
    }
    if (!operation && req.method === 'GET') {
      json(res, { session: store.get(id), turns: store.turns(id, -1, false), memories: store.memories(id), checkpoints: store.history(id) }); return;
    }
    if (!operation && req.method === 'DELETE') {
      if (engine.isBusy(id)) throw new Error('Session is busy');
      store.delete(id);
      json(res, { ok: true, id }); return;
    }
    if (operation === 'history' && req.method === 'POST') {
      const body = z.object({ revision: z.number().int().nonnegative(), sequence: z.number().int().nonnegative(),
        operation: z.enum(['fork', 'delete-user', 'delete-reply', 'regenerate']), phase: z.enum(['before', 'after']).default('after'),
        name: z.string().trim().min(1).max(300).optional(), userAction: z.string().trim().min(1).max(500000).optional() }).strict().parse(await readBody(req));
      const updated = await engine.historyAction(id, body.revision, body.sequence, body.operation, body.phase, body.name, body.userAction);
      const warnings = consumeRunWarnings();
      json(res, warnings.length ? { ...updated, warnings } : updated); return;
    }
    if (!operation && req.method === 'PATCH') {
      const body = z.object({ revision: z.number().int(), settings: ContextSettings.optional(),
        worldInfo: z.array(WorldInfo).optional(), user: z.string().min(1).max(300).optional() }).strict().parse(await readBody(req));
      const session = store.get(id);
      if (body.settings) session.settings = body.settings;
      if (body.worldInfo) session.worldInfo = body.worldInfo;
      if (body.user) { session.user = body.user; session.player.name = body.user; }
      assertReferences(session);
      session.revision++; session.updatedAt = new Date().toISOString();
      store.commit(session, body.revision); json(res, session); return;
    }
    if (operation === 'initialize-player' && req.method === 'POST') {
      const body = z.object({ revision: z.number().int().nonnegative() }).parse(await readBody(req));
      json(res, await engine.initializePlayer(id, body.revision)); return;
    }
    if (operation === 'turns' && req.method === 'POST') {
      const body = z.object({ userAction: z.string().trim().min(1).max(500000), revision: z.number().int().nonnegative() }).parse(await readBody(req));
      const result = await engine.reply(id, body.userAction, body.revision);
      const warnings = consumeRunWarnings();
      json(res, warnings.length ? { ...result, warnings } : result); return;
    }
    if (operation === 'end-scene' && req.method === 'POST') {
      const body = z.object({ revision: z.number().int().nonnegative() }).parse(await readBody(req));
      json(res, await engine.endScene(id, body.revision)); return;
    }
    if (operation === 'context' && req.method === 'GET') {
      const session = store.get(id);
      const tool = url.searchParams.get('tool') || 'generate-reply';
      const tokParam = (url.searchParams.get('tokenizer') || 'auto') as TokenizerKind;
      const context = buildContext(session, store.turns(id, session.summarizedThrough - 1), store.memories(id), url.searchParams.get('action') || '');
      const messages = assemblePrompt(loadPreset(tool), context.variables);
      const tokenUsage = await buildContextTokenReport(tool, messages, context.variables, tokParam);
      json(res, { ...context, messages, tokenUsage, isSample: false }); return;
    }
  }
  // === VARIABLE FORMATS & SAMPLE PREVIEW ===
  if (path === '/api/variable-formats' && req.method === 'GET') {
    json(res, { config: loadVariableFormatConfig(), defaults: DEFAULT_VARIABLE_TAGS });
    return;
  }
  if (path === '/api/variable-formats' && req.method === 'PUT') {
    const body = z.object({
      defaultMode: z.enum(['xml', 'text', 'json']).default('xml'),
      overrides: z.record(z.string(), z.object({
        tag: z.string().max(80).optional(),
        prefix: z.string().max(1000).optional(),
        suffix: z.string().max(1000).optional(),
        mode: z.enum(['xml', 'text', 'json']).optional(),
      })).default({}),
    }).parse(await readBody(req));
    json(res, { config: saveVariableFormatConfig(body), defaults: DEFAULT_VARIABLE_TAGS });
    return;
  }
  if (path === '/api/variable-formats/reset' && req.method === 'POST') {
    json(res, { config: saveVariableFormatConfig(createDefaultVariableFormatConfig()), defaults: DEFAULT_VARIABLE_TAGS });
    return;
  }
  if (path === '/api/variables/sample' && req.method === 'GET') {
    const tool = url.searchParams.get('tool') || 'generate-reply';
    const tokParam = (url.searchParams.get('tokenizer') || 'auto') as TokenizerKind;
    const sample = createSampleSessionData();
    const context = buildContext(sample.session, sample.turns, sample.memories, url.searchParams.get('action') || sample.action);
    const messages = assemblePrompt(loadPreset(tool), context.variables);
    const tokenUsage = await buildContextTokenReport(tool, messages, context.variables, tokParam);
    json(res, { ...context, messages, tokenUsage, isSample: true });
    return;
  }
  if (path === '/api/world' && req.method === 'GET') {
    const world = db.get('SELECT * FROM worlds ORDER BY updated_at DESC LIMIT 1');
    const characters = db.all('SELECT * FROM characters');
    const locations = db.all('SELECT * FROM locations');
    json(res, { world, characters, locations });
    return;
  }

  // === PIPELINE: startup ===
  if (path === '/api/pipeline/startup' && req.method === 'POST') {
    const body = await readBody(req);
    const { humanRequest, userCharacter } = body;
    if (!humanRequest) { json(res, { error: 'humanRequest required' }, 400); return; }

    // Update session user if provided
    if (userCharacter) sessionState.user = userCharacter;

    const cfg = getConfig();
    const pipeline = getPipeline('startup', cfg);
    const runner = new PipelineRunner(async (toolName, input) => {
      return executeToolWithPreset(toolName, input as Record<string, string>);
    });

    try {
      const result = await runner.run(pipeline, { humanRequest, userCharacter: userCharacter || '', user: sessionState.user });

      if (result.finalContext['generate-world']) {
        const w = result.finalContext['generate-world'];
        db.run(
          `INSERT OR REPLACE INTO worlds (id, name, setting, lore, rules, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`,
          [w.id ?? 'default', w.name ?? 'Untitled', w.setting ?? '', w.lore ?? '', JSON.stringify(w.rules ?? [])]
        );
      }

      json(res, result);
    } catch (err: any) {
      json(res, { error: err.message }, 500);
    }
    return;
  }

  // === PIPELINE: reply ===
  if (path === '/api/pipeline/reply' && req.method === 'POST') {
    const body = await readBody(req);
    const { userAction } = body;
    if (!userAction) { json(res, { error: 'userAction required' }, 400); return; }

    const cfg = getConfig();
    const pipeline = getPipeline('reply', cfg);
    const runner = new PipelineRunner(async (toolName, input) => {
      return executeToolWithPreset(toolName, input as Record<string, string>);
    });

    try {
      const result = await runner.run(pipeline, {
        userAction,
        user: sessionState.user,
        worldState: body.worldState || '{}',
        characters: body.characters || '{}',
        currentStats: body.currentStats || '{}',
        currentWorld: body.currentWorld || '{}',
        currentRelationships: body.currentRelationships || '{}',
      });
      json(res, result);
    } catch (err: any) {
      json(res, { error: err.message }, 500);
    }
    return;
  }

  // === SINGLE TOOL ===
  const toolMatch = path.match(/^\/api\/tool\/([a-z-]+)$/);
  if (toolMatch && req.method === 'POST') {
    const toolName = toolMatch[1];
    const body = await readBody(req);
    try {
      const result = await executeToolWithPreset(toolName, body as Record<string, string>);
      json(res, result);
    } catch (err: any) {
      json(res, { error: err.message }, 500);
    }
    return;
  }

  // === DICE ===
  if (path === '/api/roll' && req.method === 'POST') {
    const body = await readBody(req);
    const notation = body.notation || '1d20';
    const match = notation.match(/^(\d+)d(\d+)$/i);
    if (!match) { json(res, { error: 'Invalid notation' }, 400); return; }
    const count = parseInt(match[1]);
    const sides = parseInt(match[2]);
    const rolls = Array.from({ length: count }, () => Math.floor(Math.random() * sides) + 1);
    const total = rolls.reduce((a, b) => a + b, 0);
    const isCrit = sides === 20 && count === 1;
    json(res, {
      notation, rolls, total,
      critLabel: isCrit ? (rolls[0] === 20 ? 'CRITICAL SUCCESS' : rolls[0] === 1 ? 'CRITICAL FAILURE' : null) : null,
    });
    return;
  }

  // === MODELS ===
  if (path === '/api/models' && req.method === 'GET') {
    const cfg = getConfig();
    json(res, { models: cfg.models, toolAssignments: cfg.toolModels });
    return;
  }

  // === PERSONAS ===
  const personasPath = resolve(dirname(process.env.KURO_DB_PATH || resolve(PROJECT_ROOT, 'data/kuro-engine.db')), 'personas.json');
  const readPersonas = (): Array<{ id: string; name: string; description: string; tags?: string[]; avatar?: string; dialogueColor?: string; createdAt: string; updatedAt: string }> => {
    if (!existsSync(personasPath)) return [];
    try { const arr = JSON.parse(readFileSync(personasPath, 'utf8')); return Array.isArray(arr) ? arr : []; } catch { return []; }
  };
  const writePersonas = (items: any[]) => {
    const dir = dirname(personasPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(personasPath, JSON.stringify(items, null, 2));
  };
  const PersonaTags = z.array(z.string().trim().min(1).max(40)).max(12).default([]);
  if (path === '/api/personas' && req.method === 'GET') {
    json(res, readPersonas());
    return;
  }
  if (path === '/api/personas' && req.method === 'POST') {
    const body = await readBody(req);
    const parsed = z.object({
      name: z.string().min(1).max(300),
      description: z.string().default(''),
      tags: PersonaTags,
      avatar: z.string().max(400000).optional(),
      dialogueColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal('')).optional(),
    }).parse(body);
    const now = new Date().toISOString();
    const item = {
      id: randomUUID(),
      name: parsed.name.trim(),
      description: parsed.description,
      tags: parsed.tags,
      ...(parsed.avatar ? { avatar: parsed.avatar } : {}),
      ...(parsed.dialogueColor ? { dialogueColor: parsed.dialogueColor } : {}),
      createdAt: now,
      updatedAt: now,
    };
    const list = readPersonas();
    list.push(item);
    writePersonas(list);
    json(res, item, 201);
    return;
  }
  const personaMatch = path.match(/^\/api\/personas\/([^/]+)$/);
  if (personaMatch && req.method === 'PUT') {
    const body = await readBody(req);
    const parsed = z.object({
      name: z.string().min(1).max(300),
      description: z.string().default(''),
      tags: PersonaTags,
      avatar: z.string().max(400000).optional(),
      dialogueColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).or(z.literal('')).optional(),
    }).parse(body);
    const list = readPersonas();
    const idx = list.findIndex(p => p.id === personaMatch[1]);
    if (idx < 0) { json(res, { error: 'Persona not found' }, 404); return; }
    const nextItem = { ...list[idx], name: parsed.name.trim(), description: parsed.description, tags: parsed.tags, updatedAt: new Date().toISOString() };
    if (parsed.avatar !== undefined) {
      if (parsed.avatar) nextItem.avatar = parsed.avatar;
      else delete nextItem.avatar;
    }
    if (parsed.dialogueColor !== undefined) {
      if (parsed.dialogueColor) nextItem.dialogueColor = parsed.dialogueColor;
      else delete nextItem.dialogueColor;
    }
    list[idx] = nextItem;
    writePersonas(list);
    json(res, list[idx]);
    return;
  }
  if (personaMatch && req.method === 'DELETE') {
    const list = readPersonas().filter(p => p.id !== personaMatch[1]);
    writePersonas(list);
    json(res, { ok: true });
    return;
  }

  // === CELINE PRE-LAUNCH VERIFICATION ===
  if (path === '/api/sessions/verify' && req.method === 'POST') {
    const body = await readBody(req);
    const parsed = z.object({
      humanRequest: z.string().min(1),
      user: z.string().min(1).max(300).default('User'),
      userCharacter: z.string().default(''),
      mode: z.enum(['rpg-lite', 'normal']).default('rpg-lite'),
    }).parse(body);
    const verifyUserTurn = [
      `Selected Simulation Mode: ${parsed.mode}`,
      `Command & Request:\n${parsed.humanRequest}`,
      parsed.userCharacter ? `Admin Persona (${parsed.user}):\n${parsed.userCharacter}` : `Admin Persona: ${parsed.user}`,
    ].join('\n\n');
    const chatHistory = [
      { role: 'assistant', content: CELINE_INTRO_MESSAGE },
      { role: 'user', content: verifyUserTurn },
    ];
    const result = await executeToolWithPreset('celine-verify', { ...parsed, chatHistory });
    json(res, result.output);
    return;
  }

  // === GEMINI THOUGHT SIGNATURES ===
  if (path === '/api/signatures' && req.method === 'GET') {
    json(res, loadSignatureCache());
    return;
  }
  if (path === '/api/signatures' && req.method === 'DELETE') {
    clearSignatureCache();
    json(res, { ok: true });
    return;
  }
  if (path === '/api/signatures/protobuf' && req.method === 'POST') {
    const body = await readBody(req);
    const kind = body.type === 'tink' ? 'tink' : 'gemini';
    json(res, { signature: generateProtobufThoughtSignature(kind) });
    return;
  }
  if (path === '/api/signatures/fetch' && req.method === 'POST') {
    const body = await readBody(req);
    const modelName = String(body.model || modelCaller.resolveToolModel('generate-reply'));
    const result = await modelCaller.fetchSignature(modelName);
    json(res, result);
    return;
  }

  // === STATIC ===
  if (path === '/kuro-engine') {
    res.writeHead(302, { Location: '/kuro-engine/' });
    res.end();
    return;
  }
  const vendors: Record<string,string> = {
    '/vendor/marked.js': 'node_modules/marked/lib/marked.umd.js',
    '/vendor/purify.js': 'node_modules/dompurify/dist/purify.min.js',
    '/kuro-engine/': 'public/index.html',
    '/kuro-engine/manifest.webmanifest': 'public/manifest.webmanifest',
    '/kuro-engine/sw.js': 'public/sw.js',
  };
  const staticPath = vendors[path] || (path === '/' ? 'public/index.html' : `public${path}`);
  const file = serveStatic(staticPath);
  if (file) {
    const headers: Record<string, string> = { 'Content-Type': file.mime };
    if (path === '/kuro-engine/sw.js') headers['Service-Worker-Allowed'] = '/kuro-engine/';
    res.writeHead(200, headers);
    res.end(file.content);
    return;
  }

  json(res, { error: 'Not found' }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Request failed';
    if (trace) diagnostics.finish(trace.id, { status: 'error', error: message, output: error instanceof z.ZodError ? error.issues : undefined });
    const status = error instanceof z.ZodError ? 400 : message.includes('busy') || message.includes('Session changed') ||
      message.includes('No state checkpoint') || message.includes('opening has no earlier state') ? 409 :
      message === 'Session not found' || message === 'Turn not found' || message === 'Variant not found' ? 404 : 500;
    const concise = error instanceof z.ZodError ? error.issues.map(issue => `${issue.path.join('.') || 'Input'}: ${issue.message}`).join('; ') : message;
    if (!res.writableEnded) json(res, { error: concise, traceId: trace?.id, runId: trace?.runId }, status);
  } finally {
    if (trace?.status === 'running') {
      diagnostics.finish(trace.id, {
        status: reqAbort.signal.aborted ? 'error' : (res.statusCode < 400 ? 'success' : 'error'),
        ...(reqAbort.signal.aborted ? { error: 'Generation stopped / connection closed' } : {}),
      });
    }
    unregisterAbort?.();
  }
  });
}));

function json(res: http.ServerResponse, data: any, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req: http.IncomingMessage, maxBytes = 10_000_000): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxBytes) { reject(new Error('Request body too large')); req.pause(); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { reject(new Error('Invalid JSON request')); }
    });
    req.on('error', reject);
  });
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`KuroEngine v0.2.0 on http://localhost:${PORT}`);
  console.log(`Presets: ${allToolNames.length} tools`);
  console.log(`Config hot-reload enabled`);
});

function shutdown() { server.close(() => { db.close(); process.exit(0); }); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
