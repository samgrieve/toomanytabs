import type { AttackForm, Face, StatKey, TargetRule } from '../content/schema';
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
  /** "Once per battle" abilities that have already fired this battle. */
  triggered?: Record<string, number>;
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
}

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
  stacks: Record<'1' | '5' | '20', string[]>;
  battle: Battle | null;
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
  | { type: 'fallback'; unitId: UnitId; skillId: string; targetId?: UnitId }
  | { type: 'drop-armor'; unitId: UnitId; slot: 'ready' | 'stowed'; index: number }
  /** Move a counter die up or down by hand. Allowed at any time during the battle. */
  | { type: 'counter'; unitId: UnitId; skillId: string; delta: number }
  | { type: 'end-turn'; unitId: UnitId }
  | { type: 'takeover'; heroId: UnitId; playerId: PlayerId };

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

export type Action = HeroAction | TweakAction | SystemAction;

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
