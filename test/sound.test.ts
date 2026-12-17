import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_FLOOR, cuesFor, landNote, musicIntensity, riserBar, SCALE, sectionAt } from '../src/client/cues.ts';
import type { SimEvent } from '../src/rules/index.ts';

const slab = (floor: number, gold = false) => ({ x: 360, w: 300, floor, gold });

test('each game event maps to its sound cue', () => {
  const evs: SimEvent[] = [
    { type: 'cut', x: 0, w: 20, floor: 1, side: 1 },
    { type: 'place', slab: slab(1), perfect: false, streak: 0, grew: false },
    { type: 'place', slab: slab(2), perfect: true, streak: 1, grew: false },
    { type: 'place', slab: slab(3), perfect: true, streak: 3, grew: true },
    { type: 'place', slab: slab(10, true), perfect: true, streak: 4, grew: true },
    { type: 'miss', x: 0, w: 20, floor: 11 },
    { type: 'end', cause: 'miss' },
  ];
  assert.deepEqual(cuesFor(evs).map(c => c.cue),
    ['crash', 'land', 'perfect', 'perfect', 'powerup', 'perfect', 'powerup', 'fanfare', 'boom', 'end']);
});

test('perfect notes climb the scale with the streak and stop at the top', () => {
  assert.equal(landNote(0), SCALE[0]);
  assert.ok(landNote(3) > landNote(2));
  assert.equal(landNote(99), SCALE[SCALE.length - 1]);
  const p = cuesFor([{ type: 'place', slab: slab(4), perfect: true, streak: 3, grew: false }])[0]!;
  assert.equal(p.note, landNote(3));
});

test('in a match the music goes chill, groove, action and back to chill', () => {
  const at = (bar: number) => sectionAt(bar, 'play', 1);
  assert.deepEqual([0, 3].map(at), ['chill', 'chill']);
  assert.deepEqual([4, 11].map(at), ['groove', 'groove']);
  assert.deepEqual([12, 19].map(at), ['action', 'action']);
  assert.deepEqual([20, 23].map(at), ['chill', 'chill']);
  assert.equal(at(24), 'chill', 'the form loops');
});

test('the menu stays chill and high floors are always action', () => {
  assert.equal(sectionAt(14, 'menu', 1), 'chill');
  assert.equal(sectionAt(0, 'play', 2), 'action');
  assert.equal(musicIntensity(ACTION_FLOOR - 1), 1);
  assert.equal(musicIntensity(ACTION_FLOOR), 2);
});

test('a riser plays in the bar before the action starts', () => {
  assert.equal(riserBar(11, 'play'), true);
  assert.equal(riserBar(10, 'play'), false);
  assert.equal(riserBar(11, 'menu'), false);
});
