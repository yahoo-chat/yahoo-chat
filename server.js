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
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.get('/manifest.json', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Luu tai khoan vao file data.json ----------
const DATA_FILE = path.join(__dirname, 'data.json');
let db = { users: {} }; // nick -> { passHash, status, avatar }
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
function saveDb() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function hash(pw) { return crypto.createHash('sha256').update('yahoo-' + pw).digest('hex'); }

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

io.on('connection', (socket) => {
  let myNick = null;

  socket.on('login', ({ nick, password }, cb) => {
    nick = (nick || '').trim().slice(0, 30);
    if (!nick || !password) return cb({ ok: false, error: 'Nhập đủ nick và mật khẩu' });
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
    cb({ ok: true, nick, status: db.users[nick].status, avatar: db.users[nick].avatar });
    phatDanhSach();
    socket.emit('room-list', danhSachPhong());
    socket.broadcast.emit('system', `${nick} vừa đăng nhập`);
  });

  socket.on('chat', ({ to, text }) => {
    if (!myNick || !to || !text) return;
    const msg = { from: myNick, to, text: String(text).slice(0, 1000), time: Date.now() };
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
    phatDanhSachPhong();
  });

  socket.on('leave-room', ({ name }) => {
    if (!myNick || !rooms.has(name)) return;
    rooms.get(name).delete(myNick);
    socket.leave('room:' + name);
    io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
    phatDanhSachPhong();
  });

  socket.on('room-chat', ({ room, text }) => {
    if (!myNick || !rooms.has(room) || !text) return;
    io.to('room:' + room).emit('room-chat', {
      room, from: myNick, text: String(text).slice(0, 1000), time: Date.now()
    });
  });

  socket.on('room-buzz', ({ room }) => {
    if (!myNick || !rooms.has(room)) return;
    socket.to('room:' + room).emit('room-buzz', { room, from: myNick });
  });

  socket.on('disconnect', () => {
    if (myNick) {
      online.delete(socket.id);
      rooms.forEach((members, name) => {
        if (members.delete(myNick)) {
          io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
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
