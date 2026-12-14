import type { EncounterChoiceDef, EncounterDef, LootDef, RewardDef } from '../../../content/schema';
import { FOES, foe as foeDef } from '../../../content';
import { ENCOUNTER_DECKS, slugify, type Report } from '../../../content/validate';
import { Icon } from '../icons';
import { EncounterCard, LootCard } from '../EncounterCard';
import { Area, Field, Num, Problems, Segmented, Select, Text, issuesAt } from './fields';

const REWARD_FIELDS: { key: keyof RewardDef; name: string; hint: string }[] = [
  { key: 'progress', name: 'Progress', hint: 'Toward finishing the campaign' },
  { key: 'training', name: 'Training', hint: 'Points for every hero' },
  { key: 'loot', name: 'Loot', hint: 'Cards into the spoils' },
  { key: 'rareLoot', name: 'Rare loot', hint: 'Rare cards into the spoils' },
];

function RewardsEditor({ value, onChange }: { value: RewardDef | undefined; onChange: (r: RewardDef) => void }) {
  const r = value ?? {};
  return (
    <div className="ws-row wrap">
      {REWARD_FIELDS.map((f) => (
        <label key={f.key} className="ws-stat" title={f.hint}>
          <span>{f.name}</span>
          <Num
            value={r[f.key] ?? 0}
            min={0}
            max={20}
            width={56}
            onChange={(n) => {
              const next = { ...r };
              if (n) next[f.key] = n;
              else delete next[f.key];
              onChange(next);
            }}
          />
        </label>
      ))}
    </div>
  );
}

const foeLabel = (id: string) => {
  try {
    const f = foeDef(id);
    return `${f.name} (${f.points})`;
  } catch {
    return `${id} (missing)`;
  }
};

export function EncounterForm({
  card: e,
  onChange,
  report,
  readOnly,
  isNew,
}: {
  card: EncounterDef;
  onChange: (e: EncounterDef) => void;
  report: Report;
  readOnly: boolean;
  isNew: boolean;
}) {
  const set = (patch: Partial<EncounterDef>) => onChange({ ...e, ...patch });
  const err = (path: string) => issuesAt(report.errors, path);
  const bad = (path: string) => err(path).length > 0;
  const setChoice = (i: number, patch: Partial<EncounterChoiceDef>) => set({ choices: e.choices.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const foes = Object.values(FOES).sort((a, b) => a.points - b.points || a.name.localeCompare(b.name));

  return (
    <fieldset className="ws-form" disabled={readOnly}>
      <section className="ws-section">
        <h3>The card</h3>
        <div className="ws-grid">
          <Field label="Title">
            <Text value={e.title} bad={bad('title')} maxLength={40} onChange={(title) => set(isNew ? { title, id: slugify(title) } : { title })} />
          </Field>
          <Field label="Deck" hint={ENCOUNTER_DECKS.find((d) => d.id === e.deck)?.text}>
            <Select value={e.deck} options={ENCOUNTER_DECKS.map((d) => ({ id: d.id, name: d.name }))} onChange={(deck) => set({ deck })} />
          </Field>
          <Field label="Id" hint={isNew ? 'Made from the title. It can’t change after the first save.' : 'Fixed: games and stats use it.'}>
            <Text value={e.id} bad={bad('id')} maxLength={40} onChange={(id) => isNew && set({ id: slugify(id) })} />
          </Field>
          <Field label="Version">
            <Text value={e.version} bad={bad('version')} maxLength={16} onChange={(version) => set({ version })} />
          </Field>
          <Field label="Card text" wide>
            <Area value={e.story} rows={4} onChange={(story) => set({ story })} placeholder="What the party finds today." />
          </Field>
        </div>
        <Problems issues={[...err('id'), ...err('title'), ...err('version'), ...err('deck'), ...err('story')]} />
      </section>

      <section className="ws-section">
        <h3>Choices</h3>
        <p className="muted small">
          The group votes on one. A battle is worth day × party size × threat points, plus any extra foes. Choice rewards are paid after a won battle, on top of the day
          rewards.
        </p>
        {e.choices.map((c, i) => (
          <div key={i} className="ws-fallback enc-edit">
            <div className="ws-row wrap">
              <b>Choice {i + 1}</b>
              <Segmented
                value={c.battle ? 'battle' : 'none'}
                options={[
                  { id: 'battle', name: 'Battle' },
                  { id: 'none', name: 'No battle' },
                ]}
                onChange={(k) => setChoice(i, k === 'battle' ? { battle: true } : { battle: false, threat: undefined, foes: undefined })}
              />
              <span style={{ flex: 1 }} />
              <button type="button" className="btn ghost small icon" title="Remove" onClick={() => set({ choices: e.choices.filter((_, j) => j !== i) })}>
                <Icon name="x" size={14} />
              </button>
            </div>
            <Text value={c.text} placeholder="What the group chooses to do" bad={!c.text.trim()} maxLength={160} onChange={(text) => setChoice(i, { text })} />
            {c.battle && (
              <div className="ws-row wrap">
                <label className="ws-stat">
                  <Icon name="atk" size={15} />
                  <span>Threat ×</span>
                  <Num value={c.threat ?? 1} min={0} max={10} step={0.5} width={64} onChange={(threat) => setChoice(i, { threat: threat === 1 ? undefined : threat })} />
                </label>
                <span className="ws-label">Extra foes</span>
                {(c.foes ?? []).map((f, k) => (
                  <span key={k} className="chip">
                    {foeLabel(f)}
                    <button type="button" className="btn ghost small icon" title="Remove" onClick={() => setChoice(i, { foes: c.foes!.filter((_, j) => j !== k) })}>
                      <Icon name="x" size={12} />
                    </button>
                  </span>
                ))}
                {foes.length > 0 && (
                  <Select
                    value=""
                    options={[{ id: '', name: '+ Add a foe…' }, ...foes.map((f) => ({ id: f.id, name: `${f.name} (${f.points})` }))]}
                    onChange={(id) => id && setChoice(i, { foes: [...(c.foes ?? []), id] })}
                  />
                )}
              </div>
            )}
            {c.battle && (
              <Text value={c.setup ?? ''} placeholder="Anything else about the battle, applied by hand (optional)" maxLength={200} onChange={(setup) => setChoice(i, { setup: setup || undefined })} />
            )}
            <div className="ws-label">Rewards for this choice</div>
            <RewardsEditor value={c.rewards} onChange={(rewards) => setChoice(i, { rewards })} />
            <Problems issues={err(`choices.${i}`)} />
          </div>
        ))}
        {e.choices.length < 3 && (
          <button type="button" className="btn ghost small" onClick={() => set({ choices: [...e.choices, { text: '', battle: true, rewards: {} }] })}>
            <Icon name="plus" size={14} /> Add choice
          </button>
        )}
        <Problems issues={err('choices')} />
      </section>

      <section className="ws-section">
        <h3>Day rewards</h3>
        <p className="muted small">Paid whichever choice the group makes, as long as they win the battle.</p>
        <RewardsEditor value={e.rewards} onChange={(rewards) => set({ rewards })} />
        <Problems issues={err('rewards')} />
      </section>
    </fieldset>
  );
}

export function EncounterPreview({ card }: { card: EncounterDef }) {
  return (
    <div className="panel ws-enc-preview">
      <EncounterCard card={card} foeName={foeLabel} />
    </div>
  );
}

export function LootForm({ loot: l, onChange, report, readOnly, isNew }: { loot: LootDef; onChange: (l: LootDef) => void; report: Report; readOnly: boolean; isNew: boolean }) {
  const set = (patch: Partial<LootDef>) => onChange({ ...l, ...patch });
  const err = (path: string) => issuesAt(report.errors, path);
  const bad = (path: string) => err(path).length > 0;
  return (
    <fieldset className="ws-form" disabled={readOnly}>
      <section className="ws-section">
        <h3>The loot</h3>
        <div className="ws-grid">
          <Field label="Name">
            <Text value={l.name} bad={bad('name')} maxLength={32} onChange={(name) => set(isNew ? { name, id: slugify(name) } : { name })} />
          </Field>
          <Field label="Deck" hint="Rare loot has its own deck.">
            <Segmented
              value={l.rare ? 'rare' : 'common'}
              options={[
                { id: 'common', name: 'Loot' },
                { id: 'rare', name: 'Rare loot' },
              ]}
              onChange={(k) => set({ rare: k === 'rare' })}
            />
          </Field>
          <Field label="Id" hint={isNew ? 'Made from the name. It can’t change after the first save.' : 'Fixed: games and stats use it.'}>
            <Text value={l.id} bad={bad('id')} maxLength={40} onChange={(id) => isNew && set({ id: slugify(id) })} />
          </Field>
          <Field label="Version">
            <Text value={l.version} bad={bad('version')} maxLength={16} onChange={(version) => set({ version })} />
          </Field>
          <Field label="What it does" wide hint="Loot is applied by hand from this text for now.">
            <Area value={l.text} rows={3} onChange={(text) => set({ text })} placeholder="When and how it's used." />
          </Field>
        </div>
        <Problems issues={[...err('id'), ...err('name'), ...err('version'), ...err('rare'), ...err('text')]} />
      </section>
    </fieldset>
  );
}

export function LootPreview({ loot }: { loot: LootDef }) {
  return <LootCard loot={loot} />;
}
