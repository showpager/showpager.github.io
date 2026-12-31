// Локальный сервер KUKARE.KO: раздаёт игру и сводит игроков по порту 13337. Нужен только Node.js, ничего устанавливать не надо
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), { spawn } = require('child_process');
const PORT = +process.env.PETUH_PORT || 13337, ROOT = __dirname, OPEN = process.argv.includes('--open'), MAX = 17, PAGE = { '/': 'index.html', '/index.html': 'index.html', '/game.js': 'game.js', ...Object.fromEntries(['full', 'compact', 'layer-clean', 'layer-white', 'layer-red', 'layer-slogan'].map((n) => [`/logo/${n}.webp`, `logo/${n}.webp`])) };
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.json': 'application/json' };
const ips = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address).sort((a, b) => (b.startsWith('192.168.') ? 1 : 0) - (a.startsWith('192.168.') ? 1 : 0));
/* наружу отдаются только страница игры, её код и папка assets */
const server = http.createServer((q, r) => {
  let u; try { u = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; } if (u === '/ping') { r.writeHead(200, { 'Content-Type': 'text/plain' }).end('petuh'); return; }
  let f = PAGE[u] && path.join(ROOT, PAGE[u]); if (!f && u.startsWith('/assets/')) { const a = path.join(ROOT, 'assets'), p = path.normalize(path.join(ROOT, u)); if (p.startsWith(a + path.sep) && TYPE[path.extname(p).toLowerCase()]) f = p; }
  if (!f || q.method !== 'GET') { r.writeHead(404).end(); return; } fs.readFile(f, (e, d) => { if (e) { r.writeHead(404).end(); return; } r.writeHead(200, { 'Content-Type': TYPE[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }).end(d); });
});
/* ---------- игроки ---------- */
let seq = 0, L = [], opts = { rounds: 2, arena: 'auto' }, M = null, T = null, last = '', timer = null, count = 0; // M идёт бой, T сетка турнира
const send = (c, o) => c.sock.writable && c.sock.write(pack(1, Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)))), all = (o, skip) => { const s = JSON.stringify(o); for (const c of L) if (c !== skip) send(c, s); }, name = (s, d) => String(s ?? '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, 16) || d, id = (s) => (/^[a-z0-9_]{1,24}$/.test(s) ? s : 'sore');
const next = () => { if (!T) return null; for (let r = 0; r < T.R.length; r++) for (let i = 0; i < T.R[r].length; i++) { const m = T.R[r][i]; if (m.w == null && m.a != null && m.b != null) return { r, i, a: m.a, b: m.b }; } return null; };
const need = () => { if (M) return []; const n = next(); return n ? [T.P[n.a].id, T.P[n.b].id] : L.map((c) => c.id); };
function lobby() { const n = next(); all({ t: 'lobby', players: L.map((c) => ({ id: c.id, name: c.name, bird: c.bird, ready: c.ready })), ...opts, need: need(), R: T?.R ?? null, P: T?.P ?? null, next: n, last, count, ips: ips(), port: PORT, busy: !!M }); }
function advance(r, i, w, sc) { const m = T.R[r][i]; m.w = w; m.sc = sc; if (T.R[r + 1]) T.R[r + 1][i >> 1][i % 2 ? 'b' : 'a'] = w ? m.b : m.a; }
/* сетка на любое число игроков: пустые места проходят дальше без боя */
function draw() {
  const P = L.map((c) => ({ id: c.id, name: c.name, bird: c.bird })); for (let i = P.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; } let n = 2; while (n < P.length) n *= 2; const R = []; for (let k = n / 2; k >= 1; k /= 2) R.push(Array.from({ length: k }, () => ({ a: null, b: null, w: null, sc: null }))); T = { P, R };
  const order = []; for (let i = 0; i < n / 2; i++) order.push([i, 'a']); for (let i = 0; i < n / 2; i++) order.push([i, 'b']); P.forEach((_, i) => { const [k, s] = order[i]; R[0][k][s] = i; }); R[0].forEach((m, i) => { if (m.b == null) advance(0, i, 0, null); });
}
const ROUND = { 1: 'Финал', 2: 'Полуфинал', 4: 'Четвертьфинал' };
function check() { // все нужные игроки готовы: отсчёт и старт
  const N = need(), ok = !M && N.length > 1 && L.length > 1 && N.every((k) => L.find((c) => c.id === k)?.ready); if (!ok) { if (timer) { clearInterval(timer); timer = null; count = 0; } return; } if (timer) return; count = 3; timer = setInterval(() => { count--; if (count > 0) return lobby(); clearInterval(timer); timer = null; begin(); }, 800);
}
function begin() {
  if (L.length > 2 && !next()) { draw(); last = ''; } if (L.length === 2 && !next()) T = null; const n = next(), a = n ? L.find((c) => c.id === T.P[n.a].id) : L[0], b = n ? L.find((c) => c.id === T.P[n.b].id) : L[1]; if (!a || !b) return lobby(); if (n) { T.P[n.a].bird = a.bird; T.P[n.b].bird = b.bird; } for (const c of L) c.ready = false; M = { a, b, n, at: Date.now() }; const o = (c) => ({ id: c.id, name: c.name, bird: c.bird }); lobby(); all({ t: 'match', a: o(a), b: o(b), rounds: opts.rounds, arena: opts.arena, label: n ? ROUND[T.R[n.r].length] ?? 'Турнир' : '' });
}
function finish(w, sc, why) { if (!M) return; const { a, b, n } = M, W = w ? b : a; if (n) advance(n.r, n.i, w, sc); last = why ?? `${W.name} победил${sc ? ` со счётом ${Math.max(...sc)}:${Math.min(...sc)}` : ''}`; if (n && !next()) last = `Чемпион турнира: ${W.name}`; M = null; all({ t: 'end', w, fast: !!why }); lobby(); }
function gone(c) {
  const i = L.indexOf(c); if (i < 0) return; L.splice(i, 1); console.log(`Вышел: ${c.name}. Игроков: ${L.length}`); if (M && (M.a === c || M.b === c)) finish(M.a === c ? 1 : 0, null, `${c.name} вышел, победа соперника`);
  for (let g = 0; T && g < 20; g++) { const n = next(); if (!n) break; const a = L.some((q) => q.id === T.P[n.a].id), b = L.some((q) => q.id === T.P[n.b].id); if (a && b || M) break; advance(n.r, n.i, a ? 0 : 1, null); } if (L.length < 2) T = null; if (!L.length) { last = ''; } check(); lobby();
}
function got(c, m) {
  if (m.t === 'hello' || m.t === 'set') { c.name = name(m.name, c.name); c.bird = id(m.bird); if (m.t === 'hello') console.log(`Зашёл: ${c.name}. Игроков: ${L.length}`); return lobby(); } if (m.t === 'ready') { if (!M && need().includes(c.id)) c.ready = !!m.on; check(); return lobby(); }
  if (m.t === 'opts') { if (c === L[0] && !M) { if ([1, 2, 3].includes(m.rounds)) opts.rounds = m.rounds; opts.arena = id(m.arena); } return lobby(); } if (!M) return; if ((m.t === 'k' || m.t === 'm') && c === M.b) return send(M.a, m); if (c !== M.a) return; if (m.t === 's' || m.t === 'e' || m.t === 'round') return all(m, c); if (m.t === 'result') { const s = Array.isArray(m.score) ? m.score.slice(0, 2).map((v) => Math.max(0, Math.min(9, v | 0))) : null; finish(m.w ? 1 : 0, s); }
}
/* ---------- WebSocket без библиотек ---------- */
function pack(op, d) { const n = d.length, h = n < 126 ? Buffer.from([128 | op, n]) : n < 65536 ? Buffer.from([128 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 128 | op; b[1] = 127; b.writeUInt32BE(0, 2); b.writeUInt32BE(n, 6); return b; })(); return Buffer.concat([h, d]); }
server.on('upgrade', (q, s) => {
  const k = q.headers['sec-websocket-key'], o = q.headers.origin; let host = ''; try { host = o ? new URL(o).host : ''; } catch { /* неверный адрес */ } if (q.url !== '/ws' || !k || o && host !== q.headers.host) { s.destroy(); return; }
  s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(k + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n'); s.setNoDelay(true); const c = { id: ++seq, sock: s, name: `Игрок ${seq}`, bird: 'sore', ready: false, ok: Date.now() }; if (L.length >= MAX - 1) { send(c, { t: 'full' }); s.end(); return; } L.push(c); send(c, { t: 'you', id: c.id, name: c.name }); lobby();
  let B = Buffer.alloc(0); const bye = () => { gone(c); s.destroy(); }; c.bye = bye; s.on('error', bye); s.on('close', () => gone(c));
  s.on('data', (d) => {
    c.ok = Date.now(); B = B.length ? Buffer.concat([B, d]) : d; if (B.length > 1 << 20) return bye();
    for (;;) { if (B.length < 2) return; const op = B[0] & 15, fin = B[0] & 128, mask = B[1] & 128; let n = B[1] & 127, h = 2; if (n === 126) { if (B.length < 4) return; n = B.readUInt16BE(2); h = 4; } else if (n === 127) return bye(); if (!mask || !fin) return bye(); if (B.length < h + 4 + n) return; const key = B.subarray(h, h + 4), p = Buffer.from(B.subarray(h + 4, h + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= key[i & 3]; B = B.subarray(h + 4 + n); if (op === 8) return bye(); if (op === 9) { s.write(pack(10, p)); continue; } if (op === 2) { if (M && c === M.a) { const f = pack(2, p); for (const t of L) if (t !== c && t.sock.writable && t.sock.writableLength < 400000) t.sock.write(f); } continue; } if (op !== 1) continue; let m; try { m = JSON.parse(p.toString('utf8')); } catch { continue; } if (m && typeof m === 'object') got(c, m); }
  });
});
setInterval(() => { for (const c of [...L]) { if (Date.now() - c.ok > 25000) c.bye(); else c.sock.writable && c.sock.write(pack(9, Buffer.alloc(0))); } }, 8000).unref();
/* ---------- запуск ---------- */
function openGame() { const u = `http://localhost:${PORT}`, E = process.env, J = (b, p) => b && path.join(b, p), L1 = [J(E.ProgramFiles, 'Google\\Chrome\\Application\\chrome.exe'), J(E['ProgramFiles(x86)'], 'Google\\Chrome\\Application\\chrome.exe'), J(E.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe'), J(E['ProgramFiles(x86)'], 'Microsoft\\Edge\\Application\\msedge.exe'), J(E.ProgramFiles, 'Microsoft\\Edge\\Application\\msedge.exe')], b = L1.find((p) => p && fs.existsSync(p)); if (b) spawn(b, [`--app=${u}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref(); else spawn('cmd', ['/c', 'start', '', u], { detached: true, stdio: 'ignore' }).unref(); }
/* кто уже отвечает на порту: наша игра, чужая программа или никто */
const ping = (host) => new Promise((ok) => { const q = http.get({ host, port: PORT, path: '/ping', timeout: 1500 }, (r) => { let d = ''; r.on('data', (x) => { if (d.length < 200) d += x; }); r.on('end', () => ok(d === 'petuh' ? 'ours' : 'other')); }); q.on('timeout', () => { q.destroy(); ok('other'); }); q.on('error', (e) => ok(e.code === 'ECONNREFUSED' || e.code === 'EADDRNOTAVAIL' || e.code === 'ENETUNREACH' || e.code === 'EAFNOSUPPORT' ? '' : 'other')); });
const busy = () => { console.error(`\n  Порт ${PORT} занят другой программой.\n  Найди её окно (часто это «python -m http.server ${PORT}»), закрой и запусти «Играть.bat» ещё раз.\n`); process.exit(2); };
const already = () => { console.log('Сервер уже работает, открываю игру.'); if (OPEN) openGame(); setTimeout(() => process.exit(0), 700); };
server.on('error', (e) => { if (e.code === 'EADDRINUSE') return busy(); if (e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL') return server.listen(PORT, '0.0.0.0'); console.error('Сервер не запустился:', e.message); process.exit(1); });
server.on('listening', () => { console.log(`\n  KUKARE.KO: сервер работает\n\n  На этом компьютере:  http://localhost:${PORT}`); for (const a of ips()) console.log(`  Для друзей:          http://${a}:${PORT}`); console.log('\n  Чтобы выключить сервер, закрой это окно.\n'); if (OPEN) openGame(); });
Promise.all([ping('127.0.0.1'), ping('::1')]).then((r) => (r.includes('other') ? busy() : r.includes('ours') ? already() : server.listen({ port: PORT, host: '::', ipv6Only: false })));
