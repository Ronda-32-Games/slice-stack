import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout, bannerText, boardLines, cardText, fallbackShareUrl, gameLink, parseChallenge, storyText } from '../src/client/challenge.ts';

test('parseChallenge reconoce solo c_<10 caracteres>', () => {
  assert.equal(parseChallenge('c_ab12cd34ef'), 'ab12cd34ef');
  assert.equal(parseChallenge('test_seed32'), null);
  assert.equal(parseChallenge('c_short'), null);
  assert.equal(parseChallenge('c_AB12CD34EF'), null);
  assert.equal(parseChallenge(''), null);
});

test('link del juego con y sin código', () => {
  assert.equal(gameLink(), 'https://t.me/ronda32games_bot/slicestack');
  assert.equal(gameLink('ab12cd34ef'), 'https://t.me/ronda32games_bot/slicestack?startapp=c_ab12cd34ef');
});

test('textos exactos de la tarjeta, el cartel y la historia', () => {
  assert.equal(cardText('Nacho R.', 21), "Nacho R. stacked 21 floors in today's Slice Stack. Can you beat it?");
  assert.equal(bannerText('Nacho R.', 21), 'Nacho R. challenged you: 21 floors');
  assert.equal(bannerText('Nacho R.', null), 'Nacho R. challenged you!');
  assert.equal(storyText(21), 'I stacked 21 floors in today\'s Slice Stack. Can you beat it? t.me/ronda32games_bot/slicestack');
});

test('link de respaldo t.me/share/url codificado', () => {
  const u = new URL(fallbackShareUrl('https://t.me/ronda32games_bot/slicestack?startapp=c_ab12cd34ef', "Nacho R. stacked 21 floors & more"));
  assert.equal(u.origin + u.pathname, 'https://t.me/share/url');
  assert.equal(u.searchParams.get('url'), 'https://t.me/ronda32games_bot/slicestack?startapp=c_ab12cd34ef');
  assert.equal(u.searchParams.get('text'), 'Nacho R. stacked 21 floors & more');
});

test('filas de la tabla con You y puntos de relleno', () => {
  assert.deepEqual(boardLines([
    { name: 'Nacho R.', floor: 21, perfects: 12, me: true },
    { name: 'Juan B.', floor: 18, perfects: 9, me: false },
    { name: 'Bartholomew Z.', floor: 12, perfects: 1, me: false },
  ]), ['1. You ........ 21', '2. Juan B. .... 18', '3. Bartholom .. 12']);
});

test('withTimeout corta una promesa colgada y deja pasar una rápida', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timeout/);
  assert.equal(await withTimeout(Promise.resolve(7), 20), 7);
});
