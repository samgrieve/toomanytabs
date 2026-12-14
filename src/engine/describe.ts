import { encounter as encounterDef, hero as heroDef, loot as lootDef, withDefs } from '../content';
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
    case 'reroll': {
      const r = s.battle?.heroTurn?.rolled?.[a.rolledIndex];
      return `Re-roll ${r ? dieName(s, a.unitId, r.ref) : 'a die'}`;
    }
    case 'use-locked': {
      const u = s.units[a.unitId];
      const lf = u?.side === 'hero' ? u.locked?.[a.index] : undefined;
      return `Use locked ${lf?.label ?? 'face'}${a.targetId ? ` on ${n(s, a.targetId)}` : ''}`;
    }
    case 'choose': {
      if (a.to) return `Return to ${where(a.to)}`;
      return `Choose ${n(s, a.targetId)}`;
    }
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
    case 'vote': {
      const c = s.adventure ? encounterDef(s.adventure.card).choices[a.choice] : undefined;
      return `Vote: ${c?.text ?? `choice ${a.choice + 1}`}`;
    }
    case 'lockpick-done':
      return `${n(s, a.unitId)} is done lockpicking`;
    case 'camp-heal':
      return `${n(s, a.unitId)} fully heals`;
    case 'camp-search':
      return `${n(s, a.unitId)} searches for loot`;
    case 'search-keep': {
      const id = s.adventure?.camp[a.unitId]?.search?.drawn[a.index];
      return `${n(s, a.unitId)} keeps ${id ? lootDef(id).name : 'a loot card'}`;
    }
    case 'camp-scout':
      return `${n(s, a.unitId)} scouts`;
    case 'scout-look':
      return `${n(s, a.unitId)} looks at the ${a.stack}-point foes`;
    case 'scout-place':
      return a.bottom ? 'Put the scouted foe on the bottom' : 'Leave the scouted foe on top';
    case 'take-spoils': {
      const id = s.adventure?.spoils[a.index];
      return `${n(s, a.unitId)} takes ${id ? lootDef(id).name : 'a loot card'}`;
    }
    case 'discard-loot': {
      const u = s.units[a.unitId];
      const id = u?.side === 'hero' ? u.loot[a.index] : undefined;
      return `${n(s, a.unitId)} discards ${id ? lootDef(id).name : 'a loot card'}`;
    }
    case 'next-day':
      return 'Start the next day';
    case 'concede':
      return 'Concede the adventure';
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
