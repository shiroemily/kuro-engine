import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameDatabase } from '../dist/db/database.js';
import { SessionStore } from '../dist/engine/store.js';

function makeAvatar(seed, size = 2000) {
  return `data:image/png;base64,${seed.repeat(Math.ceil(size / seed.length)).slice(0, size)}`;
}

function makeSession(id, playerAvatar, npcAvatar, revision = 0) {
  const now = new Date().toISOString();
  return {
    id,
    name: `Session ${id}`,
    user: 'Hero',
    persona: 'A traveler',
    premise: 'Test premise',
    revision,
    createdAt: now,
    updatedAt: now,
    pendingAction: '',
    summarizedThrough: 0,
    directorNotes: '',
    world: { id: 'world-1', name: 'Testland', setting: 'Fantasy', lore: '', rules: [], startingScenario: 'You arrive.' },
    player: {
      id: 'player', name: 'Hero', description: 'A traveler', locationId: 'loc-1',
      ...(playerAvatar ? { avatar: playerAvatar } : {}),
    },
    characters: [
      {
        id: 'npc-1', name: 'Aria', description: 'A mage', locationId: 'loc-1',
        ...(npcAvatar ? { avatar: npcAvatar } : {}),
      },
    ],
    locations: [
      { id: 'loc-1', name: 'Square', description: 'Town square', connections: [], characters: ['npc-1'], features: [] },
    ],
    worldInfo: [],
    events: [],
    references: [],
    scene: { id: 'scene-1', locationId: 'loc-1', characterIds: ['npc-1'], time: 'morning', weather: 'clear' },
    settings: {},
  };
}

function makeTurn(sequence, extra = {}) {
  return {
    sequence,
    sceneId: 'scene-1',
    userAction: `Action ${sequence}`,
    narrative: `Narrative ${sequence}`,
    createdAt: new Date().toISOString(),
    update: null,
    tokensIn: 10,
    tokensOut: 20,
    ...extra,
  };
}

test('SessionStore deduplicates avatars across sessions, checkpoints, and turn variants without mutating callers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kuro-storage-'));
  const dbPath = join(dir, 'test.db');
  const db = new GameDatabase(dbPath);
  await db.init();
  try {
    const store = new SessionStore(db);
    const playerAv1 = makeAvatar('PLAYER1_', 4000);
    const npcAv1 = makeAvatar('NPC1_', 4000);
    const npcAv2 = makeAvatar('NPC2_', 4000);

    const s0 = makeSession('sess-1', playerAv1, npcAv1, 0);
    store.commit(s0, null, makeTurn(0));
    // Caller object must not be mutated
    assert.equal(s0.player.avatar, playerAv1);
    assert.equal(s0.characters[0].avatar, npcAv1);

    // Commit turn 1 with updated NPC avatar and a swipe variant carrying its own checkpoint
    const s1 = structuredClone(s0);
    s1.revision = 1;
    s1.characters[0].avatar = npcAv2;
    const turn1 = makeTurn(1, {
      variants: [
        {
          id: 'v1', narrative: 'Alt 1', update: null, createdAt: new Date().toISOString(),
          tokensIn: 5, tokensOut: 10,
          checkpoint: { session: structuredClone(s1), memories: [] },
        },
      ],
      activeVariant: 0,
    });
    store.commit(s1, 0, turn1);

    // Raw DB rows should store avatar-ref:<hash>, never raw base64
    const rawSession = db.get('SELECT document FROM sessions WHERE id = ?', ['sess-1']).document;
    assert.ok(rawSession.includes('avatar-ref:'));
    assert.ok(!rawSession.includes('data:image/png;base64,'));

    const rawCheckpoints = db.all('SELECT document FROM checkpoints WHERE session_id = ?', ['sess-1']);
    for (const row of rawCheckpoints) {
      assert.ok(row.document.includes('avatar-ref:'));
      assert.ok(!row.document.includes('data:image/png;base64,'));
    }

    const rawTurn1 = db.get('SELECT document FROM turns WHERE session_id = ? AND sequence = 1', ['sess-1']).document;
    assert.ok(rawTurn1.includes('avatar-ref:'));
    assert.ok(!rawTurn1.includes('data:image/png;base64,'));

    // Exactly 3 unique avatars stored
    assert.equal(db.all('SELECT hash FROM avatars').length, 3);

    // Reads hydrate transparently, and earlier checkpoint preserves earlier portrait
    const loaded = store.get('sess-1');
    assert.equal(loaded.player.avatar, playerAv1);
    assert.equal(loaded.characters[0].avatar, npcAv2);

    const cp0 = store.checkpoint('sess-1', 0, 'after');
    assert.equal(cp0.session.characters[0].avatar, npcAv1);

    const loadedTurns = store.turns('sess-1');
    assert.equal(loadedTurns[1].variants[0].checkpoint.session.characters[0].avatar, npcAv2);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionStore prunes checkpoints beyond retention window while preserving turn 0', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kuro-prune-'));
  const dbPath = join(dir, 'test.db');
  const db = new GameDatabase(dbPath);
  await db.init();
  try {
    const store = new SessionStore(db, 3);
    const s = makeSession('sess-prune', makeAvatar('P_', 500), makeAvatar('N_', 500), 0);
    store.commit(s, null, makeTurn(0));
    for (let seq = 1; seq <= 6; seq++) {
      s.revision = seq;
      store.commit(s, seq - 1, makeTurn(seq));
    }
    const seqs = [...new Set(store.history('sess-prune').map(h => h.sequence))].sort((a, b) => a - b);
    assert.deepEqual(seqs, [0, 4, 5, 6]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionStore.compactIfNeeded migrates legacy inline avatars and delete() prunes orphans + vacuums', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kuro-compact-'));
  const dbPath = join(dir, 'test.db');
  const db = new GameDatabase(dbPath);
  await db.init();
  try {
    const sharedAv = makeAvatar('SHARED_', 20000);
    const uniqueAv = makeAvatar('UNIQUE_', 20000);
    const legacySession = makeSession('legacy-1', sharedAv, uniqueAv, 0);

    // Simulate legacy DB rows with inline base64 duplicated across session and 10 checkpoints
    db.transaction(() => {
      db.run('INSERT INTO sessions (id, revision, document, updated_at) VALUES (?, ?, ?, ?)',
        ['legacy-1', 0, JSON.stringify(legacySession), legacySession.updatedAt]);
      for (let seq = 0; seq < 10; seq++) {
        db.run('INSERT INTO checkpoints (session_id, sequence, phase, document) VALUES (?, ?, ?, ?)',
          ['legacy-1', seq, 'after', JSON.stringify({ session: legacySession, memories: [] })]);
      }
    });
    const bloatedSize = statSync(dbPath).size;

    const store = new SessionStore(db, 3);
    assert.equal(store.compactIfNeeded(), true);
    assert.equal(store.compactIfNeeded(), false);

    const compactedSize = statSync(dbPath).size;
    assert.ok(compactedSize < bloatedSize / 2, `Expected compacted size (${compactedSize}) < half of bloated (${bloatedSize})`);
    assert.equal(store.get('legacy-1').player.avatar, sharedAv);
    assert.equal(store.get('legacy-1').characters[0].avatar, uniqueAv);

    // Add second session sharing sharedAv, then delete legacy-1
    const s2 = makeSession('sess-2', sharedAv, undefined, 0);
    store.commit(s2, null, makeTurn(0));
    assert.equal(db.all('SELECT hash FROM avatars').length, 2);

    store.delete('legacy-1');
    // uniqueAv should be pruned, sharedAv kept
    assert.equal(db.all('SELECT hash FROM avatars').length, 1);
    assert.equal(store.get('sess-2').player.avatar, sharedAv);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GameDatabase.transaction rolls back cleanly on error via SQLite ROLLBACK', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kuro-tx-'));
  const dbPath = join(dir, 'test.db');
  const db = new GameDatabase(dbPath);
  await db.init();
  try {
    db.run('INSERT INTO state (key, value) VALUES (?, ?)', ['k1', 'v1']);
    assert.throws(() => {
      db.transaction(() => {
        db.run('INSERT INTO state (key, value) VALUES (?, ?)', ['k2', 'v2']);
        throw new Error('boom');
      });
    }, /boom/);
    assert.equal(db.get('SELECT value FROM state WHERE key = ?', ['k1'])?.value, 'v1');
    assert.equal(db.get('SELECT value FROM state WHERE key = ?', ['k2']), null);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
