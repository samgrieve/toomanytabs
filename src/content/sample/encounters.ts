/**
 * PLACEHOLDER encounter cards, original to this project, used only to test the
 * day cycle. Replace them with your own cards in the Workshop.
 */
import type { EncounterDef } from '../schema';

export const SAMPLE_ENCOUNTERS: EncounterDef[] = [
  {
    id: 'placeholder-crossroads',
    version: 'v0-placeholder',
    title: 'Placeholder: Crossroads',
    deck: 'general',
    story: 'A test card. The road splits in two.',
    choices: [
      { text: 'Take the short road.', battle: true, threat: 1, rewards: { training: 1 } },
      { text: 'Take the long road.', battle: true, threat: 0.5, rewards: { loot: 1 } },
    ],
    rewards: { progress: 1 },
  },
  {
    id: 'placeholder-camp',
    version: 'v0-placeholder',
    title: 'Placeholder: Abandoned Camp',
    deck: 'general',
    story: 'A test card. Someone left in a hurry.',
    choices: [
      { text: 'Search the tents.', battle: true, threat: 1, rewards: { loot: 2 } },
      { text: 'Set an ambush.', battle: true, threat: 1, setup: 'Heroes may deploy anywhere on their side.', rewards: { training: 1 } },
      { text: 'Move on quietly.', battle: false, rewards: {} },
    ],
    rewards: { progress: 1 },
  },
  {
    id: 'placeholder-patrol',
    version: 'v0-placeholder',
    title: 'Placeholder: Patrol',
    deck: 'general',
    story: 'A test card. Boots on the road ahead.',
    choices: [{ text: 'Fight them.', battle: true, threat: 1.5, rewards: { training: 1, loot: 1 } }],
    rewards: { progress: 1 },
  },
  {
    id: 'placeholder-lone-path',
    version: 'v0-placeholder',
    title: 'Placeholder: Lone Path',
    deck: 'solo',
    story: 'A test card for solo games.',
    choices: [
      { text: 'Push on.', battle: true, threat: 1, rewards: { training: 1 } },
      { text: 'Rest a while.', battle: true, threat: 0.5, rewards: {} },
    ],
    rewards: { progress: 1 },
  },
];
