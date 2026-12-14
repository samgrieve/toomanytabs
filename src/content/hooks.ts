/**
 * Coded custom abilities ("hooks"). Each entry appears in the Workshop's effect
 * list as a named option, with its own number fields, and the engine runs it
 * through the `hook` effect op.
 *
 * To add one: describe it in words in the Workshop (it saves as a Draft and
 * shows up under "Needs coding"), then it gets a catalogue entry here, engine
 * code in src/engine/rules.ts and a test.
 */
export interface HookDef {
  id: string;
  /** Name shown in the editor's effect list, e.g. "Push a foe back". */
  name: string;
  /** What it does, with {param} placeholders. */
  text: string;
  params: { key: string; label: string; kind: 'number' | 'text' | 'boolean'; default: number | string | boolean }[];
  /** Where it can be used. */
  usedBy: ('hero-face' | 'hero-fallback' | 'foe-skill')[];
}

export const HOOKS: Record<string, HookDef> = {};
