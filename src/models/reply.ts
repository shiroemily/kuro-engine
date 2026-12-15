export function processReply(raw: string, options: { startReplyWith?: string; responseFormat?: 'json' | 'text'; showReplyPrefix?: boolean }) {
  const prefix = options.startReplyWith || '';
  let text = raw;
  // A complete structured response is not a continuation of the prefill.
  if (options.responseFormat === 'json') {
    try { JSON.parse(raw); return { text: raw, reasoning: '' }; } catch {}
    const fenced = raw.match(/^\s*```(?:json)?\s*([\s\S]*?)```\s*$/);
    if (fenced) try { JSON.parse(fenced[1]); return { text: raw, reasoning: '' }; } catch {}
  }
  const openTag = prefix.match(/<(thinking|think)>/);
  const continuesReasoning = openTag && !prefix.includes(`</${openTag[1]}>`) && raw.includes(`</${openTag[1]}>`);
  if (prefix && !raw.startsWith(prefix) && (continuesReasoning || options.responseFormat === 'json' || options.showReplyPrefix)) text = prefix + raw;
  const reasoning: string[] = [];
  text = text.replace(/<(thinking|think)>([\s\S]*?)<\/\1>/g, (_, _tag, body: string) => { reasoning.push(body.trim()); return ''; });
  if (options.responseFormat !== 'json' && !options.showReplyPrefix && prefix && text.startsWith(prefix)) text = text.slice(prefix.length);
  return { text: text.trim(), reasoning: reasoning.join('\n\n') };
}
