/**
 * Turn a hero or foe written in the docs/content-guide.md text template into a
 * Workshop draft. It is forgiving: anything it can't read is left for the
 * editor (a face it doesn't recognise becomes a "described in words" effect,
 * so the hero saves as a Draft), and every guess is reported as a note.
 */
import type { EffectSpec, EffectTarget, Face, FoeDef, FoeSkillDef, HeroDef, PlacementCode, SkillNodeDef } from '../content/schema';
import { slugify } from '../content/validate';
import { BLANK_FACE, SNAG_FACE, autoIcon, autoLabel, describeEffect, newFoe, newHero, uniqueId } from './workshop';

export type Parsed = { kind: 'hero'; data: HeroDef; notes: string[] } | { kind: 'foe'; data: FoeDef; notes: string[] };

const KEYS = [
  'signature colour',
  'signature color',
  'colour',
  'color',
  'emblem idea',
  'emblem',
  'attack form',
  'form',
  'blurb',
  'starting stats',
  'stats',
  'initiative die',
  'initiative',
  'complexity',
  'awakened innate',
  'awakened',
  'innate',
  'branches',
  'fallback skills',
  'fallback',
  'skills',
  'family',
  'points',
  'health',
  'dexterity',
  'attack dice',
  'defense dice',
  'defence dice',
  'attack',
  'defense',
  'defence',
  'targets',
  'version',
  'co-op',
  'coop',
  'solo',
  'title',
  'name',
  // inside a skill block
  'branch',
  'position',
  'requires',
  'starting',
  'die faces',
  'faces',
];
const KEY_RE = new RegExp(`(?:^|\\s{2,}|\\t)-?\\s*(${KEYS.map((k) => k.replace(/[-]/g, '\\-')).join('|')})(?:\\s*\\([^)]*\\))?\\s*:`, 'gi');

const COLOURS: Record<string, string> = {
  red: '#d9534f',
  crimson: '#c0392b',
  orange: '#f0883e',
  amber: '#f2b544',
  yellow: '#e8c547',
  gold: '#d4a017',
  green: '#6cc47a',
  lime: '#a3d65c',
  teal: '#3fb5a5',
  cyan: '#4fd1e0',
  blue: '#5fb3d9',
  navy: '#3b5ba5',
  purple: '#a78bfa',
  violet: '#8e6cdf',
  pink: '#e07a9f',
  magenta: '#d45bb5',
  brown: '#a0703c',
  copper: '#c8834b',
  white: '#e9eef2',
  silver: '#b8c2cc',
  grey: '#8796a3',
  gray: '#8796a3',
  black: '#3a4250',
};

function colour(text: string, notes: string[], what: string): string | null {
  const t = text.trim().toLowerCase();
  const hex = t.match(/#[0-9a-f]{6}\b/);
  if (hex) return hex[0];
  const short = t.match(/#([0-9a-f])([0-9a-f])([0-9a-f])\b/);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  for (const [name, hex2] of Object.entries(COLOURS)) if (new RegExp(`\\b${name}\\b`).test(t)) return hex2;
  if (t) notes.push(`Couldn't read the colour "${text.trim()}" for ${what}; pick one in the editor.`);
  return null;
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const int = (s: string | undefined) => (s && /-?\d+/.test(s) ? Number(s.match(/-?\d+/)![0]) : NaN);
const splitDash = (s: string) => s.split(/\s+[—–-]\s+|\s*[—–]\s*/).map((x) => x.trim()).filter(Boolean);

/** "Undertow: the first foe…" or "Undertow — the first foe…" → [name, text]. */
function nameAndText(s: string): [string, string] {
  const dash = splitDash(s);
  if (dash.length >= 2) return [dash[0], dash.slice(1).join(' — ')];
  const m = s.match(/^([^:.]{1,40}?)\s*[:.]\s+(.+)$/);
  return m ? [m[1].trim(), m[2].trim()] : [s.trim(), ''];
}

function target(words: string, fallback: EffectTarget): EffectTarget {
  const w = words.toLowerCase();
  if (/adjacent|next to you|nearby/.test(w)) return 'adjacent-foes';
  if (/(every|all|each)\s+(foe|enem)/.test(w)) return 'all-foes';
  if (/any\s+(foe|enem)/.test(w)) return 'any-foe';
  if (/(every|all|each)\s+(hero|all(y|ies))|whole party|party/.test(w)) return 'all-heroes';
  if (/any\s+(hero|ally)|an ally/.test(w)) return 'any-hero';
  if (/\bself\b|yourself|\byou\b/.test(w)) return 'self';
  if (/target/.test(w)) return 'target';
  return fallback;
}

/** Read an effect in the template's words. Returns null if it isn't one we know. */
export function parseEffect(raw: string, defaults: { damage: EffectTarget; heal: EffectTarget }): EffectSpec | null {
  const s = raw.trim().replace(/\.$/, '');
  const l = s.toLowerCase();
  let m = l.match(/^(?:deal\s+)?(\d+)\s*(?:dmg|damage)\b(.*)$/);
  if (m) {
    const rest = m[2];
    const e: EffectSpec = { op: 'damage', amount: Number(m[1]), target: target(rest, defaults.damage) };
    if (/pierc/.test(l)) e.pierce = true;
    if (rest.replace(/pierc\w*|to|the|your|target|every|all|each|any|adjacent|foes?|enem\w*|next to you|[,()\s]/g, '').length) return null;
    return e;
  }
  m = l.match(/^(?:regen|heal)\s+(\d+)\s+(?:each|every|at the start of (?:your|each|their))\s+turn(.*)$/);
  if (m) {
    const turns = m[2].match(/(\d+)\s+turns?/);
    return { op: 'regen', amount: Number(m[1]), target: target(m[2].replace(/for|turns?|\d+/g, ''), 'self'), turns: turns ? Number(turns[1]) : undefined };
  }
  m = l.match(/^heal\s+(\d+)\b(.*)$/) ?? l.match(/^(\d+)\s+heal(?:ing)?\b(.*)$/);
  if (m) {
    if (m[2].replace(/self|yourself|to|for|any|every|all|each|heroe?s?|all(y|ies)|the|party|[,()\s]/g, '').length) return null;
    return { op: 'heal', amount: Number(m[1]), target: target(m[2], defaults.heal) };
  }
  m = l.match(/^(?:gain\s+)?(\d+)\s*(?:buff\s*(?:hp)?|ward)\b(.*)$/) ?? l.match(/^buff\s+(\d+)\b(.*)$/);
  if (m) {
    if (m[2].replace(/hp|self|yourself|to|for|any|every|all|each|heroe?s?|all(y|ies)|the|party|→|->|ready|slot|[,()\s]/g, '').length) return null;
    return { op: 'buff', amount: Number(m[1]), target: target(m[2], 'self') };
  }
  m = l.match(/^bank\s+(\d+)\s+snags?$/);
  if (m) return { op: 'snag', amount: Number(m[1]) };
  m = l.match(/^revive\b(.*?)(?:\s+(?:to|with|at))?\s+(\d+)\s*(?:hp|health)?$/);
  if (m) return { op: 'revive', amount: Number(m[2]), target: /every|all|each/.test(m[1]) ? 'all-heroes' : 'any-hero' };
  m = l.match(/^draw\s+(\d+)\s+(rare\s+)?loot(?:\s+cards?)?$/);
  if (m) return m[2] ? { op: 'loot', amount: Number(m[1]), rare: true } : { op: 'loot', amount: Number(m[1]) };
  m = l.match(/^([+-−]\d+)\s+(health|hp|dex\w*|att?a?c?k|atk|def\w*)\b(.*)$/);
  if (m) {
    const stat = /^(health|hp)/.test(m[2]) ? 'hp' : /^dex/.test(m[2]) ? 'dex' : /^def/.test(m[2]) ? 'def' : 'atk';
    const rest = m[3];
    const duration = /adventure|campaign/.test(rest) ? 'adventure' : /battle|fight/.test(rest) ? 'battle' : /round/.test(rest) ? 'round' : 'turn';
    return { op: 'modify', stat, amount: Number(m[1].replace('−', '-')), target: target(rest.replace(/turn|round|battle|adventure|campaign|this|until|end|of|the|for/g, ''), 'self'), duration };
  }
  m = s.match(/^status\s+(.+?)\s*[×x]\s*(\d+)(?:\s+on\s+(.+))?$/i);
  if (m) return { op: 'status', status: m[1].trim(), stacks: Number(m[2]), target: target(m[3] ?? '', defaults.damage) };
  return null;
}

function faceFrom(raw: string, notes: string[], where: string): Face[] {
  let s = raw.trim().replace(/^["“]|["”]$/g, '');
  let times = 1;
  const rep = s.match(/\s*[×x]\s*(\d)\s*$/);
  if (rep) {
    times = Number(rep[1]);
    s = s.slice(0, rep.index).trim();
  }
  let code: PlacementCode = 'I';
  const pm = s.match(/\[\s*(AA|A|BP|I|L)\s*\]/i);
  if (pm) {
    code = pm[1].toUpperCase() as PlacementCode;
    s = (s.slice(0, pm.index) + s.slice(pm.index! + pm[0].length)).trim();
  }
  let face: Face;
  const snags = s.match(/^(\d)\s+snags?$/i) ?? s.match(/^snag\s*[×x]\s*(\d)$/i);
  if (/^snag$/i.test(s)) face = SNAG_FACE;
  else if (snags) face = Number(snags[1]) === 1 ? SNAG_FACE : { kind: 'snag', count: Number(snags[1]) };
  else if (/^blank$/i.test(s) || s === '') face = BLANK_FACE;
  else {
    const effect = parseEffect(s, { damage: 'target', heal: 'self' }) ?? ({ op: 'custom', text: s } as EffectSpec);
    if (effect.op === 'custom') notes.push(`${where}: "${s}" isn't a standard effect, so it's saved as described in words.`);
    face = { kind: 'skill', label: effect.op === 'custom' ? '?' : autoLabel(effect), icon: autoIcon(effect), effect, placement: 'instant', code, text: describeEffect(effect) };
  }
  return Array.from({ length: times }, () => structuredClone(face));
}

/** Split "a [I], b [A], c" on commas that aren't inside brackets. */
function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if ((ch === ',' || ch === ';') && depth <= 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

interface SkillDraft {
  name: string;
  branch?: string;
  col?: number;
  row?: number;
  requires: string[];
  starting: boolean;
  faces: string[];
}

/** Lines → (key, value) pairs, keeping lines with no known key as `null` keys. */
function tokenize(text: string): { key: string | null; value: string; indent: number; raw: string }[] {
  const out: { key: string | null; value: string; indent: number; raw: string }[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim() || /^\s*```/.test(raw)) continue;
    const indent = raw.match(/^\s*/)![0].length;
    const hits = [...raw.matchAll(KEY_RE)];
    if (!hits.length || raw.slice(0, hits[0].index).trim()) {
      out.push({ key: null, value: raw.trim(), indent, raw });
      continue;
    }
    hits.forEach((h, i) => {
      const start = h.index! + h[0].length;
      const end = i + 1 < hits.length ? hits[i + 1].index! : raw.length;
      out.push({ key: h[1].toLowerCase(), value: raw.slice(start, end).trim(), indent, raw });
    });
  }
  return out;
}

export function detectKind(text: string): 'hero' | 'foe' {
  return /^\s*(points|family|attack dice|defen[cs]e dice|targets)\s*:/im.test(text) ? 'foe' : 'hero';
}

export function parseTemplate(text: string): Parsed {
  return detectKind(text) === 'foe' ? parseFoe(text) : parseHero(text);
}

// ---------------------------------------------------------------------------

function parseHero(text: string): Parsed {
  const notes: string[] = [];
  const h = newHero();
  h.branches = [];
  let section: 'stats' | 'complexity' | 'branches' | 'skills' | 'fallback' | 'faces' | null = null;
  const skills: SkillDraft[] = [];
  let skill: SkillDraft | null = null;
  const fallbacks: string[] = [];
  let emblem = '';

  const stat = (k: keyof HeroDef['stats'], v: string) => {
    const n = int(v);
    if (Number.isFinite(n)) h.stats[k] = n;
  };
  const statsLine = (s: string) => {
    for (const [re, k] of [
      [/health\D*(\d+)/i, 'hp'],
      [/dexterity\D*(\d+)/i, 'dex'],
      [/attack\D*(\d+)/i, 'atk'],
      [/defen[cs]e\D*(\d+)/i, 'def'],
    ] as const) {
      const m = s.match(re);
      if (m) h.stats[k] = Number(m[1]);
    }
  };
  const cxLine = (s: string) => {
    const co = s.match(/co-?op\D*([1-4])/i);
    const so = s.match(/solo\D*([1-4])/i);
    if (co) h.complexity.coop = Number(co[1]) as 1;
    if (so) h.complexity.solo = Number(so[1]) as 1;
  };
  const addBranches = (s: string) => {
    for (const part of splitList(s.replace(/^-\s*/, ''))) {
      const m = part.match(/^(.+?)\s*\((.+)\)\s*$/);
      const name = (m ? m[1] : part).trim();
      if (!name) continue;
      h.branches.push({
        id: uniqueId(name, (x) => h.branches.some((b) => b.id === x)),
        name,
        color: (m && colour(m[2], notes, `branch ${name}`)) || ['#c8834b', '#5fb3d9', '#7fcf7a', '#d96c8a'][h.branches.length % 4],
      });
    }
  };
  const compactSkill = (line: string) => {
    // Spray (Brine, col 0 row 0, starting, requires X): faces…
    const m = line.replace(/^-\s*/, '').match(/^([^:(]+?)\s*\(([^)]*)\)\s*:\s*(.*)$/);
    if (!m) return false;
    const d: SkillDraft = { name: m[1].trim(), requires: [], starting: false, faces: splitList(m[3]) };
    for (const bit of m[2].split(',').map((x) => x.trim())) {
      const col = bit.match(/col(?:umn)?\s*(\d)/i);
      const row = bit.match(/row\s*(\d)/i);
      if (col) d.col = Number(col[1]);
      if (row) d.row = Number(row[1]);
      if (/^start/i.test(bit)) d.starting = true;
      const req = bit.match(/^requires?\s+(.+)$/i);
      if (req) d.requires.push(...req[1].split(/\s+or\s+|\//).map((x) => x.trim()));
      if (!col && !row && !/^start|^requires?/i.test(bit) && bit) d.branch = bit;
    }
    skills.push(d);
    skill = null;
    return true;
  };

  for (const t of tokenize(text)) {
    const v = t.value;
    if (t.key === null) {
      if (section === 'stats') statsLine(v);
      else if (section === 'complexity') cxLine(v);
      else if (section === 'branches') addBranches(v);
      else if (section === 'skills' || section === 'faces') {
        if (compactSkill(v)) section = 'skills';
        else if (section === 'faces' && skill) (skill as SkillDraft).faces.push(...splitList(v.replace(/^-\s*/, '')));
      } else if (section === 'fallback') fallbacks.push(v.replace(/^-\s*/, ''));
      else if (/health|dexterity/i.test(v)) statsLine(v);
      continue;
    }
    // Inside the skills section, a few keys belong to the current skill.
    if ((section === 'skills' || section === 'faces') && ['name', 'branch', 'position', 'requires', 'starting', 'die faces', 'faces'].includes(t.key)) {
      if (t.key === 'name') {
        skill = { name: v, requires: [], starting: false, faces: [] };
        skills.push(skill);
        section = 'skills';
      } else if (skill) {
        const sk = skill as SkillDraft;
        if (t.key === 'branch') sk.branch = v;
        if (t.key === 'position') {
          sk.col = int(v.match(/col(?:umn)?\s*(\d)/i)?.[1]);
          sk.row = int(v.match(/row\s*(\d)/i)?.[1]);
        }
        if (t.key === 'requires' && !/^none$/i.test(v)) sk.requires = v.split(/,|\s+or\s+|\//).map((x) => x.trim()).filter(Boolean);
        if (t.key === 'starting') sk.starting = /^y/i.test(v);
        if (t.key === 'die faces' || t.key === 'faces') {
          sk.faces.push(...splitList(v));
          section = 'faces';
        }
      }
      continue;
    }
    section = null;
    switch (t.key) {
      case 'name':
        h.name = v;
        h.id = slugify(v);
        break;
      case 'title':
        h.title = v;
        break;
      case 'signature colour':
      case 'signature color':
      case 'colour':
      case 'color':
        h.color = colour(v, notes, 'the hero') ?? h.color;
        break;
      case 'emblem idea':
      case 'emblem':
        emblem = v;
        break;
      case 'attack form':
      case 'form':
        if (/ranged/i.test(v)) h.form = 'ranged';
        else if (/melee/i.test(v)) h.form = 'melee';
        break;
      case 'blurb':
        h.blurb = v;
        break;
      case 'starting stats':
      case 'stats':
        statsLine(v);
        section = 'stats';
        break;
      case 'health':
        stat('hp', v);
        break;
      case 'dexterity':
        stat('dex', v);
        break;
      case 'attack':
        stat('atk', v);
        break;
      case 'defense':
      case 'defence':
        stat('def', v);
        break;
      case 'initiative die':
      case 'initiative': {
        const nums = (v.match(/\d+/g) ?? []).map(Number);
        if (nums.length === 6) h.initiative = nums as HeroDef['initiative'];
        else if (nums.length) notes.push(`The initiative die needs six values; found ${nums.length}.`);
        break;
      }
      case 'complexity':
        cxLine(v);
        section = 'complexity';
        break;
      case 'co-op':
      case 'coop':
        cxLine(`co-op ${v}`);
        break;
      case 'solo':
        cxLine(`solo ${v}`);
        break;
      case 'innate': {
        const [name, txt] = nameAndText(v);
        h.innate.name = name;
        h.innate.text = cap(txt);
        break;
      }
      case 'awakened innate':
      case 'awakened': {
        const [name, txt] = nameAndText(v);
        h.innate.upgradedName = name;
        h.innate.upgradedText = cap(txt);
        break;
      }
      case 'branches':
        addBranches(v);
        section = 'branches';
        break;
      case 'skills':
        section = 'skills';
        if (v) compactSkill(v);
        break;
      case 'fallback skills':
      case 'fallback':
        section = 'fallback';
        if (v) fallbacks.push(...v.split(/(?<=\.)\s+(?=[A-Z])/));
        break;
      case 'version':
        h.version = v;
        break;
    }
  }

  h.emblem = emblem.trim().toLowerCase().split(/[\s,(]/)[0] || 'star';

  // Branches mentioned only on skills.
  for (const d of skills)
    if (d.branch && !h.branches.some((b) => b.name.toLowerCase() === d.branch!.toLowerCase()))
      h.branches.push({ id: uniqueId(d.branch, (x) => h.branches.some((b) => b.id === x)), name: d.branch, color: ['#c8834b', '#5fb3d9', '#7fcf7a', '#d96c8a'][h.branches.length % 4] });
  if (!h.branches.length) h.branches.push({ id: 'branch-1', name: '', color: '#c8834b' });

  // Skills.
  const taken = new Set<string>();
  const ids = new Map<string, string>();
  for (const d of skills) {
    const id = uniqueId(d.name, (x) => [...ids.values()].includes(x));
    ids.set(d.name.toLowerCase(), id);
  }
  const free = () => {
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) if (!taken.has(`${col},${row}`)) return { col, row };
    return { col: 0, row: 0 };
  };
  h.skills = skills.slice(0, 16).map((d): SkillNodeDef => {
    let { col, row } = d;
    if (!Number.isInteger(col) || !Number.isInteger(row) || taken.has(`${col},${row}`) || col! > 3 || row! > 3) {
      ({ col, row } = free());
      notes.push(`${d.name}: no free grid square was given, so it went in column ${col! + 1}, row ${row! + 1}.`);
    }
    taken.add(`${col},${row}`);
    const faces = d.faces.flatMap((f) => faceFrom(f, notes, d.name));
    if (faces.length !== 6) notes.push(`${d.name}: found ${faces.length} faces, not 6. ${faces.length < 6 ? 'The rest are blank.' : 'Extra faces were dropped.'}`);
    while (faces.length < 6) faces.push(BLANK_FACE);
    const branch = h.branches.find((b) => b.name.toLowerCase() === (d.branch ?? '').toLowerCase()) ?? h.branches[0];
    const requires = d.requires
      .map((r) => {
        const id = ids.get(r.toLowerCase());
        if (!id) notes.push(`${d.name}: requires "${r}", which isn't one of the skills.`);
        return id;
      })
      .filter((x): x is string => !!x);
    const id = ids.get(d.name.toLowerCase())!;
    return { id, name: d.name, col: col!, row: row!, requires, starting: d.starting || undefined, branch: branch.id, die: { id, name: d.name, kind: 'skill', faces: faces.slice(0, 6) as SkillNodeDef['die']['faces'] } };
  });
  if (skills.length > 16) notes.push(`Only the first 16 skills fit the grid.`);

  // Fallback skills: "Ripple, cost 2: 1 damage to any foe." or "Ripple — cost 2 — 1 damage to any foe".
  h.fallback = fallbacks
    .map((line) => line.trim().replace(/\.$/, ''))
    .filter(Boolean)
    .map((line, i) => {
      const m = line.match(/^(.+?)\s*(?:,|[—–-])\s*cost\s*(\d+)\s*(?::|[—–-])\s*(.+)$/i);
      const name = m ? m[1].trim() : line;
      const effText = m ? m[3].trim() : '';
      const effect = (effText && parseEffect(effText, { damage: 'any-foe', heal: 'self' })) || ({ op: 'custom', text: effText || line } as EffectSpec);
      if (effect.op === 'custom') notes.push(`Fallback ${name}: "${effText || line}" isn't a standard effect, so it's saved as described in words.`);
      return { id: uniqueId(`fallback-${i + 1}`, () => false), name, cost: m ? Number(m[2]) : 2, text: effText ? effText.replace(/^./, (c) => c.toUpperCase()) + '.' : '', effect };
    });

  if (!h.name) notes.push('No name was found.');
  return { kind: 'hero', data: h, notes };
}

// ---------------------------------------------------------------------------

function parseFoe(text: string): Parsed {
  const notes: string[] = [];
  const f = newFoe();
  let section: 'skills' | null = null;
  const skillLines: string[] = [];
  for (const t of tokenize(text)) {
    const v = t.value;
    if (t.key === null) {
      if (section === 'skills') skillLines.push(v.replace(/^-\s*/, ''));
      continue;
    }
    section = null;
    switch (t.key) {
      case 'name':
        f.name = v;
        f.id = slugify(v);
        break;
      case 'family':
        f.family = v;
        break;
      case 'emblem idea':
      case 'emblem':
        f.emblem = v.trim().toLowerCase().split(/[\s,(]/)[0] || f.emblem;
        break;
      case 'points': {
        const n = int(v);
        if ([1, 5, 20].includes(n)) f.points = n as FoeDef['points'];
        else notes.push(`Points must be 1, 5 or 20; found "${v}".`);
        break;
      }
      case 'form':
      case 'attack form':
        if (/ranged/i.test(v)) f.form = 'ranged';
        else if (/melee/i.test(v)) f.form = 'melee';
        break;
      case 'health':
        f.hp = int(v);
        break;
      case 'initiative':
        f.initiative = int(v);
        break;
      case 'attack dice':
      case 'attack':
        f.atk = int(v);
        break;
      case 'defense dice':
      case 'defence dice':
      case 'defense':
      case 'defence':
        f.def = int(v);
        break;
      case 'targets': {
        if (/strong/i.test(v)) f.target = 'strongest';
        else if (/weak/i.test(v)) f.target = 'weakest';
        const n = v.match(/(\d+)/);
        if (n && Number(n[1]) > 1) f.targets = Number(n[1]);
        break;
      }
      case 'skills':
        section = 'skills';
        if (v) skillLines.push(v);
        break;
      case 'blurb':
        f.blurb = v;
        break;
      case 'version':
        f.version = v;
        break;
    }
  }
  f.skills = skillLines.map((line, i): FoeSkillDef => {
    const parts = splitDash(line);
    const name = parts[0] ?? `Skill ${i + 1}`;
    const trig = parts.length >= 3 ? parts[1] : '';
    const effText = parts.length >= 3 ? parts.slice(2).join(' — ') : (parts[1] ?? '');
    const snag = trig.match(/(\d+)\s*\+?\s*snags?/i) ?? effText.match(/(\d+)\s*\+?\s*snags?/i);
    const dm = effText.toLowerCase().match(/^(?:deal\s+)?(\d+)\s*(?:dmg|damage)\b(.*)$/);
    const rest = dm?.[2] ?? '';
    const effect: EffectSpec | null =
      dm && !rest.replace(/pierc\w*|to|the|its|their|target\w*|every|all|each|heroe?s?|[,()\s]/g, '').length
        ? { op: 'damage', amount: Number(dm[1]), target: /(every|all|each)\s+hero/.test(rest) ? 'all-heroes' : 'target', ...(/pierc/.test(rest) ? { pierce: true } : {}) }
        : null;
    const id = uniqueId(name, (x) => skillLines.slice(0, i).some((l) => slugify(splitDash(l)[0] ?? '') === x));
    if (!snag) notes.push(`${name}: no snag trigger found, so it's a passive skill (needs coding).`);
    const ok = !!effect;
    const e: EffectSpec = effect ?? { op: 'custom', text: effText || line };
    if (!ok) notes.push(`${name}: "${effText || line}" is saved as described in words.`);
    return { id, name, text: effText ? effText.replace(/^./, (c) => c.toUpperCase()).replace(/([^.])$/, '$1.') : line, snagCost: snag ? Number(snag[1]) : undefined, effect: e };
  });
  if (!f.name) notes.push('No name was found.');
  return { kind: 'foe', data: f, notes };
}
