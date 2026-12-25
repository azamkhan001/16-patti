/* Server-side sessions, matchmaking, rooms and match flow. No network code here:
   `send(socketId, event, data)` is injected, which keeps all of this testable. */
'use strict';
const crypto = require('crypto');
const Game = require('../public/js/game.js');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const AVATARS = 8;

const cleanName = v => (typeof v === 'string'
  ? v.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16)
  : '') || 'Guest';
const cleanAvatar = v => (Number.isInteger(v) && v >= 0 && v < AVATARS ? v : 0);
const fail = error => ({ ok: false, error });

class Lobby {
  constructor({ send, kick = () => {}, graceMs = 60000, now = Date.now } = {}) {
    this.send = send;
    this.kick = kick;
    this.graceMs = graceMs;
    this.now = now;
    this.sessions = new Map(); // token -> player
    this.sockets = new Map();  // socketId -> player
    this.rooms = new Map();    // code -> room
    this.queue = [];
  }

  /* ---------- sessions ---------- */
  hello(socketId, data = {}) {
    let p = typeof data.token === 'string' ? this.sessions.get(data.token) : null;
    if (p && p.socketId && p.socketId !== socketId) {
      if (data.takeover === true) {
        this.sockets.delete(p.socketId);
        this.kick(p.socketId);
      } else p = null; // token is in use by another tab: make a new guest
    }
    if (!p) {
      p = {
        token: crypto.randomBytes(24).toString('hex'),
        id: crypto.randomUUID(),
        name: cleanName(data.name), avatar: cleanAvatar(data.avatar),
        stats: { played: 0, won: 0, lost: 0, streak: 0 },
        room: null, socketId: null, ready: false, atLobby: true, goneAt: null, seenAt: this.now()
      };
      this.sessions.set(p.token, p);
    }
    const previous = this.sockets.get(socketId);
    if (previous && previous !== p) this.disconnect(socketId);
    p.socketId = socketId;
    p.goneAt = null;
    this.sockets.set(socketId, p);
    const result = { ok: true, token: p.token, playerId: p.id, name: p.name, avatar: p.avatar };
    const room = this.rooms.get(p.room);
    if (room) this.broadcast(room); else this.sync(p); // others must see the return too
    return result;
  }

  handle(socketId, event, data) {
    const d = data && typeof data === 'object' ? data : {};
    if (event === 'hello') return this.hello(socketId, d);
    const p = this.sockets.get(socketId);
    if (!p) return fail('Session not found. Please reload.');
    p.seenAt = this.now();
    const actions = {
      'profile': () => this.profile(p, d),
      'queue:join': () => this.queueJoin(p),
      'queue:leave': () => this.queueLeave(p),
      'room:create': () => this.create(p),
      'room:join': () => this.join(p, d.code),
      'room:ready': () => this.ready(p, d.ready),
      'room:start': () => this.start(p),
      'room:lobby': () => this.toLobby(p),
      'room:leave': () => this.leave(p),
      'game:pass': () => this.pass(p, d),
      'game:rematch': () => this.rematch(p),
      'game:end': () => this.endAbandoned(p)
    };
    return Object.prototype.hasOwnProperty.call(actions, event) ? actions[event]() : fail('Unknown action.');
  }

  profile(p, d) {
    p.name = cleanName(d.name);
    p.avatar = cleanAvatar(d.avatar);
    const room = this.rooms.get(p.room);
    if (room) this.broadcast(room); else this.sync(p);
    return { ok: true, name: p.name, avatar: p.avatar };
  }

  disconnect(socketId) {
    const p = this.sockets.get(socketId);
    if (!p) return;
    this.sockets.delete(socketId);
    p.socketId = null;
    p.goneAt = this.now();
    p.seenAt = this.now();
    this.queueLeave(p);
    const room = this.rooms.get(p.room);
    if (room) this.broadcast(room);
  }

  /* ---------- matchmaking ---------- */
  queueJoin(p) {
    if (p.room) return fail('Leave your current room first.');
    if (!this.queue.includes(p)) this.queue.push(p);
    if (this.queue.length >= 4) {
      const four = this.queue.splice(0, 4);
      const room = this.makeRoom(true);
      four.forEach(x => this.seat(room, x));
      this.deal(room);
    }
    this.queue.forEach(x => this.sync(x));
    return { ok: true };
  }

  queueLeave(p) {
    const i = this.queue.indexOf(p);
    if (i >= 0) {
      this.queue.splice(i, 1);
      this.queue.forEach(x => this.sync(x));
      this.sync(p);
    }
    return { ok: true };
  }

  /* ---------- rooms ---------- */
  makeRoom(isPublic) {
    let code;
    do { code = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join(''); }
    while (this.rooms.has(code));
    const room = { code, isPublic, members: [], hostId: null, status: 'lobby', match: null, seats: [], rematch: new Set(), notice: '' };
    this.rooms.set(code, room);
    return room;
  }

  seat(room, p) {
    room.members.push(p);
    room.hostId = room.hostId || p.id;
    Object.assign(p, { room: room.code, ready: false, atLobby: true });
  }

  create(p) {
    if (p.room) return fail('You are already in a room.');
    this.queueLeave(p);
    const room = this.makeRoom(false);
    this.seat(room, p);
    this.broadcast(room);
    return { ok: true, code: room.code };
  }

  join(p, raw) {
    const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return fail('Enter a valid 6-character room code.');
    if (p.room === code) return { ok: true, code };
    if (p.room) return fail('Leave your current room first.');
    const room = this.rooms.get(code);
    if (!room) return fail('Room not found.');
    if (room.members.length >= 4) return fail('That room is full.');
    this.queueLeave(p);
    this.seat(room, p);
    room.notice = `${p.name} joined.`;
    this.broadcast(room);
    return { ok: true, code };
  }

  ready(p, value) {
    const room = this.rooms.get(p.room);
    if (!room || room.status === 'playing') return fail('You cannot change ready status now.');
    p.ready = value === true;
    p.atLobby = true;
    this.broadcast(room);
    return { ok: true };
  }

  start(p) {
    const room = this.rooms.get(p.room);
    if (!room || room.status === 'playing') return fail('The match cannot be started now.');
    if (room.hostId !== p.id) return fail('Only the host can start the match.');
    if (room.members.length !== 4) return fail('Four players are needed.');
    if (!room.members.every(m => m.ready && m.socketId && m.atLobby)) return fail('All four players must be ready.');
    this.deal(room);
    return { ok: true };
  }

  deal(room) {
    room.seats = Game.shuffle(room.members, n => crypto.randomInt(n)); // random positions
    room.match = Game.createMatch(n => crypto.randomInt(n));
    room.status = 'playing';
    room.rematch.clear();
    room.notice = '';
    room.members.forEach(m => { m.ready = false; m.atLobby = false; });
    if (room.match.over) this.finish(room);
    this.broadcast(room);
  }

  pass(p, d) {
    const room = this.rooms.get(p.room);
    if (!room || room.status !== 'playing') return fail('No match is running.');
    if (room.seats.some(m => !m.socketId)) return fail('Paused: waiting for a player to reconnect.');
    if (typeof d.cardId !== 'string' || !Number.isInteger(d.turnId)) return fail('Invalid move.');
    const result = Game.passCard(room.match, room.seats.indexOf(p), d.cardId, d.turnId);
    if (!result.ok) return result;
    if (room.match.over) this.finish(room);
    this.broadcast(room);
    return { ok: true };
  }

  record(player, won) {
    const s = player.stats;
    s.played += 1;
    if (won) { s.won += 1; s.streak += 1; } else { s.lost += 1; s.streak = 0; }
  }

  finish(room) {
    room.status = 'finished';
    const winners = new Set(room.match.winners.map(w => w.seat));
    room.seats.forEach((m, seat) => this.record(m, winners.has(seat)));
  }

  rematch(p) {
    const room = this.rooms.get(p.room);
    if (!room || room.status !== 'finished') return fail('A rematch is not available.');
    if (room.members.length !== 4) return fail('A player has left. Return to the lobby to invite another.');
    if (p.atLobby) return fail('Use Ready in the lobby instead.');
    room.rematch.add(p.id);
    if (room.members.every(m => room.rematch.has(m.id) && m.socketId)) this.deal(room);
    else this.broadcast(room);
    return { ok: true };
  }

  toLobby(p) {
    const room = this.rooms.get(p.room);
    if (!room || room.status === 'playing') return fail('Finish or exit the match first.');
    p.atLobby = true;
    p.ready = false;
    room.rematch.delete(p.id);
    this.broadcast(room);
    return { ok: true };
  }

  abort(room, message) {
    room.status = 'lobby';
    room.match = null;
    room.seats = [];
    room.rematch.clear();
    room.notice = message;
    room.members.forEach(m => { m.ready = false; m.atLobby = true; });
  }

  remove(room, p) {
    room.members = room.members.filter(m => m !== p);
    room.rematch.delete(p.id);
    Object.assign(p, { room: null, ready: false, atLobby: true });
    if (!room.members.length) { this.rooms.delete(room.code); return; }
    if (room.hostId === p.id) room.hostId = (room.members.find(m => m.socketId) || room.members[0]).id;
  }

  /* Leaving a running match by choice counts as a loss and ends it for everyone. */
  leave(p) {
    const room = this.rooms.get(p.room);
    if (!room) { this.sync(p); return { ok: true }; }
    const playing = room.status === 'playing';
    if (playing) this.record(p, false);
    this.remove(room, p);
    if (playing) this.abort(room, `${p.name} left, so the match ended.`);
    else room.notice = `${p.name} left.`;
    this.broadcast(room);
    this.sync(p);
    return { ok: true };
  }

  /* After the reconnection period, any remaining player may end the match. */
  endAbandoned(p) {
    const room = this.rooms.get(p.room);
    if (!room || room.status !== 'playing') return fail('No match is running.');
    const gone = room.members.filter(m => !m.socketId && this.now() - m.goneAt >= this.graceMs);
    if (!gone.length) return fail('Still waiting for the player to return.');
    gone.forEach(m => { this.record(m, false); this.remove(room, m); });
    this.abort(room, 'The match ended because a player did not return.');
    this.broadcast(room);
    return { ok: true };
  }

  /* Call periodically: frees lobby seats and forgets idle guests. */
  sweep() {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      const allGone = room.members.every(m => !m.socketId && now - m.goneAt >= this.graceMs * 5);
      let changed = false;
      for (const m of [...room.members]) {
        if (!m.socketId && (allGone || (room.status !== 'playing' && now - m.goneAt >= this.graceMs))) {
          this.remove(room, m);
          changed = true;
        }
      }
      if (changed && this.rooms.has(room.code)) this.broadcast(room);
    }
    for (const [token, p] of this.sessions) {
      if (!p.socketId && !p.room && now - p.seenAt > 6 * 3600e3) this.sessions.delete(token);
    }
  }

  /* ---------- state sent to each player ---------- */
  snapshot(p) {
    const room = this.rooms.get(p.room);
    const data = {
      you: { id: p.id, name: p.name, avatar: p.avatar, stats: { ...p.stats } },
      queue: this.queue.includes(p) ? this.queue.length : null,
      room: null, game: null
    };
    if (!room) return data;
    const info = m => ({
      id: m.id, name: m.name, avatar: m.avatar, stats: { ...m.stats },
      ready: m.ready, connected: !!m.socketId,
      graceLeft: m.socketId ? null : Math.max(0, this.graceMs - (this.now() - m.goneAt))
    });
    data.room = {
      code: room.code, status: room.status, isPublic: room.isPublic, hostId: room.hostId,
      notice: room.notice, players: room.members.map(info), rematch: [...room.rematch]
    };
    if (room.match && !p.atLobby) {
      data.game = { ...Game.viewFor(room.match, room.seats.indexOf(p)), players: room.seats.map(m =>
        room.members.includes(m) ? info(m) : { ...info(m), connected: false, left: true, graceLeft: null }) };
    }
    return data;
  }

  sync(p) { if (p.socketId) this.send(p.socketId, 'state', this.snapshot(p)); }
  broadcast(room) { room.members.forEach(m => this.sync(m)); }
}

module.exports = { Lobby, cleanName };
