import type { DieDef, Face } from '../content/schema';
import type { Rng } from './rng';

const atk = (value: number): Face => ({ kind: 'atk', value });
const def = (value: number): Face => ({ kind: 'def', value });
const SNAG: Face = { kind: 'snag' };
const BLANK: Face = { kind: 'blank' };

/** Core dice shared by every hero and foe. Face spreads are this game's own. */
export const ATTACK_DIE: DieDef = {
  id: 'core-attack',
  name: 'Attack die',
  kind: 'atk',
  faces: [atk(1), atk(1), atk(2), SNAG, SNAG, BLANK],
};

export const DEFENSE_DIE: DieDef = {
  id: 'core-defense',
  name: 'Defense die',
  kind: 'def',
  faces: [def(1), def(1), def(1), def(2), SNAG, BLANK],
};

export const INITIATIVE_DIE: DieDef = {
  id: 'core-initiative',
  name: 'Initiative die',
  kind: 'ini',
  faces: [1, 2, 3, 4, 5, 6].map((v) => ({ kind: 'ini', value: v }) as Face) as DieDef['faces'],
};

export const CORE_DICE: Record<string, DieDef> = {
  [ATTACK_DIE.id]: ATTACK_DIE,
  [DEFENSE_DIE.id]: DEFENSE_DIE,
  [INITIATIVE_DIE.id]: INITIATIVE_DIE,
};

export function rollDie(rng: Rng, die: DieDef): { faceIndex: number; face: Face } {
  const faceIndex = rng.int(6);
  return { faceIndex, face: die.faces[faceIndex] };
}

/** Numeric "value" of a face for luck stats (damage, armor, initiative pips). */
export function faceValue(face: Face): number {
  switch (face.kind) {
    case 'atk':
    case 'def':
    case 'ini':
      return face.value;
    case 'skill':
      return 'amount' in face.effect ? (face.effect.amount as number) : 0;
    default:
      return 0;
  }
}

/** Expected value and snag chance of one roll of a die, for the luck index. */
export function dieExpectation(die: DieDef): { value: number; snag: number } {
  let value = 0;
  let snag = 0;
  for (const f of die.faces) {
    value += faceValue(f);
    if (f.kind === 'snag') snag++;
  }
  return { value: value / 6, snag: snag / 6 };
}
