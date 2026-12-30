import { GameDatabase } from '../db/database.js';
import { Session, type SessionData, type Turn, type Memory } from './schema.js';

export type Checkpoint = { session: SessionData; memories: Memory[] };
export type Phase = 'before' | 'after';

export class SessionStore {
  constructor(private db: GameDatabase) {}

  list() {
    return this.db.all('SELECT document FROM sessions ORDER BY updated_at DESC').map(row => {
      const s = Session.parse(JSON.parse(row.document));
      return { id: s.id, name: s.name, user: s.user, revision: s.revision, updatedAt: s.updatedAt };
    });
  }

  get(id: string): SessionData {
    const row = this.db.get('SELECT document FROM sessions WHERE id = ?', [id]);
    if (!row) throw new Error('Session not found');
    return Session.parse(JSON.parse(row.document));
  }

  delete(id: string): void {
    this.db.transaction(() => {
      const existing = this.db.get('SELECT id FROM sessions WHERE id = ?', [id]);
      if (!existing) throw new Error('Session not found');
      for (const table of ['turns', 'scene_memories', 'checkpoints']) {
        this.db.run(`DELETE FROM ${table} WHERE session_id = ?`, [id]);
      }
      this.db.run('DELETE FROM sessions WHERE id = ?', [id]);
    });
  }

  turns(id: string, after = -1): Turn[] {
    return this.db.all('SELECT document FROM turns WHERE session_id = ? AND sequence > ? ORDER BY sequence', [id, after])
      .map(row => JSON.parse(row.document));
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
          [session.revision, JSON.stringify(session), session.updatedAt, sessionId]);
      }
      updatedSession = session;
    });
    return updatedSession!;
  }

  private snapshot(sequence: number, phase: Phase, session: SessionData, memories = this.memories(session.id)) {
    this.db.run('INSERT OR REPLACE INTO checkpoints (session_id, sequence, phase, document) VALUES (?, ?, ?, ?)',
      [session.id, sequence, phase, JSON.stringify({ session, memories })]);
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
    return { session: Session.parse(data.session), memories: data.memories };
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
        [session.id, session.revision, JSON.stringify(session), session.updatedAt]);
      for (const entry of [...turns, ...(turn ? [turn] : [])]) this.db.run('INSERT INTO turns (session_id, sequence, document) VALUES (?, ?, ?)',
        [session.id, entry.sequence, JSON.stringify(entry)]);
      for (const entry of [...checkpoint.memories, ...(memory ? [memory] : [])]) this.db.run('INSERT INTO scene_memories (session_id, id, document) VALUES (?, ?, ?)',
        [session.id, entry.id, JSON.stringify(entry)]);
      for (const entry of checkpoints) {
        const data = JSON.parse(entry.document);
        data.session.id = session.id; data.session.name = session.name;
        this.db.run('INSERT INTO checkpoints (session_id, sequence, phase, document) VALUES (?, ?, ?, ?)',
          [session.id, entry.sequence, entry.phase, JSON.stringify(data)]);
      }
      if (turn && before) this.snapshot(turn.sequence, 'before', before, checkpoint.memories);
      this.snapshot(turn?.sequence ?? through, 'after', session);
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
        [session.id, session.revision, JSON.stringify(session), session.updatedAt]);
      if (turn) this.db.run('INSERT INTO turns (session_id, sequence, document) VALUES (?, ?, ?)',
        [session.id, turn.sequence, JSON.stringify(turn)]);
      if (memory) this.db.run('INSERT INTO scene_memories (session_id, id, document) VALUES (?, ?, ?)',
        [session.id, memory.id, JSON.stringify(memory)]);
      this.snapshot(turn?.sequence ?? this.turns(session.id).at(-1)?.sequence ?? 0, 'after', session);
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
        [JSON.stringify(turn), session.id, turn.sequence]);
      this.db.run('INSERT OR REPLACE INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        [session.id, session.revision, JSON.stringify(session), session.updatedAt]);
      const lastSeq = this.turns(session.id).at(-1)?.sequence ?? 0;
      if (turn.sequence === lastSeq) {
        this.snapshot(turn.sequence, 'after', session);
      }
    });
  }
}
