/**
 * Jugador automático para pruebas: genera partidas realistas (perfectos, cortes,
 * rachas que agrandan el bloque y caídas) sin tocar el teléfono.
 */
import { canTap, newGame, step, tap } from '../src/rules/sim.ts';
import { type Rules, RULES, mulberry32 } from '../src/rules/index.ts';

export interface BotOpts {
  /** 0..1: qué tan cerca de la torre espera antes de soltar */
  skill: number;
  /** probabilidad por tick de soltar sin mirar */
  panic: number;
  /** tope de pisos (para que las partidas buenas no sean eternas en las pruebas) */
  maxFloor?: number;
  rngSeed: number;
}

export function playBot(seed: number, o: BotOpts, rules: Rules = RULES): number[] {
  const s = newGame(seed, rules);
  const rnd = mulberry32(o.rngSeed);
  const taps: number[] = [];
  // margen al que apunta en cada bloque: más hábil, más cerca
  let aim = pickAim(o, rnd);
  while (!s.ended) {
    const give = o.maxFloor !== undefined && s.floor >= o.maxFloor;
    const off = Math.abs(s.mov.x - s.top.x);
    if (canTap(s) && (give ? off >= Math.min(s.top.w, rules.travel - 10) : off <= aim || rnd() < o.panic)) {
      const t = s.tick;
      if (tap(s)) taps.push(t);
      aim = pickAim(o, rnd);
    }
    step(s);
  }
  return taps;
}

function pickAim(o: BotOpts, rnd: () => number): number {
  return 4 + rnd() * 120 * (1 - o.skill);
}
