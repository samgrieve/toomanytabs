import { useState } from 'react';
import { encounter as encounterDef, foe as foeDef, loot as lootDef } from '../../content';
import {
  ATTACK_DIE,
  INITIATIVE_DIE,
  MAX_LOOT,
  battleThreat,
  maxHp,
  scoutStacks,
  seatOf,
  voters,
  type Adventure,
  type GameState,
  type HeroUnit,
  type StackKey,
} from '../../engine';
import { useStore } from '../store';
import { EncounterCard, LootCard, rewardText } from './EncounterCard';
import { Die, Emblem } from './bits';
import { Icon } from './icons';
import { useView } from './view';

const STACK_NAMES: Record<StackKey, string> = { '1': '1-point foes', '5': '5-point foes', '20': '20-point foes' };

/** Short line for the top bar and action bar: what the party is doing today. */
export function dayPrompt(g: GameState): { main: string; sub: string } | null {
  const a = g.adventure;
  if (!a || a.step === 'battle' || g.result) return null;
  if (a.step === 'encounter') {
    const left = voters(g).filter((p) => a.votes[p] === undefined).length;
    return { main: `Day ${g.day}: choose together`, sub: left ? `Waiting for ${left} vote${left === 1 ? '' : 's'}. A tie is settled at random.` : '' };
  }
  if (a.step === 'camp' && !a.rewards && g.party.some((id) => !a.camp[id]?.done))
    return { main: 'Make camp after a defeat', sub: 'No rewards today. Knocked-out heroes can only fully heal.' };
  if (a.step === 'lockpick') return { main: 'Lockpicking', sub: 'Each hero may try a lock. (The lockpicking rules come later.)' };
  const left = g.party.filter((id) => !a.camp[id]?.done).length;
  return {
    main: 'Make camp',
    sub: left ? `Each hero fully heals, searches for loot or scouts. ${left} still to choose.` : `Everyone is ready for day ${g.day + 1}.`,
  };
}

export function campDone(g: GameState): boolean {
  const a = g.adventure;
  return !!a && a.step === 'camp' && g.party.every((id) => a.camp[id]?.done);
}

/** Replaces the board between battles: the encounter card, lockpicking and camp. */
export function DayPanel() {
  const v = useView();
  const a = v.game.adventure!;
  return (
    <div className="day-panel">
      {a.step === 'encounter' ? <Vote /> : <Today />}
      {a.step === 'lockpick' && <Lockpick />}
      {a.step === 'camp' && <Camp />}
    </div>
  );
}

function Vote() {
  const v = useView();
  const act = useStore((s) => s.act);
  const g = v.game;
  const a = g.adventure!;
  const card = encounterDef(a.card);
  const players = v.room?.players ?? [];
  const seated = voters(g).includes(v.me);
  return (
    <section className="panel day-section">
      <div className="panel-title">
        <Icon name="flag" size={15} /> Day {g.day} of {g.maxDays}
        <span className="count">vote on a choice</span>
      </div>
      <EncounterCard
        card={card}
        foeName={(id) => foeDef(id).name}
        battleThreat={(i) => battleThreat(g, card.choices[i])}
        renderChoice={(i) => {
          const who = Object.entries(a.votes).filter(([, c]) => c === i);
          const mine = a.votes[v.me] === i;
          return (
            <div className="enc-vote">
              {who.map(([pid]) => {
                const p = players.find((x) => x.id === pid);
                return (
                  <span key={pid} className="avatar small" style={{ background: p?.color ?? 'var(--faint)' }} title={p?.name}>
                    {(p?.name ?? '?').slice(0, 1).toUpperCase()}
                  </span>
                );
              })}
              <span style={{ flex: 1 }} />
              {seated && (
                <button className={`btn small ${mine ? 'on' : 'primary'}`} disabled={mine} onClick={() => act({ type: 'vote', choice: i })}>
                  {mine ? (
                    <>
                      <Icon name="check" size={14} /> Your vote
                    </>
                  ) : (
                    'Vote'
                  )}
                </button>
              )}
            </div>
          );
        }}
      />
      <p className="muted small day-note">
        Each player gets one vote. The last vote locks the choice in and starts the day, so it can’t be undone. A tie is settled at random.
      </p>
    </section>
  );
}

/** The card the group chose, what it paid, and the spoils waiting to be taken. */
function Today() {
  const v = useView();
  const act = useStore((s) => s.act);
  const g = v.game;
  const a = g.adventure!;
  const card = encounterDef(a.card);
  const choice = a.choice != null ? card.choices[a.choice] : null;
  const mine = v.myHeroes.map((id) => g.units[id] as HeroUnit);
  return (
    <section className="panel day-section">
      <div className="panel-title">
        <Icon name="flag" size={15} /> Day {g.day} of {g.maxDays} · {card.title}
      </div>
      {choice && (
        <p className="day-chosen">
          <b>The group chose:</b> {choice.text}
          {a.tied && <span className="muted"> (a tie, settled at random)</span>}
        </p>
      )}
      {a.rewards && <Rewards a={a} />}
      {a.spoils.length > 0 && (
        <>
          <div className="ws-label">Spoils: take them before the next day starts, or they’re discarded</div>
          <div className="loot-grid">
            {a.spoils.map((id, i) => (
              <LootCard
                key={`${id}-${i}`}
                loot={lootDef(id)}
                actions={mine.map((h) => (
                  <button
                    key={h.id}
                    className="btn small"
                    disabled={h.loot.length >= MAX_LOOT}
                    title={h.loot.length >= MAX_LOOT ? `${h.name} carries ${MAX_LOOT} loot already. Discard one from the hero mat first.` : undefined}
                    onClick={() => act({ type: 'take-spoils', unitId: h.id, index: i })}
                  >
                    <Icon name="plus" size={13} /> {mine.length > 1 ? h.name : 'Take'}
                  </button>
                ))}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Rewards({ a }: { a: Adventure }) {
  const r = a.rewards!;
  const text = rewardText({ progress: r.progress, training: r.training });
  return (
    <p className="day-rewards">
      <Icon name="star" size={14} /> <b>Rewards:</b> {text || 'no progress or training'}
      {r.loot.length > 0 && ` · ${r.loot.length} loot into the spoils`} · progress {a.progress} of {a.progressGoal}
    </p>
  );
}

function HeroHead({ h, children }: { h: HeroUnit; children?: React.ReactNode }) {
  const v = useView();
  const p = v.playerOf(h.id);
  return (
    <div className="camp-head">
      <Emblem heroId={h.defId} size={30} dim={h.ko} />
      <div>
        <b>{h.name}</b>
        <div className="muted small">
          {p?.name ?? '…'} · {h.ko ? 'knocked out' : `${h.hp}/${maxHp(h)} health`} · {h.loot.length}/{MAX_LOOT} loot
        </div>
      </div>
      <span style={{ flex: 1 }} />
      {children}
    </div>
  );
}

function Lockpick() {
  const v = useView();
  const act = useStore((s) => s.act);
  const g = v.game;
  const a = g.adventure!;
  return (
    <section className="panel day-section">
      <div className="panel-title">
        <Icon name="lock" size={15} /> Lockpicking
      </div>
      <p className="muted small day-note">Each hero may try to pick a lock here. The lockpicking rules aren’t decided yet, so for now each hero just moves on.</p>
      {g.party.map((id) => {
        const h = g.units[id] as HeroUnit;
        const mine = seatOf(g, id) === v.me;
        return (
          <div key={id} className="camp-hero">
            <HeroHead h={h}>
              {a.lockpick[id] ? (
                <span className="chip tiny">Done</span>
              ) : mine ? (
                <button className="btn small primary" onClick={() => act({ type: 'lockpick-done', unitId: id })}>
                  Continue to camp
                </button>
              ) : (
                <span className="muted small">Waiting…</span>
              )}
            </HeroHead>
          </div>
        );
      })}
    </section>
  );
}

function Camp() {
  const v = useView();
  const act = useStore((s) => s.act);
  const g = v.game;
  const done = campDone(g);
  return (
    <section className="panel day-section">
      <div className="panel-title">
        <Icon name="leaf" size={15} /> Camp
      </div>
      <p className="muted small day-note">Each hero does one thing: fully heal (this also revives a knocked-out hero), search for loot, or scout the foe stacks.</p>
      {g.party.map((id) => (
        <CampHero key={id} h={g.units[id] as HeroUnit} />
      ))}
      <div className="day-foot">
        <button className="btn primary" disabled={!done} onClick={() => act({ type: 'next-day' })}>
          <Icon name="flag" size={15} /> {g.day >= g.maxDays ? 'End the adventure' : `Start day ${g.day + 1}`}
        </button>
      </div>
    </section>
  );
}

function CampHero({ h }: { h: HeroUnit }) {
  const v = useView();
  const act = useStore((s) => s.act);
  const g = v.game;
  const c = g.adventure!.camp[h.id];
  const mine = seatOf(g, h.id) === v.me;
  const [searching, setSearching] = useState(false);
  if (!c) return null;

  let body: React.ReactNode = null;
  if (!c.pick) {
    if (!mine) body = <p className="muted small">Choosing…</p>;
    else if (searching)
      body = (
        <div className="camp-row">
          <span className="small">Give up which loot card?</span>
          {h.loot.map((id, i) => (
            <button key={`${id}-${i}`} className="btn small" onClick={() => act({ type: 'camp-search', unitId: h.id, discard: i })}>
              {lootDef(id).name}
            </button>
          ))}
          <button className="btn small ghost" onClick={() => setSearching(false)}>
            Cancel
          </button>
        </div>
      );
    else
      body = (
        <div className="camp-row">
          <button className="btn small" onClick={() => act({ type: 'camp-heal', unitId: h.id })}>
            <Icon name="heart" size={14} /> Fully heal
          </button>
          <button
            className="btn small"
            disabled={h.ko || !h.loot.length}
            title={h.ko ? 'A knocked-out hero can only heal.' : !h.loot.length ? 'Searching means giving up a loot card, and this hero has none.' : undefined}
            onClick={() => setSearching(true)}
          >
            <Icon name="lantern" size={14} /> Search for loot
          </button>
          <button className="btn small" disabled={h.ko} title={h.ko ? 'A knocked-out hero can only heal.' : undefined} onClick={() => act({ type: 'camp-scout', unitId: h.id })}>
            <Icon name="eye" size={14} /> Scout
          </button>
        </div>
      );
  } else if (c.pick === 'heal') body = <p className="small">Fully healed.</p>;
  else if (c.pick === 'search' && c.search) {
    const snags = c.search.faces.filter((f) => f.kind === 'snag').length;
    body = (
      <>
        <div className="camp-row">
          <span className="small">
            Gave up {lootDef(c.search.discarded).name}. Rolled {snags} snag{snags === 1 ? '' : 's'}:
          </span>
          {c.search.faces.map((f, i) => (
            <Die key={i} die={ATTACK_DIE} face={f} size={30} color={h.color} />
          ))}
        </div>
        {!c.done ? (
          <div className="loot-grid">
            {c.search.drawn.map((id, i) => (
              <LootCard
                key={`${id}-${i}`}
                loot={lootDef(id)}
                actions={
                  mine ? (
                    <button className="btn small primary" onClick={() => act({ type: 'search-keep', unitId: h.id, index: i })}>
                      Keep this one
                    </button>
                  ) : undefined
                }
              />
            ))}
          </div>
        ) : (
          <p className="small">{c.search.drawn.length ? `Kept ${lootDef(h.loot[h.loot.length - 1]).name}.` : 'Found nothing.'}</p>
        )}
      </>
    );
  } else if (c.pick === 'scout' && c.scout) {
    const sc = c.scout;
    body = (
      <>
        <div className="camp-row">
          <span className="small">Rolled</span>
          <Die die={INITIATIVE_DIE} face={{ kind: 'ini', value: sc.roll }} size={30} color={h.color} />
          {!sc.stack &&
            (mine ? (
              scoutStacks(sc.roll).map((k) => (
                <button key={k} className="btn small" onClick={() => act({ type: 'scout-look', unitId: h.id, stack: k })}>
                  Look at the {STACK_NAMES[k]} ({g.stacks[k].length})
                </button>
              ))
            ) : (
              <span className="muted small">Choosing a stack…</span>
            ))}
        </div>
        {sc.stack &&
          (sc.seen ? (
            <div className="camp-row">
              <Emblem foeId={sc.seen} size={30} />
              <span className="small">
                Top of the {STACK_NAMES[sc.stack]}: <b>{foeDef(sc.seen).name}</b>
              </span>
              {!c.done && mine && (
                <>
                  <button className="btn small" onClick={() => act({ type: 'scout-place', unitId: h.id, bottom: false })}>
                    Leave it on top
                  </button>
                  <button className="btn small" onClick={() => act({ type: 'scout-place', unitId: h.id, bottom: true })}>
                    Put it on the bottom
                  </button>
                </>
              )}
              {c.done && <span className="muted small">{g.stacks[sc.stack][0] === sc.seen ? 'Left on top.' : 'Put on the bottom.'}</span>}
            </div>
          ) : (
            <p className="small">The {STACK_NAMES[sc.stack]} are empty.</p>
          ))}
      </>
    );
  }

  return (
    <div className={`camp-hero ${c.done ? 'done' : ''}`}>
      <HeroHead h={h}>{c.done && <span className="chip tiny">Done</span>}</HeroHead>
      {body}
    </div>
  );
}
