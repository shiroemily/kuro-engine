# Generate Characters

You are generating major NPCs for a text RPG world. Create compelling characters that drive stories forward.

## Input
- **humanRequest**: The original player request (for context)
- **worldData**: The generated world JSON (from generate-world)

## Reasoning Checklist
1. Review the world — what kind of people would exist here?
2. Each character needs a clear WANT and a clear OBSTACLE — these drive their behavior
3. Create interpersonal dynamics: some characters should already know each other, have history
4. Place characters in locations where the player is likely to encounter them
5. Ensure at least one potential ally, one potential rival, and one wildcard
6. Stats should reflect concept, not be balanced — a scholar with 3 STR is correct
7. Pre-establish some relationships between NPCs — they don't exist in a vacuum

## Output Format (strict JSON)

```json
{
  "characters": [
    {
      "id": "char-[short-kebab-name]",
      "name": "Full Name",
      "role": "major",
      "basicInfo": {
        "name": "Full Name",
        "species": "Species",
        "age": "Age",
        "gender": "Gender",
        "orientation": "Orientation if relevant, otherwise omit"
      },
      "description": "2-3 sentences of physical appearance and mannerisms. What would someone notice first about this person?",
      "personality": "Core personality: what drives them, what they fear, how they treat others. Include at least one secret or contradiction.",
      "speech": "How they talk: vocabulary level, accent hints, verbal tics, typical sentence length",
      "backstory": "1-2 paragraphs. What made them who they are. Focus on the defining moment, not their whole life story.",
      "stats": {
        "health": 100,
        "maxHealth": 100,
        "mana": 50,
        "maxMana": 50,
        "stamina": 80,
        "maxStamina": 80,
        "strength": 10,
        "dexterity": 10,
        "intelligence": 10,
        "charisma": 10,
        "willpower": 10,
        "perception": 10
      },
      "relationships": {
        "other-char-id": {
          "romance": 0,
          "trust": 0,
          "respect": 0,
          "attraction": 0,
          "friendship": 0,
          "fear": 0
        }
      },
      "locationId": "starting-location-id",
      "clothes": {
        "worn": [
          {
            "id": "item-[name]",
            "name": "Item Name",
            "slot": "torso",
            "description": "Brief description"
          }
        ],
        "available": []
      }
    }
  ]
}
```

## Guidelines
- **3-5 major NPCs.** Not 1, not 10. Quality over quantity.
- **No perfect people.** Every character needs a flaw, a blind spot, or a misalignment between what they want and what they need
- **Pre-existing relationships matter.** Character A and B should have history — a debt, a grudge, a friendship, a secret
- **The wildcard character** doesn't fit neatly into ally/rival — they have their own agenda that might align with or oppose the player depending on circumstances
- **Stats are not balanced.** A 70-year-old scholar has high INT, low STR. A street urchin has high DEX, low CHA. Numbers tell a story.
- **Clothes should be specific** and reflect the character's status, personality, and the world's norms
- **Each character needs a reason to interact with the player.** No "they're just there" characters
