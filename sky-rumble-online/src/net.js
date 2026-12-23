/* Sky Rumble 온라인 연결
   claude.ai의 room 기능과 같은 모양(presence·onPeers·join)을 WebSocket 서버로 만들어 줍니다.
   게임 코드는 그대로 두고 이 부분만 바꿔 끼웁니다. */
(function () {
  if (window.claude && typeof window.claude.use === 'function') return;
  const URL_ = window.SKY_SERVER || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  const A = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const rid = () => { let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(16))) s += A[b % 36]; return s; };
  const enc = new TextEncoder();
  const frz = Object.freeze, NONE = frz([]);
  const err = (code, message) => Object.assign(new Error(message || code), { code });
  let myId = rid(), ws = null, live = false, retry = 0, lobbyApi = null;
  const rooms = new Map(); // 방 이름 -> 상태 ('' = 로비)

  const peerObj = (id, pres) => frz({ peer: id, by: null, isMe: id === myId, sameTab: id === myId, kind: 'viewer', guest: false, presence: pres, updatedAt: Date.now() });
  function mkState(name) {
    const st = { name, peers: new Map(), mine: frz({}), mineS: '', L: new Set(), first: new Set(), conn: new Set(), topics: new Map(),
      j: new Map(), l: new Map(), u: new Map(), snap: null, q: false, lastSend: 0, timer: 0, joined: false, waiters: [], gone: false, api: null };
    st.peers.set(myId, peerObj(myId, st.mine));
    return st;
  }
  const snapshot = st => st.snap || (st.snap = frz([...st.peers.values()]));
  function mark(st, kind, p) {
    st.snap = null;
    if (kind === 'j') { st.l.delete(p.peer); st.j.set(p.peer, p); }
    else if (kind === 'l') { if (st.j.has(p.peer)) st.j.delete(p.peer); else st.l.set(p.peer, p); st.u.delete(p.peer); }
    else if (st.j.has(p.peer)) st.j.set(p.peer, p); else st.u.set(p.peer, p);
    schedule(st);
  }
  function schedule(st) {
    if (st.q) return; st.q = true;
    const f = () => { st.q = false; flush(st); };
    if (document.hidden) setTimeout(f, 50); else requestAnimationFrame(f);
  }
  function flush(st) {
    if (st.gone) return;
    const peers = snapshot(st);
    const any = st.j.size || st.l.size || st.u.size;
    const ch = frz({ peers, joined: frz([...st.j.values()]), left: frz([...st.l.values()]), updated: frz([...st.u.values()]) });
    st.j.clear(); st.l.clear(); st.u.clear();
    for (const fn of [...st.L]) {
      try {
        if (st.first.has(fn)) { st.first.delete(fn); fn(frz({ peers, joined: peers, left: NONE, updated: NONE })); }
        else if (any) fn(ch);
      } catch (e) { console.error(e); }
    }
  }
  function tx(s) { if (ws && ws.readyState === 1) ws.send(s); }
  function sendPres(st) {
    if (!live || !st.joined || st.gone) return;
    const wait = 33 - (Date.now() - st.lastSend);
    if (wait <= 0) { st.lastSend = Date.now(); tx('{"t":"p","r":' + JSON.stringify(st.name) + ',"d":' + (st.mineS || '{}') + '}'); }
    else if (!st.timer) st.timer = setTimeout(() => { st.timer = 0; sendPres(st); }, wait);
  }
  function setPres(st, patch) {
    if (st.gone) return Promise.reject(err('invalid_argument', 'room left'));
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return Promise.reject(err('invalid_argument', 'patch must be an object'));
    const m = Object.assign({}, st.mine);
    for (const k in patch) { if (patch[k] === null) delete m[k]; else m[k] = patch[k]; }
    let s;
    try { s = JSON.stringify(m); } catch (e) { return Promise.reject(err('invalid_argument', 'not JSON')); }
    if (enc.encode(s).length > 4096) return Promise.reject(err('invalid_argument', 'presence over 4 KiB'));
    st.mine = frz(m); st.mineS = s;
    const p = peerObj(myId, st.mine); st.peers.set(myId, p); mark(st, 'u', p);
    sendPres(st);
    return Promise.resolve();
  }
  function notifyConn(st) { const c = live && st.joined; for (const fn of [...st.conn]) try { fn(c); } catch (e) { console.error(e); } }

  function api(st, isLobby) {
    const o = {
      presence: p => setPres(st, p),
      peers: () => snapshot(st),
      onPeers(fn) { if (typeof fn !== 'function') throw new TypeError('handler must be a function'); st.L.add(fn); st.first.add(fn); schedule(st); return () => { st.L.delete(fn); st.first.delete(fn); }; },
      connected: () => live && st.joined,
      onConnection(fn) { if (typeof fn !== 'function') throw new TypeError('handler must be a function'); st.conn.add(fn); setTimeout(() => { if (st.conn.has(fn)) try { fn(live && st.joined); } catch (e) {} }, 0); return () => st.conn.delete(fn); },
      emit(topic, data) { if (live && st.joined) tx(JSON.stringify({ t: 'e', r: st.name, k: String(topic), d: data === undefined ? null : data })); return Promise.resolve(); },
      on(topic, fn) { if (typeof fn !== 'function') throw new TypeError('handler must be a function'); let s = st.topics.get(topic); if (!s) st.topics.set(topic, s = new Set()); s.add(fn); return () => s.delete(fn); },
    };
    if (isLobby) {
      o.join = joinRoom;
      o.sendToClaudeSession = () => Promise.reject(err('claude_unavailable'));
      o.canSendToClaudeSession = () => Promise.resolve('off');
    } else {
      o.name = st.name;
      o.leave = () => { if (!st.gone) { st.gone = true; rooms.delete(st.name); clearTimeout(st.timer); tx(JSON.stringify({ t: 'x', r: st.name })); } return Promise.resolve(); };
    }
    return frz(o);
  }
  function joinRoom(name) {
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) return Promise.reject(err('invalid_argument', 'bad room name'));
    let st = rooms.get(name);
    if (!st) { st = mkState(name); st.api = api(st, false); rooms.set(name, st); if (live) tx(JSON.stringify({ t: 'j', r: name })); }
    if (st.joined) return Promise.resolve(st.api);
    return new Promise(res => { st.waiters.push(res); setTimeout(() => res(st.api), 8000); });
  }

  function onSnap(st, ps) {
    const seen = new Set();
    for (const [id, d] of ps) {
      if (typeof id !== 'string' || id === myId) continue;
      seen.add(id);
      const had = st.peers.has(id), p = peerObj(id, frz(d && typeof d === 'object' ? d : {}));
      st.peers.set(id, p); mark(st, had ? 'u' : 'j', p);
    }
    for (const [id, p] of [...st.peers]) if (id !== myId && !seen.has(id)) { st.peers.delete(id); mark(st, 'l', p); }
    st.joined = true; st.lastSend = 0;
    for (const w of st.waiters.splice(0)) w(st.api);
    sendPres(st); notifyConn(st);
  }
  function onMsg(m) {
    if (m.t === 'w') {
      if (m.id !== myId) {
        // 서버가 다른 이름표를 줬으면 내 자리도 바꿈
        for (const st of rooms.values()) { const old = st.peers.get(myId); st.peers.delete(myId); if (old) mark(st, 'l', old); }
        myId = m.id;
        for (const st of rooms.values()) { const p = peerObj(myId, st.mine); st.peers.set(myId, p); mark(st, 'j', p); }
      }
      live = true; retry = 0;
      for (const st of rooms.values()) tx(JSON.stringify({ t: 'j', r: st.name }));
      return;
    }
    const st = rooms.get(m.r);
    if (!st || st.gone) return;
    if (m.t === 's' && Array.isArray(m.ps)) onSnap(st, m.ps);
    else if (m.t === 'P' && Array.isArray(m.ps)) {
      for (const [id, d] of m.ps) {
        if (typeof id !== 'string' || id === myId) continue;
        const had = st.peers.has(id), p = peerObj(id, frz(d && typeof d === 'object' ? d : {}));
        st.peers.set(id, p); mark(st, had ? 'u' : 'j', p);
      }
    } else if (m.t === 'j' && typeof m.id === 'string' && m.id !== myId && !st.peers.has(m.id)) {
      const p = peerObj(m.id, frz({})); st.peers.set(m.id, p); mark(st, 'j', p);
    } else if (m.t === 'l' && typeof m.id === 'string' && m.id !== myId) {
      const p = st.peers.get(m.id); if (p) { st.peers.delete(m.id); mark(st, 'l', p); }
    } else if (m.t === 'e' && typeof m.k === 'string') {
      const s = st.topics.get(m.k); if (!s) return;
      const p = st.peers.get(m.id);
      const msg = frz({ topic: m.k, data: m.d, peer: m.id, by: null, isMe: m.id === myId, sameTab: m.id === myId, kind: 'viewer', guest: false });
      for (const fn of [...s]) try { fn(msg); } catch (e) { console.error(e); }
      void p;
    } else if (m.t === 'f') {
      for (const w of st.waiters.splice(0)) w(st.api);
    }
  }
  function connect() {
    try { ws = new WebSocket(URL_); } catch (e) { later(); return; }
    ws.onopen = () => tx(JSON.stringify({ t: 'hello', id: myId }));
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && typeof m === 'object') onMsg(m); };
    ws.onclose = () => {
      ws = null;
      const was = live; live = false;
      for (const st of rooms.values()) { st.joined = false; if (was) notifyConn(st); }
      later();
    };
    ws.onerror = () => {};
  }
  function later() { setTimeout(connect, Math.min(5000, 400 * Math.pow(2, retry++))); }
  // 페이지가 열려 있는 동안 가끔 신호를 보내 무료 서버가 잠들지 않게 함
  setInterval(() => { if (live) tx('{"t":"k","r":""}'); }, 4 * 60 * 1000);

  const lobby = mkState(''); lobby.api = api(lobby, true); rooms.set('', lobby); lobbyApi = lobby.api;
  connect();
  window.claude = frz({ use: name => new Promise(res => setTimeout(() => res(name === 'room' ? lobbyApi : null), 0)) });
})();
