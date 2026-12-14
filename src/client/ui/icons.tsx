import type { CSSProperties } from 'react';
import { icons as LUCIDE_ICONS } from 'lucide';

/** Hand-drawn 24×24 icon set, original to this project. Stroke uses currentColor. */
const P: Record<string, string> = {
  atk: 'M5 19l4-4M7 21l-4-4M14.5 3.5L20.5 3.5L20.5 9.5L10 20L4 14Z',
  def: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  dex: 'M13 3L6 13h5l-1 8 8-11h-5z',
  hp: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  snag: 'M8 4c-2 0-3 1.5-3 3s1 3 3 3h7a3 3 0 0 1 0 6h-3M12 13l-3 3 3 3M17 4v4',
  spark: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19',
  ward: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z M12 8v8M8 10l8 4M16 10l-8 4',
  burst: 'M12 3l2 6 6-2-4 5 4 5-6-2-2 6-2-6-6 2 4-5-4-5 6 2z',
  thorn: 'M4 20C9 15 11 11 12 4c1 7 3 11 8 16M8 14l-3-1M16 14l3-1M10 9l-2-2M14 9l2-2',
  bark: 'M6 3v18M12 3c-1 4 1 6 0 9s1 6 0 9M18 3v18',
  lantern: 'M9 3h6M12 3v2M7 7h10l-1 11H8zM7 7c0-1 2-2 5-2s5 1 5 2M10 21h4M12 11v4',
  leaf: 'M5 19C5 10 10 5 20 4c-1 10-6 15-15 15zM5 19l8-8',
  claw: 'M6 4c3 3 4 7 3 12M11 3c3 4 3 9 1 14M16 4c2 4 2 9-1 13M5 20h12',
  arrow: 'M4 20L20 4M20 4h-6M20 4v6M4 20l2-5M4 20l5-2',
  fang: 'M4 6h16l-2 5-2-2-2 7-2-7-2 7-2-7-2 2z',
  boulder: 'M4 17l2-8 5-4 6 2 3 6-2 5H6z M9 12l3 2 3-2',
  flame: 'M12 21c-4 0-6-3-6-6 0-4 4-6 4-10 3 2 4 4 4 6 1-1 2-2 2-3 2 2 2 4 2 7 0 3-2 6-6 6z',
  tower: 'M6 21V8l-1-4h4v2h2V4h2v2h2V4h4l-1 4v13zM10 21v-5h4v5',
  crown: 'M3 18h18M4 18l-1-10 5 4 4-7 4 7 5-4-1 10',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  dice: 'M4 4h16v16H4z M8.5 8.5h.01M15.5 15.5h.01M12 12h.01',
  wrench: 'M14.5 4a4.5 4.5 0 0 0 4.9 6.3L20 11 11 20a2.1 2.1 0 0 1-3-3l9-9-.7-.6A4.5 4.5 0 0 0 14.5 4z',
  log: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-6 7-6s7 2.5 7 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2.4.6 4 2.6 4 6',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l4 4 10-10',
  hourglass: 'M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9',
  attrition: 'M12 3c3 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 3-6.5 6-11z',
  melee: 'M5 19l4-4M7 21l-4-4M14.5 3.5L20.5 3.5L20.5 9.5L10 20L4 14Z',
  ranged: 'M3 12h14M13 8l4 4-4 4M17 4c2 2 3 5 3 8s-1 6-3 8',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  door: 'M6 21V4h12v17M3 21h18M14 12h.01',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  bolt: 'M13 3L6 13h5l-1 8 8-11h-5z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  skull: 'M12 3a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8zM9 11h.01M15 11h.01M10 20v-2M14 20v-2',
  back: 'M15 5l-7 7 7 7',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1L9 21h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4z',
  wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  kindle: 'M12 21c-3 0-5-2-5-5 0-3 3-4 3-8 2 1 3 3 3 5 1-1 1-2 1-3 2 2 3 4 3 6 0 3-2 5-5 5z',
};

export type IconName = keyof typeof P | string;

/** Every icon id from this project's own set. */
export const ICON_NAMES = Object.keys(P);

// Lucide (ISC licence, https://lucide.dev): ids are stored as "lucide:<kebab-name>".
type LucideNode = [string, Record<string, string | number>][];
const kebab = (k: string) =>
  k
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
const LUCIDE: Record<string, LucideNode> = Object.fromEntries(
  Object.entries(LUCIDE_ICONS as unknown as Record<string, LucideNode>).map(([k, v]) => [`lucide:${kebab(k)}`, v]),
);
/** Every Lucide icon id, for the emblem picker's search. */
export const LUCIDE_NAMES = Object.keys(LUCIDE).sort();

const pick = (names: string) => names.split(' ').map((n) => `lucide:${n}`).filter((n) => LUCIDE[n]);
/** Hand-picked groups for the emblem picker. */
export const ICON_CATEGORIES: { name: string; icons: string[] }[] = [
  { name: 'Too Many Tabs', icons: ICON_NAMES },
  { name: 'Weapons and armour', icons: pick('sword swords axe hammer shield shield-half shield-plus bomb crosshair target pickaxe slice') },
  { name: 'Magic and elements', icons: pick('wand wand-sparkles sparkles flame zap snowflake droplet droplets wind tornado cloud-lightning sun moon star stars eye ghost orbit atom biohazard radiation') },
  { name: 'Creatures', icons: pick('bug bird cat dog fish rabbit rat snail squirrel turtle worm bone paw-print feather egg skull') },
  { name: 'Nature', icons: pick('leaf tree-pine tree-deciduous trees flower sprout mountain mountain-snow shell gem diamond clover cherry') },
  { name: 'Tools and things', icons: pick('crown key lock anchor compass map scroll book book-open pen-tool shovel wrench drill flask-conical flask-round test-tube lamp flashlight hourglass clock bell music guitar drum dices puzzle cog magnet ship sailboat rocket castle tent landmark') },
  { name: 'Body and spirit', icons: pick('heart heart-pulse brain hand hand-metal footprints smile angry frown') },
];

export function Icon({
  name,
  size = 18,
  stroke = 1.8,
  className,
  style,
  title,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  const lucide = LUCIDE[name];
  const d = P[name] ?? P.dice;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      {lucide ? lucide.map(([tag, attrs], i) => { const T = tag as 'path'; return <T key={i} {...(attrs as object)} />; }) : <path d={d} />}
    </svg>
  );
}
