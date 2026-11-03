// play-dev room page: lobby + game iframe. The game talks to this page only via postMessage;
// this page relays to the server over WebSocket.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const code = (location.pathname.split('/')[2] || '').toUpperCase();
  const slot = (params.get('slot') || '').replace(/[^0-9a-z]/gi, '').slice(0, 8);
  const accessKey = (params.get('k') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100); // yein Studio preview token
  // In yein Studio the room page is framed by the Studio window: report status to it.
  function notifyParent() {
    if (window.parent === window) return;
    window.parent.postMessage({ yeinRoom: 1, slot, code, joined: !!myId, isHost: !!(room && room.hostId === myId), phase: room ? room.phase : null, players: room ? room.players.length : 0 }, '*');
  }
  const KEY = `yein-play:${code}${slot ? ':' + slot : ''}`;
  const AVATARS = ['🐱', '🐶', '🦊', '🐼', '🐸', '🐵', '🐧', '🐙', '🦄', '🐯', '🐰', '🐻'];

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  let ws = null;
  let room = null;
  let myId = null;
  let iframe = null;
  let stopped = false;
  let delay = 500;
  let joinName = null;

  function show(id) {
    for (const s of ['join', 'lobby', 'message']) $('#' + s).hidden = s !== id;
  }
  function message(title, text) {
    stopped = true;
    closeGame();
    $('#message-title').textContent = title;
    $('#message-text').textContent = text || '';
    show('message');
    try { ws && ws.close(); } catch {}
  }
  let toastTimer = 0;
  function toast(text) {
    const t = $('#toast');
    t.textContent = String(text).slice(0, 120);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
  }
  function setStatus(s) { $('#bar-status').textContent = s; }
  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  const meObj = () => room && room.players.find((p) => p.id === myId);
  const isHost = () => room && room.hostId === myId;

  function renderLobby() {
    if (!room) return;
    $('#bar-code').textContent = room.code;
    $('#code').textContent = room.code;
    $('#game-name').textContent = (room.game.icon ? room.game.icon + ' ' : '') + room.game.name;
    $('#count').textContent = `(${room.players.filter((p) => p.connected).length}人)`;
    const ul = $('#players');
    ul.innerHTML = '';
    for (const p of room.players) {
      const li = document.createElement('li');
      if (!p.connected) li.className = 'off';
      li.textContent = `${p.avatar || '🙂'} ${p.name}${p.id === myId ? '(あなた)' : ''}`;
      if (p.id === room.hostId) { const s = document.createElement('span'); s.className = 'host'; s.textContent = 'ホスト'; li.append(s); }
      ul.append(li);
    }
    $('#start').hidden = !isHost();
    $('#wait').hidden = isHost();
    const res = $('#result');
    if (room.result && (room.result.title || room.result.ranking || room.result.text)) {
      res.hidden = false;
      res.innerHTML = '';
      const h = document.createElement('strong');
      h.textContent = room.result.title || '結果';
      res.append(h);
      if (Array.isArray(room.result.ranking)) {
        const ol = document.createElement('ol');
        for (const r of room.result.ranking.slice(0, 16)) {
          const li = document.createElement('li');
          const p = room.players.find((x) => x.id === r.playerId);
          li.textContent = `${p ? p.name : '?'} ${r.label ?? ''}`;
          ol.append(li);
        }
        res.append(ol);
      }
      if (room.result.text) { const p = document.createElement('p'); p.textContent = String(room.result.text); res.append(p); }
    } else res.hidden = true;
    $('#back').hidden = !(isHost() && room.phase === 'playing');
  }

  // ---------- game iframe ----------
  function openGame() {
    closeGame();
    show(null);
    const box = $('#game');
    box.hidden = false;
    iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts'); // no allow-same-origin: the game gets an opaque origin
    iframe.setAttribute('allow', 'autoplay; fullscreen');
    iframe.title = room.game.name;
    iframe.src = room.game.url;
    box.append(iframe);
    $('#back').hidden = !isHost();
  }
  function closeGame() {
    if (iframe) { iframe.remove(); iframe = null; }
    $('#game').hidden = true;
    $('#back').hidden = true;
  }
  function toGame(msg) {
    if (iframe && iframe.contentWindow) iframe.contentWindow.postMessage({ yein: 1, ...msg }, '*');
  }

  window.addEventListener('message', (e) => {
    if (!iframe || e.source !== iframe.contentWindow) return; // only our own game frame
    const m = e.data;
    if (!m || m.yein !== 1 || typeof m.type !== 'string') return;
    switch (m.type) {
      case 'hello':
        toGame({ type: 'init', me: meObj(), players: room.players, hostId: room.hostId, seed: room.seed, state: room.state, roomCode: room.code });
        break;
      case 'setState': send({ t: 'setState', state: m.state }); break;
      case 'patchState': send({ t: 'patchState', patch: m.patch }); break;
      case 'action': send({ t: 'action', name: m.name, data: m.data }); break;
      case 'event': send({ t: 'event', name: m.name, data: m.data }); break;
      case 'to': send({ t: 'to', target: m.target, name: m.name, data: m.data }); break;
      case 'end': send({ t: 'end', result: m.result }); break;
      case 'toast': toast(m.text); break;
      case 'api': callApi(m); break;
      default: break;
    }
  });

  async function callApi(m) {
    const id = m.id;
    let result;
    try {
      const path = String(m.path || '').replace(/[^a-z/]/g, '');
      const r = await fetch(`/api/common/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Room-Code': room.code, 'X-Player-Token': saved ? saved.token : '' },
        body: JSON.stringify(m.params || {}),
      });
      result = await r.json();
    } catch {
      result = { ok: false, error: 'network' };
    }
    toGame({ type: 'apiResult', id, result });
  }

  // ---------- WebSocket ----------
  function connect() {
    if (stopped) return;
    setStatus('接続中…');
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws' + (accessKey ? `?k=${accessKey}` : ''));
    ws.onopen = () => {
      delay = 500;
      setStatus('');
      const msg = { t: 'join', code };
      if (saved && saved.token) msg.token = saved.token;
      if (joinName) { msg.name = joinName; msg.avatar = saved?.avatar || AVATARS[Math.floor(Math.random() * AVATARS.length)]; }
      send(msg);
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = () => {
      if (stopped) return;
      setStatus('再接続中…');
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 8000);
    };
  }

  function onMessage(m) {
    handleMessage(m);
    if (['welcome', 'players', 'host', 'started', 'ended'].includes(m.t)) notifyParent();
  }

  function handleMessage(m) {
    switch (m.t) {
      case 'welcome': {
        myId = m.you.id;
        if (m.you.token) {
          saved = { token: m.you.token, id: m.you.id, avatar: saved?.avatar };
          try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
        }
        room = m.room;
        document.title = `${room.game.name} — yein play-dev`;
        if (room.phase === 'playing') openGame(); else { closeGame(); show('lobby'); renderLobby(); }
        break;
      }
      case 'players':
        if (!room) return;
        room.players = m.players;
        room.hostId = m.hostId;
        renderLobby();
        toGame({ type: 'players', players: m.players, hostId: m.hostId });
        break;
      case 'host':
        if (!room) return;
        room.hostId = m.hostId;
        renderLobby();
        toGame({ type: 'players', players: room.players, hostId: m.hostId });
        if (m.hostId === myId) toast('あなたがホストになりました');
        break;
      case 'started':
        room.phase = 'playing';
        room.seed = m.seed;
        room.state = null;
        room.result = null;
        openGame();
        break;
      case 'state':
        if (!room) return;
        room.state = m.state;
        toGame({ type: 'state', state: m.state });
        break;
      case 'action': toGame({ type: 'action', from: m.from, name: m.name, data: m.data }); break;
      case 'event': toGame({ type: 'event', from: m.from, name: m.name, data: m.data }); break;
      case 'to': toGame({ type: 'to', from: m.from, name: m.name, data: m.data }); break;
      case 'ended':
        room.phase = 'lobby';
        room.state = null;
        room.result = m.result;
        closeGame();
        show('lobby');
        renderLobby();
        break;
      case 'closed':
        message('部屋が閉じられました', m.reason === 'expired' ? '一時公開の期限(24 時間)が過ぎました。' : '');
        break;
      case 'replaced':
        message('別のタブで開かれました', 'このタブは切断しました。');
        break;
      case 'error':
        if (m.error === 'no_such_room') message('部屋が見つかりません', '部屋コードを確かめてください。部屋は誰もいない状態が続くと消えます。');
        else if (m.error === 'room_full') message('満員です', 'この部屋は 16 人までです。');
        else if (m.error === 'rate_limited') toast('通信が多すぎます');
        else if (m.error === 'state_too_large') toast('state が大きすぎます(256KB まで)');
        break;
      default: break;
    }
  }

  $('#start').addEventListener('click', () => send({ t: 'start' }));
  $('#back').addEventListener('click', () => {
    if (confirm('ゲームを終了してロビーに戻りますか?')) send({ t: 'end', result: { title: 'ゲームを中断しました' } });
  });
  $('#join-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    joinName = $('#name').value.trim() || 'ゲスト';
    try { localStorage.setItem('yein-play:name', joinName); } catch {}
    show(null);
    connect();
  });

  if (!/^[A-Z0-9]{4,8}$/.test(code)) { message('部屋コードが正しくありません'); return; }
  $('#bar-code').textContent = code;
  if (saved && saved.token) {
    connect();
  } else if (params.get('name')) {
    joinName = params.get('name').slice(0, 20);
    connect();
  } else {
    let last = '';
    try { last = localStorage.getItem('yein-play:name') || ''; } catch {}
    $('#name').value = last;
    show('join');
  }
})();
