/**
 * Which sound each game event plays. Pure functions (no Web Audio), so they are testable
 * in Node; audio.ts turns the cues into sound.
 */
import type { SimEvent } from '../rules/index.ts';

/** A minor pentatonic, two octaves (Hz). Perfect drops climb it as the streak grows. */
export const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99] as const;

export type CueName = 'land' | 'perfect' | 'crash' | 'powerup' | 'fanfare' | 'boom' | 'end';
export interface Cue { cue: CueName; note?: number }

/** Note for a drop with the given perfect streak (0 = no streak). */
export function landNote(streak: number): number {
  const i = Math.max(0, Math.min(SCALE.length - 1, Math.floor(streak)));
  return SCALE[i]!;
}

/** Sound cues for the events of one tick. */
export function cuesFor(evs: readonly SimEvent[]): Cue[] {
  const out: Cue[] = [];
  for (const e of evs) {
    switch (e.type) {
      case 'cut': out.push({ cue: 'crash' }); break;
      case 'place':
        out.push(e.perfect ? { cue: 'perfect', note: landNote(e.streak) } : { cue: 'land', note: landNote(0) });
        if (e.grew) out.push({ cue: 'powerup' });
        if (e.slab.gold) out.push({ cue: 'fanfare' });
        break;
      case 'miss': out.push({ cue: 'boom' }); break;
      case 'end': out.push({ cue: 'end' }); break;
    }
  }
  return out;
}

export type Section = 'chill' | 'groove' | 'action';

/** Song form in a match, one entry per bar (24 bars ≈ 51 s at 112 BPM), then it loops. */
const FORM: readonly Section[] = [
  ...Array<Section>(4).fill('chill'),
  ...Array<Section>(8).fill('groove'),
  ...Array<Section>(8).fill('action'),
  ...Array<Section>(4).fill('chill'),
];

/** Section that plays at a bar. The menu stays chill; from floor 40 it is always action. */
export function sectionAt(bar: number, mode: 'menu' | 'play', intensity: 1 | 2): Section {
  if (mode === 'menu') return 'chill';
  if (intensity === 2) return 'action';
  return FORM[bar % FORM.length]!;
}

/** True in the bar right before the action starts: a noise riser builds into it. */
export function riserBar(bar: number, mode: 'menu' | 'play'): boolean {
  if (mode === 'menu') return false;
  const i = bar % FORM.length;
  return FORM[i] !== 'action' && FORM[(i + 1) % FORM.length] === 'action';
}

/** Floor from which the music stays in the action section (the speed is close to its cap). */
export const ACTION_FLOOR = 40;

/** Music layers: 1 normal, 2 from ACTION_FLOOR on (forces the action section). */
export function musicIntensity(floor: number): 1 | 2 {
  return floor >= ACTION_FLOOR ? 2 : 1;
}
