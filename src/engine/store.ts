import { createHash, randomUUID } from 'node:crypto';
import { GameDatabase } from '../db/database.js';
import { Session, type SessionData, type Turn, type TurnVariant, type Memory } from './schema.js';

export type Checkpoint = { session: SessionData; memories: Memory[] };
export type Phase = 'before' | 'after';

const AVATAR_REF_PREFIX = 'avatar-ref:';
const AVATAR_INLINE_MIN_LEN = 128;
export const DEFAULT_MAX_CHECKPOINT_TURNS = 50;

export class SessionStore {
  constructor(private db: GameDatabase, private maxCheckpointTurns = DEFAULT_MAX_CHECKPOINT_TURNS) {}

  private dehydrateAvatar(value: string | undefined): string | undefined {
    if (typeof value !== 'string' || value.length <= AVATAR_INLINE_MIN_LEN || value.startsWith(AVATAR_REF_PREFIX)) {
      return value;
    }
    const hash = createHash('sha256').update(value).digest('hex');
    this.db.run('INSERT OR IGNORE INTO avatars (hash, data) VALUES (?, ?)', [hash, value]);
    return AVATAR_REF_PREFIX + hash;
  }

  private hydrateAvatar(value: string | undefined, cache: Map<string, string | undefined>): string | undefined {
    if (typeof value !== 'string' || !value.startsWith(AVATAR_REF_PREFIX)) return value;
    const hash = value.slice(AVATAR_REF_PREFIX.length);
    if (cache.has(hash)) return cache.get(hash);
    const row = this.db.get('SELECT data FROM avatars WHERE hash = ?', [hash]);
    const resolved = typeof row?.data === 'string' ? row.data : undefined;
    cache.set(hash, resolved);
    return resolved;
  }

  private dehydrateSession(session: SessionData): SessionData {
    let changed = false;
    let nextPlayer = session.player;
    const dehydratedPlayerAvatar = this.dehydrateAvatar(session.player.avatar);
    if (dehydratedPlayerAvatar !== session.player.avatar) {
      nextPlayer = { ...session.player, avatar: dehydratedPlayerAvatar };
      changed = true;
    }
    let nextCharacters = session.characters;
    for (let i = 0; i < session.characters.length; i++) {
      const c = session.characters[i];
      const dehydrated = this.dehydrateAvatar(c.avatar);
      if (dehydrated !== c.avatar) {
        if (nextCharacters === session.characters) nextCharacters = [...session.characters];
        nextCharacters[i] = { ...c, avatar: dehydrated };
        changed = true;
      }
    }
    return changed ? { ...session, player: nextPlayer, characters: nextCharacters } : session;
  }

  private hydrateSession(session: SessionData, cache = new Map<string, string | undefined>()): SessionData {
    let changed = false;
    let nextPlayer = session.player;
    const hydratedPlayerAvatar = this.hydrateAvatar(session.player.avatar, cache);
    if (hydratedPlayerAvatar !== session.player.avatar) {
      nextPlayer = { ...session.player };
      if (hydratedPlayerAvatar === undefined) delete nextPlayer.avatar;
      else nextPlayer.avatar = hydratedPlayerAvatar;
      changed = true;
    }
    let nextCharacters = session.characters;
    for (let i = 0; i < session.characters.length; i++) {
      const c = session.characters[i];
      const hydrated = this.hydrateAvatar(c.avatar, cache);
      if (hydrated !== c.avatar) {
        if (nextCharacters === session.characters) nextCharacters = [...session.characters];
        const copy = { ...c };
        if (hydrated === undefined) delete copy.avatar;
        else copy.avatar = hydrated;
        nextCharacters[i] = copy;
        changed = true;
      }
    }
    return changed ? { ...session, player: nextPlayer, characters: nextCharacters } : session;
  }

  private dehydrateTurn(turn: Turn): Turn {
    if (!Array.isArray(turn.variants) || turn.variants.length === 0) return turn;
    let changed = false;
    const nextVariants: TurnVariant[] = turn.variants.map(variant => {
      if (!variant.checkpoint?.session) return variant;
      const dehydrated = this.dehydrateSession(variant.checkpoint.session);
      if (dehydrated === variant.checkpoint.session) return variant;
      changed = true;
      return { ...variant, checkpoint: { ...variant.checkpoint, session: dehydrated } };
    });
    return changed ? { ...turn, variants: nextVariants } : turn;
  }

  private hydrateTurn(turn: Turn, cache = new Map<string, string | undefined>()): Turn {
    if (!Array.isArray(turn.variants) || turn.variants.length === 0) return turn;
    let changed = false;
    const nextVariants: TurnVariant[] = turn.variants.map(variant => {
      if (!variant.checkpoint?.session) return variant;
      const hydrated = this.hydrateSession(variant.checkpoint.session, cache);
      if (hydrated === variant.checkpoint.session) return variant;
      changed = true;
      return { ...variant, checkpoint: { ...variant.checkpoint, session: hydrated } };
    });
    return changed ? { ...turn, variants: nextVariants } : turn;
  }

  private pruneCheckpoints(sessionId: string): number {
    if (!Number.isFinite(this.maxCheckpointTurns) || this.maxCheckpointTurns <= 0) return 0;
    const rows = this.db.all(
      'SELECT DISTINCT sequence FROM checkpoints WHERE session_id = ? AND sequence > 0 ORDER BY sequence DESC',
      [sessionId],
    );
    if (rows.length <= this.maxCheckpointTurns) return 0;
    const cutoff = rows[this.maxCheckpointTurns - 1].sequence as number;
    const countRow = this.db.get(
      'SELECT COUNT(*) as count FROM checkpoints WHERE session_id = ? AND sequence > 0 AND sequence < ?',
      [sessionId, cutoff],
    );
    const toDelete = Number(countRow?.count ?? 0);
    if (toDelete > 0) {
      this.db.run(
        'DELETE FROM checkpoints WHERE session_id = ? AND sequence > 0 AND sequence < ?',
        [sessionId, cutoff],
      );
    }
    return toDelete;
  }

  private pruneOrphanAvatars(): number {
    const allHashes = this.db.all('SELECT hash FROM avatars').map(r => r.hash as string);
    if (allHashes.length === 0) return 0;
    const referenced = new Set<string>();
    const refRegex = /avatar-ref:([0-9a-f]{64})/g;
    for (const table of ['sessions', 'checkpoints', 'turns']) {
      for (const row of this.db.all(`SELECT document FROM ${table} WHERE document LIKE '%avatar-ref:%'`)) {
        const doc = row.document as string;
        let match: RegExpExecArray | null;
        refRegex.lastIndex = 0;
        while ((match = refRegex.exec(doc)) !== null) {
          referenced.add(match[1]);
        }
      }
    }
    let removed = 0;
    for (const hash of allHashes) {
      if (!referenced.has(hash)) {
        this.db.run('DELETE FROM avatars WHERE hash = ?', [hash]);
        removed++;
      }
    }
    return removed;
  }

  compact(batchSize = 20): { migratedRows: number; prunedCheckpoints: number; prunedAvatars: number } {
    let migratedRows = 0;
    let prunedCheckpoints = 0;
    let prunedAvatars = 0;
    const limit = Math.max(1, Math.floor(batchSize));
    this.db.transaction(() => {
      // Prune expired checkpoints first so we don't deserialize snapshots that are about to be deleted.
      for (const row of this.db.all('SELECT DISTINCT session_id FROM checkpoints')) {
        prunedCheckpoints += this.pruneCheckpoints(row.session_id as string);
      }
      let lastRowid = 0;
      while (true) {
        const rows = this.db.all(
          `SELECT rowid, id, document FROM sessions WHERE rowid > ? AND document LIKE '%"avatar":"data:%' ORDER BY rowid LIMIT ?`,
          [lastRowid, limit],
        );
        if (rows.length === 0) break;
        for (const row of rows) {
          lastRowid = Number(row.rowid);
          const parsed = JSON.parse(row.document) as SessionData;
          const dehydrated = this.dehydrateSession(parsed);
          if (dehydrated !== parsed) {
            this.db.run('UPDATE sessions SET document = ? WHERE id = ?', [JSON.stringify(dehydrated), row.id]);
            migratedRows++;
          }
        }
      }
      lastRowid = 0;
      while (true) {
        const rows = this.db.all(
          `SELECT rowid, session_id, sequence, phase, document FROM checkpoints WHERE rowid > ? AND document LIKE '%"avatar":"data:%' ORDER BY rowid LIMIT ?`,
          [lastRowid, limit],
        );
        if (rows.length === 0) break;
        for (const row of rows) {
          lastRowid = Number(row.rowid);
          const parsed = JSON.parse(row.document) as Checkpoint;
          const dehydrated = this.dehydrateSession(parsed.session);
          if (dehydrated !== parsed.session) {
            this.db.run(
              'UPDATE checkpoints SET document = ? WHERE session_id = ? AND sequence = ? AND phase = ?',
              [JSON.stringify({ ...parsed, session: dehydrated }), row.session_id, row.sequence, row.phase],
            );
            migratedRows++;
          }
        }
      }
      lastRowid = 0;
      while (true) {
        const rows = this.db.all(
          `SELECT rowid, session_id, sequence, document FROM turns WHERE rowid > ? AND document LIKE '%"avatar":"data:%' ORDER BY rowid LIMIT ?`,
          [lastRowid, limit],
        );
        if (rows.length === 0) break;
        for (const row of rows) {
          lastRowid = Number(row.rowid);
          const parsed = JSON.parse(row.document) as Turn;
          const dehydrated = this.dehydrateTurn(parsed);
          if (dehydrated !== parsed) {
            this.db.run(
              'UPDATE turns SET document = ? WHERE session_id = ? AND sequence = ?',
              [JSON.stringify(dehydrated), row.session_id, row.sequence],
            );
            migratedRows++;
          }
        }
      }
      prunedAvatars = this.pruneOrphanAvatars();
    });
    if (migratedRows > 0 || prunedCheckpoints > 0 || prunedAvatars > 0) {
      this.db.vacuum();
    }
    return { migratedRows, prunedCheckpoints, prunedAvatars };
  }

  compactIfNeeded(): boolean {
    const hasInlineAvatar = ['sessions', 'checkpoints', 'turns'].some(table =>
      Boolean(this.db.get(`SELECT 1 as found FROM ${table} WHERE document LIKE '%"avatar":"data:%' LIMIT 1`)),
    );
    const hasExcessCheckpoints = Number.isFinite(this.maxCheckpointTurns) && this.maxCheckpointTurns > 0 && Boolean(
      this.db.get(
        `SELECT session_id FROM checkpoints WHERE sequence > 0 GROUP BY session_id HAVING COUNT(DISTINCT sequence) > ? LIMIT 1`,
        [this.maxCheckpointTurns],
      ),
    );
    if (!hasInlineAvatar && !hasExcessCheckpoints) return false;
    this.compact();
    return true;
  }

  list() {
    return this.db.all('SELECT document FROM sessions ORDER BY updated_at DESC').map(row => {
      const s = Session.parse(JSON.parse(row.document));
      return { id: s.id, name: s.name, user: s.user, revision: s.revision, updatedAt: s.updatedAt };
    });
  }

  get(id: string): SessionData {
    const row = this.db.get('SELECT document FROM sessions WHERE id = ?', [id]);
    if (!row) throw new Error('Session not found');
    return Session.parse(this.hydrateSession(JSON.parse(row.document)));
  }

  exportSession(id: string) {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      session: this.get(id),
      turns: this.turns(id, -1, false),
      memories: this.memories(id),
    };
  }

  importSession(rawBundle: unknown): SessionData {
    if (!rawBundle || typeof rawBundle !== 'object' || Array.isArray(rawBundle)) {
      throw new Error('Invalid chat export file: expected a JSON object');
    }
    const obj = rawBundle as Record<string, unknown>;
    const rawSession = (obj.session && typeof obj.session === 'object' && !Array.isArray(obj.session))
      ? (obj.session as Record<string, unknown>)
      : obj;
    const rawTurns = Array.isArray(obj.turns) ? (obj.turns as Turn[]) : [];
    const rawMemories = Array.isArray(obj.memories) ? (obj.memories as Memory[]) : [];

    const newId = randomUUID();
    const now = new Date().toISOString();
    const prepared = Session.parse({
      ...rawSession,
      id: newId,
      revision: 1,
      updatedAt: now,
    });

    const cleanTurns: Turn[] = rawTurns
      .filter(t => t && typeof t === 'object' && typeof (t as Turn).sequence === 'number')
      .map(t => ({
        ...t,
        variants: Array.isArray(t.variants)
          ? t.variants.map(({ checkpoint: _cp, ...rest }) => rest)
          : undefined,
      }))
      .sort((a, b) => a.sequence - b.sequence);

    const cleanMemories: Memory[] = rawMemories
      .filter(m => m && typeof m === 'object' && typeof (m as Memory).summary === 'string')
      .map(m => ({
        ...m,
        id: typeof m.id === 'string' && m.id ? m.id : randomUUID(),
      }));

    this.db.transaction(() => {
      this.db.run('INSERT INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        [prepared.id, prepared.revision, JSON.stringify(this.dehydrateSession(prepared)), prepared.updatedAt]);
      for (const turn of cleanTurns) {
        this.db.run('INSERT INTO turns (session_id, sequence, document) VALUES (?, ?, ?)',
          [prepared.id, turn.sequence, JSON.stringify(this.dehydrateTurn(turn))]);
      }
      for (const memory of cleanMemories) {
        this.db.run('INSERT INTO scene_memories (session_id, id, document) VALUES (?, ?, ?)',
          [prepared.id, memory.id, JSON.stringify(memory)]);
      }
      const lastSeq = cleanTurns.at(-1)?.sequence ?? 0;
      this.snapshot(lastSeq, 'after', prepared, cleanMemories);
      if (lastSeq > 0 && cleanTurns.some(t => t.sequence === 0)) {
        this.snapshot(0, 'after', prepared, []);
      }
    });
    return prepared;
  }

  delete(id: string): void {
    this.db.transaction(() => {
      const existing = this.db.get('SELECT id FROM sessions WHERE id = ?', [id]);
      if (!existing) throw new Error('Session not found');
      for (const table of ['turns', 'scene_memories', 'checkpoints']) {
        this.db.run(`DELETE FROM ${table} WHERE session_id = ?`, [id]);
      }
      this.db.run('DELETE FROM sessions WHERE id = ?', [id]);
      this.pruneOrphanAvatars();
    });
    this.db.vacuum();
  }

  turns(id: string, after = -1, includeVariantCheckpoints = true): Turn[] {
    const cache = new Map<string, string | undefined>();
    return this.db.all('SELECT document FROM turns WHERE session_id = ? AND sequence > ? ORDER BY sequence', [id, after])
      .map(row => {
        const parsed = JSON.parse(row.document) as Turn;
        if (!includeVariantCheckpoints) {
          if (!Array.isArray(parsed.variants) || parsed.variants.length === 0) return parsed;
          return {
            ...parsed,
            variants: parsed.variants.map(({ checkpoint: _cp, ...rest }) => rest),
          };
        }
        return this.hydrateTurn(parsed, cache);
      });
  }

  memories(id: string): Memory[] {
    return this.db.all('SELECT document FROM scene_memories WHERE session_id = ?', [id])
      .map(row => JSON.parse(row.document) as Memory)
      .sort((a, b) => a.fromTurn - b.fromTurn || a.throughTurn - b.throughTurn);
  }

  updateMemory(sessionId: string, memId: string, patch: { summary?: string; keywords?: string[] }): Memory {
    let updated: Memory | null = null;
    this.db.transaction(() => {
      const row = this.db.get('SELECT document FROM scene_memories WHERE session_id = ? AND id = ?', [sessionId, memId]);
      if (!row) throw new Error('Summary not found');
      const existing = JSON.parse(row.document) as Memory;
      updated = {
        ...existing,
        ...(typeof patch.summary === 'string' ? { summary: patch.summary.trim() } : {}),
        ...(Array.isArray(patch.keywords) ? { keywords: patch.keywords.map(k => k.trim()).filter(Boolean) } : {}),
      };
      this.db.run('UPDATE scene_memories SET document = ? WHERE session_id = ? AND id = ?', [JSON.stringify(updated), sessionId, memId]);
    });
    return updated!;
  }

  replaceMemory(sessionId: string, memory: Memory): Memory {
    this.db.transaction(() => {
      const row = this.db.get('SELECT id FROM scene_memories WHERE session_id = ? AND id = ?', [sessionId, memory.id]);
      if (!row) throw new Error('Summary not found');
      this.db.run('UPDATE scene_memories SET document = ? WHERE session_id = ? AND id = ?', [JSON.stringify(memory), sessionId, memory.id]);
    });
    return memory;
  }

  deleteMemory(sessionId: string, memId: string): SessionData {
    let updatedSession: SessionData | null = null;
    this.db.transaction(() => {
      const row = this.db.get('SELECT id FROM scene_memories WHERE session_id = ? AND id = ?', [sessionId, memId]);
      if (!row) throw new Error('Summary not found');
      this.db.run('DELETE FROM scene_memories WHERE session_id = ? AND id = ?', [sessionId, memId]);
      const remaining = this.memories(sessionId);
      const maxThrough = remaining.reduce((max, m) => Math.max(max, m.throughTurn), 0);
      const session = this.get(sessionId);
      if (session.summarizedThrough > maxThrough) {
        session.summarizedThrough = maxThrough;
        session.revision++;
        session.updatedAt = new Date().toISOString();
        this.db.run('UPDATE sessions SET revision = ?, document = ?, updated_at = ? WHERE id = ?',
          [session.revision, JSON.stringify(this.dehydrateSession(session)), session.updatedAt, sessionId]);
      }
      updatedSession = session;
    });
    return updatedSession!;
  }

  private snapshot(sequence: number, phase: Phase, session: SessionData, memories = this.memories(session.id)) {
    const dehydrated = this.dehydrateSession(session);
    this.db.run('INSERT OR REPLACE INTO checkpoints (session_id, sequence, phase, document) VALUES (?, ?, ?, ?)',
      [session.id, sequence, phase, JSON.stringify({ session: dehydrated, memories })]);
  }

  history(id: string): { sequence: number; phase: Phase }[] {
    const sequence = this.turns(id).at(-1)?.sequence ?? 0;
    // Older saves can only seed their current state, never reconstructed past values.
    if (!this.db.get('SELECT sequence FROM checkpoints WHERE session_id = ? AND sequence = ? AND phase = ?', [id, sequence, 'after'])) {
      this.snapshot(sequence, 'after', this.get(id));
    }
    return this.db.all('SELECT sequence, phase FROM checkpoints WHERE session_id = ?', [id]) as { sequence: number; phase: Phase }[];
  }

  checkpoint(id: string, sequence: number, phase: Phase): Checkpoint {
    this.history(id);
    const row = this.db.get('SELECT document FROM checkpoints WHERE session_id = ? AND sequence = ? AND phase = ?', [id, sequence, phase]);
    if (!row) throw new Error('No state checkpoint exists for this point in the chat');
    const data = JSON.parse(row.document);
    return { session: Session.parse(this.hydrateSession(data.session)), memories: data.memories };
  }

  replace(sourceId: string, expectedRevision: number, checkpoint: Checkpoint, through: number,
    turn?: Turn, memory?: Memory, before?: SessionData): void {
    this.db.transaction(() => {
      if (this.get(sourceId).revision !== expectedRevision) throw new Error('Session changed; reload before retrying');
      const session = checkpoint.session;
      const fork = session.id !== sourceId;
      if (fork && this.db.get('SELECT id FROM sessions WHERE id = ?', [session.id])) throw new Error('Session already exists');
      const turns = this.turns(sourceId).filter(t => t.sequence <= through);
      const checkpoints = this.db.all('SELECT sequence, phase, document FROM checkpoints WHERE session_id = ? AND sequence <= ?', [sourceId, through]);
      for (const table of ['turns', 'scene_memories', 'checkpoints']) this.db.run(`DELETE FROM ${table} WHERE session_id = ?`, [session.id]);
      this.db.run('INSERT OR REPLACE INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        [session.id, session.revision, JSON.stringify(this.dehydrateSession(session)), session.updatedAt]);
      for (const entry of [...turns, ...(turn ? [turn] : [])]) this.db.run('INSERT INTO turns (session_id, sequence, document) VALUES (?, ?, ?)',
        [session.id, entry.sequence, JSON.stringify(this.dehydrateTurn(entry))]);
      for (const entry of [...checkpoint.memories, ...(memory ? [memory] : [])]) this.db.run('INSERT INTO scene_memories (session_id, id, document) VALUES (?, ?, ?)',
        [session.id, entry.id, JSON.stringify(entry)]);
      for (const entry of checkpoints) {
        const data = JSON.parse(entry.document);
        data.session.id = session.id; data.session.name = session.name;
        data.session = this.dehydrateSession(data.session);
        this.db.run('INSERT INTO checkpoints (session_id, sequence, phase, document) VALUES (?, ?, ?, ?)',
          [session.id, entry.sequence, entry.phase, JSON.stringify(data)]);
      }
      if (turn && before) this.snapshot(turn.sequence, 'before', before, checkpoint.memories);
      this.snapshot(turn?.sequence ?? through, 'after', session);
      this.pruneCheckpoints(session.id);
    });
  }

  commit(session: SessionData, expectedRevision: number | null, turn?: Turn, memory?: Memory): void {
    this.db.transaction(() => {
      const existing = this.db.get('SELECT revision FROM sessions WHERE id = ?', [session.id]);
      if (expectedRevision === null ? existing !== null : existing?.revision !== expectedRevision) {
        throw new Error('Session changed; reload before retrying');
      }
      if (turn && existing) {
        const before = this.get(session.id);
        const sequence = this.turns(session.id).at(-1)?.sequence ?? 0;
        this.snapshot(sequence, 'after', before);
        this.snapshot(turn.sequence, 'before', before);
      }
      this.db.run('INSERT OR REPLACE INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        [session.id, session.revision, JSON.stringify(this.dehydrateSession(session)), session.updatedAt]);
      if (turn) this.db.run('INSERT INTO turns (session_id, sequence, document) VALUES (?, ?, ?)',
        [session.id, turn.sequence, JSON.stringify(this.dehydrateTurn(turn))]);
      if (memory) this.db.run('INSERT INTO scene_memories (session_id, id, document) VALUES (?, ?, ?)',
        [session.id, memory.id, JSON.stringify(memory)]);
      this.snapshot(turn?.sequence ?? this.turns(session.id).at(-1)?.sequence ?? 0, 'after', session);
      this.pruneCheckpoints(session.id);
    });
  }

  updateTurn(session: SessionData, expectedRevision: number, turn: Turn): void {
    this.db.transaction(() => {
      const existing = this.db.get('SELECT revision FROM sessions WHERE id = ?', [session.id]);
      if (!existing || existing.revision !== expectedRevision) {
        throw new Error('Session changed; reload before retrying');
      }
      const turnRow = this.db.get('SELECT sequence FROM turns WHERE session_id = ? AND sequence = ?', [session.id, turn.sequence]);
      if (!turnRow) throw new Error('Turn not found');
      this.db.run('UPDATE turns SET document = ? WHERE session_id = ? AND sequence = ?',
        [JSON.stringify(this.dehydrateTurn(turn)), session.id, turn.sequence]);
      this.db.run('INSERT OR REPLACE INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        [session.id, session.revision, JSON.stringify(this.dehydrateSession(session)), session.updatedAt]);
      const lastSeq = this.turns(session.id).at(-1)?.sequence ?? 0;
      if (turn.sequence === lastSeq) {
        this.snapshot(turn.sequence, 'after', session);
      }
    });
  }
}
