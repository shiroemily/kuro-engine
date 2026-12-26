import { resolve } from 'node:path';
import { loadConfig } from '../config/loader.js';
import type { KuroEngineConfig } from '../types/index.js';
import { callGemini, callGeminiStream, fetchGeminiThoughtSignature, type StreamChunkCallback } from './gemini-provider.js';
import { connectionBase, connectionHeaders, providerFetch } from './connections.js';
import type { ProviderObserver } from '../diagnostics.js';
import type { SafetyThreshold } from './gemini-provider.js';
import type { GeminiPrefillConfig } from './prefill.js';
import { processReply } from './reply.js';

export interface CallOptions {
  temperature?: number; maxTokens?: number; responseFormat?: 'json' | 'text';
  topP?: number; topK?: number; thinkingLevel?: 'off' | 'none' | 'minimal' | 'low' | 'medium' | 'high';
  useSpaceBypass?: boolean;
  startReplyWith?: string;
  showReplyPrefix?: boolean;
  includeReasoning?: boolean;
  safetyThreshold?: SafetyThreshold;
  stream?: boolean;
  geminiPrefill?: GeminiPrefillConfig;
  observe?: ProviderObserver;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function isReasoningOpenAIModel(model: string): boolean {
  return /(?:^|\/)(?:o1|o3|o4|gpt-5|gpt-6)/i.test(model);
}

function mergeAnthropicMessages(messages: Array<{ role: string; content: string }>): Array<{ role: string; content: string }> {
  const merged: Array<{ role: string; content: string }> = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const last = merged[merged.length - 1];
    if (last && last.role === role) {
      last.content += `\n\n${m.content}`;
    } else {
      merged.push({ role, content: m.content });
    }
  }
  return merged;
}

export class ModelCaller {
  constructor(_config: KuroEngineConfig, private configPath = resolve(process.cwd(), 'config/kuro-engine.json')) {}
  getCurrentConfig(): KuroEngineConfig { return loadConfig(this.configPath); }

  resolveToolModel(toolName: string): string {
    const config = this.getCurrentConfig();
    const fallbackTool = toolName === 'bootstrap-world' ? 'generate-world'
      : toolName === 'generate-opening' ? 'generate-reply'
      : toolName === 'initialize-player' ? 'generate-characters'
      : toolName === 'initialize-scene' ? 'generate-locations'
      : ['update-framework', 'review-turn', 'summarize-scene','reconcile-equipment'].includes(toolName) ? 'update-world'
      : 'generate-reply';
    const assigned = config.toolModels[toolName] ?? config.toolModels[fallbackTool];
    if (assigned && config.models[assigned]) return assigned;
    const first = Object.keys(config.models)[0];
    if (!first) throw new Error('No models configured');
    return first;
  }

  async call(modelName: string, messages: Array<{ role: string; content: string }>, opts: CallOptions = {}) {
    const config = this.getCurrentConfig();
    const model = config.models[modelName];
    if (!model) throw new Error(`Unknown model: ${modelName}`);
    const profile = config.connections?.[model.connection!];
    if (!profile) throw new Error(`Unknown connection: ${model.connection}`);
    const base = connectionBase(profile), headers = connectionHeaders(profile);
    const remoteModel = model.modelId || modelName;
    if (opts.startReplyWith) messages = [...messages, { role: 'assistant', content: opts.startReplyWith }];
    if (profile.provider === 'google') {
      const geminiOpts = { apiKey: profile.apiKey, baseUrl: base, model: remoteModel, headers,
        messages, ...opts, thinkingLevel: opts.thinkingLevel ?? (model.reasoning ? 'high' : 'none'),
        useSpaceBypass: opts.useSpaceBypass ?? false };
      const result = opts.stream
        ? await callGeminiStream(geminiOpts, () => {})
        : await callGemini(geminiOpts);
      if (!result.text.trim()) throw new Error('Provider returned an empty response');
      return {
        content: result.text,
        reasoning: result.thoughts || '',
        thoughtSignature: result.thoughtSignature,
        warnings: result.warnings,
        prefillApplied: result.prefillApplied,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      };
    }

    const root = base.replace(/\/$/, '');

    // OpenAI Responses API (/responses)
    if (profile.provider === 'openai-responses') {
      const url = `${root}/responses`;
      const instructions = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
      const input = messages
        .filter(m => m.role !== 'system')
        .map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: [{ type: m.role === 'assistant' ? 'output_text' : 'input_text', text: m.content }],
        }));
      const body: Record<string, any> = {
        model: remoteModel,
        input,
        max_output_tokens: opts.maxTokens ?? 8192,
      };
      if (instructions) body.instructions = instructions;
      const isReasoning = model.reasoning || isReasoningOpenAIModel(remoteModel);
      if (isReasoning) {
        if (opts.thinkingLevel && opts.thinkingLevel !== 'none') {
          body.reasoning = { effort: opts.thinkingLevel, summary: 'auto' };
        }
      } else {
        body.temperature = opts.temperature ?? 1;
        if (opts.topP !== undefined) body.top_p = opts.topP;
      }
      if (opts.responseFormat === 'json') {
        body.text = { format: { type: 'json_object' } };
      }
      opts.observe?.({ kind: 'request', endpoint: url, data: { headers, body }, secrets: [profile.apiKey] });
      const response = await providerFetch(url, { method: 'POST', headers, body: JSON.stringify(body) }, profile.apiKey, opts.observe, opts.timeoutMs ?? 300000, opts.signal);
      const data = await response.json() as any;
      opts.observe?.({ kind: 'response', endpoint: url, data });
      if (data.status === 'incomplete' && data.incomplete_details?.reason === 'max_output_tokens') {
        throw new Error('Provider response was truncated; increase max tokens');
      }
      let rawText = typeof data.output_text === 'string' ? data.output_text : '';
      const reasoningParts: string[] = [];
      for (const item of data.output ?? []) {
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part.type === 'output_text' && typeof part.text === 'string' && !data.output_text) {
              rawText += part.text;
            }
          }
        } else if (item.type === 'reasoning' && Array.isArray(item.summary)) {
          for (const s of item.summary) {
            if (typeof s.text === 'string') reasoningParts.push(s.text);
          }
        }
      }
      const parsed = processReply(rawText, opts);
      const reasoning = [...reasoningParts, parsed.reasoning].filter(Boolean).join('\n\n');
      if (!parsed.text.trim()) throw new Error('Provider returned an empty response');
      return {
        content: parsed.text,
        reasoning,
        tokensIn: data.usage?.input_tokens ?? 0,
        tokensOut: data.usage?.output_tokens ?? 0,
      };
    }

    const anthropic = profile.provider === 'anthropic';
    const url = anthropic ? `${root}${root.endsWith('/v1') ? '' : '/v1'}/messages` : `${root}/chat/completions`;
    const body: Record<string, any> = { model: remoteModel, messages, max_tokens: opts.maxTokens ?? 8192, temperature: opts.temperature ?? 1 };
    if (opts.topP !== undefined) body.top_p = opts.topP;
    if (anthropic) {
      body.system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
      body.messages = mergeAnthropicMessages(messages);
      if (opts.topK !== undefined && opts.topK > 0) body.top_k = opts.topK;
      if (opts.responseFormat === 'json') body.system += '\nReturn only a valid JSON object.';
      const thinkingBudgets: Record<string, number> = { low: 1024, medium: 4096, high: 10000 };
      if (opts.thinkingLevel && opts.thinkingLevel !== 'none' && thinkingBudgets[opts.thinkingLevel]) {
        const budget = thinkingBudgets[opts.thinkingLevel];
        body.thinking = { type: 'enabled', budget_tokens: budget };
        delete body.temperature;
        if (body.max_tokens <= budget) body.max_tokens = budget + 4096;
      }
    } else if (opts.responseFormat === 'json' && (!opts.startReplyWith || /^\s*[\[{]/.test(opts.startReplyWith))) body.response_format = { type: 'json_object' };
    opts.observe?.({ kind: 'request', endpoint: url, data: { headers, body }, secrets: [profile.apiKey] });
    const response = await providerFetch(url, { method: 'POST', headers, body: JSON.stringify(body) }, profile.apiKey, opts.observe, opts.timeoutMs ?? 300000, opts.signal);
    const data = await response.json() as any;
    opts.observe?.({ kind: 'response', endpoint: url, data });
    if (data.stop_reason === 'max_tokens' || data.choices?.[0]?.finish_reason === 'length') throw new Error('Provider response was truncated; increase max tokens');
    let content: string = anthropic
      ? (data.content ?? []).filter((part: any) => part.type === 'text').map((part: any) => part.text).join('')
      : data.choices?.[0]?.message?.content ?? '';
    const parsed = processReply(content, opts);
    const reasoning = [
      ...(anthropic ? (data.content ?? []).filter((part: any) => part.type === 'thinking').map((part: any) => part.thinking) :
        [data.choices?.[0]?.message?.reasoning_content ?? data.choices?.[0]?.message?.reasoning ?? '']),
      parsed.reasoning,
    ].filter(Boolean).join('\n\n');
    content = parsed.text;
    if (!content.trim()) throw new Error('Provider returned an empty response');
    return { content, reasoning, tokensIn: data.usage?.input_tokens ?? data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.output_tokens ?? data.usage?.completion_tokens ?? 0 };
  }

  async callStream(
    modelName: string,
    messages: Array<{ role: string; content: string }>,
    opts: CallOptions = {},
    onChunk: StreamChunkCallback
  ) {
    const config = this.getCurrentConfig();
    const model = config.models[modelName];
    if (!model) throw new Error(`Unknown model: ${modelName}`);
    const profile = config.connections?.[model.connection!];
    if (!profile) throw new Error(`Unknown connection: ${model.connection}`);
    if (profile.provider === 'google') {
      const base = connectionBase(profile), headers = connectionHeaders(profile);
      const remoteModel = model.modelId || modelName;
      if (opts.startReplyWith) messages = [...messages, { role: 'assistant', content: opts.startReplyWith }];
      const result = await callGeminiStream({
        apiKey: profile.apiKey, baseUrl: base, model: remoteModel, headers,
        messages, ...opts, thinkingLevel: opts.thinkingLevel ?? (model.reasoning ? 'high' : 'none'),
        useSpaceBypass: opts.useSpaceBypass ?? false,
      }, onChunk);
      if (!result.text.trim()) throw new Error('Provider returned an empty response');
      return {
        content: result.text,
        reasoning: result.thoughts || '',
        thoughtSignature: result.thoughtSignature,
        warnings: result.warnings,
        prefillApplied: result.prefillApplied,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
      };
    }
    // Non-Gemini providers: run standard call and emit final result cleanly
    const result = await this.call(modelName, messages, opts);
    if (result.reasoning) onChunk({ type: 'reasoning', text: result.reasoning });
    if (result.content) onChunk({ type: 'chunk', text: result.content });
    return result;
  }

  async fetchSignature(modelName: string) {
    const config = this.getCurrentConfig();
    const model = config.models[modelName];
    if (!model) throw new Error(`Unknown model: ${modelName}`);
    const profile = config.connections?.[model.connection!];
    if (!profile) throw new Error(`Unknown connection: ${model.connection}`);
    if (profile.provider !== 'google') {
      throw new Error('Thought signatures can only be fetched from a Google/Gemini connection');
    }
    const base = connectionBase(profile);
    const headers = connectionHeaders(profile);
    const remoteModel = model.modelId || modelName;
    return fetchGeminiThoughtSignature({ apiKey: profile.apiKey, baseUrl: base, model: remoteModel, headers });
  }

  async discover(connectionId: string) {
    const profile = this.getCurrentConfig().connections?.[connectionId];
    if (!profile) throw new Error('Unknown connection');
    const url = connectionBase(profile) + profile.modelsPath;
    const response = await providerFetch(url, { headers: connectionHeaders(profile), signal: AbortSignal.timeout(20000) }, profile.apiKey);
    const data: any = await response.json();
    const items = Array.isArray(data) ? data : data.data ?? data.models;
    if (!Array.isArray(items)) throw new Error(`No model list returned by ${url}`);
    return { url, models: items.map((item: any) => ({ id: String(item.id ?? item.name ?? item).replace(/^models\//, ''), name: item.displayName ?? item.id ?? item.name ?? item })) };
  }
}
