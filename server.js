const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const HOST_PASS = process.env.HOST_PASS || 'doimatkhau';
const PRICE = 10, START = 100;
const players = new Map(); // token -> {name, points, tickets}
const clients = new Set(); // {res, token, host}
let g = { round: 0, phase: 'idle', drawn: [], pot: 0, winner: null, paid: false, log: [] };
let nextId = 1, eventId = 0;
const emit = (type, text) => { g.event = { id: ++eventId, type, text }; };

const rand = n => crypto.randomInt(n);
// 2 tờ của cùng một người ghép lại đủ 90 số, không trùng
function makeTicket(other) {
  const used = new Set(other ? other.rows.flat() : []);
  const pools = Array.from({ length: 9 }, (_, c) => {
    const lo = c ? c * 10 : 1, hi = c === 8 ? 90 : c * 10 + 9;
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter(n => !used.has(n));
  });
  const size = pools.map(p => other ? p.length : 5), quota = [...size];
  const rows = Array.from({ length: 9 }, () => Array(9).fill(null));
  rows.forEach(row => {
    [...quota.keys()].map(c => ({ c, k: quota[c] + rand(1000) / 1001 }))
      .sort((x, y) => y.k - x.k).slice(0, 5).forEach(({ c }) => { quota[c]--; row[c] = 0; });
  });
  pools.forEach((pool, c) => {
    const nums = Array.from({ length: size[c] }, () => pool.splice(rand(pool.length), 1)[0]);
    for (let block = 0; block < 9; block += 3) {
      const cells = rows.slice(block, block + 3).filter(r => r[c] === 0);
      nums.splice(0, cells.length).sort((x, y) => x - y).forEach((n, i) => cells[i][c] = n);
    }
  });
  return { id: nextId++, rows, dead: false };
}
const log = t => { g.log.unshift(t); g.log.length = Math.min(g.log.length, 20); };

function view(c) {
  const me = players.get(c.token);
  const event = g.event && (c.host || g.event.type === 'win') ? g.event : null;
  return { ...g, pending: c.host ? g.pending : null, event, winner: c.host || g.paid ? g.winner && { name: g.winner.name, row: g.winner.row } : null,
    log: c.host ? g.log : [], price: PRICE, host: c.host, me: me || null,
    players: [...players].map(([token, p]) => ({ id: c.host ? token : undefined, name: p.name, points: p.points, debt: p.debt || 0, asking: c.host && !!p.asking,
      count: p.tickets.length,
      tickets: c.host ? p.tickets.map(t => ({ id: t.id, dead: t.dead, rows: t.rows.map(r => r.filter(Boolean)) })) : undefined })) };
}
const send = c => c.res.write(`data: ${JSON.stringify(view(c))}\n\n`);
let timer;
const broadcast = () => { clearTimeout(timer); timer = null; clients.forEach(send); };
// Gộp các thao tác dồn dập (vào phòng, mua vé, cấp điểm) thành 1 lần gửi
const broadcastSoon = () => { timer ||= setTimeout(broadcast, 300); };

const actions = {
  join(b) {
    const name = String(b.name || '').trim().slice(0, 20);
    if (!name) return 'Hãy nhập tên';
        const old = players.get(b.token);
    if (!old) players.set(b.token, { name, points: START, tickets: [] });
    else if (old.name !== name) { log(`${old.name} đổi tên thành ${name}`); old.name = name; }
  },
  buy(b, p) {
    if (!p) return 'Bạn chưa vào phòng';
    if (g.phase !== 'selling') return 'Chưa mở bán vé';
    if (p.tickets.length >= 2) return 'Tối đa 2 vé';
    if (p.points < PRICE) return 'Không đủ điểm';
    p.points -= PRICE; g.pot += PRICE; p.tickets.push(makeTicket(p.tickets[0]));
  },
  claim(b, p) {
    if (g.phase !== 'drawing') return 'Lượt này không nhận Bú';
    const t = p && p.tickets.find(t => t.id === b.ticket);
    const row = t && t.rows[b.row] && t.rows[b.row].filter(Boolean);
    if (!row || t.dead) return 'Vé không hợp lệ';
    if (row.every(n => g.drawn.includes(n))) {
      g.phase = 'checking'; g.winner = { token: b.token, name: p.name, row, ticket: t.id };
      emit('claim', `${p.name} Bú đúng hàng ${row.join(', ')} (vé #${t.id}). Hãy bấm Trả thưởng`);
      log(`${p.name} Bú đúng: ${row.join(', ')}`);
    } else {
      t.dead = true;
      emit('cancel', `${p.name} Bú sai, vé #${t.id} đã bị hủy`);
      log(`${p.name} Bú sai (vé #${t.id}, số chưa ra: ${row.filter(n => !g.drawn.includes(n)).join(', ')}). Vé đã hủy`);
    }
  },
  open() {
    if (['closed', 'drawing', 'checking'].includes(g.phase)) return 'Hãy kết thúc lượt hiện tại trước';
    if (g.phase === 'selling') return 'Đang bán vé rồi';
        g.pending = null;
    players.forEach(p => p.tickets = []);
    g = { ...g, round: g.round + 1, phase: 'selling', drawn: [], winner: null, paid: false, log: [] };
  },
  draw() {
        if (g.pending) return 'Hãy hiện số vừa bốc trước';
    if (g.phase === 'selling' || g.phase === 'closed') {
      if (![...players.values()].some(p => p.tickets.length)) return 'Chưa ai mua vé';
      g.phase = 'drawing';
    }
    if (g.phase !== 'drawing') return 'Hãy mở bán vé trước';
    const left = Array.from({ length: 90 }, (_, i) => i + 1).filter(n => !g.drawn.includes(n));
    if (!left.length) return 'Đã hết số';
        g.pending = left[rand(left.length)];
  },
  reveal() {
    if (g.phase !== 'drawing' || !g.pending) return 'Chưa có số để hiện';
    g.drawn.push(g.pending); g.pending = null;
  },
  pay() {
    if (!g.winner || g.paid) return 'Không có thưởng cần trả';
    players.get(g.winner.token).points += g.pot;
        const w = players.get(g.winner.token), back = Math.min(w.debt || 0, w.points);
    if (back) { w.points -= back; w.debt -= back; log(`${w.name} trả nợ ${back} điểm`); }
    log(`Đã trả ${g.pot} điểm cho ${g.winner.name}`);
    emit('win', `${g.winner.name} thắng ${g.pot} điểm với hàng ${g.winner.row.join(', ')}`);
    g.pot = 0; g.paid = true; g.phase = 'ended';
  },
  skip() {
    if (g.phase !== 'checking') return 'Không có vé nào đang chờ trả thưởng';
    const t = players.get(g.winner.token).tickets.find(t => t.id === g.winner.ticket);
    t.dead = true;
    log(`Bỏ qua trả thưởng vé #${t.id} của ${g.winner.name}, chơi tiếp`);
    g.winner = null; g.phase = 'drawing';
  },
  stop() {
    if (g.phase !== 'selling') return 'Không trong lúc bán vé';
    g.phase = 'closed';
  },
  end() {
    if (g.phase === 'idle' || g.phase === 'ended') return 'Không có lượt đang chơi';
    players.forEach(p => { p.points += p.tickets.length * PRICE; });
    g.pot = 0; g.winner = null; g.phase = 'ended';
    log('Quản trò kết thúc lượt, đã hoàn điểm mua vé');
  },
    give(b) {
    const p = players.get(b.player);
    if (!['selling', 'closed', 'drawing'].includes(g.phase)) return 'Chỉ phát vé khi đang có lượt chơi';
    if (!p) return 'Không tìm thấy người chơi';
    if (p.tickets.length >= 2) return 'Người này đã đủ 2 vé';
    if (p.points < PRICE) return 'Người này không đủ điểm, hãy cấp điểm trước';
    p.points -= PRICE; g.pot += PRICE; p.tickets.push(makeTicket(p.tickets[0]));
    log(`Quản trò phát vé cho ${p.name}`);
  },
    borrow(b, p) {
    if (!p) return 'Bạn chưa vào phòng';
    if (p.points > 0) return 'Chỉ vay được khi còn 0 điểm';
    if (p.asking) return 'Bạn đã gửi yêu cầu, chờ quản trò';
    p.asking = true; log(`${p.name} xin vay điểm`);
  },
  grant(b) {
    const p = players.get(b.player), n = Number(b.amount);
    if (!p || !Number.isInteger(n) || !n || Math.abs(n) > 100000) return 'Số điểm không hợp lệ';
    p.points = Math.max(0, p.points + n);
        if (p.asking && n > 0) { p.debt = (p.debt || 0) + n; p.asking = false; }
    log(`Cấp ${n} điểm cho ${p.name}`);
  }
};
const HOST_ONLY = ['open', 'draw', 'pay', 'stop', 'end', 'grant', 'skip', 'reveal', 'give'];
const isHost = pass => pass === HOST_PASS;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    const c = { res, token: url.searchParams.get('token'), host: isHost(url.searchParams.get('pass')) };
    clients.add(c); send(c);
    req.on('close', () => clients.delete(c));
  } else if (req.method === 'POST' && url.pathname === '/action') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      let error, b;
      try {
        b = JSON.parse(body);
        if (!Object.hasOwn(actions, b.type) || typeof b.token !== 'string') error = 'Yêu cầu sai';
        else if (HOST_ONLY.includes(b.type) && !isHost(b.pass)) error = 'Chỉ quản trò được làm';
        else error = actions[b.type](b, players.get(b.token));
      } catch { error = 'Yêu cầu sai'; }
      if (!error) ['join', 'buy', 'grant'].includes(b.type) ? broadcastSoon() : broadcast();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error }));
    });
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(__dirname, 'public/index.html')).pipe(res);
  }
}).listen(PORT, () => console.log('http://localhost:' + PORT));
setInterval(() => clients.forEach(c => c.res.write(': ping\n\n')), 25000);
