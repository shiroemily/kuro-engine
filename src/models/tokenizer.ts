import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { encode as encodeO200k } from 'gpt-tokenizer/encoding/o200k_base';
import { encode as encodeCl100k } from 'gpt-tokenizer/encoding/cl100k_base';

const require = createRequire(import.meta.url);

export type TokenizerKind = 'auto' | 'gemma' | 'claude' | 'o200k' | 'cl100k';
export type ResolvedTokenizerKind = Exclude<TokenizerKind, 'auto'>;

let gemmaPromise: Promise<any | null> | null = null;
let claudePromise: Promise<any | null> | null = null;

function getTokenizerFile(name: string): string {
  return resolve(process.cwd(), 'tokenizers', name);
}

async function getGemmaTokenizer(): Promise<any | null> {
  if (!gemmaPromise) {
    gemmaPromise = (async () => {
      const file = getTokenizerFile('gemma.model');
      if (!existsSync(file)) return null;
      const { SentencePieceProcessor } = require('@agnai/sentencepiece-js');
      const sp = new SentencePieceProcessor();
      await sp.load(file);
      return sp;
    })().catch(() => null);
  }
  return gemmaPromise;
}

async function getClaudeTokenizer(): Promise<any | null> {
  if (!claudePromise) {
    claudePromise = (async () => {
      const file = getTokenizerFile('claude.json');
      if (!existsSync(file)) return null;
      const { Tokenizer } = require('@agnai/web-tokenizers');
      const data = readFileSync(file);
      return await Tokenizer.fromBuffer(data);
    })().catch(() => null);
  }
  return claudePromise;
}

export function resolveTokenizerForModel(modelHint?: string, providerHint?: string): ResolvedTokenizerKind {
  const m = String(modelHint || '').toLowerCase();
  const p = String(providerHint || '').toLowerCase();
  if (m.includes('gemini') || m.includes('gemma') || m.includes('learnlm') || p === 'google') return 'gemma';
  if (m.includes('claude') || m.includes('fable') || m.includes('mythos') || p === 'anthropic') return 'claude';
  if (/(?:gpt-4o|gpt-5|gpt-6|o1|o3|o4|astra|sol|luna)/i.test(m)) return 'o200k';
  return 'cl100k';
}

export async function countTokens(
  text: string,
  kind: TokenizerKind = 'auto',
  modelHint?: string,
  providerHint?: string
): Promise<{ tokens: number; tokenizer: ResolvedTokenizerKind }> {
  const resolved: ResolvedTokenizerKind =
    kind === 'auto' ? resolveTokenizerForModel(modelHint, providerHint) : kind;
  if (!text) return { tokens: 0, tokenizer: resolved };

  try {
    if (resolved === 'gemma') {
      const sp = await getGemmaTokenizer();
      if (sp) return { tokens: sp.encodeIds(text).length, tokenizer: 'gemma' };
    } else if (resolved === 'claude') {
      const tok = await getClaudeTokenizer();
      if (tok) return { tokens: tok.encode(text).length, tokenizer: 'claude' };
    } else if (resolved === 'o200k') {
      return { tokens: encodeO200k(text).length, tokenizer: 'o200k' };
    } else if (resolved === 'cl100k') {
      return { tokens: encodeCl100k(text).length, tokenizer: 'cl100k' };
    }
  } catch {
    // Fall through to o200k/char fallback
  }

  return { tokens: encodeO200k(text).length, tokenizer: resolved };
}

export interface MessageTokenBreakdown {
  tokenizer: ResolvedTokenizerKind;
  totalTokens: number;
  totalChars: number;
  perMessage: Array<{ index: number; role: string; chars: number; tokens: number }>;
}

export async function countMessagesTokens(
  messages: Array<{ role: string; content: string }>,
  kind: TokenizerKind = 'auto',
  modelHint?: string,
  providerHint?: string
): Promise<MessageTokenBreakdown> {
  const resolved: ResolvedTokenizerKind =
    kind === 'auto' ? resolveTokenizerForModel(modelHint, providerHint) : kind;
  let totalTokens = 0;
  let totalChars = 0;
  const perMessage: MessageTokenBreakdown['perMessage'] = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const content = typeof m.content === 'string' ? m.content : '';
    const { tokens } = await countTokens(content, resolved);
    // Add ~4 overhead tokens per message turn (standard chat framing estimate)
    const msgTokens = tokens + 4;
    totalTokens += msgTokens;
    totalChars += content.length;
    perMessage.push({ index: i, role: m.role, chars: content.length, tokens });
  }

  return { tokenizer: resolved, totalTokens, totalChars, perMessage };
}
