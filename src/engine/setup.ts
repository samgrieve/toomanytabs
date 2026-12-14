import { HEROES, hero as heroDef, foe as foeDef, encounterPool, foePool, lootPool, snapshotDefs, withDefs } from '../content';
import { contentHash } from './rng';
import { Rng } from './rng';
import { deployHeroes, emit, placeFoe, type Ctx } from './rules';
import { MAX_BOARD_FOES } from './helpers';
import { DEFAULT_MAX_DAYS, DEFAULT_PROGRESS_GOAL, drawEncounter, newAdventure } from './day';
import type { ContentStamp, GameEvent, GameState, HeroUnit, PlayerId } from './types';

export interface NewGameOptions {
  gameId: string;
  seed: number;
  now: number;
  mode: 'sandbox' | 'adventure';
  /** Sandbox: the day the single battle is set on. Adventures always start on day 1. */
  day: number;
  /** Adventure only. */
  maxDays?: number;
  /** Adventure only: progress needed to finish the campaign. */
  progressGoal?: number;
  seats: { heroDefId: string; playerId: PlayerId }[];
  foeStepMs?: number;
}

/** How many copies of each foe go into the stacks (placeholder pool is small). */
const COPIES: Record<number, number> = { 1: 3, 5: 2, 20: 1 };

export function createGame(o: NewGameOptions): { state: GameState; events: GameEvent[] } {
  if (!o.seats.length) throw new Error('At least one hero is needed.');
  const defs = snapshotDefs(o.seats.map((x) => x.heroDefId));
  return withDefs(defs, () => createInner(o, defs));
}

function createInner(o: NewGameOptions, defs: NonNullable<GameState['defs']>): { state: GameState; events: GameEvent[] } {
  const units: GameState['units'] = {};
  const party: string[] = [];
  const content: ContentStamp[] = [];
  for (const seat of o.seats) {
    const d = heroDef(seat.heroDefId);
    const id = `hero-${d.id}`;
    if (units[id]) throw new Error(`${d.name} is already in the party.`);
    const h: HeroUnit = {
      id,
      side: 'hero',
      defId: d.id,
      name: d.name,
      color: d.color,
      form: d.form,
      trained: { hp: 0, dex: 0, atk: 0, def: 0 },
      hp: d.stats.hp,
      buffHp: 0,
      pos: null,
      ko: false,
      skills: Object.fromEntries(d.skills.map((sk) => [sk.id, { learned: !!sk.starting, spent: false }])),
      ready: [],
      stowed: [],
      snags: 0,
      innateUp: false,
      statuses: {},
      loot: [],
      training: 0,
    };
    units[id] = h;
    party.push(id);
    content.push({ kind: 'hero', id: d.id, name: d.name, version: d.version, hash: contentHash(d) });
  }
  for (const f of foePool())
    content.push({ kind: 'foe', id: f.id, name: f.name, version: f.version, hash: contentHash(f) });
  if (o.mode === 'adventure') {
    for (const e of encounterPool())
      content.push({ kind: 'encounter', id: e.id, name: e.title, version: e.version, hash: contentHash(e) });
    for (const l of lootPool()) content.push({ kind: 'loot', id: l.id, name: l.name, version: l.version, hash: contentHash(l) });
  }

  const rng = new Rng(o.seed);
  const stacks: GameState['stacks'] = { '1': [], '5': [], '20': [] };
  for (const f of foePool()) {
    if (f.points === 0) continue;
    const key = String(f.points) as '1' | '5' | '20';
    for (let i = 0; i < (COPIES[f.points] ?? 1); i++) stacks[key].push(f.id);
  }
  stacks['1'] = rng.shuffle(stacks['1']);
  stacks['5'] = rng.shuffle(stacks['5']);
  stacks['20'] = rng.shuffle(stacks['20']);

  const s: GameState = {
    gameId: o.gameId,
    mode: o.mode,
    createdAt: o.now,
    rng: 0,
    rollCounter: 0,
    eventSeq: 0,
    turnNo: 0,
    day: o.mode === 'adventure' ? 1 : o.day,
    maxDays: o.mode === 'adventure' ? (o.maxDays ?? DEFAULT_MAX_DAYS) : 10,
    seats: o.seats.map((x) => ({ heroId: `hero-${x.heroDefId}`, playerId: x.playerId })),
    party,
    units,
    stacks,
    battle: null,
    log: [],
    content,
    defs,
    result: null,
    endedAt: null,
    settings: { foeStepMs: o.foeStepMs ?? 750 },
  };
  const ctx: Ctx = { s, rng, events: [], now: o.now, actorPlayerId: null, revealed: null };
  emit(ctx, 'game_started', {
    mode: o.mode,
    day: s.day,
    seed: o.seed,
    seats: s.seats,
    heroes: o.seats.map((x) => x.heroDefId),
    partySize: party.length,
    ...(o.mode === 'adventure' ? { maxDays: s.maxDays, progressGoal: o.progressGoal ?? DEFAULT_PROGRESS_GOAL } : {}),
  });
  if (o.mode === 'adventure') {
    s.adventure = newAdventure(ctx, { progressGoal: o.progressGoal ?? DEFAULT_PROGRESS_GOAL });
    drawEncounter(ctx);
  } else startBattle(ctx, o.day * party.length);
  s.rng = rng.state;
  s.log.push(...ctx.events);
  return { state: s, events: ctx.events };
}

/**
 * Build a battle queue worth `threat` points (biggest foes first) and put the first foes on the board.
 * `extra` foes (by id) go at the front of the queue on top of the budget.
 */
export function startBattle(ctx: Ctx, threat: number, extra: string[] = []) {
  const s = ctx.s;
  const queue: string[] = [...extra];
  let left = threat;
  for (const pts of [20, 5, 1] as const) {
    const stack = s.stacks[String(pts) as '1' | '5' | '20'];
    while (left >= pts && stack.length) {
      queue.push(stack.shift()!);
      left -= pts;
    }
  }
  if (!queue.length && s.stacks['1'].length) queue.push(s.stacks['1'].shift()!);
  for (const id of s.party) s.units[id].pos = null;
  s.battle = {
    no: (s.battle?.no ?? 0) + 1,
    phase: 'deploy',
    round: 0,
    order: [],
    turnIndex: 0,
    queue,
    defeated: [],
    heroTurn: null,
    foeTurn: null,
    roundEndPending: false,
    result: null,
    threat,
    startedAt: ctx.now,
  };
  emit(ctx, 'battle_started', { threat, queueSize: queue.length, queuePoints: queue.map((id) => foeDef(id).points) });
  while (s.battle.queue.length && Object.values(s.units).filter((u) => u.side === 'foe' && u.pos && !u.defeated).length < MAX_BOARD_FOES) {
    placeFoe(ctx, s.battle.queue.shift()!, 'setup');
  }
  deployHeroes(s);
}

export const AVAILABLE_HEROES = () => Object.values(HEROES);
