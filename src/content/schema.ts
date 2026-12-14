/**
 * Content schema: every hero, foe, encounter and loot item is plain typed data.
 * The engine reads these definitions; unusual abilities use an `EffectSpec` of
 * op "hook", which points at a named function in engine code.
 *
 * See docs/content-guide.md for how to write these up.
 */

export type AttackForm = 'melee' | 'ranged';
export type StatKey = 'hp' | 'dex' | 'atk' | 'def';
export type Complexity = 1 | 2 | 3 | 4;

/** Who an effect lands on. "target" = the unit the hero targeted this turn. */
export type EffectTarget =
  | 'target'
  | 'self'
  | 'any-hero'
  | 'any-foe'
  | 'all-heroes'
  | 'all-foes'
  | 'adjacent-foes';

export type EffectSpec =
  | { op: 'damage'; amount: number; target: EffectTarget; pierce?: boolean }
  | { op: 'heal'; amount: number; target: EffectTarget }
  /** Temporary extra HP on top of Health. Lost at the end of battle or on KO. */
  | { op: 'buff'; amount: number; target: EffectTarget }
  | { op: 'snag'; amount: number }
  | { op: 'status'; status: string; stacks: number; target: EffectTarget }
  | { op: 'none' }
  | { op: 'hook'; id: string; params?: Record<string, number | string | boolean> }
  /** Described in words in the Workshop and not coded yet. Content using it stays a Draft. */
  | { op: 'custom'; text: string };

/** Where a rolled skill face goes when used (engine behaviour). */
export type FacePlacement = 'instant' | 'ready' | 'stowed';

/**
 * Placement code from the content guide: A (your Active slot), AA (an ally's
 * Active slot), BP (Backup Plan), I (use instantly), L (a Locked slot).
 */
export type PlacementCode = 'A' | 'AA' | 'BP' | 'I' | 'L';

export type Face =
  | { kind: 'atk'; value: number }
  | { kind: 'def'; value: number }
  | { kind: 'snag' }
  | { kind: 'blank' }
  | { kind: 'ini'; value: number }
  | {
      kind: 'skill';
      /** Short label shown on the die, e.g. "2" or "Glow". */
      label: string;
      /** Icon id from the client icon set. */
      icon: string;
      effect: EffectSpec;
      placement: FacePlacement;
      /** The write-up's placement code. Faces without one count as "I". */
      code?: PlacementCode;
      text: string;
    };

export interface DieDef {
  id: string;
  name: string;
  kind: 'atk' | 'def' | 'ini' | 'skill';
  faces: [Face, Face, Face, Face, Face, Face];
}

export interface SkillNodeDef {
  id: string;
  name: string;
  /** Grid position in the hero's skill tree (col 0-3, row 0-3). */
  col: number;
  row: number;
  /** Skill ids that unlock this one (any one of them is enough). Empty = always trainable. */
  requires: string[];
  /** Whether the hero starts the adventure with it. */
  starting?: boolean;
  /** Profession / branch name for colouring. */
  branch: string;
  die: DieDef;
}

export interface FallbackSkillDef {
  id: string;
  name: string;
  cost: number;
  text: string;
  effect: EffectSpec;
}

export interface HeroDef {
  id: string;
  /** Bump this label whenever you rebalance the hero; stats can filter by it. */
  version: string;
  name: string;
  title: string;
  color: string;
  emblem: string;
  form: AttackForm;
  blurb: string;
  /** Starting stats. There is no cap: training can raise a stat as high as it goes. */
  stats: Record<StatKey, number>;
  /** The six faces of this hero's own initiative die, rolled at the start of each battle. */
  initiative: [number, number, number, number, number, number];
  /** How hard the hero is to play well, 1 (simple) to 4 (demanding), in a group and alone. */
  complexity: { coop: Complexity; solo: Complexity };
  innate: { name: string; text: string; upgradedName: string; upgradedText: string };
  branches: { id: string; name: string; color: string }[];
  skills: SkillNodeDef[];
  fallback: FallbackSkillDef[];
}

export type TargetRule = 'weakest' | 'strongest';

export interface FoeSkillDef {
  id: string;
  name: string;
  text: string;
  /** If set, this is a fallback skill: it fires when the foe rolls at least this many snags. */
  snagCost?: number;
  effect: EffectSpec;
}

export interface FoeDef {
  id: string;
  version: string;
  name: string;
  family: string;
  emblem: string;
  points: 1 | 5 | 20 | 0;
  form: AttackForm;
  hp: number;
  initiative: number;
  atk: number;
  def: number;
  target: TargetRule;
  /** Max targets per turn (multi-target foes). */
  targets?: number;
  skills: FoeSkillDef[];
  blurb: string;
}

export interface EncounterChoiceDef {
  text: string;
  battle: boolean;
  /** Threat points formula multiplier: points = day × party size × threat. */
  threat?: number;
  setup?: string;
  rewards?: RewardDef;
}

export interface RewardDef {
  progress?: number;
  training?: number;
  loot?: number;
  rareLoot?: number;
}

export interface EncounterDef {
  id: string;
  version: string;
  title: string;
  deck: 'general' | 'solo' | 'special' | 'boss';
  story: string;
  choices: EncounterChoiceDef[];
  rewards?: RewardDef;
}

export interface LootDef {
  id: string;
  version: string;
  name: string;
  rare: boolean;
  text: string;
  effect: EffectSpec;
}
