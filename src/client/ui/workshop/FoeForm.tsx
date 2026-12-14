import type { FoeDef, FoeSkillDef } from '../../../content/schema';
import { FOE_SKILL_TARGETS, slugify, type Report } from '../../../content/validate';
import { describeEffect, uniqueId } from '../../workshop';
import { Icon } from '../icons';
import { ArtPick } from './ArtPick';
import { Emblem } from '../bits';
import { Area, EffectEditor, Field, IconPick, Num, Problems, Segmented, Text, issuesAt } from './fields';

export function FoeForm({ foe: f, onChange, report, readOnly, isNew }: { foe: FoeDef; onChange: (f: FoeDef) => void; report: Report; readOnly: boolean; isNew: boolean }) {
  const set = (patch: Partial<FoeDef>) => onChange({ ...f, ...patch });
  const err = (path: string) => issuesAt(report.errors, path);
  const bad = (path: string) => err(path).length > 0;
  const setSkill = (i: number, patch: Partial<FoeSkillDef>) => set({ skills: f.skills.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <fieldset className="ws-form" disabled={readOnly}>
      <section className="ws-section">
        <h3>Who it is</h3>
        <div className="ws-grid">
          <Field label="Name">
            <Text value={f.name} bad={bad('name')} maxLength={28} onChange={(name) => set(isNew ? { name, id: slugify(name) } : { name })} />
          </Field>
          <Field label="Family" hint="A group name, for flavour and filters.">
            <Text value={f.family} bad={bad('family')} maxLength={28} onChange={(family) => set({ family })} />
          </Field>
          <Field label="Id" hint={isNew ? 'Made from the name. It can’t change after the first save.' : 'Fixed: games and stats use it.'}>
            <Text value={f.id} bad={bad('id')} maxLength={40} onChange={(id) => isNew && set({ id: slugify(id) })} />
          </Field>
          <Field label="Version">
            <Text value={f.version} bad={bad('version')} maxLength={16} onChange={(version) => set({ version })} />
          </Field>
          <Field label="Emblem">
            <IconPick value={f.emblem} onChange={(emblem) => set({ emblem })} />
          </Field>
          <Field label="Token image" hint="Optional. Shown instead of the emblem.">
            <ArtPick value={f.art} ringColor="#e0565b" onChange={(art) => set({ art })} />
          </Field>
          <Field label="Points" hint="20 = an elite that jumps to the top of initiative.">
            <Segmented
              value={f.points}
              options={([1, 5, 20] as const).map((n) => ({ id: n, name: n }))}
              onChange={(points) => set({ points })}
            />
          </Field>
          <Field label="Attack form">
            <Segmented
              value={f.form}
              options={[
                { id: 'melee', name: 'Melee' },
                { id: 'ranged', name: 'Ranged' },
              ]}
              onChange={(form) => set({ form })}
            />
          </Field>
          <Field label="Blurb" wide>
            <Area value={f.blurb} onChange={(blurb) => set({ blurb })} placeholder="One line." />
          </Field>
        </div>
        <Problems issues={[...err('id'), ...err('name'), ...err('family'), ...err('version'), ...err('emblem'), ...err('art'), ...err('points'), ...err('form')]} />
      </section>

      <section className="ws-section">
        <h3>Stats</h3>
        <div className="ws-row wrap">
          <label className="ws-stat">
            <Icon name="hp" size={16} />
            <span>Health</span>
            <Num value={f.hp} min={1} bad={bad('hp')} onChange={(hp) => set({ hp })} />
          </label>
          <label className="ws-stat">
            <Icon name="hourglass" size={16} />
            <span>Initiative (6 acts first)</span>
            <Num value={f.initiative} min={1} max={6} bad={bad('initiative')} onChange={(initiative) => set({ initiative })} />
          </label>
          <label className="ws-stat">
            <Icon name="atk" size={16} />
            <span>Attack dice</span>
            <Num value={f.atk} min={0} bad={bad('atk')} onChange={(atk) => set({ atk })} />
          </label>
          <label className="ws-stat">
            <Icon name="def" size={16} />
            <span>Defense dice</span>
            <Num value={f.def} min={0} bad={bad('def')} onChange={(def) => set({ def })} />
          </label>
        </div>
        <div className="ws-row wrap" style={{ marginTop: 12 }}>
          <span className="ws-label">Targets</span>
          <Segmented
            value={f.target}
            options={[
              { id: 'weakest', name: 'Weakest' },
              { id: 'strongest', name: 'Strongest' },
            ]}
            onChange={(target) => set({ target })}
          />
          <span className="muted">hero, up to</span>
          <Num value={f.targets ?? 1} min={1} max={4} width={52} bad={bad('targets')} onChange={(n) => set({ targets: n === 1 ? undefined : n })} />
          <span className="muted">per turn</span>
        </div>
        <Problems issues={[...err('hp'), ...err('initiative'), ...err('atk'), ...err('def'), ...err('target'), ...err('targets')]} />
      </section>

      <section className="ws-section">
        <h3>Skills</h3>
        <p className="muted small">A snag-triggered skill fires when the foe rolls at least that many snags on its turn.</p>
        {f.skills.map((s, i) => (
          <div key={s.id} className="ws-fallback">
            <div className="ws-row wrap">
              <Text value={s.name} placeholder="Name" bad={!s.name.trim()} onChange={(name) => setSkill(i, { name })} />
              <Segmented
                value={s.snagCost === undefined ? 'passive' : 'snag'}
                options={[
                  { id: 'snag', name: 'On snags' },
                  { id: 'passive', name: 'Passive' },
                ]}
                onChange={(k) => setSkill(i, { snagCost: k === 'passive' ? undefined : 2 })}
              />
              {s.snagCost !== undefined && (
                <>
                  <Num value={s.snagCost} min={1} width={52} onChange={(snagCost) => setSkill(i, { snagCost })} />
                  <span className="muted">+ snags:</span>
                </>
              )}
              <EffectEditor
                value={s.effect}
                targets={FOE_SKILL_TARGETS}
                ops={['damage', 'custom']}
                usedBy="foe-skill"
                onChange={(effect) => setSkill(i, { effect, text: s.text === describeEffect(s.effect, 'foe') || !s.text ? describeEffect(effect, 'foe') : s.text })}
              />
              <button type="button" className="btn ghost small icon" title="Remove" onClick={() => set({ skills: f.skills.filter((_, j) => j !== i) })}>
                <Icon name="x" size={14} />
              </button>
            </div>
            <Text value={s.text} placeholder="Rules text shown on the token" maxLength={200} onChange={(text) => setSkill(i, { text })} />
            <Problems issues={err(`skills.${i}`)} />
            <Problems issues={issuesAt(report.needsCode, `skills.${i}`)} kind="code" />
          </div>
        ))}
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            const effect = { op: 'damage', amount: 1, target: 'target' } as const;
            set({
              skills: [
                ...f.skills,
                { id: uniqueId(`skill-${f.skills.length + 1}`, (x) => f.skills.some((s) => s.id === x)), name: '', snagCost: 2, effect, text: describeEffect(effect, 'foe') },
              ],
            });
          }}
        >
          <Icon name="plus" size={14} /> Add skill
        </button>
      </section>
    </fieldset>
  );
}

export function FoePreview({ foe: f }: { foe: FoeDef }) {
  return (
    <div className="ws-foe-card panel">
      <div className="hero-card-top">
        <Emblem foe={f} size={64} />
        <div>
          <h3>{f.name || 'Unnamed foe'}</h3>
          <div className="muted">
            {f.family || 'Family'} · <Icon name={f.form} size={13} /> {f.form} · {f.points} pt{f.points === 1 ? '' : 's'}
          </div>
        </div>
      </div>
      {f.blurb && <p className="hero-blurb">{f.blurb}</p>}
      <div className="hero-stats">
        {(
          [
            ['hp', 'Health', f.hp],
            ['hourglass', 'Initiative', f.initiative],
            ['atk', 'Attack', f.atk],
            ['def', 'Defense', f.def],
          ] as const
        ).map(([icon, name, v]) => (
          <div key={name} className="hs">
            <Icon name={icon} size={14} />
            <b>{Number.isFinite(v) ? v : '?'}</b>
            <span>{name}</span>
          </div>
        ))}
      </div>
      <p className="small muted" style={{ margin: '8px 0 0' }}>
        Targets the {f.target} hero{(f.targets ?? 1) > 1 ? `, up to ${f.targets} per turn` : ''}.
      </p>
      {f.skills.map((s) => (
        <p key={s.id} className="small" style={{ margin: '6px 0 0' }}>
          <b>{s.name || 'Unnamed'}</b>
          {s.snagCost !== undefined ? ` (${s.snagCost}+ snags)` : ' (passive)'}: {s.text}
        </p>
      ))}
    </div>
  );
}
