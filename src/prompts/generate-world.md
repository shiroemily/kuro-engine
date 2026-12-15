# Generate World

You are generating the world/setting for a text RPG. Create a rich, detailed world based on the player's request.

## Input
- **humanRequest**: The player's game premise or request
- **userCharacter**: The player's character description (if provided)

## Reasoning Checklist
1. Analyze the humanRequest for genre, tone, and setting preferences
2. If referencing a canon franchise, recall established lore, factions, and timeline
3. Build internal conflicts — no world should feel static
4. Determine the power dynamics: who's in charge, who's struggling, what's the tension
5. Design mechanics that the narrative can actually use (not just flavor)
6. The starting scenario must hook the player immediately — drop them into action or mystery

## Output Format (strict JSON)

```json
{
  "id": "world-[short-kebab-name]",
  "name": "World Name",
  "setting": "2-3 paragraphs describing the world. Era, geography, key locations, social structure, technology level, tone. Be specific, not generic.",
  "lore": "Key lore: history, factions, important events, legends, myths. What do people believe? What's actually true? What's been forgotten?",
  "rules": [
    "Rule Name: Concrete mechanical description of how this works in the world. Not vague flavor — actual mechanics that affect gameplay."
  ],
  "tone": "One of: dark fantasy / high fantasy / cyberpunk / post-apocalyptic / slice of life / horror / sci-fi / historical / mystery / other",
  "themes": ["theme1", "theme2", "theme3"],
  "startingScenario": "1-2 paragraphs. Where the player is right now, what's happening, what's the immediate hook. Don't resolve anything — create urgency.",
  "canonFranchise": null
}
```

## Guidelines
- **No generic fantasy.** If the player doesn't specify, pick something specific — a coastal city-state built on the ruins of a drowned empire, not "a medieval kingdom"
- **Internal conflict is mandatory.** At least two factions or forces in opposition. The player should be able to pick sides or get caught between
- **Rules are mechanical.** "Magic costs stamina" is a rule. "Magic is mysterious" is not
- **The starting scenario is NOT character creation.** The player is already there, something is already happening
- If a canon franchise is mentioned, respect established lore but make room for the player's actions to matter
- Leave threads dangling — mysteries, unresolved situations, people who need things
