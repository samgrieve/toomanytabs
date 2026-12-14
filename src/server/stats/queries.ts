import { hero as heroDef, foe as foeDef, HEROES } from '../../content';
import { wilson } from '../../shared/stats';
import type { DB } from '../db';

/**
 * Stats are computed from the raw event log on demand ("record facts, not totals"),
 * so new stats automatically cover every past game. Volumes for a friend group are
 * tiny, so aggregating in TypeScript keeps this simple and testable.
 */

interface GameRow {
  id: string;
  mode: string;
  day: number;
  party_size: number;
  started_at: number;
  ended_at: number | null;
  result: string | null;
  reason: string | null;
  rounds: number | null;
  content: string;
  source: string;
}
interface PartRow {
  game_id: string;
  hero_unit_id: string;
  hero_id: string;
  hero_name: string;
  hero_version: string;
  hero_hash: string;
  player_id: string;
  player_name: string;
  result: string | null;
}
interface EvRow {
  game_id: string;
  type: string;
  ts: number;
  actor_player_id: string | null;
  actor_unit_id: string | null;
  data: string;
}

export interface Rate {
  games: number;
  wins: number;
  rate: number | null;
  ci: [number, number] | null;
}

export interface PlayerStats extends Rate {
  id: string;
  name: string;
  color: string;
  played: number;
  heroes: { heroId: string; name: string; games: number; wins: number }[];
  favouriteHero: string | null;
  damageDealt: number;
  damageTaken: number;
  absorbed: number;
  /** Buff HP this player's heroes gave out. */
  buffGiven: number;
  /** Damage soaked by Buff HP on this player's heroes. */
  buffSoaked: number;
  healing: number;
  kos: number;
  foesDefeated: number;
  turns: number;
  avgTurnMs: number | null;
  undos: number;
  tweaks: number;
  rolls: number;
  luck: number | null;
  snagRate: number | null;
  nemesis: { foeId: string; name: string; damage: number } | null;
  mvps: number;
  bySize: { size: number; games: number; wins: number }[];
}

export interface HeroStats extends Rate {
  id: string;
  name: string;
  title: string;
  color: string;
  played: number;
  versions: { version: string; hash: string; games: number; wins: number }[];
  players: { playerId: string; name: string; games: number; wins: number }[];
  partners: { heroId: string; name: string; games: number; wins: number }[];
  damageDealt: number;
  damagePerGame: number | null;
  kos: number;
  foesDefeated: number;
  skillUses: { skillId: string; name: string; uses: number }[];
  fallbackUses: { skillId: string; name: string; uses: number }[];
}

export interface DiceLuck {
  playerId: string;
  name: string;
  kind: string;
  rolls: number;
  expected: number;
  actual: number;
  luck: number | null;
  snags: number;
  expectedSnags: number;
}

export interface FoeStats {
  id: string;
  name: string;
  points: number;
  appearances: number;
  defeated: number;
  damageDealt: number;
  kosCaused: number;
}

export interface GameSummary {
  id: string;
  startedAt: number;
  endedAt: number | null;
  mode: string;
  day: number;
  result: string | null;
  reason: string | null;
  rounds: number | null;
  durationMs: number | null;
  party: { playerId: string; playerName: string; heroId: string; heroName: string; version: string }[];
  mvp: { playerName: string; heroName: string; score: number } | null;
  undos: number;
  tweaks: number;
  source: string;
}

export interface Ledger {
  generatedAt: number;
  overview: {
    games: number;
    finished: number;
    wins: number;
    losses: number;
    winRate: number | null;
    players: number;
    avgRounds: number | null;
    avgDurationMs: number | null;
    damageDealt: number;
    rolls: number;
    longestWinStreak: number;
    currentStreak: { result: string; length: number } | null;
    commonParty: { heroes: string[]; games: number } | null;
    timeline: { date: string; games: number; wins: number }[];
  };
  players: PlayerStats[];
  heroes: HeroStats[];
  matrix: { playerId: string; heroId: string; games: number; wins: number }[];
  dice: DiceLuck[];
  foes: FoeStats[];
  games: GameSummary[];
}

function rate(wins: number, games: number): Rate {
  return { games, wins, rate: games ? wins / games : null, ci: games ? wilson(wins, games) : null };
}

const inc = <K>(m: Map<K, number>, k: K, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

export function computeLedger(db: DB): Ledger {
  const games = db.prepare('SELECT * FROM games ORDER BY started_at DESC').all() as GameRow[];
  const parts = db.prepare('SELECT * FROM participants').all() as PartRow[];
  const profiles = db.prepare('SELECT id, name, color FROM profiles').all() as { id: string; name: string; color: string }[];
  const events = db
    .prepare(
      `SELECT game_id, type, ts, actor_player_id, actor_unit_id, data FROM events
       WHERE undone = 0 AND type IN ('damage','healed','ko','foe_defeated','foe_entered','turn_ended','dice_rolled','skill_used','fallback_used','tweak','undo')
       ORDER BY id`,
    )
    .all() as EvRow[];

  const prof = new Map(profiles.map((p) => [p.id, p]));
  const gameById = new Map(games.map((g) => [g.id, g]));
  const finished = (g: GameRow | undefined) => !!g && (g.result === 'win' || g.result === 'loss');
  const partsByGame = new Map<string, PartRow[]>();
  for (const p of parts) partsByGame.set(p.game_id, [...(partsByGame.get(p.game_id) ?? []), p]);

  // ---- per player / hero accumulators ----
  const P = new Map<string, PlayerStats>();
  const H = new Map<string, HeroStats>();
  const playerName = (id: string, fallback = id) => prof.get(id)?.name ?? fallback;

  const player = (id: string, fallback?: string): PlayerStats => {
    let p = P.get(id);
    if (!p) {
      p = {
        id,
        name: playerName(id, fallback),
        color: prof.get(id)?.color ?? '#999',
        ...rate(0, 0),
        played: 0,
        heroes: [],
        favouriteHero: null,
        damageDealt: 0,
        damageTaken: 0,
        absorbed: 0,
        buffGiven: 0,
        buffSoaked: 0,
        healing: 0,
        kos: 0,
        foesDefeated: 0,
        turns: 0,
        avgTurnMs: null,
        undos: 0,
        tweaks: 0,
        rolls: 0,
        luck: null,
        snagRate: null,
        nemesis: null,
        mvps: 0,
        bySize: [],
      };
      P.set(id, p);
    }
    return p;
  };
  const heroS = (id: string): HeroStats => {
    let h = H.get(id);
    if (!h) {
      const d = HEROES[id];
      h = {
        id,
        name: d?.name ?? id,
        title: d?.title ?? '',
        color: d?.color ?? '#999',
        ...rate(0, 0),
        played: 0,
        versions: [],
        players: [],
        partners: [],
        damageDealt: 0,
        damagePerGame: null,
        kos: 0,
        foesDefeated: 0,
        skillUses: [],
        fallbackUses: [],
      };
      H.set(id, h);
    }
    return h;
  };

  // Results: one row per (game, player) for players, one per (game, hero) for heroes.
  const pGames = new Map<string, Set<string>>();
  const pWins = new Map<string, number>();
  const pFinished = new Map<string, number>();
  const pHero = new Map<string, Map<string, { games: number; wins: number }>>();
  const pSize = new Map<string, Map<number, { games: number; wins: number }>>();
  const hVer = new Map<string, Map<string, { version: string; hash: string; games: number; wins: number }>>();
  const hPlayers = new Map<string, Map<string, { games: number; wins: number }>>();
  const hPartners = new Map<string, Map<string, { games: number; wins: number }>>();
  const matrix = new Map<string, { playerId: string; heroId: string; games: number; wins: number }>();

  for (const p of parts) {
    const g = gameById.get(p.game_id);
    const done = finished(g);
    const win = g?.result === 'win' ? 1 : 0;
    const ps = player(p.player_id, p.player_name);
    // player-level (count each game once even when running two heroes)
    const seen = pGames.get(p.player_id) ?? new Set();
    if (!seen.has(p.game_id)) {
      seen.add(p.game_id);
      pGames.set(p.player_id, seen);
      ps.played++;
      if (done) {
        inc(pFinished, p.player_id);
        inc(pWins, p.player_id, win);
        const sizes = pSize.get(p.player_id) ?? new Map();
        const cur = sizes.get(g!.party_size) ?? { games: 0, wins: 0 };
        cur.games++;
        cur.wins += win;
        sizes.set(g!.party_size, cur);
        pSize.set(p.player_id, sizes);
      }
    }
    const hs = heroS(p.hero_id);
    hs.played++;
    if (!done) continue;
    hs.games++;
    hs.wins += win;
    const ph = pHero.get(p.player_id) ?? new Map();
    const e = ph.get(p.hero_id) ?? { games: 0, wins: 0 };
    e.games++;
    e.wins += win;
    ph.set(p.hero_id, e);
    pHero.set(p.player_id, ph);
    const mk = `${p.player_id}|${p.hero_id}`;
    const m = matrix.get(mk) ?? { playerId: p.player_id, heroId: p.hero_id, games: 0, wins: 0 };
    m.games++;
    m.wins += win;
    matrix.set(mk, m);
    const vers = hVer.get(p.hero_id) ?? new Map();
    const v = vers.get(p.hero_hash) ?? { version: p.hero_version, hash: p.hero_hash, games: 0, wins: 0 };
    v.games++;
    v.wins += win;
    vers.set(p.hero_hash, v);
    hVer.set(p.hero_id, vers);
    const hp = hPlayers.get(p.hero_id) ?? new Map();
    const x = hp.get(p.player_id) ?? { games: 0, wins: 0 };
    x.games++;
    x.wins += win;
    hp.set(p.player_id, x);
    hPlayers.set(p.hero_id, hp);
    for (const other of partsByGame.get(p.game_id) ?? []) {
      if (other.hero_id === p.hero_id) continue;
      const pm = hPartners.get(p.hero_id) ?? new Map();
      const y = pm.get(other.hero_id) ?? { games: 0, wins: 0 };
      y.games++;
      y.wins += win;
      pm.set(other.hero_id, y);
      hPartners.set(p.hero_id, pm);
    }
  }

  // ---- event-derived stats ----
  const turnMs = new Map<string, { n: number; ms: number }>();
  const nemesis = new Map<string, Map<string, number>>();
  const skillUses = new Map<string, Map<string, number>>();
  const fbUses = new Map<string, Map<string, number>>();
  const dice = new Map<string, DiceLuck>();
  const gameUndos = new Map<string, number>();
  const gameTweaks = new Map<string, number>();
  const gameScore = new Map<string, Map<string, number>>(); // game → heroUnit → score
  const foes = new Map<string, FoeStats>();
  const foeS = (id: string): FoeStats => {
    let f = foes.get(id);
    if (!f) {
      let name = id;
      let points = 0;
      try {
        const d = foeDef(id);
        name = d.name;
        points = d.points;
      } catch {
        /* removed content */
      }
      f = { id, name, points, appearances: 0, defeated: 0, damageDealt: 0, kosCaused: 0 };
      foes.set(id, f);
    }
    return f;
  };
  const heroOfUnit = (unitId: string | null | undefined) => (unitId?.startsWith('hero-') ? unitId.slice(5) : null);
  let totalDamage = 0;
  let totalRolls = 0;

  for (const ev of events) {
    const d = JSON.parse(ev.data) as Record<string, any>;
    switch (ev.type) {
      case 'damage': {
        const dealt = Number(d.dealt) || 0;
        if (d.sourceSide === 'hero') {
          totalDamage += dealt;
          if (d.sourcePlayerId) player(d.sourcePlayerId).damageDealt += dealt;
          const hid = heroOfUnit(d.sourceId);
          if (hid) heroS(hid).damageDealt += dealt;
          const gs = gameScore.get(ev.game_id) ?? new Map();
          inc(gs, d.sourceId, dealt);
          gameScore.set(ev.game_id, gs);
        }
        if (d.targetSide === 'hero' && d.targetPlayerId) {
          const ps = player(d.targetPlayerId);
          ps.damageTaken += dealt;
          ps.absorbed += Number(d.absorbed) || 0;
          ps.buffSoaked += Number(d.buffAbsorbed) || 0;
          if (d.sourceSide === 'foe' && d.sourceDefId) {
            const nm = nemesis.get(d.targetPlayerId) ?? new Map();
            inc(nm, d.sourceDefId, dealt);
            nemesis.set(d.targetPlayerId, nm);
          }
        }
        if (d.sourceSide === 'foe' && d.sourceDefId) foeS(d.sourceDefId).damageDealt += dealt;
        break;
      }
      case 'buff_gained':
        if (ev.actor_player_id) player(ev.actor_player_id).buffGiven += Number(d.amount) || 0;
        break;
      case 'healed': {
        const eff = Number(d.effective) || 0;
        if (ev.actor_player_id) player(ev.actor_player_id).healing += eff;
        if (ev.actor_unit_id) {
          const gs = gameScore.get(ev.game_id) ?? new Map();
          inc(gs, ev.actor_unit_id, eff);
          gameScore.set(ev.game_id, gs);
        }
        break;
      }
      case 'ko': {
        if (d.playerId) player(d.playerId).kos++;
        if (d.heroDefId) heroS(d.heroDefId).kos++;
        if (d.byDefId && !String(d.byId ?? '').startsWith('hero-')) foeS(d.byDefId).kosCaused++;
        break;
      }
      case 'foe_entered':
        foeS(d.foeDefId).appearances++;
        break;
      case 'foe_defeated': {
        foeS(d.foeDefId).defeated++;
        if (d.byPlayerId) player(d.byPlayerId).foesDefeated++;
        const hid = heroOfUnit(d.byId);
        if (hid) heroS(hid).foesDefeated++;
        break;
      }
      case 'turn_ended': {
        if (!ev.actor_player_id || !ev.actor_unit_id?.startsWith('hero-')) break;
        const t = turnMs.get(ev.actor_player_id) ?? { n: 0, ms: 0 };
        t.n++;
        t.ms += Number(d.durationMs) || 0;
        turnMs.set(ev.actor_player_id, t);
        break;
      }
      case 'dice_rolled': {
        if (d.purpose === 'foe' || !ev.actor_player_id) break;
        const ps = player(ev.actor_player_id);
        for (const r of d.dice as any[]) {
          totalRolls++;
          ps.rolls++;
          const k = `${ev.actor_player_id}|${r.kind}`;
          const e = dice.get(k) ?? {
            playerId: ev.actor_player_id,
            name: ps.name,
            kind: r.kind,
            rolls: 0,
            expected: 0,
            actual: 0,
            luck: null,
            snags: 0,
            expectedSnags: 0,
          };
          e.rolls++;
          e.expected += Number(r.expected) || 0;
          e.actual += Number(r.value) || 0;
          e.snags += r.face === 'snag' ? 1 : 0;
          e.expectedSnags += Number(r.snagChance) || 0;
          dice.set(k, e);
        }
        break;
      }
      case 'skill_used': {
        const hid = heroOfUnit(ev.actor_unit_id);
        if (!hid) break;
        const m = skillUses.get(hid) ?? new Map();
        inc(m, d.skillId);
        skillUses.set(hid, m);
        break;
      }
      case 'fallback_used': {
        const hid = heroOfUnit(ev.actor_unit_id);
        if (!hid) break;
        const m = fbUses.get(hid) ?? new Map();
        inc(m, d.skillId);
        fbUses.set(hid, m);
        break;
      }
      case 'tweak':
        if (ev.actor_player_id) player(ev.actor_player_id).tweaks++;
        inc(gameTweaks, ev.game_id);
        break;
      case 'undo':
        if (ev.actor_player_id) player(ev.actor_player_id).undos++;
        inc(gameUndos, ev.game_id);
        break;
    }
  }

  // ---- game summaries + MVP ----
  const summaries: GameSummary[] = games.map((g) => {
    const party = (partsByGame.get(g.id) ?? []).map((p) => ({
      playerId: p.player_id,
      playerName: playerName(p.player_id, p.player_name),
      heroId: p.hero_id,
      heroName: p.hero_name,
      version: p.hero_version,
    }));
    let mvp: GameSummary['mvp'] = null;
    const scores = gameScore.get(g.id);
    if (scores && party.length > 1) {
      let best: [string, number] | null = null;
      for (const [unit, sc] of scores) if (!best || sc > best[1]) best = [unit, sc];
      const p = best ? (partsByGame.get(g.id) ?? []).find((x) => x.hero_unit_id === best![0]) : undefined;
      if (best && p && finished(g)) {
        mvp = { playerName: playerName(p.player_id, p.player_name), heroName: p.hero_name, score: best[1] };
        player(p.player_id).mvps++;
      }
    }
    return {
      id: g.id,
      startedAt: g.started_at,
      endedAt: g.ended_at,
      mode: g.mode,
      day: g.day,
      result: g.result,
      reason: g.reason,
      rounds: g.rounds,
      durationMs: g.ended_at ? g.ended_at - g.started_at : null,
      party,
      mvp,
      undos: gameUndos.get(g.id) ?? 0,
      tweaks: gameTweaks.get(g.id) ?? 0,
      source: g.source,
    };
  });

  // ---- finalize players ----
  for (const ps of P.values()) {
    Object.assign(ps, rate(pWins.get(ps.id) ?? 0, pFinished.get(ps.id) ?? 0));
    const ph = pHero.get(ps.id) ?? new Map();
    ps.heroes = [...ph.entries()]
      .map(([heroId, v]) => ({ heroId, name: HEROES[heroId]?.name ?? heroId, ...v }))
      .sort((a, b) => b.games - a.games);
    ps.favouriteHero = ps.heroes[0]?.heroId ?? null;
    const t = turnMs.get(ps.id);
    ps.turns = t?.n ?? 0;
    ps.avgTurnMs = t && t.n ? Math.round(t.ms / t.n) : null;
    let exp = 0;
    let act = 0;
    let sn = 0;
    let rolls = 0;
    for (const e of dice.values())
      if (e.playerId === ps.id && e.kind !== 'ini') {
        exp += e.expected;
        act += e.actual;
        sn += e.snags;
        rolls += e.rolls;
      }
    ps.luck = exp > 0 ? act / exp : null;
    ps.snagRate = rolls ? sn / rolls : null;
    const nm = nemesis.get(ps.id);
    if (nm && nm.size) {
      const [foeId, damage] = [...nm.entries()].sort((a, b) => b[1] - a[1])[0];
      ps.nemesis = { foeId, name: foeS(foeId).name, damage };
    }
    ps.bySize = [...(pSize.get(ps.id) ?? new Map()).entries()].map(([size, v]) => ({ size, ...v })).sort((a, b) => a.size - b.size);
  }

  // ---- finalize heroes ----
  for (const hs of H.values()) {
    hs.versions = [...(hVer.get(hs.id)?.values() ?? [])];
    hs.players = [...(hPlayers.get(hs.id)?.entries() ?? [])].map(([playerId, v]) => ({ playerId, name: playerName(playerId), ...v }));
    hs.partners = [...(hPartners.get(hs.id)?.entries() ?? [])].map(([heroId, v]) => ({ heroId, name: HEROES[heroId]?.name ?? heroId, ...v }));
    hs.damagePerGame = hs.played ? hs.damageDealt / hs.played : null;
    let def: ReturnType<typeof heroDef> | null = null;
    try {
      def = heroDef(hs.id);
    } catch {
      def = null;
    }
    hs.skillUses = [...(skillUses.get(hs.id)?.entries() ?? [])]
      .map(([skillId, uses]) => ({ skillId, name: def?.skills.find((s) => s.id === skillId)?.name ?? skillId, uses }))
      .sort((a, b) => b.uses - a.uses);
    hs.fallbackUses = [...(fbUses.get(hs.id)?.entries() ?? [])]
      .map(([skillId, uses]) => ({ skillId, name: def?.fallback.find((s) => s.id === skillId)?.name ?? skillId, uses }))
      .sort((a, b) => b.uses - a.uses);
  }
  for (const e of dice.values()) e.luck = e.expected > 0 ? e.actual / e.expected : null;

  // ---- overview ----
  const done = games.filter((g) => finished(g)).sort((a, b) => (a.ended_at ?? 0) - (b.ended_at ?? 0));
  let longest = 0;
  let run = 0;
  for (const g of done) {
    run = g.result === 'win' ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let currentStreak: Ledger['overview']['currentStreak'] = null;
  if (done.length) {
    const last = done[done.length - 1].result!;
    let n = 0;
    for (let i = done.length - 1; i >= 0 && done[i].result === last; i--) n++;
    currentStreak = { result: last, length: n };
  }
  const partyCount = new Map<string, number>();
  for (const g of games) {
    const k = (partsByGame.get(g.id) ?? []).map((p) => p.hero_id).sort().join('+');
    if (k) inc(partyCount, k);
  }
  const common = [...partyCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const timeline = new Map<string, { date: string; games: number; wins: number }>();
  for (const g of done) {
    const date = new Date(g.ended_at!).toISOString().slice(0, 10);
    const t = timeline.get(date) ?? { date, games: 0, wins: 0 };
    t.games++;
    t.wins += g.result === 'win' ? 1 : 0;
    timeline.set(date, t);
  }
  const wins = done.filter((g) => g.result === 'win').length;

  return {
    generatedAt: Date.now(),
    overview: {
      games: games.length,
      finished: done.length,
      wins,
      losses: done.length - wins,
      winRate: done.length ? wins / done.length : null,
      players: P.size,
      avgRounds: done.length ? done.reduce((a, g) => a + (g.rounds ?? 0), 0) / done.length : null,
      avgDurationMs: done.length ? done.reduce((a, g) => a + ((g.ended_at ?? 0) - g.started_at), 0) / done.length : null,
      damageDealt: totalDamage,
      rolls: totalRolls,
      longestWinStreak: longest,
      currentStreak,
      commonParty: common ? { heroes: common[0].split('+').map((id) => HEROES[id]?.name ?? id), games: common[1] } : null,
      timeline: [...timeline.values()].sort((a, b) => a.date.localeCompare(b.date)),
    },
    players: [...P.values()].sort((a, b) => b.played - a.played || a.name.localeCompare(b.name)),
    heroes: [...H.values()].sort((a, b) => b.played - a.played),
    matrix: [...matrix.values()],
    dice: [...dice.values()].sort((a, b) => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind)),
    foes: [...foes.values()].sort((a, b) => b.damageDealt - a.damageDealt),
    games: summaries.slice(0, 100),
  };
}

export function gameDetail(db: DB, id: string) {
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow | undefined;
  if (!game) return null;
  const party = db.prepare('SELECT * FROM participants WHERE game_id = ?').all(id) as PartRow[];
  const events = (
    db.prepare('SELECT id, action_id, seq, ts, type, round, turn_no, actor_player_id, actor_unit_id, data, undone FROM events WHERE game_id = ? ORDER BY id').all(id) as (EvRow & {
      id: number;
      undone: number;
      round: number;
    })[]
  ).map((e) => ({ ...e, data: JSON.parse(e.data) }));
  return { game: { ...game, content: JSON.parse(game.content) }, party, events };
}
