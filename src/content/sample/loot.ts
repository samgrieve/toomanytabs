/**
 * PLACEHOLDER loot, original to this project, used only to test the day
 * cycle. Loot isn't applied by the engine yet: use its text by hand.
 */
import type { LootDef } from '../schema';

const item = (id: string, name: string, text: string, rare = false): LootDef => ({ id, version: 'v0-placeholder', name, rare, text });

export const SAMPLE_LOOT: LootDef[] = [
  item('placeholder-bandage', 'Placeholder Bandage', 'Discard: heal 2.'),
  item('placeholder-whetstone', 'Placeholder Whetstone', 'Discard: +1 damage on your next attack.'),
  item('placeholder-rope', 'Placeholder Rope', 'Discard: move 2 spaces.'),
  item('placeholder-charm', 'Placeholder Charm', 'Discard: reroll one die.'),
  item('placeholder-tonic', 'Placeholder Tonic', 'Discard: gain 2 Buff HP.'),
  item('placeholder-crown', 'Placeholder Crown', 'Discard: gain 3 Buff HP and heal 3.', true),
  item('placeholder-lantern', 'Placeholder Lantern', 'Discard: deal 2 damage to every foe.', true),
];
