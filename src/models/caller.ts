import { resolve } from 'node:path';
import { loadConfig } from '../config/loader.js';
import type { KuroEngineConfig } from '../types/index.js';
import { callGemini } from './gemini-provider.js';
import { connectionBase, connectionHeaders, providerFetch } from './connections.js';
import type { ProviderObserver } from '../diagnostics.js';
import type { SafetyThreshold } from './gemini-provider.js';
import { processReply } from './reply.js';

export interface CallOptions {
  temperature?: number; maxTokens?: number; responseFormat?: 'json' | 'text';
  topP?: number; topK?: number; thinkingLevel?: 'none' | 'low' | 'medium' | 'high';
  useSpaceBypass?: boolean;
  startReplyWith?: string;
  showReplyPrefix?: boolean;
  includeReasoning?: boolean;
  safetyThreshold?: SafetyThreshold;
  observe?: ProviderObserver;
}

export class ModelCaller {
  constructor(_config: KuroEngineConfig, private configPath = resolve(process.cwd(), 'config/kuro-engine.json')) {}
  getCurrentConfig(): KuroEngineConfig { return loadConfig(this.configPath); }

  resolveToolModel(toolName: string): string {
    const config = this.getCurrentConfig();
    const fallbackTool = toolName === 'initialize-player' ? 'generate-characters' : toolName === 'initialize-scene' ? 'generate-locations' : ['update-framework', 'review-turn', 'summarize-scene','reconcile-equipment'].includes(toolName) ? 'update-world' : 'generate-reply';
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
      const result = await callGemini({ apiKey: profile.apiKey, baseUrl: base, model: remoteModel, headers,
        messages, ...opts, thinkingLevel: opts.thinkingLevel ?? (model.reasoning ? 'high' : 'none'),
        useSpaceBypass: opts.useSpaceBypass ?? false });
      if (!result.text.trim()) throw new Error('Provider returned an empty response');
      return { content: result.text, reasoning: result.thoughts || '', tokensIn: result.tokensIn, tokensOut: result.tokensOut };
    }
    const anthropic = profile.provider === 'anthropic';
    const root = base.replace(/\/$/, '');
    const url = anthropic ? `${root}${root.endsWith('/v1') ? '' : '/v1'}/messages` : `${root}/chat/completions`;
    const body: Record<string, any> = { model: remoteModel, messages, max_tokens: opts.maxTokens ?? 8192, temperature: opts.temperature ?? 1 };
    if (opts.topP !== undefined) body.top_p = opts.topP;
    if (anthropic) {
      body.system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
      body.messages = messages.filter(m => m.role !== 'system');
      if (opts.topK !== undefined) body.top_k = opts.topK;
      if (opts.responseFormat === 'json') body.system += '\nReturn only a valid JSON object.';
    } else if (opts.responseFormat === 'json' && (!opts.startReplyWith || /^\s*[\[{]/.test(opts.startReplyWith))) body.response_format = { type: 'json_object' };
    opts.observe?.({ kind: 'request', endpoint: url, data: { headers, body }, secrets: [profile.apiKey] });
    const response = await providerFetch(url, { method: 'POST', headers, body: JSON.stringify(body) }, profile.apiKey);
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
