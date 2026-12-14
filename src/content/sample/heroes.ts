/**
 * PLACEHOLDER heroes, original to this project, used only so the table can be
 * tested. They will be replaced by the user's own hero designs (milestone 4).
 */
import type { DieDef, Face, HeroDef } from '../schema';

const SNAG: Face = { kind: 'snag' };
const BLANK: Face = { kind: 'blank' };

function skillDie(id: string, name: string, faces: DieDef['faces']): DieDef {
  return { id, name, kind: 'skill', faces };
}

const dmg = (n: number, label = String(n)): Face => ({
  kind: 'skill',
  label,
  icon: 'spark',
  effect: { op: 'damage', amount: n, target: 'target' },
  placement: 'instant',
  text: `Deal ${n} damage to your target.`,
});

const heal = (n: number, target: 'self' | 'any-hero' = 'any-hero'): Face => ({
  kind: 'skill',
  label: `+${n}`,
  icon: 'heart',
  effect: { op: 'heal', amount: n, target },
  placement: 'instant',
  text: target === 'self' ? `Heal yourself for ${n}.` : `Heal any hero for ${n}.`,
});

const buff = (n: number, icon = 'ward'): Face => ({
  kind: 'skill',
  label: `+${n}`,
  icon,
  effect: { op: 'buff', amount: n, target: 'self' },
  placement: 'instant',
  text: `Gain ${n} Buff HP.`,
});

const splash = (n: number): Face => ({
  kind: 'skill',
  label: `${n}✦`,
  icon: 'burst',
  effect: { op: 'damage', amount: n, target: 'all-foes' },
  placement: 'instant',
  text: `Deal ${n} damage to every foe.`,
});

const thorns = (n: number): Face => ({
  kind: 'skill',
  label: String(n),
  icon: 'thorn',
  effect: { op: 'damage', amount: n, target: 'adjacent-foes' },
  placement: 'instant',
  text: `Deal ${n} damage to every foe next to you.`,
});

export const KIP: HeroDef = {
  id: 'kip',
  version: 'v0-placeholder',
  name: 'Kip',
  title: 'Lamplighter',
  color: '#f2b544',
  emblem: 'lantern',
  form: 'ranged',
  blurb: 'Carries a lantern that never quite goes out. Fights from the back line with flares and wards.',
  stats: { hp: 4, dex: 3, atk: 1, def: 1 },
  initiative: [1, 2, 3, 4, 5, 6],
  complexity: { coop: 2, solo: 2 },
  innate: {
    name: 'Kindle',
    text: 'The first time each battle you bank a snag, bank one extra.',
    upgradedName: 'Bonfire',
    upgradedText: 'Every time you fill your fallback meter, heal 1.',
    effects: [{ id: 'kindle', trigger: 'snag-banked', once: true, effect: { op: 'snag', amount: 1 } }],
    upgradedEffects: [{ id: 'bonfire', trigger: 'meter-full', effect: { op: 'heal', amount: 1, target: 'self' } }],
    upgradedMode: 'add',
  },
  branches: [
    { id: 'flare', name: 'Flarecraft', color: '#f28c38' },
    { id: 'ward', name: 'Lanternward', color: '#7fb8e6' },
  ],
  skills: [
    {
      id: 'kip-flare',
      name: 'Flare',
      col: 0,
      row: 0,
      requires: [],
      starting: true,
      branch: 'flare',
      die: skillDie('kip-flare', 'Flare', [dmg(1), dmg(1), dmg(2), dmg(2), SNAG, BLANK]),
    },
    {
      id: 'kip-glow',
      name: 'Glow Ward',
      col: 2,
      row: 0,
      requires: [],
      starting: true,
      branch: 'ward',
      die: skillDie('kip-glow', 'Glow Ward', [buff(1), buff(1), buff(2), heal(1, 'self'), SNAG, BLANK]),
    },
    {
      id: 'kip-starburst',
      name: 'Starburst',
      col: 0,
      row: 1,
      requires: ['kip-flare'],
      branch: 'flare',
      die: skillDie('kip-starburst', 'Starburst', [splash(1), splash(1), splash(2), dmg(2), SNAG, SNAG]),
    },
    {
      id: 'kip-wick',
      name: 'Long Wick',
      col: 1,
      row: 1,
      requires: ['kip-flare'],
      branch: 'flare',
      die: skillDie('kip-wick', 'Long Wick', [dmg(3), dmg(2), dmg(2), dmg(1), SNAG, BLANK]),
    },
    {
      id: 'kip-mend',
      name: 'Mending Light',
      col: 2,
      row: 1,
      requires: ['kip-glow'],
      branch: 'ward',
      die: skillDie('kip-mend', 'Mending Light', [heal(1), heal(2), heal(2), heal(3), SNAG, BLANK]),
    },
    {
      id: 'kip-halo',
      name: 'Halo',
      col: 3,
      row: 1,
      requires: ['kip-glow'],
      branch: 'ward',
      die: skillDie('kip-halo', 'Halo', [buff(2), buff(2), buff(3), buff(1), SNAG, BLANK]),
    },
  ],
  fallback: [
    {
      id: 'kip-spark',
      name: 'Spark',
      cost: 2,
      text: 'Deal 1 damage to any foe.',
      effect: { op: 'damage', amount: 1, target: 'any-foe' },
    },
    {
      id: 'kip-beacon',
      name: 'Beacon',
      cost: 4,
      text: 'Heal every hero for 2.',
      effect: { op: 'heal', amount: 2, target: 'all-heroes' },
    },
  ],
};

export const BRAMBLE: HeroDef = {
  id: 'bramble',
  version: 'v0-placeholder',
  name: 'Bramble',
  title: 'Hedgewarden',
  color: '#6cc47a',
  emblem: 'leaf',
  form: 'melee',
  blurb: 'Grew up inside a hedge maze and never fully left. Wears bark, swings a root-knotted maul.',
  stats: { hp: 6, dex: 2, atk: 2, def: 1 },
  initiative: [1, 2, 3, 4, 5, 6],
  complexity: { coop: 1, solo: 1 },
  innate: {
    name: 'Rootfast',
    text: 'Cannot be moved by foe skills.',
    upgradedName: 'Deep Roots',
    upgradedText: 'Cannot be moved, and starts each battle with 1 Buff HP.',
    upgradedEffects: [{ id: 'deep-roots', trigger: 'battle-start', effect: { op: 'buff', amount: 1, target: 'self' } }],
    upgradedMode: 'add',
  },
  branches: [
    { id: 'bark', name: 'Barkskin', color: '#b38a5a' },
    { id: 'thorn', name: 'Thornwork', color: '#d0577b' },
  ],
  skills: [
    {
      id: 'bramble-bark',
      name: 'Barkskin',
      col: 0,
      row: 0,
      requires: [],
      starting: true,
      branch: 'bark',
      die: skillDie('bramble-bark', 'Barkskin', [buff(1, 'bark'), buff(2, 'bark'), buff(2, 'bark'), buff(3, 'bark'), SNAG, BLANK]),
    },
    {
      id: 'bramble-thorns',
      name: 'Thorn Ring',
      col: 2,
      row: 0,
      requires: [],
      starting: true,
      branch: 'thorn',
      die: skillDie('bramble-thorns', 'Thorn Ring', [thorns(1), thorns(1), thorns(2), dmg(2), SNAG, BLANK]),
    },
    {
      id: 'bramble-sap',
      name: 'Sap Draught',
      col: 0,
      row: 1,
      requires: ['bramble-bark'],
      branch: 'bark',
      die: skillDie('bramble-sap', 'Sap Draught', [heal(1, 'self'), heal(2, 'self'), heal(2, 'self'), heal(3, 'self'), SNAG, BLANK]),
    },
    {
      id: 'bramble-oak',
      name: 'Oakheart',
      col: 1,
      row: 1,
      requires: ['bramble-bark'],
      branch: 'bark',
      die: skillDie('bramble-oak', 'Oakheart', [buff(3, 'bark'), buff(2, 'bark'), buff(2, 'bark'), buff(4, 'bark'), SNAG, SNAG]),
    },
    {
      id: 'bramble-briar',
      name: 'Briar Lash',
      col: 2,
      row: 1,
      requires: ['bramble-thorns'],
      branch: 'thorn',
      die: skillDie('bramble-briar', 'Briar Lash', [dmg(2), dmg(3), dmg(3), thorns(2), SNAG, BLANK]),
    },
    {
      id: 'bramble-bloom',
      name: 'Bloodbloom',
      col: 3,
      row: 1,
      requires: ['bramble-thorns'],
      branch: 'thorn',
      die: skillDie('bramble-bloom', 'Bloodbloom', [thorns(2), thorns(3), splash(1), dmg(4), SNAG, SNAG]),
    },
  ],
  fallback: [
    {
      id: 'bramble-brace',
      name: 'Brace',
      cost: 2,
      text: 'Gain 2 Buff HP.',
      effect: { op: 'buff', amount: 2, target: 'self' },
    },
    {
      id: 'bramble-shove',
      name: 'Splinter',
      cost: 3,
      text: 'Deal 2 damage to every foe next to you.',
      effect: { op: 'damage', amount: 2, target: 'adjacent-foes' },
    },
  ],
};

export const SAMPLE_HEROES: HeroDef[] = [KIP, BRAMBLE];
