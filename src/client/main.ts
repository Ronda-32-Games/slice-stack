/**
 * Cliente: entrada, bucle de pasos fijos, HUD y pantallas.
 * El toque se guarda y se aplica en el próximo tick, igual que en el replay
 * del servidor: tick N → tap() → step(). Solo se anotan los toques con efecto.
 */
import { compareResults, newGame, RULES, resultOf, step, tap, type GameState, type Result } from '../rules/index.ts';
import { API_URL, haptic, initTelegram, readTestMode, storage, tg } from './env.ts';
import { dailyAvailable, type DailyState, finishDaily, startDaily } from './api.ts';
import { makeTracker } from './track.ts';
import { makeSocial } from './social.ts';
import { Renderer } from './render.ts';
import { runSelftest } from './selftest.ts';
import { Sound } from './audio.ts';
import { cuesFor, musicIntensity } from './cues.ts';
import { planTutorial, type TutorialPlan, TutorialRun } from './tutorial.ts';
import { advance, START_ACC } from './clock.ts';
import { FrameStats, gpuName } from './framestats.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

initTelegram();
const mode = readTestMode();
const store = storage();
const rules = RULES;
const renderer = new Renderer($<HTMLCanvasElement>('c'));
const track = makeTracker(mode);
const sound = new Sound(store);
const social = makeSocial(store);

type Phase = 'menu' | 'loading' | 'tutorial' | 'playing' | 'ending' | 'paused' | 'result';
let phase: Phase = 'menu';
let s: GameState = newGame(mode.seed ?? 7, rules, true);
let taps: number[] = [];
let pendingTap = false;
let daily: { token: string; day: string } | null = null;
let startedAt = 0;
renderer.reset(s);

const DT = 1 / rules.tickHz;
const PAUSE_GAP_S = 1; // DEC-039: un salto de más de 1 s pausa sin descontar
const END_DELAY_MS = 900;
let acc = START_ACC(DT), last = performance.now();
let fps = 0, fpsMin = 999, frames = 0, fpsT = 0;
const frameStats = new FrameStats();
const gpu = mode.test ? gpuName() : '';

// ---- pantallas ----------------------------------------------------------
function show(id: string | null) {
  for (const o of ['menu', 'pause', 'result', 'selftest']) $(o).hidden = o !== id;
}

function newSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]!;
}

/** show a big GO! on the next real start (right after the demo) */
let goNext = false;
function showGo() {
  const g = $('go');
  g.hidden = true; void g.offsetWidth; g.hidden = false;
  setTimeout(() => { g.hidden = true; }, 1000);
}

function begin(seed: number) {
  s = newGame(seed, rules, true);
  taps = []; pendingTap = false; acc = START_ACC(DT); last = performance.now();
  fpsMin = 999; fps = 0; frameStats.reset();
  renderer.reset(s);
  if (goNext) { goNext = false; showGo(); }
  startedAt = Date.now();
  phase = 'playing';
  sound.setMode('play');
  show(null);
}

async function beginDaily() {
  if (!dailyAvailable(mode)) {
    $('m-note').textContent = mode.noRecord ? 'No Daily in test runs (seed).' : 'Open Slice Stack from Telegram to play the Daily.';
    return;
  }
  if (maybeTutorial(() => { void beginDaily(); })) return;
  phase = 'loading';
  $('m-note').textContent = 'Loading today’s Daily…';
  try {
    const r = await startDaily();
    if (!r.ok && r.reason === 'no_attempts') {
      phase = 'menu';
      $('m-note').textContent = 'No Daily attempts left today.';
      setDaily({ attemptsLeft: 0 } as DailyState);
      return;
    }
    if (!r.ok) throw new Error(r.reason);
    $('b-daily').textContent = `Daily · ${r.attemptsLeft} left`;
    daily = { token: r.token, day: r.day };
    $('m-note').textContent = '';
    begin(r.seed);
  } catch (e) {
    phase = 'menu';
    $('m-note').textContent = 'Could not reach the server. Try Practice.';
  }
}

function beginPractice() {
  daily = null;
  if (maybeTutorial(beginPractice)) return;
  track.add('practice_start');
  begin(mode.seed ?? newSeed());
}

// ---- tutorial fantasma (TASK-067 / DEC-058) -----------------------------
let tut: TutorialRun | null = null;
let afterTut: (() => void) | null = null;
let plan: TutorialPlan | null | undefined;
/** se muestra antes de la primera partida: si no hay marca en el teléfono ni en el servidor */
let tutorialSeen = mode.tutorial ? false : !!store.get<boolean>('ss.tutorial');
if (!mode.tutorial && track.on) void track.tutorialDone().then(d => { if (d) tutorialSeen = true; });
let forceTut = mode.tutorial;

/** Si corresponde, arranca el tutorial y guarda qué hacer al terminar. */
function maybeTutorial(next: () => void, force = false): boolean {
  if (!force && !forceTut && (tutorialSeen || mode.selftest)) return false;
  forceTut = false;
  if (plan === undefined) plan = planTutorial();
  if (!plan) return false;
  tut = new TutorialRun(plan);
  afterTut = next;
  s = tut.s;
  renderer.reset(s);
  acc = START_ACC(DT); last = performance.now();
  phase = 'tutorial';
  show(null);
  $('hud').hidden = true;
  $('tut').hidden = false;
  return true;
}

function endTutorial(skipped: boolean) {
  if (!tut) return;
  tut = null;
  $('tut').hidden = true;
  $('hud').hidden = false;
  if (!tutorialSeen) {
    tutorialSeen = true;
    store.set('ss.tutorial', true);
    track.tutorial(skipped ? 'tutorial_skip' : 'tutorial_done');
  }
  const next = afterTut;
  afterTut = null;
  if (next) { goNext = true; next(); } else { phase = 'menu'; show('menu'); }
}

const TUT = { cap: $('tut-cap'), finger: $('tut-finger'), go: $('tut-go') };
function tutorialFrame() {
  const t = tut!;
  TUT.cap.textContent = t.caption;
  // el dedo baja 0,5 s antes del toque y marca el toque con un destello
  const soon = t.nextTapIn !== null && t.nextTapIn < 500;
  TUT.finger.classList.toggle('press', soon || t.tapFlash > 0);
  TUT.finger.classList.toggle('flash', t.tapFlash > 0);
  TUT.finger.hidden = t.done;
  TUT.go.textContent = t.done ? 'Play!' : 'Skip demo';
  TUT.go.classList.toggle('ready', t.done);
}

/** Botón del Daily con los intentos que quedan (DEC-052: 3 por día). Siempre visible: sin datos dice "Daily". */
function setDaily(st: DailyState | null) {
  const b = $<HTMLButtonElement>('b-daily');
  if (!st) { b.disabled = false; b.textContent = 'Daily'; return; }
  b.disabled = st.attemptsLeft <= 0;
  b.textContent = st.attemptsLeft > 0 ? `Daily · ${st.attemptsLeft} left` : 'Daily · back tomorrow';
  const best = st.best ? `Today: ${st.best.floor} floors${st.rank ? ` · #${st.rank} of ${st.players}` : ''}` : '';
  $('m-daily').textContent = best;
}

async function refreshDaily() {
  if (!dailyAvailable(mode)) return setDaily(null);
  if (track.on) {
    const sess = await track.session();
    social.onSession(sess);
    return setDaily(sess?.daily ?? null);
  }
  // modo de prueba: sin sesión; si el servidor no responde, tocar Daily lo dice
  setDaily(null);
}

async function finish() {
  phase = 'result';
  sound.setMode('menu');
  const r = resultOf(s);
  show('result');
  const again = $<HTMLButtonElement>('b-again'), menu = $<HTMLButtonElement>('b-menu');
  // DEC-039: resultado protegido 0,8 s para que un toque tardío no lo cierre.
  again.disabled = menu.disabled = true;
  setTimeout(() => { again.disabled = menu.disabled = false; }, 800);

  $('r-floor').textContent = `${r.floor} ${r.floor === 1 ? 'floor' : 'floors'}`;
  $('r-line').replaceChildren(stat(r.perfects, r.perfects === 1 ? 'perfect' : 'perfects'), stat(r.bestStreak, 'best streak'));
  $('r-mode').textContent = daily ? `Daily ${daily.day}` : mode.noRecord ? 'Test run (no record)' : 'Practice';
  $('r-best').textContent = '';
  social.hideResult();

  if (daily) {
    $('r-best').textContent = 'Checking score…';
    again.hidden = true;
    try {
      const out = await finishDaily(daily.token, taps, r);
      if (out.ok && out.daily) {
        const d = out.daily;
        const friends = social.onDailyResult(out);
        // one fact per line: the result screen stays readable on a phone
        $('r-best').textContent = [
          'Score confirmed ✓',
          d.rank ? `#${d.rank} of ${d.players} today${friends}` : friends.replace(/^ · /, ''),
          out.improved || !d.best ? '' : `Best today: ${d.best.floor} floors`,
        ].filter(Boolean).join('\n');
        setDaily(d);
      } else {
        $('r-best').textContent = out.ok ? 'Score confirmed ✓' : `Score not accepted (${out.reason})`;
      }
    } catch {
      $('r-best').textContent = 'Could not send the score.';
    }
  } else {
    again.hidden = false;
    if (!mode.noRecord) savePracticeBest(r);
    track.practice(s.seed, taps.slice(), r, Date.now() - startedAt);
  }
}

/** One result chip: a big number over a short label. */
function stat(n: number, label: string): HTMLElement {
  const box = document.createElement('div');
  const big = document.createElement('b'); big.textContent = String(n);
  const sm = document.createElement('span'); sm.textContent = label;
  box.append(big, sm);
  return box;
}

function savePracticeBest(r: Result) {
  const best = store.get<{ floor: number; perfects: number }>('ss.best');
  const better = !best || compareResults(r, best) < 0;
  if (better) store.set('ss.best', { floor: r.floor, perfects: r.perfects });
  const b = better ? r : best!;
  $('r-best').textContent = better && best ? 'New best!' : `Best: ${b.floor} floors`;
}

// ---- entrada ------------------------------------------------------------
function onPress(e: Event) {
  // The demo is not a game: taps do nothing; only its button leaves it.
  if (phase === 'tutorial') { e.preventDefault(); return; }
  if (phase === 'playing') { pendingTap = true; e.preventDefault(); }
  else if (phase === 'paused') { phase = 'playing'; sound.setMode('play'); last = performance.now(); acc = START_ACC(DT); show(null); e.preventDefault(); }
}
$('c').addEventListener('pointerdown', e => { if (e.isPrimary) onPress(e); });
$('pause').addEventListener('pointerdown', onPress);
$('tut-go').addEventListener('click', () => { if (phase === 'tutorial') endTutorial(!tut?.done); });
addEventListener('keydown', e => { if (e.code === 'Space') onPress(e); });

$('b-practice').onclick = beginPractice;
$('b-daily').onclick = () => { void beginDaily(); };
$('b-again').onclick = () => (daily ? null : beginPractice());
$('b-menu').onclick = () => { phase = 'menu'; daily = null; show('menu'); };
$('b-st-close').onclick = () => { phase = 'menu'; show('menu'); };

// ---- privacidad (DEC-053, DEC-064; el borrado se pide al bot) ----------------------------
const PRIVACY_URL = new URL('privacy.html', location.href).href;
$('l-privacy').onclick = (e) => {
  e.preventDefault();
  const w = tg();
  if (w?.openLink) w.openLink(PRIVACY_URL); else open(PRIVACY_URL, '_blank');
};

// ---- canal público (redes → juego → canal) ------------------------------
const CHANNEL_URL = 'https://t.me/ronda32g';
$('r-channel').onclick = (e) => {
  e.preventDefault();
  const w = tg();
  if (w?.openTelegramLink) w.openTelegramLink(CHANNEL_URL); else open(CHANNEL_URL, '_blank');
};
// ---- sonido -------------------------------------------------------------
// Browsers only start audio after a tap: unlock on the first one, then music starts.
function unlockSound() {
  sound.unlock();
  if (phase !== 'playing') sound.setMode('menu');
}
document.addEventListener('pointerdown', unlockSound, { capture: true });
document.addEventListener('click', (e) => {
  unlockSound();
  if ((e.target as HTMLElement | null)?.closest('button, .links a')) sound.click();
}, { capture: true });
const soundLink = $('l-sound');
const soundLabel = () => { soundLink.textContent = `Sound: ${sound.enabled ? 'on' : 'off'}`; };
soundLabel();
soundLink.onclick = (e) => { e.preventDefault(); sound.setEnabled(!sound.enabled); soundLabel(); };

function pause() {
  if (phase !== 'playing') return;
  phase = 'paused';
  pendingTap = false;
  track.add('pause');
  sound.setMode('menu');
  show('pause');
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); sound.suspend(); } else sound.resume();
});

// ---- bucle --------------------------------------------------------------
function frame(now: number) {
  requestAnimationFrame(frame);
  let d = (now - last) / 1000;
  last = now;
  if (phase === 'tutorial' && tut) {
    const adv = advance(acc, d, DT); acc = adv.acc;
    for (let i = 0; i < adv.steps; i++) { tut.tick(); drainEvents(); }
    tutorialFrame();
  }
  if (phase === 'playing') {
    if (d > PAUSE_GAP_S) { pause(); d = 0; }
    const adv = advance(acc, d, DT); acc = adv.acc;
    for (let i = 0; i < adv.steps && !s.ended; i++) {
      if (pendingTap) {
        pendingTap = false;
        const t = s.tick;
        if (tap(s)) taps.push(t);
      }
      step(s);
      drainEvents();
    }
    if (mode.test) frameStats.record(d * 1000, adv.steps);
    sound.setIntensity(musicIntensity(s.floor));
    // deja ver caer el último bloque antes del resultado
    if (s.ended) { phase = 'ending'; setTimeout(() => { void finish(); }, END_DELAY_MS); }
    meter(d);
  }
  renderer.draw(s, Math.min(d, 0.1));
  hud();
}

function drainEvents() {
  const evs = s.events!;
  if (!evs.length) return;
  for (const e of evs) {
    if (e.type === 'place') haptic(e.perfect ? 'good' : 'tap');
    else if (e.type === 'miss') haptic('bad');
  }
  for (const c of cuesFor(evs)) sound.play(c);
  renderer.onEvents(evs, s);
  evs.length = 0;
}

function meter(d: number) {
  if (!mode.test || d <= 0) return;
  frames++; fpsT += d;
  if (fpsT >= 0.5) {
    const f = frames / fpsT;
    fps = fps ? fps * 0.7 + f * 0.3 : f;
    if (f < fpsMin) fpsMin = f;
    frames = 0; fpsT = 0;
  }
}

const H = { sc: $('h-sc'), st: $('h-st'), ms: $('ms') };
function hud() {
  H.sc.textContent = String(s.floor);
  H.st.textContent = s.streak >= 2 ? `PERFECT x${s.streak}` : '';
  if (mode.test) {
    H.ms.textContent = `fps ${fps.toFixed(0)} · min ${fpsMin === 999 ? '—' : fpsMin.toFixed(0)} · seed ${s.seed} · tick ${s.tick} · taps ${taps.length} · speed ${s.speed.toFixed(0)} · w ${s.top.w.toFixed(0)} · ${s.checksum.toString(16)}`;
    const f = frameStats.summary(), cv = $<HTMLCanvasElement>('c');
    H.ms.textContent += ` · ${f.hz}Hz · slow ${f.slow} · worst ${f.worstMs}ms · uneven ${f.uneven} · ${cv.width}x${cv.height}@${devicePixelRatio} · ${gpu}`;
  }
}

// Gancho para pruebas automáticas (solo en modo de prueba).
if (mode.test) {
  (globalThis as unknown as { __ss: unknown }).__ss = {
    get s() { return s; }, get taps() { return taps; }, get phase() { return phase; },
    press() { if (phase === 'playing') pendingTap = true; },
    sound,
  };
}

// ---- arranque -----------------------------------------------------------
$('ms').hidden = !mode.test;
void refreshDaily();
if (mode.selftest) {
  const r = runSelftest();
  $('st-out').textContent = r.text;
  $('selftest').querySelector('h1')!.textContent = r.pass ? 'Self-test PASS' : 'Self-test FAIL';
  show('selftest');
} else {
  show('menu');
}
requestAnimationFrame(frame);
