/* End to end over real Socket.IO. Needs `npm install` (socket.io and socket.io-client). */
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');

let io;
try { io = require('socket.io-client'); require.resolve('socket.io'); } catch (e) { /* not installed */ }

test('four real clients create a room and start a match', { skip: !io && 'run npm install first', timeout: 20000 }, async t => {
  const port = 3999;
  const server = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: port } });
  const clients = [];
  t.after(() => { clients.forEach(c => c.close()); server.kill(); });
  await new Promise(resolve => server.stdout.once('data', resolve));

  for (let i = 0; i < 4; i++) {
    const c = io(`http://localhost:${port}`, { forceNew: true });
    c.on('state', s => { c.state = s; });
    clients.push(c);
    await c.emitWithAck('hello', { name: 'P' + i });
  }
  const { code } = await clients[0].emitWithAck('room:create', {});
  for (const c of clients.slice(1)) assert.ok((await c.emitWithAck('room:join', { code })).ok);
  for (const c of clients) await c.emitWithAck('room:ready', { ready: true });
  assert.ok((await clients[0].emitWithAck('room:start', {})).ok);
  await new Promise(r => setTimeout(r, 200));
  for (const c of clients) assert.strictEqual(c.state.game.hand.length, 4);
});
