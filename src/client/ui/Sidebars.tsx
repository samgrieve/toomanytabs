import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FOES, encounter as encounterDef, loot as lootDef } from '../../content';
import { ATTRITION_FROM_ROUND, FALLBACK_MAX, buffHp, maxHp, totalArmor, type GameEvent, type GameState, type HeroUnit } from '../../engine';
import { useStore } from '../store';
import { Emblem, HpBar, Pips } from './bits';
import { Icon } from './icons';
import { Kw, Tip } from './Tip';
import { useView } from './view';

export function PartyPanel() {
  const v = useView();
  const set = useStore((s) => s.set);
  const act = useStore((s) => s.act);
  const room = useStore((s) => s.room);
  return (
    <section className="panel party">
      <div className="panel-title">
        <Icon name="users" size={15} /> Party <span className="count">{v.game.party.length}</span>
      </div>
      <div className="party-list">
        {v.game.party.map((id) => {
          const h = v.game.units[id] as HeroUnit;
          const owner = v.playerOf(id);
          const turn = v.curId === id;
          const away = owner && !owner.connected;
          return (
            <motion.div
              key={id}
              layout
              className={`party-card ${turn ? 'turn' : ''} ${h.ko ? 'ko' : ''} ${v.viewHero?.id === id ? 'viewing' : ''}`}
              style={{ ['--hc' as string]: h.color }}
              onClick={() => set({ viewHeroId: id })}
            >
              <Emblem heroId={h.defId} size={38} dim={h.ko} />
              <div className="pc-main">
                <div className="pc-top">
                  <b>{h.name}</b>
                  {turn && <span className="turn-pill">turn</span>}
                  {h.ko && <span className="ko-pill">KO</span>}
                </div>
                <div className="pc-owner">
                  {owner ? (
                    <>
                      <span className="dot" style={{ background: owner.color }} />
                      {owner.name}
                      {away && <span className="muted"> · away</span>}
                    </>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </div>
                <div className="pc-bars">
                  <Tip content={<><b>Health</b>{h.hp} of {maxHp(h)}{buffHp(h) > 0 ? `, plus ${buffHp(h)} Buff HP` : ''}</>}>
                    <HpBar hp={h.hp} max={maxHp(h)} color={h.color} />
                  </Tip>
                </div>
                <div className="pc-meta">
                  <Tip content={<><b>Snags</b>{h.snags} of {FALLBACK_MAX} in the fallback meter</>}>
                    <span>
                      <Icon name="snag" size={12} /> <Pips n={h.snags} max={FALLBACK_MAX} cls="tiny snag-pips" />
                    </span>
                  </Tip>
                  <Tip content={<><b>Defense</b>{totalArmor(h)} damage blocked by Ready Defense dice</>}>
                    <span>
                      <Icon name="def" size={12} /> {totalArmor(h)}
                    </span>
                  </Tip>
                  {buffHp(h) > 0 && (
                    <Tip content={<><b>Buff HP</b>{buffHp(h)} temporary HP</>}>
                      <span className="buff-text">
                        <Icon name="ward" size={12} /> +{buffHp(h)}
                      </span>
                    </Tip>
                  )}
                </div>
              </div>
              {away && room && (
                <button
                  className="btn small takeover"
                  onClick={(e) => {
                    e.stopPropagation();
                    act({ type: 'takeover', heroId: id, playerId: useStore.getState().profile.id });
                  }}
                >
                  Take over
                </button>
              )}
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}

/** The day dial, campaign progress and decks. A preview in sandbox games. */
export function AdventurePanel() {
  const { game } = useView();
  const a = game.adventure;
  const angle = (game.day / game.maxDays) * 360;
  const card = a ? encounterDef(a.card) : null;
  return (
    <section className="panel adventure">
      <div className="panel-title">
        <Icon name="flag" size={15} /> Adventure {!a && <span className="count">preview</span>}
      </div>
      <div className="adv-body">
        <div className="day-dial" style={{ ['--a' as string]: `${angle}deg` }}>
          <div className="dial-inner">
            <span className="mono">{game.day}</span>
            <small>of {game.maxDays}</small>
          </div>
        </div>
        <div className="adv-cards">
          <Tip
            content={
              a ? (
                <>
                  <b>Progress</b>Reach {a.progressGoal} to finish the campaign and confront the villain. (The Tyrant fight comes later.)
                </>
              ) : (
                <>
                  <b>The boss</b>Reach and defeat it before the days run out. (Coming with the adventure loop.)
                </>
              )
            }
          >
            <div className="mini-card boss">
              <Icon name="crown" size={18} />
              <span>{a ? `${a.progress}/${a.progressGoal}` : 'Boss'}</span>
            </div>
          </Tip>
          <Tip
            content={
              a ? (
                <>
                  <b>Encounter deck</b>
                  {a.encounterDeck.length} cards left, {a.encounterDiscard.length} used. Loot deck: {a.lootDeck.length}, rare: {a.rareLootDeck.length}.
                </>
              ) : (
                <>
                  <b>Encounter deck</b>One encounter each day: story, a choice, and usually a battle. Play an Adventure to use it.
                </>
              )
            }
          >
            <div className="mini-card deck">
              <span className="stack" />
              <span>{a ? a.encounterDeck.length : 'Deck'}</span>
            </div>
          </Tip>
        </div>
      </div>
      <div className="adv-foot muted">{a && card ? `Today: ${card.title}` : `Sandbox battle · day ${game.day} threat`}</div>
    </section>
  );
}

export function FoeStrip() {
  const { game, b } = useView();
  if (!b) return null;
  const stack = (k: '1' | '5' | '20') => game.stacks[k].length;
  return (
    <div className="foe-strip">
      <div className="fs-title">
        <Icon name="claw" size={13} /> Foe side
      </div>
      <div className="fs-row">
        <span className="fs-label">Stacks</span>
        <div className="stacks">
          {(['1', '5', '20'] as const).map((k) => (
            <Tip key={k} content={<><b>{k}-point stack</b>{stack(k)} face-down foes. Battles draw from the biggest stack that fits the threat.</>}>
              <div className={`stack-pile p${k}`}>
                <span className="pile">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="sp-num">
                  <b className="mono">{k}</b>
                  <small className="mono">×{stack(k)}</small>
                </span>
              </div>
            </Tip>
          ))}
        </div>
      </div>
      <Tip as="div" className="fs-row" content={<><b>Battle queue</b>Foes waiting to join. At most 4 fight at once; the queue refills the board at the end of each round. Revealing one locks undo.</>}>
        <span className="fs-label">
          <Kw k="queue">Queue</Kw>
        </span>
        <span className="queue-chips">
          {b.queue.map((_, i) => (
            <span key={i} className="qchip">
              ?
            </span>
          ))}
          {b.queue.length === 0 && <span className="muted">empty</span>}
        </span>
      </Tip>
      <div className="fs-row">
        <span className="fs-label">
          <Kw k="threat">Threat</Kw>
        </span>
        <b className="mono">{b.threat} pts</b>
      </div>
      <div className="fs-row">
        <span className="fs-label">Defeated</span>
        <span className="defeated">
          <Icon name="skull" size={13} /> <span className="mono">{b.defeated.length}</span>
        </span>
      </div>
    </div>
  );
}

export function InitiativeTrack() {
  const v = useView();
  const between = !!v.game.adventure && v.game.adventure.step !== 'battle';
  const b = between ? null : v.b;
  const order = b?.order ?? [];
  const attr = (b?.round ?? 0) >= ATTRITION_FROM_ROUND;
  return (
    <section className="panel initiative">
      <div className="panel-title">
        <Kw k="initiative">Initiative</Kw>
        <span className={`round-badge ${attr ? 'attr' : ''}`}>
          {attr && <Icon name="attrition" size={12} />}R{b?.round || '–'}
        </span>
      </div>
      {b?.phase === 'deploy' ? (
        <div className="ini-empty muted">Rolled when the battle begins.</div>
      ) : (
        <ol className="ini-list">
          <AnimatePresence initial={false}>
            {order.map((id, i) => {
              const u = v.game.units[id];
              if (!u) return null;
              const done = i < (b?.turnIndex ?? 0);
              const cur = i === b?.turnIndex && !b?.roundEndPending;
              const owner = u.side === 'hero' ? v.playerOf(id) : null;
              return (
                <motion.li
                  key={id}
                  layout
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  className={`ini ${u.side} ${cur ? 'cur' : ''} ${done ? 'done' : ''}`}
                  style={{ ['--tc' as string]: u.side === 'hero' ? (u as HeroUnit).color : 'var(--foe)' }}
                >
                  <span className="ini-n mono">{i + 1}</span>
                  <Emblem heroId={u.side === 'hero' ? u.defId : undefined} foeId={u.side === 'foe' ? u.defId : undefined} size={24} />
                  <span className="ini-name">{u.name}</span>
                  {owner && <span className="dot" style={{ background: owner.color }} title={owner.name} />}
                  <span className="ini-hp mono" title="Health">
                    <Icon name="heart" size={10} stroke={2.4} />
                    {u.hp}
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}

// -------------------------------------------------------------------------------------------
// Event log
// -------------------------------------------------------------------------------------------

function lootName(id: unknown) {
  try {
    return lootDef(String(id)).name;
  } catch {
    return 'a loot card';
  }
}

function nm(s: GameState, id: unknown) {
  return typeof id === 'string' ? (s.units[id]?.name ?? id) : '—';
}

export function describeEvent(s: GameState, e: GameEvent, detail: boolean): { icon: string; text: string; cls: string } | null {
  const d = e.data as Record<string, any>;
  const actor = nm(s, e.actorUnitId);
  switch (e.type) {
    case 'game_started':
      return d.mode === 'adventure'
        ? { icon: 'flag', text: `The adventure begins: ${d.maxDays} days to reach ${d.progressGoal} progress.`, cls: 'sys' }
        : { icon: 'flag', text: `A new sandbox battle begins (threat day ${d.day}).`, cls: 'sys' };
    case 'encounter_drawn':
      return { icon: 'flag', text: `Day ${d.day}: ${d.title}.`, cls: 'round' };
    case 'voted':
      return detail ? { icon: 'users', text: `A vote for choice ${Number(d.choice) + 1}.`, cls: 'sys' } : null;
    case 'choice_made':
      return { icon: 'check', text: `The group chooses option ${Number(d.choice) + 1}${d.tied ? ' (tie settled at random)' : ''}.`, cls: 'sys' };
    case 'rewards_paid': {
      const bits = [d.progress ? `+${d.progress} progress` : '', d.training ? `+${d.training} training` : '', d.loot?.length ? `${d.loot.length} loot` : ''].filter(Boolean);
      return { icon: 'star', text: `Rewards: ${bits.join(', ') || 'nothing'}.`, cls: 'win' };
    }
    case 'camp_started':
      return { icon: 'leaf', text: 'The party makes camp.', cls: 'round' };
    case 'camp_healed':
      return { icon: 'heart', text: `${actor} fully heals${d.revived ? ' and is back on their feet' : ''}.`, cls: 'hero' };
    case 'camp_searched':
      return { icon: 'lantern', text: `${actor} gives up ${lootName(d.discarded)} and searches: ${d.snags} snag${d.snags === 1 ? '' : 's'}.`, cls: 'hero' };
    case 'loot_kept':
    case 'loot_taken':
      return { icon: 'lantern', text: `${actor} takes ${d.name}.`, cls: 'hero' };
    case 'loot_discarded':
      return { icon: 'lantern', text: `${actor} discards ${d.name}.`, cls: 'hero' };
    case 'camp_scouted':
      return { icon: 'eye', text: `${actor} scouts and rolls ${d.roll}.`, cls: 'hero' };
    case 'scout_looked':
      return { icon: 'eye', text: d.foeDefId ? `${actor} spots ${FOES[d.foeDefId]?.name ?? d.foeDefId} on the ${d.stack}-point stack.` : `${actor} finds the ${d.stack}-point stack empty.`, cls: 'hero' };
    case 'scout_placed':
      return { icon: 'eye', text: d.bottom ? `${actor} sends it to the bottom.` : `${actor} leaves it on top.`, cls: 'hero' };
    case 'party_wiped':
      return { icon: 'skull', text: 'The party is beaten but lives to fight another day. No rewards today.', cls: 'ko' };
    case 'conceded':
      return null;
    case 'day_ended':
      return { icon: 'flag', text: `Day ${d.day} ends.`, cls: 'round' };
    case 'foe_entered':
      return { icon: 'eye', text: `${FOES[d.foeDefId]?.name ?? d.foeDefId} enters lane ${['I', 'II', 'III', 'IV'][d.lane]}.`, cls: 'foe' };
    case 'initiative_set':
      return { icon: 'hourglass', text: 'Initiative rolled. Battle on!', cls: 'sys' };
    case 'round_started':
      return { icon: d.attrition ? 'attrition' : 'hourglass', text: `Round ${d.round}${d.attrition ? ' — attrition bites' : ''}.`, cls: 'round' };
    case 'turn_started':
      return detail ? { icon: 'bolt', text: `${nm(s, d.unitId)}'s turn.`, cls: d.side } : null;
    case 'moved':
      return detail || !e.actorUnitId ? { icon: 'dex', text: `${nm(s, e.actorUnitId ?? d.unitId)} moves ${d.cost}.`, cls: e.actorUnitId ? 'hero' : 'foe' } : null;
    case 'targeted':
      return detail ? { icon: 'target', text: `${actor} targets ${nm(s, d.targetId)}.`, cls: 'hero' } : null;
    case 'dice_rolled': {
      if (d.purpose === 'initiative') return detail ? { icon: 'dice', text: `${actor} rolls ${d.dice[0].value} for initiative.`, cls: 'hero' } : null;
      const faces = (d.dice as any[]).map((x) => (x.face === 'snag' ? '⌁' : x.face === 'blank' ? '·' : x.value)).join(' ');
      const who = d.purpose === 'foe' ? (FOES[d.foeDefId]?.name ?? 'Foe') : actor;
      if (d.purpose === 'reroll') return { icon: 'dice', text: `${actor} re-rolls: ${faces}`, cls: 'hero' };
      return { icon: 'dice', text: `${who} rolls ${d.dice.length}: ${faces}`, cls: d.purpose === 'foe' ? 'foe' : 'hero' };
    }
    case 'attack':
      return detail ? { icon: 'atk', text: `${actor} strikes ${nm(s, d.targetId)}.`, cls: 'hero' } : null;
    case 'damage': {
      const src = d.kind === 'attrition' ? 'Attrition' : nm(s, d.sourceId);
      const parts = [d.absorbed ? `${d.absorbed} blocked` : '', d.buffAbsorbed ? `${d.buffAbsorbed} off Buff HP` : ''].filter(Boolean);
      const abs = parts.length ? ` (${parts.join(', ')})` : '';
      return { icon: 'atk', text: `${src} → ${nm(s, d.targetId)}: ${d.dealt} damage${abs}.`, cls: d.sourceSide ?? 'sys' };
    }
    case 'healed':
      if (d.kind === 'regen' && !d.effective && !detail) return null;
      return { icon: 'heart', text: `${nm(s, d.targetId)} heals ${d.effective}.`, cls: 'hero' };
    case 'armor_gained':
      return { icon: 'def', text: `${actor} slots ${d.amount} Defense.`, cls: 'hero' };
    case 'innate_triggered':
      return { icon: 'kindle', text: `${actor}'s ${d.name} triggers.`, cls: 'hero' };
    case 'counter_changed':
      return { icon: 'dice', text: `${actor}'s counter moves ${d.before} → ${d.after}${d.cause === 'hand' ? '' : ' (automatic)'}.`, cls: 'hero' };
    case 'effect_fizzled':
      return { icon: 'x', text: `${d.label} fizzles: ${d.reason}`, cls: 'sys' };
    case 'buff_gained':
      return { icon: 'ward', text: `${nm(s, d.targetId)} gains ${d.amount} Buff HP (${d.total}).`, cls: 'hero' };
    case 'snag_banked':
      return detail ? { icon: 'snag', text: `${actor} banks ${d.count} snag${d.count > 1 ? 's' : ''} (${d.total}).`, cls: 'hero' } : null;
    case 'skill_used':
      return { icon: 'spark', text: `${actor} uses ${d.label}.`, cls: 'hero' };
    case 'revived':
      return { icon: 'lucide:heart-pulse', text: `${nm(s, d.targetId)} is revived with ${d.hp} Health (${d.label}).`, cls: 'win' };
    case 'hero_returned':
      return detail ? { icon: 'dex', text: `${nm(s, d.heroId)} returns to the board.`, cls: 'hero' } : null;
    case 'locked_revive':
      return { icon: 'lucide:heart-pulse', text: `${nm(s, d.heroId)} would fall, but ${d.label} springs from the Locked area: back to ${d.hp} Health!`, cls: 'win' };
    case 'face_locked':
      return { icon: 'lock', text: `${actor} locks ${d.label} away for later.`, cls: 'hero' };
    case 'locked_used':
      return { icon: 'lock', text: `${actor} uses locked ${d.label}.`, cls: 'hero' };
    case 'dice_multiplied':
      return { icon: 'x', text: `${actor}'s ${d.label} multiplies ${d.count} ${d.count === 1 ? 'die' : 'dice'} by ${d.factor}.`, cls: 'hero' };
    case 'rerolls_gained':
      return detail ? { icon: 'dice', text: `${actor} gets ${d.times} re-roll${d.times === 1 ? '' : 's'}.`, cls: 'hero' } : null;
    case 'stat_modified':
      return { icon: d.amount > 0 ? 'lucide:trending-up' : 'lucide:trending-down', text: `${nm(s, d.targetId)}: ${d.amount > 0 ? '+' : ''}${d.amount} ${d.statName} (${({ turn: 'this turn', round: 'this round', battle: 'this battle', adventure: 'this adventure' } as Record<string, string>)[d.duration]}).`, cls: 'hero' };
    case 'mod_expired':
      return detail ? { icon: 'hourglass', text: `${nm(s, d.targetId)}'s ${d.amount > 0 ? '+' : ''}${d.amount} ${d.statName} wears off.`, cls: 'sys' } : null;
    case 'regen_gained':
      return { icon: 'lucide:sprout', text: `${nm(s, d.targetId)} will heal ${d.amount} each turn${d.turns ? ` for ${d.turns} turns` : ''}.`, cls: 'hero' };
    case 'loot_drawn':
      return { icon: 'lucide:gem', text: `${actor} draws ${(d.lootIds as string[]).map(lootName).join(', ')}${d.over ? ' (over the limit: discard down after the battle)' : ''}.`, cls: 'hero' };
    case 'choice_pending':
      return null;
    case 'fallback_used':
      return { icon: 'snag', text: `${actor} falls back (${d.cost} snags).`, cls: 'hero' };
    case 'innate_awakened':
      return { icon: 'star', text: `${actor} awakens their innate!`, cls: 'hero' };
    case 'foe_skill':
      return { icon: 'bolt', text: `${FOES[d.foeDefId]?.name ?? 'Foe'} triggers ${FOES[d.foeDefId]?.skills.find((x) => x.id === d.skillId)?.name ?? d.skillId}!`, cls: 'foe' };
    case 'ko':
      return { icon: 'skull', text: `${nm(s, d.heroId)} is knocked out!`, cls: 'ko' };
    case 'foe_defeated':
      return { icon: 'skull', text: `${nm(s, d.foeId)} is defeated${d.byId ? ` by ${nm(s, d.byId)}` : ''}.`, cls: 'win' };
    case 'battle_ended':
      return { icon: 'flag', text: d.result === 'win' ? `Victory in ${d.rounds} rounds!` : 'The party is wiped out.', cls: d.result === 'win' ? 'win' : 'ko' };
    case 'game_ended':
      return s.adventure ? { icon: d.result === 'win' ? 'crown' : 'skull', text: d.result === 'win' ? 'The campaign is complete!' : `The adventure is over: ${d.reason}.`, cls: d.result === 'win' ? 'win' : 'ko' } : null;
    case 'lockpick_done':
      return null;
    case 'tweak':
      return { icon: 'wrench', text: `Table tweak: ${nm(s, d.unitId)} ${d.what}${d.after !== undefined ? ` ${d.before}→${d.after}` : ''}.`, cls: 'tweak' };
    case 'takeover':
      return { icon: 'users', text: `${nm(s, d.heroId)} changes hands.`, cls: 'sys' };
    case 'armor_dropped':
      return detail ? { icon: 'def', text: `${actor} drops a ${d.value} Defense die.`, cls: 'hero' } : null;
    case 'turn_ended':
    case 'foe_targeted':
    case 'foe_attack':
    case 'round_ended':
    case 'battle_started':
    case 'deployed':
      return null;
    default:
      return detail ? { icon: 'log', text: e.type, cls: 'sys' } : null;
  }
}

export function EventLog() {
  const { game } = useView();
  const detail = useStore((s) => s.logDetail);
  const set = useStore((s) => s.set);
  const ref = useRef<HTMLOListElement>(null);
  const items = game.log
    .map((e) => ({ e, d: describeEvent(game, e, detail) }))
    .filter((x) => x.d)
    .slice(-120);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [items.length]);
  return (
    <section className="panel log">
      <div className="panel-title">
        <Icon name="log" size={15} /> Log
        <label className="count log-toggle">
          <input type="checkbox" checked={detail} onChange={(e) => set({ logDetail: e.target.checked })} /> details
        </label>
      </div>
      <ol className="log-list" ref={ref}>
        {items.map(({ e, d }) => (
          <li key={e.seq} className={`log-item ${d!.cls}`}>
            <Icon name={d!.icon} size={13} />
            <span>{d!.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
