import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../dist/engine/context.js';
import { createSampleSessionData } from '../dist/engine/formatters.js';
import { assemblePrompt } from '../dist/presets/index.js';

const lore = (id, keywords, always = false) => ({ id, name: id, content: `Lore fact: ${id}`, keywords, always });
const sessionWith = entries => {
  const { session } = createSampleSessionData();
  session.worldInfo = entries;
  return session;
};

test('lore triggers require complete phrases and accept short and Unicode keys', () => {
  const session = sessionWith([lore('gate', ['silver gate']), lore('short', ['AI']),
    lore('unicode', ['Ли']), lore('empty', ['', '...', '  '])]);
  assert.deepEqual(buildContext(session, [], [], 'Silver coins by a gate. Aisle.').selected.worldInfo, []);
  assert.deepEqual(buildContext(session, [], [], 'SILVER GATE! AI meets Ли.').selected.worldInfo, ['gate', 'short', 'unicode']);
});

test('recent narrative triggers lore and formatted entries reach the reply prompt', () => {
  const session = sessionWith([lore('gate', ['silver gate']), lore('always', [], true), lore('absent', ['desert'])]);
  const turns = [{ sequence: 1, userAction: '', narrative: 'We approach the silver gate.' }];
  const context = buildContext(session, turns, [], 'Continue');
  assert.deepEqual(context.selected.worldInfo, ['always', 'gate']);
  const preset = { toolName: 'generate-reply', promptOrder: ['lore'], prompts: [
    { identifier: 'lore', enabled: true, role: 'system', content: '{{worldInfo}}' },
  ] };
  const content = assemblePrompt(preset, context.variables)[0].content;
  assert.match(content, /Lore fact: always/);
  assert.match(content, /Lore fact: gate/);
  assert.doesNotMatch(content, /Lore fact: absent/);
});

test('always lore keeps priority when the entry limit is reached', () => {
  const session = sessionWith([lore('gate', ['gate']), lore('always', [], true)]);
  session.settings.maxWorldInfo = 1;
  assert.deepEqual(buildContext(session, [], [], 'gate').selected.worldInfo, ['always']);
});
