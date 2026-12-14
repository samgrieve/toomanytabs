import { useState } from 'react';
import type { Complexity, CounterDef, Face, HeroDef, PlacementCode, SkillNodeDef, Trigger, TriggeredAbility } from '../../../content/schema';
import { AUTO_TARGETS, HERO_TARGETS, PLACEMENT_CODES, TRIGGERS, slugify, type Report } from '../../../content/validate';
import { SNAG_FACE, BLANK_FACE, effectFace, uniqueId } from '../../workshop';
import { Icon } from '../icons';
import { ArtPick } from './ArtPick';
import { DieFace, Emblem, Pips } from '../bits';
import { Area, ColorPick, EffectEditor, FaceEditor, HERO_ABILITY_OPS, Field, IconPick, Num, Problems, Segmented, Select, Text, issuesAt } from './fields';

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
          <Field label="Token image" hint="Optional. Shown instead of the emblem.">
            <ArtPick value={h.art} ringColor={h.color} onChange={(art) => set({ art })} />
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
        <Problems issues={[...err('id'), ...err('name'), ...err('title'), ...err('version'), ...err('color'), ...err('emblem'), ...err('art'), ...err('form')]} />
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
        <div className="ws-subhead">Innate effects</div>
        <AbilityList
          list={h.innate.effects ?? []}
          onChange={(effects) => set({ innate: { ...h.innate, effects } })}
          report={report}
          path="innate.effects"
          empty="No effects: the innate is text only and applied by hand."
        />
        <div className="ws-subhead ws-row">
          Awakened effects
          <Segmented
            value={h.innate.upgradedMode ?? 'add'}
            options={[
              { id: 'add', name: 'Add to the innate' },
              { id: 'replace', name: 'Replace it' },
            ]}
            onChange={(upgradedMode) => set({ innate: { ...h.innate, upgradedMode } })}
          />
        </div>
        <AbilityList
          list={h.innate.upgradedEffects ?? []}
          onChange={(upgradedEffects) => set({ innate: { ...h.innate, upgradedEffects } })}
          report={report}
          path="innate.upgradedEffects"
          empty="No extra effects once awakened."
        />
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Always-on effects (such as “+1 damage on every attack”) don’t fit a trigger: write them in the text above and send them over to be coded.
        </p>
        <Problems issues={err('innate')} />
        <Problems issues={issuesAt(report.needsCode, 'innate')} kind="code" />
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
              <Field label="Die type">
                <Segmented
                  value={skill.counter ? 'counter' : 'rolled'}
                  options={[
                    { id: 'rolled', name: 'Rolled skill die' },
                    { id: 'counter', name: 'Counter die' },
                  ]}
                  onChange={(k) =>
                    k === 'counter'
                      ? setSkill(skill.id, {
                          counter: { start: 1, code: 'A', triggers: [] },
                          die: { ...skill.die, kind: 'counter', faces: [BLANK_FACE, BLANK_FACE, BLANK_FACE, BLANK_FACE, BLANK_FACE, BLANK_FACE] },
                        })
                      : setSkill(skill.id, { counter: undefined, die: { ...skill.die, kind: 'skill' } })
                  }
                />
              </Field>
              <label className="ws-check" style={{ alignSelf: 'flex-end', marginBottom: 8 }}>
                <input type="checkbox" checked={!!skill.starting} onChange={(e) => setSkill(skill.id, { starting: e.target.checked || undefined })} /> Starting skill
              </label>
              {!skill.counter && (
                <label className="ws-check" style={{ alignSelf: 'flex-end', marginBottom: 8 }} title="Skill dice are optional by default: an unused die is kept fresh for a later turn. A must-use die can't be kept, and applies itself at the end of the turn.">
                  <input type="checkbox" checked={!!skill.mandatory} onChange={(e) => setSkill(skill.id, { mandatory: e.target.checked || undefined })} /> Must be used once rolled
                </label>
              )}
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
            {skill.counter && (
              <CounterSettings
                counter={skill.counter}
                onChange={(counter) => setSkill(skill.id, { counter })}
                problems={issuesAt(report.errors, `skills.${skillIndex}.counter`)}
              />
            )}
            {skill.counter && <div className="ws-subhead">Track: what happens when the counter reaches each value</div>}
            <div className="ws-faces">
              {skill.die.faces.map((f, j) => (
                <FaceEditor
                  key={`${skill.counter ? 'c' : 'r'}${j}`}
                  index={j}
                  face={f}
                  counter={!!skill.counter}
                  dieFaces={skill.die.faces}
                  skills={h.skills.filter((x) => x.id !== skill.id && !x.counter).map((x) => ({ id: x.id, name: x.name || 'Unnamed' }))}
                  onCopy={(to) =>
                    setSkill(skill.id, {
                      die: { ...skill.die, faces: skill.die.faces.map((x, k) => (to.includes(k) ? structuredClone(f) : x)) as SkillNodeDef['die']['faces'] },
                    })
                  }
                  color={branchColor(skill.branch)}
                  targets={skill.counter ? AUTO_TARGETS : HERO_TARGETS}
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
                ops={HERO_ABILITY_OPS.filter((o) => o !== 'snag')}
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

function AbilityList({ list, onChange, report, path, empty }: { list: TriggeredAbility[]; onChange: (l: TriggeredAbility[]) => void; report: Report; path: string; empty: string }) {
  const setAt = (i: number, patch: Partial<TriggeredAbility>) => onChange(list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="ws-abilities">
      {!list.length && <p className="muted small" style={{ margin: '2px 0 6px' }}>{empty}</p>}
      {list.map((a, i) => (
        <div key={a.id} className="ws-ability">
          <div className="ws-row wrap">
            <Select<Trigger> value={a.trigger} options={TRIGGERS} onChange={(trigger) => setAt(i, { trigger })} />
            <label className="ws-check">
              <input type="checkbox" checked={!!a.once} onChange={(e) => setAt(i, { once: e.target.checked || undefined })} /> once per battle
            </label>
            <EffectEditor
              value={a.effect}
              targets={AUTO_TARGETS}
              ops={HERO_ABILITY_OPS}
              usedBy="hero-fallback"
              onChange={(effect) => setAt(i, { effect })}
            />
            <button type="button" className="btn ghost small icon" title="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <Icon name="x" size={14} />
            </button>
          </div>
          <Problems issues={issuesAt(report.errors, `${path}.${i}`)} />
          <Problems issues={issuesAt(report.needsCode, `${path}.${i}`)} kind="code" />
        </div>
      ))}
      <button
        type="button"
        className="btn ghost small"
        onClick={() =>
          onChange([
            ...list,
            { id: uniqueId(`ability-${list.length + 1}`, (x) => list.some((a) => a.id === x)), trigger: 'battle-start', effect: { op: 'buff', amount: 1, target: 'self' } },
          ])
        }
      >
        <Icon name="plus" size={14} /> Add effect
      </button>
    </div>
  );
}

function CounterSettings({ counter: k, onChange, problems }: { counter: CounterDef; onChange: (k: CounterDef) => void; problems: ReturnType<typeof issuesAt> }) {
  const setT = (i: number, patch: Partial<CounterDef['triggers'][number]>) => onChange({ ...k, triggers: k.triggers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  return (
    <div className="ws-counter">
      <p className="muted small" style={{ margin: '0 0 8px' }}>
        A counter die is never rolled. It sits in its slot showing a value from 1 to 6. Players move it with + and − on the hero mat, and the changes below move it automatically.
      </p>
      <div className="ws-row wrap">
        <span className="ws-label">Starts each battle at</span>
        <Num value={k.start} min={1} max={6} width={52} onChange={(start) => onChange({ ...k, start })} />
        <span className="ws-label">Sits in</span>
        <Select<PlacementCode>
          value={k.code}
          options={PLACEMENT_CODES.filter((p) => p.code !== 'I').map((p) => ({ id: p.code, name: `${p.code}: ${p.name}` }))}
          onChange={(code) => onChange({ ...k, code })}
        />
      </div>
      {k.triggers.map((t, i) => (
        <div key={t.id} className="ws-row wrap">
          <Select<Trigger> value={t.trigger} options={TRIGGERS} onChange={(trigger) => setT(i, { trigger })} />
          <Segmented
            value={t.delta > 0 ? 'up' : 'down'}
            options={[
              { id: 'up', name: 'raise' },
              { id: 'down', name: 'lower' },
            ]}
            onChange={(d) => setT(i, { delta: (d === 'up' ? 1 : -1) * Math.abs(t.delta || 1) })}
          />
          <span className="muted">by</span>
          <Num value={Math.abs(t.delta)} min={1} max={5} width={52} onChange={(n) => setT(i, { delta: (t.delta < 0 ? -1 : 1) * n })} />
          <label className="ws-check">
            <input type="checkbox" checked={!!t.once} onChange={(e) => setT(i, { once: e.target.checked || undefined })} /> once per battle
          </label>
          <button type="button" className="btn ghost small icon" title="Remove" onClick={() => onChange({ ...k, triggers: k.triggers.filter((_, j) => j !== i) })}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn ghost small"
        onClick={() => onChange({ ...k, triggers: [...k.triggers, { id: uniqueId(`change-${k.triggers.length + 1}`, (x) => k.triggers.some((t) => t.id === x)), trigger: 'turn-start', delta: 1 }] })}
      >
        <Icon name="plus" size={14} /> Add automatic change
      </button>
      <Problems issues={problems} />
    </div>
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
              {s.counter ? (
                <span className="muted">counter die, starts at {s.counter.start}</span>
              ) : (
                <span className="faces-row">
                  {s.die.faces.map((f, i) => (
                    <DieFace key={i} face={f} color={branchColor(s.branch)} size={20} kind="skill" />
                  ))}
                </span>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
