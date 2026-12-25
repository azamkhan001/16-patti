/* Core rules. Shared by the server (authoritative online play) and Practice mode. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Game = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
  const SYMBOLS = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };

  /* Cryptographically strong integer in [0, n), in Node and browsers. */
  function secureInt(n) {
    const c = typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto : require('crypto').webcrypto;
    const limit = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    do { c.getRandomValues(a); } while (a[0] >= limit);
    return a[0] % n;
  }

  function shuffle(list, rand = secureInt) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* IDs are random so that an ID never reveals its suit. */
  function createDeck(rand = secureInt) {
    const used = new Set();
    const deck = [];
    for (const suit of SUITS) {
      for (let i = 0; i < 4; i++) {
        let id;
        do { id = 'c' + rand(0x7fffffff).toString(36); } while (used.has(id));
        used.add(id);
        deck.push({ id, suit });
      }
    }
    return deck;
  }

  function winningSuit(hand) {
    return SUITS.find(s => hand.filter(c => c.suit === s).length >= 4) || null;
  }

  function findWinners(hands) {
    const winners = [];
    hands.forEach((hand, seat) => {
      const suit = winningSuit(hand);
      if (suit) winners.push({ seat, suit, cards: hand.filter(c => c.suit === suit).slice(0, 4) });
    });
    return winners;
  }

  /* deck is optional and only used by tests to set up exact situations. */
  function createMatch(rand = secureInt, deck) {
    const cards = deck || shuffle(createDeck(rand), rand);
    const hands = [0, 1, 2, 3].map(s => cards.slice(s * 4, s * 4 + 4));
    const winners = findWinners(hands);
    return { hands, turn: 0, turnId: 1, winners, over: winners.length > 0, lastMove: null };
  }

  /* turnId must match the current turn: this rejects double clicks and replayed events. */
  function passCard(match, seat, cardId, turnId) {
    if (match.over) return { ok: false, error: 'The match is over.' };
    if (turnId !== match.turnId) return { ok: false, error: 'That turn has already passed.' };
    if (seat !== match.turn) return { ok: false, error: 'It is not your turn.' };
    const index = match.hands[seat].findIndex(c => c.id === cardId);
    if (index < 0) return { ok: false, error: 'That card is not in your hand.' };
    const to = (seat + 1) % 4;
    const [card] = match.hands[seat].splice(index, 1);
    match.hands[to].push(card);
    match.turnId += 1;
    match.lastMove = { from: seat, to, cardId: card.id, turnId: match.turnId };
    match.winners = findWinners(match.hands);
    match.over = match.winners.length > 0;
    if (!match.over) match.turn = to;
    return { ok: true, card };
  }

  /* What one seat is allowed to know. Opponents' cards are reduced to a count. */
  function viewFor(match, seat) {
    const move = match.lastMove;
    return {
      seat,
      turn: match.turn,
      turnId: match.turnId,
      over: match.over,
      counts: match.hands.map(h => h.length),
      hand: match.hands[seat].map(c => ({ id: c.id, suit: c.suit })),
      lastMove: move && {
        from: move.from, to: move.to, turnId: move.turnId,
        cardId: move.from === seat || move.to === seat ? move.cardId : null
      },
      winners: match.winners.map(w => ({ seat: w.seat, suit: w.suit, cards: w.cards.map(c => ({ ...c })) }))
    };
  }

  return { SUITS, SYMBOLS, secureInt, shuffle, createDeck, createMatch, passCard, viewFor, winningSuit, findWinners };
});
