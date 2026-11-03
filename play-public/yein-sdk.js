// yein SDK (play-dev / yein Studio). <script src="/yein-sdk.js"></script> -> window.Yein
// The game runs in a sandboxed iframe (opaque origin) and talks to the room page with postMessage only.
// Open the game directly (or with ?mock=4) to get a local mock room: you are the host + dummies.
(function () {
  'use strict';
  if (window.Yein) return;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const listeners = {};
  function emit(type, payload) {
    for (const fn of (listeners[type] || []).slice()) {
      try { fn(payload); } catch (e) { console.error('[yein]', e); }
    }
  }

  const params = new URLSearchParams(location.search);
  const inFrame = window.parent !== window;
  const mockN = Math.max(1, Math.min(16, parseInt(params.get('mock') || '', 10) || (inFrame ? 0 : 4)));
  const useMock = params.has('mock') || !inFrame;

  let yein = null;
  let transport = null;
  let apiSeq = 0;
  const apiWait = new Map();

  function build(init) {
    const y = {
      me: init.me,
      players: init.players || [],
      hostId: init.hostId,
      seed: init.seed,
      state: init.state === undefined ? null : init.state,
      roomCode: init.roomCode || '',
      mock: !!init.mock,
      get isHost() { return !!y.me && y.me.id === y.hostId; },
      rng: mulberry32(init.seed || 1),
      setState(obj) {
        if (!y.isHost) { console.warn('[yein] setState is host-only'); return; }
        y.state = obj;
        transport.send({ type: 'setState', state: obj });
      },
      patchState(obj) {
        if (!y.isHost) { console.warn('[yein] patchState is host-only'); return; }
        y.state = Object.assign({}, (y.state && typeof y.state === 'object') ? y.state : {}, obj);
        transport.send({ type: 'patchState', patch: obj });
      },
      action(name, data) { transport.send({ type: 'action', name: String(name), data: data === undefined ? null : data }); },
      event(name, data) { transport.send({ type: 'event', name: String(name), data: data === undefined ? null : data }); },
      to(playerId, name, data) { transport.send({ type: 'to', target: String(playerId), name: String(name), data: data === undefined ? null : data }); },
      end(result) {
        if (!y.isHost) { console.warn('[yein] end is host-only'); return; }
        transport.send({ type: 'end', result: result || {} });
      },
      toast(text) { transport.send({ type: 'toast', text: String(text) }); },
      on(type, fn) {
        (listeners[type] = listeners[type] || []).push(fn);
        return () => y.off(type, fn);
      },
      off(type, fn) {
        const l = listeners[type];
        if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
      },
      player(id) { return y.players.find((p) => p.id === id) || null; },
      api: {
        call: apiCall,
        dict: {
          has: (word) => apiCall('dict/has', { word: String(word) }),
          question: (difficulty) => apiCall('dict/question', { difficulty }),
        },
        store: {
          get: (key) => apiCall('store/get', { key: String(key) }),
          set: (key, value) => apiCall('store/set', { key: String(key), value }),
        },
        seed: () => apiCall('seed', {}),
      },
    };
    return y;
  }

  function apiCall(path, params) {
    return new Promise((resolve) => {
      const id = ++apiSeq;
      apiWait.set(id, resolve);
      transport.send({ type: 'api', id, path, params: params || {} });
      setTimeout(() => { if (apiWait.has(id)) { apiWait.delete(id); resolve({ ok: false, error: 'timeout' }); } }, 10000);
    });
  }

  // Messages coming from the room (or the mock).
  function receive(m) {
    if (!yein) return;
    switch (m.type) {
      case 'state':
        yein.state = m.state;
        emit('state', m.state);
        break;
      case 'players':
        yein.players = m.players;
        yein.hostId = m.hostId;
        const me = m.players.find((p) => p.id === yein.me.id);
        if (me) yein.me = me;
        emit('players', m.players);
        break;
      case 'action': emit('action', { from: m.from, name: m.name, data: m.data }); break;
      case 'event': emit('event', { from: m.from, name: m.name, data: m.data }); break;
      case 'to': emit('to', { from: m.from, name: m.name, data: m.data }); break;
      case 'apiResult': {
        const r = apiWait.get(m.id);
        if (r) { apiWait.delete(m.id); r(m.result); }
        break;
      }
      default: break;
    }
  }

  // ---------- real room (parent page) ----------
  function frameTransport() {
    return {
      send(msg) { window.parent.postMessage(Object.assign({ yein: 1 }, msg), '*'); },
    };
  }

  // ---------- mock room ----------
  function mockTransport(n) {
    const names = ['あなた', 'ダミー1', 'ダミー2', 'ダミー3', 'ダミー4', 'ダミー5', 'ダミー6', 'ダミー7', 'ダミー8', 'ダミー9', 'ダミー10', 'ダミー11', 'ダミー12', 'ダミー13', 'ダミー14', 'ダミー15'];
    const players = Array.from({ length: n }, (_, i) => ({ id: i === 0 ? 'host' : 'p' + i, name: names[i], avatar: '🙂', connected: true }));
    const store = {};
    const later = (fn) => setTimeout(fn, 0);
    const t = {
      players,
      send(msg) {
        switch (msg.type) {
          case 'setState': later(() => receive({ type: 'state', state: msg.state })); break;
          case 'patchState': later(() => receive({ type: 'state', state: yein.state })); break;
          case 'action': later(() => receive({ type: 'action', from: yein.me.id, name: msg.name, data: msg.data })); break;
          case 'event': later(() => receive({ type: 'event', from: yein.me.id, name: msg.name, data: msg.data })); break;
          case 'to':
            if (msg.target === yein.me.id) later(() => receive({ type: 'to', from: yein.me.id, name: msg.name, data: msg.data }));
            else console.log('[yein mock] to', msg.target, msg.name, msg.data);
            break;
          case 'end': console.log('[yein mock] end', msg.result); showMockToast('ゲーム終了: ' + ((msg.result && msg.result.title) || '')); break;
          case 'toast': showMockToast(msg.text); break;
          case 'api': {
            let result = { ok: false, error: 'mock' };
            if (msg.path === 'store/get') result = { ok: true, value: Object.prototype.hasOwnProperty.call(store, msg.params.key) ? store[msg.params.key] : null };
            if (msg.path === 'store/set') { store[msg.params.key] = msg.params.value; result = { ok: true }; }
            if (msg.path === 'seed') result = { ok: true, seed: yein.seed };
            later(() => receive({ type: 'apiResult', id: msg.id, result }));
            break;
          }
          default: break;
        }
      },
    };
    return t;
  }

  function showMockToast(text) {
    let el = document.getElementById('yein-mock-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'yein-mock-toast';
      el.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#000c;color:#fff;padding:8px 14px;border-radius:99px;z-index:99999;font:14px sans-serif';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 2000);
  }

  let connecting = null;
  function connect() {
    if (connecting) return connecting;
    connecting = new Promise((resolve) => {
      if (useMock) {
        transport = mockTransport(mockN || 4);
        yein = build({ me: transport.players[0], players: transport.players, hostId: 'host', seed: (Math.random() * 2 ** 31) | 0, state: null, mock: true });
        resolve(yein);
        return;
      }
      transport = frameTransport();
      const onMsg = (e) => {
        if (e.source !== window.parent) return; // only the room page
        const m = e.data;
        if (!m || m.yein !== 1) return;
        if (m.type === 'init' && !yein) {
          yein = build(m);
          clearInterval(hello);
          resolve(yein);
          return;
        }
        receive(m);
      };
      window.addEventListener('message', onMsg);
      transport.send({ type: 'hello' });
      const hello = setInterval(() => { if (!yein) transport.send({ type: 'hello' }); else clearInterval(hello); }, 500);
    });
    return connecting;
  }

  window.Yein = {
    connect,
    /** Mock mode only: pretend player `from` sent an action to the host. */
    mockAction(from, name, data) {
      if (!yein || !yein.mock) { console.warn('[yein] mockAction works only in mock mode'); return; }
      receive({ type: 'action', from, name, data: data === undefined ? null : data });
    },
    version: '0.1.0-dev',
  };
})();
