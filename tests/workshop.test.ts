import { afterEach, describe, expect, it } from 'vitest';
import { GameSession, createGame, stat, type HeroUnit } from '../src/engine';
import { FOES, HEROES, setCustomContent, withDefs } from '../src/content';
import type { FoeDef, HeroDef } from '../src/content/schema';
import { KIP } from '../src/content/sample/heroes';
import { normalizeHero, validateFoe, validateHero } from '../src/content/validate';
import { openDb } from '../src/server/db';
import { ContentStore } from '../src/server/content';
import { SqliteRecorder } from '../src/server/recorder';
import { botTurn, runAuto } from './helpers';

/** An original test hero, built from the placeholder's shape. */
function testHero(patch: Partial<HeroDef> = {}): HeroDef {
  const h = structuredClone(KIP) as HeroDef;
  h.id = 'testwick';
  h.name = 'Testwick';
  h.version = 'v1';
  for (const s of h.skills)
    s.die.faces = s.die.faces.map((f) => (f.kind === 'skill' ? { ...f, code: f.placement === 'ready' ? 'A' : 'I' } : f)) as typeof s.die.faces;
  return { ...h, ...patch };
}

function testFoe(patch: Partial<FoeDef> = {}): FoeDef {
  return {
    id: 'grumble-moth',
    version: 'v1',
    name: 'Grumble Moth',
    family: 'Testers',
    emblem: 'flame',
    points: 1,
    form: 'ranged',
    hp: 2,
    initiative: 4,
    atk: 1,
    def: 0,
    target: 'weakest',
    skills: [{ id: 'dust', name: 'Dust', text: 'Deal 1 damage to its targets.', snagCost: 2, effect: { op: 'damage', amount: 1, target: 'target' } }],
    blurb: 'Test foe.',
    ...patch,
  };
}

afterEach(() => setCustomContent({ heroes: [], foes: [] }));

describe('workshop validation', () => {
  it('accepts a complete hero as ready', () => {
    const r = validateHero(testHero());
    expect(r.errors).toEqual([]);
    expect(r.status).toBe('ready');
  });

  it('flags malformed heroes', () => {
    const h = testHero({ id: 'kip', initiative: [1, 2, 3] as unknown as HeroDef['initiative'] });
    h.skills[1].col = h.skills[0].col;
    h.skills[1].row = h.skills[0].row;
    h.skills[0].requires = [h.skills[2].id];
    h.skills[2].requires = [h.skills[0].id];
    for (const s of h.skills) s.starting = false;
    const msgs = validateHero(h).errors.map((e) => e.message).join('\n');
    expect(msgs).toMatch(/built-in id/);
    expect(msgs).toMatch(/exactly six values/);
    expect(msgs).toMatch(/same grid square/);
    expect(msgs).toMatch(/loop/);
    expect(msgs).toMatch(/starting skill/);
  });

  it('makes heroes with uncoded abilities drafts', () => {
    const h = testHero();
    h.skills[0].die.faces[0] = { kind: 'skill', label: '?', icon: 'star', effect: { op: 'custom', text: 'Swap places with an ally' }, placement: 'instant', code: 'I', text: '' };
    h.skills[0].die.faces[1] = { ...(h.skills[0].die.faces[1] as Extract<HeroDef['skills'][0]['die']['faces'][0], { kind: 'skill' }>), code: 'BP' };
    const r = validateHero(h);
    expect(r.errors).toEqual([]);
    expect(r.status).toBe('draft');
    expect(r.needsCode.map((x) => x.message).join('\n')).toMatch(/Swap places with an ally[\s\S]*BP/);
  });

  it('checks foes', () => {
    expect(validateFoe(testFoe()).status).toBe('ready');
    expect(validateFoe(testFoe({ points: 3 as FoeDef['points'], initiative: 9 })).errors).toHaveLength(2);
    expect(validateFoe(testFoe({ skills: [{ id: 'aura', name: 'Aura', text: 'Foes nearby heal 1.', effect: { op: 'none' } }] })).status).toBe('draft');
  });

  it('gives custom skill dice globally unique ids', () => {
    const h = normalizeHero(testHero());
    expect(h.skills[0].die.id).toBe(`testwick:${h.skills[0].id}`);
  });
});

describe('workshop store', () => {
  it('saves ready content into the registry and keeps drafts out', () => {
    const store = new ContentStore(openDb(':memory:'));
    store.save('hero', testHero(), 'Sam');
    store.save('foe', testFoe(), 'Sam');
    expect(HEROES.testwick?.name).toBe('Testwick');
    expect(FOES['grumble-moth']).toBeTruthy();

    const draft = testHero({ id: 'draftling', name: 'Draftling' });
    draft.fallback[0].effect = { op: 'custom', text: 'Teleport' };
    const saved = store.save('hero', draft, 'Sam');
    expect(saved.status).toBe('draft');
    expect(HEROES.draftling).toBeUndefined();

    store.remove('hero', 'testwick');
    expect(HEROES.testwick).toBeUndefined();
    expect(HEROES.kip).toBeTruthy();
  });

  it('refuses content with errors', () => {
    const store = new ContentStore(openDb(':memory:'));
    expect(() => store.save('hero', testHero({ name: '' }), 'Sam')).toThrow(/problem/);
  });

  it('plays a custom hero, and edits never reach a game in progress', () => {
    const db = openDb(':memory:');
    const store = new ContentStore(db);
    store.save('hero', testHero({ stats: { hp: 5, dex: 3, atk: 1, def: 1 } }), 'Sam');
    store.save('foe', testFoe(), 'Sam');
    const { state } = createGame({ gameId: 'g-w', seed: 7, now: 1000, mode: 'sandbox', day: 3, seats: [{ heroDefId: 'testwick', playerId: 'p1' }] });
    const rec = new SqliteRecorder(db);
    rec.startGame(state, { roomCode: 'TEST', seed: 7, playerNames: { p1: 'Sam' } });
    expect(state.stacks['1']).toContain('grumble-moth');

    // Rebalance mid-game.
    store.save('hero', testHero({ version: 'v2', stats: { hp: 9, dex: 3, atk: 1, def: 1 } }), 'Sam');
    const unit = state.units['hero-testwick'] as HeroUnit;
    expect(stat(unit, 'hp')).toBe(9);
    expect(withDefs(state.defs, () => stat(unit, 'hp'))).toBe(5);

    const s = GameSession.start(state);
    s.listener = rec.listener('g-w', () => 5000);
    s.dispatch({ type: 'begin-battle' }, 'p1', 1500);
    for (let i = 0; i < 300 && !s.state.result; i++) {
      runAuto(s);
      if (s.state.result) break;
      if (!botTurn(s)) break;
    }
    expect(s.state.result).toMatch(/win|loss/);
    expect(s.state.defs?.heroes.testwick.stats.hp).toBe(5);

    const item = store.list().find((x) => x.id === 'testwick')!;
    expect(item.played).toEqual([expect.objectContaining({ version: 'v1', games: 1 })]);
  });
});
