const test = require('node:test');
const assert = require('node:assert');
const Game = require('../public/js/game.js');
const Bot = require('../public/js/bot.js');

/* Builds a deck from four strings such as 'SSSH' (first letters of the suits). */
function deck(...hands) {
  const names = { S: 'spades', H: 'hearts', C: 'clubs', D: 'diamonds' };
  return hands.join('').split('').map((l, i) => ({ id: 'k' + i, suit: names[l] }));
}
const total = m => m.hands.reduce((n, h) => n + h.length, 0);
const pass = (m, seat, i = 0) => Game.passCard(m, seat, m.hands[seat][i].id, m.turnId);
const mixed = () => Game.createMatch(undefined, deck('SHCD', 'SHCD', 'SHCD', 'SHCD'));

test('deck has 16 unique cards, four per suit', () => {
  const d = Game.createDeck();
  assert.strictEqual(d.length, 16);
  assert.strictEqual(new Set(d.map(c => c.id)).size, 16);
  for (const s of Game.SUITS) assert.strictEqual(d.filter(c => c.suit === s).length, 4);
});

test('each player is dealt four cards and player 1 starts', () => {
  const m = Game.createMatch();
  assert.deepStrictEqual(m.hands.map(h => h.length), [4, 4, 4, 4]);
  assert.strictEqual(new Set(m.hands.flat().map(c => c.id)).size, 16);
  assert.strictEqual(m.turn, 0);
});

test('clockwise order and card counts follow the rules', () => {
  const m = mixed();
  const expected = [[3, 5, 4, 4], [3, 4, 5, 4], [3, 4, 4, 5], [4, 4, 4, 4]];
  // Each player passes back the suit they were given, so nobody can win.
  for (let t = 0; t < 4; t++) {
    assert.strictEqual(m.turn, t);
    assert.ok(Game.passCard(m, t, m.hands[t].find(c => c.suit === 'spades').id, m.turnId).ok);
    assert.deepStrictEqual(m.hands.map(h => h.length), expected[t]);
    assert.strictEqual(total(m), 16);
  }
  assert.strictEqual(m.turn, 0);
});

test('invalid and duplicate moves are rejected without changing anything', () => {
  const m = mixed();
  const card = m.hands[0][0].id, turnId = m.turnId;
  assert.ok(!Game.passCard(m, 1, m.hands[1][0].id, turnId).ok, 'out of turn');
  assert.ok(!Game.passCard(m, 0, m.hands[1][0].id, turnId).ok, 'card not owned');
  assert.ok(!Game.passCard(m, 0, 'nope', turnId).ok, 'unknown card');
  assert.ok(Game.passCard(m, 0, card, turnId).ok);
  assert.ok(!Game.passCard(m, 0, card, turnId).ok, 'replayed event');
  assert.ok(!Game.passCard(m, 1, card, turnId).ok, 'stale turn id');
  assert.deepStrictEqual(m.hands.map(h => h.length), [3, 5, 4, 4]);
});

test('a passed card can be passed straight on', () => {
  const m = mixed();
  const id = m.hands[0][0].id;
  Game.passCard(m, 0, id, m.turnId);
  assert.ok(Game.passCard(m, 1, id, m.turnId).ok);
});

test('winner detection for every suit', () => {
  for (const suit of Game.SUITS) {
    const hand = Array.from({ length: 4 }, (_, i) => ({ id: suit + i, suit }));
    assert.strictEqual(Game.winningSuit(hand), suit);
  }
});

test('four of a suit inside a five-card hand wins and stops play', () => {
  const m = Game.createMatch(undefined, deck('SHCD', 'SSSH', 'HCCD', 'HCDD'));
  assert.ok(!m.over);
  assert.ok(pass(m, 0).ok);
  assert.ok(m.over);
  assert.strictEqual(m.hands[1].length, 5);
  assert.deepStrictEqual(m.winners.map(w => [w.seat, w.suit, w.cards.length]), [[1, 'spades', 4]]);
  assert.ok(!pass(m, 1).ok, 'no transfers after a win');
});

test('initial matching sets, including joint winners', () => {
  const one = Game.createMatch(undefined, deck('SSSS', 'HHCD', 'HCCD', 'HCDD'));
  assert.deepStrictEqual(one.winners.map(w => w.seat), [0]);
  const two = Game.createMatch(undefined, deck('SSSS', 'HHHH', 'CCCD', 'CDDD'));
  assert.deepStrictEqual(two.winners.map(w => w.seat), [0, 1]);
  assert.ok(two.over);
});

test('a player view never contains opponents\' cards', () => {
  const m = Game.createMatch();
  if (m.over) return;
  const text = JSON.stringify(Game.viewFor(m, 0));
  for (const c of m.hands.slice(1).flat()) assert.ok(!text.includes('"' + c.id + '"'));
  pass(m, 0);
  if (!m.over) assert.strictEqual(Game.viewFor(m, 2).lastMove.cardId, null);
});

function play(levels, limit = 3000) {
  const m = Game.createMatch();
  const memory = levels.map(() => Bot.createMemory());
  let turns = 0;
  while (!m.over && turns++ < limit) {
    const seat = m.turn;
    const res = Game.passCard(m, seat, Bot.choose(levels[seat], m.hands[seat], memory[seat]), m.turnId);
    assert.ok(res.ok);
    Bot.receive(memory[m.lastMove.to], res.card);
    assert.strictEqual(total(m), 16);
  }
  return m;
}

test('bots of every level play complete legal matches', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    for (let i = 0; i < 100; i++) assert.ok(play([level, level, level, level]).over, level + ' did not finish');
  }
});
