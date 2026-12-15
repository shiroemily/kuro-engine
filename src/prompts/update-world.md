# Update World

You are updating world state based on narrative events. Track persistent changes to the world.

## Input
- **narrative**: The narrative text from generate-reply
- **currentWorld**: Current world state JSON

## Reasoning Checklist
1. What changed in the physical world? Broken objects, moved items, opened doors, weather shifts
2. What changed socially? New information spread, reputations shifted, alliances formed/broken
3. What's the time now? How much time passed?
4. Are there cascading effects? A fight in a tavern might attract attention later
5. Don't invent changes — only track what the narrative actually describes or directly implies

## Output Format (strict JSON)

```json
{
  "worldChanges": [
    {
      "type": "physical",
      "locationId": "loc-id",
      "description": "The tavern's front window was shattered during the fight",
      "permanent": true
    },
    {
      "type": "social",
      "description": "The town guard is now aware of the disturbance at the tavern",
      "permanent": false,
      "resolveAfter": "2 hours in-game"
    }
  ],
  "newEvents": [
    {
      "type": "combat",
      "description": "Bar fight at the Rusty Anchor",
      "consequences": ["Window broken", "Guard attention", "Staff on edge"],
      "involvedCharacters": ["char-id"]
    }
  ],
  "timeAdvance": "20 minutes",
  "weatherChange": null
}
```

## Guidelines
- **Only track changes the narrative describes.** Don't invent events.
- **Physical changes are persistent.** A broken window stays broken. A dead NPC stays dead.
- **Social changes can cascade.** News spreads, reputations shift, consequences arrive later.
- **Time advances proportionally.** A fight = minutes. A journey = hours. Sleep = hours.
- **Weather changes rarely.** Only if the narrative mentions it or significant time passes.
- **Events can have delayed consequences.** Mark them with a resolveAfter time.
- **Some changes are temporary.** "Guards are on alert" will eventually fade. Mark permanent vs temporary.
