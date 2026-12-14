/** Glossary used for tooltips everywhere a keyword appears. */
export interface Keyword {
  term: string;
  text: string;
  icon?: string;
}

export const KEYWORDS: Record<string, Keyword> = {
  dexterity: {
    term: 'Dexterity',
    icon: 'dex',
    text: 'Your budget each turn. Every space you move and every die you roll costs 1 Dexterity.',
  },
  attack: {
    term: 'Attack',
    icon: 'atk',
    text: 'How many Attack dice you can roll each turn. Attack dice are never spent.',
  },
  defense: {
    term: 'Defense',
    icon: 'def',
    text: 'How many Defense dice you can roll each turn, minus any Defense dice still sitting in your Ready slots.',
  },
  health: { term: 'Health', icon: 'hp', text: 'Lose your last point and you are knocked out (KO) for the rest of the battle.' },
  buff: {
    term: 'Buff HP',
    icon: 'ward',
    text: 'Temporary extra HP on top of Health. Damage takes it after Ready Defense dice and before Health, even piercing damage and attrition. Healing can’t restore it, and it’s lost at the end of battle or on a KO.',
  },
  snag: {
    term: 'Snag',
    icon: 'snag',
    text: 'A miss face. Snags are banked automatically in your Fallback meter (max 5) and fuel Fallback skills.',
  },
  fallback: {
    term: 'Fallback',
    icon: 'snag',
    text: 'Spend banked snags to use one Fallback skill per turn. A full meter can also awaken your innate.',
  },
  ready: {
    term: 'Ready slot',
    icon: 'def',
    text: 'Holds rolled Defense dice. Each one blocks that much incoming damage before Buff HP and Health. Piercing damage skips them. Cleared at the end of battle.',
  },
  stowed: {
    term: 'Stowed slot',
    text: 'Holds dice that carry over between battles until used.',
  },
  spent: { term: 'Spent', text: 'A used skill die. It comes back at the end of the battle.' },
  melee: { term: 'Melee', icon: 'melee', text: 'Can only target units in an orthogonally adjacent space.' },
  ranged: { term: 'Ranged', icon: 'ranged', text: 'Can target any unit on the board. Ranged foes never move.' },
  initiative: {
    term: 'Initiative',
    text: 'Turn order, top to bottom. Each hero rolls their own initiative die when a battle begins; foes use their printed value.',
  },
  attrition: {
    term: 'Attrition',
    icon: 'attrition',
    text: 'From round 6 onward, every unit loses 1 Health at the start of each round and may move diagonally.',
  },
  threat: {
    term: 'Threat',
    text: 'The point budget for a battle (day × party size). Foes are drawn from the 20, 5 and 1 point stacks, biggest first.',
  },
  queue: {
    term: 'Battle queue',
    text: 'Face-down foes waiting to join. At most 4 foes fight at once; the queue refills the board at the end of a round.',
  },
  ko: { term: 'Knocked out', text: 'Removed from the board for the rest of the battle. Ready dice and snags are lost.' },
  undo: {
    term: 'Undo',
    text: 'Anything can be taken back until dice are rolled or a hidden foe or card is revealed. Use Table tweak to fix mistakes after that.',
  },
  tweak: {
    term: 'Table tweak',
    text: 'Manual adjustments for house rules or mistakes. Every tweak is logged with who made it, and can be undone.',
  },
};
