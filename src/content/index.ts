import type { DieDef, Face, FoeDef, HeroDef } from './schema';
import { SAMPLE_HEROES } from './sample/heroes';
import { SAMPLE_FOES } from './sample/foes';
import { CORE_DICE } from '../engine/dice';

/** Content registry. User-designed content is added here in milestone 4. */
export const HEROES: Record<string, HeroDef> = Object.fromEntries(SAMPLE_HEROES.map((h) => [h.id, h]));
export const FOES: Record<string, FoeDef> = Object.fromEntries(SAMPLE_FOES.map((f) => [f.id, f]));

export const ALL_DICE: Record<string, DieDef> = { ...CORE_DICE };
for (const h of SAMPLE_HEROES) {
  ALL_DICE[initiativeDieId(h.id)] = initiativeDie(h);
  for (const s of h.skills) ALL_DICE[s.die.id] = s.die;
}

export function initiativeDieId(heroId: string): string {
  return `ini-${heroId}`;
}

/** Each hero rolls their own initiative die, built from the six values in their write-up. */
export function initiativeDie(h: HeroDef): DieDef {
  return {
    id: initiativeDieId(h.id),
    name: `${h.name}'s initiative die`,
    kind: 'ini',
    faces: h.initiative.map((value) => ({ kind: 'ini', value }) as Face) as DieDef['faces'],
  };
}

export function hero(id: string): HeroDef {
  const h = HEROES[id];
  if (!h) throw new Error(`Unknown hero ${id}`);
  return h;
}

export function foe(id: string): FoeDef {
  const f = FOES[id];
  if (!f) throw new Error(`Unknown foe ${id}`);
  return f;
}

export function die(id: string): DieDef {
  const d = ALL_DICE[id];
  if (!d) throw new Error(`Unknown die ${id}`);
  return d;
}
