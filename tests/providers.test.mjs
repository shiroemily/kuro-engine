import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelCaller } from '../dist/models/caller.js';
import { processReply } from '../dist/models/reply.js';
import { callGemini } from '../dist/models/gemini-provider.js';
import { normalizeConnections, connectionBase, connectionHeaders, providerFetch } from '../dist/models/connections.js';

test('native provider routing includes model IDs, resolves env keys and rejects truncated output', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'kuro-provider-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.KURO_TEST_KEY = 'local-test-key';
  t.after(() => delete process.env.KURO_TEST_KEY);
  const config = { api: { baseUrl: 'https://proxy.example', key: 'env:KURO_TEST_KEY', endpoints: {
    openai: '/openai/v1', anthropic: '/anthropic', google: '/google/v1beta' } },
    models: { writer: { endpoint: 'openai' }, editor: { endpoint: 'anthropic' }, narrator: { endpoint: 'google' } }, toolModels: {}, pipelines: {} };
  const path = join(directory, 'config.json'); writeFileSync(path, JSON.stringify(config));
  const requests = [];
  let truncated = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, headers: options.headers, body: JSON.parse(options.body), signal: options.signal });
    return { ok: true, json: async () => url.includes('generateContent')
      ? { candidates: [{ content: { parts: [{ thought: true, text: 'Gemini summary' }, { text: 'Gemini reply' }] }, finishReason: 'STOP' }] }
      : url.endsWith('/messages') ? { content: [{ type: 'thinking', thinking: 'Claude summary' }, { type: 'text', text: 'Claude reply' }], usage: { input_tokens: 2, output_tokens: 3 } }
      : { choices: [{ message: { content: 'Compatible reply', reasoning_content: 'Compatible summary' }, finish_reason: truncated ? 'length' : 'stop' }] } };
  });
  const caller = new ModelCaller(config, path);
  const messages = [{ role: 'system', content: 'World rules' }, { role: 'user', content: 'Hello' }];
  assert.equal((await caller.call('writer', messages)).reasoning, 'Compatible summary');
  assert.equal(requests[0].url, 'https://proxy.example/openai/v1/chat/completions');
  assert.equal(requests[0].body.model, 'writer');
  assert.equal(requests[0].headers.Authorization, 'Bearer local-test-key');
  assert.ok(requests[0].signal);
  assert.equal((await caller.call('editor', messages, { responseFormat: 'json' })).reasoning, 'Claude summary');
  assert.equal(requests[1].url, 'https://proxy.example/anthropic/v1/messages');
  assert.equal(requests[1].body.model, 'editor');
  assert.match(requests[1].body.system, /World rules/);
  assert.deepEqual(requests[1].body.messages, [messages[1]]);
  assert.equal(requests[1].headers['anthropic-version'], '2023-06-01');
  assert.equal((await caller.call('narrator', messages, { responseFormat: 'json', thinkingLevel: 'none', useSpaceBypass: false })).reasoning, 'Gemini summary');
  assert.equal(requests[2].url, 'https://proxy.example/google/v1beta/models/narrator:generateContent');
  assert.equal(requests[2].body.generationConfig.responseMimeType, 'application/json');
  truncated = true;
  await assert.rejects(caller.call('writer', messages), /truncated/);
});

test('legacy provider-prefixed base URLs do not duplicate or contaminate endpoint paths', () => {
  const config=normalizeConnections({api:{baseUrl:'https://proxy.example/google',key:'test',endpoints:{google:'/google/v1beta',glm:'/glm/v1'}},
    models:{gemini:{endpoint:'google'},glm:{endpoint:'glm'}},toolModels:{},pipelines:{}});
  assert.equal(config.connections['legacy-google'].baseUrl,'https://proxy.example/google/v1beta');
  assert.equal(config.connections['legacy-glm'].baseUrl,'https://proxy.example/glm/v1');
  assert.equal(connectionBase({...config.connections['legacy-google'],baseUrl:'https://proxy.example/google/v1beta/models/gemini:generateContent'}),'https://proxy.example/google/v1beta');
});

test('prefills do not corrupt complete JSON and preserve actual continuations', () => {
  const options={startReplyWith:'<thinking>\nPlanning:',responseFormat:'json'};
  assert.equal(processReply('{"name":"Harbor"}',options).text,'{"name":"Harbor"}');
  assert.equal(processReply('```json\n{"name":"Harbor"}\n```',options).text,'```json\n{"name":"Harbor"}\n```');
  const continued=processReply(' check the setting.</thinking>{"name":"Harbor"}',options);
  assert.equal(continued.text,'{"name":"Harbor"}');assert.match(continued.reasoning,/Planning: check/);
  assert.equal(processReply('"Harbor"}',{startReplyWith:'{"name":',responseFormat:'json'}).text,'{"name":"Harbor"}');
  assert.equal(processReply('world',{startReplyWith:'Hello ',showReplyPrefix:false}).text,'world');
  assert.equal(processReply('world',{startReplyWith:'Hello ',showReplyPrefix:true}).text,'Hello world');
  assert.equal(processReply('Hello world',{startReplyWith:'Hello ',showReplyPrefix:true}).text,'Hello world');
});

test('Gemini reasoning inclusion, safety and prefill compatibility are independent', async t => {
  const requests=[];
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    requests.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'{"name":"Harbor"}'}]}}]})};
  });
  const opts={apiKey:'test',baseUrl:'https://example.test/v1beta',model:'gemini-3.7-flash',messages:[{role:'user',content:'Generate a world'},{role:'assistant',content:'<thinking>'}],startReplyWith:'<thinking>',responseFormat:'json',thinkingLevel:'high',useSpaceBypass:false,includeReasoning:false};
  const result=await callGemini(opts);
  assert.equal(result.text,'{"name":"Harbor"}');
  assert.ok(requests[0].safetySettings.every(s=>s.threshold==='OFF'));
  assert.deepEqual(requests[0].generationConfig.thinkingConfig,{includeThoughts:false,thinkingLevel:'high'});
  assert.equal(requests[0].generationConfig.responseMimeType,undefined);
  assert.equal(requests[0].contents.at(-1).role,'user');
  await callGemini({...opts,includeReasoning:true,thinkingLevel:'none',safetyThreshold:'BLOCK_NONE',startReplyWith:undefined});
  assert.deepEqual(requests[1].generationConfig.thinkingConfig,{includeThoughts:true});
  assert.ok(requests[1].safetySettings.every(s=>s.threshold==='BLOCK_NONE'));
  assert.equal(requests[1].generationConfig.responseMimeType,'application/json');
});

test('native authentication and network error diagnostics identify the real failure', async t => {
  const profile={name:'native',provider:'google',baseUrl:'',apiKey:'secret',auth:'auto',modelsPath:'/models'};
  assert.equal(connectionHeaders(profile)['x-goog-api-key'],'secret');
  assert.equal(connectionHeaders({...profile,provider:'anthropic'})['x-api-key'],'secret');
  t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('fetch failed',{cause:{code:'EACCES'}})});
  await assert.rejects(providerFetch('https://proxy.example/models',{},'secret'),/EACCES.*blocked/);
});

test('per-model connections use separate credentials; Gemini prefill is a final model message', async t => {
  const directory=mkdtempSync(join(tmpdir(),'kuro-prefill-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const config={api:{baseUrl:'https://old.example',key:'unused',endpoints:{}},connections:{
    a:{name:'A',provider:'google',baseUrl:'',apiKey:'google-secret',auth:'auto',modelsPath:'/models'},
    b:{name:'B',provider:'openai',baseUrl:'https://other.example/v1',apiKey:'other-secret',auth:'bearer',modelsPath:'/models'}},
    models:{a:{connection:'a',endpoint:'google',modelId:'gemini-test'},b:{connection:'b',endpoint:'openai',modelId:'other-model'}},toolModels:{},pipelines:{}};
  const path=join(directory,'config.json');writeFileSync(path,JSON.stringify(config));
  const requests=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push({url,options,body:options.body?JSON.parse(options.body):null});
    return {ok:true,json:async()=>url.endsWith('/models')?{models:[{name:'models/gemini-test',displayName:'Gemini'}]}:
      url.includes('generateContent')?{candidates:[{content:{parts:[{text:'brief</thinking>Scene reply'}]}}]}:{choices:[{message:{content:'Other reply'}}]}};
  });
  const caller=new ModelCaller(config,path);
  const response=await caller.call('a',[{role:'user',content:'Hello'}],{startReplyWith:'<thinking>',useSpaceBypass:false,thinkingLevel:'none'});
  assert.equal(requests[0].options.headers['x-goog-api-key'],'google-secret');
  assert.deepEqual(requests[0].body.contents.at(-1),{role:'model',parts:[{text:'<thinking>'}]});
  assert.equal(response.content,'Scene reply');
  await caller.call('b',[{role:'user',content:'Hello'}]);
  assert.equal(requests[1].options.headers.Authorization,'Bearer other-secret');
  assert.equal(requests[1].body.model,'other-model');
  assert.deepEqual((await caller.discover('a')).models,[{id:'gemini-test',name:'Gemini'}]);
});
