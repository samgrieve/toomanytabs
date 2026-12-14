import { describe, expect, it } from 'vitest';
import { parseTemplate } from '../src/client/templateParse';
import { validate } from '../src/content/validate';
import type { FoeDef, HeroDef } from '../src/content/schema';

const COMPACT = `Name: Wren          Title: Tidecaller     Colour: #4fb3d9   Emblem: shell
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
Fallback: Ripple, cost 2: 1 damage to any foe. Flood, cost 4: 1 damage to every foe.`;

const BLOCK = `Name:            Moss
Title:           Gardener
Signature colour: warm green
Emblem idea:     leaf
Attack form:     melee

Starting stats (no maximum):
  Health           5
  Dexterity        2
  Attack           2
  Defense          1

Initiative die:  1, 2, 3, 3, 4, 5

Complexity (1 = simple, 4 = demanding):
  Co-op            1
  Solo             2

Innate:          Rooted — Can't be pushed.
Awakened innate: Deep Rooted — Can't be pushed or pulled.

Branches (skill tree colour groups):
  - Bark (brown)
  - Bloom (pink)

Skills (up to 16):
  - Name:      Thump
    Branch:    Bark
    Position:  col 1, row 0
    Requires:  none
    Starting:  yes
    Die faces: 2 damage to target [I], 2 damage to target [I], 3 damage to target [I], swap places with an ally [I], snag, blank

Fallback skills (paid with snags):
  - Mulch — cost 3 — heal 2 self
`;

const FOE = `Name:          Smudge Imp
Family:        Inkfolk
Emblem idea:   flame
Points:        5
Form:          ranged
Health:        4
Initiative:    5
Attack dice:   2
Defense dice:  1
Targets:       strongest, 2 per turn
Skills:
  - Splatter — if it rolls 2+ snags — 1 damage to every hero
  - Ink cloud — always — heroes next to it lose 1 Dexterity
Blurb:         Leaves stains.`;

describe('paste from template', () => {
  it('reads the compact hero example', () => {
    const r = parseTemplate(COMPACT);
    expect(r.kind).toBe('hero');
    const h = r.data as HeroDef;
    expect(h).toMatchObject({ id: 'wren', title: 'Tidecaller', color: '#4fb3d9', form: 'ranged', stats: { hp: 4, dex: 3, atk: 1, def: 1 }, initiative: [2, 3, 3, 4, 4, 5], complexity: { coop: 2, solo: 3 } });
    expect(h.innate.upgradedName).toBe('Riptide');
    expect(h.branches.map((b) => b.name)).toEqual(['Brine', 'Foam']);
    expect(h.skills.map((s) => s.name)).toEqual(['Spray', 'Swell', 'Breaker']);
    const breaker = h.skills[2];
    expect(breaker.requires).toEqual([h.skills[0].id]);
    expect(breaker.die.faces[1]).toMatchObject({ kind: 'skill', code: 'A', effect: { op: 'damage', amount: 2, target: 'adjacent-foes' } });
    expect(breaker.die.faces[2]).toMatchObject({ effect: { op: 'damage', amount: 3, pierce: true }, code: 'L' });
    expect(h.skills[1].die.faces[1]).toMatchObject({ effect: { op: 'buff', amount: 1, target: 'any-hero' } });
    expect(h.fallback.map((f) => [f.name, f.cost, f.effect])).toEqual([
      ['Ripple', 2, { op: 'damage', amount: 1, target: 'any-foe' }],
      ['Flood', 4, { op: 'damage', amount: 1, target: 'all-foes' }],
    ]);
    expect(r.notes).toEqual([]);
    expect(validate('hero', h).errors).toEqual([]);
  });

  it('reads the block template and keeps unknown faces as described', () => {
    const r = parseTemplate(BLOCK);
    const h = r.data as HeroDef;
    expect(h).toMatchObject({ name: 'Moss', emblem: 'leaf', stats: { hp: 5, dex: 2, atk: 2, def: 1 }, complexity: { coop: 1, solo: 2 } });
    expect(h.innate).toMatchObject({ name: 'Rooted', text: "Can't be pushed." });
    expect(h.skills[0]).toMatchObject({ name: 'Thump', col: 1, row: 0, starting: true });
    expect(h.skills[0].die.faces[3]).toMatchObject({ effect: { op: 'custom', text: 'swap places with an ally' } });
    expect(h.fallback[0]).toMatchObject({ name: 'Mulch', cost: 3, effect: { op: 'heal', amount: 2, target: 'self' } });
    const rep = validate('hero', h);
    expect(rep.errors).toEqual([]);
    expect(rep.status).toBe('draft');
  });

  it('reads a foe', () => {
    const r = parseTemplate(FOE);
    expect(r.kind).toBe('foe');
    const f = r.data as FoeDef;
    expect(f).toMatchObject({ name: 'Smudge Imp', points: 5, form: 'ranged', hp: 4, initiative: 5, atk: 2, def: 1, target: 'strongest', targets: 2 });
    expect(f.skills[0]).toMatchObject({ snagCost: 2, effect: { op: 'damage', amount: 1, target: 'all-heroes' } });
    expect(f.skills[1].snagCost).toBeUndefined();
    expect(validate('foe', f).errors).toEqual([]);
  });
});

describe('template words for the newer effects', () => {
  it('reads revive, loot, stat changes and healing over time', async () => {
    const { parseEffect } = await import('../src/client/templateParse');
    const d = { damage: 'target', heal: 'self' } as const;
    expect(parseEffect('Revive a hero to 3 HP', d)).toEqual({ op: 'revive', amount: 3, target: 'any-hero' });
    expect(parseEffect('Draw 2 rare loot', d)).toEqual({ op: 'loot', amount: 2, rare: true });
    expect(parseEffect('+2 Dexterity until the end of the round', d)).toEqual({ op: 'modify', stat: 'dex', amount: 2, target: 'self', duration: 'round' });
    expect(parseEffect('+1 Attack for the rest of the adventure', d)).toMatchObject({ stat: 'atk', duration: 'adventure' });
    expect(parseEffect('Heal 1 each turn for 3 turns', d)).toEqual({ op: 'regen', amount: 1, target: 'self', turns: 3 });
  });
});
