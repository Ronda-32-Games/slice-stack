/**
 * Autotest de determinismo en el teléfono: rehace las partidas de referencia
 * (generadas en Node/V8) con el motor de este navegador y compara la huella.
 * En iPhone esto prueba JavaScriptCore contra el servidor.
 */
import { replay, RULES_VERSION } from '../rules/index.ts';
import golden from './golden.json';

export function runSelftest(): { pass: boolean; text: string } {
  const lines: string[] = [];
  let pass = true;
  const t0 = performance.now();
  for (const g of golden) {
    const r = replay({ seed: g.seed, taps: g.taps });
    const ok = r.ok && r.result.floor === g.expect.floor && r.result.perfects === g.expect.perfects
      && r.result.checksum === g.expect.checksum;
    pass &&= ok;
    const got = r.ok ? `floor ${r.result.floor} ${r.result.perfects}p ${r.result.checksum.toString(16)}` : r.reason;
    lines.push(`${ok ? 'OK  ' : 'FAIL'} seed ${g.seed}: ${got}${ok ? '' : ` (expected floor ${g.expect.floor} ${g.expect.perfects}p ${g.expect.checksum.toString(16)})`}`);
  }
  const ms = performance.now() - t0;
  const head = `Slice Stack selftest ${pass ? 'PASS' : 'FAIL'} · ${RULES_VERSION} · ${golden.length} runs in ${ms.toFixed(0)} ms`;
  return { pass, text: [head, ...lines, '', navigator.userAgent].join('\n') };
}
