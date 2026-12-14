/**
 * Checks for content made in the Workshop. Shared by the browser (inline
 * feedback) and the server (the final say on save and import).
 *
 * - `errors` block saving: the content is malformed.
 * - `needsCode` lists what the engine can't run yet. Content with any of these
 *   saves as a Draft and stays out of rooms until the hook is coded.
 * - `notes` are reminders that don't affect play-readiness.
 */
import type { EffectSpec, EffectTarget, EncounterDef, Face, FoeDef, HeroDef, LootDef, ModDuration, PlacementCode, RewardDef, SkillNodeDef, StatKey, Trigger, TriggeredAbility } from './schema';
import { BUILTIN_IDS } from './index';
import { HOOKS } from './hooks';

export type ContentKind = 'hero' | 'foe' | 'encounter' | 'loot';
export const CONTENT_KINDS: ContentKind[] = ['hero', 'foe', 'encounter', 'loot'];
export type ContentStatus = 'ready' | 'draft';

export interface Issue {
  /** Dotted path of the field, e.g. "skills.2.die.faces.4". Empty for the item as a whole. */
  path: string;
  message: string;
}

export interface Report {
  errors: Issue[];
  needsCode: Issue[];
  notes: Issue[];
  status: ContentStatus;
}

export const PLACEMENT_CODES: { code: PlacementCode; name: string; text: string }[] = [
  { code: 'I', name: 'Instant', text: 'Use instantly' },
  { code: 'A', name: 'Active', text: 'Place in your Active slot' },
  { code: 'AA', name: 'Ally Active', text: "Place in an ally's Active slot" },
  { code: 'BP', name: 'Backup Plan', text: 'Place in your Backup Plan' },
  { code: 'L', name: 'Locked', text: 'Place in a Locked slot' },
];

export const HERO_TARGETS: { id: EffectTarget; name: string }[] = [
  { id: 'target', name: 'your target' },
  { id: 'any-foe', name: 'any foe' },
  { id: 'adjacent-foes', name: 'adjacent foes' },
  { id: 'all-foes', name: 'every foe' },
  { id: 'self', name: 'yourself' },
  { id: 'any-hero', name: 'any hero' },
  { id: 'all-heroes', name: 'every hero' },
];

/** Who a Buff HP effect can go to. */
export const BUFF_TARGETS: { id: EffectTarget; name: string }[] = HERO_TARGETS.filter((t) => t.id === 'self' || t.id === 'any-hero' || t.id === 'all-heroes');

/** Targets for effects that fire on their own (innates, counter dice). "Any hero" asks the player to pick when it fires. */
export const AUTO_TARGETS: { id: EffectTarget; name: string }[] = HERO_TARGETS.filter((t) => t.id !== 'any-foe');

/** Who stat changes and healing over time can go to. */
export const HERO_ONLY_TARGETS = BUFF_TARGETS;

/** Who a revive can bring back. "Any hero" asks which knocked-out hero, if there is more than one. */
export const REVIVE_TARGETS: { id: EffectTarget; name: string }[] = [
  { id: 'any-hero', name: 'a knocked-out hero' },
  { id: 'all-heroes', name: 'every knocked-out hero' },
];

export const STATS: { id: StatKey; name: string }[] = [
  { id: 'hp', name: 'Health' },
  { id: 'dex', name: 'Dexterity' },
  { id: 'atk', name: 'Attack' },
  { id: 'def', name: 'Defense' },
];

export const DURATIONS: { id: ModDuration; name: string }[] = [
  { id: 'turn', name: 'until the end of their turn' },
  { id: 'round', name: 'until the end of the round' },
  { id: 'battle', name: 'for the rest of the battle' },
  { id: 'adventure', name: 'for the rest of the adventure' },
];

export const TRIGGERS: { id: Trigger; name: string }[] = [
  { id: 'awakened', name: 'As soon as you awaken it' },
  { id: 'battle-start', name: 'At the start of each battle' },
  { id: 'turn-start', name: 'At the start of your turn' },
  { id: 'snag-banked', name: 'When you bank a snag' },
  { id: 'meter-full', name: 'When your Fallback meter fills' },
  { id: 'damaged', name: 'When you lose Health' },
  { id: 'foe-ko', name: 'When you defeat a foe' },
  { id: 'round-end', name: 'At the end of each round' },
];

export const FOE_SKILL_TARGETS: { id: EffectTarget; name: string }[] = [
  { id: 'target', name: 'its targets' },
  { id: 'all-heroes', name: 'every hero' },
];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
export const ART_ID = /^[a-f0-9]{24}$/;

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'item'
  );
}

const isInt = (n: unknown, min: number, max = Infinity) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
const blank = (s: unknown) => typeof s !== 'string' || !s.trim();

class Collector {
  errors: Issue[] = [];
  needsCode: Issue[] = [];
  notes: Issue[] = [];
  err(path: string, message: string) {
    this.errors.push({ path, message });
  }
  code(path: string, message: string) {
    this.needsCode.push({ path, message });
  }
  note(path: string, message: string) {
    this.notes.push({ path, message });
  }
  report(): Report {
    return {
      errors: this.errors,
      needsCode: this.needsCode,
      notes: this.notes,
      status: this.needsCode.length ? 'draft' : 'ready',
    };
  }
}

/** `dice`: the hero's other skills, when the effect is on a rolled skill-die face (multiply and re-roll need them). */
function checkEffect(c: Collector, path: string, e: EffectSpec | undefined, where: string, targets: EffectTarget[] | null, dice?: { skills: string[]; self: string }) {
  if (!e || typeof e !== 'object') return c.err(path, `${where}: choose an effect.`);
  const heroOnly = (t: EffectTarget) => HERO_ONLY_TARGETS.some((x) => x.id === t);
  switch (e.op) {
    case 'revive':
      if (!isInt(e.amount, 1, 99)) c.err(path, `${where}: Health must be a whole number from 1.`);
      if (!REVIVE_TARGETS.some((t) => t.id === e.target)) c.err(path, `${where}: pick who it revives.`);
      return;
    case 'multiply':
    case 'reroll': {
      const what = e.op === 'multiply' ? 'Multiply' : 'Re-roll';
      if (!dice) return c.err(path, `${where}: ${what} only works on a rolled skill die face.`);
      if (e.op === 'multiply' && !isInt(e.factor, 2, 10)) c.err(path, `${where}: multiply by 2 to 10.`);
      if (e.op === 'reroll' && !isInt(e.times, 1, 10)) c.err(path, `${where}: re-roll 1 to 10 times.`);
      if (!Array.isArray(e.skills) || !e.skills.length) c.err(path, `${where}: pick which skill dice it ${e.op === 'multiply' ? 'multiplies' : 're-rolls'}.`);
      else if (e.skills.some((id) => id === dice.self)) c.err(path, `${where}: it can't affect its own die.`);
      else if (e.skills.some((id) => !dice.skills.includes(id))) c.err(path, `${where}: one of the dice it affects no longer exists.`);
      return;
    }
    case 'loot':
      if (!isInt(e.amount, 1, 10)) c.err(path, `${where}: draw 1 to 10 loot cards.`);
      return;
    case 'modify':
      if (!STATS.some((x) => x.id === e.stat)) c.err(path, `${where}: pick a stat.`);
      if (!Number.isInteger(e.amount) || e.amount === 0 || Math.abs(e.amount) > 20) c.err(path, `${where}: change the stat by −20 to +20, not 0.`);
      if (!heroOnly(e.target)) c.err(path, `${where}: stat changes go to yourself, any hero or every hero.`);
      if (!DURATIONS.some((x) => x.id === e.duration)) c.err(path, `${where}: pick how long it lasts.`);
      return;
    case 'regen':
      if (!isInt(e.amount, 1, 99)) c.err(path, `${where}: amount must be a whole number from 1.`);
      if (!heroOnly(e.target)) c.err(path, `${where}: healing over time goes to yourself, any hero or every hero.`);
      if (e.turns !== undefined && !isInt(e.turns, 1, 20)) c.err(path, `${where}: it lasts 1 to 20 turns, or the whole battle.`);
      return;
    case 'damage':
    case 'heal':
      if (!isInt(e.amount, 1, 99)) c.err(path, `${where}: amount must be a whole number from 1.`);
      if (targets && !targets.includes(e.target)) c.err(path, `${where}: pick who it affects.`);
      return;
    case 'buff':
      if (!isInt(e.amount, 1, 99)) c.err(path, `${where}: amount must be a whole number from 1.`);
      if (!BUFF_TARGETS.some((t) => t.id === e.target)) c.err(path, `${where}: Buff HP goes to yourself, any hero or every hero.`);
      return;
    case 'snag':
      if (!isInt(e.amount, 1, 99)) c.err(path, `${where}: amount must be a whole number from 1.`);
      return;
    case 'status':
      if (blank(e.status)) c.err(path, `${where}: name the status.`);
      if (!isInt(e.stacks, 1, 99)) c.err(path, `${where}: stacks must be a whole number from 1.`);
      if (targets && !targets.includes(e.target)) c.err(path, `${where}: pick who it affects.`);
      c.note(path, `${where}: statuses are tracked as counters; their effect is applied by hand for now.`);
      return;
    case 'none':
      return;
    case 'custom':
      if (blank(e.text)) c.err(path, `${where}: describe what it does.`);
      else c.code(path, `${where}: "${e.text.trim()}"`);
      return;
    case 'hook':
      if (!HOOKS[e.id]) c.code(path, `${where}: custom ability "${e.id}" isn't coded.`);
      return;
    default:
      c.err(path, `${where}: unknown effect.`);
  }
}

function checkFace(c: Collector, path: string, f: Face | undefined, where: string, counter = false, dice?: { skills: string[]; self: string }) {
  if (!f || typeof f !== 'object') return c.err(path, `${where}: missing.`);
  if (f.kind === 'blank') return;
  if (f.kind === 'snag' && !counter) {
    if (f.count !== undefined && !isInt(f.count, 1, 5)) c.err(path, `${where}: a snag face is worth 1 to 5 snags.`);
    return;
  }
  if (f.kind !== 'skill') return c.err(path, counter ? `${where}: a counter step is an effect or nothing.` : `${where}: a skill die face is an effect, a snag or a blank.`);
  if (blank(f.label)) c.err(path, `${where}: give it a short label for the die.`);
  else if (f.label.length > 6) c.err(path, `${where}: keep the label to 6 characters so it fits on the die.`);
  checkEffect(c, path, f.effect, where, (counter ? AUTO_TARGETS : HERO_TARGETS).map((t) => t.id), counter ? undefined : dice);
  if (counter) return;
  const code = f.code ?? 'I';
  if (!PLACEMENT_CODES.some((p) => p.code === code)) c.err(path, `${where}: unknown placement.`);
  else if (code === 'L') {
    if (f.effect?.op === 'multiply' || f.effect?.op === 'reroll') c.err(path, `${where}: multiply and re-roll faces are used straight away, not locked.`);
  } else if (code === 'AA' || code === 'BP')
    c.code(path, `${where}: placement ${code} (${PLACEMENT_CODES.find((p) => p.code === code)!.text.toLowerCase()}) isn't coded.`);
  else if (code === 'A') c.code(path, `${where}: placement A (your Active slot) isn't coded.`);
}

function checkAbilities(c: Collector, path: string, list: TriggeredAbility[] | undefined, where: string) {
  if (list === undefined) return;
  if (!Array.isArray(list)) return c.err(path, `${where}: bad effects list.`);
  const ids = new Set<string>();
  list.forEach((a, i) => {
    const p = `${path}.${i}`;
    if (blank(a.id) || ids.has(a.id)) c.err(p, `${where}: bad or duplicate ability id.`);
    ids.add(a.id);
    if (!TRIGGERS.some((t) => t.id === a.trigger)) c.err(p, `${where}: pick when it happens.`);
    checkEffect(c, p, a.effect, `${where} (${TRIGGERS.find((t) => t.id === a.trigger)?.name.toLowerCase() ?? 'effect'})`, AUTO_TARGETS.map((t) => t.id));
  });
}

function requiresCycle(skills: SkillNodeDef[]): string | null {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const state = new Map<string, 1 | 2>();
  let found: string | null = null;
  const visit = (id: string) => {
    if (found) return;
    const st = state.get(id);
    if (st === 2) return;
    if (st === 1) {
      found = id;
      return;
    }
    state.set(id, 1);
    for (const r of byId.get(id)?.requires ?? []) if (byId.has(r)) visit(r);
    state.set(id, 2);
  };
  for (const s of skills) visit(s.id);
  return found;
}

export function validateHero(h: HeroDef): Report {
  h = upgradeHero(h);
  const c = new Collector();
  if (!h || typeof h !== 'object') {
    c.err('', 'Not a hero.');
    return c.report();
  }
  if (blank(h.id) || !SLUG.test(h.id)) c.err('id', 'The id must be lowercase letters, numbers and dashes.');
  else if (BUILTIN_IDS.has(h.id)) c.err('id', `"${h.id}" is a built-in id. Pick another.`);
  if (blank(h.name)) c.err('name', 'Give the hero a name.');
  if (blank(h.title)) c.err('title', 'Give the hero a title.');
  if (blank(h.version)) c.err('version', 'Give it a version label, such as v1.');
  if (!HEX.test(h.color ?? '')) c.err('color', 'Pick a colour.');
  if (blank(h.emblem)) c.err('emblem', 'Pick an emblem.');
  if (h.art !== undefined && !ART_ID.test(h.art)) c.err('art', 'The token image reference is broken. Upload it again.');
  if (h.form !== 'melee' && h.form !== 'ranged') c.err('form', 'Melee or ranged?');

  const stats = h.stats ?? ({} as HeroDef['stats']);
  if (!isInt(stats.hp, 1)) c.err('stats.hp', 'Health must be a whole number from 1.');
  for (const k of ['dex', 'atk', 'def'] as const)
    if (!isInt(stats[k], 0)) c.err(`stats.${k}`, `${{ dex: 'Dexterity', atk: 'Attack', def: 'Defense' }[k]} must be a whole number from 0.`);

  if (!Array.isArray(h.initiative) || h.initiative.length !== 6) c.err('initiative', 'The initiative die needs exactly six values.');
  else h.initiative.forEach((v, i) => !isInt(v, 0, 99) && c.err(`initiative.${i}`, `Initiative face ${i + 1} must be a whole number.`));

  if (!isInt(h.complexity?.coop, 1, 4)) c.err('complexity.coop', 'Co-op complexity is 1 to 4.');
  if (!isInt(h.complexity?.solo, 1, 4)) c.err('complexity.solo', 'Solo complexity is 1 to 4.');

  if (blank(h.innate?.name) || blank(h.innate?.text)) c.err('innate', 'Name and describe the innate.');
  if (blank(h.innate?.upgradedName) || blank(h.innate?.upgradedText)) c.err('innate.upgraded', 'Name and describe the awakened innate.');
  checkAbilities(c, 'innate.effects', h.innate?.effects, h.innate?.name || 'Innate');
  checkAbilities(c, 'innate.upgradedEffects', h.innate?.upgradedEffects, h.innate?.upgradedName || 'Awakened innate');
  if (!h.innate?.effects?.length && !h.innate?.upgradedEffects?.length)
    c.note('innate', 'The innate has no effects, so it is text only and applied by hand.');

  const branches = Array.isArray(h.branches) ? h.branches : [];
  if (!branches.length) c.err('branches', 'Add at least one branch.');
  const branchIds = new Set<string>();
  branches.forEach((b, i) => {
    if (blank(b.name)) c.err(`branches.${i}`, `Branch ${i + 1} needs a name.`);
    if (!HEX.test(b.color ?? '')) c.err(`branches.${i}`, `Branch ${i + 1} needs a colour.`);
    if (branchIds.has(b.id)) c.err(`branches.${i}`, `Two branches share the id "${b.id}".`);
    branchIds.add(b.id);
  });

  const skills = Array.isArray(h.skills) ? h.skills : [];
  if (!skills.length) c.err('skills', 'Add at least one skill.');
  if (skills.length > 16) c.err('skills', 'The skill grid holds 16 skills at most.');
  const ids = new Set<string>();
  const cells = new Map<string, string>();
  skills.forEach((s, i) => {
    const p = `skills.${i}`;
    const nm = s.name?.trim() || `Skill ${i + 1}`;
    if (blank(s.name)) c.err(p, `Skill ${i + 1} needs a name.`);
    if (blank(s.id) || !SLUG.test(s.id)) c.err(p, `${nm}: bad id.`);
    else if (ids.has(s.id)) c.err(p, `${nm}: another skill has the same id.`);
    ids.add(s.id);
    if (!branchIds.has(s.branch)) c.err(p, `${nm}: pick a branch.`);
    if (!isInt(s.col, 0, 3) || !isInt(s.row, 0, 3)) c.err(p, `${nm}: grid position must be column 0-3, row 0-3.`);
    else {
      const k = `${s.col},${s.row}`;
      if (cells.has(k)) c.err(p, `${nm} and ${cells.get(k)} share the same grid square.`);
      cells.set(k, nm);
    }
    const faces = s.die?.faces;
    const isCounter = !!s.counter;
    if (!Array.isArray(faces) || faces.length !== 6) c.err(`${p}.die`, `${nm}: the die needs exactly six faces.`);
    else {
      const dice = { skills: skills.map((x) => x.id), self: s.id };
      faces.forEach((f, j) => checkFace(c, `${p}.die.faces.${j}`, f, isCounter ? `${nm}, value ${j + 1}` : `${nm}, face ${j + 1}`, isCounter, dice));
    }
    if (s.mandatory !== undefined && typeof s.mandatory !== 'boolean') c.err(p, `${nm}: bad "must be used" setting.`);
    if (s.mandatory && isCounter) c.note(p, `${nm}: counter dice are never rolled, so "must be used" does nothing.`);
    if (s.counter) {
      const k = s.counter;
      if (!isInt(k.start, 1, 6)) c.err(`${p}.counter`, `${nm}: the counter starts at 1 to 6.`);
      if (!PLACEMENT_CODES.some((x) => x.code === k.code)) c.err(`${p}.counter`, `${nm}: pick where the counter die sits.`);
      (k.triggers ?? []).forEach((t, j) => {
        if (!TRIGGERS.some((x) => x.id === t.trigger)) c.err(`${p}.counter.triggers.${j}`, `${nm}: pick when it changes.`);
        if (!Number.isInteger(t.delta) || t.delta === 0 || Math.abs(t.delta) > 5) c.err(`${p}.counter.triggers.${j}`, `${nm}: change it by −5 to +5, not 0.`);
      });
    }
  });
  skills.forEach((s, i) => {
    for (const r of s.requires ?? []) {
      if (r === s.id) c.err(`skills.${i}`, `${s.name}: a skill can't require itself.`);
      else if (!ids.has(r)) c.err(`skills.${i}`, `${s.name}: requires a skill that doesn't exist.`);
    }
  });
  const loop = requiresCycle(skills);
  if (loop) c.err('skills', `The "requires" links loop back on themselves (at ${skills.find((s) => s.id === loop)?.name}). No one could ever train them.`);

  const fallback = Array.isArray(h.fallback) ? h.fallback : [];
  const fbIds = new Set<string>();
  fallback.forEach((f, i) => {
    const p = `fallback.${i}`;
    const nm = f.name?.trim() || `Fallback ${i + 1}`;
    if (blank(f.name)) c.err(p, `Fallback skill ${i + 1} needs a name.`);
    if (blank(f.id) || fbIds.has(f.id) || f.id === 'awaken') c.err(p, `${nm}: bad or duplicate id.`);
    fbIds.add(f.id);
    if (!isInt(f.cost, 1, 5)) c.err(p, `${nm}: cost is 1 to 5 snags.`);
    if (blank(f.text)) c.err(p, `${nm}: describe it.`);
    checkEffect(c, p, f.effect, nm, HERO_TARGETS.map((t) => t.id));
  });
  return c.report();
}

export function validateFoe(f: FoeDef): Report {
  const c = new Collector();
  if (!f || typeof f !== 'object') {
    c.err('', 'Not a foe.');
    return c.report();
  }
  if (blank(f.id) || !SLUG.test(f.id)) c.err('id', 'The id must be lowercase letters, numbers and dashes.');
  else if (BUILTIN_IDS.has(f.id)) c.err('id', `"${f.id}" is a built-in id. Pick another.`);
  if (blank(f.name)) c.err('name', 'Give the foe a name.');
  if (blank(f.family)) c.err('family', 'Give it a family.');
  if (blank(f.version)) c.err('version', 'Give it a version label, such as v1.');
  if (blank(f.emblem)) c.err('emblem', 'Pick an emblem.');
  if (f.art !== undefined && !ART_ID.test(f.art)) c.err('art', 'The token image reference is broken. Upload it again.');
  if (![1, 5, 20].includes(f.points)) c.err('points', 'Points are 1, 5 or 20.');
  if (f.form !== 'melee' && f.form !== 'ranged') c.err('form', 'Melee or ranged?');
  if (!isInt(f.hp, 1)) c.err('hp', 'Health must be a whole number from 1.');
  if (!isInt(f.initiative, 1, 6)) c.err('initiative', 'Initiative is 1 to 6.');
  if (!isInt(f.atk, 0)) c.err('atk', 'Attack dice must be a whole number from 0.');
  if (!isInt(f.def, 0)) c.err('def', 'Defense dice must be a whole number from 0.');
  if (f.target !== 'weakest' && f.target !== 'strongest') c.err('target', 'Weakest or strongest?');
  if (f.targets !== undefined && !isInt(f.targets, 1, 4)) c.err('targets', 'Targets per turn is 1 to 4.');
  const ids = new Set<string>();
  (Array.isArray(f.skills) ? f.skills : []).forEach((s, i) => {
    const p = `skills.${i}`;
    const nm = s.name?.trim() || `Skill ${i + 1}`;
    if (blank(s.name)) c.err(p, `Skill ${i + 1} needs a name.`);
    if (blank(s.id) || ids.has(s.id)) c.err(p, `${nm}: bad or duplicate id.`);
    ids.add(s.id);
    if (blank(s.text)) c.err(p, `${nm}: describe it.`);
    if (s.snagCost === undefined) {
      c.code(p, `${nm}: passive or always-on foe skills aren't coded.`);
      return;
    }
    if (!isInt(s.snagCost, 1, 12)) c.err(p, `${nm}: snag trigger must be a whole number from 1.`);
    const e = s.effect;
    if (e?.op === 'damage') checkEffect(c, p, e, nm, FOE_SKILL_TARGETS.map((t) => t.id));
    else if (e?.op === 'custom') checkEffect(c, p, e, nm, null);
    else c.code(p, `${nm}: foe skills can only deal damage so far.`);
  });
  return c.report();
}

function checkRewards(c: Collector, path: string, r: RewardDef | undefined, where: string) {
  if (r === undefined) return;
  if (!r || typeof r !== 'object') return c.err(path, `${where}: rewards are malformed.`);
  for (const k of ['progress', 'training', 'loot', 'rareLoot'] as const)
    if (r[k] !== undefined && !isInt(r[k], 0, 20)) c.err(path, `${where}: ${k} must be a whole number from 0 to 20.`);
}

export const ENCOUNTER_DECKS: { id: EncounterDef['deck']; name: string; text: string }[] = [
  { id: 'general', name: 'General', text: 'Shuffled into every adventure.' },
  { id: 'solo', name: 'Solo', text: 'Also shuffled in when one hero plays alone.' },
  { id: 'special', name: 'Special', text: 'Not drawn yet.' },
  { id: 'boss', name: 'Boss', text: 'Not drawn yet (for the Tyrant fight).' },
];

export function validateEncounter(e: EncounterDef): Report {
  const c = new Collector();
  if (!e || typeof e !== 'object') {
    c.err('', 'Not an encounter card.');
    return c.report();
  }
  if (blank(e.id) || !SLUG.test(e.id)) c.err('id', 'The id must be lowercase letters, numbers and dashes.');
  else if (BUILTIN_IDS.has(e.id)) c.err('id', `"${e.id}" is a built-in id. Pick another.`);
  if (blank(e.title)) c.err('title', 'Give the card a title.');
  if (blank(e.version)) c.err('version', 'Give it a version label, such as v1.');
  if (!ENCOUNTER_DECKS.some((d) => d.id === e.deck)) c.err('deck', 'Pick a deck.');
  if (blank(e.story)) c.err('story', 'Write the card’s text.');
  const choices = Array.isArray(e.choices) ? e.choices : [];
  if (choices.length < 1 || choices.length > 3) c.err('choices', 'A card has one to three choices.');
  choices.forEach((ch, i) => {
    const p = `choices.${i}`;
    const nm = `Choice ${i + 1}`;
    if (blank(ch.text)) c.err(p, `${nm}: write what the group chooses.`);
    if (typeof ch.battle !== 'boolean') c.err(p, `${nm}: battle or not?`);
    if (ch.threat !== undefined && (typeof ch.threat !== 'number' || !(ch.threat >= 0) || ch.threat > 10))
      c.err(p, `${nm}: the threat multiplier is a number from 0 to 10.`);
    if (ch.foes !== undefined && (!Array.isArray(ch.foes) || ch.foes.some((f) => blank(f)))) c.err(p, `${nm}: extra foes are malformed.`);
    if (!ch.battle && (ch.foes?.length || ch.threat !== undefined)) c.note(p, `${nm}: has no battle, so its threat and foes are ignored.`);
    if (!ch.battle) c.note(p, `${nm}: events aren’t built yet, so this choice just skips the battle.`);
    checkRewards(c, p, ch.rewards, nm);
  });
  checkRewards(c, 'rewards', e.rewards, 'Day rewards');
  if (e.deck === 'special' || e.deck === 'boss') c.note('deck', 'Cards in this deck aren’t drawn yet.');
  return c.report();
}

export function validateLoot(l: LootDef): Report {
  const c = new Collector();
  if (!l || typeof l !== 'object') {
    c.err('', 'Not a loot card.');
    return c.report();
  }
  if (blank(l.id) || !SLUG.test(l.id)) c.err('id', 'The id must be lowercase letters, numbers and dashes.');
  else if (BUILTIN_IDS.has(l.id)) c.err('id', `"${l.id}" is a built-in id. Pick another.`);
  if (blank(l.name)) c.err('name', 'Give the loot a name.');
  if (blank(l.version)) c.err('version', 'Give it a version label, such as v1.');
  if (typeof l.rare !== 'boolean') c.err('rare', 'Rare or not?');
  if (blank(l.text)) c.err('text', 'Write what it does.');
  return c.report();
}

export function validate(kind: ContentKind, data: unknown): Report {
  switch (kind) {
    case 'hero':
      return validateHero(data as HeroDef);
    case 'foe':
      return validateFoe(data as FoeDef);
    case 'encounter':
      return validateEncounter(data as EncounterDef);
    case 'loot':
      return validateLoot(data as LootDef);
  }
}

/**
 * Bring heroes saved by older versions up to date. Wards (the old `armor`
 * effect, placed in a Ready slot) became Buff HP on the hero who used them.
 */
export function upgradeHero(h: HeroDef): HeroDef {
  if (!h || typeof h !== 'object' || !Array.isArray(h.skills)) return h;
  const wardAmount = (e: unknown): number | null => {
    const x = e as { op?: string; amount?: unknown } | undefined;
    return x?.op === 'armor' ? Number(x.amount) : null;
  };
  const buff = (n: number): EffectSpec => ({ op: 'buff', amount: n, target: 'self' });
  const wardText = (t: string | undefined, n: number) => (t && /\bward\b/i.test(t) ? `Gain ${n} Buff HP.` : t);
  let changed = false;
  const skills = h.skills.map((sk) => {
    if (!sk?.die?.faces?.some((f) => f.kind === 'skill' && wardAmount(f.effect) !== null)) return sk;
    changed = true;
    const faces = sk.die.faces.map((f): Face => {
      const n = f.kind === 'skill' ? wardAmount(f.effect) : null;
      if (f.kind !== 'skill' || n === null) return f;
      return { ...f, effect: buff(n), code: f.code === 'A' ? 'I' : f.code, placement: 'instant', text: wardText(f.text, n) ?? f.text };
    }) as typeof sk.die.faces;
    return { ...sk, die: { ...sk.die, faces } };
  });
  const fallback = (h.fallback ?? []).map((fb) => {
    const n = wardAmount(fb?.effect);
    if (n === null) return fb;
    changed = true;
    return { ...fb, effect: buff(n), text: wardText(fb.text, n) ?? fb.text };
  });
  return changed ? { ...h, skills, fallback } : h;
}

/**
 * Fill in the fields the engine derives, so the editor doesn't have to:
 * each skill's die id and name, and each face's engine placement.
 */
export function normalizeHero(h: HeroDef): HeroDef {
  h = upgradeHero(h);
  return {
    ...h,
    skills: h.skills.map((s) => ({
      ...s,
      requires: [...new Set(s.requires ?? [])],
      die: {
        // Die ids are global, so prefix them with the hero's id.
        id: `${h.id}:${s.id}`,
        name: s.name,
        kind: s.counter ? 'counter' : 'skill',
        faces: s.die.faces.map((f) =>
          f.kind === 'skill'
            ? { ...f, code: f.code ?? 'I', placement: 'instant' }
            : f,
        ) as HeroDef['skills'][number]['die']['faces'],
      },
    })),
  };
}
