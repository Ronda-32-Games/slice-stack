/**
 * Sound effects and music, synthesized with Web Audio: no audio files to download.
 *
 * Graph: sfx ─────────────┐
 *        music → duck ────┼→ master → limiter → speakers
 *        fx (echo + reverb) → music
 * Music is synthwave chill at 92 BPM in A minor, so the tuned sfx stay in key.
 * The duck gain dips the music under big hits without touching the music volume.
 * Browsers only allow sound after a tap, so nothing plays until unlock().
 */
import { type Cue, riserBar, sectionAt } from './cues.ts';

type Store = { get<T>(k: string): T | null; set(k: string, v: unknown): void };
export type MusicMode = 'off' | 'menu' | 'play';

const BPM = 92;               // laid-back synthwave tempo
const STEP = 60 / BPM / 4;   // one 16th note in seconds
const LOOKAHEAD = 0.12;      // schedule this far ahead (s)
// A minor synthwave loop, one chord per bar: Am7, Fmaj7, Cmaj7, G6 (Hz, low octave).
const CHORDS = [
  [110, 130.81, 164.81, 196],
  [87.31, 110, 130.81, 164.81],
  [130.81, 164.81, 196, 246.94],
  [98, 123.47, 146.83, 164.81],
] as const;
const ARP = [0, 1, 2, 3, 2, 1, 2, 3] as const;
// Lead for the action section: slow notes, one per quarter (A minor pentatonic, 0 = hold/rest).
const LEAD = [
  [659.25, 0, 587.33, 523.25],
  [523.25, 0, 0, 440],
  [587.33, 0, 659.25, 783.99],
  [659.25, 0, 0, 0],
] as const;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private duck!: GainNode;
  /** effect send: a dotted-8th echo and a long reverb, both back into the music bus */
  private fx!: GainNode;
  private noise!: AudioBuffer;
  private mode: MusicMode = 'off';
  private intensity: 1 | 2 = 1;
  private step = 0;
  private bar = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  enabled: boolean;

  constructor(private store: Store) {
    this.enabled = store.get<boolean>('ss.sound') ?? true;
  }

  /** Call from a tap: creates or resumes the audio context. */
  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try { this.build(new AC()); } catch { return; }
    }
    if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume();
  }

  private build(ctx: AudioContext) {
    this.ctx = ctx;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12;
    lim.attack.value = 0.003; lim.release.value = 0.25;
    lim.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.8 : 0;
    this.master.connect(lim);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.duck = ctx.createGain(); this.duck.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0; this.music.connect(this.duck);
    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.buildFx(ctx);
    this.applyMode();
  }

  private buildFx(ctx: AudioContext) {
    this.fx = ctx.createGain();
    // echo: dotted 8th with darkening repeats
    const delay = ctx.createDelay(1); delay.delayTime.value = STEP * 3;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2200;
    const echo = ctx.createGain(); echo.gain.value = 0.45;
    this.fx.connect(delay); delay.connect(tone); tone.connect(fb); fb.connect(delay); tone.connect(echo); echo.connect(this.music);
    // reverb: decaying stereo noise, about 2.5 s
    const len = Math.floor(ctx.sampleRate * 2.5);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.fx.connect(verb); verb.connect(wet); wet.connect(this.music);
  }

  /** Voice output: dry to the music bus plus an effect send. */
  private out(g: AudioNode, send = 0.5): void {
    g.connect(this.music);
    if (send > 0) {
      const s = this.ctx!.createGain(); s.gain.value = send;
      g.connect(s); s.connect(this.fx);
    }
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.store.set('ss.sound', on);
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
    if (on) this.unlock();
  }

  /** Pause all sound while the app is in the background. */
  suspend() { if (this.ctx?.state === 'running') void this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  setMode(m: MusicMode) {
    if (m === this.mode) return;
    this.mode = m;
    if (m !== 'play') this.intensity = 1;
    if (m === 'play') { this.step = 0; this.bar = 0; } // every match starts at the top of the song
    this.applyMode();
  }

  setIntensity(i: 1 | 2) { this.intensity = i; }

  private applyMode() {
    const ctx = this.ctx;
    if (!ctx) return;
    const vol = this.mode === 'play' ? 0.55 : this.mode === 'menu' ? 0.35 : 0;
    this.music.gain.setTargetAtTime(vol, ctx.currentTime, 0.4);
    if (this.mode === 'off') { if (this.timer) { clearInterval(this.timer); this.timer = null; } return; }
    if (!this.timer) {
      this.nextAt = ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.schedule(), 25);
    }
  }

  // ---- music --------------------------------------------------------------
  private schedule() {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') { this.nextAt = ctx.currentTime + 0.05; return; }
    while (this.nextAt < ctx.currentTime + LOOKAHEAD) {
      this.musicStep(this.bar, this.step, this.nextAt);
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
      this.nextAt += STEP;
    }
  }

  private musicStep(bar: number, s: number, t: number) {
    const ch = CHORDS[bar % 4]!;
    const mode = this.mode === 'play' ? 'play' : 'menu';
    const sec = sectionAt(bar, mode, this.intensity);
    const inGame = mode === 'play';
    const action = sec === 'action', groove = sec === 'groove';
    const root = ch[0]! / 2;

    // pad: always, with a slow filter sweep across the bar; it opens up in action
    if (s === 0) for (const f of ch) this.pad(f * 2, t, STEP * 16, action ? 2200 : groove ? 1500 : 1000);
    // arpeggio through the echo: 8ths in the menu and chill, 16ths later
    const arp16 = inGame && sec !== 'chill';
    if (arp16 || s % 2 === 0) {
      const n = ARP[(arp16 ? s : s >> 1) % ARP.length]!;
      this.pluck(ch[n]! * 4, t, inGame ? (action ? 0.05 : 0.045) : 0.04);
    }
    // sub: one long note per bar in the menu and chill
    if (sec === 'chill' && s === 0) this.sub(root, t, STEP * 15);
    if (!inGame) return;

    // drums: kick on 1 and 3, big reverb snare on 2 and 4
    if (sec !== 'chill' && (s === 0 || s === 8)) this.kick(t, action ? 0.38 : 0.32);
    if (sec === 'chill' && s === 0) this.kick(t, 0.2);
    if ((groove || action) && (s === 4 || s === 12)) this.snare(t);
    if (groove && s % 4 === 2) this.hat(t, 0.03);
    if (action && s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.045 : 0.025);
    if (action && s === 0 && sectionAt(bar - 1, mode, this.intensity) !== 'action') this.crashCymbal(t);

    // pulsing 8th-note bass, octave jumps in action
    if ((groove || action) && s % 2 === 0) this.bass(action && s % 4 === 2 ? root * 2 : root, t);

    // lead: long soft notes
    if (action && s % 4 === 0) {
      const f = LEAD[bar % 4]![s >> 2]!;
      if (f) this.lead(f, t, STEP * 7);
    }

    // build-up into the action
    if (riserBar(bar, mode) && this.intensity === 1) {
      if (s === 0) this.riser(t, STEP * 16);
      if (s >= 12 && s % 2 === 0) this.snare(t, 0.08 + (s - 12) * 0.025);
    }
  }

  private bass(f: number, t: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 4;
    lp.frequency.setValueAtTime(1100, t); lp.frequency.exponentialRampToValueAtTime(260, t + STEP * 1.6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + STEP * 1.9);
    for (const det of [-8, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + STEP * 2);
    }
    lp.connect(g); this.out(g, 0);
  }

  private sub(f: number, t: number, len: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.08);
    g.gain.setValueAtTime(0.18, t + len - 0.2); g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g); this.out(g, 0); o.start(t); o.stop(t + len + 0.05);
  }

  /** Soft bell-like pluck: triangle plus a quiet sine an octave up, sent to the echo. */
  private pluck(f: number, t: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(900, t + 0.25);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.32);
    const a = ctx.createOscillator(); a.type = 'triangle'; a.frequency.value = f;
    const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = f * 2;
    const bg = ctx.createGain(); bg.gain.value = 0.3;
    a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); this.out(g, 0.8);
    a.start(t); b.start(t); a.stop(t + 0.35); b.stop(t + 0.35);
  }

  /** Mellow detuned saw lead with a slow vibrato. */
  private lead(f: number, t: number, len: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1600;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.04, t + 0.06);
    g.gain.setValueAtTime(0.04, t + len * 0.6); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    const vib = ctx.createOscillator(), vg = ctx.createGain();
    vib.frequency.value = 5; vg.gain.value = 6; vib.connect(vg);
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      vg.connect(o.detune); o.connect(lp); o.start(t); o.stop(t + len + 0.05);
    }
    vib.start(t); vib.stop(t + len + 0.05);
    lp.connect(g); this.out(g, 0.7);
  }

  /** 80s snare: noise burst plus a short tone, mostly heard through the reverb. */
  private snare(t: number, vol = 0.16) {
    const ctx = this.ctx!;
    const g = ctx.createGain(); g.gain.value = 1; this.out(g, 1.1);
    this.noiseHit(t, 'bandpass', 1600, 0.22, vol, g);
    this.tone('triangle', 200, t, 0.08, vol * 0.5, g);
  }

  private crashCymbal(t: number) { this.noiseHit(t, 'highpass', 5000, 1.4, 0.08, this.music); }

  private riser(t: number, len: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.Q.value = 2;
    hp.frequency.setValueAtTime(400, t); hp.frequency.exponentialRampToValueAtTime(6000, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.07, t + len);
    src.connect(hp); hp.connect(g); this.out(g, 0.6); src.start(t); src.stop(t + len);
  }

  private pad(f: number, t: number, len: number, cutoff = 1000) {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(cutoff * 0.45, t);
    lp.frequency.linearRampToValueAtTime(cutoff, t + len * 0.5);
    lp.frequency.linearRampToValueAtTime(cutoff * 0.45, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.032, t + 0.5);
    g.gain.setValueAtTime(0.032, t + len - 0.3);
    g.gain.linearRampToValueAtTime(0, t + len + 0.2);
    lp.connect(g); this.out(g, 0.6);
    for (const det of [-10, 0, 10]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + len + 0.25);
    }
  }

  private kick(t: number, vol = 0.35) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g); g.connect(this.music); o.start(t); o.stop(t + 0.2);
  }

  private hat(t: number, vol: number) { this.noiseHit(t, 'highpass', 7000, 0.035, vol, this.music); }

  // ---- building blocks ----------------------------------------------------
  private tone(type: OscillatorType, f: number, t: number, len: number, vol: number, out: AudioNode, toF?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (toF) o.frequency.exponentialRampToValueAtTime(toF, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
  }

  private noiseHit(t: number, type: BiquadFilterType, f: number, len: number, vol: number, out: AudioNode, toF?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f, t);
    if (toF) flt.frequency.exponentialRampToValueAtTime(toF, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.2); src.stop(t + len + 0.02);
  }

  /** Small random pitch change so repeated sounds do not feel mechanical. */
  private vary(f: number) { return f * (1 + (Math.random() - 0.5) * 0.03); }

  private dip(t: number, len: number) {
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(0.35, t, 0.02);
    this.duck.gain.setTargetAtTime(1, t + len, 0.25);
  }

  private ready(): number | null {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return null;
    return this.ctx.currentTime;
  }

  // ---- effects ------------------------------------------------------------
  play(c: Cue) {
    const t = this.ready();
    if (t === null) return;
    const out = this.sfx, n = c.note ?? 440;
    switch (c.cue) {
      case 'land':
        this.tone('triangle', n * 2, t, 0.28, 0.24, out);
        this.tone('sine', n, t, 0.2, 0.12, out);
        break;
      case 'perfect':
        this.tone('triangle', n * 2, t, 0.3, 0.24, out);
        this.tone('sine', n * 4, t + 0.05, 0.22, 0.09, out);
        this.tone('sine', n * 6, t + 0.1, 0.2, 0.06, out);
        break;
      case 'boom':
        this.noiseHit(t, 'lowpass', 1400, 0.45, 0.4, out, 120);
        this.tone('sine', 110, t, 0.4, 0.32, out, 38);
        this.dip(t, 0.35);
        break;
      case 'crash': this.noiseHit(t, 'bandpass', this.vary(2600), 0.16, 0.3, out); break;
      case 'powerup':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone('triangle', f, t + i * 0.05, 0.16, 0.11, out));
        break;
      case 'fanfare':
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone('sawtooth', f, t + i * 0.09, 0.16, 0.07, out));
        this.tone('sawtooth', 1046.5, t + 0.27, 0.7, 0.08, out);
        this.tone('triangle', 523.25, t + 0.27, 0.7, 0.12, out);
        this.dip(t, 1);
        break;
      case 'end':
        [440, 329.63, 261.63, 220].forEach((f, i) => this.tone('triangle', f, t + i * 0.12, 0.5, 0.15, out));
        break;
    }
  }

  /** Short click for buttons. */
  click() {
    const t = this.ready();
    if (t !== null) this.tone('square', 1500, t, 0.035, 0.035, this.sfx);
  }
}
