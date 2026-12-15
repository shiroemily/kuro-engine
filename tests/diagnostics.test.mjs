import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Diagnostics } from '../dist/diagnostics.js';
import { GeneratedCharacter, GeneratedGarment, Garment, FrameworkUpdate } from '../dist/engine/schema.js';

test('diagnostics persist redacted requests, replies and failures', t => {
  const dir=mkdtempSync(join(tmpdir(),'kuro-diagnostics-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'traces.json');const logs=new Diagnostics(path);const entry=logs.begin('run','generate-world');
  logs.update(entry.id,{request:{headers:{Authorization:'Bearer secret-value'},body:{apiKey:'another-key'}},endpoint:'https://example.test?key=secret-value'},['secret-value']);
  logs.finish(entry.id,{status:'error',error:'Echo secret-value',reply:'secret-value'});
  const raw=readFileSync(path,'utf8');assert.ok(!raw.includes('secret-value'));assert.ok(!raw.includes('another-key'));
  assert.equal(new Diagnostics(path).get(entry.id).status,'error');
  assert.equal(logs.list()[0].request,undefined);
  logs.clear();assert.deepEqual(new Diagnostics(path).list(),[]);
});

test('generation preserves relationship prose and numeric matrices without relaxing score validation', () => {
  const character=GeneratedCharacter.parse({id:'ada',name:'Ada',relationships:{player:'Old friend',bea:{closeness:12}}});
  assert.deepEqual(character.relationshipNotes,{player:'Old friend'});
  assert.deepEqual(character.relationships,{bea:{closeness:12}});
  assert.equal(GeneratedCharacter.safeParse({id:'ada',name:'Ada',relationships:{player:{closeness:'high'}}}).success,false);
});

test('generation retains signed scalar ties separately and supports shoulder garments', () => {
  const character=GeneratedCharacter.parse({id:'ada',name:'Ada',relationships:{player:-30,bea:0,cal:{friendship:10}},
    wardrobe:[{id:'cloak',name:'Cloak',slots:['back','shoulders']}]});
  assert.deepEqual(character.relationshipScores,{player:-30,bea:0});
  assert.deepEqual(character.relationships,{cal:{friendship:10}});
  assert.deepEqual(character.wardrobe[0].slots,['back','shoulders']);
  assert.equal(GeneratedCharacter.safeParse({id:'ada',name:'Ada',relationships:{player:Infinity}}).success,false);
  assert.equal(GeneratedCharacter.safeParse({id:'ada',name:'Ada',wardrobe:[{id:'cloak',name:'Cloak',slots:['invalid-slot']}]}).success,false);
});

test('model clothing percentages normalize numeric strings but reject ambiguous or out-of-range data', () => {
  const garment={id:'coat',name:'Coat',durability:'100',cleanliness:'90',wetness:' 12.5 '};
  const parsed=GeneratedCharacter.parse({id:'ada',name:'Ada',wardrobe:[garment]});
  assert.equal(parsed.wardrobe[0].durability,100);
  assert.equal(parsed.wardrobe[0].cleanliness,90);
  assert.equal(parsed.wardrobe[0].wetness,12.5);
  assert.ok(Garment.safeParse(parsed.wardrobe[0]).success);
  assert.equal(Garment.safeParse(garment).success,false,'Stored/manual schema stays numeric');
  const update=FrameworkUpdate.parse({characters:[{id:'ada',wardrobe:[garment]}],scene:{locationId:'inn',characterIds:[]},sceneEnded:false});
  assert.equal(update.characters[0].wardrobe[0].durability,100);
  for(const value of ['', ' ', 'clean', '90%', null, true, '101', '-1', 'Infinity', '1e999', {}, []]){
    assert.equal(GeneratedGarment.safeParse({...garment,durability:value}).success,false,JSON.stringify(value));
  }
  assert.equal(GeneratedGarment.parse({id:'coat',name:'Coat'}).wetness,0);
});
