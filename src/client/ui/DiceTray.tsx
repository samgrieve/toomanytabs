import { AnimatePresence, motion } from 'motion/react';
import { die as dieDef, hero as heroDef } from '../../content';
import { ATTACK_DIE, DEFENSE_DIE, READY_SLOTS, faceValue, rollableDice, sameDie, type DieRef, type HeroUnit, type RolledDie } from '../../engine';
import type { Face } from '../../content/schema';
import { useStore } from '../store';
import { Die, DieFace, faceText } from './bits';
import { Icon } from './icons';
import { Kw, Tip } from './Tip';
import { useView } from './view';

function refLabel(h: HeroUnit, ref: DieRef) {
  if (ref.kind === 'atk') return 'Attack';
  if (ref.kind === 'def') return 'Defense';
  return heroDef(h.defId).skills.find((s) => s.id === ref.skillId)?.name ?? 'Skill';
}

function refDie(h: HeroUnit, ref: DieRef) {
  if (ref.kind === 'atk') return ATTACK_DIE;
  if (ref.kind === 'def') return DEFENSE_DIE;
  return heroDef(h.defId).skills.find((s) => s.id === ref.skillId)!.die;
}

const STATUS_LABEL: Record<RolledDie['status'], string> = {
  pending: '',
  used: 'used',
  banked: 'banked',
  slotted: 'slotted',
  kept: 'kept',
  wasted: '—',
};

export function DiceTray() {
  const v = useView();
  const { curHero, ht, ft, curFoe, game, myTurn } = v;

  let body;
  if (curHero && ht) body = <HeroDice h={curHero} />;
  else if (curFoe && ft) body = <FoeDice />;
  else if (game.battle?.phase === 'deploy') body = <Idle text="Place your heroes, then begin the battle. Initiative is rolled when it begins." />;
  else if (game.battle?.roundEndPending) body = <Idle text="End of round…" />;
  else if (curFoe) body = <Idle text={`${curFoe.name} is sizing you up…`} />;
  else body = <Idle text="—" />;

  return (
    <section className={`dice-tray panel ${myTurn ? 'mine' : ''}`}>
      <div className="panel-title">
        <Icon name="dice" size={15} /> Dice tray
        {curHero && ht && (
          <span className="count">
            <Kw k="dexterity">Dexterity</Kw> {v.dexLeft}
          </span>
        )}
      </div>
      {body}
    </section>
  );
}

function Idle({ text }: { text: string }) {
  return <div className="tray-idle muted">{text}</div>;
}

function HeroDice({ h }: { h: HeroUnit }) {
  const v = useView();
  const act = useStore((s) => s.act);
  const set = useStore((s) => s.set);
  const ht = v.ht!;
  const mine = v.myTurn;
  const owner = v.playerOf(h.id);

  if (!ht.rolled) {
    const pool = rollableDice(h);
    const groups: { title: string; items: DieRef[] }[] = [
      { title: 'Attack', items: pool.filter((d) => d.kind === 'atk') },
      { title: 'Defense', items: pool.filter((d) => d.kind === 'def') },
      { title: 'Skills', items: pool.filter((d) => d.kind === 'skill') },
    ];
    const toggle = (ref: DieRef) => {
      if (!mine) return;
      if (ht.selected.some((x) => sameDie(x, ref))) act({ type: 'deselect-die', unitId: h.id, die: ref });
      else act({ type: 'select-die', unitId: h.id, die: ref });
    };
    return (
      <div className="tray-pick">
        {!mine && <div className="tray-watch muted">{owner?.name ?? 'Someone'} is choosing dice…</div>}
        <div className="pool">
          {groups.map((g) =>
            g.items.length ? (
              <div key={g.title} className="pool-group">
                <span className="pool-title">{g.title}</span>
                <div className="pool-dice">
                  {g.items.map((ref) => {
                    const sel = ht.selected.some((x) => sameDie(x, ref));
                    const die = refDie(h, ref);
                    const preview: Face = ref.kind === 'atk' ? { kind: 'atk', value: 1 } : ref.kind === 'def' ? { kind: 'def', value: 1 } : (die.faces.find((f) => f.kind === 'skill') ?? die.faces[0]);
                    const disabled = !mine || (!sel && v.dexLeft <= 0);
                    return (
                      <Tip key={JSON.stringify(ref)} content={<><b>{refLabel(h, ref)} die</b>{die.faces.map((f) => faceText(f)).join(' · ')}</>}>
                        <motion.button
                          layout
                          className={`pool-die ${sel ? 'sel' : ''}`}
                          disabled={disabled}
                          onClick={() => toggle(ref)}
                          whileHover={disabled ? undefined : { y: -3 }}
                        >
                          <DieFace face={preview} color={h.color} size={38} kind={die.kind} />
                          <span className="pool-name">{refLabel(h, ref)}</span>
                        </motion.button>
                      </Tip>
                    );
                  })}
                </div>
              </div>
            ) : null,
          )}
        </div>
        <div className="tray-foot">
          <span className="muted">
            {ht.selected.length} picked · each die costs 1 <Kw k="dexterity">Dexterity</Kw>
          </span>
          {mine && (
            <button className="btn primary" disabled={!ht.selected.length} onClick={() => act({ type: 'roll', unitId: h.id })}>
              <Icon name="dice" /> Roll {ht.selected.length || ''} <span className="kbd">Space</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const rolled = ht.rolled;
  const atkPending = rolled.filter((r) => r.face.kind === 'atk' && r.status === 'pending');
  const atkTotal = atkPending.reduce((a, r) => a + faceValue(r.face), 0);
  const target = ht.targetId ? game().units[ht.targetId] : null;
  function game() {
    return v.game;
  }

  const use = (i: number, r: RolledDie) => {
    if (r.face.kind !== 'skill') return act({ type: 'use-face', unitId: h.id, rolledIndex: i });
    const e = r.face.effect;
    // Revives pick among knocked-out heroes on the table, and L faces just go to the Locked area.
    if (e.op === 'revive' || r.face.code === 'L') return act({ type: 'use-face', unitId: h.id, rolledIndex: i });
    const tgt = 'target' in e ? e.target : null;
    if (tgt === 'any-hero') return set({ pending: { kind: 'face', rolledIndex: i, target: 'any-hero' } });
    if (tgt === 'any-foe' && !ht.targetId) return set({ pending: { kind: 'face', rolledIndex: i, target: 'any-foe' } });
    act({ type: 'use-face', unitId: h.id, rolledIndex: i });
  };

  const node = (r: RolledDie) => (r.ref.kind === 'skill' ? heroDef(h.defId).skills.find((s) => s.id === (r.ref as { skillId: string }).skillId) : undefined);
  const canReroll = (r: RolledDie) =>
    r.ref.kind === 'skill' &&
    (r.status === 'pending' || (r.status === 'wasted' && r.face.kind === 'blank')) &&
    !!ht.rerolls?.some((p) => p.left > 0 && p.skills.includes((r.ref as { skillId: string }).skillId));
  const rerollsLeft = (ht.rerolls ?? []).reduce((a, p) => a + p.left, 0);

  return (
    <div className="tray-rolled">
      <div className="rolled-dice">
        <AnimatePresence>
          {rolled.map((r, i) => {
            const die = dieDef(r.dieId);
            const done = r.status !== 'pending';
            const must = !!node(r)?.mandatory;
            return (
              <motion.div key={`${ht.rollId}-${i}`} className={`rolled ${done ? 'done' : ''} st-${r.status}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                {(r.mult ?? 1) > 1 && (
                  <Tip content={<><b>Multiplied</b>This die's amounts are multiplied by {r.mult}.</>}>
                    <span className="mult-badge">×{r.mult}</span>
                  </Tip>
                )}
                <Tip content={<><b>{refLabel(h, r.ref)}</b>{faceText(r.face)}{must ? ' Must be used: it applies itself at the end of your turn.' : ''}</>}>
                  <Die die={die} face={r.face} rollKey={`${ht.rollId}-${r.faceIndex}`} color={h.color} size={50} delay={i * 70} />
                </Tip>
                <span className="rolled-name">{refLabel(h, r.ref)}</span>
                {mine && canReroll(r) && (
                  <button className="btn small ghost" title="Re-roll this die" onClick={() => act({ type: 'reroll', unitId: h.id, rolledIndex: i })}>
                    ↻ Re-roll
                  </button>
                )}
                {done ? (
                  <span className={`rolled-status s-${r.status}`}>{r.status === 'slotted' && r.face.kind === 'skill' ? 'locked' : STATUS_LABEL[r.status]}</span>
                ) : mine ? (
                  <span className="rolled-acts">
                    {r.face.kind === 'def' && (
                      <button className="btn small" disabled={h.ready.length >= READY_SLOTS} onClick={() => act({ type: 'slot-armor', unitId: h.id, rolledIndex: i })}>
                        Slot
                      </button>
                    )}
                    {r.face.kind === 'skill' && (
                      <>
                        <button className="btn small primary" onClick={() => use(i, r)}>
                          Use
                        </button>
                        {must ? (
                          <span className="must-use">must use</span>
                        ) : (
                          <button className="btn small ghost" onClick={() => act({ type: 'keep-face', unitId: h.id, rolledIndex: i })} title="Don't use it; the die stays fresh">
                            Keep
                          </button>
                        )}
                      </>
                    )}
                    {r.face.kind === 'snag' && r.ref.kind === 'skill' && (
                      <Tip content={<><b>Bank this snag?</b>Banking a snag from a skill die spends the die for this battle. Leave it and the die stays fresh.</>}>
                        <button className="btn small" onClick={() => act({ type: 'use-face', unitId: h.id, rolledIndex: i })}>
                          Bank
                        </button>
                      </Tip>
                    )}
                    {r.face.kind === 'atk' && <span className="rolled-status s-atk">strike</span>}
                  </span>
                ) : (
                  <span className="rolled-status">…</span>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <div className="tray-foot">
        {atkTotal > 0 && !ht.struck ? (
          mine ? (
            <button className="btn primary" disabled={!target} onClick={() => act({ type: 'strike', unitId: h.id })}>
              <Icon name="atk" /> {target ? `Strike ${target.name} for ${atkTotal}` : `Choose a target to strike for ${atkTotal}`}
            </button>
          ) : (
            <span className="muted">{atkTotal} damage ready to strike</span>
          )
        ) : (
          <span className="muted">{ht.struck ? 'Strike landed.' : 'No attack damage rolled.'}</span>
        )}
        {rerollsLeft > 0 && <span className="muted">↻ {rerollsLeft} re-roll{rerollsLeft === 1 ? '' : 's'} left</span>}
        {mine && rolled.some((r) => r.face.kind === 'def' && r.status === 'pending') && (
          <button
            className="btn"
            onClick={() => {
              const free = READY_SLOTS - h.ready.length;
              rolled
                .map((r, i) => ({ r, i }))
                .filter(({ r }) => r.face.kind === 'def' && r.status === 'pending')
                .slice(0, free)
                .forEach(({ i }) => act({ type: 'slot-armor', unitId: h.id, rolledIndex: i }));
            }}
          >
            <Icon name="def" /> Slot all Defense dice
          </button>
        )}
      </div>
    </div>
  );
}

function FoeDice() {
  const v = useView();
  const ft = v.ft!;
  const f = v.curFoe!;
  const targets = ft.targetIds.map((id) => v.game.units[id]?.name).filter(Boolean);
  if (ft.rollId === null)
    return (
      <div className="tray-idle">
        <b>{f.name}</b> {ft.path.length ? `moves ${ft.path.length} and ` : ''}
        {targets.length ? `eyes ${targets.join(' & ')}…` : 'finds no one in reach.'}
      </div>
    );
  const atk = (ft.atkFaces ?? []).reduce((a, x) => a + (x.kind === 'atk' ? x.value : 0), 0);
  return (
    <div className="tray-rolled">
      <div className="rolled-dice">
        {(ft.defFaces ?? []).map((face, i) => (
          <div key={`d${i}`} className="rolled">
            <Die die={DEFENSE_DIE} face={face} rollKey={ft.rollId} size={46} delay={i * 70} />
            <span className="rolled-name">Defense</span>
          </div>
        ))}
        {(ft.atkFaces ?? []).map((face, i) => (
          <div key={`a${i}`} className="rolled">
            <Die die={ATTACK_DIE} face={face} rollKey={ft.rollId} size={46} delay={(i + (ft.defFaces?.length ?? 0)) * 70} />
            <span className="rolled-name">Attack</span>
          </div>
        ))}
        {!ft.atkFaces?.length && !ft.defFaces?.length && <span className="muted">Nothing to roll.</span>}
      </div>
      <div className="tray-foot">
        <span>
          <b>{f.name}</b> {targets.length ? `attacks ${targets.join(' & ')} for ${atk}` : 'is out of reach'}
          {ft.resolved ? '' : '…'}
        </span>
      </div>
    </div>
  );
}
