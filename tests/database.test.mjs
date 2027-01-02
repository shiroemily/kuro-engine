import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { GameDatabase } from '../dist/db/database.js';

async function fixture(t) {
  const directory = mkdtempSync(join(process.cwd(), '.database-test-'));
  const path = join(directory, 'test.db');
  const db = new GameDatabase(path);
  await db.init();
  t.after(() => {
    try { db.close(); } finally { rmSync(directory, { recursive: true, force: true }); }
  });
  db.run('INSERT INTO state (key, value) VALUES (?, ?)', ['value', 'original']);
  return { db, path };
}

test('transaction work failure rolls back and leaves subsequent transactions usable', async t => {
  const { db } = await fixture(t);
  const failure = new Error('work failed');
  assert.throws(() => db.transaction(() => {
    db.run('UPDATE state SET value = ? WHERE key = ?', ['discarded', 'value']);
    throw failure;
  }), error => error === failure);
  assert.equal(db.get('SELECT value FROM state WHERE key = ?', ['value']).value, 'original');
  db.transaction(() => db.run('UPDATE state SET value = ? WHERE key = ?', ['next', 'value']));
  assert.equal(db.get('SELECT value FROM state WHERE key = ?', ['value']).value, 'next');
});

test('post-commit write failure reloads persisted state and permits a later durable commit', async t => {
  const { db, path } = await fixture(t);
  // A directory at the temporary file path causes a real filesystem write failure.
  mkdirSync(path + '.tmp');
  try {
    assert.throws(() => db.transaction(() => {
      db.run('UPDATE state SET value = ? WHERE key = ?', ['discarded', 'value']);
    }));
  } finally {
    rmSync(path + '.tmp', { recursive: true });
  }
  assert.equal(db.get('SELECT value FROM state WHERE key = ?', ['value']).value, 'original');
  db.transaction(() => db.run('UPDATE state SET value = ? WHERE key = ?', ['durable', 'value']));
  const reopened = new GameDatabase(path);
  await reopened.init();
  try {
    assert.equal(reopened.get('SELECT value FROM state WHERE key = ?', ['value']).value, 'durable');
  } finally { reopened.close(); }
});
