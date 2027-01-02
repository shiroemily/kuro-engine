import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameDatabase } from '../dist/db/database.js';
import { SessionStore } from '../dist/engine/store.js';
import { RoleplayEngine, applyUpdate, nextBranchName, formatStatSystemGuide } from '../dist/engine/engine.js';
import { FrameworkUpdate, Event } from '../dist/engine/schema.js';
import { buildContext } from '../dist/engine/context.js';
import { assemblePrompt } from '../dist/presets/index.js';

const scene = { locationId: 'inn', characterIds: ['ada'], time: 'Day 1, 12:00', weather: 'Clear' };
const patch = () => ({ characters: [{ id: 'ada', stats: { fatigue: 20 }, state: { promise: 'Meet at dawn' } },
  { id: 'player', stats: { fatigue: 10 }, state: {} }],
  relationships: [{ from: 'ada', to: 'player', deltas: { closeness: 5 }, reason: 'Kept a promise' }],
  events: [], worldInfo: [], scene, sceneEnded: false });

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'kuro-test-'));
  const path = join(directory, 'test.db');
  const db = new GameDatabase(path); await db.init();
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const calls = [];
  const controls = { patch: patch(), review: { accepted: true, issues: [] }, failSummary: false };
  const execute = async (tool, variables) => {
    calls.push({ tool, variables: structuredClone(variables) });
    let output;
    if (tool === 'generate-world') output = { id: 'world', name: 'Harbor', setting: 'A harbor town', startingScenario: 'Ada waits at the inn.' };
    if (tool === 'initialize-player') output = { id: 'player', name: 'Traveler', stats: { health: 90, maxHealth: 100 }, wardrobe: [{ id: 'coat', name: 'Travel coat', slots: ['torso'], layer: 'outer' }], inventory: [{ id: 'blade', name: 'Blade', equipped: true }], abilities: [{ id: 'sword', name: 'Swordsmanship' }] };
    if (tool === 'generate-characters') output = { characters: [
      { id: 'ada', name: 'Ada', stats: { fatigue: 0 }, relationships: {}, locationId: null },
      { id: 'ben', name: 'Ben', stats: { fatigue: 99 }, relationships: {}, locationId: null },
    ] };
    if (tool === 'generate-locations') output = { locations: [
      { id: 'inn', name: 'Inn', characters: ['ada'], connections: ['square'] },
      { id: 'square', name: 'Square', characters: ['ben'], connections: ['inn'] },
    ] };
    if (tool === 'generate-reply') output = controls.reply ?? 'Ada accepts the promise. The traveler leaves for the square.';
    if (tool === 'initialize-scene') output = scene;
    if (tool === 'reconcile-equipment') output = { corrections: [] };
    if (tool === 'update-framework') output = structuredClone(controls.patch);
    if (tool === 'review-turn') output = controls.review;
    if (tool === 'summarize-scene') {
      if (controls.failSummary) throw new Error('Summary unavailable');
      output = { summary: 'Ada and the traveler agreed to meet at dawn.', characterIds: ['ada'], locationIds: ['inn'], keywords: ['promise', 'dawn'] };
    }
    return { output, tokenUsage: { in: 10, out: 5, cost: 0 } };
  };
  const store = new SessionStore(db), engine = new RoleplayEngine(store, execute, undefined, () => controls.warnings ?? []);
  const session = await engine.create({ humanRequest: 'Harbor mystery', user: 'Traveler' });
  return { db, path, store, engine, session, controls, calls, execute };
}

test('historical branches restore full state and memories without changing the source', async t => {
  const f = await fixture(t), id = f.session.id;
  f.controls.patch.sceneEnded = true;
  const first = await f.engine.reply(id, 'First action', 0);
  f.controls.patch.characters[1].wardrobe = [];
  f.controls.patch.characters[0].stats.fatigue = 70;
  const second = await f.engine.reply(id, 'Future secret', 1);
  const branch = await f.engine.historyAction(id, 2, 1, 'fork', 'after', 'Alternate');
  assert.equal(branch.name, 'Alternate');
  assert.notEqual(branch.id, id);
  assert.deepEqual(branch.player, first.session.player);
  assert.deepEqual(branch.characters, first.session.characters);
  assert.deepEqual(branch.scene, first.session.scene);
  assert.deepEqual(f.store.memories(branch.id), [first.memory]);
  assert.equal(branch.summarizedThrough, 1);
  assert.equal(f.store.turns(branch.id).length, 2);
  assert.deepEqual(f.store.get(id), second.session);
  const reset = await f.engine.historyAction(branch.id, 0, 1, 'delete-user');
  assert.deepEqual(reset.characters, f.session.characters);
  assert.deepEqual(reset.player, f.session.player);
  assert.deepEqual(f.store.memories(branch.id), []);
  assert.deepEqual(f.store.get(id), second.session);
  const reopened = new GameDatabase(f.path); await reopened.init();
  try {
    const store = new SessionStore(reopened);
    assert.deepEqual(store.get(branch.id), reset);
    assert.deepEqual(store.checkpoint(id, 1, 'after').session, first.session);
  } finally { reopened.close(); }
});

test('reroll uses pre-turn state, excludes future memories and commits only on success', async t => {
  const f = await fixture(t), id = f.session.id;
  f.controls.patch.sceneEnded = true;
  await f.engine.reply(id, 'First action', 0);
  const second = await f.engine.reply(id, 'Future secret', 1);
  const oldTurns = f.store.turns(id), oldMemories = f.store.memories(id);
  f.controls.review = { accepted: false, issues: ['Retry'] };
  await assert.rejects(f.engine.historyAction(id, 2, 1, 'regenerate'), /Retry/);
  assert.deepEqual(f.store.get(id), second.session);
  assert.deepEqual(f.store.turns(id), oldTurns);
  assert.deepEqual(f.store.memories(id), oldMemories);
  f.controls.review = { accepted: true, issues: [] };
  const regenerated = await f.engine.historyAction(id, 2, 1, 'regenerate', 'after', undefined, 'Different action');
  assert.equal(regenerated.revision, 3);
  assert.equal(regenerated.characters[0].relationships.player.closeness, 5);
  assert.equal(f.store.turns(id).length, 2);
  assert.equal(f.store.turns(id)[1].userAction, 'Different action');
  assert.equal(f.store.memories(id).length, 1);
  const prompt = f.calls.filter(c => c.tool === 'generate-reply').at(-1).variables;
  assert.ok(!JSON.stringify(prompt).includes('Future secret'));
  assert.deepEqual(prompt.summary, []);
  await assert.rejects(f.engine.historyAction(id, 2, 1, 'delete-user'), /Session changed/);
  const deleted = await f.engine.historyAction(id, 3, 1, 'delete-reply');
  assert.equal(deleted.pendingAction, '');
  assert.deepEqual(deleted.characters, f.session.characters);
  assert.equal(f.store.turns(id).length, 2);
  assert.equal(f.store.turns(id)[1].userAction, 'Different action');
  assert.equal(f.store.turns(id)[1].narrative, '');
  assert.equal(f.store.memories(id).length, 0);
  const regenFromPending = await f.engine.historyAction(id, deleted.revision, 1, 'regenerate', 'before', undefined, 'Edited action');
  assert.equal(regenFromPending.pendingAction, '');
  assert.equal(f.store.turns(id).length, 2);
  assert.equal(f.store.turns(id)[1].userAction, 'Edited action');
  assert.ok(f.store.turns(id)[1].narrative.length > 0);
  assert.equal(regenFromPending.characters[0].relationships.player.closeness, 5);
});

test('legacy chats seed only the latest checkpoint and new turns preserve manual edits', async t => {
  const f = await fixture(t), id = f.session.id;
  await f.engine.reply(id, 'Old turn', 0);
  f.db.run('DELETE FROM checkpoints WHERE session_id = ?', [id]);
  assert.deepEqual(f.store.history(id), [{ sequence: 1, phase: 'after' }]);
  await assert.rejects(f.engine.historyAction(id, 1, 1, 'regenerate'), /No state checkpoint/);
  await assert.rejects(f.engine.historyAction(id, 1, 0, 'delete-user'), /opening/);
  const edited = f.store.get(id); edited.player.stats.health = 42; edited.revision++;
  f.store.commit(edited, 1);
  const branch = await f.engine.historyAction(id, 2, 1, 'fork');
  assert.equal(branch.player.stats.health, 42);
  await f.engine.reply(id, 'New turn', 2);
  const restored = await f.engine.historyAction(id, 3, 2, 'delete-user');
  assert.deepEqual(restored.player, edited.player);
  assert.deepEqual(restored.characters, edited.characters);
});

test('combat event kind from model output normalizes without relaxing stored event validation', async t => {
  const f = await fixture(t);
  const combat = { id: 'event-alley-standoff', name: 'Alleyway Standoff', description: 'The captain advances.', kind: 'combat', status: 'active', conditions: [] };
  assert.equal(Event.safeParse(combat).success, false);
  f.controls.patch.events = [combat];
  const result = await f.engine.reply(f.session.id, 'Stand my ground', 0);
  const stored = f.store.get(f.session.id).events[0];
  assert.deepEqual(stored, { ...combat, kind: 'event', category: 'combat' });
  assert.deepEqual(result.turn.update.events[0], stored);
  assert.deepEqual(f.calls.find(c => c.tool === 'review-turn').variables.resultingState.events[0], stored);
  assert.match(JSON.stringify(buildContext(result.session, f.store.turns(f.session.id), [], 'Wait').variables), /combat/);
  f.controls.patch.events = [{ ...stored, status: 'completed' }];
  const completed = await f.engine.reply(f.session.id, 'Finish the fight', 1);
  assert.equal(completed.session.events[0].category, 'combat');
  assert.equal(completed.session.events[0].status, 'completed');
  const before = f.store.get(f.session.id);
  f.controls.patch.events = [{ ...combat, kind: 'nonsense' }];
  await assert.rejects(f.engine.reply(f.session.id, 'Wait', 2));
  assert.deepEqual(f.store.get(f.session.id), before);
  f.controls.patch.events = [{ ...combat, status: 'nonsense' }];
  await assert.rejects(f.engine.reply(f.session.id, 'Wait', 2));
  assert.deepEqual(f.store.get(f.session.id), before);
});

test('scene departure persists exact state and re-entry retrieves its memory after restart', async t => {
  const f = await fixture(t);
  f.controls.patch.scene = { ...scene, locationId: 'square', characterIds: ['ben'] };
  const result = await f.engine.reply(f.session.id, 'I promise to return at dawn and leave.', 0);
  assert.equal(result.session.characters[0].stats.fatigue, 20);
  assert.equal(result.session.characters[1].stats.fatigue, 99);
  assert.equal(result.session.player.stats.fatigue, 10);
  assert.equal(result.session.characters[0].relationships.player.closeness, 5);
  assert.equal(f.store.memories(f.session.id).length, 1);
  const reopened = new GameDatabase(f.path); await reopened.init();
  try {
    const store = new SessionStore(reopened), restored = store.get(f.session.id);
    assert.equal(store.turns(restored.id).length, 2);
    const context = buildContext(restored, store.turns(restored.id), store.memories(restored.id), 'I return to Ada.');
    assert.ok(context.selected.characters.includes('ada'));
    assert.match(context.variables.summary[0].summary, /dawn/);
    assert.equal(context.variables.characters.find(c => c.id === 'ada').stats.fatigue, 20);
    assert.equal(context.variables.chatHistory.length, 3);
  } finally { reopened.close(); }
});

test('player sheet initializes and wardrobe changes persist without removing other equipment', async t => {
  const f=await fixture(t);
  assert.equal(f.session.player.stats.health,90);assert.equal(f.session.player.sheetInitialized,true);
  assert.equal(f.session.player.wardrobe[0].name,'Travel coat');
  f.controls.patch.characters.push({id:'ben',wardrobe:[{id:'scarf',name:'Scarf',status:'stored'}]});
  f.controls.patch.characters.find(c=>c.id==='player').wardrobe=[{...f.session.player.wardrobe[0],wetness:70,damage:'Torn sleeve',durability:65}];
  const result=await f.engine.reply(f.session.id,'Rain tears my coat.',0);
  assert.equal(result.session.player.wardrobe[0].wetness,70);
  assert.equal(result.session.player.inventory[0].name,'Blade');
  assert.equal(result.session.characters[1].wardrobe[0].status,'stored');
  assert.equal(f.store.get(f.session.id).player.wardrobe[0].durability,65);
  const context=buildContext(result.session,[],[],'Return to Ben');
  assert.equal(context.variables.framework.player.wardrobe[0].wetness,70);
  assert.equal(context.variables.framework.characters.find(c=>c.id==='ben').wardrobe[0].status,'stored');
});

test('partial wardrobe and skills updates merge by ID without wiping untouched items', async t => {
  const f=await fixture(t);
  // Add a second garment and two skills to player first
  f.controls.patch.characters.find(c=>c.id==='player').wardrobe=[{id:'smallclothes',name:'Smallclothes',slots:['waist'],layer:'base',status:'worn',wetness:0}];
  f.controls.patch.characters.find(c=>c.id==='player').skills=[
    {id:'cooking',name:'Cooking',level:3},
    {id:'stealth',name:'Stealth',level:5},
  ];
  const turn1=await f.engine.reply(f.session.id,'Check gear',0);
  assert.equal(turn1.session.player.wardrobe.length,2);
  assert.equal(turn1.session.player.skills.length,2);

  // Now send a partial update touching ONLY smallclothes and cooking — coat and stealth MUST remain intact!
  f.controls.patch.characters.find(c=>c.id==='player').wardrobe=[{id:'smallclothes',name:'Smallclothes',slots:['waist'],layer:'base',status:'worn',wetness:12}];
  f.controls.patch.characters.find(c=>c.id==='player').skills=[{id:'cooking',name:'Cooking',level:4}];
  const turn2=await f.engine.reply(f.session.id,'Warm up',turn1.session.revision);
  assert.equal(turn2.session.player.wardrobe.length,2);
  assert.equal(turn2.session.player.wardrobe.find(g=>g.id==='coat')?.name,'Travel coat');
  assert.equal(turn2.session.player.wardrobe.find(g=>g.id==='smallclothes')?.wetness,12);
  assert.equal(turn2.session.player.skills.length,2);
  assert.equal(turn2.session.player.skills.find(s=>s.id==='cooking')?.level,4);
  assert.equal(turn2.session.player.skills.find(s=>s.id==='stealth')?.level,5);
});

test('invalid or rejected clothing changes cannot commit', async t => {
  const f=await fixture(t);
  f.controls.patch.characters[0].wardrobe=[{id:'coat',name:'Coat',wetness:101}];
  await assert.rejects(f.engine.reply(f.session.id,'Rain',0));
  assert.deepEqual(f.store.get(f.session.id),f.session);
  f.controls.patch.characters[0].wardrobe=[{id:'coat',name:'Coat'},{id:'coat',name:'Duplicate'}];
  await assert.rejects(f.engine.reply(f.session.id,'Rain',0),/Duplicate sheet/);
  assert.deepEqual(f.store.get(f.session.id),f.session);
});

test('existing player backfill preserves tracked stats and rejects stale or repeated initialization', async t => {
  const f=await fixture(t);const legacy=structuredClone(f.session);
  legacy.player.sheetInitialized=false;legacy.player.stats={health:42};legacy.player.wardrobe=[];legacy.revision++;
  f.store.commit(legacy,0);
  await assert.rejects(f.engine.initializePlayer(legacy.id,0),/Session changed/);
  const result=await f.engine.initializePlayer(legacy.id,1);
  assert.equal(result.player.stats.health,42);assert.equal(result.player.stats.maxHealth,100);
  assert.equal(result.player.wardrobe[0].name,'Travel coat');
  await assert.rejects(f.engine.initializePlayer(legacy.id,2),/already initialized/);
});

test('creation preserves off-scene deity relationships without inventing an NPC', async t => {
  const f=await fixture(t);
  const engine=new RoleplayEngine(f.store,async(tool,variables)=>{
    const result=await f.execute(tool,variables);
    if(tool==='initialize-player')result.output.relationships={eluna:{devotion:80,trust:90}};
    return result;
  });
  const session=await engine.create({humanRequest:'Eluna is a deity',user:'Traveler'});
  assert.equal(session.references[0].id,'eluna');
  assert.equal(session.references[0].status,'referenced');
  assert.equal(session.characters.some(c=>c.id==='eluna'),false);
  assert.equal(f.store.get(session.id).player.relationships.eluna.devotion,80);
  assert.equal(buildContext(session,[],[],'Continue').variables.framework.references[0].id,'eluna');
  const change=FrameworkUpdate.parse({...patch(),relationships:[{from:'player',to:'eluna',deltas:{devotion:2},reason:'Renewed vow'}]});
  assert.equal(applyUpdate(session,change).player.relationships.eluna.devotion,82);
  assert.throws(()=>applyUpdate(session,{...change,scene:{...scene,characterIds:['eluna']}}),/Unknown scene character/);
  assert.throws(()=>applyUpdate(session,{...change,characters:[{id:'eluna',stats:{health:100},state:{}}]}),/Unknown updated character/);
});

test('new turn references must be declared and cannot impersonate existing characters', async t => {
  const f=await fixture(t);
  const change=FrameworkUpdate.parse({...patch(),references:[{id:'patron',name:'Patron'}],relationships:[{from:'player',to:'patron',deltas:{trust:2},reason:'Introduction'}]});
  assert.equal(applyUpdate(f.session,change).references[0].id,'patron');
  assert.throws(()=>applyUpdate(f.session,{...change,references:[]}),/Unknown relationship target/);
  assert.throws(()=>applyUpdate(f.session,{...change,references:[{id:'ada',name:'Imposter'}]}),/Reference ID conflicts/);
});

test('explicit player in a model scene list normalizes without losing player updates', async t => {
  const f=await fixture(t);
  f.controls.patch.scene={...scene,characterIds:['player','ada']};
  const result=await f.engine.reply(f.session.id,'Speak with Ada',0);
  assert.deepEqual(result.session.scene.characterIds,['ada']);
  assert.equal(result.session.player.stats.fatigue,10);
  assert.equal(result.session.player.locationId,'inn');
  assert.deepEqual(result.turn.update.scene.characterIds,['ada']);
  f.controls.patch.scene.characterIds=['player','unknown'];
  await assert.rejects(f.engine.reply(f.session.id,'Continue',1),/Unknown scene character/);
  assert.equal(f.store.get(f.session.id).revision,1);
});

test('summaries can name the player but not unknown characters', async t => {
  const f=await fixture(t);f.controls.patch.sceneEnded=true;
  let unknown=false;
  const engine=new RoleplayEngine(f.store,async(tool,variables)=>{
    const result=await f.execute(tool,variables);
    if(tool==='summarize-scene'){
      assert.ok(variables.directory.characters.some(c=>c.id==='player'));
      result.output.characterIds=['player','ada',...(unknown?['unknown']:[])];
    }
    return result;
  });
  const result=await engine.reply(f.session.id,'Leave the scene',0);
  assert.deepEqual(result.memory.characterIds,['player','ada']);
  unknown=true;
  await assert.rejects(engine.reply(f.session.id,'Leave again',1),/Summary references unknown entities/);
  assert.equal(f.store.get(f.session.id).revision,1);
});

test('active events persist, remain in context and are not treated as pending candidates', async t => {
  const f=await fixture(t);
  const active={id:'event-ongoing',name:'Ongoing event',description:'Started',kind:'event',status:'active',conditions:[{characterId:'ben',targetId:'player',axis:'closeness',atLeast:100}]};
  f.controls.patch.events=[active];
  const result=await f.engine.reply(f.session.id,'Begin the event',0);
  assert.equal(f.store.get(f.session.id).events[0].status,'active');
  const context=buildContext(result.session,[],[],'Speak with Ada');
  assert.ok(!context.selected.characters.includes('ben'));
  assert.equal(context.variables.framework.events[0].id,active.id);
  assert.equal(context.variables.framework.eligibleEvents.length,0);
  const review=f.calls.find(c=>c.tool==='review-turn');
  assert.equal(review.variables.resultingState.events[0].status,'active');
  f.controls.patch.events=[{...active,status:'completed'}];
  const completed=await f.engine.reply(f.session.id,'Finish the event',1);
  assert.equal(completed.session.events.length,1);
  assert.equal(completed.session.events[0].status,'completed');
  assert.equal(buildContext(completed.session,[],[],'Speak with Ada').variables.framework.events.length,0);
});

test('opening scene uses explicit encounter location and participants, not location array order', async t => {
  const f=await fixture(t);
  const engine=new RoleplayEngine(f.store,async(tool,variables)=>tool==='initialize-scene'
    ? {output:{locationId:'square',characterIds:['ada','ben'],time:'Evening',weather:'Rain'}} : f.execute(tool,variables));
  const result=await engine.create({humanRequest:'Walk past the gates into a square encounter',user:'Traveler'});
  assert.equal(result.locations[0].id,'inn');assert.equal(result.scene.locationId,'square');
  assert.deepEqual(result.scene.characterIds,['ada','ben']);
  assert.equal(result.player.locationId,'square');
  assert.deepEqual(result.locations.find(l=>l.id==='square').characters,['ada','ben']);
  assert.deepEqual(buildContext(result,[],[],'What is happening?').selected.characters,['ada','ben']);
  const broken=new RoleplayEngine(f.store,async(tool,variables)=>tool==='initialize-scene'
    ? {output:{locationId:'missing',characterIds:[]}} : f.execute(tool,variables));
  const count=f.store.list().length;await assert.rejects(broken.create({humanRequest:'Test'}),/Opening scene references unknown/);
  assert.equal(f.store.list().length,count);
});

test('retrieval excludes articles, handles explicit aliases and rejects ambiguous partial names', async t => {
  const f=await fixture(t);const session=structuredClone(f.session);session.scene.characterIds=[];
  session.characters[0].name='Valerius Dawn';session.characters[0].aliases=['Inquisitor Captain'];
  session.characters[1].name='Silas the Gloom-Walker';
  assert.deepEqual(buildContext(session,[],[],'Look at the gate').selected.characters,[]);
  assert.deepEqual(buildContext(session,[],[],'Ask the Inquisitor Captain').selected.characters,['ada']);
  assert.deepEqual(buildContext(session,[],[],'Valerius speaks').selected.characters,['ada']);
  session.characters.push({...structuredClone(session.characters[0]),id:'other',name:'Alice Dawn',aliases:[]});
  assert.deepEqual(buildContext(session,[],[],'Dawn').selected.characters,[]);
  session.locations[1].aliases=['market plaza'];
  assert.ok(buildContext(session,[],[],'Approach the market plaza').selected.characters.includes('ben'));
});

test('narrative arrivals expand updater context and equipment corrections reach review atomically', async t => {
  const f=await fixture(t);const observed={};
  const engine=new RoleplayEngine(f.store,async(tool,variables)=>{
    observed[tool]=structuredClone(variables);
    if(tool==='generate-reply')return {output:'Ben arrives, drops his torch and draws a cleaver.'};
    if(tool==='reconcile-equipment')return {output:{corrections:[{id:'ben',reason:'Dropped torch and drew cleaver',inventory:[
      {id:'torch',name:'Torch',equipped:false,location:'ground'}, {id:'cleaver',name:'Cleaver',equipped:true,location:'hands'}]}]}};
    return f.execute(tool,variables);
  });
  const result=await engine.reply(f.session.id,'I wait',0);
  assert.ok(!observed['generate-reply'].characters.some(c=>c.id==='ben'));
  assert.ok(observed['update-framework'].characters.some(c=>c.id==='ben'));
  assert.equal(observed['update-framework'].chatHistory.at(-1).content,'I wait');
  const reviewed=observed['review-turn'].resultingState.characters.find(c=>c.id==='ben');
  assert.equal(reviewed.inventory[0].equipped,false);assert.equal(reviewed.inventory[1].equipped,true);
  assert.equal(result.session.characters.find(c=>c.id==='ben').inventory[1].id,'cleaver');
  f.controls.review={accepted:false,issues:['Rejected change']};
  await assert.rejects(engine.reply(f.session.id,'Again',1),/Rejected change/);
  assert.equal(f.store.get(f.session.id).revision,1);
});

test('equipment reconciler cannot alter unrelated systems or unknown characters', async t => {
  const f=await fixture(t);
  let correction={id:'ada',inventory:[],stats:{health:0},reason:'Invalid stat change'};
  const engine=new RoleplayEngine(f.store,async(tool,variables)=>tool==='reconcile-equipment'
    ? {output:{corrections:[correction]}} : f.execute(tool,variables));
  await assert.rejects(engine.reply(f.session.id,'Wait',0));
  correction={id:'unknown',inventory:[],reason:'Unknown actor'};
  await assert.rejects(engine.reply(f.session.id,'Wait',0),/Invalid equipment correction/);
  assert.deepEqual(f.store.get(f.session.id),f.session);
});

test('summary receives both sides of movement and indexes omitted opponents and locations', async t => {
  const f=await fixture(t);f.controls.patch.scene={...scene,locationId:'square',characterIds:['ben']};
  const result=await f.engine.reply(f.session.id,'Leave Ada and confront Ben',0);
  const request=f.calls.find(c=>c.tool==='summarize-scene').variables;
  assert.equal(request.scene.before.locationId,'inn');assert.equal(request.scene.after.locationId,'square');
  assert.equal(request.scene.transitions[0].scene.locationId,'square');
  assert.ok(result.memory.locationIds.includes('inn'));assert.ok(result.memory.locationIds.includes('square'));
  assert.ok(result.memory.characterIds.includes('ben'));assert.ok(result.memory.characterIds.includes('ada'));
});

test('review rejection leaves transcript and framework state unchanged', async t => {
  const f = await fixture(t); f.controls.review = { accepted: false, issues: ['Knowledge conflict'] };
  await assert.rejects(f.engine.reply(f.session.id, 'Speak to Ada', 0), /Knowledge conflict/);
  assert.deepEqual(f.store.get(f.session.id), f.session);
  assert.equal(f.store.turns(f.session.id).length, 1);
});

test('summary failure rolls back the whole turn and permits retry', async t => {
  const f = await fixture(t); f.controls.patch.sceneEnded = true; f.controls.failSummary = true;
  await assert.rejects(f.engine.reply(f.session.id, 'Leave', 0), /Summary unavailable/);
  assert.equal(f.store.get(f.session.id).revision, 0);
  f.controls.failSummary = false;
  await f.engine.reply(f.session.id, 'Leave', 0);
  assert.equal(f.store.get(f.session.id).revision, 1);
});

test('unknown entities cannot commit and another session remains isolated', async t => {
  const f = await fixture(t);
  const other = await f.engine.create({ humanRequest: 'Another harbor', user: 'Other' });
  f.controls.patch.characters[0].id = 'invented';
  await assert.rejects(f.engine.reply(f.session.id, 'Hello', 0), /Unknown updated character/);
  assert.equal(f.store.get(other.id).characters[0].stats.fatigue, 0);
});

test('stale or simultaneous turns cannot duplicate updates', async t => {
  const f = await fixture(t);
  const results = await Promise.allSettled([f.engine.reply(f.session.id, 'Hello', 0), f.engine.reply(f.session.id, 'Hello', 0)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(f.store.get(f.session.id).characters[0].relationships.player.closeness, 5);
  await assert.rejects(f.engine.reply(f.session.id, 'Again', 0), /Session changed/);
});

test('context selects lore and eligible events without loading every character', async t => {
  const f = await fixture(t);
  f.session.worldInfo = [
    { id: 'magic', name: 'Magic', content: 'Magic costs stamina.', keywords: [], always: true },
    { id: 'port', name: 'Port', content: 'The port is closed.', keywords: ['port'], always: false },
    { id: 'distant', name: 'Distant', content: 'Far away.', keywords: ['desert'], always: false },
  ];
  f.session.events = [{ id: 'meeting', name: 'Meeting', description: 'Meet at dawn', kind: 'event', status: 'pending',
    conditions: [{ characterId: 'ada', targetId: 'player', axis: 'closeness', atLeast: 5 }] }];
  const before = buildContext(f.session, [], [], 'Ask about the port');
  assert.deepEqual(before.selected.characters, ['ada']);
  assert.deepEqual(before.selected.worldInfo, ['magic', 'port']);
  assert.equal(before.variables.framework.eligibleEvents.length, 0);
  f.session.characters[0].relationships.player = { closeness: 5 };
  assert.equal(buildContext(f.session, [], [], '').variables.framework.eligibleEvents.length, 1);
});

test('summarization at context limit retains exact state and archives all turns', async t => {
  const f = await fixture(t); f.session.settings.recentTurns = 2;
  f.store.commit(f.session, 0);
  await f.engine.reply(f.session.id, 'First promise', 0);
  const second = await f.engine.reply(f.session.id, 'Second promise', 1);
  assert.equal(second.memory.fromTurn, 1); assert.equal(second.memory.throughTurn, 2);
  assert.equal(f.store.turns(f.session.id).length, 3);
  assert.equal(f.store.get(f.session.id).characters[0].relationships.player.closeness, 10);
});

test('prompt substitution serializes objects and preserves literal dollars and macros in data', () => {
  const preset = { prompts: [{ identifier: 'a', enabled: true, role: 'user', content: '{{world}} {{user}}' }], promptOrder: ['a'] };
  const messages = assemblePrompt(preset, { world: { name: 'A' }, user: '$& {{world}}' });
  assert.equal(messages[0].content, '{"name":"A"} $& {{world}}');
});

test('random and dice macros evaluate fresh values for choices, ranges, and dice', () => {
  const preset = {
    prompts: [{
      identifier: 'r', enabled: true, role: 'user',
      content: 'pick={{rand::1::2::3::4::F::V}} range={{rand::5-100::}} d20={{d20}} d4={{d4::1}} plain={{rand}}',
    }],
    promptOrder: ['r'],
  };
  const out = assemblePrompt(preset, {})[0].content;
  const pick = out.match(/pick=(\S+)/)[1];
  const range = Number(out.match(/range=(\d+)/)[1]);
  const d20 = Number(out.match(/d20=(\d+)/)[1]);
  const d4 = Number(out.match(/d4=(\d+)/)[1]);
  const plain = Number(out.match(/plain=(\d+)/)[1]);
  assert.ok(['1', '2', '3', '4', 'F', 'V'].includes(pick));
  assert.ok(range >= 5 && range <= 100);
  assert.ok(d20 >= 1 && d20 <= 20);
  assert.ok(d4 >= 1 && d4 <= 4);
  assert.ok(plain >= 1 && plain <= 100);
});

test('schema normalizes condition severity aliases, expanded event kinds, and top-level player updates', async t => {
  const f = await fixture(t);
  f.controls.patch = {
    ...f.controls.patch,
    player: { stats: { stamina: 77 }, conditions: [{ id: 'c-1', name: 'Tired', severity: 'mild' }, { id: 'c-2', name: 'Bruised', severity: 'medium' }, { id: 'c-3', name: 'Bleeding', severity: 'critical' }] },
    events: [{ id: 'ev-1', name: 'Talk', description: 'Chat.', kind: 'Dialogue', status: 'active', conditions: [] }],
  };
  const result = await f.engine.reply(f.session.id, 'Push forward', 0);
  assert.equal(result.session.player.stats.stamina, 77);
  assert.deepEqual(result.session.player.conditions.map(c => c.severity), ['minor', 'moderate', 'severe']);
  assert.equal(result.session.events[0].kind, 'event');
  assert.equal(result.session.events[0].category, 'dialogue');
});

test('regenerate retains reroll variants with checkpoints and switches cleanly between them', async t => {
  const f = await fixture(t);
  f.controls.reply = 'First variant prose.';
  f.controls.warnings = ['[generate-reply] Hidden reasoning detected (1200 thoughtsTokenCount)'];
  f.controls.patch.characters = [{ id: 'ada', stats: { fatigue: 15 }, state: {} }];
  const first = await f.engine.reply(f.session.id, 'Greet Ada', 0);
  assert.equal(first.session.characters[0].stats.fatigue, 15);
  assert.equal(first.turn.warnings.length, 1);

  f.controls.reply = 'Second variant prose.';
  f.controls.warnings = [];
  f.controls.patch.characters = [{ id: 'ada', stats: { fatigue: 42 }, state: {} }];
  const afterReroll = await f.engine.historyAction(f.session.id, first.session.revision, 1, 'regenerate', 'after', undefined, 'Greet Ada');
  assert.equal(afterReroll.characters[0].stats.fatigue, 42);
  const rerolledTurn = f.store.turns(f.session.id).find(x => x.sequence === 1);
  assert.equal(rerolledTurn.variants.length, 2);
  assert.equal(rerolledTurn.activeVariant, 1);
  assert.equal(rerolledTurn.narrative, 'Second variant prose.');
  assert.equal(rerolledTurn.warnings, undefined);
  assert.equal(rerolledTurn.variants[0].warnings.length, 1);

  // Switch back to variant 0 and verify prose, CoT warning, and RPG state all restore!
  const switched = await f.engine.switchVariant(f.session.id, afterReroll.revision, 1, 0);
  assert.equal(switched.turn.narrative, 'First variant prose.');
  assert.equal(switched.turn.activeVariant, 0);
  assert.equal(switched.turn.warnings.length, 1);
  assert.equal(switched.session.characters[0].stats.fatigue, 15);

  // Update statConfig mid-session and delete session cleanly
  const tuned = await f.engine.updateStatConfig(f.session.id, switched.session.revision, {
    mode: 'normal',
    currency: { name: 'Yen', symbol: '¥' },
    customStats: [{ key: 'reputation', label: 'Reputation', kind: 'bar', min: 0, max: 100, defaultValue: 25, color: 'purple', scope: 'player', showWhenZero: true }],
  });
  assert.equal(tuned.statConfig.mode, 'normal');
  assert.equal(tuned.player.stats.reputation, 25);
  assert.equal(tuned.player.stats.maxReputation, 100);
  assert.equal(tuned.player.stats.health, undefined);

  f.store.delete(f.session.id);
  assert.equal(f.store.list().some(s => s.id === f.session.id), false);
});

test('double </thinking> tags recover cleanly in processReply and extractJsonFromModelOutput', async () => {
  const { processReply, extractJsonFromModelOutput } = await import('../dist/models/reply.js');
  const raw = '<thinking>I will output `</thinking>` and the minified JSON using only ` ` instead of spaces.</thinking>{"characters":[{"id":"player","stats":{"energy":84}}]}';
  const processed = processReply(raw, { responseFormat: 'json' });
  assert.equal(processed.text, '{"characters":[{"id":"player","stats":{"energy":84}}]}');
  assert.match(processed.reasoning, /minified JSON/);

  const stray = '` and the minified JSON using only ` ` instead of spaces.</thinking>{"characters":[{"id":"player","stats":{"energy":84}}]}';
  const parsed = extractJsonFromModelOutput(stray);
  assert.equal(parsed.characters[0].stats.energy, 84);
});

test('regenerate in non-strict mode preserves reply on Stage 2 failure and allows retryStateUpdate', async t => {
  const f = await fixture(t);
  const nonStrict = new RoleplayEngine(f.store, async (tool, vars) => {
    if (tool === 'update-framework' && f.controls.failUpdate) throw new Error('update-framework returned invalid JSON');
    return f.execute(tool, vars);
  }, () => ({ enableReconcileEquipment: false, reviewMode: 'off', useTwoCallStartup: false, streamReplies: false, summarizeOnSceneChange: false }));

  f.controls.reply = 'Original reply.';
  const first = await nonStrict.reply(f.session.id, 'Look around', 0);

  f.controls.reply = 'Regenerated reply with failed Stage 2.';
  f.controls.failUpdate = true;
  const afterFail = await nonStrict.historyAction(f.session.id, first.session.revision, 1, 'regenerate', 'after', undefined, 'Look around');
  const turnAfterFail = f.store.turns(f.session.id).find(x => x.sequence === 1);
  assert.equal(turnAfterFail.narrative, 'Regenerated reply with failed Stage 2.');
  assert.equal(turnAfterFail.update, null);
  assert.match(turnAfterFail.stateError, /invalid JSON/);
  assert.equal(turnAfterFail.variants.length, 2);

  // Now retry Stage 2 on the preserved regenerated reply!
  f.controls.failUpdate = false;
  f.controls.patch.characters = [{ id: 'ada', stats: { fatigue: 33 }, state: {} }];
  const retried = await nonStrict.retryStateUpdate(f.session.id, 1, afterFail.revision);
  assert.equal(retried.session.characters[0].stats.fatigue, 33);
  assert.equal(retried.turn.variants.length, 2);
  assert.equal(retried.turn.variants[1].stateError, undefined);
  assert.ok(retried.turn.update !== null);
});

test('delta patches by ID update existing wardrobe, inventory, skills, and events without requiring name/description', async t => {
  const f = await fixture(t);
  f.controls.patch.events = [{ id: 'ev-bath', name: 'Hot Spring Talk', description: 'Soaking in the rotenburo.', kind: 'event', status: 'active', conditions: [] }];
  const t1 = await f.engine.reply(f.session.id, 'Enter bath', 0);
  assert.equal(t1.session.player.wardrobe[0].name, 'Travel coat');
  assert.equal(t1.session.player.inventory[0].name, 'Blade');

  // Now send delta patches omitting name/description — exactly like Hydrogen does!
  f.controls.patch.characters = [{
    id: 'player',
    stats: {},
    state: {},
    wardrobe: [{ id: 'coat', status: 'stored', wetness: 0, location: 'wicker basket' }],
    inventory: [{ id: 'blade', equipped: false, location: 'wicker basket' }],
  }];
  f.controls.patch.events = [{ id: 'ev-bath', status: 'completed' }];
  const t2 = await f.engine.reply(f.session.id, 'Soak in the water', t1.session.revision);
  assert.equal(t2.session.player.wardrobe[0].name, 'Travel coat');
  assert.equal(t2.session.player.wardrobe[0].status, 'stored');
  assert.equal(t2.session.player.wardrobe[0].location, 'wicker basket');
  assert.equal(t2.session.player.inventory[0].name, 'Blade');
  assert.equal(t2.session.player.inventory[0].equipped, false);
  assert.equal(t2.session.events[0].name, 'Hot Spring Talk');
  assert.equal(t2.session.events[0].description, 'Soaking in the rotenburo.');
  assert.equal(t2.session.events[0].status, 'completed');
});

test('convertToGeminiFormat merges consecutive same-role messages into a single text part with double newlines', async () => {
  const { convertToGeminiFormat } = await import('../dist/models/gemini-provider.js');
  const { contents, systemInstruction } = convertToGeminiFormat([
    { role: 'system', content: 'Card A' },
    { role: 'system', content: 'Card B' },
    { role: 'user', content: 'User turn 1' },
    { role: 'assistant', content: 'Model turn 1' },
    { role: 'assistant', content: 'Model prefill' },
  ]);
  assert.equal(systemInstruction, '');
  assert.equal(contents.length, 2);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts.length, 1);
  assert.equal(contents[0].parts[0].text, 'Card A\n\nCard B\n\nUser turn 1');
  assert.equal(contents[1].role, 'model');
  assert.equal(contents[1].parts.length, 1);
  assert.equal(contents[1].parts[0].text, 'Model turn 1\n\nModel prefill');
});

test('relationship patches update relationshipNotes via note or reason so long RPs never keep stale turn-0 notes', async t => {
  const f = await fixture(t);
  f.session.characters[0].relationshipNotes.player = 'Old turn-0 impression';
  f.store.commit(f.session, 0);
  f.controls.patch.relationships = [
    { from: 'ada', to: 'player', deltas: { closeness: 8, romance: 4 }, reason: 'Saved her in the alley', note: 'Trusts player deeply now' },
  ];
  const t1 = await f.engine.reply(f.session.id, 'Protect Ada', 0);
  assert.equal(t1.session.characters[0].relationshipNotes.player, 'Trusts player deeply now');

  f.controls.patch.relationships = [
    { from: 'ada', to: 'player', deltas: { friendship: 3 }, reason: 'Shared a quiet drink after the fight' },
  ];
  const t2 = await f.engine.reply(f.session.id, 'Share a drink', t1.session.revision);
  assert.equal(t2.session.characters[0].relationshipNotes.player, 'Shared a quiet drink after the fight');
});

test('parseStLorebook imports classic ST World Info dicts, skips disabled entries, and supports V2 character_book', async () => {
  const { parseStLorebook } = await import('../dist/engine/schema.js');
  const stDict = {
    entries: {
      '0': { uid: 0, key: ['guild', 'compact'], keysecondary: ['ash'], comment: 'Ash Compact', content: 'Blood magic is forbidden.', constant: true, disable: false },
      '1': { uid: 1, key: ['disabled'], comment: 'Ignored', content: 'Should skip', disable: true },
    },
  };
  const r1 = parseStLorebook(stDict);
  assert.equal(r1.entries.length, 1);
  assert.equal(r1.skippedDisabled, 1);
  assert.equal(r1.entries[0].name, 'Ash Compact');
  assert.equal(r1.entries[0].always, true);
  assert.deepEqual(r1.entries[0].keywords, ['guild', 'compact', 'ash']);

  const v2Book = {
    data: {
      character_book: {
        entries: [{ id: 5, keys: ['shrine'], name: 'Old Shrine', content: 'Warded by ancient seals.', enabled: true }],
      },
    },
  };
  const r2 = parseStLorebook(v2Book);
  assert.equal(r2.entries.length, 1);
  assert.equal(r2.entries[0].name, 'Old Shrine');
  assert.deepEqual(r2.entries[0].keywords, ['shrine']);
});

test('sliding-window summaryOverlap keeps recent turns unsummarized and applyCelineCommand mutates live state atomically', async t => {
  const f = await fixture(t);
  f.session.settings.recentTurns = 5;
  f.session.settings.summaryOverlap = 2;
  f.store.commit(f.session, 0);
  let rev = 0;
  let lastRes;
  for (let i = 1; i <= 5; i++) {
    lastRes = await f.engine.reply(f.session.id, `Turn ${i}`, rev);
    rev = lastRes.session.revision;
  }
  assert.ok(lastRes.memory, 'Should auto-summarize on turn 5');
  assert.equal(lastRes.memory.fromTurn, 1);
  assert.equal(lastRes.memory.throughTurn, 3);
  assert.equal(lastRes.session.summarizedThrough, 3);

  // Apply Celine live admin command
  const updated = await f.engine.applyCelineCommand(f.session.id, rev, {
    summary: 'Add Sanity bar, boost Ada closeness, set director notes',
    statConfig: {
      mode: 'rpg-lite',
      currency: { name: 'Yen', symbol: '¥' },
      customStats: [{ key: 'sanity', label: 'Sanity', kind: 'bar', min: 0, max: 100, defaultValue: 80, unit: '', color: 'purple', scope: 'player', showWhenZero: true }],
    },
    characters: [{ id: 'player', stats: { money: 5000 }, state: { mood: 'determined' } }],
    relationships: [{ from: 'ada', to: 'player', deltas: { closeness: 10 }, reason: 'Admin boost', note: 'Closer than ever' }],
    directorNotes: 'Keep tension high in the next scene.',
  });
  assert.equal(updated.statConfig.currency?.symbol, '¥');
  assert.equal(updated.player.stats.sanity, 80);
  assert.equal(updated.player.stats.money, 5000);
  assert.equal(updated.directorNotes, 'Keep tension high in the next scene.');
  assert.equal(updated.characters[0].relationshipNotes.player, 'Closer than ever');

  // String conditions + base stat override (rename mana -> Cursed Energy, hide stamina)
  const updated2 = await f.engine.applyCelineCommand(f.session.id, updated.revision, {
    summary: 'Rename mana to Cursed Energy, hide stamina, add string condition',
    statConfig: {
      mode: 'rpg-lite',
      currency: { name: 'Yen', symbol: '¥' },
      customStats: [
        { key: 'mana', label: 'Проклятая энергия', kind: 'bar', min: 0, max: 5000, unit: 'ПЭ', color: 'purple', scope: 'all', showWhenZero: true },
        { key: 'stamina', label: 'Stamina', kind: 'bar', min: 0, max: 100, scope: 'all', hidden: true },
      ],
    },
    characters: [{
      id: 'player',
      stats: { mana: 4650, maxMana: 5000 },
      conditions: ['Скопированная техника: Конструирование', { name: 'Focused', severity: 'mild' }],
    }],
  });
  assert.equal(updated2.player.stats.mana, 4650);
  assert.equal(updated2.player.stats.maxMana, 5000);
  assert.equal(updated2.player.stats.stamina, undefined);
  assert.equal(updated2.player.stats.maxStamina, undefined);
  assert.equal(updated2.player.conditions.length, 2);
  assert.equal(updated2.player.conditions[0].name, 'Скопированная техника: Конструирование');
  assert.ok(updated2.player.conditions[0].id.startsWith('cond-'));
  assert.equal(updated2.player.conditions[1].severity, 'minor');

  // Character profile/passthrough fields (basicInfo shallow-merge + description) via Celine Command
  const targetNpcId = updated2.characters[0].id;
  const updated3 = await f.engine.applyCelineCommand(f.session.id, updated2.revision, {
    summary: 'Update NPC basicInfo age and description',
    characters: [{
      id: targetNpcId,
      basicInfo: { age: '26', species: 'Halovian' },
      description: 'Age 26, poised and calm.',
    }],
  });
  const npc3 = updated3.characters.find(c => c.id === targetNpcId);
  assert.equal(npc3.basicInfo.age, '26');
  assert.equal(npc3.basicInfo.species, 'Halovian');
  assert.equal(npc3.description, 'Age 26, poised and calm.');
});

test('regenerating turn 0 rerolls only generate-opening without re-bootstrapping and supports swipe variants', async t => {
  const f = await fixture(t);
  const originalNarrative = f.store.turns(f.session.id)[0].narrative;
  const originalWorldId = f.session.world.id;
  const calls = [];
  const origExec = f.engine.execute;
  f.engine.execute = async (tool, vars, maxChars) => {
    calls.push(tool);
    if (tool === 'generate-opening') {
      return {
        output: `A brand new alternate opening under silver rain.\n<opening_scene>{"locationId":"${f.session.locations[0].id}","characterIds":[],"time":"Midnight","weather":"Silver rain"}</opening_scene>`,
        tokenUsage: { in: 100, out: 50 },
      };
    }
    return origExec.call(f.engine, tool, vars, maxChars);
  };
  const updated = await f.engine.historyAction(f.session.id, f.session.revision, 0, 'regenerate', 'after');
  assert.deepEqual(calls, ['generate-opening']);
  assert.equal(updated.world.id, originalWorldId);
  assert.equal(updated.world.startingScenario, 'A brand new alternate opening under silver rain.');
  assert.equal(updated.scene.weather, 'Silver rain');
  const t0 = f.store.turns(f.session.id)[0];
  assert.equal(t0.variants.length, 2);
  assert.equal(t0.activeVariant, 1);
  // Swipe back to original opening variant 0
  const switched = await f.engine.switchVariant(f.session.id, updated.revision, 0, 0);
  assert.equal(switched.turn.narrative, originalNarrative);
  assert.equal(switched.turn.activeVariant, 0);
  assert.equal(switched.session.world.startingScenario, originalNarrative);
});

test('applyCelineCommand supports duplicate relationship pairs, >35 deltas, and exact set overrides', async t => {
  const f = await fixture(t);
  const npcId = f.session.characters[0].id;
  // Seed initial high romance & sex
  const s1 = await f.engine.applyCelineCommand(f.session.id, f.session.revision, {
    summary: 'Seed high romance',
    relationships: [
      { from: npcId, to: 'player', set: { romance: 65, sex: 60, friendship: 90 }, note: 'Secret lover' },
    ],
  });
  assert.equal(s1.characters[0].relationships.player.romance, 65);
  assert.equal(s1.characters[0].relationships.player.sex, 60);

  // Now apply duplicate (from, to) entries with combined delta > 35 (exact pattern from live diagnostics)
  const s2 = await f.engine.applyCelineCommand(f.session.id, s1.revision, {
    summary: 'Reset romance to platonic via two delta entries',
    relationships: [
      { from: npcId, to: 'player', deltas: { romance: -35, sex: -35, friendship: 5 }, note: 'Step 1' },
      { from: npcId, to: 'player', deltas: { romance: -30, sex: -25 }, note: 'Strict platonic friends' },
    ],
  });
  assert.equal(s2.characters[0].relationships.player.romance, 0);
  assert.equal(s2.characters[0].relationships.player.sex, 0);
  assert.equal(s2.characters[0].relationships.player.friendship, 95);
  assert.equal(s2.characters[0].relationshipNotes.player, 'Strict platonic friends');
});

test('completed events stay in context for 2 turns then drop out without piling up', async t => {
  const f = await fixture(t);
  const ev = { id: 'ev-quest', name: 'Courier Interception', description: 'Intercepted the shuttle', kind: 'event', status: 'active', conditions: [] };
  f.controls.patch.events = [ev];
  const r1 = await f.engine.reply(f.session.id, 'Start quest', 0);
  // Complete on turn 2
  f.controls.patch.events = [{ ...ev, status: 'completed' }];
  const r2 = await f.engine.reply(f.session.id, 'Finish quest', r1.session.revision);
  assert.equal(r2.session.events[0].completedTurn, 2);
  // Immediately after turn 2 (latestTurnSeq = 2, age = 0): still in context
  let ctx = buildContext(r2.session, f.store.turns(f.session.id), [], 'Check status');
  assert.equal(ctx.variables.framework.events.some(e => e.id === 'ev-quest'), true);
  // After turn 3 (latestTurnSeq = 3, age = 1): still in context (2nd turn)
  f.controls.patch.events = [];
  const r3 = await f.engine.reply(f.session.id, 'Next turn', r2.session.revision);
  ctx = buildContext(r3.session, f.store.turns(f.session.id), [], 'Check status');
  assert.equal(ctx.variables.framework.events.some(e => e.id === 'ev-quest'), true);
  // After turn 4 (latestTurnSeq = 4, age = 2): dropped from AI context, still persisted in session.events
  const r4 = await f.engine.reply(f.session.id, 'Two turns later', r3.session.revision);
  ctx = buildContext(r4.session, f.store.turns(f.session.id), [], 'Check status');
  assert.equal(ctx.variables.framework.events.some(e => e.id === 'ev-quest'), false);
  assert.equal(r4.session.events.some(e => e.id === 'ev-quest' && e.status === 'completed'), true);
});

test('branch numbering increments cleanly without stacking and user-turn fork preserves pendingAction', async t => {
  assert.equal(nextBranchName('Star Wars RP', ['Star Wars RP']), 'Star Wars RP — Branch 1');
  assert.equal(nextBranchName('Star Wars RP — Branch 1', ['Star Wars RP', 'Star Wars RP — Branch 1']), 'Star Wars RP — Branch 2');
  assert.equal(nextBranchName('Star Wars RP (branch) (branch)', ['Star Wars RP — Branch 2']), 'Star Wars RP — Branch 3');

  const f = await fixture(t);
  const r1 = await f.engine.reply(f.session.id, 'Greet Ada warmly', 0);
  const b1 = await f.engine.historyAction(f.session.id, r1.session.revision, 1, 'fork', 'before');
  assert.match(b1.name, /— Branch 1$/);
  assert.equal(b1.pendingAction, 'Greet Ada warmly');
  const b2 = await f.engine.historyAction(b1.id, b1.revision, 0, 'fork', 'after');
  assert.match(b2.name, /— Branch 2$/);
  assert.ok(!b2.name.includes('(branch)'));
});

test('editTurn edits past and current user and AI messages in-place without discarding later turns', async t => {
  const f = await fixture(t);
  const r1 = await f.engine.reply(f.session.id, 'First action', 0);
  const r2 = await f.engine.reply(f.session.id, 'Second action', r1.session.revision);
  // Edit past user message (turn 1)
  const e1 = await f.engine.editTurn(f.session.id, r2.session.revision, 1, { userAction: 'Edited first action' });
  assert.equal(e1.turn.userAction, 'Edited first action');
  assert.equal(f.store.turns(f.session.id).length, 3); // turn 0, 1, 2 all preserved
  // Edit past AI reply (turn 1) and Turn 0 opening
  const e2 = await f.engine.editTurn(f.session.id, e1.session.revision, 1, { narrative: 'Edited narrator reply 1' });
  assert.equal(e2.turn.narrative, 'Edited narrator reply 1');
  const e0 = await f.engine.editTurn(f.session.id, e2.session.revision, 0, { narrative: 'Edited opening prose' });
  assert.equal(e0.turn.narrative, 'Edited opening prose');
  assert.equal(e0.session.world.startingScenario, 'Edited opening prose');
  assert.equal(f.store.turns(f.session.id)[2].userAction, 'Second action');
});

test('custom stat sections route H-state and faction trackers into dedicated formatter blocks and guides', async t => {
  const f = await fixture(t);
  const updated = await f.engine.updateStatConfig(f.session.id, f.session.revision, {
    mode: 'rpg-lite',
    customStats: [
      { key: 'republicRep', label: 'Galactic Republic', kind: 'bar', min: 0, max: 100, defaultValue: 50, unit: 'rep', color: 'blue', scope: 'player', section: 'factions', showWhenZero: true, hidden: false },
      { key: 'sensitivity', label: 'Sensitivity', kind: 'bar', min: 0, max: 100, defaultValue: 25, unit: '%', color: 'pink', scope: 'all', section: 'h-state', showWhenZero: true, hidden: false },
    ],
  });
  const guide = formatStatSystemGuide(updated.statConfig);
  assert.match(guide, /section=factions/);
  assert.match(guide, /section=h-state/);
  const ctx = buildContext(updated, f.store.turns(f.session.id), [], 'Check stats');
  assert.match(ctx.variables.userStats, /Faction Standings: Galactic Republic: 50\/100rep/);
  assert.match(ctx.variables.userStats, /<user_horny>[\s\S]*Custom H-Stats: Sensitivity: 25\/100%/);
});

test('narrative markdown preprocessor protects kaomojis and fixes nested single-asterisk emphasis', () => {
  const src = readFileSync(new URL('../public/narrative.js', import.meta.url), 'utf8');
  const sandbox = {
    window: {},
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
  };
  vm.runInNewContext(src, sandbox);

  // Nested single asterisks inside outer italic span
  const nestedEn = sandbox.fixNestedSingleAsterisks('*She stared at the *massive* cruiser in awe.*');
  assert.equal(nestedEn, '*She stared at the **massive** cruiser in awe.*');
  const nestedRu = sandbox.fixNestedSingleAsterisks('*Она замерла, глядя на *огромный* крейсер.*');
  assert.equal(nestedRu, '*Она замерла, глядя на **огромный** крейсер.*');
  // Separate italic spans on one line must NOT be merged or doubled
  const separate = sandbox.fixNestedSingleAsterisks('*He sighed* and *she smiled*.');
  assert.equal(separate, '*He sighed* and *she smiled*.');

  // Kaomojis protected from markdown & HTML stripping
  const prep = sandbox.preprocessNarrativeMarkdown('Hello ¯\\_(ツ)_/¯ and (*^▽^*) and >_< and <(｀^´)> and (normal text)');
  assert.ok(prep.kaoTokens.includes('¯\\_(ツ)_/¯'));
  assert.ok(prep.kaoTokens.includes('(*^▽^*)'));
  assert.ok(prep.kaoTokens.includes('&gt;_&lt;'));
  assert.ok(prep.kaoTokens.includes('&lt;(｀^´)&gt;'));
  assert.ok(prep.text.includes('(normal text)'));
});

test('editing a player message then regenerating sends the updated userAction to generate-reply', async t => {
  const f = await fixture(t);
  const r1 = await f.engine.reply(f.session.id, 'Original player action', 0);
  const edited = await f.engine.editTurn(f.session.id, r1.session.revision, 1, { userAction: 'Edited player action' });
  const seen = [];
  const origExec = f.engine.execute;
  f.engine.execute = async (tool, vars, maxChars) => {
    if (tool === 'generate-reply') {
      seen.push({ userAction: vars.userAction, lastChat: vars.chatHistory?.at(-1)?.content });
    }
    return origExec.call(f.engine, tool, vars, maxChars);
  };
  // Regenerate without explicit action arg should pick up the edited turn.userAction
  const s1 = await f.engine.historyAction(f.session.id, edited.session.revision, 1, 'regenerate', 'after');
  assert.equal(seen[0].userAction, 'Edited player action');
  assert.equal(seen[0].lastChat, 'Edited player action');
  assert.equal(f.store.turns(f.session.id)[1].userAction, 'Edited player action');
  // Regenerate with explicit updated action arg should send and persist the new action
  const s2 = await f.engine.historyAction(f.session.id, s1.revision, 1, 'regenerate', 'after', undefined, 'Third player action');
  assert.equal(seen[1].userAction, 'Third player action');
  assert.equal(seen[1].lastChat, 'Third player action');
  assert.equal(f.store.turns(f.session.id)[1].userAction, 'Third player action');
});

test('extractJsonFromModelOutput skips earlier prose brackets and recovers final valid JSON object', async () => {
  const { extractJsonFromModelOutput } = await import('../dist/models/reply.js');
  const leaked = 'Reasoning note: check [OOC] and [id] tags, never use spaces in `{"characters":[{"id":"player","stats":{"health":90}}],"scene":{"locationId":"loc-1","characterIds":[],"time":"00:00","weather":"clear"},"sceneEnded":false}`';
  const parsed = extractJsonFromModelOutput(leaked);
  assert.equal(parsed.characters[0].id, 'player');
  assert.equal(parsed.characters[0].stats.health, 90);
});

test('FrameworkUpdate normalizes event status aliases (failed -> cancelled), completedTurn, and merges duplicate character patches', () => {
  const parsed = FrameworkUpdate.parse({
    characters: [
      { id: 'char-a', state: { mood: 'tense' }, stats: { health: 80 } },
      { id: 'char-a', relationshipNotes: { player: 'Wary ally' }, stats: { stress: 25 } },
    ],
    events: [
      { id: 'ev-1', status: 'failed', completedTurn: 12 },
      { id: 'ev-2', status: 'done' },
      { id: 'ev-3', status: 'ongoing' },
    ],
    scene: { locationId: 'loc-1', characterIds: ['char-a'], time: '10:00', weather: 'fog' },
    sceneEnded: false,
  });
  assert.equal(parsed.characters.length, 1);
  assert.equal(parsed.characters[0].state.mood, 'tense');
  assert.equal(parsed.characters[0].relationshipNotes.player, 'Wary ally');
  assert.equal(parsed.characters[0].stats.health, 80);
  assert.equal(parsed.characters[0].stats.stress, 25);
  assert.equal(parsed.events[0].status, 'cancelled');
  assert.equal(parsed.events[0].completedTurn, 12);
  assert.equal(parsed.events[1].status, 'completed');
  assert.equal(parsed.events[2].status, 'active');
});

test('assemblePrompt renders summarize-scene {userAction, narrative} chatHistory in both block and messages modes', () => {
  const basePreset = {
    id: 'p-sum', name: 'summarize-scene', toolName: 'summarize-scene',
    prompts: [{ identifier: 'ctx', name: 'Context', role: 'user', content: 'Interaction: {{chatHistory}}', enabled: true, order: 0 }],
    promptOrder: ['ctx'],
    chatHistoryMode: 'block',
    replaceUserSpaces: false,
  };
  const turns = [{ userAction: 'Open the door', narrative: 'The iron latch clicks open.' }];
  const blockMsgs = assemblePrompt(basePreset, { user: 'Emily', chatHistory: turns });
  assert.match(blockMsgs[0].content, /Emily:\nOpen the door/);
  assert.match(blockMsgs[0].content, /Narrator:\nThe iron latch clicks open\./);

  const msgPreset = {
    ...basePreset,
    prompts: [{ identifier: 'ctx', name: 'Context', role: 'user', content: '{{chatHistory}}', enabled: true, order: 0 }],
    chatHistoryMode: 'messages',
  };
  const splitMsgs = assemblePrompt(msgPreset, { user: 'Emily', chatHistory: turns });
  assert.equal(splitMsgs.length, 2);
  assert.equal(splitMsgs[0].role, 'user');
  assert.equal(splitMsgs[0].content, 'Open the door');
  assert.equal(splitMsgs[1].role, 'assistant');
  assert.equal(splitMsgs[1].content, 'The iron latch clicks open.');
});

test('deleting a summary memory rolls back summarizedThrough so next turn re-triggers summarization', async t => {
  const f = await fixture(t);
  // Set recentTurns=2 so turn 2 triggers auto-summarization
  let s = f.store.get(f.session.id);
  s.settings.recentTurns = 2;
  s.revision++;
  f.store.commit(s, s.revision - 1);

  const r1 = await f.engine.reply(f.session.id, 'First action', s.revision);
  const r2 = await f.engine.reply(f.session.id, 'Second action', r1.session.revision);
  const memsAfter2 = f.store.memories(f.session.id);
  assert.equal(memsAfter2.length, 1);
  assert.ok(r2.session.summarizedThrough >= 2);

  // Delete the summary: summarizedThrough must roll back to 0
  const afterDel = f.store.deleteMemory(f.session.id, memsAfter2[0].id);
  assert.equal(afterDel.summarizedThrough, 0);
  assert.equal(f.store.memories(f.session.id).length, 0);

  // Next turn should immediately trigger summarization again
  const r3 = await f.engine.reply(f.session.id, 'Third action', afterDel.revision);
  assert.equal(f.store.memories(f.session.id).length, 1);
  assert.ok(r3.session.summarizedThrough >= 2);
});

test('buildContext and assemblePrompt never serialize avatar or playerAvatar base64 data into prompts', async t => {
  const f = await fixture(t);
  const fakeAvatar = 'data:image/webp;base64,UklGRuAlAABXRUJQVlA4WAoAAAAgAAAAFAKEPAYLOAD';
  f.session.player.avatar = fakeAvatar;
  f.session.characters[0].avatar = fakeAvatar;

  const ctx = buildContext(f.session, f.store.turns(f.session.id), [], 'Look around');
  assert.equal(ctx.variables.framework.player.avatar, undefined);
  assert.equal(ctx.variables.database.player.avatar, undefined);
  assert.equal(ctx.variables.database.characters[0].avatar, undefined);
  assert.equal(ctx.variables.characters[0].avatar, undefined);
  assert.equal(JSON.stringify(ctx.variables).includes('data:image/webp;base64'), false);
  // Stored session avatars remain untouched
  assert.equal(f.session.player.avatar, fakeAvatar);
  assert.equal(f.session.characters[0].avatar, fakeAvatar);

  const preset = {
    name: 'avatar-strip-test',
    description: '',
    prompts: [{
      identifier: 'ctx',
      name: 'Context',
      role: 'user',
      content: 'P={{player}}\nC={{characters}}\nR={{req}}',
      enabled: true,
      order: 0,
    }],
    promptOrder: ['ctx'],
  };
  const msgs = assemblePrompt(preset, {
    player: f.session.player,
    characters: f.session.characters,
    req: { user: 'Emily', playerAvatar: fakeAvatar },
  });
  assert.equal(msgs[0].content.includes('data:image/webp;base64'), false);
  assert.equal(msgs[0].content.includes('"avatar"'), false);
  assert.equal(msgs[0].content.includes('"playerAvatar"'), false);
});

test('FrameworkUpdate normalizes top-level relationshipNotes, summarize-scene has reasoning checklist, and rerollMemory updates summary + warnings', async t => {
  const { createEnginePreset } = await import('../dist/engine/prompts.js');
  const sumPreset = createEnginePreset('summarize-scene');
  assert.ok(sumPreset);
  assert.deepEqual(sumPreset.promptOrder, ['reasoning-checklist', 'rules', 'context']);
  assert.ok(sumPreset.prompts[0].content.includes('<reasoning_checklist>'));

  const parsed = FrameworkUpdate.parse({
    characters: [{ id: 'player', stats: { energy: 90 } }],
    relationshipNotes: {
      shiori: 'Warming up quickly',
      'npc-1': { player: 'Watching carefully' },
    },
    scene: { locationId: 'loc-1', characterIds: ['npc-1'], time: '12:00', weather: 'clear' },
    sceneEnded: false,
  });
  assert.equal(parsed.characters.find(c => c.id === 'player')?.relationshipNotes?.shiori, 'Warming up quickly');
  assert.equal(parsed.characters.find(c => c.id === 'npc-1')?.relationshipNotes?.player, 'Watching carefully');

  const f = await fixture(t);
  let sumCall = 0;
  let activeWarnings = [];
  const engineWithWarn = new RoleplayEngine(f.store, async (tool, vars) => {
    if (tool === 'summarize-scene') {
      sumCall++;
      if (sumCall === 1) activeWarnings = ['[summarize-scene] Hidden thoughtsTokenCount=4100 leaked'];
      else activeWarnings = [];
      return {
        output: {
          summary: sumCall === 1 ? 'First summary with CoT leak.' : 'Clean rerolled summary.',
          characterIds: ['player', f.session.characters[0].id],
          locationIds: [f.session.scene.locationId],
          keywords: sumCall === 1 ? ['first'] : ['clean', 'rerolled'],
        },
        tokensIn: 50,
        tokensOut: 40,
      };
    }
    return f.exec(tool, vars);
  }, undefined, () => activeWarnings);

  const r1 = await f.engine.reply(f.session.id, 'Action one', f.session.revision);
  const ended = await engineWithWarn.endScene(f.session.id, r1.session.revision);
  assert.equal(ended.memory.summary, 'First summary with CoT leak.');
  assert.deepEqual(ended.memory.warnings, ['[summarize-scene] Hidden thoughtsTokenCount=4100 leaked']);

  const rerolled = await engineWithWarn.rerollMemory(f.session.id, ended.memory.id);
  assert.equal(rerolled.memory.id, ended.memory.id);
  assert.equal(rerolled.memory.summary, 'Clean rerolled summary.');
  assert.equal(rerolled.memory.warnings, undefined);
  assert.deepEqual(rerolled.memory.keywords, ['clean', 'rerolled']);
  assert.equal(f.store.memories(f.session.id)[0].summary, 'Clean rerolled summary.');
});

test('Session export/import round-trips session, turns, memories, avatars, and celineLog', async t => {
  const f = await fixture(t);
  const r1 = await f.engine.reply(f.session.id, 'Explore the square', f.session.revision);
  const ended = await f.engine.endScene(f.session.id, r1.session.revision);
  const afterCeline = await f.engine.applyCelineCommand(
    f.session.id,
    ended.session.revision,
    { summary: 'Boosted player money +250', characters: [{ id: 'player', stats: { money: 250 } }] },
    'Give player 250 gold',
  );
  assert.equal(afterCeline.celineLog.length, 1);
  assert.equal(afterCeline.celineLog[0].command, 'Give player 250 gold');
  assert.equal(afterCeline.celineLog[0].summary, 'Boosted player money +250');

  const bundle = f.store.exportSession(f.session.id);
  assert.equal(bundle.version, 1);
  assert.equal(bundle.turns.length, 2);
  assert.equal(bundle.memories.length, 1);
  assert.equal(bundle.session.celineLog.length, 1);

  const imported = f.store.importSession(bundle);
  assert.notEqual(imported.id, f.session.id);
  assert.equal(imported.name, bundle.session.name);
  assert.equal(imported.celineLog.length, 1);
  assert.equal(imported.celineLog[0].command, 'Give player 250 gold');
  assert.equal(f.store.turns(imported.id).length, 2);
  assert.equal(f.store.memories(imported.id).length, 1);
  assert.ok(f.store.history(imported.id).length >= 1);
});

test('FrameworkUpdate normalizes magical/creative wardrobe statuses like reshaped without Zod failure', async () => {
  const { FrameworkUpdate } = await import('../dist/engine/schema.js');
  const parsed = FrameworkUpdate.parse({
    scene: { locationId: 'loc-alley', characterIds: ['player'], time: '12:00', weather: 'clear' },
    sceneEnded: false,
    characters: [{
      id: 'player',
      wardrobe: [
        { id: 'wardrobe-emily-cardigan-blouse', status: 'reshaped' },
        { id: 'wardrobe-emily-skirt', status: 'transmuted' },
        { id: 'wardrobe-emily-socks', status: 'absorbed into disguise' },
        { id: 'wardrobe-emily-coat', name: 'Trenchcoat', status: 'manifested' },
        { id: 'wardrobe-emily-ash', status: 'incinerated' },
      ],
    }],
  });
  const statuses = parsed.characters[0].wardrobe.map(g => g.status);
  assert.deepEqual(statuses, ['stored', 'stored', 'stored', 'worn', 'destroyed']);
});

test('Player knowledge is stripped, stored clothes scope to current location, and location items persist and surface in context', async t => {
  const f = await fixture(t);
  const { applyUpdate } = await import('../dist/engine/engine.js');
  const { buildContext } = await import('../dist/engine/context.js');
  const homeLoc = f.session.locations[0].id;
  const otherLoc = f.session.locations[1]?.id || 'loc-other';
  let s = f.session;
  if (!s.locations.some(l => l.id === otherLoc)) {
    s = applyUpdate(s, {
      newLocations: [{ id: otherLoc, name: 'Back Alley', description: 'Dim side lane.', aliases: [], connections: [homeLoc], characters: [], features: [], items: [] }],
      characters: [], relationships: [], events: [], locations: [], worldInfo: [],
      scene: { ...s.scene }, sceneEnded: false,
    });
  }
  const npcId = s.characters[0].id;
  s = applyUpdate(s, {
    characters: [
      {
        id: 'player',
        state: { mood: 'focused', knowledge: 'Should not persist on player' },
        wardrobe: [
          { id: 'w-coat', name: 'Winter Coat', status: 'worn' },
          { id: 'w-pajamas', name: 'Silk Pajamas', status: 'stored' },
          { id: 'w-ruined', name: 'Torn Scarf', status: 'destroyed' },
        ],
      },
      { id: npcId, state: { knowledge: 'Knows the gate code' } },
    ],
    relationships: [], events: [], worldInfo: [],
    locations: [{ id: homeLoc, items: [{ id: 'loc-key', name: 'Brass Key', description: 'Hidden under mat', quantity: 1 }] }],
    scene: { ...s.scene, locationId: homeLoc }, sceneEnded: false,
  });

  // 1. Player knowledge stripped, NPC knowledge preserved
  assert.equal('knowledge' in s.player.state, false);
  assert.equal(s.characters[0].state.knowledge, 'Knows the gate code');

  // 2. Stored garment auto-tagged with current location; location item stored
  const pajamas = s.player.wardrobe.find(g => g.id === 'w-pajamas');
  assert.equal(pajamas.location, homeLoc);
  assert.equal(s.locations.find(l => l.id === homeLoc).items.length, 1);

  // At homeLoc: Silk Pajamas & Brass Key appear in context; Torn Scarf (destroyed) does not
  const ctxHome = buildContext(s, [], [], 'look around');
  assert.match(ctxHome.variables.userStats, /Winter Coat/);
  assert.match(ctxHome.variables.userStats, /Silk Pajamas/);
  assert.doesNotMatch(ctxHome.variables.userStats, /Torn Scarf/);
  assert.match(ctxHome.variables.locations, /Brass Key/);
  assert.match(ctxHome.variables.locations, /Silk Pajamas/);

  // Move to otherLoc: Silk Pajamas & Brass Key drop out of context until returning
  const moved = applyUpdate(s, {
    characters: [], relationships: [], events: [], locations: [], worldInfo: [],
    scene: { ...s.scene, locationId: otherLoc }, sceneEnded: true,
  });
  const ctxOther = buildContext(moved, [], [], 'look around');
  assert.match(ctxOther.variables.userStats, /Winter Coat/);
  assert.doesNotMatch(ctxOther.variables.userStats, /Silk Pajamas/);
  assert.doesNotMatch(ctxOther.variables.locations, /Brass Key/);
  assert.doesNotMatch(ctxOther.variables.locations, /Silk Pajamas/);
});
