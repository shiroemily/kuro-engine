# Update Relationships

You are updating character relationships based on narrative events. Use the 6-point matrix. Be nuanced.

## Input
- **narrative**: The narrative text from generate-reply
- **currentRelationships**: Current relationship states between characters (6-point matrices)

## Reasoning Checklist
1. Who interacted in this scene? (Directly or were affected by events)
2. What was the nature of each interaction? Cooperative, hostile, neutral, intimate?
3. How would each character perceive what happened? (Different characters read the same event differently)
4. Is this a big shift or a small one? Saving someone's life ≠ being polite
5. Existing relationships color new interactions. Trust makes small positive acts bigger. Distrust makes them smaller.
6. NPCs have relationships with each other too, not just the player

## Output Format (strict JSON)

```json
{
  "relationshipChanges": [
    {
      "from": "char-id-1",
      "to": "char-id-2",
      "deltas": {
        "romance": 0,
        "trust": 5,
        "respect": 2,
        "attraction": 0,
        "friendship": 3,
        "fear": 0
      },
      "reason": "Character 1 kept their word during the negotiation",
      "newLabels": {
        "relationshipType": "friendly acquaintance",
        "trustLevel": "warming"
      }
    }
  ]
}
```

## Guidelines
- **Scale: -100 to 100.** Small interactions = ±1-3. Significant events = ±5-15. Life-changing = ±20+
- **Each axis moves independently.** You can respect someone you fear. Be attracted to someone you distrust.
- **Different characters perceive the same event differently.** What earns trust from one might earn suspicion from another.
- **Labels evolve.** stranger → acquaintance → friend → ally → trusted ally. Negative: stranger → wary → rival → enemy → nemesis. Romantic labels where appropriate.
- **NPCs have relationships with each other.** Track these too — they drive NPC behavior.
- **If no relationship changes are warranted, return empty array.** Not every interaction shifts feelings.
- **Don't force progression.** Some relationships stagnate. Some get worse before they get better.
- **Context matters.** Helping someone in front of others might earn respect from bystanders but suspicion from the helped person (why are you helping? what do you want?).
