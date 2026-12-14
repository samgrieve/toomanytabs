/** Workshop helpers: server API, templates, and text for effects. */
import type { EffectSpec, EncounterDef, Face, FoeDef, HeroDef, LootDef } from '../content/schema';
import type { ContentKind, ContentStatus, Report } from '../content/validate';
import { CONTENT_KINDS, DURATIONS, HERO_TARGETS, FOE_SKILL_TARGETS, REVIVE_TARGETS, STATS, slugify } from '../content/validate';
import { HOOKS } from '../content/hooks';

export interface PlayedVersion {
  version: string;
  hash: string;
  games: number;
}

/** Anything the Workshop edits. */
export type Def = HeroDef | FoeDef | EncounterDef | LootDef;

/** Display name: encounter cards have a title, everything else a name. */
export const defName = (d: Def): string => ('title' in d ? d.title : d.name);

export const KIND_NAMES: Record<ContentKind, { one: string; many: string }> = {
  hero: { one: 'hero', many: 'Heroes' },
  foe: { one: 'foe', many: 'Foes' },
  encounter: { one: 'encounter card', many: 'Encounter cards' },
  loot: { one: 'loot card', many: 'Loot' },
};

export interface WorkshopItem {
  kind: ContentKind;
  id: string;
  status: ContentStatus;
  data: Def;
  hash: string;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  report: Report;
  played: PlayedVersion[];
}

export async function fetchItems(): Promise<WorkshopItem[]> {
  const r = await fetch('/api/content', { cache: 'no-store' });
  if (!r.ok) throw new Error(`The server answered ${r.status}.`);
  return (await r.json()).items;
}

export async function saveItem(kind: ContentKind, data: Def, by: string, create = false): Promise<WorkshopItem> {
  const r = await fetch(`/api/content/${kind}/${encodeURIComponent(data.id)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data, by, create }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Could not save (HTTP ${r.status}).`);
  return body.item;
}

/** Upload a cropped token image; returns its id. */
export async function uploadArt(blob: Blob): Promise<string> {
  const r = await fetch('/api/art', { method: 'POST', headers: { 'content-type': blob.type || 'application/octet-stream' }, body: blob });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Could not upload the image (HTTP ${r.status}).`);
  return body.id;
}

async function artDataUrl(id: string): Promise<string> {
  const r = await fetch(`/api/art/${id}`);
  if (!r.ok) throw new Error('missing');
  const blob = await r.blob();
  return await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

/** Put an exported item's token image on this server, and point the item at it. */
export async function restoreArt<T extends Def>(data: T, art?: string): Promise<T> {
  if (!('emblem' in data)) return data;
  if (!art?.startsWith('data:image/')) return data.art ? { ...data, art: undefined } : data;
  const blob = await (await fetch(art)).blob();
  return { ...data, art: await uploadArt(blob) };
}

export async function deleteItem(kind: ContentKind, id: string): Promise<void> {
  const r = await fetch(`/api/content/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Could not delete.');
}

// ---------------------------------------------------------------------------
// Export / import files
// ---------------------------------------------------------------------------

export const FILE_KIND = 'toomanytabs-content';

export interface ContentFile {
  kind: typeof FILE_KIND;
  version: 1;
  exportedAt: string;
  /** `art` carries the token image as a data URL, so the file works on any server. */
  items: { kind: ContentKind; data: Def; art?: string }[];
}

export async function downloadContent(list: { kind: ContentKind; data: Def }[], name: string) {
  const items: ContentFile['items'] = [];
  for (const it of list) {
    const art = 'art' in it.data ? it.data.art : undefined;
    items.push(art ? { ...it, art: await artDataUrl(art).catch(() => undefined) } : it);
  }
  const file: ContentFile = { kind: FILE_KIND, version: 1, exportedAt: new Date().toISOString(), items };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function parseContentFile(text: string): ContentFile['items'] {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t JSON.');
  }
  const f = body as Partial<ContentFile>;
  if (f?.kind !== FILE_KIND || !Array.isArray(f.items)) throw new Error('That file isn’t a Too Many Tabs Workshop export.');
  return f.items.filter((x) => CONTENT_KINDS.includes(x?.kind) && x.data && typeof x.data === 'object');
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export function newHero(): HeroDef {
  return {
    id: '',
    version: 'v1',
    name: '',
    title: '',
    color: '#5fb3d9',
    emblem: 'star',
    form: 'melee',
    blurb: '',
    stats: { hp: 4, dex: 3, atk: 1, def: 1 },
    initiative: [1, 2, 3, 4, 5, 6],
    complexity: { coop: 2, solo: 2 },
    innate: { name: '', text: '', upgradedName: '', upgradedText: '' },
    branches: [{ id: 'branch-1', name: '', color: '#c8834b' }],
    skills: [],
    fallback: [],
  };
}

export function newFoe(): FoeDef {
  return {
    id: '',
    version: 'v1',
    name: '',
    family: '',
    emblem: 'claw',
    points: 1,
    form: 'melee',
    hp: 3,
    initiative: 3,
    atk: 1,
    def: 0,
    target: 'weakest',
    skills: [],
    blurb: '',
  };
}

export function newEncounter(): EncounterDef {
  return {
    id: '',
    version: 'v1',
    title: '',
    deck: 'general',
    story: '',
    choices: [{ text: '', battle: true, rewards: {} }],
    rewards: { progress: 1 },
  };
}

export function newLoot(): LootDef {
  return { id: '', version: 'v1', name: '', rare: false, text: '' };
}

export function newDef(kind: ContentKind): Def {
  return { hero: newHero, foe: newFoe, encounter: newEncounter, loot: newLoot }[kind]();
}

export const SNAG_FACE: Face = { kind: 'snag' };
export const BLANK_FACE: Face = { kind: 'blank' };

export function effectFace(effect: EffectSpec = { op: 'damage', amount: 1, target: 'target' }): Face {
  return { kind: 'skill', label: autoLabel(effect), icon: autoIcon(effect), effect, placement: 'instant', code: 'I', text: describeEffect(effect) };
}

/** Copy content as a new, editable item with a fresh id. */
export function duplicate<T extends Def>(d: T, taken: (id: string) => boolean): T {
  const copy = structuredClone(d) as T;
  let id = `${d.id}-copy`;
  for (let n = 2; taken(id); n++) id = `${d.id}-copy-${n}`;
  copy.id = id;
  if ('title' in copy) copy.title = `${copy.title} (copy)`;
  else copy.name = `${copy.name} (copy)`;
  copy.version = 'v1';
  if ('skills' in copy && 'branches' in copy) {
    for (const s of (copy as HeroDef).skills)
      s.die.faces = s.die.faces.map((f) => (f.kind === 'skill' && !f.code ? { ...f, code: f.placement === 'ready' ? 'A' : 'I' } : f)) as typeof s.die.faces;
  }
  return copy;
}

/** "v1" → "v2", "v2b" → "v3", anything else gets "-2". */
export function bumpVersion(v: string): string {
  const m = v.match(/^(.*?)(\d+)([a-z]*)$/i);
  if (m) return `${m[1]}${Number(m[2]) + 1}`;
  return `${v}-2`;
}

export function uniqueId(base: string, taken: (id: string) => boolean): string {
  const b = slugify(base);
  let id = b;
  for (let n = 2; taken(id); n++) id = `${b}-${n}`;
  return id;
}

// ---------------------------------------------------------------------------
// Effect text
// ---------------------------------------------------------------------------

const heroTarget = (t: string) => HERO_TARGETS.find((x) => x.id === t)?.name ?? t;
const foeTarget = (t: string) => FOE_SKILL_TARGETS.find((x) => x.id === t)?.name ?? t;

/** A hero's skills by id, so multiply and re-roll text can name the dice. */
export type SkillNames = Record<string, string>;

const diceList = (ids: string[], names: SkillNames) => {
  const n = ids.map((id) => names[id] ?? id);
  if (!n.length) return 'other skill dice';
  return n.length === 1 ? `${n[0]} dice` : `${n.slice(0, -1).join(', ')} and ${n.at(-1)} dice`;
};

export function describeEffect(e: EffectSpec, who: 'hero' | 'foe' = 'hero', names: SkillNames = {}): string {
  const tgt = who === 'hero' ? heroTarget : foeTarget;
  switch (e.op) {
    case 'revive':
      return `Revive ${REVIVE_TARGETS.find((t) => t.id === e.target)?.name ?? 'a knocked-out hero'} with ${e.amount} Health.`;
    case 'multiply':
      return `Multiply ${diceList(e.skills, names)} rolled with this by ${e.factor}.`;
    case 'reroll':
      return `Re-roll ${diceList(e.skills, names)} rolled with this, ${e.times === 1 ? 'once' : `up to ${e.times} times`}.`;
    case 'loot':
      return `Draw ${e.amount} ${e.rare ? 'rare ' : ''}loot card${e.amount === 1 ? '' : 's'}.`;
    case 'modify': {
      const st = STATS.find((x) => x.id === e.stat)?.name ?? e.stat;
      const dur = DURATIONS.find((x) => x.id === e.duration)?.name ?? '';
      const who2 = e.target === 'self' ? 'Gain' : `Give ${tgt(e.target)}`;
      return `${who2} ${e.amount > 0 ? '+' : '−'}${Math.abs(e.amount)} ${st} ${dur}.`;
    }
    case 'regen': {
      const len = e.turns ? `for ${e.turns} turn${e.turns === 1 ? '' : 's'}` : 'for the rest of the battle';
      return `${e.target === 'self' ? 'Heal' : `${tgt(e.target)} heal${e.target === 'all-heroes' ? '' : 's'}`} ${e.amount} at the start of ${e.target === 'self' ? 'your' : 'their'} turn, ${len}.`;
    }
    case 'damage':
      return `Deal ${e.amount}${e.pierce ? ' piercing' : ''} damage to ${tgt(e.target)}.`;
    case 'heal':
      return e.target === 'self' ? `Heal yourself for ${e.amount}.` : `Heal ${tgt(e.target)} for ${e.amount}.`;
    case 'buff':
      return e.target === 'self' ? `Gain ${e.amount} Buff HP.` : `Give ${tgt(e.target)} ${e.amount} Buff HP.`;
    case 'snag':
      return `Bank ${e.amount} snag${e.amount === 1 ? '' : 's'}.`;
    case 'status':
      return `Give ${tgt(e.target)} ${e.stacks} × ${e.status || 'status'}.`;
    case 'none':
      return 'No effect.';
    case 'custom':
      return e.text;
    case 'hook': {
      const h = HOOKS[e.id];
      if (!h) return `Custom ability "${e.id}".`;
      return h.text.replace(/\{(\w+)\}/g, (_, k) => String(e.params?.[k] ?? '?'));
    }
  }
}

export function autoLabel(e: EffectSpec): string {
  switch (e.op) {
    case 'damage':
      return e.target === 'all-foes' || e.target === 'adjacent-foes' ? `${e.amount}✦` : String(e.amount);
    case 'heal':
    case 'buff':
      return `+${e.amount}`;
    case 'snag':
      return String(e.amount);
    case 'status':
      return `×${e.stacks}`;
    case 'revive':
      return `↑${e.amount}`;
    case 'multiply':
      return `×${e.factor}`;
    case 'reroll':
      return `↻${e.times}`;
    case 'loot':
      return `${e.amount}`;
    case 'modify':
      return `${e.amount > 0 ? '+' : '−'}${Math.abs(e.amount)}`;
    case 'regen':
      return `+${e.amount}`;
    default:
      return '?';
  }
}

export function autoIcon(e: EffectSpec): string {
  switch (e.op) {
    case 'damage':
      return e.target === 'all-foes' ? 'burst' : e.target === 'adjacent-foes' ? 'thorn' : 'spark';
    case 'heal':
      return 'heart';
    case 'buff':
      return 'ward';
    case 'snag':
      return 'snag';
    case 'status':
      return 'eye';
    case 'revive':
      return 'lucide:heart-pulse';
    case 'multiply':
      return 'x';
    case 'reroll':
      return 'lucide:dices';
    case 'loot':
      return 'lucide:gem';
    case 'modify':
      return e.amount < 0 ? 'lucide:trending-down' : 'lucide:trending-up';
    case 'regen':
      return 'lucide:sprout';
    default:
      return 'star';
  }
}
