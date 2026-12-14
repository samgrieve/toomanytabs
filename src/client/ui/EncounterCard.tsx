import type { ReactNode } from 'react';
import type { EncounterDef, LootDef, RewardDef } from '../../content/schema';
import { Icon } from './icons';

/** "+1 progress · +1 training · 2 loot". Empty when there's nothing. */
export function rewardText(r: RewardDef | undefined): string {
  if (!r) return '';
  const out: string[] = [];
  if (r.progress) out.push(`+${r.progress} progress`);
  if (r.training) out.push(`+${r.training} training each`);
  if (r.loot) out.push(`${r.loot} loot`);
  if (r.rareLoot) out.push(`${r.rareLoot} rare loot`);
  return out.join(' · ');
}

export function threatText(threat: number | undefined): string {
  const t = threat ?? 1;
  return t === 1 ? 'Normal threat' : `Threat × ${t}`;
}

/**
 * An encounter card: title, text, choices and day rewards. `renderChoice`
 * adds controls under each choice (votes at the table).
 */
export function EncounterCard({
  card,
  chosen,
  foeName,
  renderChoice,
  battleThreat,
}: {
  card: EncounterDef;
  chosen?: number | null;
  foeName?: (id: string) => string;
  renderChoice?: (i: number) => ReactNode;
  /** Points for a choice's battle in this game, if known. */
  battleThreat?: (i: number) => number;
}) {
  const day = rewardText(card.rewards);
  return (
    <div className="enc-card">
      <div className="enc-head">
        <Icon name="flag" size={18} />
        <h3>{card.title || 'Untitled card'}</h3>
        {card.deck !== 'general' && <span className="chip tiny">{card.deck}</span>}
      </div>
      <p className="enc-story">{card.story || <span className="muted">Card text…</span>}</p>
      <ol className="enc-choices">
        {card.choices.map((c, i) => {
          const r = rewardText(c.rewards);
          return (
            <li key={i} className={`enc-choice ${chosen === i ? 'chosen' : ''} ${chosen != null && chosen !== i ? 'dim' : ''}`}>
              <div className="enc-choice-text">{c.text || <span className="muted">Choice text…</span>}</div>
              <div className="enc-choice-meta">
                {c.battle ? (
                  <span>
                    <Icon name="atk" size={13} /> {battleThreat ? `${battleThreat(i)} threat points` : threatText(c.threat)}
                    {c.foes?.length ? ` + ${c.foes.map((f) => foeName?.(f) ?? f).join(', ')}` : ''}
                  </span>
                ) : (
                  <span>
                    <Icon name="door" size={13} /> No battle
                  </span>
                )}
                {r && (
                  <span className="enc-reward">
                    <Icon name="star" size={13} /> {r}
                  </span>
                )}
              </div>
              {c.setup && <div className="enc-setup small">{c.setup}</div>}
              {renderChoice?.(i)}
            </li>
          );
        })}
      </ol>
      {day && (
        <div className="enc-day">
          <Icon name="crown" size={14} /> Day rewards: {day}
        </div>
      )}
    </div>
  );
}

export function LootCard({ loot, actions, small }: { loot: LootDef; actions?: ReactNode; small?: boolean }) {
  return (
    <div className={`loot-card ${loot.rare ? 'rare' : ''} ${small ? 'small' : ''}`}>
      <div className="loot-card-head">
        <Icon name={loot.rare ? 'crown' : 'lantern'} size={14} />
        <b>{loot.name || 'Unnamed loot'}</b>
        {loot.rare && <span className="chip tiny">Rare</span>}
      </div>
      <div className="loot-card-text">{loot.text}</div>
      {actions && <div className="loot-card-actions">{actions}</div>}
    </div>
  );
}
