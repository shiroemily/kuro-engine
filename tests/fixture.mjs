import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';

export async function startFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'kuro-http-'));
  const calls = [];
  const provider = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'discovered-model'}]}));return;
    }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw); const combined = body.messages.map(m => m.content).join('\n');
    calls.push({ path: req.url, body });
    let output;
    if (combined.includes('Initialize the PLAYER character sheet')) output = { id:'player',name:'Traveler',stats:{health:90,maxHealth:100,mana:30,maxMana:50,stamina:80,maxStamina:80,strength:12},wardrobe:[{id:'coat',name:'Travel coat',slots:['torso','arms'],layer:'outer',material:'Wool',color:'Green'}],abilities:[{id:'sword',name:'Swordsmanship',description:'A practiced blade.'}],inventory:[{id:'blade',name:'Blade',equipped:true}] };
    else if (combined.startsWith('generate-world')) output = { id: 'world', name: 'Harbor', setting: 'A coastal town.', startingScenario: 'Ada waits at the inn.' };
    else if (combined.startsWith('generate-characters')) output = { characters: [{ id: 'ada', name: 'Ada', stats: { fatigue: 0 }, relationships: { player: 'An unfamiliar traveler.' } }] };
    else if (combined.startsWith('generate-locations')) output = { locations: [{ id: 'inn', name: 'Inn', characters: ['ada'], connections: ['square'] }, { id: 'square', name: 'Square', characters: [], connections: ['inn'] }] };
    else if (combined.startsWith('generate-reply')) output = 'Ada agrees to meet at dawn. The traveler walks out to the square.';
    else if (combined.includes('Resolve the OPENING SCENE')) output = {locationId:'inn',characterIds:['ada'],time:'Day 1, noon',weather:'Clear'};
    else if (combined.includes('Reconcile structured equipment')) output = {corrections:[]};
    else if (combined.includes('Update the persistent RP framework')) output = { characters: [{ id: 'ada', stats: { fatigue: 17 }, state: { promise: 'Meet at dawn' } }],
      relationships: [{ from: 'ada', to: 'player', deltas: { closeness: 5 }, reason: 'Promise' }], events: [], worldInfo: [],
      scene: { locationId: 'square', characterIds: [], time: 'Day 1, noon', weather: 'Clear' }, sceneEnded: true };
    else if (combined.includes('Review a proposed RP turn')) output = { accepted: true, issues: [] };
    else if (combined.includes('Summarize the provided RP interaction')) output = { summary: 'Ada agreed to meet the traveler at dawn.', characterIds: ['ada'], locationIds: ['inn'], keywords: ['dawn', 'promise'] };
    else if (combined.trim() === 'Hello') output = 'Hello! Model ping succeeded.';
    else { res.writeHead(400); res.end('Unexpected prompt'); return; }
    if (combined.includes('Initialize the PLAYER character sheet')) output.relationships = { eluna: { devotion: 80, trust: 90 } };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: typeof output === 'string' ? output : JSON.stringify(output) }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  });
  provider.listen(0, '127.0.0.1'); await once(provider, 'listening');
  const probe = http.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const configPath = join(directory, 'config.json'), presetDir = join(directory, 'presets'); mkdirSync(presetDir);
  writeFileSync(configPath, JSON.stringify({ api: { baseUrl: `http://127.0.0.1:${provider.address().port}`, key: 'test-only', endpoints: { openai: '/v1' } },
    models: { mock: { endpoint: 'openai', context: 100000, reasoning: false, input: ['text'] } },
    toolModels: { 'generate-reply': 'mock', 'update-world': 'mock' }, pipelines: { startup: ['generate-world','generate-characters','generate-locations'], reply: [] } }));
  for (const tool of ['generate-world','generate-characters','generate-locations','generate-reply']) {
    writeFileSync(join(presetDir, tool+'.json'), JSON.stringify({ id: tool, name: tool, toolName: tool, prompts: [
      { identifier: 'main', name: 'Main', role: 'system', enabled: true, order: 0, content: tool },
      { identifier: 'data', name: 'Context', role: 'user', enabled: true, order: 1, content: '{{humanRequest}} {{worldData}} {{characters}} {{database}} {{chatHistory}}' },
    ], promptOrder: ['main','data'], createdAt: '', updatedAt: '' }));
  }
  const child = spawn(process.execPath, ['dist/http-server.js'], { cwd: resolve('.'), windowsHide: true,
    env: { ...process.env, KURO_PORT: String(port), KURO_CONFIG_PATH: configPath, KURO_DB_PATH: join(directory, 'state.db'), KURO_PRESETS_DIR: presetDir }, stdio: ['ignore','pipe','pipe'] });
  let output = ''; child.stdout.on('data', chunk => output += chunk); child.stderr.on('data', chunk => output += chunk);
  const url = `http://127.0.0.1:${port}`;
  async function stop() {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    await new Promise(resolve => provider.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url+'/api/status')).ok) return { url, calls, stop }; } catch {}
    if (child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await stop(); throw new Error('Test server failed to start: '+output);
}
