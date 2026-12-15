# KuroEngine

Standalone RP prototype with persistent sessions and separate model passes for narration, framework updates, and review.

## Run

Requires Node.js 22+ and npm. From the project directory:

```sh
npm install
npm start
```

Open http://localhost:3828. The server binds to loopback only. Set `KURO_PORT` to use another port.
Use only one process per database file; sql.js keeps the database in process memory.

Settings manages connection profiles, native/custom endpoints, authentication, API keys, model discovery and tool/model assignments.
Each model selects its own connection profile and provider model ID. Fetch Models reads the selected profile's model-list endpoint;
models can also be added manually. Native endpoints are supplied for Gemini, Anthropic and OpenAI-compatible requests.
Existing shared API settings are interpreted as legacy profiles without overwriting the original configuration until a profile is saved.
Keys can be literal strings or `env:VARIABLE_NAME`; environment references resolve on each call.
Never publish the configuration with credentials or the database containing private RP history.

## Current Workflow

1. New World collects the premise, Create/Recreate mode, player identity and scenario parameters before generation.
2. Five calls establish the world, NPCs, player sheet, locations, and explicit opening scene. The opening scene resolves the encounter and participants from the scenario, not location array order.
3. A turn retrieves context, generates narrative, refreshes context for arrivals, proposes framework changes, reconciles equipment, and asks a review model to check consistency against before/after state.
4. Location changes or a model-detected scene ending trigger a summary. End Scene also allows explicit consolidation.
5. All resulting state, the turn and its summary commit together. A rejected or failed pass leaves the saved session unchanged.

The original preset files remain editable. Engine presets are created only when missing.
`initialize-scene` defaults to the location generator's model; `initialize-player` to the character generator's model.
`update-framework`, `reconcile-equipment`, `review-turn`, and `summarize-scene` default to `update-world`.
Equipment reconciliation adds one model call per turn and can correct only inventory/wardrobe before review.
It remains model-based, not a guarantee of semantic consistency; rejected or malformed results cannot commit.
Use Presets to edit prompts, toggle sections, reorder them, and set model parameters.
Each preset has a Start Reply With field, sent as a final assistant/model message with macro substitution.
The returned continuation is joined with the prefix before thinking-tag extraction. Provider/model support for prefills varies;
the separate Gemini thinking-level option controls its native generation configuration.
This follows the message-prefill concept used by [SillyTavern](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/openai.js).

Systems displays character stats/state, directional relationships and event/route thresholds, with manual editing controls.
The player character's name is edited there or chosen during world creation; `{{user}}` always reads that record.
Variables displays available prompt macros and their current resolved session values.

## Context

Recent chat, scene summaries, World Info and framework state remain separate sources.
The current preset's `{{database}}` receives assembled world/character/state/memory data;
`{{chatHistory}}` receives recent exchanges and the current action. Individual sections can use
`{{worldInfo}}`, `{{summary}}`, `{{framework}}`, `{{characters}}`, `{{userAction}}`, `{{user}}`,
`{{char}}`, `{{persona}}`, and `{{scenario}}` instead of the combined database variable.
Avoid inserting both the combined block and all of its component blocks unless duplication is intended.

Retrieval currently uses scene presence, mentioned names, keywords, location and recency.
Character matching ignores common name words and ambiguous partial names, supports explicit aliases,
and retrieves occupants of explicitly named destination locations. Aliases are editable in the character editor.
The updater receives freshly retrieved sheets for characters introduced by the narrative.
Summaries receive before/after scenes and per-turn transitions. Their retrieval indexes retain all
tracked involved characters and locations, even if the summary model omits an opponent's ID.
Existing saved turns and memories are not rewritten by these changes.
It keeps the latest summary and latest exchange, and never silently discards unsummarized turns.
Context Settings controls consolidation frequency and retrieval limits. The prompt character cap fails explicitly
instead of silently truncating data; it is not a tokenizer-based model context budget.
Inspect Context displays the selected sources and assembled narrative messages without calling a provider.
The entire transcript remains stored even after consolidation.

Session documents store world, player, character and framework state. Turns and scene memories use separate SQLite tables.
Full character records survive scene departures. World Info can be edited per session through the UI.
The framework supports numeric stats, flexible character state, directional relationship axes, and threshold-based events/routes.
Eligible events inform subsequent narration; crossing a threshold during a turn can affect the next turn.

## Provider Requests

Google endpoints use native `models/{model}:generateContent` requests, Anthropic uses native `/v1/messages`,
and OpenAI-compatible endpoints use `/chat/completions`. Endpoint values are prefixes, for example `/anthropic`
or `/anthropic/v1`, rather than complete request paths. Requests have a two-minute timeout.

Reference formats: [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create),
[Gemini Generate Content](https://ai.google.dev/api/generate-content).
Proxy compatibility must still be checked against the actual proxy; automated tests use mocks.

## Validation

```sh
npm test
npx playwright install chromium
node tests/browser.mjs
```

Tests use temporary databases and a local mock provider, without real credentials or paid requests.
Browser checks save screenshots in `artifacts/`.
For isolated instances, `KURO_CONFIG_PATH`, `KURO_DB_PATH`, and `KURO_PRESETS_DIR` override storage paths.

## Chat Formatting

Chat rendering uses Marked and DOMPurify, served locally. Markdown, tables, code,
links, basic HTML, legacy `<font color>` and inline text/color styles are supported.
Preset-style `####Name:` lines render as dialogue labels. Scripts, forms, embedded
media, external resource loading, arbitrary classes/IDs and layout-changing CSS
are stripped. Code blocks remain literal. Stored messages and model prompts are
not modified. Run `node tests/narrative.mjs` for rendering/security browser checks.

## Character Sheets

Events and routes support pending, active, completed and cancelled states. Active
events remain in context even when their starting thresholds no longer hold;
only pending events are listed as eligible to start. Status changes preserve IDs.

Relationships can target lightweight referenced entities, such as deities or people
without NPC sheets. Startup retains undefined relationship targets in the session's
reference directory, without inventing biographies, stats, locations or reciprocal
feelings. The sheet labels these as referenced entities. Later framework updates
must explicitly declare new references; only full characters can appear in scenes
or receive character-stat updates. Automatic promotion into a full NPC is not yet implemented.

Character buttons open structured sheets for the player and NPCs: paired resource
bars, numeric attributes, abilities, conditions, inventory, relationships and clothing.
Generated single-number relationships are retained separately as untyped scores,
not converted into friendship/romance axes or used for event thresholds.
Items and garments have editable records. Clothing tracks body slots, layers,
material, color, fit, coverage, fastening, alterations, damage, durability,
cleanliness, wetness, storage status, protection and special properties.
Protection and item effects are descriptive; no automatic combat bonuses are applied.

New sessions run `initialize-player` after NPC generation, using the player description
and world. Its preset and model assignment are editable. Existing saves are not
automatically regenerated: open the player's Overview and select Initialize player
sheet to fill missing data using a model call. Existing tracked stats and nonempty
collections are preserved. Legacy NPC clothing notes remain visible under Clothing;
they are not guessed into structured garments. New garments can be added manually
or recorded by subsequent framework updates.

Framework updates use absolute stats and optional full replacement collections for
wardrobe, inventory, abilities and conditions. Omitted collections stay unchanged.
Validation and review occur before the turn and updated sheet are committed together.

## Boundaries

Preset generation controls separate Start reply with, Show reply prefix, Include
Gemini reasoning, thinking effort, and Gemini safety thresholds (default `OFF`).
Reasoning inclusion controls `includeThoughts`, not whether the model thinks.
The Console's Show reasoning toggle only hides the extracted reasoning section;
raw responses and exports remain intact. Non-JSON prefills disable forced JSON
mode, but framework steps still require valid JSON after reasoning extraction.

The Console tab records generation steps, requests, raw responses, returned reasoning,
parsed output and errors, grouped by request ID. Reasoning is shown only when the
provider returns it. Logs persist in `data/diagnostics.json` by default (beside the
database), or at `KURO_DIAGNOSTICS_PATH`. Retention is limited to 100 steps and
approximately 10 MB; individual text fields are capped at 500,000 characters.
Credentials are redacted, but logs contain private RP text. Export and Clear logs
are available in the Console. Recording begins with this version; prior failures
cannot be recovered. This records the web app's generation calls, not MCP calls.

This is the first persistence/context milestone, not the complete simulation system.
Recreate currently relies on the model's knowledge and supplied premise; it does not verify external canon sources.
World setup is a confirmation form, not yet Celine's interactive clarification conversation.
Retrieval is deterministic, not semantic search or an agent requesting additional records.
Review is fallible; deterministic checks additionally reject invalid schemas, unknown references and duplicate updates.
There is no automatic repair loop, streaming, turn regeneration/branching, off-screen simulation, or card V2 import yet.
Prompt sections support ordering and macros; ST insertion depth and full preset/card compatibility are not implemented.
The original MCP interface and legacy pipeline endpoints remain experimental and do not use the new session engine.
Existing prototype world rows are not migrated into sessions. New sessions use their own tables.
