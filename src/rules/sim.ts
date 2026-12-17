/**
 * La partida. Corre a pasos fijos de 1/60 s (ticks). La entrada del jugador es
 * solo "toqué en el tick N", así que una partida entera se describe con
 * (semilla, lista de ticks de toque). El teléfono la juega y el servidor la
 * rehace con este mismo archivo.
 *
 * Reglas (las del build de Godot, ver config.json):
 * - Un bloque va y viene arriba de la torre. Un toque lo suelta.
 * - Lo que sobresale del bloque de abajo se corta y cae. El que sigue sale con el ancho que quedó.
 * - Perfecto (a 10 px o menos): no se corta nada y queda alineado. Desde el 3.er perfecto
 *   seguido, cada perfecto agranda el bloque 14 px (nunca más ancho que la base).
 * - Si no apoya nada, se cae y termina la partida. Puntaje = pisos apilados.
 * - Cada piso sube la velocidad: 420 + 11 por piso, tope 950 px/s. Dorado cada 10 pisos.
 * - La semilla cambia los colores, el lado del primer bloque y un ±8 % de velocidad por piso:
 *   así cada Daily es otra torre (en Godot no había semilla; esto es nuevo).
 *
 * Solo usa + - * / y Math.abs/min/max/round: dan igual en todos los motores de JavaScript.
 */
import type { Rules } from './config.ts';
import { mix, mulberry32 } from './rng.ts';

export interface Slab {
  /** centro x */
  x: number;
  w: number;
  floor: number;
  gold: boolean;
}

export interface Mover {
  x: number;
  w: number;
  dir: 1 | -1;
}

export type SimEvent =
  | { type: 'place'; slab: Slab; perfect: boolean; streak: number; grew: boolean }
  | { type: 'cut'; x: number; w: number; floor: number; side: 1 | -1 }
  | { type: 'miss'; x: number; w: number; floor: number }
  | { type: 'end'; cause: 'miss' | 'time' };

export interface GameState {
  readonly rules: Rules;
  readonly seed: number;
  /** tono de arranque de la paleta (0..360): solo cambia los colores */
  readonly hue: number;
  /** lado del primer bloque: 1 sale por la derecha, -1 por la izquierda */
  readonly firstSide: 1 | -1;
  tick: number;
  /** pisos apilados sobre la base (el puntaje) */
  floor: number;
  /** el bloque de arriba de la torre */
  top: Slab;
  mov: Mover;
  speed: number;
  streak: number;
  bestStreak: number;
  perfects: number;
  grows: number;
  golds: number;
  taps: number;
  /** px cortados en toda la partida (métrica de diseño, no entra en la huella) */
  cutPx: number;
  ended: boolean;
  endCause: 'miss' | 'time' | null;
  /** huella de la partida: si el teléfono y el servidor no coinciden, cambia */
  checksum: number;
  /** null = no guardar eventos (servidor) */
  events: SimEvent[] | null;
}

export function newGame(seed: number, rules: Rules, withEvents = false): GameState {
  const rnd = mulberry32(seed >>> 0);
  const hue = Math.floor(rnd() * 360);
  const firstSide: 1 | -1 = rnd() < 0.5 ? 1 : -1;
  const top: Slab = { x: rules.centerX, w: rules.baseW, floor: 0, gold: false };
  const s: GameState = {
    rules, seed: seed >>> 0, hue, firstSide,
    tick: 0, floor: 0, top, mov: { x: 0, w: 0, dir: 1 }, speed: rules.startSpeed,
    streak: 0, bestStreak: 0, perfects: 0, grows: 0, golds: 0, taps: 0, cutPx: 0,
    ended: false, endCause: null, checksum: hashInt(0x811c9dc5, seed >>> 0), events: withEvents ? [] : null,
  };
  spawn(s);
  return s;
}

/** Velocidad base del bloque que se mueve sobre el piso `floor` (px/s), sin el ajuste de la semilla. */
export function speedFor(floor: number, r: Rules): number {
  return Math.min(r.maxSpeed, r.startSpeed + r.speedPerFloor * floor);
}

/** Ajuste de velocidad de la semilla para un piso: entre 1 - speedJitter y 1 + speedJitter. */
export function jitterFor(seed: number, floor: number, r: Rules): number {
  const u = (mix(seed, floor + 1) >>> 0) / 4294967296;
  return 1 + (u * 2 - 1) * r.speedJitter;
}

/** El bloque nuevo sale de un costado, alternando, y va hacia el centro. */
function spawn(s: GameState) {
  const r = s.rules;
  const side = (s.floor % 2 === 0 ? s.firstSide : -s.firstSide) as 1 | -1;
  s.speed = speedFor(s.floor, r) * jitterFor(s.seed, s.floor, r);
  s.mov = { x: r.centerX + side * r.travel, w: s.top.w, dir: (-side) as 1 | -1 };
}

// ---- huella -------------------------------------------------------------
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
function hashInt(h: number, v: number): number {
  h = Math.imul(h ^ (v & 0xff), 16777619);
  h = Math.imul(h ^ ((v >>> 8) & 0xff), 16777619);
  h = Math.imul(h ^ ((v >>> 16) & 0xff), 16777619);
  return Math.imul(h ^ (v >>> 24), 16777619) >>> 0;
}
/** Mezcla los bits exactos del float: detecta una diferencia en el último bit. */
function hashFloat(h: number, v: number): number {
  f64[0] = v;
  return hashInt(hashInt(h, u32[0]!), u32[1]!);
}

function emit(s: GameState, e: SimEvent) {
  if (s.events) s.events.push(e);
}

function end(s: GameState, cause: 'miss' | 'time') {
  s.ended = true;
  s.endCause = cause;
  s.checksum = hashInt(hashInt(s.checksum, s.floor), s.tick);
  emit(s, { type: 'end', cause });
}

export function canTap(s: GameState): boolean {
  return !s.ended;
}

/** Toque: suelta el bloque. Devuelve false si no tiene efecto (partida terminada). */
export function tap(s: GameState): boolean {
  if (!canTap(s)) return false;
  const r = s.rules, m = s.mov, t = s.top;
  s.taps++;
  s.checksum = hashFloat(hashInt(s.checksum, s.tick), m.x);
  const dx = m.x - t.x;
  const off = Math.abs(dx);

  if (off <= r.perfectTol) {
    s.perfects++;
    s.streak++;
    if (s.streak > s.bestStreak) s.bestStreak = s.streak;
    let w = m.w;
    let grew = false;
    if (s.streak >= r.streakToGrow && w < r.baseW) {
      w = Math.min(r.baseW, w + r.growAmount);
      s.grows++;
      grew = true;
    }
    place(s, t.x, w, true, grew);
    return true;
  }

  const overlap = m.w - off;
  if (overlap <= 0) {
    emit(s, { type: 'miss', x: m.x, w: m.w, floor: s.floor + 1 });
    end(s, 'miss');
    return true;
  }

  // Lo que sobresale cae del lado hacia donde se pasó.
  const side = (dx > 0 ? 1 : -1) as 1 | -1;
  const x = t.x + dx / 2;
  s.cutPx += off;
  emit(s, { type: 'cut', x: x + side * (overlap / 2 + off / 2), w: off, floor: s.floor + 1, side });
  s.streak = 0;
  place(s, x, overlap, false, false);
  return true;
}

function place(s: GameState, x: number, w: number, perfect: boolean, grew: boolean) {
  const r = s.rules;
  s.floor++;
  const gold = s.floor % r.goldEvery === 0;
  if (gold) s.golds++;
  s.top = { x, w, floor: s.floor, gold };
  s.checksum = hashFloat(hashFloat(hashInt(s.checksum, s.floor), x), w);
  emit(s, { type: 'place', slab: s.top, perfect, streak: s.streak, grew });
  spawn(s);
}

/** Avanza un tick: el bloque va y viene entre centro ± recorrido. */
export function step(s: GameState): void {
  if (s.ended) return;
  const r = s.rules, m = s.mov;
  s.tick++;
  m.x += m.dir * s.speed * r.dt;
  const hi = r.centerX + r.travel, lo = r.centerX - r.travel;
  if (m.x > hi) { m.x = hi - (m.x - hi); m.dir = -1; }
  else if (m.x < lo) { m.x = lo + (lo - m.x); m.dir = 1; }
  if (s.tick >= r.maxRunTicks) end(s, 'time');
}

export interface Result {
  rulesVersion: string;
  seed: number;
  /** pisos apilados: el puntaje */
  floor: number;
  perfects: number;
  bestStreak: number;
  grows: number;
  golds: number;
  taps: number;
  /** ancho del último bloque */
  width: number;
  /** px cortados en total */
  cutPx: number;
  cause: 'miss' | 'time';
  ticks: number;
  checksum: number;
}

export function resultOf(s: GameState): Result {
  return {
    rulesVersion: s.rules.rulesVersion,
    seed: s.seed,
    floor: s.floor,
    perfects: s.perfects,
    bestStreak: s.bestStreak,
    grows: s.grows,
    golds: s.golds,
    taps: s.taps,
    width: Math.round(s.top.w),
    cutPx: Math.round(s.cutPx),
    cause: s.endCause ?? 'miss',
    ticks: s.tick,
    checksum: s.checksum >>> 0,
  };
}

/** Ranking: pisos; desempatan los perfectos. */
export function compareResults(a: Pick<Result, 'floor' | 'perfects'>, b: Pick<Result, 'floor' | 'perfects'>): number {
  return b.floor - a.floor || b.perfects - a.perfects;
}
