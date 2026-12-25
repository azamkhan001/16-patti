/* UI controller. Online matches render server snapshots; practice matches run locally. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k)) }; } catch (e) { return { ...d }; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };

  const prefs = load('16patti.prefs', {
    name: 'Guest' + (100 + Game.secureInt(900)), avatar: Game.secureInt(8),
    music: false, sfx: true, quality: 'high',
    reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches
  });
  const practiceStats = load('16patti.practice', { played: 0, won: 0, lost: 0, streak: 0 });

  let screen = 'loading', mode = 'menu';
  let server = null, serverAt = 0;       // last online snapshot
  let practice = null;
  let view = null;                       // game currently on the table
  let selected = null, sentTurn = 0, shownResult = '', modalKind = null;

  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    node.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
    return node;
  }
  const img = (src, alt = '') => el('img', { src, alt, draggable: false });
  const avatar = i => img(`assets/avatars/avatar-${i}.svg`);
  const cardImg = suit => img(`assets/cards/${suit}.svg`, `${suit} ${Game.SYMBOLS[suit]}`);
  const moving = () => !prefs.reduce;

  function show(name) {
    if (screen === name) return;
    screen = name;
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  }

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- preferences and profile ---------- */
  function applyPrefs() {
    save('16patti.prefs', prefs);
    Sound.set({ music: prefs.music, sfx: prefs.sfx });
    document.body.classList.toggle('reduce', prefs.reduce);
    document.body.classList.toggle('low', prefs.quality === 'low');
    $('#btn-music').classList.toggle('off', !prefs.music);
    $('#btn-sfx').classList.toggle('off', !prefs.sfx);
    $('#btn-music').setAttribute('aria-pressed', prefs.music);
    $('#btn-sfx').setAttribute('aria-pressed', prefs.sfx);
    $('#me-name').textContent = prefs.name;
    $('#me-avatar').src = `assets/avatars/avatar-${prefs.avatar}.svg`;
  }
  const profile = () => ({ name: prefs.name, avatar: prefs.avatar });

  /* ---------- modals ---------- */
  function openModal(kind, ...content) {
    modalKind = kind;
    $('#modal-body').replaceChildren(...content);
    $('#modal').hidden = false;
  }
  function closeModal() {
    const was = modalKind;
    modalKind = null;
    $('#modal').hidden = true;
    if (was === 'settings') {
      if (Online.connected) Online.request('profile', profile());
      if (view && mode === 'practice') { view.players[view.seat] = me(); renderGame(view); }
    }
    if (was && practice) botTurn();
  }
  const button = (label, onclick, cls = '') => el('button', { class: 'btn ' + cls, type: 'button', onclick }, label);
  const closeButton = () => button('Close', closeModal, 'ghost');

  function confirmModal(title, text, yes, onYes) {
    openModal('confirm', el('h2', {}, title), el('p', {}, text),
      el('div', { class: 'row' }, button('Cancel', closeModal, 'ghost'), button(yes, () => { closeModal(); onYes(); }, 'gold')));
  }

  function settingsModal() {
    const name = el('input', { type: 'text', maxLength: 16, value: prefs.name, id: 'set-name' });
    name.oninput = () => { prefs.name = name.value.trim().slice(0, 16) || 'Guest'; applyPrefs(); };
    const grid = el('div', { class: 'avatars' }, ...Array.from({ length: 8 }, (_, i) => {
      const b = el('button', { type: 'button', 'aria-label': 'Avatar ' + (i + 1), 'aria-pressed': String(i === prefs.avatar) }, avatar(i));
      b.onclick = () => {
        prefs.avatar = i; applyPrefs();
        [...grid.children].forEach((c, n) => c.setAttribute('aria-pressed', String(n === i)));
      };
      return b;
    }));
    const toggle = (label, key) => {
      const box = el('input', { type: 'checkbox', checked: prefs[key], id: 'set-' + key });
      box.onchange = () => { prefs[key] = box.checked; applyPrefs(); };
      return el('label', { class: 'option' }, label, box);
    };
    const quality = el('select', {}, el('option', { value: 'high' }, 'High'), el('option', { value: 'low' }, 'Low (saves battery)'));
    quality.value = prefs.quality;
    quality.onchange = () => { prefs.quality = quality.value; applyPrefs(); };
    const root = document.documentElement;
    const full = root.requestFullscreen && button('Toggle fullscreen', () =>
      (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => toast('Fullscreen is not available.')));
    openModal('settings', el('h2', {}, 'Settings'),
      el('label', {}, 'Username', name), grid,
      toggle('Music', 'music'), toggle('Sound effects', 'sfx'),
      el('label', { class: 'option' }, 'Animation quality', quality),
      toggle('Reduced motion', 'reduce'),
      full || null,
      screen === 'table' && button('Exit match', exitMatch),
      button('Done', closeModal, 'gold'));
  }

  function howToModal(page = 0) {
    const demo = (...suits) => el('div', { class: 'demo' }, ...suits.map((s, i) => {
      const c = cardImg(s); c.style.animationDelay = i * 0.15 + 's'; return c;
    }));
    const ring = () => el('div', { class: 'ring' },
      ...[['You', 'left:70px;bottom:0'], ['P2', 'left:0;top:55px'], ['P3', 'left:74px;top:0'], ['P4', 'right:0;top:55px']]
        .map(([t, css]) => el('span', { style: css }, t)), img('assets/cards/back.svg'));
    const pages = [
      ['4 players, 16 cards', 'There are four suits, with four identical cards of each. No numbers and no jokers.', demo(...Game.SUITS)],
      ['Four cards each', 'The server shuffles and deals four cards to every player. Only you can see yours.', demo('hearts', 'spades', 'hearts', 'clubs')],
      ['Pass one card clockwise', 'On your turn, tap a card, then press Pass Card. The next player now holds five and must pass one on. You may pass the card you just received.', ring()],
      ['Match four to win', 'The first player holding four cards of one suit wins, even while holding five cards.', demo('diamonds', 'diamonds', 'diamonds', 'diamonds')]
    ];
    const [title, text, visual] = pages[page];
    openModal('howto', el('h2', {}, title), visual, el('p', {}, text),
      el('p', { class: 'muted' }, `Step ${page + 1} of ${pages.length}`),
      el('div', { class: 'row' },
        button(page ? 'Back' : 'Close', () => (page ? howToModal(page - 1) : closeModal()), 'ghost'),
        button(page < 3 ? 'Next' : 'Got it', () => (page < 3 ? howToModal(page + 1) : closeModal()), 'gold')));
  }

  function statsTable(rows) {
    const head = ['Player', 'Played', 'Won', 'Lost', 'Win %', 'Streak'];
    return el('div', { class: 'table-scroll' }, el('table', {},
      el('tr', {}, ...head.map(h => el('th', {}, h))),
      ...rows.map(([name, s]) => el('tr', {}, ...[name, s.played, s.won, s.lost,
        s.played ? Math.round(100 * s.won / s.played) + '%' : '–', s.streak].map(v => el('td', {}, String(v)))))));
  }

  function scoresModal() {
    const online = server && server.room ? server.room.players.map(p => [p.name, p.stats])
      : server ? [[server.you.name, server.you.stats]] : [];
    openModal('scores', el('h2', {}, 'Scoreboard'),
      el('h3', {}, 'Practice (saved on this device)'), statsTable([[prefs.name, practiceStats]]),
      el('h3', {}, 'Online (this server session)'),
      online.length ? statsTable(online) : el('p', { class: 'muted' }, 'Connect to the server to see online statistics.'),
      el('p', { class: 'muted' }, 'Online statistics reset when the server restarts. Permanent profiles need a database.'),
      closeButton());
  }

  function joinModal() {
    const input = el('input', { type: 'text', maxLength: 6, placeholder: 'ROOM CODE', autocomplete: 'off', autocapitalize: 'characters', id: 'join-code', 'aria-label': 'Room code' });
    input.oninput = () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    const form = el('form', { class: 'row' }, el('button', { class: 'btn gold', type: 'submit' }, 'Join'));
    form.onsubmit = e => { e.preventDefault(); online('room:join', { code: input.value }, closeModal); };
    openModal('join', el('h2', {}, 'Join Private Room'), input, form, closeButton());
    input.focus();
  }

  function practiceModal() {
    openModal('practice', el('h2', {}, 'Practice with Bots'), el('p', { class: 'muted' }, 'Works without an internet connection.'),
      ...['easy', 'medium', 'hard'].map(l => button(l[0].toUpperCase() + l.slice(1), () => { closeModal(); startPractice(l); }, l === 'medium' ? 'gold' : '')),
      closeButton());
  }

  /* ---------- online ---------- */
  async function online(event, data, after) {
    if (!Online.connect(profile)) return toast('Online play needs the game server. Try Practice mode.');
    for (let i = 0; i < 60 && !Online.connected; i++) await new Promise(r => setTimeout(r, 100));
    mode = 'online';
    if (Online.connected) await Online.request('profile', profile());
    const res = await Online.request(event, data);
    if (!res.ok) toast(res.error);
    else if (after) after();
  }

  Online.onState = s => {
    server = s;
    serverAt = Date.now();
    if (mode === 'practice') return;
    if (s.queue !== null) {
      mode = 'online';
      $('#queue-count').textContent = `${s.queue} of 4 players waiting`;
      return show('queue');
    }
    if (s.room && s.game) {
      mode = 'online';
      $('#match-label').textContent = (s.room.isPublic ? 'Public match · ' : 'Room ') + s.room.code;
      show('table');
      return renderGame(s.game);
    }
    leaveTable();
    if (s.room) { mode = 'online'; renderLobby(s.room, s.you); return show('lobby'); }
    mode = 'menu';
    if (['queue', 'lobby', 'table'].includes(screen)) show('menu');
  };
  Online.onStatus = status => {
    if (status === 'replaced') toast('This session was opened somewhere else.');
    if (status === 'offline' && mode === 'online' && screen !== 'menu') toast('Connection lost. Reconnecting…');
    if (view && mode === 'online') renderGame(view);
  };

  function renderLobby(room, you) {
    $('#lobby-title').textContent = room.isPublic ? 'Game Room' : 'Private Room';
    $('#room-code').textContent = room.code;
    $('#lobby-notice').textContent = room.notice || 'Share the code. All four must be ready.';
    $('#slots').replaceChildren(...[0, 1, 2, 3].map(i => {
      const p = room.players[i];
      if (!p) return el('li', {}, el('span', { class: 'muted' }, `Seat ${i + 1}: waiting for a player…`));
      return el('li', {}, avatar(p.avatar),
        el('b', {}, p.name + (p.id === you.id ? ' (you)' : '') + (p.id === room.hostId ? ' ★' : '')),
        el('span', { class: 'tag' + (p.ready && p.connected ? ' ok' : '') }, !p.connected ? 'Disconnected' : p.ready ? 'Ready ✓' : 'Not ready'));
    }));
    const mine = room.players.find(p => p.id === you.id);
    $('#btn-ready').textContent = mine && mine.ready ? 'Not ready' : 'Ready';
    const start = $('#btn-start');
    start.hidden = room.hostId !== you.id;
    start.disabled = !(room.players.length === 4 && room.players.every(p => p.ready && p.connected));
  }

  /* ---------- practice ---------- */
  const me = () => ({ name: prefs.name, avatar: prefs.avatar, connected: true });

  function startPractice(level) {
    leaveTable();
    mode = 'practice';
    const human = Game.secureInt(4);
    const names = ['Arjun', 'Meera', 'Kabir'];
    const players = [];
    for (let s = 0, b = 0; s < 4; s++) {
      players[s] = s === human ? me() : { name: names[b], avatar: (prefs.avatar + ++b) % 8, connected: true };
    }
    practice = { level, human, players, match: Game.createMatch(), memory: players.map(() => Bot.createMemory()), timer: null, counted: false };
    $('#match-label').textContent = `Practice · ${level}`;
    show('table');
    renderPractice();
    botTurn(1500);
  }

  function renderPractice() {
    const m = practice.match;
    if (m.over && !practice.counted) {
      practice.counted = true;
      recordPractice(m.winners.some(w => w.seat === practice.human));
    }
    renderGame({ ...Game.viewFor(m, practice.human), players: practice.players });
  }

  function recordPractice(won) {
    practiceStats.played++;
    if (won) { practiceStats.won++; practiceStats.streak++; } else { practiceStats.lost++; practiceStats.streak = 0; }
    save('16patti.practice', practiceStats);
  }

  function botTurn(delay) {
    const p = practice;
    if (!p) return;
    clearTimeout(p.timer);
    if (p.match.over || p.match.turn === p.human) return;
    p.timer = setTimeout(() => {
      if (practice !== p || modalKind) return; // closing the dialog resumes
      const seat = p.match.turn;
      const id = Bot.choose(p.level, p.match.hands[seat], p.memory[seat]);
      move(seat, id);
    }, delay || 700 + Game.secureInt(800));
  }

  function move(seat, cardId) {
    const p = practice;
    const result = Game.passCard(p.match, seat, cardId, p.match.turnId);
    if (!result.ok) return toast(result.error);
    Bot.receive(p.memory[p.match.lastMove.to], result.card);
    renderPractice();
    botTurn();
  }

  /* ---------- table ---------- */
  const paused = () => mode === 'online' && (!Online.connected || view.players.some(p => !p.connected));

  function leaveTable() {
    if (practice) clearTimeout(practice.timer);
    practice = null;
    view = null;
    selected = null;
    shownResult = '';
    $('#result').hidden = true;
    $('#hand').replaceChildren();
    stopConfetti();
  }

  function renderGame(next) {
    const prev = view;
    const key = v => v.hand.map(c => c.id).sort().join();
    const fresh = next.turnId === 1 && (!prev || key(prev) !== key(next));
    const moved = prev && !fresh && next.turnId > prev.turnId && next.lastMove;
    view = next;
    if (fresh) {
      shownResult = '';
      selected = null;
      $('#result').hidden = true;
      stopConfetti();
      Sound.play('start'); setTimeout(() => Sound.play('shuffle'), 250); setTimeout(() => Sound.play('deal'), 900);
    }
    if (!next.hand.some(c => c.id === selected)) selected = null;

    for (let seat = 0; seat < 4; seat++) {
      const rel = (seat - next.seat + 4) % 4; // you at the bottom, next player on your left
      const p = next.players[seat];
      const box = $('#seat-' + rel);
      box.classList.toggle('active', !next.over && next.turn === seat);
      const status = p.left ? 'left' : p.connected ? 'online' : 'disconnected';
      const who = el('div', { class: 'who' }, avatar(p.avatar), el('b', {}, p.name),
        el('small', { class: p.connected ? '' : 'off' }, `${next.counts[seat]} cards · ${status}`),
        !next.over && next.turn === seat && el('small', {}, '▶ TURN'));
      const backs = rel ? el('div', { class: 'backs' }, ...Array.from({ length: next.counts[seat] }, () => img('assets/cards/back.svg'))) : null;
      box.replaceChildren(who, ...(backs ? [backs] : []));
    }

    renderHand(fresh, moved && next.lastMove.to === next.seat ? next.lastMove.cardId : null);
    if (moved) animatePass(next);
    renderMessage();
    if (next.over) showResult();
    else $('#result').hidden = true;
  }

  function renderHand(fresh, received) {
    $('#hand').replaceChildren(...view.hand.map((c, i) => {
      const b = el('button', {
        type: 'button', class: 'card' + (c.id === selected ? ' selected' : ''), 'data-id': c.id,
        'aria-label': `${c.suit} card`, 'aria-pressed': String(c.id === selected)
      }, cardImg(c.suit));
      if (fresh) { b.classList.add('deal'); b.style.animationDelay = `${0.8 + i * 0.18}s`; }
      if (c.id === received) b.classList.add('received');
      b.onclick = () => {
        if (view.over || view.turn !== view.seat || paused()) return toast('Wait for your turn.');
        selected = selected === c.id ? null : c.id;
        Sound.play('select');
        for (const n of $('#hand').children) {
          n.classList.remove('deal', 'received');
          n.classList.toggle('selected', n.dataset.id === selected);
          n.setAttribute('aria-pressed', String(n.dataset.id === selected));
        }
        renderMessage();
      };
      return b;
    }));
  }

  function renderMessage() {
    if (!view) return;
    const mine = view.turn === view.seat && !view.over;
    const away = mode === 'online' ? view.players.filter(p => !p.connected) : [];
    let text, canEnd = false;
    if (view.over) text = view.winners.some(w => w.seat === view.seat) ? 'You Win!' : `${view.players[view.winners[0].seat].name} wins`;
    else if (mode === 'online' && !Online.connected) text = 'Reconnecting…';
    else if (away.length) {
      const left = Math.max(0, ...away.map(p => Math.ceil((p.graceLeft - (Date.now() - serverAt)) / 1000)));
      canEnd = left <= 0;
      text = `Player Disconnected: ${away.map(p => p.name).join(', ')}. ` + (canEnd ? 'You may end the match.' : `Paused, ${left}s to reconnect.`);
    } else if (mine) {
      const got = view.lastMove && view.lastMove.to === view.seat;
      text = selected ? 'Pass Your Card' : got ? 'Card Received — Your Turn' : 'Your Turn — Select a Card';
    } else text = `Waiting for ${view.players[view.turn].name}…`;
    if ($('#message').textContent !== text) $('#message').textContent = text;
    $('#btn-pass').disabled = !mine || !selected || paused() || sentTurn === view.turnId;
    $('#btn-end').hidden = !canEnd;
  }
  setInterval(() => { if (screen === 'table' && view && !view.over) renderMessage(); }, 1000);

  async function passSelected() {
    if (!view || !selected || view.turn !== view.seat || view.over || paused() || sentTurn === view.turnId) return;
    const cardId = selected;
    selected = null;
    if (mode === 'practice') return move(practice.human, cardId);
    const turnId = view.turnId;
    sentTurn = turnId;
    renderMessage();
    const res = await Online.request('game:pass', { cardId, turnId });
    sentTurn = 0;
    if (!res.ok) { toast(res.error); if (view) renderMessage(); }
  }

  function animatePass(v) {
    Sound.play('pass');
    if (!v.over && v.turn === v.seat) setTimeout(() => Sound.play('turn'), 300);
    const seatBox = s => $('#seat-' + (s - v.seat + 4) % 4).getBoundingClientRect();
    if (!moving()) return;
    const a = seatBox(v.lastMove.from), b = seatBox(v.lastMove.to);
    const card = img('assets/cards/back.svg');
    card.className = 'flyer';
    card.style.left = a.left + a.width / 2 - 24 + 'px';
    card.style.top = a.top + a.height / 2 - 35 + 'px';
    document.body.append(card);
    if (!card.animate) return card.remove();
    card.animate([{ transform: 'none' }, { transform: `translate(${b.left - a.left}px,${b.top - a.top}px) rotate(360deg)` }],
      { duration: 550, easing: 'ease-in-out' });
    setTimeout(() => card.remove(), 560);
  }

  /* ---------- result ---------- */
  function showResult() {
    const v = view;
    const id = v.turnId + ':' + v.winners.map(w => w.cards.map(c => c.id)).join();
    const won = v.winners.some(w => w.seat === v.seat);
    updateResultNote();
    if (shownResult === id) { if ($('#result').hidden && !$('#result').dataset.pending) $('#result').hidden = false; return; }
    shownResult = id;
    $('#result').dataset.pending = '1';
    setTimeout(() => {
      delete $('#result').dataset.pending;
      if (shownResult !== id || !view) return;
      $('#result-title').textContent = v.winners.length > 1 ? 'Joint Winners!' : won ? 'You Win!' : `${v.players[v.winners[0].seat].name} Wins`;
      const rows = mode === 'practice' ? [[prefs.name, practiceStats]] : view.players.map(p => [p.name, p.stats]);
      $('#result-winners').replaceChildren(...v.winners.map(w => el('div', { class: 'winner' }, avatar(v.players[w.seat].avatar),
        el('b', {}, v.players[w.seat].name), el('div', { class: 'reveal' }, ...w.cards.map(c => cardImg(c.suit))))), statsTable(rows));
      $('#result').hidden = false;
      updateResultNote();
      Sound.play('victory');
      confetti();
    }, moving() ? 800 : 100);
  }

  function updateResultNote() {
    let note = '', disabled = false;
    if (mode === 'online' && server && server.room) {
      const r = server.room;
      if (r.players.length < 4) { note = 'A player has left. Return to the lobby to invite another.'; disabled = true; }
      else {
        note = `${r.rematch.length} of 4 confirmed a rematch.`;
        disabled = r.rematch.includes(server.you.id);
      }
    }
    $('#result-note').textContent = note;
    $('#btn-again').disabled = disabled;
  }

  let confettiFrame = 0;
  function stopConfetti() {
    cancelAnimationFrame(confettiFrame);
    const c = $('#confetti');
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
  }
  function confetti() {
    if (!moving()) return;
    stopConfetti();
    const c = $('#confetti'), g = c.getContext('2d');
    c.width = innerWidth; c.height = innerHeight;
    const colors = ['#ffe794', '#d4af37', '#fff', '#c01f33', '#4f7cff'];
    const bits = Array.from({ length: prefs.quality === 'low' ? 50 : 150 }, (_, i) => ({
      x: Math.random() * c.width, y: -Math.random() * c.height, v: 2 + Math.random() * 3,
      s: 4 + Math.random() * 6, a: Math.random() * 6, color: colors[i % colors.length]
    }));
    const end = performance.now() + 5000;
    (function frame(now) {
      g.clearRect(0, 0, c.width, c.height);
      if (now > end) return;
      for (const b of bits) {
        b.y += b.v; b.a += 0.08; b.x += Math.sin(b.a);
        g.fillStyle = b.color;
        g.fillRect(b.x, b.y, b.s, b.s * Math.abs(Math.cos(b.a)) + 1);
      }
      confettiFrame = requestAnimationFrame(frame);
    })(performance.now());
  }

  /* ---------- actions ---------- */
  function toMenu() {
    leaveTable();
    mode = 'menu';
    show('menu');
  }

  function exitMatch() {
    const playing = view && !view.over;
    confirmModal('Exit match?', playing ? 'This counts as a loss and ends the match.' : 'Return to the main menu?', 'Exit', () => {
      if (mode === 'practice') { if (playing) recordPractice(false); return toMenu(); }
      online('room:leave', {}, toMenu);
    });
  }

  function copyCode() {
    const code = $('#room-code').textContent;
    const fallback = () => { // plain http on a local network has no clipboard API
      const t = el('textarea', { value: code });
      document.body.append(t); t.select();
      const ok = document.execCommand('copy');
      t.remove();
      toast(ok ? 'Room code copied' : 'Press and hold the code to copy it');
    };
    if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => toast('Room code copied'), fallback);
    else fallback();
  }

  const actions = {
    play: () => online('queue:join'),
    'queue-cancel': () => { online('queue:leave'); toMenu(); },
    create: () => online('room:create'),
    'join-open': joinModal,
    'practice-open': practiceModal,
    howto: () => howToModal(0),
    settings: settingsModal,
    scores: scoresModal,
    music: () => { prefs.music = !prefs.music; applyPrefs(); },
    sfx: () => { prefs.sfx = !prefs.sfx; applyPrefs(); },
    copy: copyCode,
    ready: () => {
      const mine = server.room.players.find(p => p.id === server.you.id);
      online('room:ready', { ready: !mine.ready });
    },
    start: () => online('room:start'),
    leave: () => online('room:leave', {}, toMenu),
    exit: exitMatch,
    pass: passSelected,
    'end-match': () => online('game:end'),
    again: () => (mode === 'practice' ? startPractice(practice.level) : online('game:rematch')),
    'to-lobby': () => {
      if (mode === 'practice') { toMenu(); return practiceModal(); }
      online('room:lobby');
    },
    'main-menu': () => (mode === 'practice' ? toMenu() : online('room:leave', {}, toMenu))
  };

  document.addEventListener('click', e => {
    Sound.unlock();
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (!b.classList.contains('card')) Sound.play('click');
    const action = actions[b.dataset.action];
    if (action) action();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalKind) closeModal(); });

  /* ---------- start-up ---------- */
  applyPrefs();
  for (let i = 0; i < 18; i++) {
    const p = el('i');
    p.style.cssText = `left:${Math.random() * 100}%;animation-duration:${7 + Math.random() * 9}s;animation-delay:${-Math.random() * 12}s`;
    $('#particles').append(p);
  }
  Online.connect(profile);
  setTimeout(() => { if (screen === 'loading') show('menu'); }, 1000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
