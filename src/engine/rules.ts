import type { EffectSpec, EffectTarget, Face, Trigger, TriggeredAbility } from '../content/schema';
import { hero as heroDef, foe as foeDef, die as dieDef, initiativeDieId, withDefs } from '../content';
import { ATTACK_DIE, DEFENSE_DIE, dieExpectation, faceValue, rollDie } from './dice';
import { COLS, ROW, boardUnits, distances, isAdjacent, key, samePos, shortestPath, strikeCells, unitAt } from './grid';
import {
  ATTRITION_FROM_ROUND,
  AWAKEN_COST,
  FALLBACK_MAX,
  LOG_CAP,
  MAX_BOARD_FOES,
  READY_SLOTS,
  dexterityLeft,
  boardFoes,
  boardHeroes,
  currentUnitId,
  diagonalAllowed,
  fail,
  RuleError,
  getFoe,
  getHero,
  inStrikeRange,
  isOnBoard,
  maxHp,
  rollableDice,
  sameDie,
  seatOf,
  stat,
  unitName,
} from './helpers';
import { Rng } from './rng';
import { afterBattle, isDayAction, reduceDay } from './day';
import {
  SYSTEM,
  type Action,
  type Actor,
  type ApplyResult,
  type DieRef,
  type FoeUnit,
  type GameEvent,
  type GameState,
  type HeroUnit,
  type Pos,
  type Unit,
  type UnitId,
} from './types';

export interface Ctx {
  s: GameState;
  rng: Rng;
  events: GameEvent[];
  now: number;
  actorPlayerId: string | null;
  revealed: string | null;
}

/** Set when the acting unit falls mid-turn; the turn advances once the dust settles. */
const pendingAdvance = new WeakSet<Ctx>();

export function emit(ctx: Ctx, type: string, data: Record<string, unknown>, actorUnitId: UnitId | null = null) {
  const s = ctx.s;
  const ev: GameEvent = {
    seq: ++s.eventSeq,
    ts: ctx.now,
    type,
    day: s.day,
    battleNo: s.battle?.no ?? 0,
    round: s.battle?.round ?? 0,
    turnNo: s.turnNo,
    actorPlayerId: actorUnitId && s.units[actorUnitId]?.side === 'hero' ? seatOf(s, actorUnitId) : ctx.actorPlayerId,
    actorUnitId,
    data,
  };
  ctx.events.push(ev);
}

// ----------------------------------------------------------------------------
// Public entry
// ----------------------------------------------------------------------------

const ROLL_REASON: Partial<Record<Action['type'], string>> = {
  'begin-battle': 'initiative was rolled',
  roll: 'dice were rolled',
  'foe-roll': 'a foe rolled its dice',
};

export function apply(state: GameState, action: Action, actor: Actor, now: number): ApplyResult {
  return withDefs(state.defs, () => applyInner(state, action, actor, now));
}

function applyInner(state: GameState, action: Action, actor: Actor, now: number): ApplyResult {
  const s: GameState = structuredClone(state);
  const rng = new Rng(s.rng);
  const ctx: Ctx = { s, rng, events: [], now, actorPlayerId: actor.playerId === SYSTEM ? null : actor.playerId, revealed: null };
  if (s.result) fail('This game is over.');
  authorize(s, action, actor);
  reduce(ctx, action, actor);
  s.rng = rng.state;
  s.log.push(...ctx.events);
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
  const rolled = rng.draws > 0;
  return {
    state: s,
    events: ctx.events,
    irreversible: rolled || !!ctx.revealed,
    lockReason: ctx.revealed ?? (rolled ? ROLL_REASON[action.type] ?? 'dice were rolled' : undefined),
  };
}

/** The next automatic step (foe turns, round ends), or null if players must act. */
export function nextAutoAction(s: GameState): Action | null {
  return withDefs(s.defs, () => nextAutoInner(s));
}

function nextAutoInner(s: GameState): Action | null {
  const b = s.battle;
  if (!b || b.phase !== 'fight' || b.result || s.result) return null;
  if (b.roundEndPending) return { type: 'end-round' };
  const id = b.order[b.turnIndex];
  const u = id ? s.units[id] : undefined;
  if (!u || u.side !== 'foe') return null;
  if (!b.foeTurn) return { type: 'foe-begin' };
  if (b.foeTurn.rollId === null) return { type: 'foe-roll' };
  return { type: 'foe-resolve' };
}

// ----------------------------------------------------------------------------
// Permissions
// ----------------------------------------------------------------------------

function authorize(s: GameState, action: Action, actor: Actor) {
  const isSystem = actor.playerId === SYSTEM;
  const system = ['foe-begin', 'foe-roll', 'foe-resolve', 'end-round'];
  if (system.includes(action.type)) {
    if (!isSystem) fail('Only the table runs foe turns.');
    return;
  }
  if (isSystem) fail('System cannot take player actions.');
  const seated = s.seats.some((x) => x.playerId === actor.playerId);
  if (!seated) fail('You are not seated in this game.');
  if (isDayAction(action)) {
    if ('unitId' in action && seatOf(s, action.unitId) !== actor.playerId)
      fail(`${unitName(s, action.unitId)} is controlled by another player.`);
    return;
  }
  switch (action.type) {
    case 'begin-battle':
    case 'takeover':
    case 'tweak-hp':
    case 'tweak-snags':
    case 'tweak-move':
    case 'tweak-clear-armor':
    case 'tweak-buff':
      return;
    default: {
      const unitId = (action as { unitId: UnitId }).unitId;
      if (seatOf(s, unitId) !== actor.playerId) fail(`${unitName(s, unitId)} is controlled by another player.`);
      if (action.type === 'deploy') return;
      if (action.type === 'drop-armor') return;
      if (action.type === 'counter') return;
      if (currentUnitId(s) !== unitId) fail(`It is not ${unitName(s, unitId)}'s turn.`);
    }
  }
}

// ----------------------------------------------------------------------------
// Reducer
// ----------------------------------------------------------------------------

function reduce(ctx: Ctx, action: Action, actor: Actor) {
  const s = ctx.s;
  const b = s.battle;
  if (isDayAction(action)) return reduceDay(ctx, action);
  switch (action.type) {
    case 'deploy': {
      if (!b || b.phase !== 'deploy') fail('Heroes can only be placed before the battle begins.');
      const h = getHero(s, action.unitId);
      if (action.to.row < ROW.heroFront) fail('Heroes start on the hero side of the board.');
      const occ = unitAt(s, action.to);
      if (occ && occ.id !== h.id) {
        if (occ.side !== 'hero') fail('That space is taken.');
        occ.pos = h.pos; // swap places with a party member
      }
      const from = h.pos;
      h.pos = { ...action.to };
      emit(ctx, 'deployed', { from, to: h.pos }, h.id);
      return;
    }

    case 'begin-battle': {
      if (!b || b.phase !== 'deploy') fail('The battle has already begun.');
      beginBattle(ctx);
      return;
    }

    case 'move': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (t.rolled) fail('You cannot move after rolling.');
      const diag = diagonalAllowed(s);
      const dist = distances(s, h.pos!, h.id, diag).get(key(action.to));
      if (dist === undefined || dist === 0) fail('No route to that space.');
      if (dist > dexterityLeft(h, t)) fail(`That costs ${dist} Dexterity; you have ${dexterityLeft(h, t)} left.`);
      const from = h.pos;
      h.pos = { ...action.to };
      t.moved += dist;
      if (t.targetId) {
        const tgt = s.units[t.targetId];
        if (tgt && !inStrikeRange(s, h, tgt)) t.targetId = null;
      }
      emit(ctx, 'moved', { from, to: h.pos, cost: dist }, h.id);
      return;
    }

    case 'target': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (t.rolled) fail('Choose your target before rolling.');
      if (action.targetId === null) {
        t.targetId = null;
        return;
      }
      const f = getFoe(s, action.targetId);
      if (!isOnBoard(f)) fail('That foe is not on the board.');
      if (!inStrikeRange(s, h, f)) fail(`${f.name} is out of reach. Melee heroes must stand next to their target.`);
      t.targetId = f.id;
      emit(ctx, 'targeted', { targetId: f.id }, h.id);
      return;
    }

    case 'select-die': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (t.rolled) fail('You have already rolled this turn.');
      if (dexterityLeft(h, t) <= 0) fail('No Dexterity left to roll more dice.');
      if (!rollableDice(h).some((d) => sameDie(d, action.die))) fail('That die is not available.');
      if (t.selected.some((d) => sameDie(d, action.die))) fail('Already selected.');
      t.selected.push(action.die);
      return;
    }

    case 'deselect-die': {
      const { t } = heroTurn(ctx, action.unitId);
      if (t.rolled) fail('You have already rolled this turn.');
      t.selected = t.selected.filter((d) => !sameDie(d, action.die));
      return;
    }

    case 'roll': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (t.rolled) fail('You have already rolled this turn.');
      if (t.selected.length === 0) fail('Pick at least one die to roll.');
      t.rollId = ++s.rollCounter;
      t.rolled = t.selected.map((ref) => {
        const def = refDie(h, ref);
        const r = rollDie(ctx.rng, def);
        return { ref, dieId: def.id, faceIndex: r.faceIndex, face: r.face, status: 'pending' as const };
      });
      emit(
        ctx,
        'dice_rolled',
        { purpose: 'turn', rollId: t.rollId, dice: t.rolled.map((r) => diceRecord(r.dieId, r.faceIndex, r.face)) },
        h.id,
      );
      // Snags on Attack/Defense dice bank automatically; blanks are wasted.
      for (const r of t.rolled) {
        if (r.face.kind === 'blank') r.status = 'wasted';
        else if (r.face.kind === 'snag' && r.ref.kind !== 'skill') r.status = bankSnag(ctx, h) ? 'banked' : 'wasted';
      }
      return;
    }

    case 'strike': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (!t.rolled) fail('Roll first.');
      if (t.struck) fail('You have already struck this turn.');
      const atk = t.rolled.filter((r) => r.face.kind === 'atk' && r.status === 'pending');
      const total = atk.reduce((a, r) => a + faceValue(r.face), 0);
      if (total <= 0) fail('No attack damage to deal.');
      if (!t.targetId) fail('Choose a target first.');
      const f = getFoe(s, t.targetId);
      if (!isOnBoard(f) || !inStrikeRange(s, h, f)) fail('Your target is out of reach.');
      for (const r of atk) r.status = 'used';
      t.struck = true;
      emit(ctx, 'attack', { targetId: f.id, rolled: total }, h.id);
      dealDamage(ctx, h.id, f.id, total, 'attack');
      checkBattleEnd(ctx);
      return;
    }

    case 'slot-armor': {
      const { h, t } = heroTurn(ctx, action.unitId);
      const r = t.rolled?.[action.rolledIndex];
      if (!r || r.face.kind !== 'def' || r.status !== 'pending') fail('That die cannot be slotted.');
      if (h.ready.length >= READY_SLOTS) fail('Your Ready slots are full. Drop a die first.');
      h.ready.push({ value: r.face.value, source: 'def-die' });
      r.status = 'slotted';
      emit(ctx, 'armor_gained', { amount: r.face.value, source: 'def-die' }, h.id);
      return;
    }

    case 'use-face': {
      const { h, t } = heroTurn(ctx, action.unitId);
      const r = t.rolled?.[action.rolledIndex];
      if (!r || r.status !== 'pending') fail('That die has already been resolved.');
      if (r.ref.kind !== 'skill') fail('Only skill dice are used this way.');
      const skillId = r.ref.skillId;
      if (r.face.kind === 'snag') {
        if (!bankSnag(ctx, h)) fail('Your fallback meter is full.');
        r.status = 'banked';
      } else if (r.face.kind === 'skill') {
        emit(ctx, 'skill_used', { skillId, dieId: r.dieId, faceIndex: r.faceIndex, label: r.face.label }, h.id);
        applyEffect(ctx, r.face.effect, h, action.targetId ?? null, r.face.label);
        r.status = 'used';
      } else fail('Nothing to use on that face.');
      h.skills[skillId].spent = true;
      checkBattleEnd(ctx);
      return;
    }

    case 'keep-face': {
      const { t } = heroTurn(ctx, action.unitId);
      const r = t.rolled?.[action.rolledIndex];
      if (!r || r.status !== 'pending' || r.ref.kind !== 'skill') fail('Nothing to keep.');
      r.status = 'kept';
      return;
    }

    case 'fallback': {
      const { h, t } = heroTurn(ctx, action.unitId);
      if (t.fallbackUsed) fail('Only one fallback per turn.');
      if (action.skillId === 'awaken') {
        if (h.innateUp) fail('Innate already awakened.');
        if (h.snags < AWAKEN_COST) fail(`Awakening costs ${AWAKEN_COST} snags.`);
        h.snags -= AWAKEN_COST;
        h.innateUp = true;
        t.fallbackUsed = true;
        emit(ctx, 'innate_awakened', { cost: AWAKEN_COST }, h.id);
        return;
      }
      const sk = heroDef(h.defId).fallback.find((x) => x.id === action.skillId);
      if (!sk) fail('Unknown fallback skill.');
      if (h.snags < sk.cost) fail(`${sk.name} costs ${sk.cost} snags; you have ${h.snags}.`);
      h.snags -= sk.cost;
      t.fallbackUsed = true;
      emit(ctx, 'fallback_used', { skillId: sk.id, cost: sk.cost }, h.id);
      applyEffect(ctx, sk.effect, h, action.targetId ?? null, sk.name);
      checkBattleEnd(ctx);
      return;
    }

    case 'drop-armor': {
      const h = getHero(s, action.unitId);
      const list = action.slot === 'ready' ? h.ready : h.stowed;
      if (!list[action.index]) fail('Nothing there.');
      const [chip] = list.splice(action.index, 1);
      emit(ctx, 'armor_dropped', { value: chip.value, slot: action.slot }, h.id);
      return;
    }

    case 'counter': {
      const h = getHero(s, action.unitId);
      if (!b || b.phase !== 'fight') fail('Counter dice are used during a battle.');
      if (h.ko) fail(`${h.name} is knocked out.`);
      const node = heroDef(h.defId).skills.find((x) => x.id === action.skillId);
      const st = h.skills[action.skillId];
      if (!node?.counter || !st?.learned || st.counter === undefined) fail('That counter die isn’t in play.');
      if (!Number.isInteger(action.delta) || action.delta === 0) fail('Change it by a whole number.');
      moveCounter(ctx, h, node.id, action.delta, 'hand', true);
      checkBattleEnd(ctx);
      return;
    }

    case 'end-turn': {
      const { h, t } = heroTurn(ctx, action.unitId);
      let wasted = 0;
      for (const r of t.rolled ?? []) {
        if (r.status !== 'pending') continue;
        if (r.ref.kind === 'skill') r.status = 'kept';
        else {
          r.status = 'wasted';
          wasted++;
        }
      }
      emit(
        ctx,
        'turn_ended',
        { durationMs: ctx.now - t.startedAt, moved: t.moved, diceRolled: t.rolled?.length ?? 0, wasted },
        h.id,
      );
      advanceTurn(ctx);
      return;
    }

    case 'takeover': {
      const seat = s.seats.find((x) => x.heroId === action.heroId);
      if (!seat) fail('No such seat.');
      if (action.playerId !== actor.playerId) fail('You can only take a hero over for yourself.');
      const from = seat.playerId;
      seat.playerId = action.playerId;
      emit(ctx, 'takeover', { heroId: action.heroId, from, to: action.playerId }, null);
      return;
    }

    // ---- Table tweaks (logged, undoable, never random) ----
    case 'tweak-hp': {
      const u = s.units[action.unitId];
      if (!u) fail('No such unit.');
      const before = u.hp;
      const cap = u.side === 'hero' ? maxHp(u) : u.maxHp;
      u.hp = Math.max(0, Math.min(cap, u.hp + action.delta));
      emit(ctx, 'tweak', { what: 'hp', unitId: u.id, before, after: u.hp }, null);
      if (u.hp === 0) knockOut(ctx, u, null);
      else if (u.side === 'hero' && u.ko && u.hp > 0 && s.battle?.phase !== 'fight') u.ko = false;
      checkBattleEnd(ctx);
      return;
    }
    case 'tweak-snags': {
      const h = getHero(s, action.unitId);
      const before = h.snags;
      h.snags = Math.max(0, Math.min(FALLBACK_MAX, h.snags + action.delta));
      emit(ctx, 'tweak', { what: 'snags', unitId: h.id, before, after: h.snags }, null);
      return;
    }
    case 'tweak-move': {
      const u = s.units[action.unitId];
      if (!u || !isOnBoard(u)) fail('That unit is not on the board.');
      if (unitAt(s, action.to)) fail('That space is taken.');
      const from = u.pos;
      u.pos = { ...action.to };
      emit(ctx, 'tweak', { what: 'move', unitId: u.id, from, to: u.pos }, null);
      return;
    }
    case 'tweak-clear-armor': {
      const u = s.units[action.unitId];
      if (!u) fail('No such unit.');
      if (u.side === 'hero') u.ready = [];
      else u.armor = [];
      emit(ctx, 'tweak', { what: 'clear-armor', unitId: u.id }, null);
      return;
    }
    case 'tweak-buff': {
      const h = getHero(s, action.unitId);
      if (h.ko) fail(`${h.name} is knocked out.`);
      const before = h.buffHp ?? 0;
      h.buffHp = Math.max(0, before + action.delta);
      emit(ctx, 'tweak', { what: 'buff', unitId: h.id, before, after: h.buffHp }, null);
      return;
    }

    // ---- System steps ----
    case 'foe-begin':
      foeBegin(ctx);
      return;
    case 'foe-roll':
      foeRoll(ctx);
      return;
    case 'foe-resolve':
      foeResolve(ctx);
      return;
    case 'end-round':
      endRound(ctx);
      return;
  }
}

// ----------------------------------------------------------------------------
// Hero helpers
// ----------------------------------------------------------------------------

function heroTurn(ctx: Ctx, unitId: UnitId) {
  const s = ctx.s;
  const t = s.battle?.heroTurn;
  if (!t || t.unitId !== unitId) fail(`It is not ${unitName(s, unitId)}'s turn.`);
  const h = getHero(s, unitId);
  return { h, t };
}

function refDie(h: HeroUnit, ref: DieRef) {
  if (ref.kind === 'atk') return ATTACK_DIE;
  if (ref.kind === 'def') return DEFENSE_DIE;
  const node = heroDef(h.defId).skills.find((x) => x.id === ref.skillId);
  if (!node) fail('Unknown skill die.');
  return node.die;
}

function diceRecord(dieId: string, faceIndex: number, face: Face) {
  const exp = dieExpectation(dieDef(dieId));
  return {
    dieId,
    kind: dieDef(dieId).kind,
    faceIndex,
    face: face.kind,
    value: faceValue(face),
    expected: Math.round(exp.value * 1000) / 1000,
    snagChance: Math.round(exp.snag * 1000) / 1000,
  };
}

function bankSnag(ctx: Ctx, h: HeroUnit): boolean {
  if (h.snags >= FALLBACK_MAX) return false;
  h.snags++;
  emit(ctx, 'snag_banked', { count: 1, total: h.snags }, h.id);
  fireTriggers(ctx, h, 'snag-banked');
  if (h.snags === FALLBACK_MAX) fireTriggers(ctx, h, 'meter-full');
  return true;
}

// ----------------------------------------------------------------------------
// Innate abilities and counter dice (data-driven triggers)
// ----------------------------------------------------------------------------

/** Innate abilities active for this hero right now. */
function innateAbilities(h: HeroUnit): TriggeredAbility[] {
  const inn = heroDef(h.defId).innate;
  const base = inn.effects ?? [];
  if (!h.innateUp) return base;
  const up = inn.upgradedEffects ?? [];
  return inn.upgradedMode === 'replace' ? up : [...base, ...up];
}

const firing = new WeakMap<Ctx, Set<string>>();

/** Run every innate ability and counter-die trigger of `h` that listens for `trigger`. */
function fireTriggers(ctx: Ctx, h: HeroUnit, trigger: Trigger) {
  if (!ctx.s.battle || h.ko) return;
  let active = firing.get(ctx);
  if (!active) firing.set(ctx, (active = new Set()));
  const key = `${h.id}:${trigger}`;
  if (active.has(key)) return; // an ability can't set itself off
  active.add(key);
  try {
    const def = heroDef(h.defId);
    const once = (id: string) => {
      h.triggered ??= {};
      if (h.triggered[id]) return false;
      h.triggered[id] = 1;
      return true;
    };
    for (const a of innateAbilities(h)) {
      if (a.trigger !== trigger || h.ko) continue;
      if (a.once && !once(`innate:${a.id}`)) continue;
      emit(ctx, 'innate_triggered', { abilityId: a.id, trigger, name: h.innateUp ? def.innate.upgradedName : def.innate.name }, h.id);
      tryEffect(ctx, a.effect, h, def.innate.name);
    }
    for (const node of def.skills) {
      const st = h.skills[node.id];
      if (!node.counter || st?.counter === undefined) continue;
      for (const t of node.counter.triggers) {
        if (t.trigger !== trigger || h.ko) continue;
        if (t.once && !once(`counter:${node.id}:${t.id}`)) continue;
        moveCounter(ctx, h, node.id, t.delta, trigger, false);
      }
    }
  } finally {
    active.delete(key);
  }
}

/** Effects set off automatically quietly do nothing if they have no valid target. */
function tryEffect(ctx: Ctx, e: EffectSpec, h: HeroUnit, label: string) {
  try {
    applyEffect(ctx, e, h, null, label);
  } catch (err) {
    if (!(err instanceof RuleError)) throw err;
    emit(ctx, 'effect_fizzled', { label, reason: err.message }, h.id);
  }
}

/** Counter dice start each battle at their starting value. */
function initCounters(h: HeroUnit) {
  for (const node of heroDef(h.defId).skills) {
    const st = h.skills[node.id];
    if (node.counter && st?.learned) st.counter = Math.min(6, Math.max(1, node.counter.start));
  }
}

function moveCounter(ctx: Ctx, h: HeroUnit, skillId: string, delta: number, cause: string, strict: boolean) {
  const node = heroDef(h.defId).skills.find((x) => x.id === skillId)!;
  const st = h.skills[skillId];
  const before = st.counter ?? node.counter!.start;
  const after = Math.min(6, Math.max(1, before + delta));
  if (after === before) {
    if (strict) fail(`${node.name} is already at ${before}.`);
    return;
  }
  st.counter = after;
  emit(ctx, 'counter_changed', { skillId, before, after, cause }, h.id);
  const step = node.die.faces[after - 1];
  if (step?.kind === 'skill') tryEffect(ctx, step.effect, h, `${node.name} ${after}`);
}

// ----------------------------------------------------------------------------
// Effects, damage, healing
// ----------------------------------------------------------------------------

function applyEffect(ctx: Ctx, e: EffectSpec, src: HeroUnit, chosen: UnitId | null, label: string) {
  const s = ctx.s;
  switch (e.op) {
    case 'damage': {
      const targets = resolveTargets(ctx, e.target, src, chosen);
      if (targets.length === 0) fail(`${label}: no valid target.`);
      for (const id of targets) dealDamage(ctx, src.id, id, e.amount, 'skill', e.pierce);
      return;
    }
    case 'heal': {
      const targets = resolveTargets(ctx, e.target, src, chosen);
      if (targets.length === 0) fail(`${label}: no hero to heal.`);
      for (const id of targets) heal(ctx, src.id, id, e.amount, 'skill');
      return;
    }
    case 'buff': {
      if (e.target !== 'self' && e.target !== 'any-hero' && e.target !== 'all-heroes') fail(`${label}: Buff HP only goes to heroes.`);
      const targets = resolveTargets(ctx, e.target, src, chosen);
      if (targets.length === 0) fail(`${label}: no hero to buff.`);
      for (const id of targets) gainBuff(ctx, src.id, id, e.amount, label);
      return;
    }
    case 'snag': {
      for (let i = 0; i < e.amount; i++) bankSnag(ctx, src);
      return;
    }
    case 'status': {
      for (const id of resolveTargets(ctx, e.target, src, chosen)) {
        const u = s.units[id];
        u.statuses[e.status] = (u.statuses[e.status] ?? 0) + e.stacks;
        emit(ctx, 'status_applied', { targetId: id, status: e.status, stacks: e.stacks }, src.id);
      }
      return;
    }
    case 'none':
      return;
    case 'hook':
      fail(`Custom ability "${e.id}" is not implemented yet.`);
    case 'custom':
      fail(`${label} isn't coded yet: "${e.text}". Use Table tweak to apply it by hand.`);
  }
}

function resolveTargets(ctx: Ctx, target: EffectTarget, src: HeroUnit, chosen: UnitId | null): UnitId[] {
  const s = ctx.s;
  const t = s.battle?.heroTurn;
  switch (target) {
    case 'target': {
      if (!t?.targetId) fail('Choose a target first.');
      const f = s.units[t.targetId];
      if (!f || !isOnBoard(f)) fail('Your target is gone.');
      return [f.id];
    }
    case 'self':
      return [src.id];
    case 'any-hero': {
      const id = chosen ?? src.id;
      const h = getHero(s, id);
      if (h.ko) fail(`${h.name} is knocked out.`);
      return [id];
    }
    case 'any-foe': {
      const id = chosen ?? t?.targetId;
      if (!id) fail('Pick a foe for this.');
      const f = getFoe(s, id);
      if (!isOnBoard(f)) fail('That foe is not on the board.');
      return [id];
    }
    case 'all-heroes':
      return boardHeroes(s).map((h) => h.id);
    case 'all-foes':
      return boardFoes(s).map((f) => f.id);
    case 'adjacent-foes':
      return boardFoes(s)
        .filter((f) => src.pos && f.pos && isAdjacent(src.pos, f.pos, diagonalAllowed(s)))
        .map((f) => f.id);
  }
  return [];
}

type DamageKind = 'attack' | 'skill' | 'foe-attack' | 'foe-skill' | 'attrition';

export function dealDamage(ctx: Ctx, sourceId: UnitId | null, targetId: UnitId, amount: number, kind: DamageKind, pierce = false) {
  const s = ctx.s;
  const u = s.units[targetId];
  if (!u || !isOnBoard(u) || amount <= 0) return;
  let rest = amount;
  let absorbed = 0;
  if (!pierce && kind !== 'attrition') {
    const chips = u.side === 'hero' ? u.ready : u.armor;
    chips.sort((a, b) => a.value - b.value);
    while (rest > 0 && chips.length) {
      const c = chips[0];
      const take = Math.min(c.value, rest);
      c.value -= take;
      rest -= take;
      absorbed += take;
      if (c.value <= 0) chips.shift();
    }
  }
  // Buff HP goes next, whatever the damage kind: pierce and attrition skip Defense dice, not Buff HP.
  let buffAbsorbed = 0;
  if (u.side === 'hero' && (u.buffHp ?? 0) > 0) {
    buffAbsorbed = Math.min(u.buffHp, rest);
    u.buffHp -= buffAbsorbed;
    rest -= buffAbsorbed;
  }
  const dealt = Math.min(rest, u.hp);
  u.hp -= dealt;
  const src = sourceId ? s.units[sourceId] : null;
  emit(
    ctx,
    'damage',
    {
      sourceId,
      sourceSide: src?.side ?? null,
      sourceDefId: src?.defId ?? null,
      sourcePlayerId: src?.side === 'hero' ? seatOf(s, src.id) : null,
      targetId,
      targetSide: u.side,
      targetDefId: u.defId,
      targetPlayerId: u.side === 'hero' ? seatOf(s, u.id) : null,
      amount,
      absorbed,
      buffAbsorbed,
      dealt,
      overkill: Math.max(0, rest - dealt),
      kind,
    },
    sourceId && src?.side === 'hero' ? sourceId : null,
  );
  if (u.hp <= 0) knockOut(ctx, u, sourceId);
  if (u.side === 'hero' && dealt > 0 && !u.ko) fireTriggers(ctx, u, 'damaged');
  if (u.side === 'foe' && u.defeated && src?.side === 'hero' && !src.ko) fireTriggers(ctx, src, 'foe-ko');
}

function gainBuff(ctx: Ctx, sourceId: UnitId, targetId: UnitId, amount: number, label: string) {
  const s = ctx.s;
  const h = getHero(s, targetId);
  if (h.ko || amount <= 0) return;
  h.buffHp = (h.buffHp ?? 0) + amount;
  emit(
    ctx,
    'buff_gained',
    { targetId, targetPlayerId: seatOf(s, targetId), amount, total: h.buffHp, label },
    s.units[sourceId]?.side === 'hero' ? sourceId : null,
  );
}

function heal(ctx: Ctx, sourceId: UnitId, targetId: UnitId, amount: number, kind: string) {
  const s = ctx.s;
  const h = getHero(s, targetId);
  if (h.ko) return;
  const before = h.hp;
  h.hp = Math.min(maxHp(h), h.hp + amount);
  emit(
    ctx,
    'healed',
    { targetId, targetPlayerId: seatOf(s, targetId), amount, effective: h.hp - before, kind },
    s.units[sourceId]?.side === 'hero' ? sourceId : null,
  );
}

function knockOut(ctx: Ctx, u: Unit, byId: UnitId | null) {
  const s = ctx.s;
  const b = s.battle;
  const by = byId ? s.units[byId] : null;
  if (u.side === 'hero') {
    if (u.ko) return;
    u.ko = true;
    u.hp = 0;
    u.ready = [];
    u.buffHp = 0;
    u.snags = 0;
    emit(ctx, 'ko', { heroId: u.id, heroDefId: u.defId, playerId: seatOf(s, u.id), byId, byDefId: by?.defId ?? null }, null);
  } else {
    if (u.defeated) return;
    u.defeated = true;
    u.hp = 0;
    u.armor = [];
    b?.defeated.push(u.id);
    emit(
      ctx,
      'foe_defeated',
      {
        foeId: u.id,
        foeDefId: u.defId,
        points: foeDef(u.defId).points,
        byId,
        byDefId: by?.defId ?? null,
        byPlayerId: by?.side === 'hero' ? seatOf(s, by.id) : null,
      },
      by?.side === 'hero' ? by.id : null,
    );
  }
  u.pos = null;
  if (b) {
    const idx = b.order.indexOf(u.id);
    if (idx >= 0) {
      b.order.splice(idx, 1);
      if (idx < b.turnIndex) b.turnIndex--;
      else if (idx === b.turnIndex) {
        // The acting unit fell on its own turn: the next unit now sits at turnIndex.
        b.heroTurn = null;
        b.foeTurn = null;
        b.turnIndex--;
        if (b.phase === 'fight' && !b.roundEndPending) pendingAdvance.add(ctx);
      }
    }
  }
}

function checkBattleEnd(ctx: Ctx): boolean {
  const s = ctx.s;
  const b = s.battle;
  if (!b || b.phase !== 'fight' || b.result) return !!b?.result;
  const heroesUp = s.party.some((id) => !(s.units[id] as HeroUnit).ko);
  const foesUp = boardFoes(s).length > 0 || b.queue.length > 0;
  let result: 'win' | 'wipe' | null = null;
  if (!heroesUp) result = 'wipe';
  else if (!foesUp) result = 'win';
  if (!result) {
    if (pendingAdvance.has(ctx)) {
      pendingAdvance.delete(ctx);
      advanceTurn(ctx);
    }
    return false;
  }
  b.result = result;
  b.phase = 'ended';
  b.heroTurn = null;
  b.foeTurn = null;
  b.roundEndPending = false;
  emit(ctx, 'battle_ended', { result, rounds: b.round, durationMs: ctx.now - b.startedAt, threat: b.threat }, null);
  // Clean up after battle: Ready dice cleared, skills refreshed, per-battle flags reset.
  for (const id of s.party) {
    const h = s.units[id] as HeroUnit;
    h.ready = [];
    h.buffHp = 0;
    for (const st of Object.values(h.skills)) {
      st.spent = false;
      delete st.counter;
    }
    delete h.triggered;
  }
  if (s.adventure) afterBattle(ctx, result);
  else endGame(ctx, result === 'win' ? 'win' : 'loss', result === 'win' ? 'battle won' : 'party wiped');
  return true;
}

export function endGame(ctx: Ctx, result: 'win' | 'loss', reason: string) {
  const s = ctx.s;
  s.result = result;
  s.endedAt = ctx.now;
  emit(ctx, 'game_ended', { result, reason, day: s.day, durationMs: ctx.now - s.createdAt }, null);
}

// ----------------------------------------------------------------------------
// Battle flow
// ----------------------------------------------------------------------------

export function placeFoe(ctx: Ctx, defId: string, entering: 'setup' | 'refill') {
  const s = ctx.s;
  const b = s.battle!;
  const d = foeDef(defId);
  const id = `foe-${Object.keys(s.units).filter((k) => k.startsWith('foe-')).length + 1}`;
  const usedLanes = new Set(boardFoes(s).map((f) => f.lane));
  let lane = [0, 1, 2, 3].find((l) => !usedLanes.has(l)) ?? 0;
  const prefRow = d.form === 'melee' ? ROW.foeFront : ROW.foeBack;
  const otherRow = d.form === 'melee' ? ROW.foeBack : ROW.foeFront;
  let pos: Pos | null = null;
  if (!unitAt(s, { col: lane, row: prefRow })) pos = { col: lane, row: prefRow };
  else {
    for (const row of [prefRow, otherRow])
      for (let col = 0; col < COLS && !pos; col++) if (!unitAt(s, { col, row })) pos = { col, row };
  }
  if (!pos) return null;
  if (pos.col !== lane && usedLanes.has(pos.col) === false) lane = pos.col;
  const f: FoeUnit = {
    id,
    side: 'foe',
    defId,
    name: d.name,
    form: d.form,
    hp: d.hp,
    maxHp: d.hp,
    atk: d.atk,
    def: d.def,
    target: d.target,
    lane,
    pos,
    armor: [],
    statuses: {},
    defeated: false,
  };
  s.units[id] = f;
  if (entering === 'refill') {
    if (d.points >= 20 || d.points === 0) b.order.unshift(id);
    else b.order.push(id);
  }
  ctx.revealed = `${d.name} was revealed`;
  emit(ctx, 'foe_entered', { foeId: id, foeDefId: defId, points: d.points, lane, entering }, null);
  return f;
}

export function deployHeroes(s: GameState) {
  const cols = [1, 2, 0, 3];
  let i = 0;
  for (const id of s.party) {
    const h = s.units[id] as HeroUnit;
    if (h.ko) continue;
    const row = h.form === 'melee' ? ROW.heroFront : ROW.heroBack;
    let col = cols[i % 4];
    while (unitAtState(s, { col, row })) col = (col + 1) % COLS;
    h.pos = { col, row };
    i++;
  }
}

function unitAtState(s: GameState, p: Pos) {
  return boardUnits(s).find((u) => samePos(u.pos, p));
}

function beginBattle(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  const rolls: { id: UnitId; ini: number; side: 'hero' | 'foe'; tie: number }[] = [];
  s.party.forEach((id, i) => {
    const h = s.units[id] as HeroUnit;
    if (h.ko || !h.pos) return;
    const iniDie = dieDef(initiativeDieId(h.defId));
    const r = rollDie(ctx.rng, iniDie);
    emit(ctx, 'dice_rolled', { purpose: 'initiative', dice: [diceRecord(iniDie.id, r.faceIndex, r.face)] }, h.id);
    rolls.push({ id, ini: faceValue(r.face), side: 'hero', tie: i });
  });
  for (const id of s.party) {
    const h = s.units[id] as HeroUnit;
    if (h.ko || !h.pos) continue;
    initCounters(h);
    fireTriggers(ctx, h, 'battle-start');
  }
  for (const f of boardFoes(s)) rolls.push({ id: f.id, ini: foeDef(f.defId).initiative, side: 'foe', tie: 10 + f.lane });
  rolls.sort((a, b2) => b2.ini - a.ini || (a.side === b2.side ? 0 : a.side === 'hero' ? -1 : 1) || a.tie - b2.tie);
  b.order = rolls.map((r) => r.id);
  b.phase = 'fight';
  b.round = 1;
  b.turnIndex = 0;
  emit(ctx, 'initiative_set', { order: rolls.map((r) => ({ id: r.id, ini: r.ini })) }, null);
  emit(ctx, 'round_started', { round: 1 }, null);
  startTurn(ctx);
}

function startTurn(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  while (b.turnIndex < b.order.length && !isOnBoard(s.units[b.order[b.turnIndex]])) b.order.splice(b.turnIndex, 1);
  if (b.turnIndex >= b.order.length) {
    b.roundEndPending = true;
    b.heroTurn = null;
    b.foeTurn = null;
    return;
  }
  const u = s.units[b.order[b.turnIndex]];
  s.turnNo++;
  b.heroTurn = null;
  b.foeTurn = null;
  if (u.side === 'hero') {
    b.heroTurn = {
      unitId: u.id,
      startedAt: ctx.now,
      moved: 0,
      targetId: null,
      selected: [],
      rollId: null,
      rolled: null,
      struck: false,
      fallbackUsed: false,
    };
    // Convenience: pre-target the only foe in reach.
    const inReach = boardFoes(s).filter((f) => inStrikeRange(s, u, f));
    if (inReach.length === 1) b.heroTurn.targetId = inReach[0].id;
  }
  emit(ctx, 'turn_started', { unitId: u.id, side: u.side }, u.side === 'hero' ? u.id : null);
  if (u.side === 'hero') fireTriggers(ctx, u, 'turn-start');
}

function advanceTurn(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  if (checkBattleEnd(ctx)) return;
  b.turnIndex++;
  b.heroTurn = null;
  b.foeTurn = null;
  if (boardFoes(s).length === 0 && b.queue.length > 0) {
    b.roundEndPending = true;
    return;
  }
  startTurn(ctx);
}

function endRound(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  emit(ctx, 'round_ended', { round: b.round }, null);
  for (const id of s.party) {
    const h = s.units[id] as HeroUnit;
    if (!h.ko && h.pos) fireTriggers(ctx, h, 'round-end');
  }
  if (checkBattleEnd(ctx)) return;
  while (boardFoes(s).length < MAX_BOARD_FOES && b.queue.length > 0) {
    const defId = b.queue.shift()!;
    if (!placeFoe(ctx, defId, 'refill')) {
      b.queue.unshift(defId);
      break;
    }
  }
  b.round++;
  b.roundEndPending = false;
  b.turnIndex = 0;
  emit(ctx, 'round_started', { round: b.round, attrition: b.round >= ATTRITION_FROM_ROUND }, null);
  if (b.round >= ATTRITION_FROM_ROUND) {
    for (const u of boardUnits(s)) dealDamage(ctx, null, u.id, 1, 'attrition');
  }
  if (checkBattleEnd(ctx)) return;
  startTurn(ctx);
}

// ----------------------------------------------------------------------------
// Foe AI
// ----------------------------------------------------------------------------

function currentFoe(ctx: Ctx): FoeUnit {
  const id = currentUnitId(ctx.s);
  if (!id) fail('No active turn.');
  return getFoe(ctx.s, id);
}

/** Pick targets for a foe: closest by route (melee) then weakest/strongest; ranged by rule only. */
export function chooseFoeTargets(s: GameState, f: FoeUnit): UnitId[] {
  return withDefs(s.defs, () => chooseFoeTargetsInner(s, f));
}

function chooseFoeTargetsInner(s: GameState, f: FoeUnit): UnitId[] {
  const heroes = boardHeroes(s);
  if (!heroes.length || !f.pos) return [];
  const diag = diagonalAllowed(s);
  const scored = heroes.map((h, i) => {
    let route = 0;
    if (f.form === 'melee') {
      if (isAdjacent(f.pos!, h.pos!, diag)) route = 0;
      else {
        const p = shortestPath(s, f.pos!, strikeCells(s, h.pos!, f.id, diag), f.id, diag);
        route = p ? p.length : 99;
      }
    }
    return { id: h.id, route, hp: h.hp, i };
  });
  scored.sort(
    (a, b) => a.route - b.route || (f.target === 'weakest' ? a.hp - b.hp : b.hp - a.hp) || a.i - b.i,
  );
  const n = foeDef(f.defId).targets ?? 1;
  return scored.slice(0, n).map((x) => x.id);
}

function foeBegin(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  const f = currentFoe(ctx);
  const targetIds = chooseFoeTargets(s, f);
  const moved: Pos[] = [];
  if (f.form === 'melee' && targetIds.length) {
    const tgt = s.units[targetIds[0]];
    const diag = diagonalAllowed(s);
    if (tgt.pos && !isAdjacent(f.pos!, tgt.pos, diag)) {
      const path = shortestPath(s, f.pos!, strikeCells(s, tgt.pos, f.id, diag), f.id, diag);
      if (path && path.length) {
        const steps = path.slice(0, 2);
        const from = f.pos;
        f.pos = { ...steps[steps.length - 1] };
        moved.push(...steps);
        emit(ctx, 'moved', { unitId: f.id, from, to: f.pos, cost: steps.length }, null);
      }
    }
  }
  b.foeTurn = { unitId: f.id, startedAt: ctx.now, targetIds, path: moved, rollId: null, atkFaces: null, defFaces: null, resolved: false };
  emit(ctx, 'foe_targeted', { foeId: f.id, foeDefId: f.defId, targetIds }, null);
}

function foeRoll(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  const t = b.foeTurn!;
  const f = currentFoe(ctx);
  const defCount = Math.max(0, f.def - f.armor.filter((c) => c.source === 'def-die').length);
  const inRange = t.targetIds.filter((id) => inStrikeRange(s, f, s.units[id]));
  t.targetIds = inRange;
  t.defFaces = [];
  t.atkFaces = [];
  const recs = [];
  for (let i = 0; i < defCount; i++) {
    const r = rollDie(ctx.rng, DEFENSE_DIE);
    t.defFaces.push(r.face);
    recs.push(diceRecord(DEFENSE_DIE.id, r.faceIndex, r.face));
  }
  // One set of Attack dice per target (multi-target foes roll separately).
  for (let k = 0; k < inRange.length; k++)
    for (let i = 0; i < f.atk; i++) {
      const r = rollDie(ctx.rng, ATTACK_DIE);
      t.atkFaces.push(r.face);
      recs.push(diceRecord(ATTACK_DIE.id, r.faceIndex, r.face));
    }
  t.rollId = ++s.rollCounter;
  if (recs.length)
    emit(ctx, 'dice_rolled', { purpose: 'foe', foeId: f.id, foeDefId: f.defId, rollId: t.rollId, dice: recs }, null);
}

function foeResolve(ctx: Ctx) {
  const s = ctx.s;
  const b = s.battle!;
  const t = b.foeTurn!;
  const f = currentFoe(ctx);
  for (const face of t.defFaces ?? []) if (face.kind === 'def') f.armor.push({ value: face.value, source: 'def-die' });
  const per = t.targetIds.length ? (t.atkFaces?.length ?? 0) / t.targetIds.length : 0;
  t.targetIds.forEach((id, k) => {
    const faces = (t.atkFaces ?? []).slice(k * per, (k + 1) * per);
    const total = faces.reduce((a, x) => a + (x.kind === 'atk' ? x.value : 0), 0);
    emit(ctx, 'foe_attack', { foeId: f.id, foeDefId: f.defId, targetId: id, rolled: total }, null);
    if (total > 0) dealDamage(ctx, f.id, id, total, 'foe-attack');
  });
  const snags = [...(t.defFaces ?? []), ...(t.atkFaces ?? [])].filter((x) => x.kind === 'snag').length;
  for (const sk of foeDef(f.defId).skills) {
    if (sk.snagCost === undefined || snags < sk.snagCost) continue;
    emit(ctx, 'foe_skill', { foeId: f.id, foeDefId: f.defId, skillId: sk.id, snags }, null);
    const e = sk.effect;
    if (e.op === 'damage') {
      const ids =
        e.target === 'all-heroes' ? boardHeroes(s).map((h) => h.id) : t.targetIds.filter((id) => isOnBoard(s.units[id]));
      for (const id of ids) dealDamage(ctx, f.id, id, e.amount, 'foe-skill', e.pierce);
    }
  }
  t.resolved = true;
  emit(ctx, 'turn_ended', { unitId: f.id, durationMs: ctx.now - t.startedAt }, null);
  if (!s.battle || s.battle.phase !== 'fight') return;
  if (b.foeTurn) advanceTurn(ctx);
  else checkBattleEnd(ctx);
}

export { maxHp, stat };
