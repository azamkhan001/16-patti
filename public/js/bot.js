/* Computer opponents. A bot only ever receives its own hand and its own memory
   of cards that passed through it. It never sees another player's cards. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./game.js'));
  else root.Bot = factory(root.Game);
})(typeof self !== 'undefined' ? self : this, function (Game) {
  'use strict';

  function createMemory() { return { turns: 0, seen: [], passed: [] }; }

  /* Call when the bot is handed a card. */
  function receive(memory, card) {
    memory.seen.push(card.suit);
    if (memory.seen.length > 8) memory.seen.shift();
  }

  const count = (hand, suit) => hand.filter(c => c.suit === suit).length;

  function choose(level, hand, memory, rand = Game.secureInt) {
    memory.turns += 1;
    const pick = list => list[rand(list.length)];
    if (level === 'easy') return pick(hand).id;

    // Occasional random move; grows in long games so bots cannot deadlock each other.
    const noise = Math.min(30, (level === 'hard' ? 0 : 8) + Math.floor(memory.turns / 4));
    const random = rand(100) < noise;

    // Medium: keep the suits it holds most of.
    // Hard: also keep suits that keep arriving (nobody upstream is hoarding them), and
    // avoid feeding the next player the same suit it was just given.
    const times = (list, suit) => list.filter(s => s === suit).length;
    const value = suit => count(hand, suit) * 10 +
      (level === 'hard' ? times(memory.seen, suit) * 3 + times(memory.passed, suit) * 4 : 0);
    const lowest = Math.min(...hand.map(c => value(c.suit)));
    const card = pick(random ? hand : hand.filter(c => value(c.suit) === lowest));
    memory.passed.push(card.suit);
    if (memory.passed.length > 3) memory.passed.shift();
    return card.id;
  }

  return { createMemory, receive, choose };
});
