import { useState } from 'react';
import type { Complexity, Face, HeroDef, SkillNodeDef } from '../../../content/schema';
import { HERO_TARGETS, slugify, type Report } from '../../../content/validate';
import { SNAG_FACE, BLANK_FACE, effectFace, uniqueId } from '../../workshop';
import { Icon } from '../icons';
import { DieFace, Emblem, Pips } from '../bits';
import { Area, ColorPick, EffectEditor, FaceEditor, Field, IconPick, Num, Problems, Segmented, Select, Text, issuesAt } from './fields';

const STAT_NAMES = { hp: 'Health', dex: 'Dexterity', atk: 'Attack', def: 'Defense' } as const;
const BRANCH_COLORS = ['#c8834b', '#5fb3d9', '#7fcf7a', '#d96c8a', '#a78bfa', '#e5d36a'];

export function HeroForm({
  hero: h,
  onChange,
  report,
  readOnly,
  isNew,
}: {
  hero: HeroDef;
  onChange: (h: HeroDef) => void;
  report: Report;
  readOnly: boolean;
  isNew: boolean;
}) {
  const [sel, setSel] = useState<string | null>(h.skills[0]?.id ?? null);
  const set = (patch: Partial<HeroDef>) => onChange({ ...h, ...patch });
  const err = (path: string) => issuesAt(report.errors, path);
  const bad = (path: string) => err(path).length > 0;
  const skill = h.skills.find((s) => s.id === sel) ?? null;
  const skillIndex = skill ? h.skills.indexOf(skill) : -1;

  const setSkill = (id: string, patch: Partial<SkillNodeDef>) => set({ skills: h.skills.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  const addSkill = (col: number, row: number) => {
    const id = uniqueId(`skill-${h.skills.length + 1}`, (x) => h.skills.some((s) => s.id === x));
    const node: SkillNodeDef = {
      id,
      name: '',
      col,
      row,
      requires: [],
      starting: h.skills.length === 0,
      branch: h.branches[0]?.id ?? '',
      die: { id, name: '', kind: 'skill', faces: [effectFace(), effectFace(), effectFace(), effectFace(), SNAG_FACE, BLANK_FACE] },
    };
    set({ skills: [...h.skills, node] });
    setSel(id);
  };

  const removeSkill = (id: string) => {
    set({ skills: h.skills.filter((s) => s.id !== id).map((s) => ({ ...s, requires: s.requires.filter((r) => r !== id) })) });
    setSel(null);
  };

  const branchColor = (id: string) => h.branches.find((b) => b.id === id)?.color ?? '#888';

  return (
    <fieldset className="ws-form" disabled={readOnly}>
      <section className="ws-section">
        <h3>Who they are</h3>
        <div className="ws-grid">
          <Field label="Name">
            <Text
              value={h.name}
              bad={bad('name')}
              maxLength={24}
              placeholder="One word works best"
              onChange={(name) => set(isNew ? { name, id: slugify(name) } : { name })}
            />
          </Field>
          <Field label="Title">
            <Text value={h.title} bad={bad('title')} maxLength={32} placeholder="e.g. Tidecaller" onChange={(title) => set({ title })} />
          </Field>
          <Field label="Id" hint={isNew ? 'Made from the name. It can’t change after the first save.' : 'Fixed: games and stats use it.'}>
            <Text value={h.id} bad={bad('id')} maxLength={40} onChange={(id) => isNew && set({ id: slugify(id) })} />
          </Field>
          <Field label="Version" hint="Bump it when you rebalance. The Ledger splits stats by version.">
            <Text value={h.version} bad={bad('version')} maxLength={16} onChange={(version) => set({ version })} />
          </Field>
          <Field label="Colour">
            <ColorPick value={h.color} onChange={(color) => set({ color })} />
          </Field>
          <Field label="Emblem">
            <IconPick value={h.emblem} color={h.color} onChange={(emblem) => set({ emblem })} />
          </Field>
          <Field label="Attack form">
            <Segmented
              value={h.form}
              options={[
                { id: 'melee', name: 'Melee' },
                { id: 'ranged', name: 'Ranged' },
              ]}
              onChange={(form) => set({ form })}
            />
          </Field>
          <Field label="Blurb" wide>
            <Area value={h.blurb} onChange={(blurb) => set({ blurb })} placeholder="One or two sentences of flavour." />
          </Field>
        </div>
        <Problems issues={[...err('id'), ...err('name'), ...err('title'), ...err('version'), ...err('color'), ...err('emblem'), ...err('form')]} />
      </section>

      <section className="ws-section">
        <h3>Stats</h3>
        <p className="muted small">Starting values. There’s no maximum: training can keep raising them.</p>
        <div className="ws-row wrap">
          {(['hp', 'dex', 'atk', 'def'] as const).map((k) => (
            <label key={k} className="ws-stat">
              <Icon name={k} size={16} />
              <span>{STAT_NAMES[k]}</span>
              <Num value={h.stats[k]} min={k === 'hp' ? 1 : 0} bad={bad(`stats.${k}`)} onChange={(v) => set({ stats: { ...h.stats, [k]: v } })} />
            </label>
          ))}
        </div>
        <div className="ws-row wrap" style={{ marginTop: 12 }}>
          <span className="ws-label">Initiative die</span>
          {h.initiative.map((v, i) => (
            <Num
              key={i}
              value={v}
              min={0}
              width={52}
              bad={bad(`initiative.${i}`)}
              onChange={(n) => set({ initiative: h.initiative.map((x, j) => (j === i ? n : x)) as HeroDef['initiative'] })}
            />
          ))}
        </div>
        <div className="ws-row wrap" style={{ marginTop: 12 }}>
          {(['coop', 'solo'] as const).map((k) => (
            <span key={k} className="ws-row">
              <span className="ws-label">{k === 'coop' ? 'Co-op complexity' : 'Solo complexity'}</span>
              <Segmented<Complexity>
                value={h.complexity[k]}
                options={([1, 2, 3, 4] as const).map((n) => ({ id: n, name: n }))}
                onChange={(n) => set({ complexity: { ...h.complexity, [k]: n } })}
              />
            </span>
          ))}
        </div>
        <Problems issues={[...err('stats'), ...err('initiative'), ...err('complexity')]} />
      </section>

      <section className="ws-section">
        <h3>Innate</h3>
        <div className="ws-grid">
          <Field label="Innate name">
            <Text value={h.innate.name} onChange={(name) => set({ innate: { ...h.innate, name } })} />
          </Field>
          <Field label="What it does" wide>
            <Area value={h.innate.text} onChange={(text) => set({ innate: { ...h.innate, text } })} />
          </Field>
          <Field label="Awakened name">
            <Text value={h.innate.upgradedName} onChange={(upgradedName) => set({ innate: { ...h.innate, upgradedName } })} />
          </Field>
          <Field label="What it does once awakened" wide>
            <Area value={h.innate.upgradedText} onChange={(upgradedText) => set({ innate: { ...h.innate, upgradedText } })} />
          </Field>
        </div>
        <Problems issues={err('innate')} />
      </section>

      <section className="ws-section">
        <h3>Branches</h3>
        <p className="muted small">Colour groups for the skill tree.</p>
        {h.branches.map((b, i) => (
          <div key={b.id} className="ws-row">
            <Text value={b.name} placeholder={`Branch ${i + 1}`} bad={bad(`branches.${i}`)} onChange={(name) => set({ branches: h.branches.map((x) => (x.id === b.id ? { ...x, name } : x)) })} />
            <ColorPick value={b.color} onChange={(color) => set({ branches: h.branches.map((x) => (x.id === b.id ? { ...x, color } : x)) })} />
            <button
              type="button"
              className="btn ghost small icon"
              title="Remove branch"
              disabled={h.branches.length <= 1 || h.skills.some((s) => s.branch === b.id)}
              onClick={() => set({ branches: h.branches.filter((x) => x.id !== b.id) })}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn ghost small"
          onClick={() =>
            set({
              branches: [
                ...h.branches,
                { id: uniqueId(`branch-${h.branches.length + 1}`, (x) => h.branches.some((b) => b.id === x)), name: '', color: BRANCH_COLORS[h.branches.length % BRANCH_COLORS.length] },
              ],
            })
          }
        >
          <Icon name="plus" size={14} /> Add branch
        </button>
        <Problems issues={err('branches')} />
      </section>

      <section className="ws-section">
        <h3>Skills</h3>
        <p className="muted small">Click an empty square to add a skill there. Row 1 is the top of the tree. Up to 16 skills.</p>
        <div className="ws-skillgrid">
          {[0, 1, 2, 3].map((row) =>
            [0, 1, 2, 3].map((col) => {
              const s = h.skills.find((x) => x.col === col && x.row === row);
              if (!s)
                return (
                  <button
                    type="button"
                    key={`${col},${row}`}
                    className="ws-cell empty"
                    disabled={readOnly || h.skills.length >= 16}
                    onClick={() => addSkill(col, row)}
                    title="Add a skill here"
                  >
                    <Icon name="plus" size={16} />
                  </button>
                );
              const i = h.skills.indexOf(s);
              const hasErr = issuesAt(report.errors, `skills.${i}`).length > 0;
              const hasCode = issuesAt(report.needsCode, `skills.${i}`).length > 0;
              return (
                <button
                  type="button"
                  key={s.id}
                  className={`ws-cell ${sel === s.id ? 'on' : ''} ${hasErr ? 'has-error' : hasCode ? 'has-code' : ''}`}
                  style={{ ['--bc' as string]: branchColor(s.branch) }}
                  onClick={() => setSel(s.id)}
                >
                  <b>{s.name || 'Unnamed'}</b>
                  <span className="ws-cell-meta">
                    {s.starting && <span className="chip tiny">start</span>}
                    {s.requires.length > 0 && <span className="muted">needs {s.requires.map((r) => h.skills.find((x) => x.id === r)?.name || '?').join(' / ')}</span>}
                  </span>
                </button>
              );
            }),
          )}
        </div>
        <Problems issues={report.errors.filter((x) => x.path === 'skills')} />

        {skill && (
          <div className="ws-skill panel" key={skill.id}>
            <div className="ws-row wrap">
              <Field label="Skill name">
                <Text value={skill.name} maxLength={24} bad={!skill.name.trim()} onChange={(name) => setSkill(skill.id, { name })} />
              </Field>
              <Field label="Branch">
                <Select value={skill.branch} options={h.branches.map((b) => ({ id: b.id, name: b.name || '(unnamed branch)' }))} onChange={(branch) => setSkill(skill.id, { branch })} />
              </Field>
              <Field label="Square">
                <span className="ws-row">
                  <Select value={skill.col} options={[0, 1, 2, 3].map((n) => ({ id: n, name: `Column ${n + 1}` }))} onChange={(col) => setSkill(skill.id, { col })} />
                  <Select value={skill.row} options={[0, 1, 2, 3].map((n) => ({ id: n, name: `Row ${n + 1}` }))} onChange={(row) => setSkill(skill.id, { row })} />
                </span>
              </Field>
              <label className="ws-check" style={{ alignSelf: 'flex-end', marginBottom: 8 }}>
                <input type="checkbox" checked={!!skill.starting} onChange={(e) => setSkill(skill.id, { starting: e.target.checked || undefined })} /> Starting skill
              </label>
              <button type="button" className="btn ghost small danger-text" style={{ marginLeft: 'auto', alignSelf: 'flex-end' }} onClick={() => removeSkill(skill.id)}>
                <Icon name="x" size={14} /> Remove skill
              </button>
            </div>
            <div className="ws-row wrap">
              <span className="ws-label">Requires (any one unlocks it)</span>
              {h.skills.filter((x) => x.id !== skill.id).length === 0 && <span className="muted small">No other skills yet.</span>}
              {h.skills
                .filter((x) => x.id !== skill.id)
                .map((x) => (
                  <label key={x.id} className="ws-check">
                    <input
                      type="checkbox"
                      checked={skill.requires.includes(x.id)}
                      onChange={(e) => setSkill(skill.id, { requires: e.target.checked ? [...skill.requires, x.id] : skill.requires.filter((r) => r !== x.id) })}
                    />
                    {x.name || 'Unnamed'}
                  </label>
                ))}
            </div>
            <div className="ws-faces">
              {skill.die.faces.map((f, j) => (
                <FaceEditor
                  key={j}
                  index={j}
                  face={f}
                  color={branchColor(skill.branch)}
                  targets={HERO_TARGETS}
                  issues={issuesAt(report.errors, `skills.${skillIndex}.die.faces.${j}`)}
                  code={issuesAt(report.needsCode, `skills.${skillIndex}.die.faces.${j}`)}
                  onChange={(nf: Face) => setSkill(skill.id, { die: { ...skill.die, faces: skill.die.faces.map((x, k) => (k === j ? nf : x)) as SkillNodeDef['die']['faces'] } })}
                />
              ))}
            </div>
            <Problems issues={report.errors.filter((x) => x.path === `skills.${skillIndex}` || x.path === `skills.${skillIndex}.die`)} />
          </div>
        )}
      </section>

      <section className="ws-section">
        <h3>Fallback skills</h3>
        <p className="muted small">Paid with banked snags (1 to 5), one per turn.</p>
        {h.fallback.map((f, i) => (
          <div key={f.id} className="ws-fallback">
            <div className="ws-row wrap">
              <Text value={f.name} placeholder="Name" bad={!f.name.trim()} onChange={(name) => set({ fallback: h.fallback.map((x, j) => (j === i ? { ...x, name } : x)) })} />
              <span className="muted">cost</span>
              <Num value={f.cost} min={1} max={5} width={52} onChange={(cost) => set({ fallback: h.fallback.map((x, j) => (j === i ? { ...x, cost } : x)) })} />
              <EffectEditor
                value={f.effect}
                targets={HERO_TARGETS}
                ops={['damage', 'heal', 'armor', 'status', 'custom']}
                usedBy="hero-fallback"
                onChange={(effect) => set({ fallback: h.fallback.map((x, j) => (j === i ? { ...x, effect } : x)) })}
              />
              <button type="button" className="btn ghost small icon" title="Remove" onClick={() => set({ fallback: h.fallback.filter((_, j) => j !== i) })}>
                <Icon name="x" size={14} />
              </button>
            </div>
            <Text value={f.text} placeholder="Rules text shown on the hero mat" maxLength={200} onChange={(text) => set({ fallback: h.fallback.map((x, j) => (j === i ? { ...x, text } : x)) })} />
            <Problems issues={err(`fallback.${i}`)} />
            <Problems issues={issuesAt(report.needsCode, `fallback.${i}`)} kind="code" />
          </div>
        ))}
        <button
          type="button"
          className="btn ghost small"
          onClick={() =>
            set({
              fallback: [
                ...h.fallback,
                { id: uniqueId(`fallback-${h.fallback.length + 1}`, (x) => h.fallback.some((f) => f.id === x)), name: '', cost: 2, text: '', effect: { op: 'damage', amount: 1, target: 'any-foe' } },
              ],
            })
          }
        >
          <Icon name="plus" size={14} /> Add fallback skill
        </button>
      </section>
    </fieldset>
  );
}

/** Card preview, close to how the hero shows in the lobby. */
export function HeroPreview({ hero: h }: { hero: HeroDef }) {
  const branchColor = (id: string) => h.branches.find((b) => b.id === id)?.color ?? '#888';
  return (
    <div className="hero-card ws-preview-card" style={{ ['--hc' as string]: h.color }}>
      <div className="hero-card-top">
        <Emblem hero={h} size={64} />
        <div>
          <h3>{h.name || 'Unnamed hero'}</h3>
          <div className="muted">
            {h.title || 'Title'} · <Icon name={h.form} size={13} /> {h.form}
          </div>
        </div>
      </div>
      {h.blurb && <p className="hero-blurb">{h.blurb}</p>}
      <div className="hero-stats">
        {(['hp', 'dex', 'atk', 'def'] as const).map((k) => (
          <div key={k} className={`hs hs-${k}`}>
            <Icon name={k} size={14} />
            <b>{Number.isFinite(h.stats[k]) ? h.stats[k] : '?'}</b>
            <span>{STAT_NAMES[k]}</span>
          </div>
        ))}
      </div>
      <div className="hero-meta">
        <span className="hm-ini">
          Initiative <span className="mono">{h.initiative.map((v) => (Number.isFinite(v) ? v : '?')).join(' ')}</span>
        </span>
        <span className="hm-cx">
          Co-op <Pips n={h.complexity.coop} max={4} cls="tiny complexity" />
        </span>
        <span className="hm-cx">
          Solo <Pips n={h.complexity.solo} max={4} cls="tiny complexity" />
        </span>
      </div>
      {h.innate.name && (
        <p className="small" style={{ margin: '8px 0 0' }}>
          <b>{h.innate.name}.</b> {h.innate.text}
        </p>
      )}
      <div className="ws-preview-skills">
        {h.skills
          .slice()
          .sort((a, b) => a.row - b.row || a.col - b.col)
          .map((s) => (
            <div key={s.id} className="ws-preview-skill">
              <span className="ws-dot" style={{ background: branchColor(s.branch) }} />
              <span className="name">{s.name || 'Unnamed'}</span>
              <span className="faces-row">
                {s.die.faces.map((f, i) => (
                  <DieFace key={i} face={f} color={branchColor(s.branch)} size={20} kind="skill" />
                ))}
              </span>
            </div>
          ))}
      </div>
    </div>
  );
}
