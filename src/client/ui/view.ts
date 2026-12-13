import { useStore } from '../store';
import {
  dexterityLeft,
  currentUnitId,
  seatOf,
  type FoeUnit,
  type GameState,
  type HeroUnit,
} from '../../engine';

/** Derived view of the game for the local player. */
export function useView() {
  const game = useStore((s) => s.game) as GameState;
  const me = useStore((s) => s.profile.id);
  const room = useStore((s) => s.room);
  const viewHeroId = useStore((s) => s.viewHeroId);
  const b = game.battle;
  const curId = currentUnitId(game);
  const cur = curId ? game.units[curId] : null;
  const ht = b?.heroTurn ?? null;
  const ft = b?.foeTurn ?? null;
  const curHero = cur?.side === 'hero' ? (cur as HeroUnit) : null;
  const curFoe = cur?.side === 'foe' ? (cur as FoeUnit) : null;
  const myTurn = !!curHero && seatOf(game, curHero.id) === me;
  const myHeroes = game.seats.filter((x) => x.playerId === me).map((x) => x.heroId);
  // Pinned hero, else whoever is acting, else my first hero.
  const pinned = viewHeroId && game.units[viewHeroId] ? viewHeroId : undefined;
  const viewId = pinned ?? curHero?.id ?? myHeroes[0] ?? game.party[0];
  const viewHero = game.units[viewId] as HeroUnit;
  const dexLeft = curHero && ht ? dexterityLeft(curHero, ht) : 0;
  const playerOf = (heroId: string) => {
    const pid = seatOf(game, heroId);
    return room?.players.find((p) => p.id === pid) ?? null;
  };
  return { game, me, room, b, curId, cur, curHero, curFoe, ht, ft, myTurn, myHeroes, viewHero, dexLeft, playerOf };
}

export const ROW_NAMES = ['Foe back', 'Foe front', 'Front', 'Back'];
export const LANE_COLORS = ['var(--lane-0)', 'var(--lane-1)', 'var(--lane-2)', 'var(--lane-3)'];
