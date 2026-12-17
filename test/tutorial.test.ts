import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTutorial, TutorialRun } from '../src/client/tutorial.ts';

test('tutorial fantasma: corte, perfecto, racha que agranda, y termina solo', () => {
  const p = planTutorial();
  assert.ok(p, 'no se encontró un plan de tutorial');
  assert.equal(p.steps.length, 4);
  const run = new TutorialRun(p);
  const seen: string[] = [];
  for (let i = 0; i < 4000 && !run.done; i++) {
    run.tick();
    for (const e of run.s.events!) {
      if (e.type === 'cut') seen.push('cut');
      if (e.type === 'place') seen.push(e.grew ? 'grow' : e.perfect ? 'perfect' : 'place');
      if (e.type === 'miss') seen.push('miss');
    }
    run.s.events!.length = 0;
  }
  assert.ok(run.done);
  assert.deepEqual(seen, ['cut', 'place', 'perfect', 'perfect', 'grow']);
  assert.ok(p.endTick / 60 < 16, `dura ${p.endTick / 60} s`);
});
