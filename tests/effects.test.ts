import { describe, expect, it } from 'vitest';
import { GameSession, createGame, getHero, stat, type RolledDie } from '../src/engine';
import type { EffectSpec, Face, HeroDef, PlacementCode } from '../src/content/schema';
import { KIP } from '../src/content/sample/heroes';
import { validateHero } from '../src/content/validate';
import { openDb } from '../src/server/db';
import { ContentStore } from '../src/server/content';
import { runAuto } from './helpers';

const ME = 'hero-testwick';
const PAL = 'hero-bramble';

/** An original test hero with every skill learned and a text-only innate. */
function testHero(patch: Partial<HeroDef> = {}): HeroDef {
  const h = structuredClone(KIP) as HeroDef;
  h.id = 'testwick';
  h.name = 'Testwick';
  h.version = 'v1';
  h.innate = { name: 'Plain', text: '-', upgradedName: 'Plainer', upgradedText: '-' };
  for (const s of h.skills) {
    s.starting = true;
    s.die.faces = s.die.faces.map((f) => (f.kind === 'skill' ? { ...f, code: f.placement === 'ready' ? 'A' : 'I' } : f)) as typeof s.die.faces;
  }
  return { ...h, ...patch };
}

const SK = KIP.skills.map((s) => s.id);

/** A battle with Testwick (p1) and Bramble (p2), stopped at the start of Testwick's turn. */
function atMyTurn(h: HeroDef = testHero()) {
  const store = new ContentStore(openDb(':memory:'));
  store.save('hero', h, 'Sam');
  const { state } = createGame({
    gameId: 'g-fx',
    seed: 5,
    now: 1000,
    mode: 'sandbox',
    day: 1,
    seats: [
      { heroDefId: h.id, playerId: 'p1' },
      { heroDefId: 'bramble', playerId: 'p2' },
    ],
  });
  const s = GameSession.start(state);
  expect(s.dispatch({ type: 'begin-battle' }, 'p1', 1500)).toMatchObject({ ok: true });
  toMyTurn(s);
  return s;
}

function toMyTurn(s: GameSession) {
  for (let i = 0; i < 20; i++) {
    runAuto(s);
    const t = s.state.battle?.heroTurn;
    if (!t) throw new Error('battle over');
    if (t.unitId === ME) return;
    expect(s.dispatch({ type: 'end-turn', unitId: t.unitId }, 'p2', 1600)).toMatchObject({ ok: true });
  }
  throw new Error('never got a turn');
}

const fx = (effect: EffectSpec, code: PlacementCode = 'I', label = 'fx'): Face => ({ kind: 'skill', label, icon: 'star', effect, placement: 'instant', code, text: '' });

/** Pretend Testwick just rolled these skill-die faces. */
function rolled(s: GameSession, faces: [string, Face][]) {
  const t = s.state.battle!.heroTurn!;
  t.rollId = 99;
  t.rolled = faces.map(([skillId, face]): RolledDie => ({
    ref: { kind: 'skill', skillId },
    dieId: `testwick:${skillId}`,
    faceIndex: 0,
    face,
    status: face.kind === 'blank' ? 'wasted' : 'pending',
  }));
}

const me = (s: GameSession) => getHero(s.state, ME);
const use = (s: GameSession, i: number, targetId?: string) => s.dispatch({ type: 'use-face', unitId: ME, rolledIndex: i, targetId }, 'p1', 2000);

describe('multiply and re-roll faces', () => {
  it('multiplies the amounts of the chosen dice rolled with it', () => {
    const s = atMyTurn();
    rolled(s, [
      [SK[0], fx({ op: 'multiply', factor: 3, skills: [SK[1]] })],
      [SK[1], fx({ op: 'buff', amount: 2, target: 'self' })],
      [SK[2], fx({ op: 'buff', amount: 1, target: 'self' })],
    ]);
    expect(use(s, 0)).toMatchObject({ ok: true });
    expect(s.state.battle!.heroTurn!.rolled![1].mult).toBe(3);
    expect(s.state.battle!.heroTurn!.rolled![2].mult).toBeUndefined();
    use(s, 1);
    expect(me(s).buffHp).toBe(6);
  });

  it('refuses to multiply when none of its dice were rolled, and leaves the die fresh', () => {
    const s = atMyTurn();
    rolled(s, [[SK[0], fx({ op: 'multiply', factor: 2, skills: [SK[1]] })]]);
    expect(use(s, 0)).toMatchObject({ ok: false });
    expect(s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2100)).toMatchObject({ ok: true });
    expect(me(s).skills[SK[0]].spent).toBe(false);
  });

  it('re-rolls the chosen dice, blanks included, as many times as it says', () => {
    const s = atMyTurn();
    rolled(s, [
      [SK[0], fx({ op: 'reroll', times: 1, skills: [SK[1]] })],
      [SK[1], { kind: 'blank' }],
    ]);
    expect(s.dispatch({ type: 'reroll', unitId: ME, rolledIndex: 1 }, 'p1', 2000)).toMatchObject({ ok: false });
    expect(use(s, 0)).toMatchObject({ ok: true });
    expect(s.dispatch({ type: 'reroll', unitId: ME, rolledIndex: 1 }, 'p1', 2000)).toMatchObject({ ok: true });
    expect(s.state.log.at(-1)!.data.purpose).toBe('reroll');
    expect(s.dispatch({ type: 'reroll', unitId: ME, rolledIndex: 1 }, 'p1', 2000)).toMatchObject({ ok: false });
  });
});

describe('snags, loot and must-use dice', () => {
  it('banks every snag a snag face is worth', () => {
    const s = atMyTurn();
    me(s).snags = 0;
    rolled(s, [[SK[0], { kind: 'snag', count: 3 }]]);
    expect(use(s, 0)).toMatchObject({ ok: true });
    expect(me(s).snags).toBe(3);
  });

  it('only draws loot during an adventure', () => {
    const s = atMyTurn();
    rolled(s, [[SK[0], fx({ op: 'loot', amount: 2 })]]);
    const r = use(s, 0);
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/adventure/);
  });

  it('will not keep a must-use die, and applies it at the end of the turn', () => {
    const h = testHero();
    h.skills[0].mandatory = true;
    const s = atMyTurn(h);
    rolled(s, [[SK[0], fx({ op: 'buff', amount: 2, target: 'self' })]]);
    expect(s.dispatch({ type: 'keep-face', unitId: ME, rolledIndex: 0 }, 'p1', 2000)).toMatchObject({ ok: false });
    expect(s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2000)).toMatchObject({ ok: true });
    expect(s.state.log.find((e) => e.type === 'buff_gained' && e.data.targetId === ME)?.data.amount).toBe(2);
    expect(me(s).skills[SK[0]].spent).toBe(true);
  });
});

describe('revive', () => {
  it('brings a knocked-out hero back where their player picks, joining next round', () => {
    const s = atMyTurn();
    expect(s.dispatch({ type: 'tweak-hp', unitId: PAL, delta: -99 }, 'p1', 1900)).toMatchObject({ ok: true });
    expect(getHero(s.state, PAL).ko).toBe(true);
    rolled(s, [[SK[0], fx({ op: 'revive', amount: 2, target: 'any-hero' })]]);
    expect(use(s, 0)).toMatchObject({ ok: true });
    const pal = getHero(s.state, PAL);
    expect(pal).toMatchObject({ ko: false, hp: 2, pos: null });
    const p = s.state.pending![0];
    expect(p.kind).toBe('place');
    if (p.kind !== 'place') throw new Error();
    // Bramble fights in melee, so they come back to the front row.
    expect(p.options.every((o) => o.row === 2)).toBe(true);
    // Everything else waits for the choice, and only Bramble's player makes it.
    expect(s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2000)).toMatchObject({ ok: false });
    expect(s.dispatch({ type: 'choose', to: p.options[0] }, 'p1', 2000)).toMatchObject({ ok: false });
    expect(s.dispatch({ type: 'choose', to: p.options[0] }, 'p2', 2000)).toMatchObject({ ok: true });
    expect(getHero(s.state, PAL).pos).toEqual(p.options[0]);
    expect(s.state.pending).toBeUndefined();
    expect(s.state.battle!.order).not.toContain(PAL);
    const round = s.state.battle!.round;
    s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2100);
    for (let i = 0; i < 20 && s.state.battle?.round === round; i++) {
      runAuto(s);
      const t = s.state.battle?.heroTurn;
      if (t) s.dispatch({ type: 'end-turn', unitId: t.unitId }, t.unitId === ME ? 'p1' : 'p2', 2200);
    }
    if (s.state.battle?.phase === 'fight' && !getHero(s.state, PAL).ko) expect(s.state.battle.order).toContain(PAL);
  });

  it('a revive face in the Locked area saves its hero from a knockout', () => {
    const s = atMyTurn();
    rolled(s, [[SK[0], fx({ op: 'revive', amount: 3, target: 'any-hero' }, 'L', 'Save')]]);
    expect(use(s, 0)).toMatchObject({ ok: true });
    expect(me(s).locked).toHaveLength(1);
    expect(s.dispatch({ type: 'tweak-hp', unitId: ME, delta: -99 }, 'p1', 2000)).toMatchObject({ ok: true });
    expect(me(s)).toMatchObject({ ko: false, hp: 3 });
    expect(me(s).locked ?? []).toHaveLength(0);
    expect(s.state.log.some((e) => e.type === 'locked_revive')).toBe(true);
  });

  it('other locked faces are used on a later turn', () => {
    const s = atMyTurn();
    rolled(s, [[SK[0], fx({ op: 'buff', amount: 2, target: 'self' }, 'L')]]);
    use(s, 0);
    const buff = me(s).buffHp;
    expect(s.dispatch({ type: 'use-locked', unitId: ME, index: 0 }, 'p1', 2000)).toMatchObject({ ok: true });
    expect(me(s).buffHp).toBe(buff + 2);
  });
});

describe('stat changes and healing over time', () => {
  it('a turn-long change ends with the turn; Health changes raise the current Health too', () => {
    const s = atMyTurn();
    const dex = stat(me(s), 'dex');
    const hp = me(s).hp;
    rolled(s, [
      [SK[0], fx({ op: 'modify', stat: 'dex', amount: 2, target: 'self', duration: 'turn' })],
      [SK[1], fx({ op: 'modify', stat: 'hp', amount: 3, target: 'self', duration: 'battle' })],
    ]);
    use(s, 0);
    use(s, 1);
    expect(stat(me(s), 'dex')).toBe(dex + 2);
    expect(me(s).hp).toBe(hp + 3);
    s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2100);
    expect(stat(getHero(s.state, ME), 'dex')).toBe(dex);
    expect(getHero(s.state, ME).mods).toHaveLength(1);
  });

  it('heals at the start of the target’s turn for the number of turns given', () => {
    const s = atMyTurn();
    me(s).hp = 1;
    rolled(s, [[SK[0], fx({ op: 'regen', amount: 1, target: 'self', turns: 1 })]]);
    use(s, 0);
    expect(me(s).regen).toEqual([{ amount: 1, turns: 1, label: 'fx' }]);
    s.dispatch({ type: 'end-turn', unitId: ME }, 'p1', 2100);
    toMyTurn(s);
    expect(s.state.log.some((e) => e.type === 'healed' && e.data.kind === 'regen')).toBe(true);
    expect(me(s).regen).toBeUndefined();
  });
});

describe('innate: awakened trigger and hero choices', () => {
  it('fires "as soon as you awaken it" abilities, and asks who an any-hero effect goes to', () => {
    const h = testHero({
      innate: {
        name: 'Spark',
        text: '-',
        upgradedName: 'Blaze',
        upgradedText: 'When awakened, give any hero 4 Buff HP.',
        upgradedEffects: [{ id: 'blaze', trigger: 'awakened', effect: { op: 'buff', amount: 4, target: 'any-hero' } }],
      },
    });
    expect(validateHero(h).errors).toEqual([]);
    const s = atMyTurn(h);
    me(s).snags = 5;
    expect(s.dispatch({ type: 'fallback', unitId: ME, skillId: 'awaken' }, 'p1', 2000)).toMatchObject({ ok: true });
    const p = s.state.pending?.[0];
    expect(p).toMatchObject({ kind: 'target', chooser: ME });
    expect(s.dispatch({ type: 'choose', targetId: PAL }, 'p1', 2000)).toMatchObject({ ok: true });
    expect(getHero(s.state, PAL).buffHp).toBeGreaterThanOrEqual(4);
  });
});

describe('validation of the new effects', () => {
  it('accepts locked faces and the new effects, and keeps multiply on rolled faces', () => {
    const h = testHero();
    h.skills[0].die.faces[0] = fx({ op: 'multiply', factor: 2, skills: [SK[1]] });
    h.skills[0].die.faces[1] = fx({ op: 'revive', amount: 2, target: 'any-hero' }, 'L');
    h.skills[0].die.faces[2] = { kind: 'snag', count: 2 };
    h.skills[0].die.faces[3] = fx({ op: 'modify', stat: 'atk', amount: 1, target: 'any-hero', duration: 'adventure' });
    h.skills[0].mandatory = true;
    const r = validateHero(h);
    expect(r.errors).toEqual([]);
    expect(r.needsCode).toEqual([]);
    h.skills[0].die.faces[4] = fx({ op: 'multiply', factor: 2, skills: [SK[0]] });
    h.fallback[0].effect = { op: 'reroll', times: 1, skills: [SK[1]] };
    const bad = validateHero(h).errors.map((e) => e.message).join(' ');
    expect(bad).toMatch(/own die/);
    expect(bad).toMatch(/rolled skill die face/);
  });
});
