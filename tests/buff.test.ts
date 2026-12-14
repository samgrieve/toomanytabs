import { describe, expect, it } from 'vitest';
import { GameSession, Rng, getHero, type GameState } from '../src/engine';
import { dealDamage, type Ctx } from '../src/engine/rules';
import { withDefs } from '../src/content';
import type { HeroDef } from '../src/content/schema';
import { KIP } from '../src/content/sample/heroes';
import { normalizeHero, validateHero } from '../src/content/validate';
import { newSession, playToEnd, runAuto } from './helpers';

function ctxFor(s: GameState): Ctx {
  return { s, rng: new Rng(1), events: [], now: 5000, actorPlayerId: null, revealed: null };
}

/** A battle in progress, with Bramble (p2) on the board. */
function inBattle() {
  const s = newSession(11);
  s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
  runAuto(s);
  return s;
}

function hit(state: GameState, id: string, amount: number, kind: 'attack' | 'foe-attack' | 'attrition' = 'foe-attack', pierce = false) {
  const s = structuredClone(state);
  const ctx = ctxFor(s);
  withDefs(s.defs, () => dealDamage(ctx, null, id, amount, kind, pierce));
  return { s, ev: ctx.events.find((e) => e.type === 'damage')!.data as Record<string, number> };
}

describe('Buff HP', () => {
  it('new heroes start with none', () => {
    expect(getHero(newSession().state, 'hero-kip').buffHp).toBe(0);
  });

  it('soaks damage after Ready Defense dice and before Health', () => {
    const st = structuredClone(inBattle().state);
    const h = getHero(st, 'hero-bramble');
    h.ready = [{ value: 1, source: 'def-die' }];
    h.buffHp = 2;
    const hp = h.hp;
    const { s, ev } = hit(st, h.id, 4);
    const after = getHero(s, h.id);
    expect(after.ready).toEqual([]);
    expect(after.buffHp).toBe(0);
    expect(after.hp).toBe(hp - 1);
    expect(ev).toMatchObject({ absorbed: 1, buffAbsorbed: 2, dealt: 1 });
  });

  it('is not skipped by piercing damage or attrition', () => {
    const st = structuredClone(inBattle().state);
    const h = getHero(st, 'hero-bramble');
    h.ready = [{ value: 3, source: 'def-die' }];
    h.buffHp = 2;
    const hp = h.hp;
    for (const [kind, pierce] of [['foe-attack', true], ['attrition', false]] as const) {
      const { s } = hit(st, h.id, 3, kind, pierce);
      const after = getHero(s, h.id);
      expect(after.ready[0].value).toBe(3);
      expect(after.buffHp).toBe(0);
      expect(after.hp).toBe(hp - 1);
    }
  });

  it('is lost on a KO', () => {
    const st = structuredClone(inBattle().state);
    const h = getHero(st, 'hero-bramble');
    h.buffHp = 1;
    const { s } = hit(st, h.id, h.hp + 1);
    expect(getHero(s, h.id).ko).toBe(true);
    expect(getHero(s, h.id).buffHp).toBe(0);
  });

  it('comes from a fallback skill, stacks, and is not healed back', () => {
    const sess = inBattle();
    for (let i = 0; i < 40 && sess.state.battle?.heroTurn?.unitId !== 'hero-bramble'; i++) {
      const t = sess.state.battle?.heroTurn;
      if (t) sess.dispatch({ type: 'end-turn', unitId: t.unitId }, t.unitId === 'hero-kip' ? 'p1' : 'p2', 4000);
      runAuto(sess);
    }
    expect(sess.state.battle?.heroTurn?.unitId).toBe('hero-bramble');
    expect(sess.dispatch({ type: 'tweak-snags', unitId: 'hero-bramble', delta: 5 }, 'p2', 4000).ok).toBe(true);
    const r = sess.dispatch({ type: 'fallback', unitId: 'hero-bramble', skillId: 'bramble-brace' }, 'p2', 4000);
    expect(r).toMatchObject({ ok: true });
    expect(getHero(sess.state, 'hero-bramble').buffHp).toBe(2);
    expect(sess.state.log.some((e) => e.type === 'buff_gained' && e.data.amount === 2)).toBe(true);
    // Tweaks add and remove it by hand, and never go below 0.
    const s2 = new GameSession(structuredClone(sess.data));
    expect(s2.dispatch({ type: 'tweak-buff', unitId: 'hero-kip', delta: 3 }, 'p1', 6000).ok).toBe(true);
    expect(s2.dispatch({ type: 'tweak-buff', unitId: 'hero-kip', delta: 2 }, 'p1', 6000).ok).toBe(true);
    expect(getHero(s2.state, 'hero-kip').buffHp).toBe(5);
    expect(s2.dispatch({ type: 'tweak-hp', unitId: 'hero-kip', delta: 2 }, 'p1', 6000).ok).toBe(true);
    expect(getHero(s2.state, 'hero-kip').buffHp).toBe(5);
    s2.dispatch({ type: 'tweak-buff', unitId: 'hero-kip', delta: -9 }, 'p1', 6000);
    expect(getHero(s2.state, 'hero-kip').buffHp).toBe(0);
  });

  it('is cleared when the battle ends', () => {
    const sess = inBattle();
    sess.dispatch({ type: 'tweak-buff', unitId: 'hero-kip', delta: 99 }, 'p1', 4000);
    const end = playToEnd(sess);
    expect(end.battle?.phase).toBe('ended');
    for (const id of end.party) expect(getHero(end, id).buffHp).toBe(0);
  });

  it('loads older saves without Buff HP', () => {
    const data = structuredClone(newSession(3).data);
    delete (data.state.units['hero-kip'] as { buffHp?: number }).buffHp;
    expect(getHero(new GameSession(data).state, 'hero-kip').buffHp).toBe(0);
  });
});

describe('Buff HP in the Workshop', () => {
  it('upgrades saved wards to Buff HP on the hero who used them', () => {
    const h = structuredClone(KIP) as HeroDef;
    h.id = 'oldwick';
    const sk = h.skills[0];
    sk.die.faces[0] = { kind: 'skill', label: '2', icon: 'ward', code: 'A', placement: 'ready', text: 'Place a 2-point ward in a Ready slot.', effect: { op: 'armor', amount: 2 } as never };
    h.fallback[0] = { ...h.fallback[0], text: 'Place a 1-point ward.', effect: { op: 'armor', amount: 1 } as never };
    expect(validateHero(h).errors).toEqual([]);
    const n = normalizeHero(h);
    const f = n.skills[0].die.faces[0];
    expect(f.kind === 'skill' && f.effect).toEqual({ op: 'buff', amount: 2, target: 'self' });
    expect(f.kind === 'skill' && [f.code, f.placement, f.text]).toEqual(['I', 'instant', 'Gain 2 Buff HP.']);
    expect(n.fallback[0].effect).toEqual({ op: 'buff', amount: 1, target: 'self' });
  });

  it('only lets Buff HP go to heroes', () => {
    const h = structuredClone(KIP) as HeroDef;
    h.id = 'buffwick';
    h.fallback[0] = { ...h.fallback[0], effect: { op: 'buff', amount: 1, target: 'any-foe' } };
    expect(validateHero(h).errors.some((e) => /Buff HP goes to/.test(e.message))).toBe(true);
    h.fallback[0] = { ...h.fallback[0], effect: { op: 'buff', amount: 1, target: 'all-heroes' } };
    expect(validateHero(h).errors).toEqual([]);
  });
});
