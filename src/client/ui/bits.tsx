import { useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import type { DieDef, Face } from '../../content/schema';
import { HEROES, FOES } from '../../content';
import { Icon } from './icons';
import { Tip } from './Tip';

/** Round emblem chip for a hero or foe: its token image if it has one, else the original geometric art. */
export function Emblem({
  heroId,
  foeId,
  hero: heroDef,
  foe: foeDef,
  size = 40,
  dim = false,
}: {
  heroId?: string;
  foeId?: string;
  /** Draw from a definition directly (e.g. an unsaved Workshop draft). */
  hero?: { color: string; emblem: string; art?: string };
  foe?: { points: number; emblem: string; art?: string };
  size?: number;
  dim?: boolean;
}) {
  const h = heroDef ?? (heroId ? HEROES[heroId] : undefined);
  const f = foeDef ?? (foeId ? FOES[foeId] : undefined);
  const color = h?.color ?? (f ? (f.points >= 20 ? '#ff7a59' : f.points >= 5 ? '#e0565b' : '#c9636a') : '#888');
  const icon = h?.emblem ?? f?.emblem ?? 'dice';
  const art = h?.art ?? f?.art;
  const [broken, setBroken] = useState<string | null>(null);
  const showArt = art && broken !== art;
  return (
    <span
      className={`emblem ${f ? 'foe' : 'hero'} ${dim ? 'dim' : ''} ${showArt ? 'has-art' : ''}`}
      style={{ width: size, height: size, ['--ec' as string]: color }}
    >
      {showArt ? (
        <img src={artUrl(art)} alt="" draggable={false} onError={() => setBroken(art)} />
      ) : (
        <Icon name={icon} size={size * 0.52} stroke={1.7} />
      )}
    </span>
  );
}

export const artUrl = (id: string) => `/api/art/${id}`;

function faceIcon(face: Face): { icon: string; label: string; cls: string } {
  switch (face.kind) {
    case 'atk':
      return { icon: 'atk', label: String(face.value), cls: 'f-atk' };
    case 'def':
      return { icon: 'def', label: String(face.value), cls: 'f-def' };
    case 'snag':
      return { icon: 'snag', label: (face.count ?? 1) > 1 ? `×${face.count}` : '', cls: 'f-snag' };
    case 'blank':
      return { icon: '', label: '', cls: 'f-blank' };
    case 'ini':
      return { icon: '', label: String(face.value), cls: 'f-ini' };
    case 'skill':
      return { icon: face.icon, label: face.label, cls: 'f-skill' };
  }
}

export function faceText(face: Face): string {
  switch (face.kind) {
    case 'atk':
      return `${face.value} damage`;
    case 'def':
      return `${face.value} block`;
    case 'snag':
      return (face.count ?? 1) > 1 ? `${face.count} snags — bank into your fallback meter` : 'Snag — banks into your fallback meter';
    case 'blank':
      return 'Blank';
    case 'ini':
      return `Initiative ${face.value}`;
    case 'skill':
      return face.text;
  }
}

/** A single die face, drawn as a chunky rounded cube face. */
export function DieFace({ face, color, size = 46, kind }: { face: Face; color?: string; size?: number; kind?: string }) {
  const f = faceIcon(face);
  return (
    <span
      className={`die-face ${f.cls} k-${kind ?? face.kind}`}
      style={{ width: size, height: size, ['--dc' as string]: color ?? '#f2b544', fontSize: size * 0.34 }}
    >
      {f.icon && <Icon name={f.icon} size={size * (f.label ? 0.42 : 0.56)} stroke={2} />}
      {f.label && <b>{f.label}</b>}
    </span>
  );
}

/**
 * Animated die. When `rollKey` changes it tumbles through random faces and settles
 * on the real one (the tumble is cosmetic; results come from the server).
 */
export function Die({
  die,
  face,
  rollKey,
  color,
  size = 50,
  delay = 0,
}: {
  die: DieDef;
  face: Face;
  rollKey?: string | number | null;
  color?: string;
  size?: number;
  delay?: number;
}) {
  const [shown, setShown] = useState<Face>(face);
  const controls = useAnimationControls();
  const lastKey = useRef(rollKey);

  useEffect(() => {
    if (rollKey === lastKey.current) {
      setShown(face);
      return;
    }
    lastKey.current = rollKey;
    let i = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      if (i++ < 7) {
        setShown(die.faces[Math.floor(Math.random() * 6)]);
        setTimeout(tick, 60 + i * 12);
      } else setShown(face);
    };
    const start = setTimeout(tick, delay);
    controls.start({
      rotate: [0, -200, -340, -360],
      x: [-60, -18, 6, 0],
      y: [-24, 8, -6, 0],
      scale: [0.7, 1.08, 0.97, 1],
      transition: { duration: 0.75, delay: delay / 1000, ease: 'easeOut' },
    });
    return () => {
      cancelled = true;
      clearTimeout(start);
    };
  }, [rollKey, face, die, controls, delay]);

  return (
    <motion.span animate={controls} style={{ display: 'inline-flex' }}>
      <DieFace face={shown} color={color} size={size} kind={die.kind} />
    </motion.span>
  );
}

/** All six faces of a die, for tooltips and hero cards. */
export function HeroDieFaces({ die, color, size = 22 }: { die: DieDef; color?: string; size?: number }) {
  return (
    <Tip
      content={
        <>
          <b>{die.name}</b>
          {die.faces.map((f, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <DieFace face={f} color={color} size={20} kind={die.kind} />
              <span>{faceText(f)}</span>
            </div>
          ))}
        </>
      }
    >
      <span className="faces-row">
        {die.faces.map((f, i) => (
          <DieFace key={i} face={f} color={color} size={size} kind={die.kind} />
        ))}
      </span>
    </Tip>
  );
}

export function HpBar({ hp, max, color = 'var(--ok)' }: { hp: number; max: number; color?: string }) {
  return (
    <span className="hpbar">
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < hp ? 'on' : ''} style={{ ['--hpc' as string]: color }} />
      ))}
    </span>
  );
}

export function Pips({ n, max, cls = '' }: { n: number; max: number; cls?: string }) {
  return (
    <span className={`pips ${cls}`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < n ? 'on' : ''} />
      ))}
    </span>
  );
}
