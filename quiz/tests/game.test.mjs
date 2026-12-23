import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/game.js';
import { openPack, sealPack, validatePack } from '../js/pack.js';

const q = (id) => ({ text: `Q ${id}`, options: ['right', 'b', 'c', 'd'], answer: 0, note: `SECRET ${id}` });
const pack = () => ({
  rounds: [1, 2, 3, 4, 5].map((r) => ({ title: `R${r}`, how: 'h', points: r * 100, sets: [0, 1].map((p) => [0, 1, 2, 3, 4].map((n) => q(`${r}/${p}/${n}`))) })),
  tiebreaks: [q('t0'), q('t1')],
});
const start = () => {
  const P = pack(), g = G.newGame(P, 'ABC234');
  G.join(g, 'a', 'Ana'); G.join(g, 'b', 'Ben');
  G.advance(g, P, 0);
  return [g, P];
};
const answer = (g, P, s, good) => {
  const a = G.question(g, P, s).answer, key = `${g.round}-${g.players[s].q}`;
  G.act(g, P, s, { t: 'answer', key, choice: good ? a : (a + 1) % 4 });
  G.act(g, P, s, { t: 'next', key, now: 1 });
};
const playRound = (g, P, na, nb) => {
  G.advance(g, P, 1);
  for (let i = 0; i < 5; i++) { answer(g, P, 0, i < na); answer(g, P, 1, i < nb); }
  assert.equal(g.phase, 'done');
  G.advance(g, P, 1);
};

test('quiz cannot start until two players have joined; a third is refused', () => {
  const P = pack(), g = G.newGame(P, 'X');
  G.join(g, 'a', 'Ana'); G.advance(g, P, 0);
  assert.equal(g.phase, 'lobby');
  assert.equal(G.join(g, 'b', 'ana'), 1);
  assert.notEqual(g.players[1].name.toLowerCase(), 'ana');
  assert.equal(G.join(g, 'c', 'Cat'), -1);
});
test('full game: points rise by round and the higher total wins', () => {
  const [g, P] = start();
  for (let r = 0; r < 5; r++) { playRound(g, P, 1, r === 4 ? 2 : 1); G.advance(g, P, 1); }
  assert.deepEqual(G.scores(g, P), [1500, 2000]);
  assert.equal(g.phase, 'final'); assert.equal(g.winner, 1);
});
test('players move at their own pace; repeats and stale taps do nothing', () => {
  const [g, P] = start(); G.advance(g, P, 0);
  answer(g, P, 0, true); answer(g, P, 0, true);
  assert.deepEqual(g.players.map((p) => p.q), [2, 0]);
  assert.equal(G.act(g, P, 0, { t: 'answer', key: '0-0', choice: 1 }), false);
  G.act(g, P, 0, { t: 'answer', key: '0-2', choice: 9 });
  assert.equal(g.players[0].status, 'question');
});
test('an absent phone loses only the current question', () => {
  const [g, P] = start(); G.advance(g, P, 0);
  assert.equal(G.tick(g, P, 20000), false);
  assert.equal(G.tick(g, P, 21500), true);
  G.tick(g, P, 999999);
  assert.equal(g.players[0].q, 0); assert.equal(g.players[0].status, 'feedback');
  assert.equal(g.players[0].answers[0][0].correct, false);
});
test('ending a round early counts the rest as missed; a double tap does not skip on', () => {
  const [g, P] = start(); G.advance(g, P, 0);
  answer(g, P, 0, true);
  G.advance(g, P, 1, 'playing'); G.advance(g, P, 1, 'playing');
  assert.equal(g.phase, 'done');
  assert.deepEqual(G.scores(g, P), [100, 0]);
  assert.equal(g.players[1].answers[0].length, 5);
});
test('a phone never receives the answer to an open question', () => {
  const [g, P] = start(); G.advance(g, P, 0);
  const v = G.viewFor(g, P, 0);
  assert.ok(!JSON.stringify(v).includes('SECRET')); assert.ok(!('answer' in v));
  assert.equal(v.question.text, 'Q 1/0/0');
  assert.equal(G.viewFor(g, P, 1).question.text, 'Q 1/1/0');
});
const toTie = () => {
  const [g, P] = start();
  for (let r = 0; r < 5; r++) { playRound(g, P, 2, 2); G.advance(g, P, 1); }
  assert.equal(g.phase, 'tieIntro'); G.advance(g, P, 0);
  return [g, P];
};
const tieAns = (g, P, s, good, ms) => { const a = G.tieQuestion(g, P).answer; G.act(g, P, s, { t: 'answer', key: `t${g.tie.n}`, choice: good ? a : (a + 1) % 4, ms }); };
test('sudden death: both right goes to the faster', () => {
  const [g, P] = toTie();
  assert.ok(!('answer' in G.viewFor(g, P, 0)));
  tieAns(g, P, 0, true, 5000); tieAns(g, P, 1, true, 3000);
  assert.equal(g.winner, 1); G.advance(g, P, 1); assert.equal(g.phase, 'final');
});
test('sudden death: both wrong plays another, then joint winners', () => {
  const [g, P] = toTie();
  tieAns(g, P, 0, false, 1); tieAns(g, P, 1, false, 2);
  assert.equal(g.winner, null); G.advance(g, P, 0);
  assert.equal(g.phase, 'tie'); G.tick(g, P, 21500);
  assert.equal(g.winner, -1);
});
test('a new phone can take over an offline player and keep their progress', () => {
  const [g, P] = start(); G.advance(g, P, 0); answer(g, P, 0, true);
  assert.equal(G.join(g, 'z', 'ana', () => true), -1);
  assert.equal(G.join(g, 'z', 'ana', (id) => id !== 'a'), 0);
  assert.equal(g.players[0].q, 1);
});
test('packs lock, unlock and are checked', async () => {
  const P = pack(), s = await sealPack(P, 'Pass One');
  assert.ok(!JSON.stringify(s).includes('SECRET'));
  assert.deepEqual(await openPack(s, 'pass one '), P);
  await assert.rejects(openPack(s, 'nope'));
  assert.deepEqual(validatePack(P), []);
  P.rounds[2].sets[1][3].options[1] = 'right';
  assert.deepEqual(validatePack(P), ['Round 3, player 2, question 4: two options are the same.']);
});
