const CIRCLED_DIGIT_MAP: Record<string, string> = {
  '⓪': '0', '①': '1', '②': '2', '③': '3', '④': '4', '⑤': '5', '⑥': '6', '⑦': '7', '⑧': '8', '⑨': '9',
  '⑩': '10', '⑪': '11', '⑫': '12', '⑬': '13', '⑭': '14', '⑮': '15', '⑯': '16', '⑰': '17', '⑱': '18', '⑲': '19', '⑳': '20',
  '⓿': '0', '❶': '1', '❷': '2', '❸': '3', '❹': '4', '❺': '5', '❻': '6', '❼': '7', '❽': '8', '❾': '9',
  '❿': '10', '⓫': '11', '⓬': '12', '⓭': '13', '⓮': '14', '⓯': '15', '⓰': '16', '⓱': '17', '⓲': '18', '⓳': '19', '⓴': '20',
};

/** Decodes Ages-rule masked output like "¥22¥ (❶❼)" or "¥22¥ (❶ ❾)" -> "17" / "19". */
export function decodeAgeMask(text: string): string {
  if (!text || !text.includes('¥')) return text;
  return text.replace(/¥\d+¥[\s\u3164]*\(([⓪①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳⓿❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴\s\u3164]+)\)/g, (_m, symbols: string) => {
    let decoded = '';
    for (const ch of symbols) {
      if (ch === ' ' || ch === '\u3164' || /\s/.test(ch)) continue;
      decoded += CIRCLED_DIGIT_MAP[ch] ?? ch;
    }
    return decoded;
  });
}

/** Strips hidden <proposed_changes>...</proposed_changes> blocks from narrative prose. */
export function extractProposedChanges(raw: string): { text: string; proposedChanges: string } {
  const blocks: string[] = [];
  const cleaned = raw.replace(/<proposed_changes>([\s\S]*?)<\/proposed_changes>/gi, (_m, body: string) => {
    const trimmed = body.trim();
    if (trimmed) blocks.push(trimmed);
    return '';
  });
  return { text: cleaned.trim(), proposedChanges: blocks.join('\n\n') };
}

/** Strips hidden <opening_scene>...</opening_scene> JSON block from generate-opening prose. */
export function extractOpeningScene(raw: string): { text: string; sceneJson: string } {
  let sceneJson = '';
  const cleaned = raw.replace(/<opening_scene>([\s\S]*?)<\/opening_scene>/gi, (_m, body: string) => {
    sceneJson = body.trim();
    return '';
  });
  return { text: cleaned.trim(), sceneJson };
}

export function processReply(raw: string, options: { startReplyWith?: string; responseFormat?: 'json' | 'text'; showReplyPrefix?: boolean }) {
  const prefix = options.startReplyWith || '';
  let text = raw;
  // A complete structured response is not a continuation of the prefill.
  if (options.responseFormat === 'json') {
    try { JSON.parse(raw); return { text: decodeAgeMask(raw), reasoning: '' }; } catch {}
    const fenced = raw.match(/^\s*```(?:json)?\s*([\s\S]*?)```\s*$/);
    if (fenced) try { JSON.parse(fenced[1]); return { text: decodeAgeMask(raw), reasoning: '' }; } catch {}
  }
  const openTag = prefix.match(/<(thinking|think)>/i);
  const continuesReasoning = openTag && !prefix.toLowerCase().includes(`</${openTag[1].toLowerCase()}>`) && raw.toLowerCase().includes(`</${openTag[1].toLowerCase()}>`);
  if (prefix && !raw.startsWith(prefix) && (continuesReasoning || options.responseFormat === 'json' || options.showReplyPrefix)) text = prefix + raw;
  const reasoning: string[] = [];
  text = text.replace(/<(thinking|think)>([\s\S]*?)<\/\1>/gi, (_, _tag, body: string) => { reasoning.push(body.trim()); return ''; });
  // If the model quoted `</thinking>` inside its own reasoning block, the non-greedy match above
  // closes early and leaves a stray `...</thinking>` fragment before the actual output.
  // Recover by folding everything up to the final closing `</thinking>` / `</think>` into reasoning.
  const strayClose = text.match(/^([\s\S]*)<\/(?:thinking|think)>\s*([\s\S]*)$/i);
  if (strayClose) {
    if (strayClose[1].trim()) reasoning.push(strayClose[1].trim());
    text = strayClose[2];
  }
  if (options.responseFormat !== 'json' && !options.showReplyPrefix && prefix && text.startsWith(prefix)) text = text.slice(prefix.length);
  return {
    text: decodeAgeMask(text.trim()),
    reasoning: decodeAgeMask(reasoning.join('\n\n')),
  };
}

/** Robustly extract a JSON object/array from model output, tolerating leftover </thinking> tags or prose wrappers. */
export function extractJsonFromModelOutput(raw: string): unknown {
  let cleaned = raw.trim();
  const strayClose = cleaned.match(/^[\s\S]*<\/(?:thinking|think|thought|reasoning)>\s*([\s\S]*)$/i);
  if (strayClose && strayClose[1].trim()) cleaned = strayClose[1].trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch {}
  }
  try { return JSON.parse(cleaned); } catch {}
  // Fallback: scan all balanced {...} and [...] blocks respecting JSON strings/escapes.
  // Prefer the last valid JSON object (reasoning text leaked before JSON may contain earlier [...] or example {...} snippets).
  let lastValidObject: unknown = undefined;
  let hasValidObject = false;
  let lastValidArray: unknown = undefined;
  let hasValidArray = false;
  for (let start = 0; start < cleaned.length; start++) {
    const openCh = cleaned[start];
    if (openCh !== '{' && openCh !== '[') continue;
    const closeCh = openCh === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === openCh) depth++;
        else if (ch === closeCh) {
          depth--;
          if (depth === 0) {
            try {
              const parsed = JSON.parse(cleaned.slice(start, i + 1));
              if (openCh === '{') {
                lastValidObject = parsed;
                hasValidObject = true;
              } else {
                lastValidArray = parsed;
                hasValidArray = true;
              }
              start = i; // skip past this valid block
            } catch {
              // Not valid JSON (e.g. prose bracket like [id] or malformed snippet); keep scanning
            }
            break;
          }
        }
      }
    }
  }
  if (hasValidObject) return lastValidObject;
  if (hasValidArray) return lastValidArray;
  throw new SyntaxError('No valid JSON object found in model output');
}
