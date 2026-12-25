/* Socket.IO client: guest session token, reconnection and requests. */
(function () {
  'use strict';
  const KEY = '16patti.token';
  const store = {
    get(s) { try { return window[s].getItem(KEY); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(KEY, v); localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } }
  };
  let socket = null, ready = false;

  const Online = {
    onState: () => {}, onStatus: () => {},
    get connected() { return ready; },

    connect(profile) {
      if (socket) { if (!socket.connected) socket.connect(); return true; }
      if (typeof window.io !== 'function') return false; // opened as a file or offline
      socket = window.io({ reconnectionDelayMax: 3000 });
      socket.on('connect', () => {
        const own = store.get('sessionStorage');
        socket.emit('hello', { token: own || store.get('localStorage'), takeover: !!own, ...profile() }, res => {
          if (!res || !res.ok) return;
          store.set(res.token);
          ready = true;
          Online.onStatus('online');
        });
      });
      socket.on('state', s => Online.onState(s));
      socket.on('disconnect', () => { ready = false; Online.onStatus('offline'); });
      socket.on('replaced', () => { ready = false; Online.onStatus('replaced'); });
      return true;
    },

    request(event, data) {
      return new Promise(resolve => {
        if (!socket || !ready) return resolve({ ok: false, error: 'Not connected to the server yet.' });
        socket.timeout(6000).emit(event, data || {}, (err, res) =>
          resolve(err ? { ok: false, error: 'The server did not answer. Try again.' } : res));
      });
    }
  };
  window.Online = Online;
})();
