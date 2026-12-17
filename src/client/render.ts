/**
 * Renderer: el mismo look del build de Godot (fondo con rayas diagonales, bloques con
 * degradé y borde claro arriba, pedazos que caen girando, destellos en los perfectos).
 * Solo lee el estado: nada de lo que pasa acá cambia la partida, así que acá sí se
 * puede usar Math.* y azar.
 */
import type { GameState, SimEvent, Slab } from '../rules/index.ts';

const FONT = '"Open Sans","Segoe UI",system-ui,sans-serif';
/** gravedad y vida de los pedazos (Debris en Godot) */
const GRAVITY = 2600;
const DEBRIS_LIFE = 1.6;

interface Piece { x: number; y: number; w: number; vx: number; vy: number; rot: number; vr: number; life: number; c: string }
interface Fx { x: number; y: number; w: number; life: number; c: string; txt: string; ring: boolean }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; c: string }

/** Color de un piso: el tono avanza un poco con cada piso. */
export function blockColor(hue: number, floor: number, gold: boolean, light = 0): string {
  if (gold) return `hsl(45 92% ${58 + light}%)`;
  const h = (hue + floor * 5) % 360;
  return `hsl(${h} 62% ${54 + light}%)`;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private W = 0; private H = 0; private dpr = 1;
  /** escala del campo de 720 px de ancho a la pantalla */
  private k = 1;
  private camY = 0;
  private pieces: Piece[] = [];
  private fx: Fx[] = [];
  private sparks: Spark[] = [];
  private shake = 0;
  private squash = 0;
  private flash = 0;
  private t = 0;
  /** pisos de la torre (copia para dibujar; la base es el piso 0) */
  private tower: Slab[] = [];

  constructor(private cv: HTMLCanvasElement) {
    this.ctx = cv.getContext('2d', { alpha: false })!;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2.5);
    this.W = this.cv.clientWidth; this.H = this.cv.clientHeight;
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
  }

  reset(s: GameState) {
    this.pieces = []; this.fx = []; this.sparks = [];
    this.shake = 0; this.squash = 0; this.flash = 0;
    this.tower = [s.top];
    this.camY = this.camTarget(s);
  }

  onEvents(evs: SimEvent[], s: GameState) {
    const r = s.rules;
    for (const e of evs) {
      switch (e.type) {
        case 'place': {
          this.tower.push(e.slab);
          if (this.tower.length > 80) this.tower.shift();
          this.squash = 1;
          const y = this.slabY(e.slab.floor, s);
          if (e.perfect) {
            this.fx.push({ x: e.slab.x, y, w: e.slab.w, life: 1, c: '#ffffff', txt: e.streak >= 2 ? `PERFECT x${e.streak}` : 'PERFECT', ring: true });
            this.flash = Math.max(this.flash, 0.35);
          }
          if (e.grew) this.fx.push({ x: e.slab.x, y: y - 50, w: 0, life: 1.1, c: '#c5f04a', txt: `+${r.growAmount}`, ring: false });
          if (e.slab.gold) {
            this.burst(e.slab.x, y, e.slab.w, 'hsl(45 95% 65%)', 40);
            this.fx.push({ x: e.slab.x, y: y - 90, w: 0, life: 1.4, c: 'hsl(45 95% 65%)', txt: `${e.slab.floor}!`, ring: false });
          } else if (e.perfect) this.burst(e.slab.x, y, e.slab.w, '#ffffff', 14);
          break;
        }
        case 'cut':
          this.drop(e.x, this.slabY(e.floor, s), e.w, e.side, blockColor(s.hue, e.floor, false));
          this.shake = Math.max(this.shake, 0.18);
          break;
        case 'miss':
          this.drop(e.x, this.slabY(e.floor, s), e.w, e.x > s.top.x ? 1 : -1, blockColor(s.hue, e.floor, false));
          this.shake = 0.6;
          this.flash = 0.5;
          break;
      }
    }
  }

  private drop(x: number, y: number, w: number, side: number, c: string) {
    this.pieces.push({
      x, y, w, c, life: DEBRIS_LIFE,
      vx: side * (120 + Math.random() * 140), vy: -(120 + Math.random() * 140),
      rot: 0, vr: side * (2.5 + Math.random() * 3.5),
    });
  }

  private burst(x: number, y: number, w: number, c: string, n: number) {
    for (let i = 0; i < n; i++) {
      this.sparks.push({ x: x + (Math.random() - 0.5) * w, y, vx: (Math.random() - 0.5) * 300, vy: -150 - Math.random() * 450, life: 0.6 + Math.random() * 0.5, c });
    }
  }

  /** y del borde de arriba del piso `floor` en coordenadas del campo */
  private slabY(floor: number, s: GameState): number {
    return s.rules.baseY - floor * s.rules.blockH;
  }

  private viewH(): number {
    return this.H / this.k;
  }

  /** La cámara deja el bloque que se mueve a mitad de pantalla (la base sigue hasta abajo). */
  private camTarget(s: GameState): number {
    return this.slabY(s.floor + 1, s) - this.viewH() * 0.5;
  }

  draw(s: GameState, dtS: number) {
    const c = this.ctx, r = s.rules;
    this.t += dtS;
    this.k = Math.min(this.W / r.fieldW, this.H / 900);
    const k = this.k, vh = this.viewH();
    const ox = (this.W / k - r.fieldW) / 2;
    this.camY += (this.camTarget(s) - this.camY) * Math.min(1, dtS * 6);
    this.shake = Math.max(0, this.shake - dtS * 1.6);
    this.squash = Math.max(0, this.squash - dtS * 5);
    this.flash = Math.max(0, this.flash - dtS * 2);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.background(s);

    const sh = this.shake * this.shake * 14;
    c.setTransform(this.dpr * k, 0, 0, this.dpr * k, 0, 0);
    c.translate(ox + (Math.random() - 0.5) * sh, -this.camY + (Math.random() - 0.5) * sh);

    // torre: la base sigue hasta abajo de la pantalla
    const base = this.tower[0]!;
    const bottom = this.camY + vh + 40;
    for (let y = r.baseY; y < bottom; y += r.blockH) {
      const depth = (y - r.baseY) / r.blockH;
      this.block(base.x, y, base.w, blockColor(s.hue, -1 - depth, false, -Math.min(30, depth * 3)), false);
    }
    for (let i = 1; i < this.tower.length; i++) {
      const b = this.tower[i]!;
      const y = this.slabY(b.floor, s);
      if (y > bottom || y < this.camY - r.blockH) continue;
      const isTop = i === this.tower.length - 1;
      const sq = isTop ? this.squash * 0.12 : 0;
      this.block(b.x, y + r.blockH * sq, b.w * (1 + sq * 0.5), blockColor(s.hue, b.floor, b.gold), b.gold, 1 - sq);
    }

    // bloque que se mueve
    if (!s.ended) {
      const y = this.slabY(s.floor + 1, s);
      // guía: sombra de dónde caería
      c.fillStyle = 'rgba(255,255,255,0.06)';
      c.fillRect(s.mov.x - s.mov.w / 2, y + r.blockH, s.mov.w, 4);
      this.block(s.mov.x, y, s.mov.w, blockColor(s.hue, s.floor + 1, (s.floor + 1) % r.goldEvery === 0, 6), (s.floor + 1) % r.goldEvery === 0);
    }

    // pedazos que caen
    for (const p of this.pieces) {
      p.vy += GRAVITY * dtS; p.x += p.vx * dtS; p.y += p.vy * dtS; p.rot += p.vr * dtS; p.life -= dtS;
      c.save();
      c.translate(p.x, p.y + r.blockH / 2);
      c.rotate(p.rot);
      c.globalAlpha = Math.max(0, Math.min(1, p.life / 0.4));
      this.block(0, -r.blockH / 2, p.w, p.c, false);
      c.restore();
    }
    this.pieces = this.pieces.filter(p => p.life > 0);

    for (const p of this.sparks) {
      p.vy += 900 * dtS; p.x += p.vx * dtS; p.y += p.vy * dtS; p.life -= dtS;
      c.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
      c.fillStyle = p.c;
      c.fillRect(p.x - 3, p.y - 3, 6, 6);
    }
    c.globalAlpha = 1;
    this.sparks = this.sparks.filter(p => p.life > 0);

    for (const f of this.fx) {
      f.life -= dtS;
      const a = Math.max(0, Math.min(1, f.life * 1.6));
      c.globalAlpha = a;
      if (f.ring) {
        const g = (1 - f.life) * 26;
        c.strokeStyle = f.c; c.lineWidth = 4;
        c.strokeRect(f.x - f.w / 2 - g, f.y - g, f.w + g * 2, r.blockH + g * 2);
      }
      if (f.txt) {
        c.fillStyle = f.c;
        c.font = `800 40px ${FONT}`;
        c.textAlign = 'center';
        c.fillText(f.txt, f.x, f.y - 26 - (1 - f.life) * 50);
      }
    }
    c.globalAlpha = 1;
    this.fx = this.fx.filter(f => f.life > 0);

    if (this.flash > 0) {
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.fillStyle = `rgba(255,255,255,${this.flash * 0.35})`;
      c.fillRect(0, 0, this.W, this.H);
    }
  }

  /** Bloque con degradé, borde claro arriba y una línea oscura abajo (como block.gd). */
  private block(x: number, y: number, w: number, color: string, gold: boolean, hScale = 1) {
    const c = this.ctx, h = 56 * hScale, l = x - w / 2;
    c.fillStyle = color;
    c.fillRect(l, y, w, h);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    c.fillStyle = g;
    c.fillRect(l, y, w, h);
    c.fillStyle = gold ? 'rgba(255,250,210,0.85)' : 'rgba(255,255,255,0.45)';
    c.fillRect(l, y, w, 5);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(l, y + h - 3, w, 3);
  }

  /** Degradé del fondo (tono opuesto al de los bloques) con rayas diagonales que suben con la cámara. */
  private background(s: GameState) {
    const c = this.ctx, W = this.W, H = this.H;
    const h = (s.hue + 180 + s.floor * 2) % 360;
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `hsl(${h} 32% 26%)`);
    g.addColorStop(1, `hsl(${(h + 30) % 360} 30% 12%)`);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.save();
    c.strokeStyle = 'rgba(255,255,255,0.035)';
    c.lineWidth = 22 * this.k;
    const step = 64 * this.k;
    const off = ((-this.camY * this.k * 0.5) % step + step) % step;
    c.beginPath();
    for (let x = -H; x < W + H; x += step) { c.moveTo(x + off, 0); c.lineTo(x + off + H, H); }
    c.stroke();
    c.restore();
  }
}
