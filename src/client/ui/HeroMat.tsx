import { hero as heroDef, loot as lootDef } from '../../content';
import { AWAKEN_COST, FALLBACK_MAX, MAX_LOOT, READY_SLOTS, STOWED_SLOTS, buffHp, defDiceAvailable, maxHp, sameDie, stat, type HeroUnit } from '../../engine';
import { useStore } from '../store';
import { Emblem, HeroDieFaces, Pips } from './bits';
import { Icon } from './icons';
import { Kw, Tip } from './Tip';
import { useView } from './view';

const STAT_LABEL = { hp: 'Health', dex: 'Dexterity', atk: 'Attack', def: 'Defense' } as const;
const STAT_KW = { hp: 'health', dex: 'dexterity', atk: 'attack', def: 'defense' } as const;
const MOD_LEN = { turn: 'this turn', round: 'this round', battle: 'this battle', adventure: 'this adventure' } as const;

export function HeroMat() {
  const v = useView();
  const h = v.viewHero;
  const act = useStore((s) => s.act);
  const set = useStore((s) => s.set);
  if (!h) return null;
  const d = heroDef(h.defId);
  const owner = v.playerOf(h.id);
  const isTurn = v.curId === h.id;
  const mine = owner?.id === v.me;
  const canAct = isTurn && v.myTurn;
  const ht = isTurn ? v.ht : null;
  const beforeRoll = !!ht && !ht.rolled;

  const pickSkill = (skillId: string) => {
    if (!canAct || !beforeRoll) return;
    const ref = { kind: 'skill' as const, skillId };
    if (ht!.selected.some((x) => sameDie(x, ref))) act({ type: 'deselect-die', unitId: h.id, die: ref });
    else act({ type: 'select-die', unitId: h.id, die: ref });
  };

  const useFallback = (skillId: string) => {
    const sk = d.fallback.find((x) => x.id === skillId);
    if (!sk) return;
    const tgt = 'target' in sk.effect ? sk.effect.target : null;
    if (tgt === 'any-foe' || tgt === 'any-hero') {
      const needsPick = tgt === 'any-hero' || !ht?.targetId;
      if (needsPick) return set({ pending: { kind: 'fallback', skillId, target: tgt } });
    }
    act({ type: 'fallback', unitId: h.id, skillId });
  };

  const playLocked = (index: number) => {
    const lf = h.locked?.[index];
    if (!lf) return;
    const tgt = 'target' in lf.effect ? lf.effect.target : null;
    if (lf.effect.op !== 'revive' && (tgt === 'any-hero' || (tgt === 'any-foe' && !ht?.targetId))) return set({ pending: { kind: 'locked', index, target: tgt } });
    act({ type: 'use-locked', unitId: h.id, index });
  };

  const cols = Math.max(...d.skills.map((s) => s.col)) + 1;
  const rows = Math.max(...d.skills.map((s) => s.row)) + 1;

  return (
    <section className={`hero-mat panel ${isTurn ? 'is-turn' : ''}`} style={{ ['--hc' as string]: h.color }}>
      <header className="mat-head">
        <Emblem heroId={h.defId} size={46} dim={h.ko} />
        <div className="mat-name">
          <h3>
            {h.name} <span className="muted mat-title">{d.title}</span>
          </h3>
          <div className="mat-sub">
            <span>
              <Icon name={h.form} size={13} /> <Kw k={h.form} />
            </span>
            <span className="sep">·</span>
            <Tip content={<><b>Initiative die</b>Rolled for turn order at the start of each battle.<br />Co-op complexity {d.complexity.coop}/4 · solo complexity {d.complexity.solo}/4</>}>
              <span>
                Initiative <span className="mono">{d.initiative.join(' ')}</span>
              </span>
            </Tip>
            <span className="sep">·</span>
            {owner ? (
              <span>
                <span className="dot" style={{ background: owner.color }} /> {owner.name}
                {mine && ' (you)'}
              </span>
            ) : (
              <span className="muted">unseated</span>
            )}
            {h.ko && <span className="chip ko-chip">Knocked out</span>}
          </div>
        </div>
        <div className="mat-switch">
          {v.game.party.map((id) => {
            const u = v.game.units[id] as HeroUnit;
            return (
              <button key={id} className={`btn small ${id === h.id ? 'on' : ''}`} onClick={() => set({ viewHeroId: id })} title={`View ${u.name}`}>
                <Emblem heroId={u.defId} size={18} dim={u.ko} />
              </button>
            );
          })}
        </div>
      </header>

      <div className="mat-body">
        <div className="mat-left">
          <div className="stats">
            {(['hp', 'dex', 'atk', 'def'] as const).map((k) => {
              const start = d.stats[k];
              const trained = h.trained[k];
              const val = stat(h, k);
              const mod = (h.mods ?? []).filter((m) => m.stat === k).reduce((a, m) => a + m.amount, 0);
              let big: string = String(val);
              let sub = trained ? `${start} + ${trained} trained` : `base ${start}`;
              if (k === 'hp') big = `${h.hp}/${maxHp(h)}`;
              if (k === 'dex' && isTurn && ht) sub = `${v.dexLeft} left this turn`;
              if (k === 'def') sub = `${defDiceAvailable(h)} rollable now`;
              return (
                <div key={k} className={`stat stat-${k}`}>
                  <Icon name={k} size={16} />
                  <div>
                    <div className="stat-val mono">
                      {big}
                      {mod !== 0 && (
                        <Tip content={<><b>Changed by skills</b>{(h.mods ?? []).filter((m) => m.stat === k).map((m) => `${m.label}: ${m.amount > 0 ? '+' : ''}${m.amount} ${MOD_LEN[m.duration]}`).join(' · ')}</>}>
                          <span className={`mod-badge ${mod < 0 ? 'down' : ''}`}>{mod > 0 ? '+' : ''}{mod}</span>
                        </Tip>
                      )}
                      {k === 'hp' && buffHp(h) > 0 && (
                        <Tip content={<><b>Buff HP</b>{buffHp(h)} temporary HP. Damage takes it after your Ready Defense dice and before Health. Lost at the end of battle.</>}>
                          <span className="buff-badge">+{buffHp(h)}</span>
                        </Tip>
                      )}
                    </div>
                    <div className="stat-lbl">
                      <Kw k={STAT_KW[k]}>{STAT_LABEL[k]}</Kw>
                    </div>
                    <div className="stat-sub">{sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="slots-block">
            <div className="slots-label">
              <Kw k="ready">Ready</Kw>
            </div>
            <div className="slots">
              {Array.from({ length: READY_SLOTS }, (_, i) => {
                const chip = h.ready[i];
                return (
                  <Tip key={i} content={chip ? <><b>{chip.label ?? 'Defense die'}</b>Blocks {chip.value} damage. {chip.source === 'def-die' ? 'Takes up one of your Defense dice while it sits here.' : ''}</> : 'Empty Ready slot'}>
                    <span className={`slot ${chip ? `full src-${chip.source}` : ''}`}>
                      {chip && (
                        <>
                          <Icon name="def" size={13} stroke={2.2} />
                          <b className="mono">{chip.value}</b>
                          {mine && canAct && (
                            <button className="slot-x" onClick={() => act({ type: 'drop-armor', unitId: h.id, slot: 'ready', index: i })} aria-label="Drop">
                              <Icon name="x" size={10} stroke={3} />
                            </button>
                          )}
                        </>
                      )}
                    </span>
                  </Tip>
                );
              })}
              <span className="slots-gap" />
              {Array.from({ length: STOWED_SLOTS }, (_, i) => (
                <Tip key={`s${i}`} content={<><b>Stowed slot</b>Dice here carry over between battles (later milestone).</>}>
                  <span className="slot stowed">{h.stowed[i] && <b className="mono">{h.stowed[i].value}</b>}</span>
                </Tip>
              ))}
            </div>
            <div className="slots-label right">
              <Kw k="stowed">Stowed</Kw>
            </div>
          </div>

          {(!!h.regen?.length || !!h.locked?.length) && (
            <div className="mat-extras">
              {h.regen?.map((r, i) => (
                <Tip key={`r${i}`} content={<><b>{r.label}</b>Heals {r.amount} at the start of each of {h.name}'s turns{r.turns ? `, ${r.turns} more turn${r.turns === 1 ? '' : 's'}` : ' this battle'}.</>}>
                  <span className="effect-chip up">
                    <Icon name="lucide:sprout" size={12} /> +{r.amount}/turn{r.turns ? ` · ${r.turns}` : ''}
                  </span>
                </Tip>
              ))}
              {!!h.locked?.length && (
                <span className="locked-label">
                  <Icon name="lock" size={11} /> Locked
                </span>
              )}
              {h.locked?.map((lf, i) => {
                const auto = lf.effect.op === 'revive';
                return (
                  <Tip key={`l${i}`} content={<><b>{lf.label}</b>{lf.text}{auto ? ` Fires by itself if ${h.name} would be knocked out.` : ' Use it on any of your turns this battle.'}</>}>
                    <span className="locked-face">
                      <Icon name={lf.icon} size={14} /> <b>{lf.label}</b>
                      {mine && canAct && (
                        <button className="btn small" onClick={() => playLocked(i)}>
                          Use
                        </button>
                      )}
                    </span>
                  </Tip>
                );
              })}
            </div>
          )}

          <div className="fallback">
            <div className="fb-head">
              <span>
                <Kw k="fallback">Fallback</Kw>
              </span>
              <Pips n={h.snags} max={FALLBACK_MAX} cls="snag-pips" />
              <span className="mono muted">
                {h.snags}/{FALLBACK_MAX}
              </span>
            </div>
            <div className="fb-skills">
              {d.fallback.map((sk) => (
                <Tip key={sk.id} content={<><b>{sk.name} · {sk.cost} snags</b>{sk.text}</>}>
                  <button className="btn small fb-btn" disabled={!canAct || ht?.fallbackUsed || h.snags < sk.cost} onClick={() => useFallback(sk.id)}>
                    <span className="fb-cost mono">{sk.cost}</span> {sk.name}
                  </button>
                </Tip>
              ))}
              <Tip
                content={
                  h.innateUp ? (
                    <>
                      <b>Innate · {d.innate.upgradedName}</b>
                      {d.innate.upgradedText}
                    </>
                  ) : (
                    <>
                      <b>Innate · {d.innate.name}</b>
                      {d.innate.text}
                      <br />
                      <br />
                      <b>Awaken → {d.innate.upgradedName}</b>
                      Spend a full meter ({AWAKEN_COST} snags) to upgrade it for the rest of the adventure: {d.innate.upgradedText}
                    </>
                  )
                }
              >
                <button className={`btn small fb-btn awaken ${h.innateUp ? 'done' : ''}`} disabled={h.innateUp || !canAct || ht?.fallbackUsed || h.snags < AWAKEN_COST} onClick={() => act({ type: 'fallback', unitId: h.id, skillId: 'awaken' })}>
                  <Icon name="star" size={13} /> {h.innateUp ? 'Awakened' : 'Awaken'}
                </button>
              </Tip>
            </div>
            <div className="innate">
              <Icon name="kindle" size={13} />
              <b>{h.innateUp ? d.innate.upgradedName : d.innate.name}:</b> {h.innateUp ? d.innate.upgradedText : d.innate.text}
            </div>
          </div>
        </div>

        <div className="mat-right">
          <div className="tree-head">
            <span className="panel-title" style={{ padding: 0 }}>
              Skills
            </span>
            <span className="branches">
              {d.branches.map((br) => (
                <span key={br.id} className="branch">
                  <span className="dot" style={{ background: br.color }} />
                  {br.name}
                </span>
              ))}
            </span>
          </div>
          <div className="tree" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, auto)` }}>
            {d.skills.map((sk) => {
              const st = h.skills[sk.id];
              const learned = st?.learned;
              const trainable = !learned && (sk.requires.length === 0 || sk.requires.some((r) => h.skills[r]?.learned));
              const selected = !!ht?.selected.some((x) => x.kind === 'skill' && x.skillId === sk.id);
              const br = d.branches.find((b) => b.id === sk.branch);
              const counter = sk.counter ? st?.counter : undefined;
              const clickable = learned && !st.spent && canAct && beforeRoll && !sk.counter;
              return (
                <Tip
                  key={sk.id}
                  as="div"
                  className={`node ${learned ? 'learned' : trainable ? 'trainable' : 'locked'} ${st?.spent ? 'spent' : ''} ${selected ? 'selected' : ''} ${clickable ? 'clickable' : ''}`}
                  content={
                    <>
                      <b>{sk.name}</b>
                      {learned ? (st.spent ? 'Spent this battle.' : clickable ? 'Click to add it to this roll.' : 'Learned.') : trainable ? 'Trainable with a training point (adventure mode, later milestone).' : `Requires ${sk.requires.map((r) => d.skills.find((x) => x.id === r)?.name).join(' or ')}.`}
                      {sk.counter ? (
                        <div style={{ marginTop: 6 }}>
                          Counter die ({sk.counter.code}), starts at {sk.counter.start}. Use − and + to move it.
                          {sk.die.faces.map((f, i) =>
                            f.kind === 'skill' ? (
                              <div key={i}>
                                At {i + 1}: {f.text}
                              </div>
                            ) : null,
                          )}
                        </div>
                      ) : (
                        <div style={{ marginTop: 6 }}>
                          <HeroDieFaces die={sk.die} color={h.color} size={18} />
                        </div>
                      )}
                    </>
                  }
                >
                  <div style={{ gridColumn: sk.col + 1, gridRow: sk.row + 1, ['--bc' as string]: br?.color }} className="node-inner" onClick={() => clickable && pickSkill(sk.id)}>
                    {sk.requires.length > 0 && <span className="node-link" />}
                    <span className="node-die">
                      <Icon name={(sk.die.faces.find((f) => f.kind === 'skill') as { icon?: string } | undefined)?.icon ?? 'dice'} size={16} stroke={2} />
                    </span>
                    <span className="node-name">{sk.name}</span>
                    {counter !== undefined && (
                      <span className="node-counter" onClick={(e) => e.stopPropagation()}>
                        <button disabled={!mine || counter <= 1} onClick={() => act({ type: 'counter', unitId: h.id, skillId: sk.id, delta: -1 })} aria-label={`Lower ${sk.name}`}>
                          −
                        </button>
                        <b className="mono">{counter}</b>
                        <button disabled={!mine || counter >= 6} onClick={() => act({ type: 'counter', unitId: h.id, skillId: sk.id, delta: 1 })} aria-label={`Raise ${sk.name}`}>
                          +
                        </button>
                      </span>
                    )}
                    {sk.counter && counter === undefined && learned && <span className="node-tag">counter</span>}
                    {st?.spent && <span className="node-tag">spent</span>}
                    {selected && <span className="node-tag sel">to roll</span>}
                  </div>
                </Tip>
              );
            })}
          </div>
          <div className="loot-row">
            {Array.from({ length: MAX_LOOT }, (_, i) => {
              const id = h.loot[i];
              if (!id)
                return (
                  <span key={i} className="loot-slot">
                    Loot
                  </span>
                );
              const l = lootDef(id);
              return (
                <Tip
                  key={i}
                  content={
                    <>
                      <b>
                        {l.name}
                        {l.rare ? ' (rare)' : ''}
                      </b>
                      {l.text}
                      {mine && <em> Apply it by hand, then discard it here.</em>}
                    </>
                  }
                >
                  <span className={`loot-slot full ${l.rare ? 'rare' : ''}`}>
                    <span className="loot-name">{l.name}</span>
                    {mine && (
                      <button className="loot-x" title={`Discard ${l.name}`} onClick={() => act({ type: 'discard-loot', unitId: h.id, index: i })}>
                        <Icon name="x" size={11} />
                      </button>
                    )}
                  </span>
                </Tip>
              );
            })}
            {h.training > 0 && (
              <Tip content={<><b>Training points</b>Unspent. Spending them on stats and skills comes with training.</>}>
                <span className="chip tiny training-chip">+{h.training} training</span>
              </Tip>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
