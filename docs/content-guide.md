# Writing content for Too Many Tabs

The Too Many Tabs rules engine is driven by data. Every hero, foe, encounter and loot item is a short, typed description, and the engine and table read those descriptions.

**Heroes and foes:** use the in-app **Workshop** (home page → Workshop). It has a form for every field below, checks it as you type, and saves to the server. Ready content is playable straight away. Anything the engine can't run yet saves as a Draft and is listed under *Needs coding*; once it is coded, it appears as a named option in the Workshop's effect list. If you've already written a hero or foe with the templates below, use **Paste from template** in the Workshop to turn it into a pre-filled draft.

**Encounters and loot**, or anything else: write it up in plain English using the templates below and hand it over. It gets encoded into `src/content/` (types in `src/content/schema.ts`).

> **Please keep designs your own.** Too Many Tabs shares a *style* of mechanics with other dice-builders, but its heroes, foes, names, text and art must be original. Don't send transcriptions of another game's characters or cards, even renamed.

The heroes and foes that ship today (Kip, Bramble, Mire Skulker, …) are **placeholders**. They exist only so the table can be tested, and your designs replace them.

---

## Vocabulary (what the engine already understands)

| Term | Meaning |
|---|---|
| **Health** | Hit points. 0 = knocked out. |
| **Dexterity** | Dice you can roll per turn *and* spaces you can move. Each step or die costs 1. |
| **Attack** | How many Attack dice you own. |
| **Defense** | How many Defense dice you own. |
| **Skill die** | A custom six-sided die that comes with a skill. Rolling it is optional; you choose which dice to roll each turn. |
| **Placement** | Where a rolled skill-die face goes. Every face carries one code: **A** place in your Active slot, **AA** place in an ally's Active slot, **BP** place in your Backup Plan, **I** use instantly, **L** place in a Locked slot. |
| **Snag** | A miss face. Snags on Attack and Defense dice bank automatically into the **Fallback** meter (max 5). |
| **Fallback skill** | A skill paid for with banked snags, not dice. One per turn. |
| **Awaken** | Spend a full meter (5 snags) to upgrade your innate for the rest of the adventure. |
| **Locked area** | Faces with placement **L** wait there and can be used on any later turn of the battle. A revive face there fires by itself when its hero would be knocked out. |
| **Ready / Stowed** | Slots for rolled Defense dice. Each Defense die in Ready (4) blocks that much damage; Stowed (2) carries between battles. |
| **Buff HP** | Temporary extra HP on top of Health, granted by skills. Damage takes it after Ready Defense dice and before Health (piercing damage and attrition too). Stacks with no cap, can't be healed, and is lost at the end of battle or on a KO. |
| **Spent** | A skill die that was used is spent until the battle ends. |
| **Melee / Ranged** | Melee strikes adjacent foes; ranged strikes anything in its lane line of sight (see *Board*). |
| **Initiative** | Turn order. Each hero rolls their own six-sided initiative die each battle; foes have a fixed number. |
| **Complexity** | How demanding a hero is to play well, 1 (simple) to 4 (demanding), scored separately for co-op and solo. |
| **Threat** | Battle size in points: `day × party size` (encounters can scale it). |
| **Foe points** | 1, 5 or 20. The queue is built biggest-first to fill the threat. At most 4 foes are on the board. |
| **Attrition** | From round 6 everyone loses 1 Health per round and may move diagonally. |

**Board.** 4 lanes × 4 rows. The foe side is rows *back* and *front*; the hero side is *front* and *back*. Melee foes walk up to 2 spaces towards their target.

---

## Hero template

```text
Name:            (one word works best on the table)
Title:           (e.g. "Lamplighter")
Signature colour: (any hex, or "warm yellow")
Emblem idea:     (one object: lantern, leaf, anvil, …; I'll draw an original icon)
Attack form:     melee | ranged
Blurb:           (one or two sentences of flavour)

Starting stats (no maximum; training can keep raising them):
  Health           4
  Dexterity        3
  Attack           1
  Defense          1

Initiative die:  (six values, one per face, e.g. 1, 2, 3, 3, 4, 5)

Complexity (1 = simple, 4 = demanding):
  Co-op            2
  Solo             3

Innate:          <name> — <what it does>
Awakened innate: <name> — <what it does once upgraded>

Branches (skill tree colour groups):
  - <branch name> (<colour>)
  - <branch name> (<colour>)

Skills (up to 16; a 4×4 grid, row 0 at the top):
  - Name:      <skill>
    Branch:    <branch>
    Position:  col 0–3, row 0–3
    Requires:  <skill names, any one unlocks it> | none
    Starting:  yes | no
    Die faces (exactly six), each written as "<effect> [<placement>]".
    Placement (where the die goes when it shows that face), one of:
       A   place in Active slot
       AA  place in Ally's Active slot
       BP  place in Backup Plan
       I   use Instantly
       L   place in a Locked slot
    Effect, one of:
       - "<N> damage to target"       (optionally "piercing")
       - "<N> damage to every foe" / "to adjacent foes" / "to any foe"
       - "heal <N> self" / "heal <N> any hero" / "heal <N> all heroes"
       - "<N> Buff HP self" / "<N> Buff HP any hero" / "<N> Buff HP all heroes"
       - "status <name> ×N on <target>"
       - "revive a hero to <N> HP" / "revive every hero to <N> HP"
         (on an L face it also saves its hero automatically from a knockout)
       - "draw <N> loot" / "draw <N> rare loot"     (adventures only)
       - "+<N> Dexterity until the end of the turn"  (or Health/Attack/Defense;
         "...of the round", "for the rest of the battle", "for the rest of the adventure";
         use "-<N>" to lower it)
       - "heal <N> each turn for <T> turns"           (or "each turn" for the whole battle)
       - "snag" / "2 snags" / "blank"
       - multiply or re-roll other skill dice: describe it in words, then pick the dice in the Workshop
       - anything else: describe it in words (it becomes a custom hook)
    Must be used: yes | no   (default no: an unused die stays fresh for a later turn)

Fallback skills (paid with snags):
  - <name> — cost <N> — <effect>
```

A complete example (made up purely for illustration):

```text
Name: Wren          Title: Tidecaller     Colour: #4fb3d9   Emblem: shell
Form: ranged
Blurb: Hums to the sea; the sea hums back.
Stats: Health 4, Dexterity 3, Attack 1, Defense 1
Initiative die: 2, 3, 3, 4, 4, 5
Complexity: co-op 2, solo 3
Innate: Undertow: the first foe you damage each battle can't move on its next turn.
Awakened: Riptide: every foe you damage can't move on its next turn.
Branches: Brine (teal), Foam (white)
Skills:
  Spray (Brine, col 0 row 0, starting): 1 dmg [I], 1 dmg [I], 2 dmg [A], 2 dmg [BP], snag [I], blank [I]
  Swell (Foam, col 2 row 0, starting): 1 Buff HP self [I], 1 Buff HP any hero [I], heal 1 any hero [I], heal 2 self [BP], snag [I], blank [I]
  Breaker (Brine, col 0 row 1, requires Spray): 2 dmg to adjacent foes [A] ×2, 3 dmg piercing [L], snag [I], blank [I], blank [I]
Fallback: Ripple, cost 2: 1 damage to any foe. Flood, cost 4: 1 damage to every foe.
```

Bump the hero's **version** (`v1`, `v2`, …) whenever you rebalance them. The Ledger tracks win rates per version.

---

## Foe template

```text
Name:          (shown on the token)
Family:        (a group name, used for flavour and filters)
Emblem idea:   (one object)
Points:        1 | 5 | 20      (20 = an elite that jumps to the top of initiative)
Form:          melee | ranged
Health:        N
Initiative:    1–6  (6 acts first)
Attack dice:   N
Defense dice:  N
Targets:       weakest | strongest  (and how many per turn, default 1)
Skills:
  - <name> — <when it triggers, e.g. "if it rolls 2+ snags"> — <effect>
Blurb:         (one line)
```

Foes roll the standard Attack and Defense dice. Attack faces become damage against their target, and Defense faces soak the next hit they take this round.

---

## Encounter template (for the adventure loop)

```text
Title:   <name>
Deck:    general | solo | special | boss
Day:     (optional: only from day N)
Story:   (2–5 sentences)
Choices:
  A) <text> → battle (threat ×1) | no battle → <what happens>
  B) <text> → …
Rewards on victory: progress N, training N, loot N, rare loot N
Setup notes: (special rules for the battle, if any)
```

## Loot template

```text
Name:   <item>
Rare:   yes | no
Text:   <what it does, when it can be used>
Uses:   once per battle | once per adventure | passive
```

---

## What happens to a write-up

1. It's encoded as typed data in `src/content/<your-set>/` with a version label.
2. Anything the effect vocabulary can't express becomes a small **hook** in engine code, with a test.
3. The content hash is stored with every game, so the Ledger can separate "Wren v1" from "Wren v2".
4. Placeholder content is removed once your heroes and foes cover a full party and queue.
