# Development Handoff

Updated: 2026-12-18. Latest commit: `75897aa` + this handoff in `F:\kuro-engine` (pushed to public GitHub `https://github.com/shiroemily/kuro-engine`, 43/43 passing tests, live server running on `http://127.0.0.1:3828`).

## Completed in 2026-12-18 Session

### 1. Exact SillyTavern Gemini `kuro_prefill` Wire Parity & Zero Hidden Prompt Injections
- **No `systemInstruction` sent to Gemini** (`src/models/gemini-provider.ts`): `convertToGeminiFormat()` now folds all `system`-role messages into `contents` as `role: 'user'` (matching ST `useSystemPrompt=false`), avoiding Google's `systemInstruction` crackdowns. Verified live on both `generate-reply` and `update-framework` (`thoughtsTokenCount` absent, 232-char normal signatures).
- **Removed hidden runtime prompt injections** (`src/http-server.ts`): removed all 5 legacy runtime `messages.push(...)` injections (`sheetContract`, `generate-locations`, `review-turn`, `summarize-scene`, `generate-characters`), moving `review-turn`'s `beforeState` audit into its own default preset card in `src/engine/prompts.ts`. 100% of sent prompts now come transparently from the visible preset cards.
- **Exact ST wire format** (`src/models/gemini-provider.ts`, `src/models/prefill.ts`, `public/connections.js`, `src/http-server.ts`):
  - `mergePreFunctionAssistant` defaults to `true` (ONE `role: 'model'` turn with `[text, functionCall+thoughtSignature]`, followed by `role: 'user'` `functionResponse`).
  - `tools[0].function_declarations` (snake_case) + `toolConfig: { functionCallingConfig: { mode: 'AUTO' } }`.
  - Added `HARM_CATEGORY_JAILBREAK` (`OFF`) to `GEMINI_SAFETY` and `candidateCount: 1` to `generationConfig`.
  - Macro substitution (`{{user}}`, etc.) applied to `preFunctionMessage`.
  - `thinkingConfig` completely omitted when `thinkingLevel === 'none'` and `includeReasoning === false`.

### 2. Per-Preset Streaming, Provider-Aware Presets & Full Diagnostics Capture
- **Provider-aware Preset Editor** (`public/connections.js`, `public/index.html`): adapts dynamically to the assigned model's provider (`google`, `anthropic`, `openai-responses`, `openai`), hides unsupported controls (`Top K`, Gemini/Claude/Responses settings), and adds an inline Model selector + provider badge at the top of the preset settings panel. Fixed left-sidebar preset subtitle not updating after temperature/prompt edits (`syncPresetSidebarItem`).
- **Per-preset Streaming switch** (`src/presets/index.ts`, `src/models/caller.ts`, `src/http-server.ts`, `public/connections.js`, `public/session.js`): `stream` dropdown (`Inherit global` / `Enabled SSE` / `Disabled`), routing all Gemini stages (including `bootstrap-world`, `generate-opening`, `update-framework`) through `:streamGenerateContent?alt=sse` when enabled.
- **Diagnostics & error hardening** (`src/models/connections.ts`, `src/models/gemini-provider.ts`, `src/http-server.ts`, `public/session.js`):
  - Raised client fetch/stream timeouts from 120s to 300s (5 minutes).
  - `providerFetch()` logs full HTTP status/headers/body (redacted) and network error causes into Diagnostics.
  - `callGeminiStream()` catches mid-stream socket drops (`terminated`) with full cause + partial char/token stats, logs raw `usageMetadata`, `thoughtSignatureLength`, `thoughtSignatureOversized`, `promptFeedback.blockReason`, and `finishReason`.
  - Surfaces `thoughtSignature > 1000` and `thoughtsTokenCount > 0` (under `kuro_prefill`) warnings directly on the main chat screen as an amber warning banner with a `View Console` button.
- **Schema & special-space hardening** (`src/engine/schema.ts`, `src/http-server.ts`):
  - Always decode `U+3164` Hangul Filler back to regular spaces on all replies/reasoning/chunks before JSON parsing.
  - Expanded `GeneratedEvent` kind aliases (`arc`, `combat`, `quest`, `plot`, `story`, `encounter`, `scene`, `milestone`, `crisis`, `romance`, `relationship` -> canonical `event` + preserved `category`).
  - Fixed `assertReferences()` event condition validation to accept `player` and declared `references` via `actor(...)` and include offending IDs in errors.

### 3. Desktop UI Polish, Phone / Android Termux UI & Installable PWA
- **Desktop UI polish** (`public/session.js`, `public/character-sheet.js`, `public/session.css`, `public/index.html`):
  - Decluttered Player Status HUD & Character Sheet Overview: core vitals (`Health`, `Mana`, `Stamina`) always, secondary bars (`Fatigue`, `Pain`) only when `> 0`, sexual bars (`Arousal`, `Lust`, `Corruption`, `Inhibition`) only when `inSexualScene === true`; filtered `knowledge`/`intentions`/arrays out of the left HUD.
  - H-State tab now opens read-only by default (consistent 2x2 sexual vitals grid, custom dark `<progress>` tracks across all bars) with an explicit `Edit H-State` toggle; removed raw `hState` dump from `Overview -> State`.
  - Replaced tall vertical Relationships lists with a compact 8-axis Matrix table showing both outgoing (`View of Others`) and incoming (`How Others View <Actor>`) relationships so `{{user}}`'s Relationships tab displays all NPC attitudes toward the player.
  - Fixed right-sidebar `#scene-info` font size (12px card), removed redundant `New Game` button under Quick, added `World Knowledge` modal (Setting, Lore, Rules, Locations, Off-Scene References), fixed Console tab scrolling, and closed Simulation Setup / Regenerate modals immediately on submit.
  - Disabled Enter-to-send on `#msg-input` (Enter inserts newline; only `Act` sends) and made `#celine-verify-box` independently scrollable (`max-height: 45vh`).
- **Phone / Termux UI & Installable PWA** (`public/index.html`, `public/session.css`, `public/session.js`, `public/systems.js`, `public/diagnostics.js`, `public/manifest.webmanifest`, `public/sw.js`, `public/icon-192.png`, `public/icon-512.png`, `src/config/loader.ts`, `start.sh`):
  - Responsive `<=768px` layout: single slim 44px icon-only top bar with left (`👤▸`) and right (`◂☰`) slide-over sidebar drawers, arrow hide buttons, backdrop/Escape auto-close, full `100dvh` chat viewport, 16px mobile composer input.
  - Auto-bootstraps starter `config/kuro-engine.json` on fresh clone; `start.sh` auto-rebuilds when `src/*.ts` changes and supports `termux-open-url`.
  - Full Android/Chrome PWA (`manifest.webmanifest`, 192/512 PNG icons, passthrough `sw.js`).

## Next Session Notes
- Continue live testing on Android Termux PWA + desktop; gather feedback on mobile drawer ergonomics, lorebook / World Info authoring (planned next), and any further Stage 2 `update-framework` schema edge cases.

---

## Completed in 2026-12-17 Session

### 1. Preset Editor & Full Gemini `kuro_prefill` Parity
- **Generation params**: Added `Top P` (0-1) and `Top K` (1-1000) controls in Preset Editor header + `savePreset` Zod validation.
- **Full Gemini `kuro_prefill` parity** (`src/models/prefill.ts`, `src/models/gemini-provider.ts`, `public/connections.js`):
  - Pre-function message toggle (`usePreFunctionMessage`), role selector (`assistant` / `user` / `system`), and `mergePreFunctionAssistant` toggle.
  - Exact SillyTavern wire format (`functionCall.args: { mode: 'assistant_prefill', pre_function_message?: true }`, `functionResponse.response: { name, content }`, ST's full default Gemini tool description).
  - Exact Tink protobuf builder (5-byte `AWkUfR` header + `0x0a` inner tag + variable length 141..156), pool parser supporting `#`/`//` comments & `"1st reply ..."` prefixes, and `autoHarvestToPool`.
  - **Shared Global Gemini Prefill Defaults** in Settings (`config.geminiPrefillDefaults`) inherited by all Gemini presets unless a preset switches to `Custom override`.
- **Preset Editor UX** (`public/index.html`, `public/connections.js`):
  - Organized Presets sidebar into pipeline-ordered groups (`Core Turn Pipeline`, `Startup (2-Call)`, `Optional Audit Stages`, collapsible `Legacy (5-Call / Old)`).
  - Single `+ Add Prompt` button in the Prompts toolbar, handle-only (`⋮⋮`) drag-and-drop prompt reordering, explicit per-card `Save` button (with live header name/role sync), explicit `Save Preset` & `Save Prefill Settings` buttons with inline status feedback.

### 2. Clean Separated Context Macros, XML Infoblocks, ST Chat History & Local Tokenizers
- **Separated formatted macros** (`src/engine/formatters.ts`, `src/engine/context.ts`, persisted overrides in `data/variable-formats.json`):
  - `{{userStats}}`/`{{userstats}}` (`<user_stats>` + `<user_horny>`), `{{charState}}`/`{{charstate}}` (in-scene NPCs ONLY: full live state/H/wardrobe/inventory), `{{charStats}}`/`{{charstats}}` (all NPCs: compact location/vitals/conditions without off-scene gear/H bloat), `{{userRelationships}}`, `{{charRelationships}}`, `{{currentRelationships}}` (`<vn_stats>` only, no mashed stats), `{{charProfiles}}`, `{{npcDirectory}}` (`<npcs>`), `{{scene}}`, `{{locations}}` (`<locations>`), `{{references}}` (`<references>`), `{{worldState}}`, `{{worldInfo}}`, `{{summary}}`, `{{events}}`, `{{directorNotes}}`.
  - Editable XML tag, prefix, suffix, and format mode (`XML Infoblocks` / `Compact Text` / `Raw JSON`) in the `Variables` tab, with realistic Sample Preview when no session is active, plus hover tooltips on every variable badge in the Preset Editor.
- **ST-style `{{chatHistory}}` expansion + prompt-only user space replacement** (`src/presets/index.ts`, `src/http-server.ts`):
  - Case-insensitive `{{chatHistory}}` / `<chat>{{chatHistory}}</chat>` expands into real alternating turns (`assistant` opening -> `user` -> `assistant` -> ... -> `user`) in `messages` mode.
  - Added `replaceUserSpaces` + `userSpaceChar` (default `ㅤ` U+3164, prompt-only on user turns, auto-decoded in replies).
- **Ages-rule decoder** (`src/models/reply.ts`): `decodeAgeMask()` automatically decodes `¥\d+¥ ([circled/dingbat digits])` (e.g. `¥22¥ (❶❼)` -> `17`) across streamed and non-streamed replies, reasoning, and JSON outputs.
- **Local offline tokenizers** (`src/models/tokenizer.ts`, `tokenizers/gemma.model`, `tokenizers/claude.json`):
  - Real Gemma SentencePiece (Gemini), Claude WebTokenizer, and GPT `o200k_base`/`cl100k_base`.
  - `Preview Assembled Prompt`, main-screen `Inspect context`, and `Context Settings` now show live token totals vs model context limit, progress bar, tokenizer switcher, and per-section token breakdown.

### 3. Main Screen HUD, Modals & Character Sheet Polish
- Replaced unnecessary left-sidebar World description with compact **Player Status HUD** (vital bars, physical/mental state, conditions, sexual scene badge, Sheet shortcut) and replaced full Locations list with **Current Location & Time** card (+ collapsible `All locations`).
- Made `In sexual scene` read-only in Character Sheet H-State tab (`managed by engine`).
- Added sticky top-right `×` close button + backdrop click + `Escape` key closing on every modal.

### 4. Redesigned 2-Call Startup, Unified 2-Call Turn Pipeline & Live SSE Streaming
- **Unified 2-Call Turn Pipeline** (`src/engine/engine.ts`, `src/engine/schema.ts`, `src/http-server.ts`):
  - Stage 1 (`generate-reply`) can emit optional hidden `<proposed_changes>...</proposed_changes>` (stripped from display, forwarded to Stage 2 as `{{proposedChanges}}`).
  - Stage 2 (`update-framework`) verifies changes, supports organic mid-RP `newCharacters[]` and `newLocations[]`, updates stats/H-state/wardrobe/inventory/relationships/events/scene, and writes hidden `directorNotes` (`{{directorNotes}}` for next turn).
  - Separate `reconcile-equipment` (default OFF) and `review-turn` (`off` / `warn` / `strict`, default `off`) are now configurable in **Settings -> Pipeline & Streaming**.
- **Live SSE Streaming** (`src/models/gemini-provider.ts` `callGeminiStream`, `src/models/caller.ts` `callStream`, `POST /api/sessions/:id/turns/stream`, `public/session.js`):
  - Streams prose live while intercepting `<thinking>...</thinking>` and native Gemini thoughts into a collapsible `Reasoning (live...)` drawer and hiding `<proposed_changes>` live.
  - Preserves the narrative reply if Stage 2 fails, offering a 1-click **Retry State Update** button (`POST /api/sessions/:id/turns/:seq/retry-state`).
- **2-Call Startup + Preset-First Technical Presets** (`src/engine/prompts.ts`, `data/presets/`):
  - `bootstrap-world` (world + locations + characters + player in one coherent JSON pass) -> `generate-opening` (opening prose in main RP voice + hidden `<opening_scene>` JSON).
  - Upgraded all technical presets (`bootstrap-world`, `generate-opening`, `update-framework`, `celine-verify`, etc.) with structured `<reasoning_checklist>` cards and Storyteller 2.0 / KuroEmily 5.31 / ДестРПГ 2.6 mechanics. `data/presets/generate-reply.json` was preserved untouched for Kuro's own editing.

## Next Session Notes
- Test a full live 2-call startup (`Verify with Celine` -> `bootstrap-world` -> `generate-opening`) and a live SSE streaming turn with Kuro's custom `generate-reply.json` preset.
- Verify `{{directorNotes}}` and `<proposed_changes>` flow end-to-end on real turns, and tune `bootstrap-world` / `generate-opening` / `update-framework` checklists based on real output.

---

## Completed in 2026-12-15 Session

### 1. Launchers & Git Baseline
- Initialized git repo in `F:\kuro-engine` with `.gitignore` excluding `data/`, `config/kuro-engine.json`, `dist/`, `node_modules/`, `artifacts/`, `diagnostics/`.
- Added `start.bat` (Windows, uses `http://127.0.0.1:3828` with clean `timeout /t 2 /nobreak >nul && start http://127.0.0.1:%PORT_NUM%`, fixed broken `\"` UNC path bug) and `start.sh` (Linux/macOS, LF, chmod +x).

### 2. Gemini Tool-Call Prefill (`kuro_prefill`), Thought Signatures & Thinking Control
- `src/models/prefill.ts` & `src/models/gemini-provider.ts`:
  - Synthetic `kuro_prefill` `functionCall` + `thoughtSignature` + `functionResponse` with customizable `toolName` and `toolDescription` in `tools[]`.
  - Modes: `auto`, `custom` (pool with cryptographic non-repeating rotation), `real_or_protobuf`, `protobuf` (Tink builder), `skip_validator`, `context_engineering`.
  - Persistent signature cache (`data/thought-signatures.json`) + **>1000-char auto-harvest guard** (refuses to save oversized traces and emits warning that CoT didn't apply / hidden `thoughts_tokens`).
  - Added `thinkingLevel: 'off'` (`thinkingBudget: 0, includeThoughts: false`) and `'minimal'` alongside `none` (provider default), `low`, `medium`, `high` so Gemini thinking can be controlled explicitly even when `includeReasoning` is off.
  - Added `/api/signatures` (`GET`/`DELETE`), `/api/signatures/fetch` (`POST`), `/api/signatures/protobuf` (`POST`).
  - UI controls in `public/connections.js` (`renderPresetEditor`).

### 3. OpenAI Responses API & Claude Extended Thinking
- `src/models/connections.ts`, `src/models/caller.ts`, `public/connections.js`:
  - Added `openai-responses` provider (`/responses`) with `instructions`, `input_text`/`output_text`, `reasoning.effort` + summary extraction, omitting `temperature`/`top_p` on reasoning models (`gpt-5`, `gpt-6`, `o1`, `o3`, `o4`).
  - Upgraded native `anthropic` (`/v1/messages`) with adjacent same-role message merging and extended thinking budgets (`low`=1024, `medium`=4096, `high`=10000).

### 4. KuroEmily 5.31 + Lilith's Throne H-Systems & Stat-Update Hardening
- `src/engine/schema.ts` & `src/engine/engine.ts`:
  - Added `GeneratedStats` normalizer (accepts explicit numeric strings like `"85"` -> `85`, rejects prose/booleans/blanks) on `GeneratedCharacter` and `FrameworkUpdate` so quoted numbers never fail a turn.
  - Deep-merged `character.state.hState` (`orgasm`, `cycle`, `sexBody`, etc.) in `applyUpdate()` so partial updates never wipe out existing H-state fields.
- `src/engine/prompts.ts` & `public/character-sheet.js`:
  - Extended `sheetContract` with LT & 5.31 resource pairs (`arousal`, `fatigue`, `pain`, `lust`, `corruption`, `inhibition`, `hunger`, `thirst`, `cleanliness`, `bladder`) + metric `character.state.hState`.
  - Added dedicated `H-State` tab in Character Sheet modal (+ Record Climax, cycle/pregnancy, sex body, cm insertions, ml fluids) and colored vital bars in `public/session.css`.

### 5. Celine Simulation Engine Card, Verification Step & Saved Personas
- `src/engine/prompts.ts` & `src/presets/index.ts`:
  - Added Kuro's verbatim `CELINE_ENGINE_CARD` to `generate-world`, `generate-characters` (replaced DnD stats with LT + 5.31 stats & `wardrobe`), and new `celine-verify` pre-launch verification tool.
- `src/http-server.ts`, `public/session.js`, `public/connections.js`:
  - Added Personas CRUD (`/api/personas`, persisted in `data/personas.json`) + Persona manager in Settings + Persona dropdown & one-click `Save Persona` in New Roleplay modal.
  - Added `POST /api/sessions/verify` + **`Verify with Celine`** button in New Roleplay modal + Player Agency mode selector (`Independent World / No Agency` vs `Full Player Agency`).
  - Fixed `Select session` blank option to cleanly return to the Title Screen (`showTitleScreen()`) and added permanent `+ New Roleplay` and `Title` buttons at top of `.game-right`.

### 6. Live Stage Progress Bar & Switchable Themes
- `public/session.js`: live stage banner above composer while `busy` (polls `/api/diagnostics`, shows active stage/model/elapsed seconds + clickable `View Console` button).
- `public/session.css` & `public/connections.js`: default `SillyTavern Neutral` theme + live 4-theme switcher (`SillyTavern Neutral`, `Obsidian Crimson`, `Lilith Nocturne`, `Ginny Terminal`) + Prose Font Size slider (12-20px) in Settings.

## Next Session Notes
- Existing user presets already saved in `data/presets/*.json` are preserved untouched by design — if Kuro wants the new `celine-card` / LT stats defaults on `generate-world` or `generate-characters` to apply to her existing `data/presets/`, she can either edit them in the Presets tab or delete/reset those specific JSON files in `data/presets/` to regenerate from the updated defaults.
- Verify `start.bat` launch on Windows desktop and test a live Celine verification + turn run!

---

## Earlier History (2026-09-19)

## Project Direction

Standalone agentic roleplay application, inspired by SillyTavern rather than an ST extension. Preserve ST-style macros and character/world authoring compatibility where useful. Main priorities: reliable retrieval, individual character state, player stats, detailed clothing/equipment, event and relationship systems, and multiple model stages per turn.

Pipeline: retrieve context -> narrative -> framework update -> equipment reconciliation -> review -> conditional summary -> atomic commit. Startup generates world, NPCs, player, locations, then explicitly resolves the opening scene. User configures native or proxy endpoints and model assignments. Do not overwrite user presets, keys, model configuration, or saved story state.

## Current Runtime

- Workspace: `F:\kuro-engine`, PowerShell on Windows.
- Local server: `http://localhost:3828`, last started as hidden Node process PID 17432. Verify PID before stopping; it may change.
- Entry point: `dist/http-server.js`; build with `npm run build`.
- Logs: `artifacts/server.log`, `artifacts/server-error.log`.
- Persistent storage: `data/kuro-engine.db`; diagnostics: `data/diagnostics.json`.
- Read console traces directly through GET `/api/diagnostics` and `/api/diagnostics/:id`. User does not need to export logs. Prefer these endpoints over printing the large diagnostics file. Traces may contain private RP text; avoid dumping whole prompts or credentials into responses.
- Server was restarted after the last fix; health endpoint returned `ok`. Left running for the user. No active model calls at restart.
- Before restarting, check diagnostics for running entries and verify listener with netstat. Server needs approved unsandboxed launch for proxy network access. Launch hidden with Start-Process; do not run two live servers against the same database.

## Completed This Session

### State-Aware Chat History

- `src/db/database.ts`: SQLite checkpoints table keyed by session, sequence, and before/after phase.
- `src/engine/store.ts`: full session plus memory snapshots, checkpoint availability, transactional timeline replacement and fork copying.
- `src/engine/engine.ts`: reusable in-memory turn generation; `historyAction` supports fork, delete-user, delete-reply, regenerate. Uses per-session lock and revision checks. Regeneration only replaces the original timeline after the entire pipeline succeeds.
- `src/engine/schema.ts`: persisted `pendingAction`. Deleting a model reply restores pre-turn state and returns its user action to the composer, including after reload.
- `src/http-server.ts`: POST `/api/sessions/:id/history` accepts revision, sequence, operation, optional phase/name/userAction. GET session includes checkpoint availability.
- `public/session.js`: per-message fork, reroll/edit-and-reroll, and delete controls; confirmation dialogs; unavailable historical controls disabled. Uses full session reload after timeline operations.
- Fork before a user action or after a reply creates a separate saved session. Source remains unchanged.
- Deleting or regenerating a historical turn discards its later timeline. Fork first to retain another outcome.
- Stats, relationships, clothing, inventory, world info, scene, events, summaries, and summary position restore together. Settings are part of snapshots too; model configuration remains global.
- Initial opening can be forked but cannot be deleted/regenerated because no pre-opening snapshot exists.
- Legacy chats seed only their current checkpoint. Earlier values cannot be accurately reconstructed from old update records; do not claim retroactive rollback support or fabricate historical values.
- Manual state edits refresh the latest after-checkpoint. New turns preserve exact before-state.

### Latest Event Error

- User's latest failed turn was session `a0950929-40eb-4a6c-88c0-9a75f8e4c596`.
- Request error trace: `bb98a2df-bef2-4b05-b563-66f68640768b`.
- Updater trace: `521efc31-6744-40aa-bb74-5cf106b5173f`.
- Cause: model emitted `events[0].kind = "combat"` for `event-alley-standoff`. Canonical engine types are only event and route. Status active was valid.
- `Event` now has optional descriptive `category`; `GeneratedEvent` accepts the specific combat alias and converts it to kind event/category combat at the model boundary. Canonical saved/API Event validation remains strict. Unknown kinds/statuses still reject.
- `FrameworkUpdate.events` uses GeneratedEvent. `sheetContract` in `src/engine/prompts.ts` clarifies event kind, category, and status. This contract is appended at runtime, including to existing user presets.
- `public/systems.js`: event editor includes Category field and preserves it on save.
- Exact logged output was parsed and applied against the live session IN MEMORY ONLY successfully (four events). No replay, paid model calls, or state modifications were performed. User was told to retry the failed action.

## Verification

Latest `npm test`: 36 passing tests (build plus tests/*.test.mjs).

- `tests/engine.test.mjs`: checkpoint restoration, persistence, branch isolation, reroll without double deltas/future memories, failure rollback, stale revision, legacy limitations/manual edits, and combat event normalization with strict invalid-kind/status rejection.
- `tests/http.test.mjs`: fork, regeneration, reply deletion, and opening rejection in addition to existing workflow tests.
- `node tests/history.mjs`: desktop/mobile browser fork, edit/reroll, reply deletion, pending action reload, action deletion, source isolation, and dimensions/overflow. Passed after history changes.
- `node tests/browser.mjs`: existing full UI workflow passed again after the event fix.
- `node tests/narrative.mjs`: Markdown/HTML formatting and sanitization tests passed after history changes (unchanged by event fix).
- History screenshots: `artifacts/history-desktop.png`, `history-mobile.png`, `history-dialog-mobile.png`.
- Tests use temporary DBs and a mock provider, not user model endpoints.

## Existing Architecture / Cautions

- sql.js DB transaction wrapper persists atomically and restores in-memory DB on failure; nested transactions unsupported.
- Update-framework patches stats/state, replaces explicitly supplied collections, applies bounded relationship deltas, and upserts events/world info. Strict reference checks protect IDs and scene membership.
- Narrative retrieval includes player, present/mentioned NPCs, destination occupants, relevant memories/lore, and active events. NPC cap fails clearly rather than silently dropping participants.
- Equipment reconciler only corrects inventory/wardrobe for involved characters. Review gets before and resulting state. Summaries track location transitions and all involved entity IDs.
- Markdown/HTML rendering uses marked and DOMPurify with CSS isolation; preserve raw stored text and sanitizer boundaries.
- Diagnostics stage success can mean the provider call/JSON parse succeeded even if later framework schema validation rejects the turn. Inspect the parent request error and raw updater reply together.
- Earlier fixes intentionally did not rewrite existing scenes or memories. Do not repair saved story content speculatively.
- Existing transitive dependency audit findings were previously left unchanged; no dependency upgrades were part of this session.

## Next Session

No further feature was requested before sign-off. Ask what the user wants next or inspect new console errors if reported. The immediate expected user action is retrying the failed RP turn with the event-kind fix loaded. Do not automatically replay paid requests or alter their timeline.
