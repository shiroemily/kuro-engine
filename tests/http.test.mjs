import test from 'node:test';
import assert from 'node:assert/strict';
import { startFixture } from './fixture.mjs';

test('HTTP workflow persists a complete multi-model turn and exposes assembled context', async t => {
  const fixture = await startFixture(); t.after(fixture.stop);
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(fixture.url+path, { method, headers: { 'Content-Type':'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json(); assert.ok(response.ok, JSON.stringify(data)); return data;
  };
  const session = await request('/api/sessions', 'POST', { humanRequest: 'Harbor mystery', user: 'Traveler' });
  assert.equal(session.characters[0].relationshipNotes.player, 'An unfamiliar traveler.');
  assert.deepEqual(session.characters[0].relationships, {});
  const traces = await request('/api/diagnostics');
  const generation = traces.find(entry => entry.stage === 'generate-characters');
  assert.equal(generation.status, 'success');
  const trace = await request('/api/diagnostics/'+generation.id);
  assert.match(trace.reply, /unfamiliar traveler/);
  assert.ok(trace.request.body.messages.length);
  assert.equal(trace.request.headers.Authorization, '[redacted]');
  assert.ok(!JSON.stringify(await request('/api/diagnostics/export')).includes('test-only'));
  const invalid = await fetch(fixture.url+'/api/sessions', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(invalid.status,400);
  const failure = await invalid.json();
  assert.equal((await request('/api/diagnostics/'+failure.traceId)).status,'error');
  const result = await request(`/api/sessions/${session.id}/turns`, 'POST', { userAction: 'I promise to return at dawn and leave.', revision: 0 });
  assert.equal(result.session.characters[0].stats.fatigue, 17);
  const loaded = await request(`/api/sessions/${session.id}`);
  assert.equal(loaded.turns.length, 2); assert.equal(loaded.memories.length, 1);
  const context = await request(`/api/sessions/${session.id}/context?action=Return%20to%20Ada`);
  assert.match(JSON.stringify(context.messages), /dawn/);
  assert.ok(context.selected.characters.includes('ada'));
  assert.equal(fixture.calls.length, 10);
  const prompts=fixture.calls.map(call=>call.body.messages.map(m=>m.content).join('\n'));
  assert.ok(prompts.some(text=>text.includes('Resolve the OPENING SCENE')));
  assert.ok(prompts.some(text=>text.includes('Reconcile structured equipment')&&text.includes('Before:')));
  assert.ok(prompts.some(text=>text.includes('Audit every involved character against this BEFORE snapshot:')));
  assert.ok(fixture.calls.every(call => call.path === '/v1/chat/completions' && call.body.model === 'mock'));
  const status = await request('/api/status'); assert.ok(Array.isArray(status.pipelines.reply));
  const forbidden = await fetch(fixture.url+'/api/config', { headers: { Origin:'https://other.example' } });
  assert.equal(forbidden.status, 403);
  const connections=await request('/api/connections');
  assert.equal(connections.connections['legacy-openai'].apiKey,'');
  assert.equal(connections.connections['legacy-openai'].keyConfigured,true);
  const {effectiveBase,keyConfigured,...profile}=connections.connections['legacy-openai'];
  delete profile.apiKey;
  await request('/api/connections/legacy-openai','PUT',{...profile,name:'Renamed'});
  assert.equal((await request('/api/connections')).connections['legacy-openai'].keyConfigured,true);
  assert.equal((await request('/api/connections/legacy-openai/models')).models[0].id,'discovered-model');
  await request('/api/models/new-model','PUT',{modelId:'discovered-model',connection:'legacy-openai',context:100000,reasoning:false});
  const player={...loaded.session.player,name:'New Player Name'};
  await request(`/api/sessions/${session.id}/systems`,'PATCH',{revision:loaded.session.revision,player});
  assert.equal((await request(`/api/sessions/${session.id}/context`)).variables.user,'New Player Name');
  const current=(await request(`/api/sessions/${session.id}`)).session;
  assert.equal(current.player.wardrobe[0].name,'Travel coat');
  const legacy=await request(`/api/sessions/${session.id}/systems`,'PATCH',{revision:current.revision,player:{...current.player,sheetInitialized:false,wardrobe:[]}});
  const backfilled=await request(`/api/sessions/${session.id}/initialize-player`,'POST',{revision:legacy.revision});
  assert.equal(backfilled.player.sheetInitialized,true);
  assert.equal(backfilled.player.wardrobe[0].name,'Travel coat');
  assert.equal(backfilled.player.name,'New Player Name');
  const branch = await request(`/api/sessions/${session.id}/history`, 'POST', {
    revision: backfilled.revision, sequence: 1, operation: 'fork', name: 'HTTP branch' });
  assert.notEqual(branch.id, session.id);
  assert.equal(branch.player.name, 'New Player Name');
  const rerolled = await request(`/api/sessions/${branch.id}/history`, 'POST', {
    revision: 0, sequence: 1, operation: 'regenerate', userAction: 'Another choice' });
  assert.equal(rerolled.revision, 1);
  const removed = await request(`/api/sessions/${branch.id}/history`, 'POST', {
    revision: 1, sequence: 1, operation: 'delete-reply' });
  assert.equal(removed.pendingAction, '');
  const branchAfterDelete = await request(`/api/sessions/${branch.id}`);
  assert.equal(branchAfterDelete.turns.length, 2);
  assert.equal(branchAfterDelete.turns[1].userAction, 'Another choice');
  assert.equal(branchAfterDelete.turns[1].narrative, '');
  assert.equal((await request(`/api/sessions/${session.id}`)).turns.length, 2);
  const noOpening = await fetch(fixture.url+`/api/sessions/${branch.id}/history`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 2, sequence: 0, operation: 'delete-reply' }) });
  assert.equal(noOpening.status, 409);
});

test('preset contextWindow enforces token limits instead of character limits', async t => {
  const fixture = await startFixture(); t.after(fixture.stop);
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(fixture.url + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json(); assert.ok(response.ok, JSON.stringify(data)); return data;
  };
  const session = await request('/api/sessions', 'POST', { humanRequest: 'Harbor mystery', user: 'Traveler' });
  const preset = await request('/api/presets/generate-reply');
  await request('/api/presets/generate-reply', 'PUT', { ...preset, contextWindow: 1500 });
  const ctx = await request(`/api/sessions/${session.id}/context?action=Hello`);
  assert.equal(ctx.tokenUsage.contextLimit, 1500);

  // Exceeding preset contextWindow (tokens) fails with a token-based error, not a char error
  const hugePromptPreset = {
    ...preset,
    contextWindow: 1024,
    prompts: preset.prompts.map((p, i) => i === 0 ? { ...p, content: p.content + '\n' + 'harbor lantern '.repeat(1200) } : p),
  };
  await request('/api/presets/generate-reply', 'PUT', hugePromptPreset);
  const over = await fetch(fixture.url + `/api/sessions/${session.id}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userAction: 'Look around', revision: session.revision }),
  });
  assert.equal(over.status, 500);
  const errBody = await over.json();
  assert.match(errBody.error, /preset context window/i);
  assert.match(errBody.error, /tokens/i);
  assert.doesNotMatch(errBody.error, /characters/i);

  // Raising contextWindow on the preset allows the exact same prompt to succeed
  await request('/api/presets/generate-reply', 'PUT', { ...hugePromptPreset, contextWindow: 200000 });
  const okTurn = await request(`/api/sessions/${session.id}/turns`, 'POST', { userAction: 'Look around', revision: session.revision });
  assert.ok(okTurn.session);
});

test('PWA routes and manifest are strictly scoped to /kuro-engine/', async t => {
  const fixture = await startFixture(); t.after(fixture.stop);
  const redir = await fetch(fixture.url + '/kuro-engine', { redirect: 'manual' });
  assert.equal(redir.status, 302);
  assert.equal(redir.headers.get('location'), '/kuro-engine/');

  const page = await fetch(fixture.url + '/kuro-engine/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /href="\/kuro-engine\/manifest\.webmanifest"/);
  assert.match(html, /register\('\/kuro-engine\/sw\.js',\{scope:'\/kuro-engine\/'\}\)/);

  const manifestRes = await fetch(fixture.url + '/kuro-engine/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get('content-type') || '', /application\/manifest\+json/);
  const manifest = await manifestRes.json();
  assert.equal(manifest.id, '/kuro-engine/');
  assert.equal(manifest.start_url, '/kuro-engine/');
  assert.equal(manifest.scope, '/kuro-engine/');

  const swRes = await fetch(fixture.url + '/kuro-engine/sw.js');
  assert.equal(swRes.status, 200);
  assert.equal(swRes.headers.get('service-worker-allowed'), '/kuro-engine/');
});

test('normal mode, skills, likes/dislikes, wealth currency, custom stats, and multi-card celine-verify work end-to-end', async t => {
  const fixture = await startFixture(); t.after(fixture.stop);
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(fixture.url + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json(); assert.ok(response.ok, JSON.stringify(data)); return data;
  };

  // Multi-card celine-verify preset includes reasoning-checklist and schema
  const verifyPreset = await request('/api/presets/celine-verify');
  assert.deepEqual(verifyPreset.promptOrder, ['celine-card', 'reasoning-checklist', 'schema', 'context', 'chat-history']);
  assert.ok(verifyPreset.prompts.some(p => p.identifier === 'reasoning-checklist' && p.content.includes('<reasoning_checklist>')));

  // Create a session in normal mode with currency + custom bar/value stats
  const statConfig = {
    mode: 'normal',
    currency: { name: 'Yen', symbol: '¥' },
    customStats: [
      { key: 'stress', label: 'Stress', kind: 'bar', min: 0, max: 100, color: 'orange', scope: 'all', showWhenZero: true },
      { key: 'reputation', label: 'Reputation', kind: 'value', unit: 'pts', color: 'purple', scope: 'player', showWhenZero: true },
    ],
  };
  const session = await request('/api/sessions', 'POST', {
    humanRequest: 'Modern Tokyo cafe slice-of-life',
    user: 'Traveler',
    statConfig,
  });
  assert.equal(session.statConfig.mode, 'normal');
  assert.equal(session.statConfig.currency.symbol, '¥');
  assert.equal(session.statConfig.customStats.length, 2);
  // Health, mana, and stamina are stripped in normal mode; money + custom stats are auto-seeded
  assert.equal('health' in session.player.stats, false);
  assert.equal('mana' in session.player.stats, false);
  assert.equal('stamina' in session.player.stats, false);
  assert.equal(typeof session.player.stats.money, 'number');
  assert.equal(session.player.stats.maxStress, 100);
  assert.equal(typeof session.player.stats.reputation, 'number');

  // Patch player with skills, likes, dislikes, money, and custom stats via /systems
  const updatedPlayer = {
    ...session.player,
    stats: { energy: 90, maxEnergy: 100, stress: 15, maxStress: 100, money: 15000, reputation: 42 },
    skills: [{ id: 'skill-cooking', name: 'Cooking', category: 'Craft', level: 6, description: 'Home-style dishes' }],
    likes: ['Matcha latte', 'Rainy afternoons'],
    dislikes: ['Crowded trains'],
  };
  const patched = await request(`/api/sessions/${session.id}/systems`, 'PATCH', {
    revision: session.revision,
    player: updatedPlayer,
  });
  assert.equal(patched.player.skills[0].name, 'Cooking');
  assert.equal(patched.player.skills[0].level, 6);
  assert.deepEqual(patched.player.likes, ['Matcha latte', 'Rainy afternoons']);
  assert.deepEqual(patched.player.dislikes, ['Crowded trains']);

  // Verify XML formatter outputs Wealth currency, custom stats, Skills, Likes, and Dislikes
  const ctx = await request(`/api/sessions/${session.id}/context?action=Make%20coffee`);
  assert.match(ctx.variables.userStats, /Wealth: ¥15,000/);
  assert.match(ctx.variables.userStats, /Stress: 15\/100/);
  assert.match(ctx.variables.userStats, /Reputation: 42pts/);
  assert.match(ctx.variables.userStats, /Skills: Cooking \(Lv 6, Craft\)/);
  assert.match(ctx.variables.userStats, /Likes: Matcha latte, Rainy afternoons/);
  assert.match(ctx.variables.userStats, /Dislikes: Crowded trains/);
});

test('model test ping, default user role on new prompts, and last-3 preset history restore', async t => {
  const fixture = await startFixture(); t.after(fixture.stop);
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(fixture.url + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json(); assert.ok(response.ok, JSON.stringify(data)); return data;
  };

  // 1. Model ping sends "Hello" and returns ok + reply + latencyMs
  const cfg = await request('/api/config');
  const firstModel = Object.keys(cfg.models)[0];
  const ping = await request(`/api/models/${encodeURIComponent(firstModel)}/test`, 'POST');
  assert.equal(ping.ok, true);
  assert.equal(ping.model, firstModel);
  assert.match(ping.reply, /Hello! Model ping succeeded/);
  assert.equal(typeof ping.latencyMs, 'number');

  const missingPing = await fetch(`${fixture.url}/api/models/nonexistent-model/test`, { method: 'POST' });
  assert.equal(missingPing.status, 404);

  // 2. New prompts default to role: 'user'
  const added = await request('/api/presets/generate-reply/prompts', 'POST', { name: 'Custom Card', content: 'Hi' });
  assert.equal(added.role, 'user');

  // 3. Last 3 preset variations are saved automatically on overrides and can be restored
  const base = await request('/api/presets/generate-reply');
  await request('/api/presets/generate-reply?reason=edit', 'PUT', { ...base, temperature: 0.4 });
  await request('/api/presets/generate-reply?reason=edit', 'PUT', { ...base, temperature: 0.6 });
  await request('/api/presets/generate-reply?reason=import', 'PUT', { ...base, temperature: 0.8 });
  await request('/api/presets/generate-reply?reason=edit', 'PUT', { ...base, temperature: 1.2 });

  const hist = await request('/api/presets/generate-reply/history');
  assert.equal(hist.versions.length, 3);
  // Newest saved previous variation first: 0.8 (before 1.2), 0.6 (before 0.8), 0.4 (before 0.6)
  assert.deepEqual(hist.versions.map(v => v.temperature), [0.8, 0.6, 0.4]);

  // Restore variation #2 (index 1 -> temperature 0.6)
  const restored = await request('/api/presets/generate-reply/history/1/restore', 'POST');
  assert.equal(restored.ok, true);
  assert.equal(restored.preset.temperature, 0.6);

  // Previous current value (1.2) was pushed onto history as index 0 so restore is reversible
  const histAfter = await request('/api/presets/generate-reply/history');
  assert.equal(histAfter.versions.length, 3);
  assert.equal(histAfter.versions[0].temperature, 1.2);
  assert.equal(histAfter.versions[0].reason, 'restore');
});
