# Development Handoff

Updated: 2026-09-19. User finished for the day after the event-kind fix.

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
