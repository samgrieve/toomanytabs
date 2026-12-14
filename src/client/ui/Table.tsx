import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { boardFoes, inStrikeRange, laneName, seatOf, type HeroUnit } from '../../engine';
import { duration } from '../../shared/stats';
import { LocalHost } from '../local';
import { useStore } from '../store';
import { go } from '../App';
import { Board } from './Board';
import { DiceTray } from './DiceTray';
import { HeroMat } from './HeroMat';
import { AdventurePanel, EventLog, FoeStrip, InitiativeTrack, PartyPanel } from './Sidebars';
import { Emblem } from './bits';
import { Icon } from './icons';
import { Kw, Tip } from './Tip';
import { useView } from './view';
import { DayPanel, campDone, dayPrompt } from './DayPanel';

export function Table() {
  useShortcuts();
  const between = useStore((s) => !!s.game?.adventure && s.game.adventure.step !== 'battle');
  return (
    <div className="table">
      <TopBar />
      <div className="table-main">
        <aside className="col-left">
          <PartyPanel />
          <AdventurePanel />
        </aside>
        <section className="col-center">
          {between ? (
            <DayPanel />
          ) : (
            <>
              <FoeStrip />
              <Board />
            </>
          )}
          <ActionBar />
        </section>
        <aside className="col-right">
          <InitiativeTrack />
          <EventLog />
        </aside>
      </div>
      <div className="table-bottom">
        <HeroMat />
        <DiceTray />
      </div>
      <GameOver />
    </div>
  );
}

function TopBar() {
  const v = useView();
  const room = useStore((s) => s.room)!;
  const conn = useStore((s) => s.conn);
  const tweak = useStore((s) => s.tweak);
  const kind = useStore((s) => s.transportKind);
  const set = useStore((s) => s.set);
  const send = useStore((s) => s.send);
  const isHost = room.hostId === v.me;
  let banner: React.ReactNode = null;
  const day = dayPrompt(v.game);
  if (day) banner = <>{day.main}</>;
  else if (v.b?.phase === 'deploy') banner = <>Deploy your heroes</>;
  else if (v.curHero) {
    const p = v.playerOf(v.curHero.id);
    banner = (
      <>
        <Emblem heroId={v.curHero.defId} size={20} /> {v.myTurn ? 'Your turn' : `${p?.name ?? '…'}'s turn`} · {v.curHero.name}
      </>
    );
  } else if (v.curFoe)
    banner = (
      <>
        <Emblem foeId={v.curFoe.defId} size={20} /> {v.curFoe.name} is acting
      </>
    );
  else if (v.b?.roundEndPending) banner = <>End of round</>;

  return (
    <header className="topbar">
      <div className="tb-left">
        <button className="wordmark small" onClick={() => go('#/')} title="Home">
          <span className="wordmark-die">
            <i />
            <i />
            <i />
          </span>
          <span>Too Many Tabs</span>
        </button>
        <span className="chip mono" title={kind === 'local' ? 'Offline table' : 'Room code'}>
          {room.code}
        </span>
        <div className="tb-players">
          {room.players.map((p) => (
            <Tip key={p.id} content={<><b>{p.name}</b>{p.connected ? 'Connected' : 'Away'}{p.isHost ? ' · host' : ''}</>}>
              <span className="avatar" style={{ background: p.color }}>
                {p.name.slice(0, 1).toUpperCase()}
                <span className="status" style={{ background: p.connected ? 'var(--ok)' : 'var(--faint)' }} />
              </span>
            </Tip>
          ))}
        </div>
        {conn !== 'online' && <span className="chip warn">Reconnecting…</span>}
      </div>
      <div className={`tb-banner ${v.myTurn ? 'mine' : ''}`}>
        <span className="round mono">{v.game.adventure ? `D${v.game.day}` : ''}{v.game.adventure && v.game.adventure.step !== 'battle' ? '' : `R${v.b?.round || 0}`}</span>
        {banner}
      </div>
      <div className="tb-right">
        <Tip content={<><b>Table tweak</b>Fix mistakes or play house rules: adjust health, snags, positions. Every tweak is logged with your name and can be undone.</>}>
          <button className={`btn small ${tweak ? 'on tweak-on' : ''}`} onClick={() => set({ tweak: !tweak, selectedUnit: null, pending: null })}>
            <Icon name="wrench" size={15} /> Tweak
          </button>
        </Tip>
        <button className="btn small" onClick={() => go('#/ledger')}>
          <Icon name="chart" size={15} /> Ledger
        </button>
        {kind === 'online' ? (
          <a className="btn small icon" href={`/api/rooms/${room.code}/save`} title="Download a save of this room">
            <Icon name="download" size={15} />
          </a>
        ) : (
          <button className="btn small icon" title="Download this offline game, to add it to the Ledger later (Home → Load a save)" onClick={downloadLocalGame}>
            <Icon name="download" size={15} />
          </button>
        )}
        {v.game.adventure && v.myHeroes.length > 0 && (
          <button
            className="btn small"
            title="Give up the adventure. It ends as a loss and is recorded in the Ledger."
            onClick={() => confirm('Concede the adventure? It ends as a loss for the whole party.') && useStore.getState().act({ type: 'concede' })}
          >
            <Icon name="skull" size={15} /> Concede
          </button>
        )}
        <button
          className="btn small icon"
          title={isHost ? 'Abandon game and return to the lobby' : 'Only the host can abandon the game'}
          disabled={!isHost}
          onClick={() => confirm('Abandon this game and return to the lobby? It will be recorded as unfinished.') && send({ t: 'back-to-lobby' })}
        >
          <Icon name="door" size={15} />
        </button>
      </div>
    </header>
  );
}

function downloadLocalGame() {
  const t = useStore.getState().transport;
  const data = t instanceof LocalHost ? t.exportGame() : null;
  if (!data) return useStore.getState().toast('Nothing to export yet.', 'info');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `toomanytabs-offline-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ActionBar() {
  const v = useView();
  const meta = useStore((s) => s.meta);
  const send = useStore((s) => s.send);
  const act = useStore((s) => s.act);
  const pending = useStore((s) => s.pending);
  const tweak = useStore((s) => s.tweak);
  const set = useStore((s) => s.set);
  const selectedUnit = useStore((s) => s.selectedUnit);
  const room = useStore((s) => s.room);
  const { b, ht, curHero, myTurn } = v;

  let prompt: React.ReactNode = '';
  let sub: React.ReactNode = '';
  let primary: React.ReactNode = null;

  const iCanDeploy = v.myHeroes.length > 0;
  const day = dayPrompt(v.game);
  const choice = v.game.pending?.[0];
  if (choice) {
    const chooser = v.game.units[choice.chooser];
    const mine = seatOf(v.game, choice.chooser) === v.me;
    const who = v.playerOf(choice.chooser)?.name ?? 'Someone';
    if (choice.kind === 'place') {
      prompt = mine ? `${chooser?.name} is revived: where do they come back?` : `${who} is choosing where ${chooser?.name} comes back`;
      sub = mine ? 'Click a highlighted space on your side.' : 'Play waits for their choice.';
      if (mine)
        primary = (
          <span className="choice-bar">
            {choice.options.map((p) => (
              <button key={`${p.col},${p.row}`} className="btn small" onClick={() => act({ type: 'choose', to: p })}>
                Lane {laneName(p.col)}, {p.row === 2 ? 'front' : 'back'}
              </button>
            ))}
          </span>
        );
    } else {
      prompt = mine ? `${choice.label}: choose a hero` : `${who} is choosing a hero for ${choice.label}`;
      sub = mine ? 'Click a highlighted hero, or pick one here.' : 'Play waits for their choice.';
      if (mine)
        primary = (
          <span className="choice-bar">
            {choice.options.map((id) => (
              <button key={id} className="btn small primary" onClick={() => act({ type: 'choose', targetId: id })}>
                {v.game.units[id]?.name ?? id}
              </button>
            ))}
          </span>
        );
    }
  } else if (day) {
    prompt = day.main;
    sub = day.sub;
    if (campDone(v.game))
      primary = (
        <button className="btn primary" onClick={() => act({ type: 'next-day' })}>
          <Icon name="flag" /> {v.game.day >= v.game.maxDays ? 'End the adventure' : `Start day ${v.game.day + 1}`}
        </button>
      );
  } else if (pending?.kind === 'face' || pending?.kind === 'fallback' || pending?.kind === 'locked') {
    prompt = `Choose ${pending.target === 'any-hero' ? 'a hero' : 'a foe'}`;
    sub = 'Click a highlighted token. Esc to cancel.';
    primary = (
      <button className="btn" onClick={() => set({ pending: null })}>
        Cancel
      </button>
    );
  } else if (pending?.kind === 'tweak-move') {
    prompt = 'Tweak: move where?';
    sub = 'Click any empty space.';
    primary = (
      <button className="btn" onClick={() => set({ pending: null })}>
        Cancel
      </button>
    );
  } else if (tweak) {
    prompt = 'Table tweak mode';
    sub = selectedUnit ? 'Adjust the selected unit, or pick another.' : 'Click any unit to adjust it. Every change is logged.';
    primary = (
      <button className="btn" onClick={() => set({ tweak: false, selectedUnit: null })}>
        Done tweaking
      </button>
    );
  } else if (b?.phase === 'deploy') {
    prompt = 'Deploy';
    sub = iCanDeploy ? 'Click one of your heroes, then a space on your side to move it. Swap with a friend by clicking theirs.' : 'Waiting for the party to deploy.';
    primary = (
      <button className="btn primary" disabled={!iCanDeploy} onClick={() => act({ type: 'begin-battle' })}>
        <Icon name="flag" /> Begin battle
      </button>
    );
  } else if (curHero && ht) {
    const p = v.playerOf(curHero.id);
    if (!myTurn) {
      prompt = `${p?.name ?? 'Someone'} is playing ${curHero.name}`;
      sub = ht.rolled ? 'Resolving their dice…' : 'Moving, targeting and picking dice…';
    } else if (!ht.rolled) {
      const inReach = boardFoes(v.game).filter((f) => inStrikeRange(v.game, curHero, f)).length;
      prompt = ht.targetId ? `Targeting ${v.game.units[ht.targetId]?.name}` : inReach ? 'Choose a target' : 'Move into reach';
      sub = (
        <>
          Click a glowing space to move, a foe to target, dice to roll. <Kw k="dexterity">Dexterity</Kw> left: <b className="mono">{v.dexLeft}</b>
        </>
      );
      primary = (
        <button className="btn primary" disabled={!ht.selected.length} onClick={() => act({ type: 'roll', unitId: curHero.id })}>
          <Icon name="dice" /> Roll {ht.selected.length || ''}
        </button>
      );
    } else {
      prompt = 'Resolve your dice';
      sub = 'Strike, slot Defense dice, use skills and fallbacks, then end your turn.';
      primary = (
        <button className="btn primary" onClick={() => act({ type: 'end-turn', unitId: curHero.id })}>
          End turn <span className="kbd">E</span>
        </button>
      );
    }
    if (myTurn && !ht.rolled) {
      const stuck = v.dexLeft <= 0 && ht.selected.length === 0;
      if (stuck) {
        prompt = 'Out of Dexterity';
        sub = 'No Dexterity left to roll dice. End your turn (or undo a move).';
      }
      primary = (
        <>
          <button className={`btn ${stuck ? 'primary' : ''}`} onClick={() => act({ type: 'end-turn', unitId: curHero.id })}>
            End turn <span className="kbd">E</span>
          </button>
          {!stuck && primary}
        </>
      );
    }
  } else if (v.curFoe) {
    prompt = `${v.curFoe.name} is acting`;
    sub = 'Foes move toward the closest hero, then roll.';
  } else if (b?.roundEndPending) {
    prompt = 'End of round';
    sub = 'Reinforcements may arrive from the queue.';
  }

  const undoBy = meta?.undoBy ? room?.players.find((p) => p.id === meta.undoBy) : null;
  const canUndoMine = !!meta?.canUndo && (meta.undoBy === v.me || (undoBy && !undoBy.connected));

  return (
    <div className={`action-bar panel ${myTurn ? 'mine' : ''}`}>
      <div className="ab-prompt">
        <div className="ab-main">{prompt}</div>
        <div className="ab-sub">{sub}</div>
      </div>
      <div className="ab-undo">
        <Tip
          content={
            meta?.canUndo ? (
              <>
                <b>Undo: {meta.undoLabel}</b>
                {canUndoMine ? 'Ctrl/⌘+Z or Z' : `Only ${undoBy?.name ?? 'the player who did it'} can undo this.`}
              </>
            ) : (
              <>
                <b>
                  <Icon name="lock" size={12} /> Undo locked
                </b>
                {meta?.lockReason ? `Can't go back past this: ${meta.lockReason}. Use Table tweak to fix mistakes.` : 'Nothing to undo.'}
              </>
            )
          }
        >
          <button className={`btn undo ${meta?.canUndo ? '' : 'locked'}`} disabled={!canUndoMine} onClick={() => send({ t: 'undo' })}>
            <Icon name={meta?.canUndo ? 'undo' : 'lock'} size={16} />
            <span className="undo-label">{meta?.canUndo ? meta.undoLabel : meta?.lockReason ? `Locked: ${meta.lockReason}` : 'Undo'}</span>
          </button>
        </Tip>
        <Tip content={meta?.canRedo ? <><b>Redo: {meta.redoLabel}</b>Shift+Z</> : 'Nothing to redo'}>
          <button className="btn icon" disabled={!meta?.canRedo} onClick={() => send({ t: 'redo' })}>
            <Icon name="redo" size={16} />
          </button>
        </Tip>
      </div>
      <div className="ab-primary">{primary}</div>
    </div>
  );
}

function GameOver() {
  const v = useView();
  const send = useStore((s) => s.send);
  const room = useStore((s) => s.room)!;
  const result = v.game.result;
  const isHost = room.hostId === v.me;
  const dmg: Record<string, number> = {};
  const healed: Record<string, number> = {};
  for (const e of v.game.log) {
    if (e.type === 'damage' && e.data.sourceSide === 'hero') dmg[e.data.sourceId as string] = (dmg[e.data.sourceId as string] ?? 0) + Number(e.data.dealt);
    if (e.type === 'healed' && e.actorUnitId) healed[e.actorUnitId] = (healed[e.actorUnitId] ?? 0) + Number(e.data.effective);
  }
  const ended = v.game.log.find((e) => e.type === 'battle_ended');
  const outOfDays = v.game.log.some((e) => e.type === 'game_ended' && e.data.reason === 'out of days');
  const conceded = v.game.log.some((e) => e.type === 'game_ended' && e.data.reason === 'conceded');
  return (
    <AnimatePresence>
      {result && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className={`gameover panel ${result}`} initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 20, delay: 0.4 }}>
            <Icon name={result === 'win' ? 'crown' : 'skull'} size={40} />
            <h1>{result === 'win' ? 'Victory' : outOfDays ? 'Out of days' : conceded ? 'The party concedes' : 'The party falls'}</h1>
            <p className="muted">
              {v.game.adventure
                ? `Day ${v.game.day} of ${v.game.maxDays} · progress ${v.game.adventure.progress} of ${v.game.adventure.progressGoal}${result === 'win' ? ' · the villain awaits (the Tyrant fight comes later)' : ''}`
                : ended
                  ? `${ended.data.rounds} rounds · ${duration(Number(ended.data.durationMs))}`
                  : ''}{' '}
              · recorded in the Ledger
            </p>
            <div className="go-heroes">
              {v.game.party.map((id) => {
                const h = v.game.units[id] as HeroUnit;
                const p = room.players.find((x) => x.id === seatOf(v.game, id));
                return (
                  <div key={id} className="go-hero" style={{ ['--hc' as string]: h.color }}>
                    <Emblem heroId={h.defId} size={40} dim={h.ko} />
                    <b>{h.name}</b>
                    <span className="muted">{p?.name}</span>
                    <span className="mono">
                      <Icon name="atk" size={12} /> {dmg[id] ?? 0} &nbsp; <Icon name="heart" size={12} /> {healed[id] ?? 0}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="go-actions">
              <button className="btn big" onClick={() => go('#/ledger')}>
                <Icon name="chart" /> Open the Ledger
              </button>
              <button className="btn primary big" disabled={!isHost} onClick={() => send({ t: 'back-to-lobby' })}>
                {isHost ? 'Back to the lobby' : 'Waiting for host…'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const s = useStore.getState();
      const g = s.game;
      if (!g) return;
      const t = g.battle?.heroTurn;
      const mine = t && seatOf(g, t.unitId) === s.profile.id;
      if (e.key === 'Escape') s.set({ pending: null, selectedUnit: null });
      else if ((e.key === 'z' || e.key === 'Z') && !e.altKey) {
        e.preventDefault();
        s.send({ t: e.shiftKey ? 'redo' : 'undo' });
      } else if (e.key === ' ' && mine && !t!.rolled && t!.selected.length) {
        e.preventDefault();
        s.act({ type: 'roll', unitId: t!.unitId });
      } else if ((e.key === 'e' || e.key === 'E') && mine && !e.metaKey && !e.ctrlKey) s.act({ type: 'end-turn', unitId: t!.unitId });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
