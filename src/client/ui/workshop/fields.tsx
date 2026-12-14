import { useState, type ReactNode } from 'react';
import type { EffectSpec, EffectTarget, Face, PlacementCode } from '../../../content/schema';
import { BUFF_TARGETS, DURATIONS, HERO_ONLY_TARGETS, PLACEMENT_CODES, REVIVE_TARGETS, STATS, type Issue } from '../../../content/validate';
import { HOOKS } from '../../../content/hooks';
import { autoIcon, autoLabel, describeEffect, type SkillNames } from '../../workshop';
import { Icon, ICON_CATEGORIES, ICON_NAMES, LUCIDE_NAMES } from '../icons';
import { DieFace } from '../bits';

/** Issues whose path is `path` or inside it. */
export function issuesAt(issues: Issue[], path: string): Issue[] {
  return issues.filter((i) => i.path === path || i.path.startsWith(path + '.'));
}

export function Problems({ issues, kind = 'error' }: { issues: Issue[]; kind?: 'error' | 'code' }) {
  if (!issues.length) return null;
  return (
    <ul className={`ws-problems ${kind}`}>
      {issues.map((i, n) => (
        <li key={n}>{i.message}</li>
      ))}
    </ul>
  );
}

export function Field({ label, children, hint, wide }: { label: string; children: ReactNode; hint?: string; wide?: boolean }) {
  return (
    <label className={`ws-field ${wide ? 'wide' : ''}`}>
      <span className="ws-label">{label}</span>
      {children}
      {hint && <span className="ws-hint">{hint}</span>}
    </label>
  );
}

export function Text({
  value,
  onChange,
  placeholder,
  maxLength = 80,
  bad,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
  bad?: boolean;
}) {
  return (
    <input
      className={`ws-input ${bad ? 'bad' : ''}`}
      value={value}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Area({ value, onChange, placeholder, rows = 2 }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number }) {
  return <textarea className="ws-input" rows={rows} value={value} placeholder={placeholder} maxLength={400} onChange={(e) => onChange(e.target.value)} />;
}

/** Whole-number input. Empty or junk becomes NaN so validation can flag it. */
export function Num({ value, onChange, min, max, bad, width = 64, step }: { value: number; onChange: (v: number) => void; min?: number; max?: number; bad?: boolean; width?: number; step?: number }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className={`ws-input num ${bad ? 'bad' : ''}`}
      style={{ width }}
      inputMode={step && step < 1 ? 'decimal' : 'numeric'}
      type="number"
      step={step}
      min={min}
      max={max}
      value={text ?? (Number.isFinite(value) ? String(value) : '')}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value === '' ? NaN : Number(e.target.value));
      }}
      onBlur={() => setText(null)}
    />
  );
}

export function Select<T extends string | number>({ value, options, onChange }: { value: T; options: { id: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <select
      className="ws-input"
      value={String(value)}
      onChange={(e) => onChange(options.find((o) => String(o.id) === e.target.value)!.id)}
    >
      {options.map((o) => (
        <option key={String(o.id)} value={String(o.id)}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { id: T; name: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <span className="ws-seg">
      {options.map((o) => (
        <button type="button" key={String(o.id)} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.name}
        </button>
      ))}
    </span>
  );
}

export function ColorPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="ws-color">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#888888'} onChange={(e) => onChange(e.target.value)} />
      <span className="mono">{value}</span>
    </span>
  );
}

export function IconPick({ value, onChange, color }: { value: string; onChange: (v: string) => void; color?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const choose = (n: string) => {
    onChange(n);
    setOpen(false);
    setQ('');
  };
  const btn = (n: string) => (
    <button type="button" key={n} title={n.replace(/^lucide:/, '')} className={n === value ? 'on' : ''} onClick={() => choose(n)}>
      <Icon name={n} size={18} />
    </button>
  );
  const hits = query ? [...ICON_NAMES, ...LUCIDE_NAMES].filter((n) => n.replace(/^lucide:/, '').includes(query)).slice(0, 120) : [];
  return (
    <span className="ws-iconpick">
      <button type="button" className="ws-input icon-btn" onClick={() => setOpen((o) => !o)} style={{ color }}>
        <Icon name={value} size={18} /> <span>{value.replace(/^lucide:/, '')}</span>
      </button>
      {open && (
        <span className="ws-icongrid panel">
          <input
            autoFocus
            className="ws-input ws-icon-search"
            placeholder={`Search ${ICON_NAMES.length + LUCIDE_NAMES.length} icons (sword, fish, moon…)`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          />
          {query ? (
            hits.length ? hits.map(btn) : <span className="ws-icon-cat">No icons match.</span>
          ) : (
            ICON_CATEGORIES.map((c) => [
              <span key={`h-${c.name}`} className="ws-icon-cat">
                {c.name}
              </span>,
              ...c.icons.map(btn),
            ])
          )}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

type OpChoice = EffectSpec['op'] | `hook:${string}`;

export interface EffectEditorProps {
  value: EffectSpec;
  onChange: (e: EffectSpec) => void;
  targets: { id: EffectTarget; name: string }[];
  /** Which ops to offer. */
  ops: EffectSpec['op'][];
  usedBy: 'hero-face' | 'hero-fallback' | 'foe-skill';
  /** The hero's other skills, for multiply and re-roll. */
  skills?: { id: string; name: string }[];
}

const OP_NAMES: Record<EffectSpec['op'], string> = {
  damage: 'Damage',
  heal: 'Heal',
  buff: 'Gain Buff HP',
  snag: 'Bank snags',
  status: 'Status',
  revive: 'Revive a knocked-out hero',
  multiply: 'Multiply other dice',
  reroll: 'Re-roll other dice',
  loot: 'Draw loot',
  modify: 'Change a stat',
  regen: 'Heal each turn',
  none: 'Nothing',
  custom: 'Something else (describe it)',
  hook: 'Coded ability',
};

function defaultEffect(op: OpChoice, targets: EffectTarget[], skills: { id: string }[] = []): EffectSpec {
  const t = targets[0];
  if (op.startsWith('hook:')) {
    const h = HOOKS[op.slice(5)];
    return { op: 'hook', id: h.id, params: Object.fromEntries(h.params.map((p) => [p.key, p.default])) };
  }
  switch (op as EffectSpec['op']) {
    case 'damage':
      return { op: 'damage', amount: 1, target: t };
    case 'heal':
      return { op: 'heal', amount: 1, target: targets.includes('self') ? 'self' : t };
    case 'buff':
      return { op: 'buff', amount: 1, target: 'self' };
    case 'snag':
      return { op: 'snag', amount: 1 };
    case 'status':
      return { op: 'status', status: '', stacks: 1, target: t };
    case 'custom':
      return { op: 'custom', text: '' };
    case 'revive':
      return { op: 'revive', amount: 1, target: 'any-hero' };
    case 'multiply':
      return { op: 'multiply', factor: 2, skills: skills.slice(0, 1).map((x) => x.id) };
    case 'reroll':
      return { op: 'reroll', times: 1, skills: skills.slice(0, 1).map((x) => x.id) };
    case 'loot':
      return { op: 'loot', amount: 1 };
    case 'modify':
      return { op: 'modify', stat: 'atk', amount: 1, target: 'self', duration: 'turn' };
    case 'regen':
      return { op: 'regen', amount: 1, target: 'self', turns: 2 };
    default:
      return { op: 'none' };
  }
}

function DicePick({ value, skills, onChange }: { value: string[]; skills: { id: string; name: string }[]; onChange: (v: string[]) => void }) {
  if (!skills.length) return <span className="muted small">This hero has no other skill dice yet.</span>;
  return (
    <span className="ws-dicepick">
      {skills.map((sk) => (
        <label key={sk.id} className="ws-check">
          <input type="checkbox" checked={value.includes(sk.id)} onChange={(x) => onChange(x.target.checked ? [...value, sk.id] : value.filter((v) => v !== sk.id))} />
          {sk.name || sk.id}
        </label>
      ))}
    </span>
  );
}

export function EffectEditor({ value: e, onChange, targets, ops, usedBy, skills = [] }: EffectEditorProps) {
  const hooks = Object.values(HOOKS).filter((h) => h.usedBy.includes(usedBy));
  const choices: { id: OpChoice; name: string }[] = [
    ...ops.filter((o) => o !== 'hook').map((o) => ({ id: o as OpChoice, name: OP_NAMES[o] })),
    ...hooks.map((h) => ({ id: `hook:${h.id}` as OpChoice, name: h.name })),
  ];
  const current: OpChoice = e.op === 'hook' ? `hook:${e.id}` : e.op;
  if (!choices.some((c) => c.id === current)) choices.push({ id: current, name: e.op === 'hook' ? `Custom ability "${e.id}" (not coded)` : OP_NAMES[e.op] });
  const tids = targets.map((t) => t.id);
  return (
    <span className="ws-effect">
      <Select value={current} options={choices} onChange={(op) => onChange(defaultEffect(op, tids, skills))} />
      {(e.op === 'damage' || e.op === 'heal' || e.op === 'buff' || e.op === 'snag' || e.op === 'loot' || e.op === 'regen') && (
        <Num value={e.amount} min={1} onChange={(amount) => onChange({ ...e, amount })} bad={!Number.isInteger(e.amount) || e.amount < 1} width={56} />
      )}
      {e.op === 'status' && (
        <>
          <Text value={e.status} placeholder="status name" maxLength={24} onChange={(status) => onChange({ ...e, status })} />
          <span className="muted">×</span>
          <Num value={e.stacks} min={1} onChange={(stacks) => onChange({ ...e, stacks })} width={52} />
        </>
      )}
      {e.op === 'buff' && (
        <>
          <span className="muted">to</span>
          <Select value={e.target} options={BUFF_TARGETS} onChange={(target) => onChange({ ...e, target })} />
        </>
      )}
      {(e.op === 'damage' || e.op === 'heal' || e.op === 'status') && (
        <>
          <span className="muted">to</span>
          <Select value={e.target} options={targets} onChange={(target) => onChange({ ...e, target })} />
        </>
      )}
      {e.op === 'revive' && (
        <>
          <Select value={e.target} options={REVIVE_TARGETS} onChange={(target) => onChange({ ...e, target })} />
          <span className="muted">with</span>
          <Num value={e.amount} min={1} onChange={(amount) => onChange({ ...e, amount })} bad={!Number.isInteger(e.amount) || e.amount < 1} width={56} />
          <span className="muted">Health</span>
        </>
      )}
      {e.op === 'loot' && (
        <label className="ws-check">
          <input type="checkbox" checked={!!e.rare} onChange={(x) => onChange({ ...e, rare: x.target.checked || undefined })} /> rare
        </label>
      )}
      {(e.op === 'multiply' || e.op === 'reroll') && (
        <>
          <span className="muted">{e.op === 'multiply' ? 'by' : 'times'}</span>
          {e.op === 'multiply' ? (
            <Num value={e.factor} min={2} max={10} onChange={(factor) => onChange({ ...e, factor })} width={52} />
          ) : (
            <Num value={e.times} min={1} max={10} onChange={(times) => onChange({ ...e, times })} width={52} />
          )}
          <span className="muted">for</span>
          <DicePick value={e.skills} skills={skills} onChange={(v) => onChange({ ...e, skills: v })} />
        </>
      )}
      {e.op === 'modify' && (
        <>
          <Num value={e.amount} min={-20} max={20} onChange={(amount) => onChange({ ...e, amount })} bad={!Number.isInteger(e.amount) || e.amount === 0} width={56} />
          <Select value={e.stat} options={STATS} onChange={(stat) => onChange({ ...e, stat })} />
          <span className="muted">to</span>
          <Select value={e.target} options={HERO_ONLY_TARGETS.filter((t) => tids.includes(t.id))} onChange={(target) => onChange({ ...e, target })} />
          <Select value={e.duration} options={DURATIONS} onChange={(duration) => onChange({ ...e, duration })} />
        </>
      )}
      {e.op === 'regen' && (
        <>
          <span className="muted">to</span>
          <Select value={e.target} options={HERO_ONLY_TARGETS.filter((t) => tids.includes(t.id))} onChange={(target) => onChange({ ...e, target })} />
          <Select
            value={e.turns === undefined ? 'battle' : 'turns'}
            options={[
              { id: 'turns', name: 'for a number of turns' },
              { id: 'battle', name: 'for the rest of the battle' },
            ]}
            onChange={(v) => onChange({ ...e, turns: v === 'battle' ? undefined : 2 })}
          />
          {e.turns !== undefined && <Num value={e.turns} min={1} max={20} onChange={(turns) => onChange({ ...e, turns })} width={52} />}
        </>
      )}
      {e.op === 'damage' && (
        <label className="ws-check">
          <input type="checkbox" checked={!!e.pierce} onChange={(x) => onChange({ ...e, pierce: x.target.checked || undefined })} /> piercing
        </label>
      )}
      {e.op === 'custom' && (
        <input
          className={`ws-input grow ${e.text.trim() ? '' : 'bad'}`}
          value={e.text}
          maxLength={300}
          placeholder="What it does, in words. It stays a Draft until it's coded."
          onChange={(x) => onChange({ ...e, text: x.target.value })}
        />
      )}
      {e.op === 'hook' &&
        HOOKS[e.id]?.params.map((p) => (
          <label key={p.key} className="ws-check">
            {p.label}
            {p.kind === 'number' ? (
              <Num value={Number(e.params?.[p.key] ?? p.default)} onChange={(v) => onChange({ ...e, params: { ...e.params, [p.key]: v } })} width={56} />
            ) : p.kind === 'boolean' ? (
              <input type="checkbox" checked={!!e.params?.[p.key]} onChange={(x) => onChange({ ...e, params: { ...e.params, [p.key]: x.target.checked } })} />
            ) : (
              <Text value={String(e.params?.[p.key] ?? '')} onChange={(v) => onChange({ ...e, params: { ...e.params, [p.key]: v } })} />
            )}
          </label>
        ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Skill die faces
// ---------------------------------------------------------------------------

const HERO_FACE_OPS: EffectSpec['op'][] = ['damage', 'heal', 'buff', 'snag', 'revive', 'multiply', 'reroll', 'loot', 'modify', 'regen', 'status', 'none', 'custom'];
const COUNTER_OPS = HERO_FACE_OPS.filter((o) => o !== 'multiply' && o !== 'reroll');
/** Effects for fallback skills and innates (everything except the dice-only ones). */
export const HERO_ABILITY_OPS: EffectSpec['op'][] = ['damage', 'heal', 'buff', 'snag', 'revive', 'loot', 'modify', 'regen', 'status', 'custom'];

export function FaceEditor({
  face,
  onChange,
  color,
  index,
  issues,
  code = [],
  targets,
  counter = false,
  onCopy,
  dieFaces,
  skills = [],
}: {
  face: Face;
  onChange: (f: Face) => void;
  color: string;
  index: number;
  issues: Issue[];
  code?: Issue[];
  targets: { id: EffectTarget; name: string }[];
  /** Counter-die step: no snag, no placement; the effect fires when the counter reaches this value. */
  counter?: boolean;
  /** Copy this face onto other faces of the same die (indexes). */
  onCopy?: (to: number[]) => void;
  /** All six faces of the die, so "Copy to…" can pre-tick the other effect faces. */
  dieFaces?: Face[];
  /** The hero's other skills, for multiply and re-roll faces. */
  skills?: { id: string; name: string }[];
}) {
  const names: SkillNames = Object.fromEntries(skills.map((x) => [x.id, x.name]));
  const [copying, setCopying] = useState<number[] | null>(null);
  const kind = face.kind === 'snag' ? 'snag' : face.kind === 'blank' ? 'blank' : 'effect';
  const setEffect = (effect: EffectSpec) => {
    if (face.kind !== 'skill') return;
    const autoL = face.label === autoLabel(face.effect);
    const autoI = face.icon === autoIcon(face.effect);
    onChange({
      ...face,
      effect,
      label: autoL ? autoLabel(effect) : face.label,
      icon: autoI ? autoIcon(effect) : face.icon,
      text: describeEffect(effect, 'hero', names),
    });
  };
  return (
    <div className={`ws-face ${issues.length ? 'has-error' : ''}`}>
      <span className="ws-face-n">{index + 1}</span>
      {counter ? <span className="ws-counter-step">{index + 1}</span> : <DieFace face={face} color={color} size={34} />}
      <div className="ws-face-body">
        <div className="ws-row">
          <Segmented
            value={kind}
            options={
              counter
                ? [
                    { id: 'effect', name: 'Effect' },
                    { id: 'blank', name: 'Nothing' },
                  ]
                : [
                    { id: 'effect', name: 'Effect' },
                    { id: 'snag', name: 'Snag' },
                    { id: 'blank', name: 'Blank' },
                  ]
            }
            onChange={(k) => {
              if (k === 'snag') onChange({ kind: 'snag' });
              else if (k === 'blank') onChange({ kind: 'blank' });
              else if (face.kind !== 'skill') {
                const effect: EffectSpec = { op: 'damage', amount: 1, target: 'target' };
                onChange({ kind: 'skill', label: autoLabel(effect), icon: autoIcon(effect), effect, placement: 'instant', code: 'I', text: describeEffect(effect) });
              }
            }}
          />
          {face.kind === 'snag' && (
            <>
              <span className="muted">worth</span>
              <Num value={face.count ?? 1} min={1} max={5} width={52} onChange={(n) => onChange(n === 1 ? { kind: 'snag' } : { kind: 'snag', count: n })} />
              <span className="muted">snags</span>
            </>
          )}
          {face.kind === 'skill' && !counter && (
            <>
              <span className="muted">placement</span>
              <Select<PlacementCode>
                value={face.code ?? 'I'}
                options={PLACEMENT_CODES.map((p) => ({ id: p.code, name: `${p.code}: ${p.text}` }))}
                onChange={(code) => onChange({ ...face, code })}
              />
            </>
          )}
        </div>
        {face.kind === 'skill' && (
          <>
            <div className="ws-row">
              <EffectEditor value={face.effect} onChange={setEffect} targets={targets} ops={counter ? COUNTER_OPS : HERO_FACE_OPS} usedBy="hero-face" skills={skills} />
            </div>
            <div className="ws-row">
              <span className="muted">label</span>
              <input className="ws-input" style={{ width: 70 }} maxLength={6} value={face.label} onChange={(e) => onChange({ ...face, label: e.target.value })} />
              <span className="muted">icon</span>
              <IconPick value={face.icon} onChange={(icon) => onChange({ ...face, icon })} />
            </div>
          </>
        )}
        {onCopy && (
          <div className="ws-row ws-copy">
            {copying === null ? (
              <button type="button" className="btn ghost small" onClick={() => setCopying([0, 1, 2, 3, 4, 5].filter((i) => i !== index && (dieFaces?.[i]?.kind ?? 'skill') === 'skill'))}>
                <Icon name="copy" size={13} /> Copy to…
              </button>
            ) : (
              <>
                <span className="muted small">Copy face {index + 1} onto</span>
                {[0, 1, 2, 3, 4, 5]
                  .filter((i) => i !== index)
                  .map((i) => (
                    <label key={i} className="ws-check">
                      <input type="checkbox" checked={copying.includes(i)} onChange={(e) => setCopying(e.target.checked ? [...copying, i] : copying.filter((x) => x !== i))} />
                      {i + 1}
                    </label>
                  ))}
                <button
                  type="button"
                  className="btn small"
                  disabled={!copying.length}
                  onClick={() => {
                    onCopy(copying);
                    setCopying(null);
                  }}
                >
                  Copy
                </button>
                <button type="button" className="btn ghost small" onClick={() => setCopying(null)}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
        <Problems issues={issues} />
        <Problems issues={code} kind="code" />
      </div>
    </div>
  );
}
