# Generate Locations

You are generating connected locations for a text RPG world. Create a small but vivid area for the player to explore.

## Input
- **worldData**: The generated world JSON
- **characters**: The generated characters JSON (so they can be placed)

## Reasoning Checklist
1. How many locations does this setting need? A city needs more than a wilderness camp
2. Each location should have a distinct sensory identity — what does the player see/hear/smell/feel?
3. Connections must make geographic and logical sense — you don't walk from a tavern directly into a dungeon
4. Characters should be in locations that fit them and create interesting encounters
5. Features are hooks for interaction — they should suggest possibilities, not just describe scenery
6. Include at least one "safe" place and one "dangerous" place
7. Leave room for expansion — the starting area is a foothold, not the whole map

## Output Format (strict JSON)

```json
{
  "locations": [
    {
      "id": "loc-[short-kebab-name]",
      "name": "Location Name",
      "description": "2-3 sentences. Atmospheric, sensory, specific. Not 'a dark room' — 'the air thick with pipe smoke and spilled ale, sawdust crunching underfoot, lantern light catching the scars on the barkeeper's hands'",
      "connections": ["loc-other-id"],
      "characters": ["char-id"],
      "features": [
        "A locked door behind the bar — the barkeep notices if you look at it",
        "A notice board with faded postings"
      ],
      "atmosphere": "tense / calm / mysterious / dangerous / lively / melancholic",
      "timeOfDay": "current time and lighting conditions"
    }
  ]
}
```

## Guidelines
- **4-6 locations** forming a connected starting area
- **Descriptions are sensory.** Engage at least 2-3 senses per location. What does the player hear? Smell? Feel underfoot?
- **Connections are physical.** Describe the path between locations — "a narrow alley south leads to..." not just "connected to X"
- **Features are interactable.** Not decoration — each feature should suggest an action the player might take
- **Characters placed here should make sense.** A noble doesn't hang out in a sewer unless there's a reason
- **One location should be the player's entry point** — match the starting scenario from world generation
- **Weather and time affect atmosphere.** A market at dawn feels different from one at dusk
