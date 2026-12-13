import type { GameState, Pos, Unit, UnitId } from './types';

export const COLS = 4;
export const ROWS = 4;
/** Row indices by side and form. */
export const ROW = { foeBack: 0, foeFront: 1, heroFront: 2, heroBack: 3 } as const;

export const samePos = (a: Pos | null | undefined, b: Pos | null | undefined) =>
  !!a && !!b && a.col === b.col && a.row === b.row;

export const inBounds = (p: Pos) => p.col >= 0 && p.col < COLS && p.row >= 0 && p.row < ROWS;

export function neighbors(p: Pos, diagonal: boolean): Pos[] {
  const out: Pos[] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      if (dc === 0 && dr === 0) continue;
      if (!diagonal && dc !== 0 && dr !== 0) continue;
      const n = { col: p.col + dc, row: p.row + dr };
      if (inBounds(n)) out.push(n);
    }
  return out;
}

export function isAdjacent(a: Pos, b: Pos, diagonal = false): boolean {
  const dc = Math.abs(a.col - b.col);
  const dr = Math.abs(a.row - b.row);
  if (diagonal) return Math.max(dc, dr) === 1;
  return dc + dr === 1;
}

/** Units currently standing on the board. */
export function boardUnits(state: GameState): Unit[] {
  return Object.values(state.units).filter((u) => u.pos && !(u.side === 'hero' ? u.ko : u.defeated));
}

export function unitAt(state: GameState, p: Pos): Unit | undefined {
  return boardUnits(state).find((u) => samePos(u.pos, p));
}

export function occupied(state: GameState, ignore?: UnitId): Set<string> {
  const set = new Set<string>();
  for (const u of boardUnits(state)) if (u.id !== ignore && u.pos) set.add(key(u.pos));
  return set;
}

export const key = (p: Pos) => `${p.col},${p.row}`;
export const fromKey = (k: string): Pos => {
  const [col, row] = k.split(',').map(Number);
  return { col, row };
};

/** BFS distances over free cells from `from` (the start cell itself is distance 0). */
export function distances(state: GameState, from: Pos, ignore: UnitId, diagonal: boolean): Map<string, number> {
  const blocked = occupied(state, ignore);
  const dist = new Map<string, number>([[key(from), 0]]);
  const queue: Pos[] = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(key(cur))!;
    for (const n of neighbors(cur, diagonal)) {
      const k = key(n);
      if (blocked.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push(n);
    }
  }
  return dist;
}

/** Shortest path (excluding start) from `from` to any of `goals` over free cells, or null. */
export function shortestPath(
  state: GameState,
  from: Pos,
  goals: Pos[],
  ignore: UnitId,
  diagonal: boolean,
): Pos[] | null {
  const goalKeys = new Set(goals.map(key));
  if (goalKeys.has(key(from))) return [];
  const blocked = occupied(state, ignore);
  const prev = new Map<string, string | null>([[key(from), null]]);
  const queue: Pos[] = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of neighbors(cur, diagonal)) {
      const k = key(n);
      if (blocked.has(k) || prev.has(k)) continue;
      prev.set(k, key(cur));
      if (goalKeys.has(k)) {
        const path: Pos[] = [];
        let at: string | null = k;
        while (at && at !== key(from)) {
          path.unshift(fromKey(at));
          at = prev.get(at) ?? null;
        }
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}

/** Free cells adjacent to a target position (where a melee unit could strike from). */
export function strikeCells(state: GameState, target: Pos, mover: UnitId, diagonal: boolean): Pos[] {
  const blocked = occupied(state, mover);
  return neighbors(target, diagonal).filter((n) => !blocked.has(key(n)));
}

export function laneName(col: number): string {
  return ['I', 'II', 'III', 'IV'][col] ?? String(col + 1);
}
