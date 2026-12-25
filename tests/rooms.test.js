const test = require('node:test');
const assert = require('node:assert');
const { Lobby } = require('../lib/rooms');

function setup() {
  let time = 0;
  const inbox = {};
  const lobby = new Lobby({ graceMs: 1000, now: () => time, send: (id, event, data) => { inbox[id] = data; } });
  const join = (id, extra = {}) => lobby.hello(id, { name: id, ...extra });
  const act = (id, event, data) => lobby.handle(id, event, data);
  return { lobby, inbox, join, act, wait: ms => { time += ms; } };
}

/* A private room with four ready players and a running (not instantly won) match. */
function playing() {
  for (;;) {
    const t = setup();
    const tokens = {};
    for (const id of ['a', 'b', 'c', 'd']) tokens[id] = t.join(id).token;
    const { code } = t.act('a', 'room:create');
    for (const id of ['b', 'c', 'd']) t.act(id, 'room:join', { code });
    for (const id of ['a', 'b', 'c', 'd']) t.act(id, 'room:ready', { ready: true });
    assert.ok(t.act('a', 'room:start').ok);
    const room = t.lobby.rooms.get(code);
    if (room.status !== 'playing') continue;
    const active = () => ['a', 'b', 'c', 'd'].find(id => t.inbox[id].game.seat === t.inbox[id].game.turn);
    return { ...t, tokens, code, room, active };
  }
}

test('matchmaking starts with exactly four players and can be cancelled', () => {
  const { lobby, inbox, join, act } = setup();
  ['a', 'b', 'c', 'd', 'e'].forEach(id => join(id));
  act('a', 'queue:join'); act('a', 'queue:join');
  assert.strictEqual(inbox.a.queue, 1);
  act('a', 'queue:leave');
  assert.strictEqual(inbox.a.queue, null);
  ['b', 'c', 'd'].forEach(id => act(id, 'queue:join'));
  assert.strictEqual(lobby.rooms.size, 0);
  act('e', 'queue:join');
  assert.strictEqual(lobby.rooms.size, 1);
  assert.strictEqual(inbox.e.game.players.length, 4);
  assert.strictEqual(inbox.a.room, null);
});

test('private rooms: codes, four-player limit, host and ready checks', () => {
  const { join, act, inbox } = setup();
  ['a', 'b', 'c', 'd', 'e'].forEach(id => join(id));
  const { code } = act('a', 'room:create');
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.ok(!act('b', 'room:join', { code: 'bad' }).ok);
  assert.ok(act('b', 'room:join', { code: code.toLowerCase() }).ok);
  assert.ok(!act('a', 'room:start').ok, 'needs four');
  act('c', 'room:join', { code }); act('d', 'room:join', { code });
  assert.ok(!act('e', 'room:join', { code }).ok, 'room full');
  assert.strictEqual(inbox.a.room.players.length, 4);
  assert.ok(!act('a', 'room:start').ok, 'not ready');
  ['a', 'b', 'c', 'd'].forEach(id => act(id, 'room:ready', { ready: true }));
  assert.ok(!act('b', 'room:start').ok, 'host only');
  assert.ok(act('a', 'room:start').ok);
});

test('server validates moves and hides other hands', () => {
  const { act, inbox, active, room } = playing();
  const who = active();
  const game = inbox[who].game;
  const other = ['a', 'b', 'c', 'd'].find(id => id !== who);
  assert.ok(!act(other, 'game:pass', { cardId: inbox[other].game.hand[0].id, turnId: game.turnId }).ok);
  assert.ok(!act(who, 'game:pass', { cardId: {}, turnId: game.turnId }).ok);
  const move = { cardId: game.hand[0].id, turnId: game.turnId };
  assert.ok(act(who, 'game:pass', move).ok);
  assert.ok(!act(who, 'game:pass', move).ok, 'duplicate');
  for (const id of ['a', 'b', 'c', 'd']) {
    const seat = inbox[id].game.seat;
    const hidden = room.match.hands.filter((h, s) => s !== seat).flat();
    // The sender of the last move knows the ID it passed; that is not a leak.
    const view = structuredClone(inbox[id]);
    view.game.lastMove = null;
    const text = JSON.stringify(view);
    if (!room.match.over) hidden.forEach(c => assert.ok(!text.includes('"' + c.id + '"')));
  }
});

test('disconnect pauses; reconnect restores the same seat and cards', () => {
  const { lobby, act, inbox, tokens, active, wait } = playing();
  const who = active();
  const before = inbox[who].game;
  const other = ['a', 'b', 'c', 'd'].find(id => id !== who);
  lobby.disconnect(other);
  assert.ok(inbox[who].game.players.some(p => !p.connected));
  assert.ok(!act(who, 'game:pass', { cardId: before.hand[0].id, turnId: before.turnId }).ok, 'paused');
  assert.ok(!act(who, 'game:end').ok, 'grace period still running');
  const seatBefore = inbox[other].game;
  wait(500);
  lobby.hello('new-socket', { token: tokens[other] });
  assert.strictEqual(inbox['new-socket'].game.seat, seatBefore.seat);
  assert.deepStrictEqual(inbox['new-socket'].game.hand, seatBefore.hand);
  assert.ok(inbox[who].game.players.every(p => p.connected), 'other players see the return');
  assert.ok(act(who, 'game:pass', { cardId: before.hand[0].id, turnId: before.turnId }).ok);
});

test('a token in use by another tab is not handed over without takeover', () => {
  const { lobby, join } = setup();
  const first = join('a');
  const second = lobby.hello('b', { token: first.token });
  assert.notStrictEqual(second.token, first.token);
  assert.strictEqual(lobby.hello('c', { token: first.token, takeover: true }).token, first.token);
});

test('the match can be ended when a player does not return', () => {
  const { lobby, act, inbox, room, wait } = playing();
  lobby.disconnect('b');
  wait(1500);
  assert.ok(act('a', 'game:end').ok);
  assert.strictEqual(room.status, 'lobby');
  assert.strictEqual(inbox.a.room.players.length, 3);
});

test('leaving a match ends it and counts a loss for the leaver only', () => {
  const { act, inbox, room } = playing();
  act('b', 'room:leave');
  assert.strictEqual(room.status, 'lobby');
  assert.deepStrictEqual([inbox.b.you.stats.lost, inbox.a.you.stats.played], [1, 0]);
});

test('results update server statistics and a rematch needs all four', () => {
  const { act, inbox, room, active } = playing();
  // Force a win on the next pass.
  const Game = require('../public/js/game.js');
  const seat = room.match.turn;
  const suits = ['spades', 'hearts', 'clubs', 'diamonds'];
  const all = suits.flatMap(s => [0, 1, 2, 3].map(i => ({ id: s + i, suit: s })));
  const next = (seat + 1) % 4;
  room.match.hands[next] = all.slice(0, 3).concat(all[4]);
  room.match.hands[seat] = [all[3], all[5], all[8], all[12]];
  const who = active();
  assert.ok(act(who, 'game:pass', { cardId: 'spades3', turnId: room.match.turnId }).ok);
  assert.strictEqual(room.status, 'finished');
  assert.strictEqual(Game.winningSuit(room.match.hands[next]), 'spades');
  const results = ['a', 'b', 'c', 'd'].map(id => inbox[id].you.stats);
  assert.strictEqual(results.reduce((n, s) => n + s.won, 0), 1);
  assert.strictEqual(results.reduce((n, s) => n + s.lost, 0), 3);
  for (const id of ['a', 'b', 'c']) act(id, 'game:rematch');
  assert.strictEqual(room.status, 'finished');
  act('d', 'game:rematch');
  assert.ok(room.status === 'playing' || room.match.over);
  assert.strictEqual(inbox.a.game.turnId, 1);
});
