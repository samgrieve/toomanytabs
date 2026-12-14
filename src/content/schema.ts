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

/** How long a stat change lasts: until the end of the target's turn, the round, the battle, or the whole adventure. */
export type ModDuration = 'turn' | 'round' | 'battle' | 'adventure';

export type EffectSpec =
  | { op: 'damage'; amount: number; target: EffectTarget; pierce?: boolean }
  | { op: 'heal'; amount: number; target: EffectTarget }
  /** Temporary extra HP on top of Health. Lost at the end of battle or on KO. */
  | { op: 'buff'; amount: number; target: EffectTarget }
  | { op: 'snag'; amount: number }
  /** Bring a knocked-out hero back with this much Health. Their player picks where they stand. */
  | { op: 'revive'; amount: number; target: EffectTarget }
  /** Multiply the amounts on the listed skill dice rolled together with this one. */
  | { op: 'multiply'; factor: number; skills: string[] }
  /** Re-roll the listed skill dice from the same roll, up to `times` re-rolls in all. */
  | { op: 'reroll'; times: number; skills: string[] }
  /** Draw loot cards into the hero's pack. Only in an adventure. */
  | { op: 'loot'; amount: number; rare?: boolean }
  /** Raise (or lower, if negative) a hero's stat for a while. */
  | { op: 'modify'; stat: StatKey; amount: number; target: EffectTarget; duration: ModDuration }
  /** Heal at the start of the target's turn, for `turns` turns (or the rest of the battle if unset). */
  | { op: 'regen'; amount: number; target: EffectTarget; turns?: number }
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
  /** `count` = how many snags the face is worth (default 1). */
  | { kind: 'snag'; count?: number }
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
  kind: 'atk' | 'def' | 'ini' | 'skill' | 'counter';
  /**
   * The six faces. On a counter die, face i is the track step for value i + 1:
   * a skill face's effect fires when the counter reaches that value; a blank does nothing.
   */
  faces: [Face, Face, Face, Face, Face, Face];
}

/** Moments in a battle that can set off an innate ability or move a counter die. */
export type Trigger = 'awakened' | 'battle-start' | 'turn-start' | 'snag-banked' | 'meter-full' | 'foe-ko' | 'damaged' | 'round-end';

export interface TriggeredAbility {
  id: string;
  trigger: Trigger;
  /** Only the first time each battle. */
  once?: boolean;
  effect: EffectSpec;
}

/** A counter die is never rolled: it sits in a slot and tracks a value from 1 to 6. */
export interface CounterDef {
  /** Value it shows when the battle begins. */
  start: number;
  /** Where it sits on the hero mat (A, BP, L, …). */
  code: PlacementCode;
  /** Automatic changes. Players can also move it by hand with + and −. */
  triggers: { id: string; trigger: Trigger; once?: boolean; delta: number }[];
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
  /** Once rolled, the die's face must be used: it can't be kept for later, and applies itself at the end of the turn if you don't. */
  mandatory?: boolean;
  /** Set when the skill's die is a counter die (die.kind "counter"). */
  counter?: CounterDef;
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
  /** Token image id (see /api/art/<id>). Shown instead of the emblem when set. */
  art?: string;
  form: AttackForm;
  blurb: string;
  /** Starting stats. There is no cap: training can raise a stat as high as it goes. */
  stats: Record<StatKey, number>;
  /** The six faces of this hero's own initiative die, rolled at the start of each battle. */
  initiative: [number, number, number, number, number, number];
  /** How hard the hero is to play well, 1 (simple) to 4 (demanding), in a group and alone. */
  complexity: { coop: Complexity; solo: Complexity };
  innate: {
    name: string;
    text: string;
    upgradedName: string;
    upgradedText: string;
    /** What the innate does in play. Missing or empty = text only, applied by hand. */
    effects?: TriggeredAbility[];
    upgradedEffects?: TriggeredAbility[];
    /** Whether the awakened innate replaces the base abilities or adds to them. Default "add". */
    upgradedMode?: 'add' | 'replace';
  };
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
  /** Token image id (see /api/art/<id>). Shown instead of the emblem when set. */
  art?: string;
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

/** One option on an encounter card. The group votes on which to take. */
export interface EncounterChoiceDef {
  text: string;
  /** Whether this choice leads to a battle. A choice without one (an event) skips straight to the rewards. */
  battle: boolean;
  /** Threat multiplier: the battle is worth day × party size × threat points. Default 1. */
  threat?: number;
  /** Foes (by id) added to the front of the battle queue, on top of the threat budget. */
  foes?: string[];
  /** Anything else about the battle, applied by hand at the table. */
  setup?: string;
  rewards?: RewardDef;
}

/** What the party gets after a won battle (or straight away after a choice with no battle). */
export interface RewardDef {
  /** Counts toward completing the campaign and confronting the villain. */
  progress?: number;
  /** Training points, for every hero. */
  training?: number;
  /** Cards drawn from the loot deck into the party's spoils. */
  loot?: number;
  /** Cards drawn from the rare loot deck into the party's spoils. */
  rareLoot?: number;
}

export type EncounterDeck = 'general' | 'solo' | 'special' | 'boss';

export interface EncounterDef {
  id: string;
  version: string;
  title: string;
  /** general: every game. solo: only shuffled in for one hero. special and boss: not drawn yet. */
  deck: EncounterDeck;
  story: string;
  /** One to three choices. */
  choices: EncounterChoiceDef[];
  /** Day rewards, paid on top of the chosen option's rewards. */
  rewards?: RewardDef;
}

export interface LootDef {
  id: string;
  version: string;
  name: string;
  /** Rare loot has its own deck. */
  rare: boolean;
  text: string;
  /** Not used yet: loot is applied by hand from its text. */
  effect?: EffectSpec;
}
