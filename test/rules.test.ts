import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type GameState, jitterFor, makeRules, maxTicks, newGame, replay, resultOf, RULES, speedFor, step, tap, validate } from '../src/rules/index.ts';
import { playBot } from '../tools/bot.ts';

/** Avanza hasta que el bloque que se mueve quede a `off` px de la torre (con signo) y suelta. */
function dropAt(s: GameState, off: number): void {
  for (let i = 0; i < 2000; i++) {
    const d = s.mov.x - s.top.x;
    const next = d + s.mov.dir * s.speed * s.rules.dt;
    // suelta en el tick en que pasa por `off`
    if ((d - off) * (next - off) <= 0 || d === off) { s.mov.x = s.top.x + off; tap(s); return; }
    step(s);
  }
  throw new Error('no llegó');
}

test('valores del build de Godot', () => {
  const r = RULES;
  assert.equal(r.blockH, 56);
  assert.equal(r.baseW, 420);
  assert.equal(r.travel, 380);
  assert.equal(speedFor(0, r), 420);
  assert.equal(speedFor(10, r), 530);
  assert.equal(newGame(1, makeRules({ speedJitter: 0 })).speed, 420);
  assert.equal(speedFor(1000, r), 950);
});

test('la semilla cambia la velocidad de cada piso hasta ±8 %', () => {
  let lo = 2, hi = 0;
  for (let f = 0; f < 500; f++) { const j = jitterFor(77, f, RULES); lo = Math.min(lo, j); hi = Math.max(hi, j); }
  assert.ok(lo >= 0.92 && hi <= 1.08 && hi - lo > 0.12, `${lo}..${hi}`);
  assert.notEqual(newGame(1, RULES).speed, newGame(2, RULES).speed);
});

test('el bloque va y viene entre centro ± 380 y alterna de lado', () => {
  const s = newGame(5, RULES);
  const first = s.mov.x;
  assert.equal(Math.abs(first - RULES.centerX), RULES.travel);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 600; i++) { step(s); lo = Math.min(lo, s.mov.x); hi = Math.max(hi, s.mov.x); }
  assert.ok(lo >= RULES.centerX - RULES.travel && hi <= RULES.centerX + RULES.travel);
  assert.ok(hi - lo > 2 * RULES.travel - 20, 'recorre todo');
  s.mov.x = s.top.x; tap(s);
  assert.equal(Math.sign(s.mov.x - RULES.centerX), -Math.sign(first - RULES.centerX), 'el siguiente sale del otro lado');
});

test('corte: lo que sobresale cae y el bloque queda con el ancho que apoyó', () => {
  const s = newGame(1, RULES, true);
  dropAt(s, 30);
  assert.equal(s.floor, 1);
  assert.equal(s.top.w, 390);
  assert.equal(s.top.x, RULES.centerX + 15);
  assert.equal(s.streak, 0);
  const cut = s.events!.find(e => e.type === 'cut');
  assert.ok(cut && cut.type === 'cut' && cut.w === 30 && cut.side === 1);
  assert.equal(s.mov.w, 390, 'el que sigue sale con el ancho nuevo');
});

test('perfecto a 10 px o menos: no corta y queda alineado; a 11 px corta', () => {
  const a = newGame(1, RULES, true);
  dropAt(a, 10);
  assert.equal(a.top.w, 420);
  assert.equal(a.top.x, RULES.centerX);
  assert.equal(a.perfects, 1);
  const b = newGame(1, RULES);
  dropAt(b, 11);
  assert.equal(b.top.w, 409);
  assert.equal(b.perfects, 0);
});

test('desde el 3.er perfecto seguido crece 14 px, nunca más que la base', () => {
  const s = newGame(1, RULES);
  dropAt(s, 100); // ancho 320
  dropAt(s, 0); dropAt(s, 0);
  assert.equal(s.top.w, 320, 'dos perfectos no agrandan');
  dropAt(s, 0);
  assert.equal(s.top.w, 334);
  dropAt(s, 0);
  assert.equal(s.top.w, 348);
  dropAt(s, 40); // corta: se corta la racha
  assert.equal(s.streak, 0);
  const full = newGame(1, RULES);
  for (let i = 0; i < 5; i++) dropAt(full, 0);
  assert.equal(full.top.w, 420, 'tope en el ancho de la base');
  assert.equal(full.grows, 0);
});

test('si no apoya nada termina la partida; puntaje = pisos', () => {
  const s = newGame(1, RULES, true);
  dropAt(s, 300); // ancho 120
  dropAt(s, 0);
  assert.equal(s.floor, 2);
  dropAt(s, -130);
  assert.ok(s.ended);
  assert.equal(s.endCause, 'miss');
  assert.equal(resultOf(s).floor, 2);
  assert.equal(tap(s), false, 'después de terminar, tocar no hace nada');
});

test('dorado cada 10 pisos', () => {
  const s = newGame(1, RULES);
  for (let i = 0; i < 20; i++) dropAt(s, 0);
  assert.equal(s.golds, 2);
  assert.ok(s.top.gold);
});

test('una partida no pasa de 60 minutos', () => {
  const s = newGame(1, makeRules({ maxMinutes: 0.05 }));
  while (!s.ended) step(s);
  assert.equal(s.tick, 180);
  assert.equal(s.endCause, 'time');
});

const bots = [
  { skill: 0.9, panic: 0, maxFloor: 80, rngSeed: 1 },
  { skill: 0.6, panic: 0.002, rngSeed: 2 },
  { skill: 0.3, panic: 0.01, rngSeed: 3 },
];

test('misma semilla y mismos toques: mismo resultado, bit por bit', () => {
  for (const seed of [1, 32, 123456789, 0xffffffff]) {
    for (const b of bots) {
      const taps = playBot(seed, b);
      const a = replay({ seed, taps });
      const c = replay({ seed, taps });
      assert.ok(a.ok && c.ok);
      assert.deepEqual(a.result, c.result);
    }
  }
});

test('el bot llega lejos y usa todas las reglas', () => {
  let maxFloor = 0, grows = 0, golds = 0, cuts = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const out = replay({ seed, taps: playBot(seed, bots[0]!) });
    assert.ok(out.ok);
    maxFloor = Math.max(maxFloor, out.result.floor);
    grows += out.result.grows; golds += out.result.golds; cuts += out.result.cutPx;
  }
  assert.ok(maxFloor >= 50, `piso máximo ${maxFloor}`);
  assert.ok(grows > 0 && golds > 0 && cuts > 0, 'faltan crecimientos, dorados o cortes');
});

test('el validador acepta la partida real y rechaza las trampas', () => {
  const seed = 32;
  const taps = playBot(seed, bots[1]!);
  const real = replay({ seed, taps });
  assert.ok(real.ok);
  const claim = { floor: real.result.floor, perfects: real.result.perfects, checksum: real.result.checksum };

  const ok = validate({ seed, taps }, claim);
  assert.ok(ok.ok && ok.checksumMatch === true);

  const reject = (input: unknown, c = claim) => {
    const r = validate(input, c);
    assert.equal(r.ok, false);
    return r.ok ? '' : r.reason;
  };
  assert.equal(reject({ seed, taps }, { ...claim, floor: claim.floor + 5 }), 'claim_mismatch');
  const other = validate({ seed: seed + 1, taps }, claim); // mismos toques con otra semilla
  assert.ok(!other.ok || other.checksumMatch === false);
  assert.equal(reject({ seed, taps: [...taps].reverse() }), 'taps_not_increasing');
  assert.equal(reject({ seed, taps: [-1] }), 'tap_out_of_range');
  assert.equal(reject({ seed, taps: [maxTicks(RULES)] }), 'tap_out_of_range');
  assert.equal(reject({ seed, taps: ['1'] }), 'bad_taps');
  assert.equal(reject({ seed: 1.5, taps }), 'bad_seed');
  assert.equal(reject({ seed, taps: new Array(RULES.maxTaps + 1).fill(0).map((_, i) => i) }), 'too_many_taps');
  // toques después de caerse
  const last = taps[taps.length - 1]!;
  assert.equal(reject({ seed, taps: [...taps, last + 30] }), 'taps_after_end');
  // correr un toque un tick cambia la partida
  const moved = [...taps]; moved[2] = moved[2]! + 1;
  const mv = validate({ seed, taps: moved }, claim);
  assert.ok(!mv.ok || mv.checksumMatch === false);
});

test('el replay entra holgado en el CPU de un Worker gratis (10 ms)', () => {
  const runs = [] as { seed: number; taps: number[] }[];
  for (let seed = 100; seed < 130; seed++) runs.push({ seed, taps: playBot(seed, bots[0]!) });
  const t0 = performance.now();
  for (const r of runs) replay(r);
  const per = (performance.now() - t0) / runs.length;
  console.log(`  replay promedio: ${per.toFixed(2)} ms`);
  assert.ok(per < 5, `${per} ms por partida`);
  // peor caso: una partida de 60 minutos
  const t1 = performance.now();
  replay({ seed: 1, taps: [] });
  const worst = performance.now() - t1;
  console.log(`  partida de 60 min: ${worst.toFixed(1)} ms`);
  assert.ok(worst < 50, `${worst} ms`);
});
