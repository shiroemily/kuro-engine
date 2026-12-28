import { providerFetch } from './connections.js';
import type { ProviderObserver } from '../diagnostics.js';
import { processReply } from './reply.js';
import {
  PREFILL_TOOL_NAME,
  buildPrefillToolDeclaration,
  cacheThoughtSignature,
  resolveThoughtSignature,
  StreamingReasoningSplitter,
  type GeminiPrefillConfig,
} from './prefill.js';
import { decodeAgeMask } from './reply.js';
/**
 * Gemini Provider for KuroEngine
 * Ported from ai-textrpg, based on SillyTavern's implementation
 * 
 * Features:
 * - Reasoning/thinking support
 * - Function calling (tool declarations)
 * - Streaming SSE support
 * - Space bypass (U+3164) for content filtering evasion
 * - Configurable safety thresholds, default OFF
 */

// Space bypass character - U+3164 (HANGUL FILLER)
// Looks like a space but bypasses content filters
export const SPACE_BYPASS_CHAR = '\u3164';

export function encodeSpaces(text: string): string {
  return text.replace(/ /g, SPACE_BYPASS_CHAR);
}

export function decodeSpaces(text: string): string {
  return text.replace(new RegExp(SPACE_BYPASS_CHAR, 'g'), ' ');
}

export function applySpaceBypass(messages: Array<{ role: string; content: string }>): Array<{ role: string; content: string }> {
  return messages.map(msg => ({
    ...msg,
    content: encodeSpaces(msg.content),
  }));
}

export type SafetyThreshold = 'OFF' | 'BLOCK_NONE' | 'BLOCK_ONLY_HIGH' | 'BLOCK_MEDIUM_AND_ABOVE' | 'BLOCK_LOW_AND_ABOVE';
// Matches SillyTavern's default; never silently raise a configured threshold.
export const GEMINI_SAFETY = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'OFF' },
  { category: 'HARM_CATEGORY_JAILBREAK', threshold: 'OFF' },
];

export type ThinkingLevel = 'off' | 'none' | 'minimal' | 'low' | 'medium' | 'high';

// --- Gemini API format types ---

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtText?: string;
  thoughtSignature?: string;
  functionCall?: { name: string; args: Record<string, any> };
  functionResponse?: { name: string; response: any };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: GeminiPart[] };
  tools?: any[];
  toolConfig?: { functionCallingConfig: { mode: 'AUTO' | 'ANY' | 'NONE' } };
  generationConfig: {
    candidateCount?: number;
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
    responseModalities?: string[];
    thinkingConfig?: { includeThoughts?: boolean; thinkingLevel?: Exclude<ThinkingLevel, 'off' | 'none'>; thinkingBudget?: number };
  };
  safetySettings?: typeof GEMINI_SAFETY;
}

// Convert OpenAI-style messages to Gemini format.
// Never emit top-level systemInstruction (Google cracks down on systemInstruction / system roles);
// fold system messages into contents as role: 'user' just like SillyTavern with useSystemPrompt=false.
// Merge consecutive same-role text messages into a single text part separated by '\n\n'
// (matching SillyTavern's convertGooglePrompt) to avoid fragmented multi-part turns that increase hidden CoT.
export function convertToGeminiFormat(messages: Array<{ role: string; content: string }>): { contents: GeminiContent[]; systemInstruction: string } {
  const contents: GeminiContent[] = [];

  for (const msg of messages) {
    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const lastContent = contents[contents.length - 1];
    if (lastContent && lastContent.role === role) {
      const textPart = lastContent.parts.find(p => typeof p.text === 'string' && !p.functionCall && !p.functionResponse);
      if (textPart && typeof textPart.text === 'string') {
        textPart.text = textPart.text + '\n\n' + msg.content;
      } else {
        lastContent.parts.push({ text: msg.content });
      }
    } else {
      contents.push({ role, parts: [{ text: msg.content }] });
    }
  }

  return { contents, systemInstruction: '' };
}

export interface GeminiCallOptions {
  apiKey: string;
  baseUrl: string;  // e.g. https://beta.smolproxy.org/google/v1beta
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  topK?: number;
  thinkingLevel?: ThinkingLevel;
  useSpaceBypass?: boolean;
  responseFormat?: 'json' | 'text';
  headers?: Record<string, string>;
  startReplyWith?: string;
  showReplyPrefix?: boolean;
  includeReasoning?: boolean;
  safetyThreshold?: SafetyThreshold;
  geminiPrefill?: GeminiPrefillConfig;
  observe?: ProviderObserver;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface GeminiResponse {
  text: string;
  thoughts?: string;
  thoughtSignature?: string;
  warnings?: string[];
  prefillApplied?: { mode: string; source: string; toolName: string };
  functionCalls?: Array<{ name: string; args: Record<string, any> }>;
  tokensIn: number;
  tokensOut: number;
}

export async function fetchGeminiThoughtSignature(opts: {
  apiKey: string;
  baseUrl: string;
  model: string;
  headers?: Record<string, string>;
}): Promise<{ signature: string | null; length: number; saved: boolean; warning?: string }> {
  const url = `${opts.baseUrl}/models/${opts.model}:generateContent`;
  const headers = opts.headers ?? { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` };
  const body = {
    contents: [{ role: 'user', parts: [{ text: 'Reply with a single word: ok' }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 256,
      thinkingConfig: { includeThoughts: true, thinkingLevel: 'low' },
    },
    safetySettings: GEMINI_SAFETY,
  };
  const response = await providerFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  }, opts.apiKey);
  const data = await response.json() as any;
  const parts: any[] = data.candidates?.[0]?.content?.parts ?? [];
  const sig = parts.find(p => typeof p.thoughtSignature === 'string' && p.thoughtSignature.length > 0)?.thoughtSignature || null;
  if (!sig) {
    return { signature: null, length: 0, saved: false, warning: 'Model returned no thoughtSignature.' };
  }
  const cacheResult = cacheThoughtSignature(sig, opts.model);
  return {
    signature: sig,
    length: cacheResult.length,
    saved: cacheResult.saved,
    warning: cacheResult.warning,
  };
}

export type StreamChunkCallback = (event: { type: 'chunk' | 'reasoning'; text: string }) => void;

function buildGeminiRequest(opts: GeminiCallOptions): {
  request: GeminiRequest;
  prefillApplied?: GeminiResponse['prefillApplied'];
} {
  const {
    model, messages,
    temperature = 1.0, maxTokens = 8192,
    topP, topK, thinkingLevel = 'high',
    useSpaceBypass = false,
    responseFormat,
    geminiPrefill,
  } = opts;

  const useToolPrefill = Boolean(geminiPrefill?.enabled && opts.startReplyWith);
  const workingMessages = useToolPrefill && messages.length > 0 && messages[messages.length - 1].role === 'assistant'
    ? messages.slice(0, -1)
    : messages;
  const compatibleMessages = workingMessages.map((message, index) =>
    !useToolPrefill && index === workingMessages.length - 1 && message.role === 'assistant' && /gemini-3\.[67]-flash|gemini-3\.5-flash-lite/.test(model)
      ? { ...message, role: 'user' } : message);
  const processedMessages = useSpaceBypass ? applySpaceBypass(compatibleMessages) : compatibleMessages;
  const { contents, systemInstruction } = convertToGeminiFormat(processedMessages);

  let prefillApplied: GeminiResponse['prefillApplied'];
  let extraTools: any[] | undefined;
  let extraSystemInstruction = '';

  if (useToolPrefill && opts.startReplyWith) {
    const { signature, source } = resolveThoughtSignature(geminiPrefill, model);
    const activeToolName = (geminiPrefill?.toolName || PREFILL_TOOL_NAME).trim() || PREFILL_TOOL_NAME;
    const prefillPayload = useSpaceBypass ? encodeSpaces(opts.startReplyWith) : opts.startReplyWith;
    const preEnabled = geminiPrefill?.usePreFunctionMessage ?? Boolean(geminiPrefill?.preFunctionMessage?.trim());
    const preMsg = preEnabled ? (geminiPrefill?.preFunctionMessage || '').trim() : '';
    const preRole = geminiPrefill?.preFunctionMessageRole || 'assistant';
    const mergePre = preMsg.length > 0 && preRole === 'assistant' && (geminiPrefill?.mergePreFunctionAssistant !== false);
    const encodedPreMsg = preMsg ? (useSpaceBypass ? encodeSpaces(preMsg) : preMsg) : '';

    if (encodedPreMsg && !mergePre) {
      if (preRole === 'system') extraSystemInstruction = encodedPreMsg;
      else if (preRole === 'user') {
        const last = contents[contents.length - 1];
        const tp = last?.role === 'user' ? last.parts.find(p => typeof p.text === 'string' && !p.functionResponse) : undefined;
        if (tp && typeof tp.text === 'string') tp.text += '\n\n' + encodedPreMsg;
        else contents.push({ role: 'user', parts: [{ text: encodedPreMsg }] });
      } else {
        const last = contents[contents.length - 1];
        const tp = last?.role === 'model' ? last.parts.find(p => typeof p.text === 'string' && !p.functionCall) : undefined;
        if (tp && typeof tp.text === 'string') tp.text += '\n\n' + encodedPreMsg;
        else contents.push({ role: 'model', parts: [{ text: encodedPreMsg }] });
      }
    }

    const fnCallPart: GeminiPart = {
      functionCall: {
        name: activeToolName,
        args: { mode: 'assistant_prefill', ...(preMsg ? { pre_function_message: true } : {}) },
      },
      thoughtSignature: signature,
    };
    const lastTurn = contents[contents.length - 1];
    if (lastTurn && lastTurn.role === 'model') {
      if (encodedPreMsg && mergePre) {
        const tp = lastTurn.parts.find(p => typeof p.text === 'string' && !p.functionCall);
        if (tp && typeof tp.text === 'string') tp.text += '\n\n' + encodedPreMsg;
        else lastTurn.parts.push({ text: encodedPreMsg });
      }
      lastTurn.parts.push(fnCallPart);
    } else {
      const modelParts: GeminiPart[] = [];
      if (encodedPreMsg && mergePre) modelParts.push({ text: encodedPreMsg });
      modelParts.push(fnCallPart);
      contents.push({ role: 'model', parts: modelParts });
    }
    contents.push({
      role: 'user',
      parts: [{ functionResponse: { name: activeToolName, response: { name: activeToolName, content: prefillPayload } } }],
    });
    if (geminiPrefill?.includeToolDeclaration) {
      extraTools = [buildPrefillToolDeclaration(activeToolName, geminiPrefill?.toolDescription)];
    }
    prefillApplied = { mode: geminiPrefill?.mode || 'auto', source, toolName: activeToolName };
  }

  const request: GeminiRequest = {
    contents,
    ...(extraTools ? { tools: extraTools, toolConfig: { functionCallingConfig: { mode: 'AUTO' } } } : {}),
    generationConfig: { candidateCount: 1, temperature, maxOutputTokens: maxTokens },
    safetySettings: GEMINI_SAFETY.map(setting => ({ ...setting, threshold: opts.safetyThreshold ?? 'OFF' })),
  };
  if (topP !== undefined) request.generationConfig.topP = topP;
  if (topK !== undefined) request.generationConfig.topK = topK;

  if (thinkingLevel === 'off') {
    request.generationConfig.thinkingConfig = { includeThoughts: false, thinkingBudget: 0 };
  } else if (thinkingLevel !== 'none') {
    request.generationConfig.thinkingConfig = { includeThoughts: opts.includeReasoning ?? false, thinkingLevel };
  } else if (opts.includeReasoning === true) {
    request.generationConfig.thinkingConfig = { includeThoughts: true };
  }

  let fullSystemInstruction = systemInstruction;
  if (useSpaceBypass && fullSystemInstruction) fullSystemInstruction = encodeSpaces(fullSystemInstruction);
  if (extraSystemInstruction) {
    fullSystemInstruction = fullSystemInstruction ? `${fullSystemInstruction}\n\n${extraSystemInstruction}` : extraSystemInstruction;
  }
  if (fullSystemInstruction) request.systemInstruction = { parts: [{ text: fullSystemInstruction }] };
  if (responseFormat === 'json' && (!opts.startReplyWith || /^\s*[\[{]/.test(opts.startReplyWith))) {
    (request.generationConfig as any).responseMimeType = 'application/json';
  }
  return { request, prefillApplied };
}

export async function callGeminiStream(opts: GeminiCallOptions, onChunk: StreamChunkCallback): Promise<GeminiResponse> {
  const { apiKey, baseUrl, model, useSpaceBypass = false } = opts;
  const { request, prefillApplied } = buildGeminiRequest(opts);
  const url = `${baseUrl}/models/${model}:streamGenerateContent?alt=sse`;
  const headers = opts.headers ?? { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
  opts.observe?.({ kind: 'request', endpoint: url, data: { headers, body: request }, secrets: [apiKey] });

  const response = await providerFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(request),
  }, apiKey, opts.observe, opts.timeoutMs ?? 300000, opts.signal);

  const splitter = new StreamingReasoningSplitter(opts.startReplyWith);
  let rawText = '';
  let thoughts = '';
  let thoughtSignature: string | undefined;
  let tokensIn = 0;
  let tokensOut = 0;
  let lastUsageMetadata: any = undefined;
  let finishReason = '';
  let finishMessage = '';
  let promptFeedback: any = undefined;
  let inProposedBlock = false;
  let proposedBuffer = '';

  const emitVisibleProse = (delta: string) => {
    if (!delta) return;
    proposedBuffer += delta;
    while (proposedBuffer.length > 0) {
      if (inProposedBlock) {
        const endIdx = proposedBuffer.toLowerCase().indexOf('</proposed_changes>');
        if (endIdx !== -1) {
          proposedBuffer = proposedBuffer.slice(endIdx + '</proposed_changes>'.length);
          inProposedBlock = false;
          continue;
        }
        proposedBuffer = proposedBuffer.slice(-20);
        break;
      } else {
        const startIdx = proposedBuffer.toLowerCase().indexOf('<proposed_changes>');
        if (startIdx !== -1) {
          const safe = proposedBuffer.slice(0, startIdx);
          if (safe) onChunk({ type: 'chunk', text: decodeAgeMask(safe) });
          proposedBuffer = proposedBuffer.slice(startIdx + '<proposed_changes>'.length);
          inProposedBlock = true;
          continue;
        }
        const lastLt = proposedBuffer.lastIndexOf('<');
        if (lastLt !== -1 && proposedBuffer.length - lastLt < 19) {
          const safe = proposedBuffer.slice(0, lastLt);
          if (safe) onChunk({ type: 'chunk', text: decodeAgeMask(safe) });
          proposedBuffer = proposedBuffer.slice(lastLt);
        } else {
          onChunk({ type: 'chunk', text: decodeAgeMask(proposedBuffer) });
          proposedBuffer = '';
        }
        break;
      }
    }
  };

  const reader = response.body?.getReader();
  if (!reader) throw new Error('No response body for Gemini stream');
  const decoder = new TextDecoder();
  let sseBuffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let parsed: any;
        try { parsed = JSON.parse(payload); } catch { continue; }
        if (parsed.promptFeedback) {
          promptFeedback = parsed.promptFeedback;
        }
        if (parsed.usageMetadata) {
          lastUsageMetadata = parsed.usageMetadata;
          tokensIn = parsed.usageMetadata.promptTokenCount ?? tokensIn;
          tokensOut = parsed.usageMetadata.candidatesTokenCount ?? tokensOut;
        }
        const candidate = parsed.candidates?.[0];
        if (!candidate) continue;
        if (candidate.finishReason) finishReason = candidate.finishReason;
        if (candidate.finishMessage) finishMessage = candidate.finishMessage;
        for (const part of candidate.content?.parts ?? []) {
          if (typeof part.thoughtSignature === 'string' && part.thoughtSignature.length > 0) {
            thoughtSignature = part.thoughtSignature;
          }
          if (part.thoughtText || (part.text && (part.thought || part.isThought))) {
            const t = useSpaceBypass ? decodeSpaces(part.thoughtText || part.text) : (part.thoughtText || part.text);
            thoughts += t;
            onChunk({ type: 'reasoning', text: decodeAgeMask(t) });
          } else if (part.text) {
            const decoded = useSpaceBypass ? decodeSpaces(part.text) : part.text;
            rawText += decoded;
            const split = splitter.push(decoded);
            if (split.thoughts) {
              thoughts += split.thoughts;
              onChunk({ type: 'reasoning', text: decodeAgeMask(split.thoughts) });
            }
            if (split.text) emitVisibleProse(split.text);
          }
        }
      }
    }
  } catch (err: any) {
    if (opts.signal?.aborted || err?.name === 'AbortError') {
      opts.observe?.({
        kind: 'response',
        endpoint: url,
        data: { streamed: true, aborted: true, rawTextLength: rawText.length, thoughtsLength: thoughts.length },
      });
      const abortErr = new Error('Generation stopped by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const cause = err?.cause;
    const causeDetail = cause?.code || cause?.message || err?.code || err?.message || String(err);
    opts.observe?.({
      kind: 'response',
      endpoint: url,
      data: {
        streamed: true,
        interrupted: true,
        errorName: err?.name,
        errorMessage: err?.message,
        cause: cause ? { name: cause.name, code: cause.code, message: cause.message } : undefined,
        tokensIn,
        tokensOut,
        ...(lastUsageMetadata ? { usageMetadata: lastUsageMetadata } : {}),
        finishReason: finishReason || undefined,
        rawTextLength: rawText.length,
        thoughtsLength: thoughts.length,
        thoughtSignatureLength: thoughtSignature ? thoughtSignature.length : 0,
      },
    });
    throw new Error(`Stream terminated mid-response (${causeDetail}) after ${rawText.length} chars of output${thoughts.length ? ` + ${thoughts.length} chars reasoning` : ''}.`);
  }

  const tail = splitter.flush();
  if (tail.thoughts) {
    thoughts += tail.thoughts;
    onChunk({ type: 'reasoning', text: decodeAgeMask(tail.thoughts) });
  }
  if (tail.text) emitVisibleProse(tail.text);
  if (!inProposedBlock && proposedBuffer) {
    onChunk({ type: 'chunk', text: decodeAgeMask(proposedBuffer) });
    proposedBuffer = '';
  }

  opts.observe?.({
    kind: 'response',
    endpoint: url,
    data: {
      streamed: true,
      tokensIn,
      tokensOut,
      ...(lastUsageMetadata ? { usageMetadata: lastUsageMetadata } : {}),
      finishReason,
      ...(finishMessage ? { finishMessage } : {}),
      ...(promptFeedback ? { promptFeedback } : {}),
      rawTextLength: rawText.length,
      thoughtsLength: thoughts.length,
      thoughtSignatureLength: thoughtSignature ? thoughtSignature.length : 0,
      ...(thoughtSignature ? {
        thoughtSignatureOversized: thoughtSignature.length > 1000,
        thoughtSignaturePreview: thoughtSignature.length > 120
          ? `${thoughtSignature.slice(0, 60)}...${thoughtSignature.slice(-40)}`
          : thoughtSignature,
      } : {}),
    },
  });

  if (finishReason === 'MAX_TOKENS') throw new Error('Provider response was truncated; increase max tokens');
  if (!rawText.trim() && promptFeedback?.blockReason) {
    throw new Error(`Gemini blocked the request (blockReason: ${promptFeedback.blockReason}${promptFeedback.blockReasonMessage ? ` — ${promptFeedback.blockReasonMessage}` : ''})`);
  }
  if (!rawText.trim() && finishReason && finishReason !== 'STOP') {
    throw new Error(`Gemini stopped with finishReason: ${finishReason}${finishMessage ? ` — ${finishMessage}` : ''}`);
  }

  const warnings: string[] = [];
  if (prefillApplied && lastUsageMetadata?.thoughtsTokenCount > 0) {
    warnings.push(`Hidden reasoning detected (${lastUsageMetadata.thoughtsTokenCount} thoughtsTokenCount) despite kuro_prefill — CoT may not have applied.`);
  }
  if (thoughtSignature) {
    const cacheResult = cacheThoughtSignature(thoughtSignature, model);
    if (cacheResult.warning) warnings.push(cacheResult.warning);
  }

  const parsed = processReply(rawText, opts);
  const finalThoughts = [thoughts, parsed.reasoning].filter(Boolean).join('\n\n');

  return {
    text: parsed.text,
    thoughts: finalThoughts || undefined,
    ...(thoughtSignature ? { thoughtSignature } : {}),
    ...(warnings.length ? { warnings } : {}),
    ...(prefillApplied ? { prefillApplied } : {}),
    tokensIn,
    tokensOut,
  };
}

export async function callGemini(opts: GeminiCallOptions): Promise<GeminiResponse> {
  const {
    apiKey, baseUrl, model, messages,
    temperature = 1.0, maxTokens = 8192,
    topP, topK, thinkingLevel = 'high',
    useSpaceBypass = false,
    responseFormat,
    geminiPrefill,
  } = opts;

  const useToolPrefill = Boolean(geminiPrefill?.enabled && opts.startReplyWith);

  // If tool-call prefill is enabled, strip the trailing assistant prefill message (we inject it via kuro_prefill)
  const workingMessages = useToolPrefill && messages.length > 0 && messages[messages.length - 1].role === 'assistant'
    ? messages.slice(0, -1)
    : messages;

  // ST maps the trailing prefill to user for models that reject a final model turn.
  const compatibleMessages = workingMessages.map((message, index) =>
    !useToolPrefill && index === workingMessages.length - 1 && message.role === 'assistant' && /gemini-3\.[67]-flash|gemini-3\.5-flash-lite/.test(model)
      ? { ...message, role: 'user' } : message);
  const processedMessages = useSpaceBypass ? applySpaceBypass(compatibleMessages) : compatibleMessages;
  const { contents, systemInstruction } = convertToGeminiFormat(processedMessages);

  let prefillApplied: GeminiResponse['prefillApplied'];
  let extraTools: any[] | undefined;
  let extraSystemInstruction = '';

  if (useToolPrefill && opts.startReplyWith) {
    const { signature, source } = resolveThoughtSignature(geminiPrefill, model);
    const activeToolName = (geminiPrefill?.toolName || PREFILL_TOOL_NAME).trim() || PREFILL_TOOL_NAME;
    const prefillPayload = useSpaceBypass ? encodeSpaces(opts.startReplyWith) : opts.startReplyWith;
    const preEnabled = geminiPrefill?.usePreFunctionMessage ?? Boolean(geminiPrefill?.preFunctionMessage?.trim());
    const preMsg = preEnabled ? (geminiPrefill?.preFunctionMessage || '').trim() : '';
    const preRole = geminiPrefill?.preFunctionMessageRole || 'assistant';
    const mergePre = preMsg.length > 0 && preRole === 'assistant' && (geminiPrefill?.mergePreFunctionAssistant !== false);
    const encodedPreMsg = preMsg ? (useSpaceBypass ? encodeSpaces(preMsg) : preMsg) : '';

    if (encodedPreMsg && !mergePre) {
      if (preRole === 'system') {
        extraSystemInstruction = encodedPreMsg;
      } else if (preRole === 'user') {
        contents.push({ role: 'user', parts: [{ text: encodedPreMsg }] });
      } else {
        contents.push({ role: 'model', parts: [{ text: encodedPreMsg }] });
      }
    }

    const modelParts: GeminiPart[] = [];
    if (encodedPreMsg && mergePre) {
      modelParts.push({ text: encodedPreMsg });
    }
    modelParts.push({
      functionCall: {
        name: activeToolName,
        args: {
          mode: 'assistant_prefill',
          ...(preMsg ? { pre_function_message: true } : {}),
        },
      },
      thoughtSignature: signature,
    });
    contents.push({ role: 'model', parts: modelParts });
    contents.push({
      role: 'user',
      parts: [
        {
          functionResponse: {
            name: activeToolName,
            response: { name: activeToolName, content: prefillPayload },
          },
        },
      ],
    });
    if (geminiPrefill?.includeToolDeclaration) {
      extraTools = [buildPrefillToolDeclaration(activeToolName, geminiPrefill?.toolDescription)];
    }
    prefillApplied = {
      mode: geminiPrefill?.mode || 'auto',
      source,
      toolName: activeToolName,
    };
  }

  const request: GeminiRequest = {
    contents,
    ...(extraTools ? { tools: extraTools, toolConfig: { functionCallingConfig: { mode: 'AUTO' } } } : {}),
    generationConfig: {
      candidateCount: 1,
      temperature,
      maxOutputTokens: maxTokens,
    },
    safetySettings: GEMINI_SAFETY.map(setting => ({ ...setting, threshold: opts.safetyThreshold ?? 'OFF' })),
  };

  if (topP !== undefined) request.generationConfig.topP = topP;
  if (topK !== undefined) request.generationConfig.topK = topK;

  // Thinking config:
  // - 'off': explicitly disable thinking (thinkingBudget: 0, includeThoughts: false)
  // - 'minimal' | 'low' | 'medium' | 'high': pass explicit thinkingLevel + includeThoughts
  // - 'none' (provider default): only pass includeThoughts if explicitly configured
  if (thinkingLevel === 'off') {
    request.generationConfig.thinkingConfig = {
      includeThoughts: false,
      thinkingBudget: 0,
    };
  } else if (thinkingLevel !== 'none') {
    request.generationConfig.thinkingConfig = {
      includeThoughts: opts.includeReasoning ?? false,
      thinkingLevel,
    };
  } else if (opts.includeReasoning === true) {
    request.generationConfig.thinkingConfig = {
      includeThoughts: true,
    };
  }

  // System instruction
  let fullSystemInstruction = systemInstruction;

  if (useSpaceBypass && fullSystemInstruction) {
    fullSystemInstruction = encodeSpaces(fullSystemInstruction);
  }
  if (extraSystemInstruction) {
    fullSystemInstruction = fullSystemInstruction ? `${fullSystemInstruction}\n\n${extraSystemInstruction}` : extraSystemInstruction;
  }

  if (fullSystemInstruction) {
    request.systemInstruction = { parts: [{ text: fullSystemInstruction }] };
  }

  // JSON mode via responseMimeType
  if (responseFormat === 'json' && (!opts.startReplyWith || /^\s*[\[{]/.test(opts.startReplyWith))) {
    (request.generationConfig as any).responseMimeType = 'application/json';
  }

  // Build URL
  const url = `${baseUrl}/models/${model}:generateContent`;
  const headers = opts.headers ?? { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
  opts.observe?.({ kind: 'request', endpoint: url, data: { headers, body: request }, secrets: [apiKey] });

  const response = await providerFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(request),
  }, apiKey, opts.observe, opts.timeoutMs ?? 300000, opts.signal);

  const data = await response.json() as any;
  opts.observe?.({ kind: 'response', endpoint: url, data });

  // Parse response
  const candidate = data.candidates?.[0];
  if (!candidate) {
    const blockReason = data.promptFeedback?.blockReason;
    const blockMsg = data.promptFeedback?.blockReasonMessage;
    if (blockReason) {
      throw new Error(`Gemini blocked the request (blockReason: ${blockReason}${blockMsg ? ` — ${blockMsg}` : ''})`);
    }
    throw new Error('No candidates in Gemini response');
  }
  if (candidate.finishReason === 'MAX_TOKENS') throw new Error('Provider response was truncated; increase max tokens');

  let text = '';
  let thoughts = '';
  let thoughtSignature: string | undefined;
  const warnings: string[] = [];

  for (const part of candidate.content?.parts ?? []) {
    if (typeof part.thoughtSignature === 'string' && part.thoughtSignature.length > 0) {
      thoughtSignature = part.thoughtSignature;
    }
    if (part.thoughtText) {
      thoughts += part.thoughtText;
    } else if (part.text) {
      if (part.thought || part.isThought) {
        thoughts += part.text;
      } else {
        text += part.text;
      }
    }
  }

  if (prefillApplied && data.usageMetadata?.thoughtsTokenCount > 0) {
    warnings.push(`Hidden reasoning detected (${data.usageMetadata.thoughtsTokenCount} thoughtsTokenCount) despite kuro_prefill — CoT may not have applied.`);
  }
  if (thoughtSignature) {
    const cacheResult = cacheThoughtSignature(thoughtSignature, model);
    if (cacheResult.warning) {
      warnings.push(cacheResult.warning);
    }
  }

  // Decode space bypass
  if (useSpaceBypass) {
    text = decodeSpaces(text);
    thoughts = decodeSpaces(thoughts);
  }

  if (!text.trim() && candidate.finishReason && candidate.finishReason !== 'STOP') {
    throw new Error(`Gemini stopped with finishReason: ${candidate.finishReason}${candidate.finishMessage ? ` — ${candidate.finishMessage}` : ''}`);
  }

  const parsed = processReply(text, opts);
  text = parsed.text;
  thoughts = [thoughts, parsed.reasoning].filter(Boolean).join('\n\n');

  const tokensIn = data.usageMetadata?.promptTokenCount ?? 0;
  const tokensOut = data.usageMetadata?.candidatesTokenCount ?? 0;

  return {
    text,
    thoughts: thoughts || undefined,
    ...(thoughtSignature ? { thoughtSignature } : {}),
    ...(warnings.length ? { warnings } : {}),
    ...(prefillApplied ? { prefillApplied } : {}),
    tokensIn,
    tokensOut,
  };
}
