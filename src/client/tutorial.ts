/**
 * Tutorial "fantasma" de la primera partida (mismo criterio que Sum 32, TASK-067 / DEC-058).
 * Antes de la primera partida, un fantasma juega solo con el motor de verdad:
 *   1. suelta corrido → lo que sobresale se corta y cae;
 *   2. suelta justo arriba → PERFECT, no se corta nada;
 *   3. dos perfectos más → el bloque vuelve a crecer.
 * Un toque en cualquier momento lo corta y arranca la partida. Después no vuelve a salir
 * (queda en el teléfono y en el servidor), salvo con ?tutorial o startapp=tutorial.
 *
 * Los momentos de cada toque no están escritos a mano: se buscan simulando, así el
 * tutorial sigue andando aunque cambien las reglas.
 */
import { newGame, RULES, step, tap, type GameState, type Rules } from '../rules/index.ts';

export const TUTORIAL_SEED = 3;
export const tutorialRules = (): Rules => RULES;

export interface TutorialStep { tick: number; caption: string; after: string }
export interface TutorialPlan { seed: number; rules: Rules; steps: TutorialStep[]; endTick: number }

/** Juega los toques dados y devuelve el estado justo antes del tick `upTo`. */
function playTo(seed: number, rules: Rules, taps: number[], upTo: number): GameState {
  const s = newGame(seed, rules);
  let i = 0;
  while (s.tick < upTo && !s.ended) {
    if (i < taps.length && taps[i] === s.tick) { tap(s); i++; }
    step(s);
  }
  if (i < taps.length && taps[i] === s.tick) tap(s);
  return s;
}

/** Primer tick desde `from` en que el bloque queda a la distancia pedida de la torre. */
function find(seed: number, rules: Rules, taps: number[], from: number, ok: (off: number, w: number) => boolean): number | null {
  const s = playTo(seed, rules, taps, from);
  for (let k = 0; k < 900 && !s.ended; k++) {
    if (s.tick >= from && ok(Math.abs(s.mov.x - s.top.x), s.top.w)) return s.tick;
    step(s);
  }
  return null;
}

/** ticks entre un toque y el siguiente, para dejar leer el texto */
const GAP = 110;

function planFor(seed: number): TutorialPlan | null {
  const rules = tutorialRules();
  const taps: number[] = [];
  const steps: TutorialStep[] = [];
  const perfect = (off: number) => off <= rules.perfectTol / 2;
  const a = find(seed, rules, taps, 60, off => off >= 70 && off <= 110);
  if (a === null) return null;
  taps.push(a);
  steps.push({ tick: a, caption: 'A block slides over the tower. Tap to drop it…', after: 'Off center: the part that hangs over gets sliced off.' });
  const b = find(seed, rules, taps, a + GAP, perfect);
  if (b === null) return null;
  taps.push(b);
  steps.push({ tick: b, caption: 'Now wait until it sits right on top…', after: 'PERFECT: nothing is cut.' });
  const c = find(seed, rules, taps, b + GAP, perfect);
  if (c === null) return null;
  taps.push(c);
  steps.push({ tick: c, caption: 'Perfects in a row…', after: 'Two in a row…' });
  const d = find(seed, rules, taps, c + 60, perfect);
  if (d === null) return null;
  taps.push(d);
  steps.push({ tick: d, caption: 'Two in a row…', after: 'Three in a row: the block grows back!' });
  return { seed, rules, steps, endTick: d + GAP };
}

/** Lo que el juego necesita para correrlo cuadro a cuadro. */
export class TutorialRun {
  readonly s: GameState;
  private i = 0;
  caption = '';
  /** ms hasta el próximo toque del fantasma (para animar el dedo); null si ya no hay */
  nextTapIn: number | null = null;
  tapFlash = 0;
  done = false;

  constructor(readonly plan: TutorialPlan) {
    this.s = newGame(plan.seed, plan.rules, true);
    this.caption = plan.steps[0]!.caption;
  }

  /** Un tick: toca si le toca, avanza y actualiza el texto. */
  tick() {
    const s = this.s, st = this.plan.steps[this.i];
    if (this.done) return;
    if (st && s.tick === st.tick) {
      tap(s);
      this.tapFlash = 18;
      this.caption = st.after;
      this.i++;
    }
    step(s);
    if (this.tapFlash > 0) this.tapFlash--;
    const nx = this.plan.steps[this.i];
    // el texto del próximo paso aparece 1 s antes del toque, después de dejar leer el anterior
    const prev = this.plan.steps[this.i - 1];
    if (nx && prev && nx.tick - s.tick === 60 && nx.tick - prev.tick > 90) this.caption = nx.caption;
    this.nextTapIn = nx ? ((nx.tick - s.tick) * 1000) / s.rules.tickHz : null;
    if (!nx && s.tick >= this.plan.endTick) { this.done = true; this.caption = 'Your turn! Tap to start.'; }
  }
}

/** Plan del tutorial; si con la semilla de siempre no salen los pasos (reglas nuevas), prueba otras. */
export function planTutorial(): TutorialPlan | null {
  for (const seed of [TUTORIAL_SEED, 7, 1, 11, 21]) {
    const p = planFor(seed);
    if (p) return p;
  }
  return null;
}
