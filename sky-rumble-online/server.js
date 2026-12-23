'use strict';
// Sky Rumble 온라인 서버
// - public/ 폴더의 게임 페이지를 보여 주고
// - /ws 에서 플레이어끼리 상태(presence)를 주고받도록 중계합니다.
// 게임 규칙·AI는 각 서버의 "호스트" 브라우저가 돌리고, 이 서버는 메시지만 전달합니다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const ROOM_RE = /^[a-z0-9][a-z0-9_.-]{0,47}$/; // '' 는 로비
const ID_RE = /^[a-z0-9]{12,24}$/;
const MAX_PRES = 4096;          // 플레이어 한 명의 상태 최대 크기 (바이트)
const MAX_ROOMS_PER_PEER = 16;
const MAX_PEERS_PER_ROOM = 64;
const MAX_CONN = 400;
const GRACE_MS = 5000;          // 잠깐 끊겼다 다시 붙으면 같은 사람으로 이어감
const FLUSH_MS = 25;            // 상태를 모아서 보내는 간격

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); res.end(); return; }
  if (u.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  let p;
  try { p = decodeURIComponent(u.pathname); } catch (e) { res.writeHead(400); res.end(); return; }
  if (p === '/' || p === '') p = '/index.html';
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('찾을 수 없어요'); return; }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
const peers = new Map(); // id -> { id, ws, rooms:Set, timer }
const rooms = new Map(); // name -> { members: Map(id -> presenceJSON), dirty: Map(id -> presenceJSON) }

function newId() {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s;
  do { s = ''; for (const b of crypto.randomBytes(16)) s += a[b % 36]; } while (peers.has(s));
  return s;
}
function send(ws, str) { if (ws && ws.readyState === 1 && ws.bufferedAmount < 2e6) ws.send(str); }
function roomMsg(R, str, except) { for (const id of R.members.keys()) if (id !== except) { const P = peers.get(id); if (P) send(P.ws, str); } }

function joinRoom(P, name) {
  let R = rooms.get(name);
  if (!R) { R = { members: new Map(), dirty: new Map() }; rooms.set(name, R); }
  if (!R.members.has(P.id)) {
    if (R.members.size >= MAX_PEERS_PER_ROOM || P.rooms.size >= MAX_ROOMS_PER_PEER) { send(P.ws, JSON.stringify({ t: 'f', r: name })); return; }
    R.members.set(P.id, '{}');
    P.rooms.add(name);
    roomMsg(R, JSON.stringify({ t: 'j', r: name, id: P.id }), P.id);
  }
  // 지금 방에 있는 사람들과 그 상태를 통째로 보냄
  const ps = [];
  for (const [id, s] of R.members) ps.push('[' + JSON.stringify(id) + ',' + s + ']');
  send(P.ws, '{"t":"s","r":' + JSON.stringify(name) + ',"ps":[' + ps.join(',') + ']}');
}
function leaveRoom(P, name) {
  const R = rooms.get(name);
  P.rooms.delete(name);
  if (!R || !R.members.has(P.id)) return;
  R.members.delete(P.id); R.dirty.delete(P.id);
  roomMsg(R, JSON.stringify({ t: 'l', r: name, id: P.id }));
  if (!R.members.size) rooms.delete(name);
}
function dropPeer(P) {
  for (const name of [...P.rooms]) leaveRoom(P, name);
  peers.delete(P.id);
}

setInterval(() => {
  for (const [name, R] of rooms) {
    if (!R.dirty.size) continue;
    const ps = [];
    for (const [id, s] of R.dirty) ps.push('[' + JSON.stringify(id) + ',' + s + ']');
    R.dirty.clear();
    roomMsg(R, '{"t":"P","r":' + JSON.stringify(name) + ',"ps":[' + ps.join(',') + ']}');
  }
}, FLUSH_MS);

wss.on('connection', (ws) => {
  if (wss.clients.size > MAX_CONN) { ws.close(1013, 'busy'); return; }
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let P = null, cnt = 0, win = Date.now();
  const helloT = setTimeout(() => { if (!P) ws.terminate(); }, 10000);

  ws.on('message', (buf, isBin) => {
    const now = Date.now();
    if (now - win > 1000) { win = now; cnt = 0; }
    if (++cnt > 600) { ws.terminate(); return; }
    if (cnt > 200 || isBin) return;
    let m;
    try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (P) return;
      clearTimeout(helloT);
      const want = typeof m.id === 'string' && ID_RE.test(m.id) ? m.id : '';
      const old = want ? peers.get(want) : null;
      if (old && !old.ws) { clearTimeout(old.timer); old.timer = 0; old.ws = ws; P = old; }   // 다시 연결
      else { P = { id: want && !old ? want : newId(), ws, rooms: new Set(), timer: 0 }; peers.set(P.id, P); }
      send(ws, JSON.stringify({ t: 'w', id: P.id }));
      return;
    }
    if (!P || P.ws !== ws) return;
    const r = m.r;
    if (typeof r !== 'string' || (r !== '' && !ROOM_RE.test(r))) return;
    if (m.t === 'j') joinRoom(P, r);
    else if (m.t === 'x') leaveRoom(P, r);
    else if (m.t === 'p') {
      const R = rooms.get(r);
      if (!R || !R.members.has(P.id)) return;
      const d = m.d;
      if (!d || typeof d !== 'object' || Array.isArray(d)) return;
      const s = JSON.stringify(d);
      if (Buffer.byteLength(s) > MAX_PRES) return;
      R.members.set(P.id, s); R.dirty.set(P.id, s);
    } else if (m.t === 'e') {
      const R = rooms.get(r);
      if (!R || !R.members.has(P.id) || typeof m.k !== 'string' || m.k.length > 48) return;
      const s = JSON.stringify({ t: 'e', r, id: P.id, k: m.k, d: m.d === undefined ? null : m.d });
      if (Buffer.byteLength(s) > MAX_PRES + 200) return;
      roomMsg(R, s);
    }
  });

  ws.on('close', () => {
    clearTimeout(helloT);
    if (!P || P.ws !== ws) return;
    P.ws = null;
    const me = P;
    me.timer = setTimeout(() => { if (!me.ws) dropPeer(me); }, GRACE_MS);
  });
  ws.on('error', () => {});
});

// 응답 없는 연결 정리
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  }
}, 20000);

server.listen(PORT, () => console.log('Sky Rumble 서버 실행 중: http://localhost:' + PORT));
