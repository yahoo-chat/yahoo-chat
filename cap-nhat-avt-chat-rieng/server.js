// May chu chat kieu Yahoo Messenger
// Chay: npm install  roi  npm start
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });
const PORT = process.env.PORT || 3000;

app.get('/manifest.json', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Luu tai khoan vao file data.json ----------
const DATA_FILE = path.join(__dirname, 'data.json');
let db = { users: {}, banned: [], history: {} }; // nick -> { passHash, status, avatar }
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
if (!db.banned) db.banned = [];
if (!db.history) db.history = {};
function saveDb() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function hash(pw) { return crypto.createHash('sha256').update('yahoo-' + pw).digest('hex'); }

// ---------- Quan tri & loc noi dung ----------
const ADMIN_NICKS = ['m8svanquan', 'viet_ngan85']; // nick quan tri, sua tai day neu can
const TU_BAY = ['địt','đụ','lồn','cặc','buồi','đéo','đmm','vcl','vl','clm','súc vật','chó đẻ','mẹ mày','bố mày','fuck','shit','bitch'];
function locTuBay(text) {
  let out = String(text);
  TU_BAY.forEach(w => {
    out = out.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '***');
  });
  return out;
}

function luuLichSu(key, msg) {
  const arr = db.history[key] = db.history[key] || [];
  arr.push(msg);
  if (arr.length > 50) arr.splice(0, arr.length - 50);
  saveDb();
}
function khoaCap(a, b) { return [a, b].sort().join('|'); }

// ---------- Trang thai online ----------
const online = new Map(); // socketId -> nick
function danhSachBanBe() {
  const dangOnline = new Set(online.values());
  return Object.keys(db.users).map(nick => ({
    nick,
    online: dangOnline.has(nick),
    status: db.users[nick].status || '',
    avatar: db.users[nick].avatar || '😀'
  })).sort((a, b) => (b.online - a.online) || a.nick.localeCompare(b.nick));
}
function phatDanhSach() { io.emit('buddy-list', danhSachBanBe()); }


// ---------- Phong chat ----------
const rooms = new Map(); // ten phong -> Set(nick)
['Phòng chung', 'Tám chuyện', 'Bảo hiểm ô tô'].forEach(n => rooms.set(n, new Set()));
function danhSachPhong() {
  return [...rooms.entries()].map(([name, members]) => ({ name, count: members.size }));
}
function phatDanhSachPhong() { io.emit('room-list', danhSachPhong()); }
function phatThanhVien(room) {
  if (!rooms.has(room)) return;
  const members = [...rooms.get(room)].map(nick => ({
    nick,
    avatar: db.users[nick] ? db.users[nick].avatar : '😀',
    status: db.users[nick] ? db.users[nick].status : ''
  }));
  io.to('room:' + room).emit('room-members', { room, members });
}

io.on('connection', (socket) => {
  let myNick = null;

  socket.on('login', ({ nick, password }, cb) => {
    nick = (nick || '').trim().slice(0, 30);
    if (!nick || !password) return cb({ ok: false, error: 'Nhập đủ nick và mật khẩu' });
    if (db.banned.includes(nick)) return cb({ ok: false, error: 'Tài khoản này đã bị quản trị viên khóa' });
    if (db.users[nick]) {
      if (db.users[nick].passHash !== hash(password))
        return cb({ ok: false, error: 'Sai mật khẩu cho nick này' });
    } else {
      db.users[nick] = { passHash: hash(password), status: '', avatar: '😀' };
      saveDb();
    }
    myNick = nick;
    online.set(socket.id, nick);
    socket.join('user:' + nick);
    cb({ ok: true, nick, status: db.users[nick].status, avatar: db.users[nick].avatar, isAdmin: ADMIN_NICKS.includes(nick) });
    phatDanhSach();
    socket.emit('room-list', danhSachPhong());
    const lichSuCuaToi = {};
    Object.entries(db.history).forEach(([key, msgs]) => {
      if (key.startsWith('room:') || key.split('|').includes(nick)) lichSuCuaToi[key] = msgs;
    });
    socket.emit('history', lichSuCuaToi);
    socket.broadcast.emit('system', `${nick} vừa đăng nhập`);
  });

  socket.on('chat', ({ to, text, image }) => {
    if (!myNick || !to || (!text && !image)) return;
    if (image && (typeof image !== 'string' || !image.startsWith('data:image') || image.length > 900000)) return;
    const msg = { from: myNick, to, avatar: db.users[myNick].avatar, status: db.users[myNick].status, text: locTuBay(String(text || '')).slice(0, 1000), image: image || null, time: Date.now() };
    luuLichSu(khoaCap(myNick, to), msg);
    io.to('user:' + to).emit('chat', msg);
    socket.emit('chat', msg); // hien lai cho chinh minh
  });

  socket.on('buzz', ({ to }) => {
    if (!myNick || !to) return;
    io.to('user:' + to).emit('buzz', { from: myNick });
  });

  socket.on('set-status', ({ status, avatar }) => {
    if (!myNick) return;
    if (typeof status === 'string') db.users[myNick].status = status.slice(0, 80);
    if (typeof avatar === 'string' && avatar.length <= 80000) db.users[myNick].avatar = avatar;
    saveDb();
    phatDanhSach();
  });


  socket.on('get-rooms', () => socket.emit('room-list', danhSachPhong()));

  socket.on('create-room', ({ name }, cb) => {
    if (!myNick) return;
    name = String(name || '').trim().slice(0, 40);
    if (!name) return cb && cb({ ok: false, error: 'Nhập tên phòng' });
    if (!rooms.has(name)) rooms.set(name, new Set());
    phatDanhSachPhong();
    cb && cb({ ok: true, name });
  });

  socket.on('join-room', ({ name }) => {
    if (!myNick || !rooms.has(name)) return;
    rooms.get(name).add(myNick);
    socket.join('room:' + name);
    io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã vào phòng` });
    phatDanhSachPhong(); phatThanhVien(name);
  });

  socket.on('leave-room', ({ name }) => {
    if (!myNick || !rooms.has(name)) return;
    rooms.get(name).delete(myNick);
    socket.leave('room:' + name);
    io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
    phatDanhSachPhong(); phatThanhVien(name);
  });

  socket.on('room-chat', ({ room, text, image }) => {
    if (!myNick || !rooms.has(room) || (!text && !image)) return;
    if (image && (typeof image !== 'string' || !image.startsWith('data:image') || image.length > 900000)) return;
    const msg = { room, from: myNick, avatar: db.users[myNick].avatar, status: db.users[myNick].status,
                  text: locTuBay(String(text || '')).slice(0, 1000), image: image || null, time: Date.now() };
    luuLichSu('room:' + room, msg);
    io.to('room:' + room).emit('room-chat', msg);
  });

  socket.on('room-buzz', ({ room }) => {
    if (!myNick || !rooms.has(room)) return;
    socket.to('room:' + room).emit('room-buzz', { room, from: myNick });
  });


  // ----- Quan tri: kich khoi phong / khoa tai khoan -----
  socket.on('kick-room', ({ room, nick }) => {
    if (!ADMIN_NICKS.includes(myNick) || !rooms.has(room) || !nick) return;
    rooms.get(room).delete(nick);
    io.in('user:' + nick).socketsLeave('room:' + room);
    io.to('user:' + nick).emit('kicked-room', { room });
    io.to('room:' + room).emit('room-system', { room, text: `${nick} đã bị quản trị viên mời ra khỏi phòng` });
    phatDanhSachPhong();
  });

  socket.on('ban-user', ({ nick }) => {
    if (!ADMIN_NICKS.includes(myNick) || !nick || ADMIN_NICKS.includes(nick)) return;
    if (!db.banned.includes(nick)) db.banned.push(nick);
    // Xoa avatar + status cua nguoi bi khoa
    if (db.users[nick]) { db.users[nick].avatar = '🚫'; db.users[nick].status = 'Đã bị khóa'; }
    saveDb();
    rooms.forEach((members, name) => {
      if (members.delete(nick)) io.to('room:' + name).emit('room-system', { room: name, text: `${nick} đã bị khóa tài khoản` });
    });
    io.to('user:' + nick).emit('banned');
    io.in('user:' + nick).disconnectSockets(true);
    phatDanhSach(); phatDanhSachPhong();
  });

  socket.on('unban-user', ({ nick }) => {
    if (!ADMIN_NICKS.includes(myNick) || !nick) return;
    db.banned = db.banned.filter(n => n !== nick);
    saveDb();
  });

  socket.on('disconnect', () => {
    if (myNick) {
      online.delete(socket.id);
      rooms.forEach((members, name) => {
        if (members.delete(myNick)) {
          io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
          phatThanhVien(name);
        }
      });
      phatDanhSachPhong();
      phatDanhSach();
      socket.broadcast.emit('system', `${myNick} đã đăng xuất`);
    }
  });
});

server.listen(PORT, () => {
  console.log('May chu chat dang chay tai http://localhost:' + PORT);
});
