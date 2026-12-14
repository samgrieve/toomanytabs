import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { HEROES } from '../../content';
import { PLAYER_COLORS } from '../../shared/protocol';
import { DEFAULT_MAX_DAYS, DEFAULT_PROGRESS_GOAL } from '../../engine';
import { saveProfile, useStore } from '../store';
import { go } from '../App';
import { Icon } from './icons';
import { Emblem, HeroDieFaces, Pips } from './bits';
import { Kw, Tip } from './Tip';

function ProfileCard() {
  const profile = useStore((s) => s.profile);
  const send = useStore((s) => s.send);
  const [name, setName] = useState(profile.name);
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const commit = (patch: Partial<typeof profile>) => {
    const p = { ...profile, ...patch };
    saveProfile(p);
    useStore.getState().set({ profile: p });
    send({ t: 'hello', profile: { id: p.id, name: p.name || 'Adventurer', color: p.color } });
  };
  return (
    <div className="profile-card">
      <div className="profile-row">
        <div className="avatar big" style={{ background: profile.color }}>
          {(name || '?').slice(0, 1).toUpperCase()}
        </div>
        <div style={{ flex: 1 }}>
          <label className="label">Your name</label>
          <input
            className="field"
            value={name}
            maxLength={24}
            placeholder="What do your friends call you?"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => commit({ name: name.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            style={{ width: '100%' }}
          />
        </div>
      </div>
      <div className="swatches">
        {PLAYER_COLORS.map((c) => (
          <button
            key={c}
            className={`swatch ${c === profile.color ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={`Colour ${c}`}
            onClick={() => commit({ color: c, name: name.trim() })}
          />
        ))}
      </div>
      <div className="profile-foot">
        <span className="muted">
          Profile code <b className="mono">{profile.code ?? '······'}</b>
        </span>
        <button className="btn ghost small" onClick={() => setShowLink((v) => !v)}>
          Use another device’s code
        </button>
      </div>
      {showLink && (
        <div className="profile-row" style={{ marginTop: 8 }}>
          <input className="field" placeholder="ABCDE1" value={link} onChange={(e) => setLink(e.target.value.toUpperCase())} style={{ flex: 1 }} />
          <button
            className="btn"
            onClick={() => {
              send({ t: 'link-profile', code: link });
              setShowLink(false);
            }}
          >
            Link
          </button>
        </div>
      )}
    </div>
  );
}

export function Home() {
  const send = useStore((s) => s.send);
  const conn = useStore((s) => s.conn);
  const profile = useStore((s) => s.profile);
  const [code, setCode] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const needName = !profile.name;

  return (
    <div className="home">
      <motion.div className="home-hero" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
        <div className="wordmark">
          <span className="wordmark-die">
            <i />
            <i />
            <i />
          </span>
          <h1>Too Many Tabs</h1>
        </div>
        <p className="tagline">A dice-building tactics adventure for you and your friends.</p>
        <span className="chip" style={{ marginTop: 6 }}>
          <span className="dot" style={{ background: conn === 'online' ? 'var(--ok)' : 'var(--foe)' }} />
          {conn === 'online' ? 'Connected to the table server' : conn === 'connecting' ? 'Connecting…' : 'Server offline'}
        </span>
      </motion.div>

      <motion.div className="home-grid" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.05 }}>
        <section className="panel home-card">
          <div className="panel-title">
            <Icon name="users" size={15} /> Who’s playing
          </div>
          <ProfileCard />
        </section>

        <section className="panel home-card">
          <div className="panel-title">
            <Icon name="dice" size={15} /> Play
          </div>
          <div className="play-actions">
            <button className="btn primary big" disabled={needName || conn !== 'online'} onClick={() => send({ t: 'create-room' })}>
              <Icon name="plus" /> Create a room
            </button>
            <div className="join-row">
              <input
                className="field mono"
                placeholder="ROOM CODE"
                value={code}
                maxLength={5}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && go(`#/room/${code}`)}
              />
              <button className="btn big" disabled={needName || code.length !== 5} onClick={() => go(`#/room/${code}`)}>
                Join
              </button>
            </div>
            {needName && <p className="hint">Pick a name first, so your stats have somewhere to live.</p>}
            <div className="play-links">
              <button className="btn ghost small" onClick={() => go('#/ledger')}>
                <Icon name="chart" size={15} /> The Ledger (stats)
              </button>
              <button className="btn ghost small" onClick={() => go('#/workshop')}>
                <Icon name="wrench" size={15} /> Workshop (heroes &amp; foes)
              </button>
              <button className="btn ghost small" onClick={() => file.current?.click()}>
                <Icon name="upload" size={15} /> Load a save
              </button>
              <button className="btn ghost small" disabled={needName} onClick={() => go('#/local')}>
                <Icon name="wifi" size={15} /> Play offline
              </button>
              <input
                ref={file}
                type="file"
                accept="application/json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  e.target.value = '';
                  const text = await f.text();
                  let kind: unknown;
                  try {
                    kind = JSON.parse(text)?.kind;
                  } catch {
                    return useStore.getState().toast('That file isn’t a Too Many Tabs save.', 'error');
                  }
                  if (kind === 'toomanytabs-local-game') {
                    // An offline game: add it to the Ledger.
                    const res = await fetch('/api/import-local', { method: 'POST', body: text });
                    const body = await res.json().catch(() => ({}));
                    if (res.ok) {
                      useStore.getState().toast(body.imported ? 'Offline game added to the Ledger.' : 'That game is already in the Ledger.', 'info');
                      if (body.imported) go(`#/ledger/games/${body.gameId}`);
                    } else useStore.getState().toast(body.error ?? 'Could not import that game.', 'error');
                    return;
                  }
                  const res = await fetch('/api/rooms/load', { method: 'POST', body: text });
                  const body = await res.json().catch(() => ({}));
                  if (res.ok && body.code) go(`#/room/${body.code}`);
                  else useStore.getState().toast(body.error ?? 'Could not load that save.', 'error');
                }}
              />
            </div>
          </div>
        </section>
      </motion.div>
      <p className="home-foot muted">
        Heroes and foes in this build are placeholders; your own designs replace them.
      </p>
    </div>
  );
}

export function RoomLobby() {
  const room = useStore((s) => s.room)!;
  const me = useStore((s) => s.profile);
  const send = useStore((s) => s.send);
  const kind = useStore((s) => s.transportKind);
  useStore((s) => s.contentRev); // re-render when Workshop heroes change
  const isHost = room.hostId === me.id;
  const seats = Object.keys(room.claims).length;
  const adventure = room.options.mode === 'adventure';
  const local = kind === 'local';
  const invite = `${location.origin}${location.pathname}#/room/${room.code}`;

  return (
    <div className="room-lobby">
      <header className="lobby-head">
        <button className="btn ghost" onClick={() => go('#/')}>
          <Icon name="back" /> Leave
        </button>
        <div className="room-code">
          <span className="muted">{local ? 'Offline table' : 'Room'}</span>
          <b className="mono">{room.code}</b>
          {!local && (
            <button
              className="btn small"
              onClick={() => {
                navigator.clipboard?.writeText(invite);
                useStore.getState().toast('Invite link copied');
              }}
            >
              <Icon name="copy" size={14} /> Copy invite link
            </button>
          )}
        </div>
        <div style={{ width: 90 }} />
      </header>

      <div className="lobby-body">
        <section className="panel lobby-players">
          <div className="panel-title">
            <Icon name="users" size={15} /> At the table <span className="count">{room.players.length}</span>
          </div>
          <ul className="player-list">
            {room.players.map((p) => (
              <li key={p.id}>
                <div className="avatar" style={{ background: p.color }}>
                  {p.name.slice(0, 1).toUpperCase()}
                  <span className="status" style={{ background: p.connected ? 'var(--ok)' : 'var(--faint)' }} />
                </div>
                <span className="pname">
                  {p.name}
                  {p.id === me.id && <span className="muted"> (you)</span>}
                </span>
                {p.isHost && <span className="chip">host</span>}
                <span className="heroes-claimed">
                  {Object.entries(room.claims)
                    .filter(([, pid]) => pid === p.id)
                    .map(([h]) => (
                      <Emblem key={h} heroId={h} size={22} />
                    ))}
                </span>
              </li>
            ))}
          </ul>
          <div className="lobby-options">
            <div className="panel-title" style={{ padding: '4px 0 8px' }}>
              <Icon name="gear" size={15} /> Game
            </div>
            <div className="opt">
              <span>Mode</span>
              <span className="ws-seg">
                {(
                  [
                    ['sandbox', 'Battle'],
                    ['adventure', 'Adventure'],
                  ] as const
                ).map(([id, name]) => (
                  <button
                    type="button"
                    key={id}
                    disabled={!isHost}
                    className={(room.options.mode ?? 'sandbox') === id ? 'on' : ''}
                    onClick={() => send({ t: 'options', options: { mode: id } })}
                  >
                    {name}
                  </button>
                ))}
              </span>
              <span />
            </div>
            {adventure ? (
              <>
                <label className="opt">
                  <span>Days</span>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    value={room.options.maxDays ?? DEFAULT_MAX_DAYS}
                    disabled={!isHost}
                    onChange={(e) => send({ t: 'options', options: { maxDays: Number(e.target.value) } })}
                  />
                  <b className="mono">{room.options.maxDays ?? DEFAULT_MAX_DAYS}</b>
                </label>
                <label className="opt">
                  <span>Progress goal</span>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    value={room.options.progressGoal ?? DEFAULT_PROGRESS_GOAL}
                    disabled={!isHost}
                    onChange={(e) => send({ t: 'options', options: { progressGoal: Number(e.target.value) } })}
                  />
                  <b className="mono">{room.options.progressGoal ?? DEFAULT_PROGRESS_GOAL}</b>
                </label>
                <p className="muted small" style={{ margin: '4px 0 0' }}>
                  Each day: an encounter card, a battle, then lockpicking and camp. Reach the progress goal before the days run out.
                </p>
              </>
            ) : (
              <label className="opt">
                <span>
                  <Kw k="threat">Threat</Kw> day
                </span>
                <input
                  type="range"
                  min={1}
                  max={6}
                  value={room.options.day}
                  disabled={!isHost}
                  onChange={(e) => send({ t: 'options', options: { day: Number(e.target.value) } })}
                />
                <b className="mono">
                  {room.options.day} → {room.options.day * Math.max(1, seats)} pts
                </b>
              </label>
            )}
            <label className="opt">
              <span>Foe speed</span>
              <input
                type="range"
                min={0}
                max={1500}
                step={250}
                value={room.options.foeStepMs}
                disabled={!isHost}
                onChange={(e) => send({ t: 'options', options: { foeStepMs: Number(e.target.value) } })}
              />
              <b className="mono">{room.options.foeStepMs === 0 ? 'instant' : `${room.options.foeStepMs}ms`}</b>
            </label>
          </div>
        </section>

        <section className="lobby-heroes">
          <h2>Choose your heroes</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            Each player claims one or more heroes. Make your own in the{' '}
            <a href="#/workshop" className="link">
              Workshop
            </a>
            .
          </p>
          <div className="hero-cards">
            {Object.values(HEROES).map((h) => {
              const owner = room.claims[h.id];
              const ownerP = room.players.find((p) => p.id === owner);
              const mine = owner === me.id;
              return (
                <motion.div key={h.id} className={`hero-card ${mine ? 'mine' : ''} ${owner && !mine ? 'taken' : ''}`} style={{ ['--hc' as string]: h.color }} whileHover={{ y: -3 }}>
                  <div className="hero-card-top">
                    <Emblem heroId={h.id} size={64} />
                    <div>
                      <h3>{h.name}</h3>
                      <div className="muted">
                        {h.title} · <Icon name={h.form} size={13} /> {h.form}
                      </div>
                    </div>
                  </div>
                  <p className="hero-blurb">{h.blurb}</p>
                  <div className="hero-stats">
                    {(['hp', 'dex', 'atk', 'def'] as const).map((k) => (
                      <div key={k} className={`hs hs-${k}`}>
                        <Icon name={k} size={14} />
                        <b>{h.stats[k]}</b>
                        <span>{{ hp: 'Health', dex: 'Dexterity', atk: 'Attack', def: 'Defense' }[k]}</span>
                      </div>
                    ))}
                  </div>
                  <div className="hero-meta">
                    <Tip content={<><b>Initiative die</b>The six faces {h.name} rolls for turn order at the start of each battle.</>}>
                      <span className="hm-ini">
                        Initiative
                        <span className="mono">{h.initiative.join(' ')}</span>
                      </span>
                    </Tip>
                    <Tip content={<><b>Co-op complexity</b>How demanding {h.name} is to play well in a group: 1 simple, 4 demanding.</>}>
                      <span className="hm-cx">
                        Co-op <Pips n={h.complexity.coop} max={4} cls="tiny complexity" />
                      </span>
                    </Tip>
                    <Tip content={<><b>Solo complexity</b>How demanding {h.name} is to play well alone: 1 simple, 4 demanding.</>}>
                      <span className="hm-cx">
                        Solo <Pips n={h.complexity.solo} max={4} cls="tiny complexity" />
                      </span>
                    </Tip>
                  </div>
                  <div className="hero-innate">
                    <b>{h.innate.name}</b> — {h.innate.text}
                  </div>
                  <div className="hero-skills">
                    {h.skills
                      .filter((s) => s.starting)
                      .map((s) => (
                        <div key={s.id} className="hero-skill">
                          <span>{s.name}</span>
                          <HeroDieFaces die={s.die} color={h.color} />
                        </div>
                      ))}
                  </div>
                  <div className="hero-card-foot">
                    {owner && !mine ? (
                      <span className="claimed-by">
                        <span className="dot" style={{ background: ownerP?.color }} /> {ownerP?.name ?? 'Someone'}
                      </span>
                    ) : (
                      <span className="muted">{mine ? 'You’re playing this hero' : 'Unclaimed'}</span>
                    )}
                    {!(owner && !mine && ownerP?.connected) && (
                      <Tip content={owner && !mine ? <><b>Take over</b>{ownerP?.name ?? 'Their player'} is disconnected; you can run this hero until they’re back.</> : null}>
                        <button className={`btn ${mine ? '' : 'primary'}`} onClick={() => send({ t: 'claim', heroDefId: h.id, claim: !mine })}>
                          {mine ? 'Release' : owner ? 'Take over' : 'Claim'}
                        </button>
                      </Tip>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
          <div className="start-row">
            <span className="muted">
              {seats === 0 ? 'Nobody has claimed a hero yet.' : `${seats} hero${seats > 1 ? 'es' : ''} ready.`}{' '}
              {!isHost && 'Waiting for the host to start.'}
            </span>
            <button className="btn primary big" disabled={!isHost || seats === 0} onClick={() => send({ t: 'start-game' })}>
              <Icon name="flag" /> {adventure ? 'Start adventure' : 'Start sandbox battle'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
