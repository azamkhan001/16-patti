'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Lobby } = require('./lib/rooms');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:"
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 4096, pingInterval: 10000, pingTimeout: 8000 });

const lobby = new Lobby({
  graceMs: Number(process.env.RECONNECT_GRACE_MS) || 60000,
  send: (id, event, data) => io.to(id).emit(event, data),
  kick: id => {
    const socket = io.sockets.sockets.get(id);
    if (socket) { socket.emit('replaced'); socket.disconnect(true); }
  }
});

const EVENTS = ['hello', 'profile', 'queue:join', 'queue:leave', 'room:create', 'room:join', 'room:ready',
  'room:start', 'room:lobby', 'room:leave', 'game:pass', 'game:rematch', 'game:end'];

io.on('connection', socket => {
  // Token bucket: bursts of 20 actions, refilled at 8 per second.
  let tokens = 20, last = Date.now(), joinFails = 0;
  for (const event of EVENTS) {
    socket.on(event, (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const now = Date.now();
      tokens = Math.min(20, tokens + (now - last) * 0.008);
      last = now;
      if (tokens < 1) return reply({ ok: false, error: 'Too many requests. Slow down.' });
      tokens -= 1;
      if (event === 'room:join' && joinFails >= 10) return reply({ ok: false, error: 'Too many wrong codes. Reload to try again.' });
      try {
        const result = lobby.handle(socket.id, event, data);
        if (event === 'room:join' && !result.ok) joinFails += 1;
        reply(result);
      } catch (err) {
        console.error(err);
        reply({ ok: false, error: 'Server error.' });
      }
    });
  }
  socket.on('disconnect', () => lobby.disconnect(socket.id));
});

setInterval(() => lobby.sweep(), 5000).unref();

const port = Number(process.env.PORT) || 3000;
server.listen(port, '0.0.0.0', () => console.log(`16 PATTI running at http://localhost:${port}`));
