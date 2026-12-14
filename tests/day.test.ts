import { describe, expect, it } from 'vitest';
import { GameSession, MAX_LOOT, createGame, getHero, scoutStacks, type GameState } from '../src/engine';
import { botTurn, runAuto } from './helpers';
import { setCustomContent } from '../src/content';
import type { EncounterDef } from '../src/content/schema';
import { validateEncounter, validateLoot } from '../src/content/validate';
import { openDb } from '../src/server/db';
import { ContentStore } from '../src/server/content';

function adventure(seed = 11, seats = [
  { heroDefId: 'kip', playerId: 'p1' },
  { heroDefId: 'bramble', playerId: 'p2' },
], opts: { maxDays?: number; progressGoal?: number } = {}) {
  const { state } = createGame({ gameId: 'g1', seed, now: 1000, mode: 'adventure', day: 1, seats, ...opts });
  return GameSession.start(state);
}

const ok = (r: { ok: boolean; error?: string }) => {
  if (!r.ok) throw new Error(r.error);
};

/** Vote for the first choice that has a battle and begin it. */
function playDayToBattle(s: GameSession) {
  const card = s.state.defs!.encounters![s.state.adventure!.card];
  const pick = Math.max(0, card.choices.findIndex((c) => c.battle));
  ok(s.dispatch({ type: 'vote', choice: pick }, 'p1', 1100));
  ok(s.dispatch({ type: 'vote', choice: pick }, 'p2', 1100));
  if (s.state.adventure!.step !== 'battle') throw new Error('no battle');
  ok(s.dispatch({ type: 'begin-battle' }, 'p1', 1500));
}

/** Vote for the first choice that has a battle, then play it out. */
function playDay(s: GameSession) {
  const a = s.state.adventure!;
  const card = s.state.defs!.encounters![a.card];
  const pick = Math.max(0, card.choices.findIndex((c) => c.battle));
  ok(s.dispatch({ type: 'vote', choice: pick }, 'p1', 1100));
  ok(s.dispatch({ type: 'vote', choice: pick }, 'p2', 1100));
  if (s.state.adventure!.step === 'battle') {
    ok(s.dispatch({ type: 'begin-battle' }, 'p1', 1500));
    for (let i = 0; i < 300 && s.state.adventure!.step === 'battle' && !s.state.result; i++) {
      runAuto(s);
      if (s.state.adventure!.step !== 'battle' || s.state.result) break;
      if (!botTurn(s)) break;
    }
  }
}

function finishLockpick(s: GameSession) {
  ok(s.dispatch({ type: 'lockpick-done', unitId: 'hero-kip' }, 'p1', 5000));
  ok(s.dispatch({ type: 'lockpick-done', unitId: 'hero-bramble' }, 'p2', 5000));
}

describe('day cycle', () => {
  it('starts an adventure on day 1 with an encounter card and no battle', () => {
    const st = adventure().state;
    expect(st.day).toBe(1);
    expect(st.battle).toBeNull();
    expect(st.adventure!.step).toBe('encounter');
    expect(st.defs!.encounters![st.adventure!.card]).toBeTruthy();
    // Solo-deck cards stay out of a two-hero game.
    const all = [st.adventure!.card, ...st.adventure!.encounterDeck];
    expect(all.every((id) => st.defs!.encounters![id].deck === 'general')).toBe(true);
    expect(getHero(st, 'hero-kip').loot).toEqual([]);
  });

  it('waits for every player to vote, then starts the battle', () => {
    const s = adventure();
    ok(s.dispatch({ type: 'vote', choice: 0 }, 'p1', 1100));
    expect(s.state.adventure!.step).toBe('encounter');
    // A vote can still be changed or undone before everyone has voted.
    expect(s.meta().canUndo).toBe(true);
    ok(s.dispatch({ type: 'vote', choice: 0 }, 'p2', 1100));
    const a = s.state.adventure!;
    expect(a.choice).toBe(0);
    expect(a.tied).toBeNull();
    const c = s.state.defs!.encounters![a.card].choices[0];
    if (c.battle) {
      expect(a.step).toBe('battle');
      expect(s.state.battle!.phase).toBe('deploy');
      expect(s.state.battle!.threat).toBe(Math.round(1 * 2 * (c.threat ?? 1)));
    }
    expect(s.meta().canUndo).toBe(false);
  });

  it('settles a tied vote at random between the tied choices', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = adventure(seed);
      const n = s.state.defs!.encounters![s.state.adventure!.card].choices.length;
      if (n < 2) continue;
      ok(s.dispatch({ type: 'vote', choice: 0 }, 'p1', 1100));
      ok(s.dispatch({ type: 'vote', choice: 1 }, 'p2', 1100));
      const a = s.state.adventure!;
      expect(a.tied).toEqual([0, 1]);
      expect([0, 1]).toContain(a.choice);
      return;
    }
    throw new Error('no card with two choices');
  });

  it('pays rewards after a won battle, then runs lockpicking and camp', () => {
    let s: GameSession | null = null;
    for (let seed = 1; seed < 30 && !s; seed++) {
      const t = adventure(seed);
      playDay(t);
      if (t.state.battle?.result === 'win') s = t;
    }
    expect(s).toBeTruthy();
    const st = s!.state;
    const a = st.adventure!;
    expect(a.step).toBe('lockpick');
    expect(a.rewards).not.toBeNull();
    expect(a.progress).toBe(a.rewards!.progress);
    expect(getHero(st, 'hero-kip').training).toBe(a.rewards!.training);
    expect(a.spoils).toEqual(a.rewards!.loot);
    // Defeated foes went back under their stacks.
    const total = Object.values(st.stacks).flat().length;
    const created = createGame({ gameId: 'x', seed: 1, now: 0, mode: 'adventure', day: 1, seats: st.seats.map((x) => ({ heroDefId: st.units[x.heroId].defId, playerId: x.playerId })) }).state;
    expect(total).toBe(Object.values(created.stacks).flat().length);

    finishLockpick(s!);
    expect(s!.state.adventure!.step).toBe('camp');
    expect(s!.dispatch({ type: 'next-day' }, 'p1', 6000).ok).toBe(false);
  });

  it('fully heals and revives a knocked-out hero; a knocked-out hero can only heal', () => {
    const s = adventure();
    const st = s.state as GameState;
    st.adventure!.step = 'lockpick';
    const kip = getHero(st, 'hero-kip');
    kip.ko = true;
    kip.hp = 0;
    finishLockpick(s);
    expect(s.dispatch({ type: 'camp-scout', unitId: 'hero-kip' }, 'p1', 6000).ok).toBe(false);
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-kip' }, 'p1', 6000));
    const k2 = getHero(s.state, 'hero-kip');
    expect(k2.ko).toBe(false);
    expect(k2.hp).toBeGreaterThan(0);
    expect(s.state.adventure!.camp['hero-kip'].done).toBe(true);
  });

  it('search needs a loot card to give up, rolls six dice and keeps one card', () => {
    const s = adventure(5);
    const st = s.state as GameState;
    st.adventure!.step = 'lockpick';
    finishLockpick(s);
    expect(s.dispatch({ type: 'camp-search', unitId: 'hero-kip', discard: 0 }, 'p1', 6000).ok).toBe(false);
    const a = s.state.adventure!;
    getHero(s.state, 'hero-kip').loot.push(a.lootDeck.shift()!);
    ok(s.dispatch({ type: 'camp-search', unitId: 'hero-kip', discard: 0 }, 'p1', 6000));
    const c = s.state.adventure!.camp['hero-kip'];
    expect(c.search!.faces).toHaveLength(6);
    const snags = c.search!.faces.filter((f) => f.kind === 'snag').length;
    expect(c.search!.drawn.length).toBeLessThanOrEqual(snags);
    if (c.search!.drawn.length) {
      expect(c.done).toBe(false);
      ok(s.dispatch({ type: 'search-keep', unitId: 'hero-kip', index: 0 }, 'p1', 6000));
      expect(getHero(s.state, 'hero-kip').loot).toEqual([c.search!.drawn[0]]);
    } else expect(getHero(s.state, 'hero-kip').loot).toEqual([]);
    expect(s.state.adventure!.camp['hero-kip'].done).toBe(true);
  });

  it('scouting looks at a stack the roll allows and can bottom the foe', () => {
    expect(scoutStacks(3)).toEqual(['1']);
    expect(scoutStacks(4)).toEqual(['1', '5']);
    expect(scoutStacks(6)).toEqual(['1', '5', '20']);
    const s = adventure();
    (s.state as GameState).adventure!.step = 'lockpick';
    finishLockpick(s);
    ok(s.dispatch({ type: 'camp-scout', unitId: 'hero-kip' }, 'p1', 6000));
    const roll = s.state.adventure!.camp['hero-kip'].scout!.roll;
    if (roll < 6) expect(s.dispatch({ type: 'scout-look', unitId: 'hero-kip', stack: '20' }, 'p1', 6000).ok).toBe(false);
    const top = s.state.stacks['1'][0];
    ok(s.dispatch({ type: 'scout-look', unitId: 'hero-kip', stack: '1' }, 'p1', 6000));
    expect(s.state.adventure!.camp['hero-kip'].scout!.seen).toBe(top);
    ok(s.dispatch({ type: 'scout-place', unitId: 'hero-kip', bottom: true }, 'p1', 6000));
    const stack = s.state.stacks['1'];
    expect(stack[stack.length - 1]).toBe(top);
  });

  it('caps loot at four per hero', () => {
    const s = adventure();
    const st = s.state as GameState;
    st.adventure!.step = 'camp';
    const kip = getHero(st, 'hero-kip');
    kip.loot = st.adventure!.lootDeck.splice(0, MAX_LOOT);
    st.adventure!.spoils = st.adventure!.lootDeck.splice(0, 1);
    expect(s.dispatch({ type: 'take-spoils', unitId: 'hero-kip', index: 0 }, 'p1', 6000).ok).toBe(false);
    ok(s.dispatch({ type: 'discard-loot', unitId: 'hero-kip', index: 0 }, 'p1', 6000));
    ok(s.dispatch({ type: 'take-spoils', unitId: 'hero-kip', index: 0 }, 'p1', 6000));
    expect(getHero(s.state, 'hero-kip').loot).toHaveLength(MAX_LOOT);
  });

  it('only the hero’s player can act for them at camp', () => {
    const s = adventure();
    (s.state as GameState).adventure!.step = 'lockpick';
    expect(s.dispatch({ type: 'lockpick-done', unitId: 'hero-kip' }, 'p2', 5000).ok).toBe(false);
  });

  it('moves to the next day, and ends on the goal or the last day', () => {
    const s = adventure(3, undefined, { maxDays: 2, progressGoal: 99 });
    const st = s.state as GameState;
    st.adventure!.step = 'lockpick';
    finishLockpick(s);
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-kip' }, 'p1', 6000));
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-bramble' }, 'p2', 6000));
    const first = s.state.adventure!.card;
    ok(s.dispatch({ type: 'next-day' }, 'p1', 7000));
    expect(s.state.day).toBe(2);
    expect(s.state.adventure!.step).toBe('encounter');
    expect(s.state.adventure!.encounterDiscard).toContain(first);
    // Day 2 is the last day: finishing it without reaching the goal loses.
    (s.state as GameState).adventure!.step = 'lockpick';
    finishLockpick(s);
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-kip' }, 'p1', 8000));
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-bramble' }, 'p2', 8000));
    ok(s.dispatch({ type: 'next-day' }, 'p1', 9000));
    expect(s.state.result).toBe('loss');

    const w = adventure(3, undefined, { progressGoal: 1 });
    (w.state as GameState).adventure!.step = 'lockpick';
    (w.state as GameState).adventure!.progress = 1;
    finishLockpick(w);
    ok(w.dispatch({ type: 'camp-heal', unitId: 'hero-kip' }, 'p1', 6000));
    ok(w.dispatch({ type: 'camp-heal', unitId: 'hero-bramble' }, 'p2', 6000));
    ok(w.dispatch({ type: 'next-day' }, 'p1', 7000));
    expect(w.state.result).toBe('win');
  });

  it('a wipe skips rewards and lockpicking but the adventure goes on', () => {
    const s = adventure(4);
    playDayToBattle(s);
    for (const id of s.state.party) ok(s.dispatch({ type: 'tweak-hp', unitId: id, delta: -99 }, 'p1', 2000));
    runAuto(s);
    const st = s.state;
    expect(st.result).toBeNull();
    expect(st.battle!.result).toBe('wipe');
    expect(st.adventure!.step).toBe('camp');
    expect(st.adventure!.rewards).toBeNull();
    expect(st.adventure!.progress).toBe(0);
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-kip' }, 'p1', 6000));
    ok(s.dispatch({ type: 'camp-heal', unitId: 'hero-bramble' }, 'p2', 6000));
    ok(s.dispatch({ type: 'next-day' }, 'p1', 7000));
    expect(s.state.day).toBe(2);
    expect(getHero(s.state, 'hero-kip').ko).toBe(false);
  });

  it('any player can concede, which ends the adventure', () => {
    const s = adventure();
    ok(s.dispatch({ type: 'concede' }, 'p2', 1100));
    expect(s.state.result).toBe('loss');
    expect(s.state.log.some((e) => e.type === 'game_ended' && e.data.reason === 'conceded')).toBe(true);
  });
});

describe('encounter and loot content', () => {
  const card = (patch: Partial<EncounterDef> = {}): EncounterDef => ({
    id: 'test-bridge',
    version: 'v1',
    title: 'Test Bridge',
    deck: 'general',
    story: 'A test card.',
    choices: [
      { text: 'Cross.', battle: true, threat: 2, foes: ['gravel-hound'], rewards: { loot: 1 } },
      { text: 'Wait.', battle: false, rewards: { training: 1 } },
    ],
    rewards: { progress: 2 },
    ...patch,
  });

  it('validates encounter cards', () => {
    expect(validateEncounter(card()).errors).toEqual([]);
    expect(validateEncounter(card({ choices: [] })).errors.length).toBeGreaterThan(0);
    const four = card().choices.concat(card().choices);
    expect(validateEncounter(card({ choices: four })).errors.length).toBeGreaterThan(0);
    expect(validateEncounter(card({ rewards: { progress: -1 } })).errors.length).toBeGreaterThan(0);
    expect(validateLoot({ id: 'test-cup', version: 'v1', name: 'Cup', rare: false, text: 'Drink.' }).status).toBe('ready');
  });

  it('saves cards in the Workshop store and deals them into new adventures', () => {
    const db = openDb(':memory:');
    const store = new ContentStore(db);
    try {
      store.save('encounter', card({ deck: 'solo' }), 'tester');
      store.save('loot', { id: 'test-cup', version: 'v1', name: 'Cup', rare: true, text: 'Drink.' }, 'tester');
      expect(store.playable().encounters.map((e) => e.id)).toContain('test-bridge');
      const solo = createGame({ gameId: 'g', seed: 2, now: 0, mode: 'adventure', day: 1, seats: [{ heroDefId: 'kip', playerId: 'p1' }] }).state;
      expect([solo.adventure!.card, ...solo.adventure!.encounterDeck]).toContain('test-bridge');
      expect(solo.adventure!.rareLootDeck).toContain('test-cup');
      const duo = adventure().state;
      expect([duo.adventure!.card, ...duo.adventure!.encounterDeck]).not.toContain('test-bridge');
    } finally {
      setCustomContent({ heroes: [], foes: [] });
      db.close();
    }
  });

  it('adds a choice’s extra foes to the front of the battle queue', () => {
    setCustomContent({ heroes: [], foes: [], encounters: [card()] });
    try {
      for (let seed = 1; seed < 60; seed++) {
        const s = adventure(seed);
        if (s.state.adventure!.card !== 'test-bridge') continue;
        ok(s.dispatch({ type: 'vote', choice: 0 }, 'p1', 1100));
        ok(s.dispatch({ type: 'vote', choice: 0 }, 'p2', 1100));
        const b = s.state.battle!;
        expect(b.threat).toBe(4);
        const onBoard = Object.values(s.state.units).filter((u) => u.side === 'foe').map((u) => u.defId);
        expect([...onBoard, ...b.queue]).toContain('gravel-hound');
        return;
      }
      throw new Error('test card never drawn');
    } finally {
      setCustomContent({ heroes: [], foes: [] });
    }
  });

  it('a choice with no battle pays its rewards straight away', () => {
    setCustomContent({ heroes: [], foes: [], encounters: [card()] });
    try {
      const s = adventure(1);
      ok(s.dispatch({ type: 'vote', choice: 1 }, 'p1', 1100));
      ok(s.dispatch({ type: 'vote', choice: 1 }, 'p2', 1100));
      expect(s.state.battle).toBeNull();
      expect(s.state.adventure!.step).toBe('lockpick');
      expect(s.state.adventure!.progress).toBe(2);
      expect(getHero(s.state, 'hero-kip').training).toBe(1);
    } finally {
      setCustomContent({ heroes: [], foes: [] });
    }
  });
});
