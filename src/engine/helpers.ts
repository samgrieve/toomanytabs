import type { StatKey } from '../content/schema';
import { hero as heroDef, foe as foeDef } from '../content';
import { boardUnits, isAdjacent } from './grid';
import type { DieRef, FoeUnit, GameState, HeroTurn, HeroUnit, Unit, UnitId } from './types';

export const READY_SLOTS = 4;
export const STOWED_SLOTS = 2;
export const FALLBACK_MAX = 5;
export const AWAKEN_COST = 5;
export const MAX_BOARD_FOES = 4;
export const ATTRITION_FROM_ROUND = 6;
export const LOG_CAP = 400;

export class RuleError extends Error {}

export function fail(message: string): never {
  throw new RuleError(message);
}

export function stat(h: HeroUnit, k: StatKey): number {
  const d = heroDef(h.defId);
  const mod = (h.mods ?? []).reduce((a, m) => a + (m.stat === k ? m.amount : 0), 0);
  return Math.max(k === 'hp' ? 1 : 0, d.stats[k] + h.trained[k] + mod);
}

export const maxHp = (h: HeroUnit) => stat(h, 'hp');

export function getHero(s: GameState, id: UnitId): HeroUnit {
  const u = s.units[id];
  if (!u || u.side !== 'hero') fail('No such hero');
  return u;
}

export function getFoe(s: GameState, id: UnitId): FoeUnit {
  const u = s.units[id];
  if (!u || u.side !== 'foe') fail('No such foe');
  return u;
}

export function isOnBoard(u: Unit): boolean {
  return !!u.pos && !(u.side === 'hero' ? u.ko : u.defeated);
}

export function boardFoes(s: GameState): FoeUnit[] {
  return boardUnits(s).filter((u): u is FoeUnit => u.side === 'foe');
}

export function boardHeroes(s: GameState): HeroUnit[] {
  return boardUnits(s).filter((u): u is HeroUnit => u.side === 'hero');
}

export function seatOf(s: GameState, heroId: UnitId): string | null {
  return s.seats.find((x) => x.heroId === heroId)?.playerId ?? null;
}

export function diagonalAllowed(s: GameState): boolean {
  return !!s.battle && s.battle.round >= ATTRITION_FROM_ROUND;
}

export function currentUnitId(s: GameState): UnitId | null {
  const b = s.battle;
  if (!b || b.phase !== 'fight' || b.roundEndPending) return null;
  return b.order[b.turnIndex] ?? null;
}

/** Def dice in Ready slots that came from Defense dice reduce how many Defense dice you can roll. */
export function defDiceAvailable(h: HeroUnit): number {
  const slotted = h.ready.filter((c) => c.source === 'def-die').length;
  return Math.max(0, stat(h, 'def') - slotted);
}

export function dexterityLeft(h: HeroUnit, t: HeroTurn): number {
  return stat(h, 'dex') - t.moved - t.selected.length;
}

export function sameDie(a: DieRef, b: DieRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'skill' && b.kind === 'skill') return a.skillId === b.skillId;
  return (a as { index: number }).index === (b as { index: number }).index;
}

/** All dice the hero could add to this turn's roll (ignores the Dexterity budget). */
export function rollableDice(h: HeroUnit): DieRef[] {
  const out: DieRef[] = [];
  for (let i = 0; i < stat(h, 'atk'); i++) out.push({ kind: 'atk', index: i });
  for (let i = 0; i < defDiceAvailable(h); i++) out.push({ kind: 'def', index: i });
  const def = heroDef(h.defId);
  for (const [skillId, st] of Object.entries(h.skills))
    if (st.learned && !st.spent && !def.skills.find((x) => x.id === skillId)?.counter) out.push({ kind: 'skill', skillId });
  return out;
}

export function inStrikeRange(s: GameState, attacker: Unit, target: Unit): boolean {
  if (!attacker.pos || !target.pos) return false;
  if (attacker.form === 'ranged') return true;
  return isAdjacent(attacker.pos, target.pos, diagonalAllowed(s));
}

export function unitName(s: GameState, id: UnitId | null | undefined): string {
  if (!id) return '—';
  return s.units[id]?.name ?? id;
}

export function foeDefOf(f: FoeUnit) {
  return foeDef(f.defId);
}

/** Total damage a unit's Defense dice (hero Ready slots, foe blocks) will soak. */
export function totalArmor(u: Unit): number {
  return (u.side === 'hero' ? u.ready : u.armor).reduce((a, c) => a + c.value, 0);
}

/** A hero's Buff HP (0 for foes and for games saved before Buff HP existed). */
export function buffHp(u: Unit): number {
  return u.side === 'hero' ? (u.buffHp ?? 0) : 0;
}
