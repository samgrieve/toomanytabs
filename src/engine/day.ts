/**
 * The day cycle of an adventure:
 *
 * 1. encounter: a card is drawn; every player votes for one of its choices
 *    (a tie is settled at random). The choice sets up the battle.
 * 2. battle: the normal battle.
 * 3. on a win, rewards are paid (the choice's plus the card's day rewards), then
 *    lockpick: each hero may try a lock (placeholder until its rules exist).
 *    After a wipe there are no rewards and no lockpicking.
 * 4. camp: each hero fully heals, searches for loot or scouts.
 * 5. next-day draws the next card. The adventure is won on reaching the
 *    progress goal and lost when the days run out, or when the party concedes.
 */
import type { EncounterChoiceDef, RewardDef } from '../content/schema';
import { encounter as encounterDef, encounterPool, foe as foeDef, foePool, loot as lootDef, lootPool } from '../content';
import { ATTACK_DIE, rollDie } from './dice';
import { fail, getHero, maxHp } from './helpers';
import { emit, endGame, type Ctx } from './rules';
import { startBattle } from './setup';
import type { Adventure, CampState, DayAction, GameState, HeroUnit, StackKey, UnitId } from './types';

/** Most loot cards one hero can carry. */
export const MAX_LOOT = 4;
/** Dice rolled when searching for loot; each snag draws one card. */
export const SEARCH_DICE = 6;
export const DEFAULT_MAX_DAYS = 10;
export const DEFAULT_PROGRESS_GOAL = 5;

/** Foe stacks a scout roll lets the hero look at. A lesser result can always be chosen. */
export function scoutStacks(roll: number): StackKey[] {
  const out: StackKey[] = ['1'];
  if (roll >= 4) out.push('5');
  if (roll >= 6) out.push('20');
  return out;
}

/** Encounter cards shuffled into a new adventure for this party size. */
export function encounterIdsFor(partySize: number): string[] {
  return encounterPool()
    .filter((e) => e.deck === 'general' || (e.deck === 'solo' && partySize === 1))
    .map((e) => e.id);
}

export function newAdventure(ctx: Ctx, o: { progressGoal: number }): Adventure {
  const cards = encounterIdsFor(ctx.s.party.length);
  if (!cards.length) fail('There are no encounter cards for this party. Add a Ready one in the Workshop.');
  const loot = lootPool();
  const adv: Adventure = {
    step: 'encounter',
    card: '',
    votes: {},
    choice: null,
    tied: null,
    progress: 0,
    progressGoal: o.progressGoal,
    encounterDeck: ctx.rng.shuffle(cards),
    encounterDiscard: [],
    lootDeck: ctx.rng.shuffle(loot.filter((l) => !l.rare).map((l) => l.id)),
    rareLootDeck: ctx.rng.shuffle(loot.filter((l) => l.rare).map((l) => l.id)),
    lootDiscard: [],
    spoils: [],
    rewards: null,
    lockpick: {},
    camp: {},
  };
  return adv;
}

/** Draw today's encounter card, reshuffling the discards if the deck is empty. */
export function drawEncounter(ctx: Ctx) {
  const a = ctx.s.adventure!;
  if (!a.encounterDeck.length) {
    a.encounterDeck = ctx.rng.shuffle(a.encounterDiscard);
    a.encounterDiscard = [];
    if (a.encounterDeck.length) emit(ctx, 'encounters_reshuffled', { cards: a.encounterDeck.length });
  }
  const card = a.encounterDeck.shift();
  if (!card) fail('The encounter deck is empty.');
  a.card = card;
  a.step = 'encounter';
  a.votes = {};
  a.choice = null;
  a.tied = null;
  a.rewards = null;
  a.lockpick = {};
  a.camp = {};
  ctx.revealed = 'an encounter card was drawn';
  emit(ctx, 'encounter_drawn', { cardId: card, title: encounterDef(card).title, day: ctx.s.day });
}

export const isDayAction = (a: { type: string }): a is DayAction =>
  [
    'vote',
    'lockpick-done',
    'camp-heal',
    'camp-search',
    'search-keep',
    'camp-scout',
    'scout-look',
    'scout-place',
    'take-spoils',
    'discard-loot',
    'next-day',
    'concede',
  ].includes(a.type);

/** Players with a vote: one per seated player, however many heroes they run. */
export function voters(s: GameState): string[] {
  return [...new Set(s.seats.map((x) => x.playerId))];
}

export function reduceDay(ctx: Ctx, action: DayAction) {
  const s = ctx.s;
  const a = s.adventure;
  if (!a) fail('This game has no day cycle.');
  switch (action.type) {
    case 'vote': {
      if (a.step !== 'encounter') fail('The group has already made its choice today.');
      const card = encounterDef(a.card);
      if (!Number.isInteger(action.choice) || !card.choices[action.choice]) fail('No such choice.');
      a.votes[ctx.actorPlayerId!] = action.choice;
      emit(ctx, 'voted', { cardId: a.card, choice: action.choice });
      const all = voters(s);
      if (all.every((p) => a.votes[p] !== undefined)) settleVote(ctx);
      return;
    }

    case 'lockpick-done': {
      if (a.step !== 'lockpick') fail('It isn’t time for lockpicking.');
      const h = getHero(s, action.unitId);
      if (a.lockpick[h.id]) fail(`${h.name} has already finished lockpicking.`);
      a.lockpick[h.id] = true;
      emit(ctx, 'lockpick_done', {}, h.id);
      if (s.party.every((id) => a.lockpick[id])) startCamp(ctx);
      return;
    }

    case 'camp-heal': {
      const { h, c } = campTurn(ctx, action.unitId, true);
      const before = h.hp;
      const revived = h.ko;
      h.ko = false;
      h.hp = maxHp(h);
      c.pick = 'heal';
      c.done = true;
      emit(ctx, 'camp_healed', { amount: h.hp - before, revived }, h.id);
      return;
    }

    case 'camp-search': {
      const { h, c } = campTurn(ctx, action.unitId);
      const discarded = h.loot[action.discard];
      if (discarded === undefined) fail('Searching for loot means giving up a loot card you carry.');
      h.loot.splice(action.discard, 1);
      const faces = [];
      for (let i = 0; i < SEARCH_DICE; i++) faces.push(rollDie(ctx.rng, ATTACK_DIE).face);
      const snags = faces.filter((f) => f.kind === 'snag').length;
      const drawn = drawLoot(ctx, snags, false);
      // Discarded after drawing, so the search can't turn up the card just given up.
      a.lootDiscard.push(discarded);
      c.pick = 'search';
      c.search = { discarded, faces, drawn };
      c.done = drawn.length === 0;
      emit(ctx, 'camp_searched', { discarded, snags, drawn }, h.id);
      return;
    }

    case 'search-keep': {
      const { h, c } = campStep(ctx, action.unitId, 'search');
      const drawn = c.search!.drawn;
      const keep = drawn[action.index];
      if (keep === undefined) fail('No such loot card.');
      h.loot.push(keep);
      a.lootDiscard.push(...drawn.filter((_, i) => i !== action.index));
      c.done = true;
      emit(ctx, 'loot_kept', { lootId: keep, name: lootDef(keep).name }, h.id);
      return;
    }

    case 'camp-scout': {
      const { h, c } = campTurn(ctx, action.unitId);
      const roll = ctx.rng.int(6) + 1;
      c.pick = 'scout';
      c.scout = { roll, stack: null, seen: null };
      emit(ctx, 'camp_scouted', { roll }, h.id);
      return;
    }

    case 'scout-look': {
      const { h, c } = campStep(ctx, action.unitId, 'scout');
      const sc = c.scout!;
      if (sc.stack) fail(`${h.name} has already looked.`);
      if (!scoutStacks(sc.roll).includes(action.stack)) fail(`A ${sc.roll} can’t look at the ${action.stack}-point foes.`);
      sc.stack = action.stack;
      sc.seen = s.stacks[action.stack][0] ?? null;
      if (!sc.seen) c.done = true;
      else ctx.revealed = 'a foe was scouted';
      emit(ctx, 'scout_looked', { stack: action.stack, foeDefId: sc.seen }, h.id);
      return;
    }

    case 'scout-place': {
      const { h, c } = campStep(ctx, action.unitId, 'scout');
      const sc = c.scout!;
      if (!sc.stack || !sc.seen) fail('Look at a foe stack first.');
      const stack = s.stacks[sc.stack];
      if (action.bottom && stack[0] === sc.seen) stack.push(stack.shift()!);
      c.done = true;
      emit(ctx, 'scout_placed', { stack: sc.stack, foeDefId: sc.seen, bottom: action.bottom }, h.id);
      return;
    }

    case 'take-spoils': {
      if (a.step !== 'lockpick' && a.step !== 'camp') fail('Spoils are shared out after the battle.');
      const h = getHero(s, action.unitId);
      const id = a.spoils[action.index];
      if (id === undefined) fail('No such loot card.');
      if (h.loot.length >= MAX_LOOT) fail(`${h.name} already carries ${MAX_LOOT} loot. Discard one first.`);
      a.spoils.splice(action.index, 1);
      h.loot.push(id);
      emit(ctx, 'loot_taken', { lootId: id, name: lootDef(id).name }, h.id);
      return;
    }

    case 'discard-loot': {
      const h = getHero(s, action.unitId);
      const id = h.loot[action.index];
      if (id === undefined) fail('No such loot card.');
      h.loot.splice(action.index, 1);
      a.lootDiscard.push(id);
      emit(ctx, 'loot_discarded', { lootId: id, name: lootDef(id).name }, h.id);
      return;
    }

    case 'concede': {
      emit(ctx, 'conceded', { day: s.day, progress: a.progress });
      return endGame(ctx, 'loss', 'conceded');
    }

    case 'next-day': {
      if (a.step !== 'camp') fail('Finish the day first.');
      const waiting = s.party.filter((id) => !a.camp[id]?.done);
      if (waiting.length) fail(`Still at camp: ${waiting.map((id) => s.units[id].name).join(', ')}.`);
      const heavy = s.party.map((id) => getHero(s, id)).find((h) => h.loot.length > MAX_LOOT);
      if (heavy) fail(`${heavy.name} carries ${heavy.loot.length} loot. Discard down to ${MAX_LOOT} first.`);
      a.lootDiscard.push(...a.spoils);
      a.spoils = [];
      a.encounterDiscard.push(a.card);
      emit(ctx, 'day_ended', { day: s.day, progress: a.progress });
      if (a.progress >= a.progressGoal) return endGame(ctx, 'win', 'progress goal reached');
      if (s.day >= s.maxDays) return endGame(ctx, 'loss', 'out of days');
      s.day++;
      drawEncounter(ctx);
      return;
    }
  }
}

/** The group's vote is in: settle ties at random and set up the day. */
function settleVote(ctx: Ctx) {
  const s = ctx.s;
  const a = s.adventure!;
  const card = encounterDef(a.card);
  const counts = card.choices.map((_, i) => Object.values(a.votes).filter((v) => v === i).length);
  const top = Math.max(...counts);
  const tied = counts.flatMap((n, i) => (n === top ? [i] : []));
  const choice = tied.length > 1 ? tied[ctx.rng.int(tied.length)] : tied[0];
  a.choice = choice;
  a.tied = tied.length > 1 ? tied : null;
  ctx.revealed = 'the group’s choice was locked in';
  emit(ctx, 'choice_made', { cardId: a.card, choice, tied: a.tied, votes: { ...a.votes } });
  const c = card.choices[choice];
  if (c.battle) {
    a.step = 'battle';
    startBattle(ctx, battleThreat(s, c), extraFoes(c));
  } else {
    payRewards(ctx);
    a.step = 'lockpick';
  }
}

export function battleThreat(s: GameState, c: EncounterChoiceDef): number {
  return Math.max(0, Math.round(s.day * s.party.length * (c.threat ?? 1)));
}

function extraFoes(c: EncounterChoiceDef): string[] {
  const known = new Set(foePool().map((f) => f.id));
  return (c.foes ?? []).filter((id) => known.has(id));
}

/** Called when a battle in an adventure ends. */
export function afterBattle(ctx: Ctx, result: 'win' | 'wipe') {
  const s = ctx.s;
  const a = s.adventure!;
  const b = s.battle!;
  // Defeated foes go back under their stacks, so the stacks never run dry.
  for (const id of b.defeated) {
    const f = s.units[id];
    if (!f || f.side !== 'foe') continue;
    const pts = foeDef(f.defId).points;
    if (pts) s.stacks[String(pts) as StackKey].push(f.defId);
  }
  if (result === 'wipe') {
    // A wipe doesn't end the adventure: no rewards, straight to camp.
    emit(ctx, 'party_wiped', { day: s.day });
    return startCamp(ctx);
  }
  payRewards(ctx);
  a.step = 'lockpick';
}

function startCamp(ctx: Ctx) {
  const s = ctx.s;
  const a = s.adventure!;
  a.step = 'camp';
  a.camp = Object.fromEntries(s.party.map((id) => [id, { pick: null, done: false } satisfies CampState]));
  emit(ctx, 'camp_started', {});
}

export function sumRewards(...rs: (RewardDef | undefined)[]): Required<RewardDef> {
  const out = { progress: 0, training: 0, loot: 0, rareLoot: 0 };
  for (const r of rs) {
    if (!r) continue;
    out.progress += r.progress ?? 0;
    out.training += r.training ?? 0;
    out.loot += r.loot ?? 0;
    out.rareLoot += r.rareLoot ?? 0;
  }
  return out;
}

function payRewards(ctx: Ctx) {
  const s = ctx.s;
  const a = s.adventure!;
  const card = encounterDef(a.card);
  const r = sumRewards(card.choices[a.choice!]?.rewards, card.rewards);
  a.progress += r.progress;
  for (const id of s.party) (s.units[id] as HeroUnit).training += r.training;
  const loot = [...drawLoot(ctx, r.loot, false), ...drawLoot(ctx, r.rareLoot, true)];
  a.spoils.push(...loot);
  a.rewards = { progress: r.progress, training: r.training, loot };
  emit(ctx, 'rewards_paid', { ...a.rewards, totalProgress: a.progress });
}

/** Draw up to `n` loot cards, reshuffling that deck's discards when it runs out. */
export function drawLoot(ctx: Ctx, n: number, rare: boolean): string[] {
  const a = ctx.s.adventure!;
  const key = rare ? 'rareLootDeck' : 'lootDeck';
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!a[key].length) {
      const back = a.lootDiscard.filter((id) => !!lootPool().find((l) => l.id === id && l.rare === rare));
      if (!back.length) break;
      a.lootDiscard = a.lootDiscard.filter((id) => !back.includes(id));
      a[key] = ctx.rng.shuffle(back);
    }
    out.push(a[key].shift()!);
  }
  return out;
}

/** A hero choosing what to do at camp. A knocked-out hero can only heal. */
function campTurn(ctx: Ctx, unitId: UnitId, healing = false) {
  const a = ctx.s.adventure!;
  if (a.step !== 'camp') fail('It isn’t time to make camp.');
  const h = getHero(ctx.s, unitId);
  const c = a.camp[h.id];
  if (!c || c.pick) fail(`${h.name} has already chosen what to do at camp.`);
  if (h.ko && !healing) fail(`${h.name} is knocked out and can only fully heal.`);
  return { h, c };
}

function campStep(ctx: Ctx, unitId: UnitId, pick: 'search' | 'scout') {
  const a = ctx.s.adventure!;
  if (a.step !== 'camp') fail('It isn’t time to make camp.');
  const h = getHero(ctx.s, unitId);
  const c = a.camp[h.id];
  if (!c || c.pick !== pick || c.done) fail(pick === 'search' ? `${h.name} isn’t choosing loot.` : `${h.name} isn’t scouting.`);
  return { h, c };
}
