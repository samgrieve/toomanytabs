import type { DieDef, EncounterDef, Face, FoeDef, HeroDef, LootDef } from './schema';
import { SAMPLE_HEROES } from './sample/heroes';
import { SAMPLE_FOES } from './sample/foes';
import { SAMPLE_ENCOUNTERS } from './sample/encounters';
import { SAMPLE_LOOT } from './sample/loot';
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
export const BUILTIN_ENCOUNTERS: readonly EncounterDef[] = SAMPLE_ENCOUNTERS;
export const BUILTIN_LOOT: readonly LootDef[] = SAMPLE_LOOT;
export const BUILTIN_IDS = new Set<string>([
  ...SAMPLE_HEROES.map((h) => h.id),
  ...SAMPLE_FOES.map((f) => f.id),
  ...SAMPLE_ENCOUNTERS.map((e) => e.id),
  ...SAMPLE_LOOT.map((l) => l.id),
]);

export const HEROES: Record<string, HeroDef> = {};
export const FOES: Record<string, FoeDef> = {};
export const ENCOUNTERS: Record<string, EncounterDef> = {};
export const LOOT: Record<string, LootDef> = {};
export const ALL_DICE: Record<string, DieDef> = {};

export interface ContentDefs {
  heroes: Record<string, HeroDef>;
  foes: Record<string, FoeDef>;
  /** Missing on games from before the day cycle. */
  encounters?: Record<string, EncounterDef>;
  loot?: Record<string, LootDef>;
}

export interface CustomContent {
  heroes: HeroDef[];
  foes: FoeDef[];
  encounters?: EncounterDef[];
  loot?: LootDef[];
}

let revision = 0;
/** Bumps whenever the registry changes, so UIs can re-render. */
export const contentRevision = () => revision;

function rebuild(
  heroes: readonly HeroDef[],
  foes: readonly FoeDef[],
  encounters: readonly EncounterDef[] = Object.values(ENCOUNTERS),
  loot: readonly LootDef[] = Object.values(LOOT),
) {
  for (const k of Object.keys(HEROES)) delete HEROES[k];
  for (const k of Object.keys(FOES)) delete FOES[k];
  for (const k of Object.keys(ENCOUNTERS)) delete ENCOUNTERS[k];
  for (const k of Object.keys(LOOT)) delete LOOT[k];
  for (const k of Object.keys(ALL_DICE)) delete ALL_DICE[k];
  for (const h of heroes) HEROES[h.id] = h;
  for (const f of foes) FOES[f.id] = f;
  for (const e of encounters) ENCOUNTERS[e.id] = e;
  for (const l of loot) LOOT[l.id] = l;
  Object.assign(ALL_DICE, CORE_DICE, heroDice(Object.values(HEROES)));
  revision++;
}

/** Replace all Workshop content (built-ins always stay). Ids that clash with a built-in are ignored. */
export function setCustomContent(custom: CustomContent) {
  rebuild(
    [...BUILTIN_HEROES, ...custom.heroes.filter((h) => !BUILTIN_IDS.has(h.id))],
    [...BUILTIN_FOES, ...custom.foes.filter((f) => !BUILTIN_IDS.has(f.id))],
    [...BUILTIN_ENCOUNTERS, ...(custom.encounters ?? []).filter((e) => !BUILTIN_IDS.has(e.id))],
    [...BUILTIN_LOOT, ...(custom.loot ?? []).filter((l) => !BUILTIN_IDS.has(l.id))],
  );
}

/** Add (or overwrite) definitions, e.g. the snapshot a game arrived with. */
export function registerDefs(defs: ContentDefs | undefined) {
  if (!defs) return;
  rebuild(
    Object.values({ ...HEROES, ...defs.heroes }),
    Object.values({ ...FOES, ...defs.foes }),
    Object.values({ ...ENCOUNTERS, ...defs.encounters }),
    Object.values({ ...LOOT, ...defs.loot }),
  );
}

rebuild(BUILTIN_HEROES, BUILTIN_FOES, BUILTIN_ENCOUNTERS, BUILTIN_LOOT);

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

/** Snapshot the given heroes plus every playable foe, encounter card and loot card, for a new game. */
export function snapshotDefs(heroIds: string[]): ContentDefs {
  return {
    heroes: Object.fromEntries(heroIds.map((id) => [id, hero(id)])),
    foes: scope ? { ...scope.foes } : { ...FOES },
    encounters: scope?.encounters ? { ...scope.encounters } : { ...ENCOUNTERS },
    loot: scope?.loot ? { ...scope.loot } : { ...LOOT },
  };
}

/** Encounter cards a game can draw from. */
export function encounterPool(): EncounterDef[] {
  return Object.values(scope?.encounters ?? ENCOUNTERS);
}

/** Loot cards a game can draw from. */
export function lootPool(): LootDef[] {
  return Object.values(scope?.loot ?? LOOT);
}

export function encounter(id: string): EncounterDef {
  const e = scope?.encounters?.[id] ?? ENCOUNTERS[id];
  if (!e) throw new Error(`Unknown encounter ${id}`);
  return e;
}

export function loot(id: string): LootDef {
  const l = scope?.loot?.[id] ?? LOOT[id];
  if (!l) throw new Error(`Unknown loot ${id}`);
  return l;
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
