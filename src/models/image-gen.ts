// Image generation caller — supports OpenAI Responses image_generation, Google Gemini/Nano Banana,
// Alibaba Qwen/Wan multimodal chat completions, and OpenAI-compatible /images/generations.

import { z } from 'zod';
import type { ImageGenConfig, ImageGenProvider, ImageStylePreset, KuroEngineConfig } from '../types/index.js';

type ProviderObserver = (event: { kind: 'request' | 'response'; endpoint: string; data: unknown; secrets?: string[] }) => void;

function resolveSecret(value: string | undefined): string {
  if (!value) return '';
  if (value.startsWith('env:')) return process.env[value.slice(4)] || '';
  return value;
}

export const DEFAULT_IMAGE_STYLES: ImageStylePreset[] = [
  {
    id: 'anime-2020-cel',
    name: '2D TV Anime Cel (2020 Style)',
    prompt:
      'Square 1:1 official Japanese TV anime character design bust portrait icon, head and shoulders centered for circular avatar crop. ' +
      'Authentic 2020 modern Japanese TV anime cel-shaded art style: thin delicate dark-brown linework, clean flat anime cel-shading with soft eye gradients, ' +
      'clean muted dark slate background, no 3D, no painterly shading, no text, no watermark.',
    builtIn: true,
  },
  {
    id: 'vn-anime',
    name: 'Visual Novel / High-Detail Anime',
    prompt:
      'Square 1:1 RPG character portrait avatar icon, head and shoulders centered for circular avatar crop, ' +
      'crisp high-detail anime/visual-novel illustration style, clean dark moody studio background, ' +
      'sharp facial features, expressive lighting, no text, no watermark, no frame.',
    builtIn: true,
  },
  {
    id: 'semi-real-fantasy',
    name: 'Semi-Realistic Dark Fantasy',
    prompt:
      'Square 1:1 semi-realistic dark fantasy character bust portrait icon, head and shoulders centered for circular avatar crop, ' +
      'rich painterly brushwork, atmospheric rim lighting, dark charcoal misty background, expressive eyes, no text, no watermark.',
    builtIn: true,
  },
  {
    id: 'pixel-jrpg',
    name: '16-bit JRPG Dialogue Portrait',
    prompt:
      'Square 1:1 crisp retro 16-bit JRPG dialogue portrait icon, head and shoulders centered, clean pixel art shading, ' +
      'dark slate background, readable silhouette at small avatar sizes, no text, no frame.',
    builtIn: true,
  },
];

export const ImageStylePresetSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  builtIn: z.boolean().optional(),
});

export const ImageGenConfigSchema = z.object({
  enabled: z.boolean().default(false),
  autoGenerateOnStartup: z.boolean().default(false),
  autoGenerateNewChars: z.boolean().default(false),
  connection: z.string().max(120).optional(),
  provider: z.enum(['openai-responses', 'google-gemini', 'alibaba-chat', 'openai-images']).default('openai-responses'),
  modelId: z.string().trim().min(1).max(200).default('gpt-5.5'),
  size: z.string().trim().min(3).max(40).default('1024x1024'),
  quality: z.enum(['low', 'medium', 'high']).default('medium'),
  defaultStyleId: z.string().trim().min(1).max(80).default('anime-2020-cel'),
  styles: z.array(ImageStylePresetSchema).max(40).default(DEFAULT_IMAGE_STYLES),
});

export function defaultImageGenConfig(): ImageGenConfig {
  return {
    enabled: false,
    autoGenerateOnStartup: false,
    autoGenerateNewChars: false,
    connection: undefined,
    provider: 'openai-responses',
    modelId: 'gpt-5.5',
    size: '1024x1024',
    quality: 'medium',
    defaultStyleId: 'anime-2020-cel',
    styles: DEFAULT_IMAGE_STYLES.map(s => ({ ...s })),
  };
}

export function normalizeImageGenConfig(raw: unknown): ImageGenConfig {
  if (!raw || typeof raw !== 'object') return defaultImageGenConfig();
  const parsed = ImageGenConfigSchema.safeParse(raw);
  if (!parsed.success) return defaultImageGenConfig();
  const cfg = parsed.data;
  const styles = cfg.styles.length ? cfg.styles : DEFAULT_IMAGE_STYLES.map(s => ({ ...s }));
  const defaultStyleId = styles.some(s => s.id === cfg.defaultStyleId) ? cfg.defaultStyleId : styles[0].id;
  return { ...cfg, styles, defaultStyleId };
}

function resolveEndpointAndKey(
  config: KuroEngineConfig,
  provider: ImageGenProvider,
  connectionId?: string,
): { baseUrl: string; apiKey: string } {
  const conns = config.connections || {};
  const explicit = connectionId ? conns[connectionId] : undefined;
  let apiKey = explicit?.apiKey ? resolveSecret(explicit.apiKey) : '';
  let baseUrl = (explicit?.baseUrl || '').trim().replace(/\/+$/, '');

  // Fallback to any connection or config.api if none explicitly chosen
  if (!apiKey) {
    const firstWithKey = Object.values(conns).find(c => c.apiKey && resolveSecret(c.apiKey));
    if (firstWithKey) {
      apiKey = resolveSecret(firstWithKey.apiKey);
      if (!baseUrl) baseUrl = (firstWithKey.baseUrl || '').trim().replace(/\/+$/, '');
    } else if (config.api?.key) {
      apiKey = resolveSecret(config.api.key);
      if (!baseUrl) baseUrl = (config.api.baseUrl || '').trim().replace(/\/+$/, '');
    }
  }
  if (!apiKey) throw new Error('No API key configured for image generation. Select a Connection in the Images tab.');

  // Normalize Smolproxy base URLs when a user picks a general Smolproxy connection
  const isSmol = /smolproxy\.org/i.test(baseUrl);
  if (isSmol) {
    if (provider === 'openai-responses' || provider === 'openai-images') {
      baseUrl = 'https://smolproxy.org/openai';
    } else if (provider === 'google-gemini') {
      baseUrl = 'https://smolproxy.org/google/v1beta';
    } else if (provider === 'alibaba-chat') {
      baseUrl = 'https://smolproxy.org/alibaba';
    }
  } else if (!baseUrl) {
    if (provider === 'google-gemini') baseUrl = 'https://generativelanguage.googleapis.com/v1beta';
    else if (provider === 'alibaba-chat') baseUrl = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    else baseUrl = 'https://api.openai.com/v1';
  }
  return { baseUrl, apiKey };
}

function findFirstImageUrlOrBase64(obj: unknown): { url?: string; b64?: string; mime?: string } {
  const stack: unknown[] = [obj];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur) continue;
    if (typeof cur === 'string') {
      if (cur.startsWith('http') && /(\.png|\.jpe?g|\.webp|oss-)/i.test(cur)) return { url: cur };
      continue;
    }
    if (Array.isArray(cur)) {
      for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
      continue;
    }
    if (typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      if (typeof rec.b64_json === 'string' && rec.b64_json.length > 100) return { b64: rec.b64_json, mime: 'image/png' };
      if (rec.type === 'image_generation_call' && typeof rec.result === 'string' && rec.result.length > 100) {
        return { b64: rec.result, mime: 'image/png' };
      }
      const inline = (rec.inlineData || rec.inline_data) as Record<string, unknown> | undefined;
      if (inline && typeof inline.data === 'string' && inline.data.length > 100) {
        return { b64: inline.data, mime: String(inline.mimeType || inline.mime_type || 'image/png') };
      }
      if (typeof rec.image === 'string' && rec.image.startsWith('http')) return { url: rec.image };
      if (typeof rec.url === 'string' && rec.url.startsWith('http')) return { url: rec.url };
      for (const v of Object.values(rec)) stack.push(v);
    }
  }
  return {};
}

export async function generatePortraitImage(opts: {
  config: KuroEngineConfig;
  prompt: string;
  provider?: ImageGenProvider;
  modelId?: string;
  connection?: string;
  size?: string;
  quality?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
  signal?: AbortSignal;
  observe?: ProviderObserver;
}): Promise<{ dataUrl: string; mimeType: string; latencyMs: number; modelId: string; provider: ImageGenProvider }> {
  const imgCfg = normalizeImageGenConfig(opts.config.imageGen);
  const provider = opts.provider || imgCfg.provider;
  const modelId = (opts.modelId || imgCfg.modelId || 'gpt-5.5').trim();
  const connectionId = opts.connection !== undefined ? opts.connection : imgCfg.connection;
  const size = opts.size || imgCfg.size || '1024x1024';
  const quality = opts.quality || imgCfg.quality || 'medium';
  const timeoutMs = opts.timeoutMs ?? 150_000;
  const { baseUrl, apiKey } = resolveEndpointAndKey(opts.config, provider, connectionId);

  let endpoint = '';
  let headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let body: Record<string, unknown> = {};

  if (provider === 'openai-responses') {
    endpoint = `${baseUrl}/responses`;
    headers.Authorization = `Bearer ${apiKey}`;
    const isImageToolModel = /^gpt-image-/i.test(modelId);
    const toolDef: Record<string, unknown> = { type: 'image_generation', size, quality };
    if (isImageToolModel) toolDef.model = modelId;
    body = {
      model: isImageToolModel ? 'gpt-5.5' : modelId,
      input: `Generate this portrait image directly with no questions: ${opts.prompt}`,
      tools: [toolDef],
      tool_choice: { type: 'image_generation' },
    };
  } else if (provider === 'google-gemini') {
    const cleanModel = modelId.replace(/^models\//, '');
    endpoint = `${baseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent`;
    headers['x-goog-api-key'] = apiKey;
    body = {
      contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
    };
  } else if (provider === 'alibaba-chat') {
    endpoint = `${baseUrl}/chat/completions`;
    headers.Authorization = `Bearer ${apiKey}`;
    body = {
      model: modelId,
      messages: [{ role: 'user', content: [{ type: 'text', text: opts.prompt }] }],
    };
  } else {
    endpoint = `${baseUrl}/images/generations`;
    headers.Authorization = `Bearer ${apiKey}`;
    body = { model: modelId, prompt: opts.prompt, n: 1, size };
  }

  const started = Date.now();
  opts.observe?.({ kind: 'request', endpoint, data: { provider, modelId, body }, secrets: [apiKey] });

  const doOnce = async () => {
    const timeoutSig = AbortSignal.timeout(timeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSig]) : timeoutSig;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
    const text = await resp.text();
    if (!resp.ok) {
      const err: Error & { status?: number } = new Error(`Image provider HTTP ${resp.status}: ${text.slice(0, 300)}`);
      err.status = resp.status;
      throw err;
    }
    return JSON.parse(text);
  };

  let parsed: unknown;
  try {
    parsed = await doOnce();
  } catch (err: any) {
    // OpenAI Responses image_generation occasionally returns transient HTTP 500; retry once automatically.
    if (provider === 'openai-responses' && err?.status === 500 && !opts.signal?.aborted) {
      parsed = await doOnce();
    } else {
      opts.observe?.({ kind: 'response', endpoint, data: { error: err?.message || String(err) }, secrets: [apiKey] });
      throw err;
    }
  }

  const found = findFirstImageUrlOrBase64(parsed);
  let mimeType = found.mime || 'image/png';
  let b64 = found.b64 || '';

  if (!b64 && found.url) {
    const imgResp = await fetch(found.url, { signal: AbortSignal.timeout(60_000) });
    if (!imgResp.ok) throw new Error(`Failed to download generated image (HTTP ${imgResp.status})`);
    const ct = imgResp.headers.get('content-type');
    if (ct && ct.startsWith('image/')) mimeType = ct.split(';')[0].trim();
    const buf = Buffer.from(await imgResp.arrayBuffer());
    b64 = buf.toString('base64');
  }

  if (!b64) {
    opts.observe?.({ kind: 'response', endpoint, data: { error: 'No image data found in provider response' }, secrets: [apiKey] });
    throw new Error('Image provider returned no image data');
  }

  const latencyMs = Date.now() - started;
  opts.observe?.({
    kind: 'response',
    endpoint,
    data: { ok: true, mimeType, bytesApprox: Math.round(b64.length * 0.75), latencyMs },
    secrets: [apiKey],
  });

  return {
    dataUrl: `data:${mimeType};base64,${b64}`,
    mimeType,
    latencyMs,
    modelId,
    provider,
  };
}
