import type { DieDef, Face, FoeDef, HeroDef } from './schema';
import { SAMPLE_HEROES } from './sample/heroes';
import { SAMPLE_FOES } from './sample/foes';
import { CORE_DICE } from '../engine/dice';

/**
 * Content registry.
 *
 * Built-in content (the placeholders in `sample/`) is always present. Content
 * made in the Workshop is added at runtime with `setCustomContent`: the server
 * loads it from its database, and the browser loads it from the server (or its
 * offline cache). Only playable ("ready") content goes in here; drafts live in
 * the Workshop until they can run.
 *
 * A game keeps its own snapshot of the heroes and foes it started with
 * (`GameState.defs`), and the engine reads through `withDefs` so an edit made
 * in the Workshop never changes a battle in progress.
 */
export const BUILTIN_HEROES: readonly HeroDef[] = SAMPLE_HEROES;
export const BUILTIN_FOES: readonly FoeDef[] = SAMPLE_FOES;
export const BUILTIN_IDS = new Set<string>([...SAMPLE_HEROES.map((h) => h.id), ...SAMPLE_FOES.map((f) => f.id)]);

export const HEROES: Record<string, HeroDef> = {};
export const FOES: Record<string, FoeDef> = {};
export const ALL_DICE: Record<string, DieDef> = {};

export interface ContentDefs {
  heroes: Record<string, HeroDef>;
  foes: Record<string, FoeDef>;
}

let revision = 0;
/** Bumps whenever the registry changes, so UIs can re-render. */
export const contentRevision = () => revision;

function rebuild(heroes: readonly HeroDef[], foes: readonly FoeDef[]) {
  for (const k of Object.keys(HEROES)) delete HEROES[k];
  for (const k of Object.keys(FOES)) delete FOES[k];
  for (const k of Object.keys(ALL_DICE)) delete ALL_DICE[k];
  for (const h of heroes) HEROES[h.id] = h;
  for (const f of foes) FOES[f.id] = f;
  Object.assign(ALL_DICE, CORE_DICE, heroDice(Object.values(HEROES)));
  revision++;
}

/** Replace all Workshop content (built-ins always stay). Ids that clash with a built-in are ignored. */
export function setCustomContent(custom: { heroes: HeroDef[]; foes: FoeDef[] }) {
  rebuild(
    [...BUILTIN_HEROES, ...custom.heroes.filter((h) => !BUILTIN_IDS.has(h.id))],
    [...BUILTIN_FOES, ...custom.foes.filter((f) => !BUILTIN_IDS.has(f.id))],
  );
}

/** Add (or overwrite) definitions, e.g. the snapshot a game arrived with. */
export function registerDefs(defs: ContentDefs | undefined) {
  if (!defs) return;
  rebuild(
    Object.values({ ...HEROES, ...defs.heroes }),
    Object.values({ ...FOES, ...defs.foes }),
  );
}

rebuild(BUILTIN_HEROES, BUILTIN_FOES);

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

function heroDice(heroes: HeroDef[]): Record<string, DieDef> {
  const out: Record<string, DieDef> = {};
  for (const h of heroes) {
    out[initiativeDieId(h.id)] = initiativeDie(h);
    for (const s of h.skills) out[s.die.id] = s.die;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Game snapshots
// ---------------------------------------------------------------------------

let scope: ContentDefs | null = null;
const scopeDice = new WeakMap<ContentDefs, Record<string, DieDef>>();

/** Run `fn` with a game's own snapshot of content taking precedence over the registry. */
export function withDefs<T>(defs: ContentDefs | undefined | null, fn: () => T): T {
  if (!defs) return fn();
  const prev = scope;
  scope = defs;
  try {
    return fn();
  } finally {
    scope = prev;
  }
}

/** Snapshot the given heroes plus every playable foe, for a new game. */
export function snapshotDefs(heroIds: string[]): ContentDefs {
  return {
    heroes: Object.fromEntries(heroIds.map((id) => [id, hero(id)])),
    foes: scope ? { ...scope.foes } : { ...FOES },
  };
}

/** Foes a game can draw from: the snapshot's if there is one, else the registry's. */
export function foePool(): FoeDef[] {
  return Object.values(scope ? scope.foes : FOES);
}

export function hero(id: string): HeroDef {
  const h = scope?.heroes[id] ?? HEROES[id];
  if (!h) throw new Error(`Unknown hero ${id}`);
  return h;
}

export function foe(id: string): FoeDef {
  const f = scope?.foes[id] ?? FOES[id];
  if (!f) throw new Error(`Unknown foe ${id}`);
  return f;
}

export function die(id: string): DieDef {
  if (scope) {
    let dice = scopeDice.get(scope);
    if (!dice) {
      dice = heroDice(Object.values(scope.heroes));
      scopeDice.set(scope, dice);
    }
    if (dice[id]) return dice[id];
  }
  const d = ALL_DICE[id];
  if (!d) throw new Error(`Unknown die ${id}`);
  return d;
}
