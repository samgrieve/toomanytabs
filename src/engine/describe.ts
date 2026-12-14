import { hero as heroDef, withDefs } from '../content';
import { laneName } from './grid';
import type { Action, DieRef, GameState, Pos } from './types';

const where = (p: Pos) => `lane ${laneName(p.col)}, ${['foe back', 'foe front', 'front', 'back'][p.row]} row`;
const n = (s: GameState, id?: string | null) => (id ? (s.units[id]?.name ?? id) : '—');

function dieName(s: GameState, unitId: string, d: DieRef): string {
  if (d.kind === 'atk') return 'an Attack die';
  if (d.kind === 'def') return 'a Defense die';
  const u = s.units[unitId];
  const node = u ? heroDef(u.defId).skills.find((x) => x.id === d.skillId) : undefined;
  return node ? node.name : 'a skill die';
}

/** Short human label for an action, used by the undo button and logs. */
export function describeAction(s: GameState, a: Action): string {
  return withDefs(s.defs, () => describeInner(s, a));
}

function describeInner(s: GameState, a: Action): string {
  switch (a.type) {
    case 'deploy':
      return `Place ${n(s, a.unitId)} in ${where(a.to)}`;
    case 'begin-battle':
      return 'Begin the battle';
    case 'move':
      return `Move ${n(s, a.unitId)} to ${where(a.to)}`;
    case 'target':
      return a.targetId ? `Target ${n(s, a.targetId)}` : 'Clear target';
    case 'select-die':
      return `Pick ${dieName(s, a.unitId, a.die)}`;
    case 'deselect-die':
      return `Put back ${dieName(s, a.unitId, a.die)}`;
    case 'roll':
      return 'Roll';
    case 'strike':
      return `Strike ${n(s, s.battle?.heroTurn?.targetId)}`;
    case 'slot-armor':
      return 'Slot a Defense die';
    case 'use-face': {
      const r = s.battle?.heroTurn?.rolled?.[a.rolledIndex];
      if (r?.face.kind === 'snag') return 'Bank a snag';
      return r?.face.kind === 'skill' ? `Use ${dieName(s, a.unitId, r.ref)}` : 'Use die';
    }
    case 'keep-face':
      return 'Keep a skill die';
    case 'fallback': {
      if (a.skillId === 'awaken') return 'Awaken innate';
      const u = s.units[a.unitId];
      const sk = u ? heroDef(u.defId).fallback.find((x) => x.id === a.skillId) : undefined;
      return `Fallback: ${sk?.name ?? a.skillId}`;
    }
    case 'counter': {
      const u = s.units[a.unitId];
      const sk = u ? heroDef(u.defId).skills.find((x) => x.id === a.skillId) : undefined;
      return `${a.delta > 0 ? 'Raise' : 'Lower'} ${sk?.name ?? 'counter'} by ${Math.abs(a.delta)}`;
    }
    case 'drop-armor':
      return 'Drop a Ready die';
    case 'end-turn':
      return `End ${n(s, a.unitId)}'s turn`;
    case 'takeover':
      return `Take over ${n(s, a.heroId)}`;
    case 'tweak-hp':
      return `Tweak: ${n(s, a.unitId)} ${a.delta > 0 ? '+' : ''}${a.delta} health`;
    case 'tweak-snags':
      return `Tweak: ${n(s, a.unitId)} ${a.delta > 0 ? '+' : ''}${a.delta} snags`;
    case 'tweak-move':
      return `Tweak: move ${n(s, a.unitId)} to ${where(a.to)}`;
    case 'tweak-clear-armor':
      return `Tweak: clear ${n(s, a.unitId)}'s Defense dice`;
    case 'tweak-buff':
      return `Tweak: ${n(s, a.unitId)} ${a.delta > 0 ? '+' : ''}${a.delta} Buff HP`;
    case 'foe-begin':
      return 'Foe moves';
    case 'foe-roll':
      return 'Foe rolls';
    case 'foe-resolve':
      return 'Foe attacks';
    case 'end-round':
      return 'End of round';
  }
}
