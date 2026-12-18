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
const io = new Server(server, { maxHttpBufferSize: 20e6 });
const PORT = process.env.PORT || 3000;

app.get('/manifest.json', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'public', 'manifest.json'));
});
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Luu tai khoan vao file data.json ----------
const DATA_FILE = path.join(__dirname, 'data.json');
let db = { users: {}, banned: [], history: {}, rooms: [], roomAvatars: {}, roomManagers: {}, vapid: null, pushSubs: {}, roomFollowers: {}, mutes: {}, chatPerms: {}, pins: {} }; // nick -> { passHash, status, avatar }
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
if (!db.banned) db.banned = [];
if (!db.history) db.history = {};
if (!Array.isArray(db.rooms)) db.rooms = [];
if (!db.roomAvatars || typeof db.roomAvatars !== 'object') db.roomAvatars = {};
if (!db.roomManagers || typeof db.roomManagers !== 'object') db.roomManagers = {};
if (!db.pushSubs || typeof db.pushSubs !== 'object') db.pushSubs = {};
if (!db.roomFollowers || typeof db.roomFollowers !== 'object') db.roomFollowers = {};
if (!db.mutes || typeof db.mutes !== 'object') db.mutes = {};
  if (!db.chatPerms || typeof db.chatPerms !== 'object') db.chatPerms = {};
  if (!db.pins || typeof db.pins !== 'object') db.pins = {};
function chuanHoaDb() {
  if (!db.users || typeof db.users !== 'object') db.users = {};
  if (!db.banned) db.banned = [];
  if (!db.history) db.history = {};
  if (!Array.isArray(db.rooms)) db.rooms = [];
  if (!db.roomAvatars || typeof db.roomAvatars !== 'object') db.roomAvatars = {};
  if (!db.roomManagers || typeof db.roomManagers !== 'object') db.roomManagers = {};
  if (!db.pushSubs || typeof db.pushSubs !== 'object') db.pushSubs = {};
  if (!db.roomFollowers || typeof db.roomFollowers !== 'object') db.roomFollowers = {};
  if (!db.mutes || typeof db.mutes !== 'object') db.mutes = {};
  if (!db.chatPerms || typeof db.chatPerms !== 'object') db.chatPerms = {};
  if (!db.pins || typeof db.pins !== 'object') db.pins = {};
}
// ---------- Luu du lieu ra ngoai (MongoDB Atlas mien phi) ----------
// Dat bien moi truong MONGODB_URI tren Render la du lieu khong con mat
// khi Render khoi dong lai/cap nhat. Chua dat thi luu file nhu cu.
let mongoCol = null;
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (mongoCol) {
      const { _id, ...data } = db;
      const kichThuoc = JSON.stringify(data).length;
      if (kichThuoc > 12 * 1024 * 1024)
        console.log('CANH BAO: du lieu da ' + Math.round(kichThuoc / 1048576) + 'MB, gan tran 16MB cua MongoDB - can tach bang du lieu/anh ra kho rieng');
      mongoCol.replaceOne({ _id: 'yahoo-chat' }, { _id: 'yahoo-chat', data }, { upsert: true })
        .catch(e => console.log('LOI LUU MONGODB - du lieu moi co the khong duoc luu:', e.message));
    } else {
      try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
    }
  }, 400);
}
async function napDuLieuNgoai() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.log('Chua co MONGODB_URI, luu du lieu vao file (Render mien phi se xoa khi khoi dong lai)'); return; }
  try {
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    mongoCol = client.db('yahoo_chat').collection('du_lieu');
    const doc = await mongoCol.findOne({ _id: 'yahoo-chat' });
    if (doc && doc.data && doc.data.users) {
      db = doc.data;
      chuanHoaDb();
      console.log('Da nap du lieu tu MongoDB:', Object.keys(db.users).length, 'tai khoan');
    } else {
      console.log('MongoDB chua co du lieu, se luu du lieu hien tai len');
      saveDb();
    }
  } catch (e) {
    console.log('Khong ket noi duoc MongoDB, tam luu file:', e.message);
    mongoCol = null;
  }
}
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

// ---------- Kiem tra du lieu nguoi dung gui len (chong chen ma doc) ----------
// Nick chi gom chu, so, dau _ . - (khong chua dau nhay, ngoac, the HTML...)
const NICK_HOP_LE = /^[\p{L}\p{N}_.\-]{1,30}$/u;
// Anh chi chap nhan data URL base64 dung chuan, khong chua ky tu la
const ANH_HOP_LE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
function anhHopLe(image, maxLen) {
  return typeof image === 'string' && image.length <= maxLen && ANH_HOP_LE.test(image);
}
function avatarHopLe(a) {
  if (typeof a !== 'string') return false;
  if (a.startsWith('data:image')) return anhHopLe(a, 80000);
  return a.length <= 8 && !/[<>"'&]/.test(a); // emoji ngan
}

// ---------- Thong bao day (push) khi thoat app ----------
const webpush = require('web-push');
if (!db.vapid) { db.vapid = webpush.generateVAPIDKeys(); saveDb(); }
webpush.setVapidDetails('mailto:admin@vietbaohiem.life', db.vapid.publicKey, db.vapid.privateKey);
function guiPush(nick, title, body, tuNguoi, tuPhong, laCuocGoi, dongThongBaoGoi) {
  const mute = db.mutes[nick];
  if (mute) {
    if (mute.all) return;
    if (tuNguoi && (mute.users || []).includes(tuNguoi)) return;
    if (tuPhong && (mute.rooms || []).includes(tuPhong)) return;
  }
  const subs = db.pushSubs[nick] || [];
  subs.forEach(sub => {
    // TTL 1 ngay + urgency high: may tat/offline lau van nhan duoc khi mo lai
    webpush.sendNotification(sub, JSON.stringify({ title, body, call: !!laCuocGoi, callEnd: !!dongThongBaoGoi }), { TTL: laCuocGoi ? 60 : 86400, urgency: 'high' }).catch(err => {
      // 400/401/403: dang ky cu khong con khop khoa bao mat cua may chu -> bo
      if ([400, 401, 403, 404, 410].includes(err.statusCode)) {
        db.pushSubs[nick] = (db.pushSubs[nick] || []).filter(x => x.endpoint !== sub.endpoint);
        saveDb();
      }
    });
  });
}

// ---------- Trang thai online ----------
const online = new Map(); // socketId -> nick
function danhSachBanBe() {
  const dangOnline = new Set(online.values());
  return Object.keys(db.users).map(nick => ({
    nick,
    online: dangOnline.has(nick),
    status: db.users[nick].status || '',
    avatar: db.users[nick].avatar || '😀',
    profile: { job: (db.users[nick].profile || {}).job || '', area: (db.users[nick].profile || {}).area || '' }
  })).sort((a, b) => (b.online - a.online) || a.nick.localeCompare(b.nick));
}
function phatDanhSach() { io.emit('buddy-list', danhSachBanBe()); }


// ---------- Phong chat ----------
const rooms = new Map(); // ten phong -> Set(nick)
const PHONG_MAC_DINH = ['Phòng chung', 'Tám chuyện', 'Bảo hiểm ô tô'];
PHONG_MAC_DINH.forEach(n => rooms.set(n, new Set()));
db.rooms.forEach(n => { if (typeof n === 'string' && n) rooms.set(n.slice(0, 40), new Set()); });
function danhSachPhong() {
  return [...rooms.entries()].map(([name, members]) => ({ name, count: members.size, avatar: db.roomAvatars[name] || '🏠', manager: db.roomManagers[name] || null }));
}
function phatDanhSachPhong() { io.emit('room-list', danhSachPhong()); }
function phatThanhVien(room) {
  if (!rooms.has(room)) return;
  const members = [...rooms.get(room)].map(nick => ({
    nick,
    avatar: db.users[nick] ? db.users[nick].avatar : '😀',
    status: db.users[nick] ? db.users[nick].status : '',
    profile: db.users[nick] ? { job: (db.users[nick].profile || {}).job || '', area: (db.users[nick].profile || {}).area || '' } : {},
    manager: db.roomManagers[room] === nick
  }));
  io.to('room:' + room).emit('room-members', { room, members });
}

function dangOnline(nick) {
  const room = io.sockets.adapter.rooms.get('user:' + nick);
  return !!(room && room.size > 0);
}
const thuDangNhap = new Map(); // chong do mat khau
// Nhat ky cuoc goi: ghi vao lich su chat rieng cua hai ben
const cuocGoiCho = {};
function ketThucCuocGoi(khoa, ketQua) {
  const c = cuocGoiCho[khoa];
  if (!c) return;
  delete cuocGoiCho[khoa];
  clearTimeout(c.timer);
  if (c.timerNhac) clearInterval(c.timerNhac);
  const bieuTuong = c.kind === 'audio' ? '📞' : '📹';
  const tenLoai = c.kind === 'audio' ? 'Cuộc gọi' : 'Cuộc gọi video';
  let text;
  if (ketQua === 'missed') text = `${bieuTuong} ${tenLoai} nhỡ từ ${c.from}`;
  else if (ketQua === 'rejected') text = `${bieuTuong} ${tenLoai} bị từ chối`;
  else {
    const giay = Math.max(1, Math.round((Date.now() - (c.answeredAt || c.at)) / 1000));
    const phut = Math.floor(giay / 60), giayLe = giay % 60;
    text = `${bieuTuong} ${tenLoai} • ${phut > 0 ? phut + ' phút ' : ''}${giayLe} giây`;
  }
  const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), from: c.from, to: c.to,
                avatar: (db.users[c.from] || {}).avatar, status: '', text, image: null, time: Date.now(), callLog: true };
  luuLichSu(khoa, msg);
  io.to('user:' + c.from).emit('chat', msg);
  io.to('user:' + c.to).emit('chat', msg);
  if (ketQua === 'missed') {
    io.to('user:' + c.from).emit('call-signal', { from: c.to, data: { type: 'end' } });
    io.to('user:' + c.to).emit('call-signal', { from: c.from, data: { type: 'end' } });
    guiPush(c.to, 'Yahoo Chat', `${tenLoai} nhỡ từ ${c.from}`, c.from, null, false, true);
  }
}

io.on('connection', (socket) => {
  let myNick = null;
  let lanGuiCuoi = 0;
  function quaNhanh() { // chong spam tin/buzz
    const now = Date.now();
    if (now - lanGuiCuoi < 300) return true;
    lanGuiCuoi = now;
    return false;
  }

  socket.on('login', ({ nick, password }, cb) => {
    const khoaThu = (socket.handshake.address || '') + '|' + (nick || '');
    const lanThu = thuDangNhap.get(khoaThu);
    if (lanThu && lanThu.chanDen > Date.now())
      return cb({ ok: false, error: 'Đăng nhập sai quá nhiều lần. Chờ vài phút rồi thử lại.' });
    nick = (nick || '').trim().slice(0, 30);
    if (!nick || !password) return cb({ ok: false, error: 'Nhập đủ nick và mật khẩu' });
    if (!NICK_HOP_LE.test(nick)) return cb({ ok: false, error: 'Nick chỉ gồm chữ, số và dấu _ . - (không dấu cách, không ký tự đặc biệt)' });
    if (db.banned.includes(nick)) return cb({ ok: false, error: 'Tài khoản này đã bị quản trị viên khóa' });
    if (db.users[nick]) {
      if (db.users[nick].passHash !== hash(password)) {
        const t = thuDangNhap.get(khoaThu) || { sai: 0, chanDen: 0 };
        t.sai += 1;
        if (t.sai >= 8) { t.chanDen = Date.now() + 5 * 60 * 1000; t.sai = 0; }
        thuDangNhap.set(khoaThu, t);
        return cb({ ok: false, error: 'Sai mật khẩu cho nick này' });
      }
      thuDangNhap.delete(khoaThu);
    } else {
      if (String(password).length < 6)
        return cb({ ok: false, error: 'Nick mới cần mật khẩu từ 6 ký tự trở lên' });
      db.users[nick] = { passHash: hash(password), status: '', avatar: '😀' };
      saveDb();
    }
    myNick = nick;
    online.set(socket.id, nick);
    socket.join('user:' + nick);
    cb({ ok: true, nick, status: db.users[nick].status, avatar: db.users[nick].avatar, isAdmin: ADMIN_NICKS.includes(nick), profile: db.users[nick].profile || {}, vapidKey: db.vapid.publicKey, mutes: db.mutes[nick] || { all: false, users: [], rooms: [] }, blocked: Object.entries(db.chatPerms).filter(([k,v]) => v === 'blocked:' + nick).map(([k]) => k.split('|').find(n => n !== nick)) });
    phatDanhSach();
    socket.emit('room-list', danhSachPhong());
    const lichSuCuaToi = {};
    Object.entries(db.history).forEach(([key, msgs]) => {
      // Chi gui lich su chat rieng cua chinh minh; lich su phong gui khi vao phong
      if (!key.startsWith('room:') && key.split('|').includes(nick)) lichSuCuaToi[key] = msgs;
    });
    socket.emit('history', lichSuCuaToi);
    const yeuCauCho = Object.entries(db.chatPerms)
      .filter(([k, v]) => v.startsWith('pending:') && k.split('|').includes(nick) && v !== 'pending:' + nick)
      .map(([k]) => k.split('|').find(n => n !== nick));
    socket.emit('chat-requests', yeuCauCho);
    socket.broadcast.emit('system', `${nick} vừa đăng nhập`);
    // Dang co cuoc goi reo toi nick nay (luc goi ho offline, gio mo app tu thong bao):
    // gui lai offer + ICE da luu, khong thi ho mo app cung khong thay cuoc goi nao
    Object.values(cuocGoiCho).forEach(c => {
      if (c.to === nick && !c.answered && c.offer && dangOnline(c.from)) {
        socket.emit('call-signal', { from: c.from, data: c.offer });
        (c.ice || []).forEach(candidate => socket.emit('call-signal', { from: c.from, data: { type: 'ice', candidate } }));
        io.to('user:' + c.from).emit('call-status', { to: nick, online: true });
      }
    });
  });

  socket.on('chat', ({ to, text, image }, ack) => {
    if (!myNick || !to || (!text && !image) || quaNhanh()) return;
    if (!db.users[to]) return;
    // Lan dau chat rieng can nguoi kia dong y (chong spam); quan tri duoc mien
    if (to !== myNick && !ADMIN_NICKS.includes(myNick)) {
      const khoa = khoaCap(myNick, to);
      const quyen = db.chatPerms[khoa];
      if (quyen === 'blocked:' + to || quyen === 'blocked:' + myNick) { if (ack) ack({ ok: false, lyDo: 'blocked' }); return; }
      // Bi tu choi thi 7 ngay sau moi duoc gui yeu cau lai, tranh spam thong bao
      if (typeof quyen === 'string' && quyen.startsWith('rejected:' + to + ':')) {
        const lucTuChoi = Number(quyen.split(':')[2]) || 0;
        if (Date.now() - lucTuChoi < 7 * 24 * 60 * 60 * 1000) { if (ack) ack({ ok: false, lyDo: 'rejected' }); return; }
      }
      // Da tung chat rieng voi nhau tu truoc (truoc khi co co che dong y)
      // thi khong bat xin phep lai
      if (!quyen && (db.history[khoa] || []).length) { db.chatPerms[khoa] = 'ok'; saveDb(); }
      else if (quyen !== 'ok') {
        if (quyen === 'pending:' + to) {
          db.chatPerms[khoa] = 'ok'; saveDb(); // hai ben cung muon chat
          io.to('user:' + to).emit('chat-accepted', { from: myNick });
        } else {
          if (quyen !== 'pending:' + myNick) {
            db.chatPerms[khoa] = 'pending:' + myNick; saveDb();
            io.to('user:' + to).emit('chat-request', { from: myNick, avatar: db.users[myNick].avatar, status: db.users[myNick].status });
            guiPush(to, 'Yahoo Chat', myNick + ' muốn chat với bạn', myNick, null);
          }
          if (ack) ack({ ok: false, lyDo: 'pending' });
          return;
        }
      }
    }
    if (ack) ack({ ok: true });
    if (image && !anhHopLe(image, 900000)) return;
    const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), from: myNick, to, avatar: db.users[myNick].avatar, status: db.users[myNick].status, text: locTuBay(String(text || '')).slice(0, 1000), image: image || null, time: Date.now() };
    luuLichSu(khoaCap(myNick, to), msg);
    io.to('user:' + to).emit('chat', msg);
    if (to !== myNick) guiPush(to, 'Yahoo Chat: ' + myNick, msg.text || 'Đã gửi một ảnh', myNick, null);
    socket.emit('chat', msg); // hien lai cho chinh minh
  });

  // Trang thai "dang nhap..." - chi chuyen khi da duoc dong y chat (chong lam phien)
  let lucTypingCuoi = 0;
  socket.on('typing', ({ to, room } = {}) => {
    if (!myNick || Date.now() - lucTypingCuoi < 1500) return;
    lucTypingCuoi = Date.now();
    if (room) {
      if (!rooms.has(room) || !rooms.get(room).has(myNick)) return;
      socket.to('room:' + room).emit('typing', { from: myNick, room });
      return;
    }
    if (!to || to === myNick || !db.users[to]) return;
    const khoa = khoaCap(myNick, to);
    const quyen = db.chatPerms[khoa];
    if (typeof quyen === 'string' && quyen.startsWith('blocked:')) return;
    if (!ADMIN_NICKS.includes(myNick) && quyen !== 'ok' && !(!quyen && (db.history[khoa] || []).length)) return;
    io.to('user:' + to).emit('typing', { from: myNick });
  });

  socket.on('chat-respond', ({ from, dongY }) => {
    if (!myNick || !from || !db.users[from]) return;
    const khoa = khoaCap(myNick, from);
    if (db.chatPerms[khoa] !== 'pending:' + from) return;
    if (dongY) {
      db.chatPerms[khoa] = 'ok'; saveDb();
      io.to('user:' + from).emit('chat-accepted', { from: myNick });
    } else {
      db.chatPerms[khoa] = 'rejected:' + myNick + ':' + Date.now(); saveDb();
    }
  });
  socket.on('chat-block', ({ nick, chan }) => {
    if (!myNick || !nick || nick === myNick || !db.users[nick]) return;
    const khoa = khoaCap(myNick, nick);
    if (chan) db.chatPerms[khoa] = 'blocked:' + myNick;
    else if (db.chatPerms[khoa] === 'blocked:' + myNick) db.chatPerms[khoa] = 'unblocked:' + myNick; // bo chan xong phai xin chat lai, khong tu mo lai du da co lich su cu
    saveDb();
  });

  // ---------- Chat video webcam (WebRTC, may chu chi chuyen tin hieu) ----------
  // ---------- Goi video / goi thuong (WebRTC) + nhat ky cuoc goi ----------
  socket.on('call-signal', ({ to, data }) => {
    if (!myNick || !to || !data || !db.users[to]) return;
    const quyenChan = db.chatPerms[khoaCap(myNick, to)];
    if (to !== myNick && typeof quyenChan === 'string' && quyenChan.startsWith('blocked:')) return;
    if (to !== myNick && !ADMIN_NICKS.includes(myNick)) {
      const quyen = db.chatPerms[khoaCap(myNick, to)];
      const daTungChat = (db.history[khoaCap(myNick, to)] || []).length > 0;
      // Tin hieu tra loi trong cuoc goi dang dien ra (nghe may/ICE/ket thuc) luon
      // duoc qua: quan tri goi cho nguoi chua tung chat thi nguoi do van nghe may duoc
      const dangTrongCuocGoi = !!cuocGoiCho[khoaCap(myNick, to)] && data.type !== 'offer';
      if (quyen !== 'ok' && !daTungChat && !dangTrongCuocGoi) return;
    }
    const khoa = khoaCap(myNick, to);
    if (data.type === 'offer') {
      const cu = cuocGoiCho[khoa];
      if (cu && cu.timerNhac) clearInterval(cu.timerNhac);
      const noiDungGoi = myNick + (data.kind === 'audio' ? ' đang gọi cho bạn' : ' đang gọi video cho bạn');
      cuocGoiCho[khoa] = { from: myNick, to, kind: data.kind === 'audio' ? 'audio' : 'video', at: Date.now(), answered: false,
        offer: data, ice: [],
        timer: setTimeout(() => ketThucCuocGoi(khoa, 'missed'), 45000),
        // Ben kia chua mo app thi cu 12 giay gui lai thong bao cuoc goi (rung + keu lai)
        // cho toi khi nghe may/ket thuc, thay vi keu 1 lan roi im tren man hinh khoa
        timerNhac: setInterval(() => {
          const c = cuocGoiCho[khoa];
          if (!c || c.answered) return;
          if (!dangOnline(to)) guiPush(to, '📞 Cuộc gọi đến', noiDungGoi, myNick, null, true);
        }, 12000) };
      guiPush(to, '📞 Cuộc gọi đến', noiDungGoi, myNick, null, true);
      socket.emit('call-status', { to, online: dangOnline(to) });
    } else if (data.type === 'ice') {
      const c = cuocGoiCho[khoa];
      if (c && c.from === myNick && !c.answered && c.ice.length < 50) c.ice.push(data.candidate);
    } else if (data.type === 'answer') {
      const c = cuocGoiCho[khoa];
      if (c) { c.answered = true; c.answeredAt = Date.now(); clearTimeout(c.timer); if (c.timerNhac) clearInterval(c.timerNhac); }
    } else if (data.type === 'busy') {
      ketThucCuocGoi(khoa, 'rejected');
    } else if (data.type === 'end') {
      const c = cuocGoiCho[khoa];
      if (c) ketThucCuocGoi(khoa, c.answered ? 'ended' : (myNick === c.to ? 'rejected' : 'missed'));
    }
    io.to('user:' + to).emit('call-signal', { from: myNick, data });
  });

  // Xem ho so day du (gom so dien thoai) chi khi bam xem tung nguoi,
  // khong phat kem danh sach ban be cho tat ca
  socket.on('get-profile', ({ nick }, cb) => {
    if (!myNick || !nick || !db.users[nick] || !cb) return;
    cb({ ok: true, profile: db.users[nick].profile || {} });
  });

  socket.on('buzz', ({ to }) => {
    if (!myNick || !to || !db.users[to] || quaNhanh()) return;
    // BUZZ cung phai qua co che dong y/chan nhu tin nhan, khong thi nguoi la
    // rung man hinh spam duoc du chua duoc dong y chat
    const khoa = khoaCap(myNick, to);
    const quyen = db.chatPerms[khoa];
    if (quyen === 'blocked:' + to) return;
    if (to !== myNick && !ADMIN_NICKS.includes(myNick)
        && quyen !== 'ok' && !(!quyen && (db.history[khoa] || []).length)) return;
    io.to('user:' + to).emit('buzz', { from: myNick });
  });

  socket.on('set-status', ({ status, avatar }) => {
    if (!myNick) return;
    if (typeof status === 'string') db.users[myNick].status = locTuBay(status).slice(0, 80);
    if (avatarHopLe(avatar)) db.users[myNick].avatar = avatar;
    saveDb();
    phatDanhSach();
  });


  socket.on('set-profile', ({ phone, job, area }) => {
    if (!myNick) return;
    db.users[myNick].profile = {
      phone: locTuBay(String(phone || '')).slice(0, 20),
      job: locTuBay(String(job || '')).slice(0, 60),
      area: locTuBay(String(area || '')).slice(0, 60)
    };
    saveDb();
    phatDanhSach();
  });

  // Quan tri chi dinh quan ly phong
  socket.on('set-room-manager', ({ room, nick }, cb) => {
    if (!ADMIN_NICKS.includes(myNick) || !rooms.has(room)) return;
    nick = String(nick || '').trim();
    if (nick && !db.users[nick]) return cb && cb({ ok: false, error: 'Không có nick "' + nick + '" trong hệ thống' });
    if (nick) db.roomManagers[room] = nick; else delete db.roomManagers[room];
    saveDb();
    phatDanhSachPhong(); phatThanhVien(room);
    io.to('room:' + room).emit('room-system', { room, text: nick ? `${nick} được chỉ định làm quản lý phòng` : 'Phòng không còn quản lý' });
    cb && cb({ ok: true });
  });

  socket.on('push-subscribe', (payload) => {
    // payload: { sub, test } — ban cu gui thang sub, van nhan duoc
    const sub = payload && payload.sub ? payload.sub : payload;
    const guiThu = !!(payload && payload.test);
    if (!myNick || !sub || typeof sub.endpoint !== 'string') return;
    if (!sub.endpoint.startsWith('https://') || sub.endpoint.length > 500) return;
    if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return;
    const list = db.pushSubs[myNick] = db.pushSubs[myNick] || [];
    if (!list.some(x => x.endpoint === sub.endpoint)) {
      list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
      while (list.length > 5) list.shift();
      saveDb();
    }
    // Chi gui thong bao thu khi nguoi dung bam nut Bat thong bao,
    // khong gui moi lan dang nhap (se thanh spam)
    if (guiThu) guiPush(myNick, 'Yahoo Chat', 'Thông báo đã bật thành công! Có tin nhắn mới bạn sẽ nhận được như thế này.');
  });

  socket.on('logout', () => {
    if (!myNick) return;
    delete db.pushSubs[myNick];
    saveDb();
  });

  socket.on('set-mutes', (mutes) => {
    if (!myNick || !mutes || typeof mutes !== 'object') return;
    db.mutes[myNick] = {
      all: !!mutes.all,
      users: Array.isArray(mutes.users) ? mutes.users.filter(x => typeof x === 'string').slice(0, 200) : [],
      rooms: Array.isArray(mutes.rooms) ? mutes.rooms.filter(x => typeof x === 'string').slice(0, 200) : []
    };
    saveDb();
  });

  socket.on('get-rooms', () => socket.emit('room-list', danhSachPhong()));

  socket.on('create-room', ({ name }, cb) => {
    if (!myNick) return;
    if (!ADMIN_NICKS.includes(myNick))
      return cb && cb({ ok: false, error: 'Chỉ quản trị viên mới tạo được phòng. Liên hệ quản trị viên viet_ngan85 hoặc Zalo 0899.85.1985 để tạo phòng.' });
    name = locTuBay(String(name || '').trim()).slice(0, 40);
    if (!name) return cb && cb({ ok: false, error: 'Nhập tên phòng' });
    if (!rooms.has(name)) {
      rooms.set(name, new Set());
      if (!db.rooms.includes(name)) { db.rooms.push(name); saveDb(); }
    }
    phatDanhSachPhong();
    cb && cb({ ok: true, name });
  });

  socket.on('set-room-avatar', ({ room, avatar }) => {
    if (!ADMIN_NICKS.includes(myNick) || !rooms.has(room)) return;
    if (!avatarHopLe(avatar)) return;
    db.roomAvatars[room] = avatar;
    saveDb();
    phatDanhSachPhong();
  });

  socket.on('delete-room', ({ name }, cb) => {
    if (!ADMIN_NICKS.includes(myNick))
      return cb && cb({ ok: false, error: 'Chỉ quản trị viên mới xóa được phòng.' });
    name = String(name || '');
    if (PHONG_MAC_DINH.includes(name))
      return cb && cb({ ok: false, error: 'Không xóa được 3 phòng mặc định.' });
    if (!rooms.has(name))
      return cb && cb({ ok: false, error: 'Phòng không còn tồn tại.' });
    rooms.delete(name);
    db.rooms = db.rooms.filter(n => n !== name);
    delete db.roomAvatars[name];
    delete db.roomManagers[name];
    delete db.roomFollowers[name];
    delete db.history['room:' + name];
    saveDb();
    io.in('room:' + name).socketsLeave('room:' + name);
    io.emit('room-deleted', { room: name, by: myNick });
    phatDanhSachPhong();
    cb && cb({ ok: true, name });
  });

  socket.on('join-room', ({ name }) => {
    if (!myNick || !rooms.has(name)) return;
    rooms.get(name).add(myNick);
    socket.join('room:' + name);
    const fl = db.roomFollowers[name] = db.roomFollowers[name] || [];
    if (!fl.includes(myNick)) { fl.push(myNick); saveDb(); }
    socket.emit('room-history', { room: name, msgs: db.history['room:' + name] || [] });
    socket.emit('room-pin', { room: name, pin: db.pins[name] || null });
    io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã vào phòng` });
    phatDanhSachPhong(); phatThanhVien(name);
  });

  // ---------- Ghim tin nhan/anh trong phong (quan tri + quan ly phong) ----------
  socket.on('pin-msg', ({ room, id }) => {
    if (!myNick || !rooms.has(room)) return;
    if (!ADMIN_NICKS.includes(myNick) && db.roomManagers[room] !== myNick) return;
    const msg = (db.history['room:' + room] || []).find(m => m.id === id);
    if (!msg || msg.recalled) return;
    db.pins[room] = { id: msg.id, from: msg.from, text: msg.text, image: msg.image, time: msg.time, pinnedBy: myNick };
    saveDb();
    io.to('room:' + room).emit('room-pin', { room, pin: db.pins[room] });
  });
  socket.on('unpin-msg', ({ room }) => {
    if (!myNick || !rooms.has(room)) return;
    if (!ADMIN_NICKS.includes(myNick) && db.roomManagers[room] !== myNick) return;
    delete db.pins[room]; saveDb();
    io.to('room:' + room).emit('room-pin', { room, pin: null });
  });

  socket.on('leave-room', ({ name }) => {
    if (!myNick || !rooms.has(name)) return;
    rooms.get(name).delete(myNick);
    socket.leave('room:' + name);
    io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
    phatDanhSachPhong(); phatThanhVien(name);
  });

  socket.on('room-chat', ({ room, text, image }) => {
    if (!myNick || !rooms.has(room) || (!text && !image) || quaNhanh()) return;
    if (!rooms.get(room).has(myNick)) return; // phai o trong phong moi chat duoc
    if (image && !anhHopLe(image, 900000)) return;
    const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), room, from: myNick, avatar: db.users[myNick].avatar, status: db.users[myNick].status,
                  text: locTuBay(String(text || '')).slice(0, 1000), image: image || null, time: Date.now() };
    luuLichSu('room:' + room, msg);
    io.to('room:' + room).emit('room-chat', msg);
    (db.roomFollowers[room] || []).forEach(nick => {
      if (nick !== myNick) guiPush(nick, 'Yahoo Chat: ' + myNick + ' trong phòng ' + room, msg.text || 'Đã gửi một ảnh', myNick, room);
    });
  });

  // ---------- Thu hoi / sua tin nhan; quan tri xoa tin vi pham ----------
  function timTin(id, room, to) {
    if (room) return { msg: (db.history['room:' + room] || []).find(m => m.id === id) };
    const rieng = (db.history[khoaCap(myNick, to || '')] || []).find(m => m.id === id);
    if (rieng) return { msg: rieng };
    // Quan tri tim trong moi cuoc chat rieng
    if (ADMIN_NICKS.includes(myNick)) {
      for (const arr of Object.values(db.history)) {
        const m = arr.find(x => x.id === id);
        if (m) return { msg: m };
      }
    }
    return { msg: null };
  }
  function phatCapNhatTin(msg, room) {
    const goi = { id: msg.id, room: room || null, from: msg.from, to: msg.to || null,
                  text: msg.text, image: msg.image, recalled: !!msg.recalled, edited: !!msg.edited };
    if (room) io.to('room:' + room).emit('msg-updated', goi);
    else { io.to('user:' + msg.from).emit('msg-updated', goi); io.to('user:' + msg.to).emit('msg-updated', goi); }
  }
  socket.on('msg-recall', ({ id, room, to }) => {
    if (!myNick || !id) return;
    const { msg } = timTin(id, room, to);
    if (!msg || msg.recalled) return;
    const laQuanTri = ADMIN_NICKS.includes(myNick);
    const laQuanLyPhong = room && db.roomManagers[room] === myNick;
    if (msg.from !== myNick && !laQuanTri && !laQuanLyPhong) return;
    msg.recalled = true; msg.text = ''; msg.image = null;
    msg.recalledBy = msg.from === myNick ? 'self' : 'admin';
    saveDb(); phatCapNhatTin(msg, room);
  });
  socket.on('msg-edit', ({ id, room, to, text }) => {
    if (!myNick || !id || !text) return;
    const { msg } = timTin(id, room, to);
    if (!msg || msg.recalled || msg.from !== myNick || msg.image) return;
    if (Date.now() - msg.time > 30 * 60 * 1000) return; // chi sua trong 30 phut
    msg.text = locTuBay(String(text)).slice(0, 1000);
    msg.edited = true;
    saveDb(); phatCapNhatTin(msg, room);
  });

  socket.on('room-buzz', ({ room }) => {
    if (!myNick || !rooms.has(room) || quaNhanh()) return;
    if (!rooms.get(room).has(myNick)) return;
    socket.to('room:' + room).emit('room-buzz', { room, from: myNick });
  });


  // ----- Quan tri: kich khoi phong / khoa tai khoan -----
  socket.on('kick-room', ({ room, nick }) => {
    const duocKich = ADMIN_NICKS.includes(myNick) || db.roomManagers[room] === myNick;
    if (!duocKich || !rooms.has(room) || !nick || ADMIN_NICKS.includes(nick)) return;
    rooms.get(room).delete(nick);
    io.in('user:' + nick).socketsLeave('room:' + room);
    io.to('user:' + nick).emit('kicked-room', { room });
    io.to('room:' + room).emit('room-system', { room, text: `${nick} đã bị ${myNick} mời ra khỏi phòng` });
    phatDanhSachPhong(); phatThanhVien(room);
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

  // Quan tri dat lai mat khau cho nguoi quen mat khau (khong con mat nick)
  socket.on('admin-reset-pass', ({ nick, newPass } = {}, cb) => {
    if (!ADMIN_NICKS.includes(myNick) || typeof cb !== 'function') return;
    if (!nick || !db.users[nick]) return cb({ ok: false, error: 'Không có nick này trong hệ thống' });
    if (ADMIN_NICKS.includes(nick)) return cb({ ok: false, error: 'Không đặt lại mật khẩu cho nick quản trị' });
    if (typeof newPass !== 'string' || newPass.length < 6) return cb({ ok: false, error: 'Mật khẩu mới cần từ 6 ký tự' });
    db.users[nick].passHash = hash(newPass);
    for (const k of [...thuDangNhap.keys()]) if (k.endsWith('|' + nick)) thuDangNhap.delete(k);
    saveDb();
    io.to('user:' + nick).emit('system', 'Quản trị viên đã đặt lại mật khẩu cho bạn. Hãy đăng nhập lại bằng mật khẩu mới.');
    io.in('user:' + nick).disconnectSockets(true);
    cb({ ok: true });
  });

  socket.on('unban-user', ({ nick }) => {
    if (!ADMIN_NICKS.includes(myNick) || !nick) return;
    db.banned = db.banned.filter(n => n !== nick);
    saveDb();
  });


  // ----- Quan tri: sao luu / khoi phuc du lieu -----
  // Render ban mien phi xoa data.json moi lan cap nhat/khoi dong lai may chu,
  // nen quan tri tai ban sao luu ve may va khoi phuc lai khi can.
  socket.on('admin-backup', (cb) => {
    if (!ADMIN_NICKS.includes(myNick) || typeof cb !== 'function') return;
    cb({ ok: true, data: db });
  });

  socket.on('admin-restore', ({ data, force }, cb) => {
    if (!ADMIN_NICKS.includes(myNick) || typeof cb !== 'function') return;
    try {
      if (!data || typeof data !== 'object' || !data.users || typeof data.users !== 'object')
        return cb({ ok: false, error: 'File sao lưu không đúng định dạng' });
      // Chot chan khoi phuc nham file gan nhu trong (sao luu sau khi Render
      // da xoa du lieu): neu du lieu hien tai nhieu hon file, dung lai va
      // bao ro so lieu de quan tri xac nhan lan hai moi ghi de.
      const demTin = (h) => (h && typeof h === 'object')
        ? Object.values(h).reduce((n, m) => n + (Array.isArray(m) ? m.length : 0), 0) : 0;
      const hienTai = { users: Object.keys(db.users || {}).length, msgs: demTin(db.history) };
      const trongFile = { users: Object.keys(data.users).length, msgs: demTin(data.history) };
      if (!force && (hienTai.users > trongFile.users || hienTai.msgs > trongFile.msgs)) {
        return cb({ ok: false, needForce: true, hienTai, trongFile,
          error: 'File sao lưu ít dữ liệu hơn dữ liệu hiện tại' });
      }
      const users = {};
      for (const [nick, u] of Object.entries(data.users).slice(0, 500)) {
        if (!NICK_HOP_LE.test(nick) || !u || !/^[a-f0-9]{64}$/.test(u.passHash || '')) continue;
        users[nick] = {
          passHash: u.passHash,
          status: locTuBay(String(u.status || '')).slice(0, 80),
          avatar: avatarHopLe(u.avatar) ? u.avatar : '😀',
          profile: (u.profile && typeof u.profile === 'object') ? {
            phone: locTuBay(String(u.profile.phone || '')).slice(0, 20),
            job: locTuBay(String(u.profile.job || '')).slice(0, 60),
            area: locTuBay(String(u.profile.area || '')).slice(0, 60)
          } : {}
        };
      }
      const banned = Array.isArray(data.banned)
        ? data.banned.filter(n => typeof n === 'string' && NICK_HOP_LE.test(n)).slice(0, 500) : [];
      const history = {};
      if (data.history && typeof data.history === 'object') {
        for (const [key, msgs] of Object.entries(data.history).slice(0, 500)) {
          if (!Array.isArray(msgs)) continue;
          history[String(key).slice(0, 120)] = msgs.slice(-50).filter(m => m && typeof m === 'object').map(m => ({
            id: typeof m.id === 'string' ? m.id.slice(0, 60) : (Date.now() + '-' + Math.random().toString(36).slice(2, 8)),
            recalled: !!m.recalled, edited: !!m.edited,
            recalledBy: (m.recalledBy === 'self' || m.recalledBy === 'admin') ? m.recalledBy : undefined,
            room: typeof m.room === 'string' ? m.room.slice(0, 40) : undefined,
            from: typeof m.from === 'string' ? m.from.slice(0, 30) : '',
            to: typeof m.to === 'string' ? m.to.slice(0, 30) : undefined,
            avatar: avatarHopLe(m.avatar) ? m.avatar : '😀',
            status: locTuBay(String(m.status || '')).slice(0, 80),
            text: m.recalled ? '' : locTuBay(String(m.text || '')).slice(0, 1000),
            image: m.recalled ? null : (anhHopLe(m.image, 900000) ? m.image : null),
            time: typeof m.time === 'number' ? m.time : Date.now()
          }));
        }
      }
      const roomNames = Array.isArray(data.rooms)
        ? data.rooms.filter(n => typeof n === 'string' && n.trim()).map(n => locTuBay(n.trim()).slice(0, 40)).slice(0, 100) : [];
      const roomAvatars = {};
      if (data.roomAvatars && typeof data.roomAvatars === 'object') {
        for (const [n, a] of Object.entries(data.roomAvatars).slice(0, 100)) {
          if (avatarHopLe(a)) roomAvatars[String(n).slice(0, 40)] = a;
        }
      }
      const roomManagers = {};
      if (data.roomManagers && typeof data.roomManagers === 'object') {
        for (const [n, nick] of Object.entries(data.roomManagers).slice(0, 100)) {
          if (typeof nick === 'string' && NICK_HOP_LE.test(nick)) roomManagers[String(n).slice(0, 40)] = nick;
        }
      }
      // Khoa bao mat thong bao + dang ky thong bao cua tung may + nguoi theo
      // doi phong cung phai khoi phuc tu file sao luu. Neu giu khoa moi cua
      // may chu sau khi Render xoa du lieu, moi dang ky thong bao cu se lech
      // khoa va khong ai nhan duoc thong bao nua.
      let vapid = db.vapid;
      if (data.vapid && typeof data.vapid.publicKey === 'string' && typeof data.vapid.privateKey === 'string'
          && data.vapid.publicKey.length >= 80 && data.vapid.privateKey.length >= 40) {
        vapid = { publicKey: data.vapid.publicKey, privateKey: data.vapid.privateKey };
      }
      const pushSubs = {};
      if (data.pushSubs && typeof data.pushSubs === 'object') {
        for (const [nick, subs] of Object.entries(data.pushSubs).slice(0, 500)) {
          if (!NICK_HOP_LE.test(nick) || !Array.isArray(subs)) continue;
          const hopLe = subs.filter(s => s && typeof s.endpoint === 'string'
            && s.endpoint.startsWith('https://') && s.keys
            && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string').slice(0, 10);
          if (hopLe.length) pushSubs[nick] = hopLe;
        }
      }
      const roomFollowers = {};
      if (data.roomFollowers && typeof data.roomFollowers === 'object') {
        for (const [n, nicks] of Object.entries(data.roomFollowers).slice(0, 100)) {
          if (Array.isArray(nicks))
            roomFollowers[String(n).slice(0, 40)] = nicks.filter(x => typeof x === 'string' && NICK_HOP_LE.test(x)).slice(0, 500);
        }
      }
      const mutes = {};
      if (data.mutes && typeof data.mutes === 'object') {
        for (const [nick, m] of Object.entries(data.mutes).slice(0, 500)) {
          if (!NICK_HOP_LE.test(nick) || !m || typeof m !== 'object') continue;
          mutes[nick] = { all: !!m.all,
            users: Array.isArray(m.users) ? m.users.filter(x => typeof x === 'string').slice(0, 200) : [],
            rooms: Array.isArray(m.rooms) ? m.rooms.filter(x => typeof x === 'string').slice(0, 200) : [] };
        }
      }
      const chatPerms = {};
      if (data.chatPerms && typeof data.chatPerms === 'object') {
        for (const [k, v] of Object.entries(data.chatPerms).slice(0, 2000)) {
          if (typeof v !== 'string') continue;
          if (v === 'ok' || /^(pending|blocked|unblocked):[^|:]{1,30}$/.test(v) || /^rejected:[^|:]{1,30}:\d+$/.test(v))
            chatPerms[String(k).slice(0, 70)] = v;
        }
      }
      const pins = {};
      if (data.pins && typeof data.pins === 'object') {
        for (const [n, pin] of Object.entries(data.pins).slice(0, 100)) {
          if (!pin || typeof pin !== 'object') continue;
          pins[String(n).slice(0, 40)] = {
            id: typeof pin.id === 'string' ? pin.id.slice(0, 60) : '',
            from: typeof pin.from === 'string' ? pin.from.slice(0, 30) : '',
            text: locTuBay(String(pin.text || '')).slice(0, 1000),
            image: anhHopLe(pin.image, 900000) ? pin.image : null,
            time: typeof pin.time === 'number' ? pin.time : Date.now(),
            pinnedBy: typeof pin.pinnedBy === 'string' ? pin.pinnedBy.slice(0, 30) : '' };
        }
      }
      db = { users, banned, history, rooms: roomNames, roomAvatars, roomManagers, vapid, pushSubs, roomFollowers, mutes, chatPerms, pins };
      chuanHoaDb();
      try { webpush.setVapidDetails('mailto:admin@vietbaohiem.life', db.vapid.publicKey, db.vapid.privateKey); } catch (e) {}
      // Danh sach phong phai khop dung file sao luu: phong tu tao khong co
      // trong file thi go khoi danh sach dang chay, tranh phong da xoa song lai.
      [...rooms.keys()].forEach(n => {
        if (!PHONG_MAC_DINH.includes(n) && !roomNames.includes(n)) {
          rooms.delete(n);
          io.in('room:' + n).socketsLeave('room:' + n);
          io.emit('room-deleted', { room: n, by: myNick });
        }
      });
      roomNames.forEach(n => { if (!rooms.has(n)) rooms.set(n, new Set()); });
      saveDb();
      phatDanhSach(); phatDanhSachPhong();
      cb({ ok: true, users: Object.keys(users).length, banned: banned.length });
    } catch (e) {
      cb({ ok: false, error: 'Không khôi phục được, kiểm tra lại file sao lưu' });
    }
  });

  socket.on('disconnect', () => {
    if (myNick) {
      online.delete(socket.id);
      // Nguoi goi thoat han trong luc dang reo (chua nghe may): dung chuong ben kia,
      // ghi cuoc goi nho, thay vi de ben kia reo het 45 giay
      if (![...online.values()].includes(myNick)) {
        Object.entries(cuocGoiCho).forEach(([khoa, c]) => {
          if (c.from === myNick && !c.answered) {
            io.to('user:' + c.to).emit('call-signal', { from: myNick, data: { type: 'end' } });
            ketThucCuocGoi(khoa, 'missed');
          }
        });
      }
      // Dang nhap ca dien thoai lan may tinh: dong mot noi thi noi kia van online trong phong
      if ([...online.values()].includes(myNick)) { phatDanhSach(); return; }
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

napDuLieuNgoai().then(() => {
  db.rooms.forEach(n => { if (typeof n === 'string' && n && !rooms.has(n)) rooms.set(n.slice(0, 40), new Set()); });
  if (!db.vapid) { db.vapid = webpush.generateVAPIDKeys(); saveDb(); }
  try { webpush.setVapidDetails('mailto:admin@vietbaohiem.life', db.vapid.publicKey, db.vapid.privateKey); } catch (e) {}
  server.listen(PORT, () => {
    console.log('May chu chat dang chay tai http://localhost:' + PORT);
  });
});
