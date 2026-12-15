import { providerFetch } from './connections.js';
import type { ProviderObserver } from '../diagnostics.js';
import { processReply } from './reply.js';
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
];

export type ThinkingLevel = 'none' | 'low' | 'medium' | 'high';

// --- Gemini API format types ---

interface GeminiPart {
  text?: string;
  thoughtText?: string;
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
  generationConfig: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
    responseModalities?: string[];
    thinkingConfig?: { includeThoughts?: boolean; thinkingLevel?: ThinkingLevel };
  };
  safetySettings?: typeof GEMINI_SAFETY;
}

// Convert OpenAI-style messages to Gemini format
export function convertToGeminiFormat(messages: Array<{ role: string; content: string }>): { contents: GeminiContent[]; systemInstruction: string } {
  const contents: GeminiContent[] = [];
  let systemInstruction = '';

  for (const msg of messages) {
    if (msg.role === 'system') {
      systemInstruction += (systemInstruction ? '\n\n' : '') + msg.content;
    } else if (msg.role === 'user') {
      const lastContent = contents[contents.length - 1];
      if (lastContent && lastContent.role === 'user') {
        lastContent.parts.push({ text: msg.content });
      } else {
        contents.push({ role: 'user', parts: [{ text: msg.content }] });
      }
    } else if (msg.role === 'assistant') {
      const lastContent = contents[contents.length - 1];
      if (lastContent && lastContent.role === 'model') {
        lastContent.parts.push({ text: msg.content });
      } else {
        contents.push({ role: 'model', parts: [{ text: msg.content }] });
      }
    }
  }

  return { contents, systemInstruction };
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
  observe?: ProviderObserver;
}

export interface GeminiResponse {
  text: string;
  thoughts?: string;
  functionCalls?: Array<{ name: string; args: Record<string, any> }>;
  tokensIn: number;
  tokensOut: number;
}

export async function callGemini(opts: GeminiCallOptions): Promise<GeminiResponse> {
  const {
    apiKey, baseUrl, model, messages,
    temperature = 1.0, maxTokens = 8192,
    topP, topK, thinkingLevel = 'high',
    useSpaceBypass = true,
    responseFormat,
  } = opts;

  // ST maps the trailing prefill to user for models that reject a final model turn.
  const compatibleMessages = messages.map((message, index) =>
    index === messages.length - 1 && message.role === 'assistant' && /gemini-3\.[67]-flash|gemini-3\.5-flash-lite/.test(model)
      ? { ...message, role: 'user' } : message);
  const processedMessages = useSpaceBypass ? applySpaceBypass(compatibleMessages) : compatibleMessages;
  const { contents, systemInstruction } = convertToGeminiFormat(processedMessages);

  const request: GeminiRequest = {
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    },
    safetySettings: GEMINI_SAFETY.map(setting => ({ ...setting, threshold: opts.safetyThreshold ?? 'OFF' })),
  };

  if (topP !== undefined) request.generationConfig.topP = topP;
  if (topK !== undefined) request.generationConfig.topK = topK;

  // Thinking config
  if (thinkingLevel !== 'none' || opts.includeReasoning !== undefined) {
    request.generationConfig.thinkingConfig = {
      includeThoughts: opts.includeReasoning ?? false,
      ...(thinkingLevel !== 'none' ? { thinkingLevel } : {}),
    };
  }

  // System instruction
  let fullSystemInstruction = systemInstruction;

  if (useSpaceBypass && fullSystemInstruction) {
    fullSystemInstruction = encodeSpaces(fullSystemInstruction);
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
    signal: AbortSignal.timeout(120000),
  }, apiKey);

  const data = await response.json() as any;
  opts.observe?.({ kind: 'response', endpoint: url, data });

  // Parse response
  const candidate = data.candidates?.[0];
  if (!candidate) throw new Error('No candidates in Gemini response');
  if (candidate.finishReason === 'MAX_TOKENS') throw new Error('Provider response was truncated; increase max tokens');

  let text = '';
  let thoughts = '';

  for (const part of candidate.content?.parts ?? []) {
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

  // Decode space bypass
  if (useSpaceBypass) {
    text = decodeSpaces(text);
    thoughts = decodeSpaces(thoughts);
  }

  const parsed = processReply(text, opts);
  text = parsed.text;
  thoughts = [thoughts, parsed.reasoning].filter(Boolean).join('\n\n');

  const tokensIn = data.usageMetadata?.promptTokenCount ?? 0;
  const tokensOut = data.usageMetadata?.candidatesTokenCount ?? 0;

  return { text, thoughts: thoughts || undefined, tokensIn, tokensOut };
}
