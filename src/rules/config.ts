import raw from './config.json';

export type RawConfig = typeof raw;

/** Parámetros ya pasados a ticks. */
export interface Rules extends RawConfig {
  dt: number;
  /** tope de una partida: después de esto termina sola (acota el replay del servidor) */
  maxRunTicks: number;
}

export const RULES_VERSION = raw.rulesVersion;

export function makeRules(overrides: Partial<RawConfig> = {}): Rules {
  const c = { ...raw, ...overrides } as RawConfig;
  return { ...c, dt: 1 / c.tickHz, maxRunTicks: Math.round(c.maxMinutes * 60 * c.tickHz) };
}

/** Reglas oficiales: las únicas que valen para Daily y desafíos. */
export const RULES: Rules = makeRules();

/** Tope de ticks de una partida oficial. */
export function maxTicks(r: Rules): number {
  return r.maxRunTicks;
}
