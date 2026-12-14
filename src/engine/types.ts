import type { AttackForm, EffectSpec, Face, ModDuration, StatKey, TargetRule } from '../content/schema';
import type { ContentDefs } from '../content';

export type PlayerId = string;
export type UnitId = string;

/** Board: 4 lanes (col 0-3) × 4 rows. Rows 0-1 are the foe side (0 = back/ranged, 1 = front/melee),
 *  rows 2-3 the hero side (2 = front/melee, 3 = back/ranged). Any unit may stand on any free cell. */
export interface Pos {
  col: number;
  row: number;
}

export interface ArmorChip {
  value: number;
  source: 'def-die' | 'skill';
  label?: string;
}

export interface HeroSkillState {
  learned: boolean;
  spent: boolean;
  /** Current value of a counter die (1-6), while a battle is on. */
  counter?: number;
}

/** A temporary (or adventure-long) change to one of a hero's stats. */
export interface StatMod {
  stat: StatKey;
  amount: number;
  duration: ModDuration;
  label: string;
}

/** Healing at the start of each of the hero's turns. */
export interface Regen {
  amount: number;
  /** Turns left; unset = the rest of the battle. */
  turns?: number;
  label: string;
}

/** A skill face placed in the hero's Locked area (placement L), to use on a later turn. */
export interface LockedFace {
  skillId: string;
  label: string;
  icon: string;
  effect: EffectSpec;
  text: string;
}

export interface HeroUnit {
  id: UnitId;
  side: 'hero';
  defId: string;
  name: string;
  color: string;
  form: AttackForm;
  /** Trained bonus on top of the hero's starting stat. */
  trained: Record<StatKey, number>;
  hp: number;
  /** Buff HP: temporary extra HP, lost first (after Ready Defense dice). Not healable; cleared at battle end and on KO. */
  buffHp: number;
  pos: Pos | null;
  ko: boolean;
  skills: Record<string, HeroSkillState>;
  ready: ArmorChip[];
  stowed: ArmorChip[];
  snags: number;
  innateUp: boolean;
  statuses: Record<string, number>;
  /** Loot card ids the hero carries (at most MAX_LOOT). */
  loot: string[];
  /** Unspent training points. */
  training: number;
  /** "Once per battle" abilities that have already fired this battle. */
  triggered?: Record<string, number>;
  /** Stat changes from skills, with how long each lasts. */
  mods?: StatMod[];
  /** Healing over time. Cleared at the end of battle and on KO. */
  regen?: Regen[];
  /** Faces in the Locked area. Cleared at the end of battle. */
  locked?: LockedFace[];
}

export interface FoeUnit {
  id: UnitId;
  side: 'foe';
  defId: string;
  name: string;
  form: AttackForm;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  target: TargetRule;
  lane: number;
  pos: Pos | null;
  armor: ArmorChip[];
  statuses: Record<string, number>;
  defeated: boolean;
}

export type Unit = HeroUnit | FoeUnit;

/** Reference to one die a hero may roll this turn. */
export type DieRef =
  | { kind: 'atk'; index: number }
  | { kind: 'def'; index: number }
  | { kind: 'skill'; skillId: string };

export type RolledStatus = 'pending' | 'used' | 'banked' | 'slotted' | 'kept' | 'wasted';

export interface RolledDie {
  ref: DieRef;
  dieId: string;
  faceIndex: number;
  face: Face;
  status: RolledStatus;
  /** Set by a multiply face: this die's amounts are multiplied by it. */
  mult?: number;
}

/** Re-rolls granted by a re-roll face this turn. */
export interface RerollPool {
  skills: string[];
  left: number;
  label: string;
}

export interface HeroTurn {
  unitId: UnitId;
  startedAt: number;
  moved: number;
  targetId: UnitId | null;
  selected: DieRef[];
  rollId: number | null;
  rolled: RolledDie[] | null;
  struck: boolean;
  fallbackUsed: boolean;
  rerolls?: RerollPool[];
}

export interface FoeTurn {
  unitId: UnitId;
  startedAt: number;
  targetIds: UnitId[];
  path: Pos[];
  rollId: number | null;
  atkFaces: Face[] | null;
  defFaces: Face[] | null;
  resolved: boolean;
}

export type BattlePhase = 'deploy' | 'fight' | 'ended';

export interface Battle {
  no: number;
  phase: BattlePhase;
  round: number;
  /** Unit ids in turn order (top first). */
  order: UnitId[];
  turnIndex: number;
  /** Face-down foe def ids waiting to enter (top = index 0). */
  queue: string[];
  /** Units defeated this battle (for the defeated pile). */
  defeated: UnitId[];
  heroTurn: HeroTurn | null;
  foeTurn: FoeTurn | null;
  roundEndPending: boolean;
  result: 'win' | 'wipe' | null;
  threat: number;
  startedAt: number;
  /** Revived heroes who join the turn order at the start of the next round. */
  joining?: UnitId[];
}

export type StackKey = '1' | '5' | '20';

/** Where the party is in the day: the encounter card, its battle, then the two camp steps. */
export type DayStep = 'encounter' | 'battle' | 'lockpick' | 'camp';

export type CampPick = 'heal' | 'search' | 'scout';

export interface CampState {
  pick: CampPick | null;
  done: boolean;
  /** Search for loot: the loot given up, the six dice, and the cards drawn to choose one from. */
  search?: { discarded: string; faces: Face[]; drawn: string[] };
  /** Scout: the d6, which foe stack was looked at, and the foe on top of it. */
  scout?: { roll: number; stack: StackKey | null; seen: string | null };
}

export interface RewardsPaid {
  progress: number;
  training: number;
  loot: string[];
}

export interface Adventure {
  step: DayStep;
  /** The encounter card for today. */
  card: string;
  /** playerId → choice index. */
  votes: Record<PlayerId, number>;
  /** The choice the group made (after votes and any tie-break). */
  choice: number | null;
  /** The choices that tied, if the group's vote was settled at random. */
  tied: number[] | null;
  progress: number;
  progressGoal: number;
  encounterDeck: string[];
  encounterDiscard: string[];
  lootDeck: string[];
  rareLootDeck: string[];
  lootDiscard: string[];
  /** Loot won today, waiting for a hero to take it. Left-overs are discarded when the next day starts. */
  spoils: string[];
  /** What today's rewards paid out, once paid. */
  rewards: RewardsPaid | null;
  /** Heroes who have finished the lockpicking step. */
  lockpick: Record<UnitId, boolean>;
  camp: Record<UnitId, CampState>;
}

/**
 * A choice the table waits on before anything else happens:
 * - target: who an effect that fires on its own (or a revive) lands on.
 * - place: where a revived hero comes back onto the board.
 */
export type PendingChoice =
  | { kind: 'target'; chooser: UnitId; sourceId: UnitId; label: string; effect: EffectSpec; options: UnitId[] }
  | { kind: 'place'; chooser: UnitId; options: Pos[] };

export interface Seat {
  heroId: UnitId;
  playerId: PlayerId;
}

export interface GameEvent {
  /** Monotonic within the state timeline (rewinds on undo). */
  seq: number;
  ts: number;
  type: string;
  day: number;
  battleNo: number;
  round: number;
  turnNo: number;
  actorPlayerId: PlayerId | null;
  actorUnitId: UnitId | null;
  data: Record<string, unknown>;
}

export interface ContentStamp {
  kind: 'hero' | 'foe' | 'encounter' | 'loot';
  id: string;
  name: string;
  version: string;
  hash: string;
}

export interface GameState {
  gameId: string;
  mode: 'sandbox' | 'adventure';
  createdAt: number;
  rng: number;
  rollCounter: number;
  eventSeq: number;
  turnNo: number;
  day: number;
  maxDays: number;
  seats: Seat[];
  /** Hero unit ids in party order. */
  party: UnitId[];
  units: Record<UnitId, Unit>;
  /** Shuffled face-down foe stacks by point value. */
  stacks: Record<StackKey, string[]>;
  battle: Battle | null;
  /** Choices to make before play goes on; the first one is asked now. */
  pending?: PendingChoice[];
  /** The day cycle. Only in adventure games. */
  adventure?: Adventure;
  log: GameEvent[];
  content: ContentStamp[];
  /** The heroes and foes this game started with. Missing on saves from before the Workshop. */
  defs?: ContentDefs;
  result: 'win' | 'loss' | null;
  endedAt: number | null;
  settings: { foeStepMs: number };
}

// ----------------------------------------------------------------------------
// Actions
// ----------------------------------------------------------------------------

export type HeroAction =
  | { type: 'deploy'; unitId: UnitId; to: Pos }
  | { type: 'begin-battle' }
  | { type: 'move'; unitId: UnitId; to: Pos }
  | { type: 'target'; unitId: UnitId; targetId: UnitId | null }
  | { type: 'select-die'; unitId: UnitId; die: DieRef }
  | { type: 'deselect-die'; unitId: UnitId; die: DieRef }
  | { type: 'roll'; unitId: UnitId }
  | { type: 'strike'; unitId: UnitId }
  | { type: 'slot-armor'; unitId: UnitId; rolledIndex: number }
  | { type: 'use-face'; unitId: UnitId; rolledIndex: number; targetId?: UnitId }
  | { type: 'keep-face'; unitId: UnitId; rolledIndex: number }
  /** Spend a re-roll from a re-roll face on one of this turn's skill dice. */
  | { type: 'reroll'; unitId: UnitId; rolledIndex: number }
  /** Use a face from the Locked area. */
  | { type: 'use-locked'; unitId: UnitId; index: number; targetId?: UnitId }
  /** Answer the first pending choice. */
  | { type: 'choose'; targetId?: UnitId; to?: Pos }
  | { type: 'fallback'; unitId: UnitId; skillId: string; targetId?: UnitId }
  | { type: 'drop-armor'; unitId: UnitId; slot: 'ready' | 'stowed'; index: number }
  /** Move a counter die up or down by hand. Allowed at any time during the battle. */
  | { type: 'counter'; unitId: UnitId; skillId: string; delta: number }
  | { type: 'end-turn'; unitId: UnitId }
  | { type: 'takeover'; heroId: UnitId; playerId: PlayerId };

export type DayAction =
  | { type: 'vote'; choice: number }
  | { type: 'lockpick-done'; unitId: UnitId }
  | { type: 'camp-heal'; unitId: UnitId }
  | { type: 'camp-search'; unitId: UnitId; discard: number }
  | { type: 'search-keep'; unitId: UnitId; index: number }
  | { type: 'camp-scout'; unitId: UnitId }
  | { type: 'scout-look'; unitId: UnitId; stack: StackKey }
  | { type: 'scout-place'; unitId: UnitId; bottom: boolean }
  | { type: 'take-spoils'; unitId: UnitId; index: number }
  | { type: 'discard-loot'; unitId: UnitId; index: number }
  | { type: 'next-day' }
  /** The party gives up the adventure. */
  | { type: 'concede' };

export type TweakAction =
  | { type: 'tweak-hp'; unitId: UnitId; delta: number }
  | { type: 'tweak-snags'; unitId: UnitId; delta: number }
  | { type: 'tweak-move'; unitId: UnitId; to: Pos }
  | { type: 'tweak-clear-armor'; unitId: UnitId }
  | { type: 'tweak-buff'; unitId: UnitId; delta: number };

export type SystemAction =
  | { type: 'foe-begin' }
  | { type: 'foe-roll' }
  | { type: 'foe-resolve' }
  | { type: 'end-round' };

export type Action = HeroAction | DayAction | TweakAction | SystemAction;

export const SYSTEM: PlayerId = '@system';

export interface Actor {
  playerId: PlayerId;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
  irreversible: boolean;
  /** Human reason shown when undo is blocked, e.g. "rolled 4 dice". */
  lockReason?: string;
}
