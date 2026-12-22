import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export type ProviderObservation = { kind: 'request' | 'response'; endpoint: string; data: unknown; secrets?: string[] };
export type ProviderObserver = (event: ProviderObservation) => void;
export type TraceEntry = {
  id: string; runId: string; stage: string; model?: string; startedAt: string;
  status: 'running' | 'success' | 'error'; durationMs?: number; error?: string;
  endpoint?: string; request?: unknown; response?: unknown; reply?: string;
  reasoning?: string; output?: unknown; tokensIn?: number; tokensOut?: number;
  cachedTokens?: number;
};

function extractCachedTokens(response: unknown): number | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const r = response as any;
  const candidates = [
    r.usageMetadata?.cachedContentTokenCount,
    r.body?.usageMetadata?.cachedContentTokenCount,
    r.usage?.prompt_tokens_details?.cached_tokens,
    r.usage?.input_tokens_details?.cached_tokens,
    r.body?.usage?.prompt_tokens_details?.cached_tokens,
    r.body?.usage?.input_tokens_details?.cached_tokens,
    r.usage?.cache_read_input_tokens,
    r.body?.usage?.cache_read_input_tokens,
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  }
  return undefined;
}

export class Diagnostics {
  private entries: TraceEntry[] = [];
  private secrets = new Set<string>();
  constructor(private path: string) {
    try { if (existsSync(path)) this.entries = JSON.parse(readFileSync(path, 'utf8')); } catch { this.entries = []; }
    for (const entry of this.entries) if (entry.status === 'running') { entry.status = 'error'; entry.error = 'Server stopped before this step completed'; }
  }

  private sanitize(value: unknown): any {
    if (typeof value === 'string') {
      let result = value;
      for (const secret of this.secrets) result = result.split(secret).join('[redacted]');
      return result.length > 500000 ? result.slice(0, 500000) + '\n[truncated at 500,000 characters]' : result;
    }
    if (Array.isArray(value)) return value.map(item => this.sanitize(item));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, /^(authorization|proxy-authorization|api[-_]?key|x-api-key|x-goog-api-key|cookie|set-cookie)$/i.test(key) ? '[redacted]' : this.sanitize(item)]));
    return value;
  }

  begin(runId: string, stage: string, model?: string): TraceEntry {
    const entry: TraceEntry = { id: randomUUID(), runId, stage, model, startedAt: new Date().toISOString(), status: 'running' };
    this.entries.push(entry); this.persist(); return entry;
  }

  update(id: string, patch: Partial<TraceEntry>, secrets: string[] = []): void {
    for (const secret of secrets) if (secret) this.secrets.add(secret);
    const entry = this.entries.find(entry => entry.id === id);
    if (entry) {
      Object.assign(entry, this.sanitize(patch));
      if (patch.response !== undefined && entry.cachedTokens === undefined) {
        const cached = extractCachedTokens(entry.response);
        if (cached !== undefined) entry.cachedTokens = cached;
      }
    }
    this.persist();
  }

  finish(id: string, patch: Partial<TraceEntry>): void {
    const entry = this.entries.find(entry => entry.id === id);
    if (entry) this.update(id, { durationMs: Date.now() - Date.parse(entry.startedAt), ...patch });
  }

  list() {
    return [...this.entries].reverse().map(({ request, response, output, reply, reasoning, ...entry }) => {
      const cachedTokens = entry.cachedTokens ?? extractCachedTokens(response);
      return cachedTokens !== undefined ? { ...entry, cachedTokens } : entry;
    });
  }
  get(id: string) { return this.entries.find(entry => entry.id === id); }
  export() { return this.entries; }
  clear() { this.entries = []; this.persist(); }

  private persist() {
    while (this.entries.length > 100 || (this.entries.length > 1 && JSON.stringify(this.entries).length > 10000000)) {
      const index = this.entries.findIndex(entry => entry.status !== 'running');
      if (index < 0) break;
      this.entries.splice(index, 1);
    }
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path + '.tmp', JSON.stringify(this.entries));
      renameSync(this.path + '.tmp', this.path);
    } catch { console.error('Could not write diagnostics file'); }
  }
}
