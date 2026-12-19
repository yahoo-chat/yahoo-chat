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
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Luu tai khoan vao file data.json ----------
const DATA_FILE = path.join(__dirname, 'data.json');
let db = { users: {}, banned: [], history: {}, rooms: [], roomAvatars: {}, roomManagers: {}, vapid: null, pushSubs: {}, roomFollowers: {}, mutes: {}, chatPerms: {}, pins: {}, gameStats: {}, gameH2H: {} }; // nick -> { passHash, status, avatar }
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
  if (!db.gameStats || typeof db.gameStats !== 'object') db.gameStats = {};
  if (!db.gameH2H || typeof db.gameH2H !== 'object') db.gameH2H = {};
const CAC_LOAI_GAME = ['caro', 'chess', 'xiangqi', 'pool'];
// Nick trung ten thuoc tinh cua Object (__proto__, constructor...) lam hong
// cau truc du lieu va khong dang ky/dang nhap duoc -> cam han
const NICK_CAM = new Set(['__proto__', 'constructor', 'prototype']);
const NICK_HOP_LE = /^[\p{L}\p{N}_.\-]{1,30}$/u; // dinh nghia som vi chuanHoaDb() chay ngay khi nap file
function coUser(nick) {
  return typeof nick === 'string' && Object.prototype.hasOwnProperty.call(db.users, nick);
}
function soTySoHopLe(v) { // so nguyen khong am, chan tren tranh file sao luu doc
  return Number.isInteger(v) && v >= 0 ? Math.min(v, 1000000) : 0;
}
function lamSachTySoGame(stats, h2h) {
  const sachStats = {};
  if (stats && typeof stats === 'object') {
    for (const [nick, theoGame] of Object.entries(stats).slice(0, 2000)) {
      if (!NICK_HOP_LE.test(nick) || NICK_CAM.has(nick) || !theoGame || typeof theoGame !== 'object') continue;
      const muc = {};
      for (const loai of CAC_LOAI_GAME) {
        const t = theoGame[loai];
        if (t && typeof t === 'object')
          muc[loai] = { win: soTySoHopLe(t.win), draw: soTySoHopLe(t.draw), loss: soTySoHopLe(t.loss) };
      }
      if (Object.keys(muc).length) sachStats[nick] = muc;
    }
  }
  const sachH2H = {};
  if (h2h && typeof h2h === 'object') {
    for (const [khoa, theoGame] of Object.entries(h2h).slice(0, 5000)) {
      const cap = String(khoa).split('|');
      if (cap.length !== 2 || cap[0] === cap[1] || !cap.every(n => NICK_HOP_LE.test(n) && !NICK_CAM.has(n))) continue;
      if (!theoGame || typeof theoGame !== 'object') continue;
      const muc = {};
      for (const loai of CAC_LOAI_GAME) {
        const t = theoGame[loai];
        if (!t || typeof t !== 'object' || !t.thang || typeof t.thang !== 'object') continue;
        muc[loai] = { thang: { [cap[0]]: soTySoHopLe(t.thang[cap[0]]), [cap[1]]: soTySoHopLe(t.thang[cap[1]]) },
                      hoa: soTySoHopLe(t.hoa) };
      }
      if (Object.keys(muc).length) sachH2H[cap.slice().sort().join('|')] = muc;
    }
  }
  return { gameStats: sachStats, gameH2H: sachH2H };
}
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
  const tySoSach = lamSachTySoGame(db.gameStats, db.gameH2H);
  db.gameStats = tySoSach.gameStats;
  db.gameH2H = tySoSach.gameH2H;
}
chuanHoaDb();
// ---------- Luu du lieu ra ngoai (MongoDB Atlas mien phi) ----------
// Dat bien moi truong MONGODB_URI tren Render la du lieu khong con mat
// khi Render khoi dong lai/cap nhat. Chua dat thi luu file nhu cu.
let mongoCol = null;
let saveTimer = null;
let lucBaoLoiLuuCuoi = 0;
function baoQuanTriLuuDuLieu(text) {
  // Bao cho quan tri dang online khi du lieu gan tran / luu that bai,
  // toi da 1 lan/gio de khong spam
  if (Date.now() - lucBaoLoiLuuCuoi < 60 * 60 * 1000) return;
  lucBaoLoiLuuCuoi = Date.now();
  ADMIN_NICKS.forEach(n => io.to('user:' + n).emit('system', '⚠️ ' + text));
}
// Tin thoai base64 ~540k ky tu/tin, lich su 50 tin/phong la >16MB (tran
// document MongoDB) chi voi ~32 tin thoai dai trong mot phong: luu se that
// bai va file sao luu/khoi phuc qua socket (tran 20MB) cung hong theo.
// Giu tong du lieu <=12MB bang cach don ban ghi am CU NHAT truoc (de lai
// dong chu bao het han), tin moi nhat va tin ghim duoc giu lau nhat.
const DB_TOI_DA = 12 * 1024 * 1024;
function donDepTinThoaiCu() {
  let kichThuoc;
  try { kichThuoc = JSON.stringify(db).length; } catch (e) { return false; }
  if (kichThuoc <= DB_TOI_DA) return false;
  let canDon = kichThuoc - DB_TOI_DA;
  const ungVien = [];
  for (const msgs of Object.values(db.history || {}))
    if (Array.isArray(msgs)) for (const m of msgs)
      if (m && typeof m.voice === 'string' && m.voice) ungVien.push(m);
  ungVien.sort((x, y) => (x.time || 0) - (y.time || 0));
  // Tin ghim don sau cung (quan tri co y giu lai), chi don khi van con thua
  const ghim = Object.values(db.pins || {}).filter(pin => pin && typeof pin.voice === 'string' && pin.voice)
    .sort((x, y) => (x.time || 0) - (y.time || 0));
  let daDon = false;
  for (const m of [...ungVien, ...ghim]) {
    if (canDon <= 0) break;
    canDon -= m.voice.length;
    m.voice = null; m.voiceDuration = null;
    if (!m.text) m.text = '🎤 Tin nhắn thoại (bản ghi cũ đã được dọn để tiết kiệm dung lượng)';
    daDon = true;
  }
  if (daDon) console.log('Da don ban ghi am cu de giu du lieu duoi 12MB (tran MongoDB 16MB)');
  return daDon;
}
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    donDepTinThoaiCu();
    if (mongoCol) {
      const { _id, ...data } = db;
      const kichThuoc = JSON.stringify(data).length;
      if (kichThuoc > 12 * 1024 * 1024) {
        console.log('CANH BAO: du lieu da ' + Math.round(kichThuoc / 1048576) + 'MB, gan tran 16MB cua MongoDB - can tach bang du lieu/anh ra kho rieng');
        baoQuanTriLuuDuLieu('Dữ liệu đã ' + Math.round(kichThuoc / 1048576) + 'MB, gần trần 16MB của MongoDB. Cần tách ảnh/dữ liệu ra kho riêng sớm, nếu không sẽ không lưu được nữa.');
      }
      const thuLuu = (lan) => mongoCol.replaceOne({ _id: 'yahoo-chat' }, { _id: 'yahoo-chat', data }, { upsert: true })
        .catch(e => {
          console.log('LOI LUU MONGODB - du lieu moi co the khong duoc luu:', e.message);
          if (lan < 2) setTimeout(() => thuLuu(lan + 1), 5000).unref();
          else baoQuanTriLuuDuLieu('Lưu dữ liệu lên MongoDB đang thất bại (' + e.message + '). Dữ liệu mới có thể chưa được lưu, hãy sao lưu thủ công ngay.');
        });
      thuLuu(0);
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
// (NICK_HOP_LE dinh nghia o dau file)
// Anh chi chap nhan data URL base64 dung chuan, khong chua ky tu la
const ANH_HOP_LE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
function anhHopLe(image, maxLen) {
  return typeof image === 'string' && image.length <= maxLen && ANH_HOP_LE.test(image);
}
// Tin nhan thoai: data URL am thanh base64, toi da ~400KB nhi phan
// (base64 dai ~533k ky tu), thoi luong toi da 65 giay. Gioi han nay de
// lich su 50 tin khong lam phinh document MongoDB (tran 16MB).
const AM_THANH_HOP_LE = /^data:audio\/(webm|mp4|ogg|mpeg|x-m4a|aac)(;codecs=[A-Za-z0-9._-]+)?;base64,[A-Za-z0-9+/=]+$/;
function amThanhHopLe(voice, duration) {
  return typeof voice === 'string' && voice.length <= 550000 && AM_THANH_HOP_LE.test(voice)
    && typeof duration === 'number' && isFinite(duration) && duration > 0 && duration <= 65;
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
function guiPush(nick, title, body, tuNguoi, tuPhong, laCuocGoi, dongThongBaoGoi, ttlGiay) {
  const mute = db.mutes[nick];
  if (mute) {
    if (mute.all) return;
    if (tuNguoi && (mute.users || []).includes(tuNguoi)) return;
    if (tuPhong && (mute.rooms || []).includes(tuPhong)) return;
  }
  const subs = db.pushSubs[nick] || [];
  subs.forEach(sub => {
    // TTL 1 ngay + urgency high: may tat/offline lau van nhan duoc khi mo lai
    webpush.sendNotification(sub, JSON.stringify({ title, body, call: !!laCuocGoi, callEnd: !!dongThongBaoGoi }), { TTL: ttlGiay || (laCuocGoi ? 60 : 86400), urgency: 'high' }).catch(err => {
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


// ---------- Game 2 nguoi: caro + co vua + co tuong + bi-a (chi o bo nho, khong luu db) ----------
// ---------- Engine co vua gon (dung chung may chu + trinh duyet) ----------
// Ban co 64 o, o 0 = a8 (goc tren trai), o 63 = h1. Quan trang chu hoa.
function coVuaBanDau() {
  const hang = 'rnbqkbnr';
  const b = new Array(64).fill('');
  for (let c = 0; c < 8; c++) {
    b[c] = hang[c]; b[8 + c] = 'p'; b[48 + c] = 'P'; b[56 + c] = hang[c].toUpperCase();
  }
  return { board: b, turn: 'w', castling: 'KQkq', ep: -1, half: 0 };
}
function coVuaTrang(p) { return p && p === p.toUpperCase(); }
function coVuaBiTanCong(board, sq, boiTrang) {
  const r = Math.floor(sq / 8), c = sq % 8;
  // Tot
  const pr = boiTrang ? r + 1 : r - 1;
  for (const dc of [-1, 1]) {
    const pc = c + dc;
    if (pr >= 0 && pr < 8 && pc >= 0 && pc < 8 && board[pr * 8 + pc] === (boiTrang ? 'P' : 'p')) return true;
  }
  // Ma + Vua
  const nhay = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  for (const [dr, dc] of nhay) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === (boiTrang ? 'N' : 'n')) return true;
  }
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === (boiTrang ? 'K' : 'k')) return true;
  }
  // Quan truot: xe/hau thang, tuong/hau cheo
  const huong = [[-1,0,'RQ'],[1,0,'RQ'],[0,-1,'RQ'],[0,1,'RQ'],[-1,-1,'BQ'],[-1,1,'BQ'],[1,-1,'BQ'],[1,1,'BQ']];
  for (const [dr, dc, loai] of huong) {
    let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
      const p = board[rr * 8 + cc];
      if (p) {
        if (coVuaTrang(p) === boiTrang && loai.includes(p.toUpperCase())) return true;
        break;
      }
      rr += dr; cc += dc;
    }
  }
  return false;
}
function coVuaNuocTho(st) {
  const board = st.board, trang = st.turn === 'w', moves = [];
  const them = (from, to, extra) => moves.push(Object.assign({ from, to }, extra || {}));
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p || coVuaTrang(p) !== trang) continue;
    const r = Math.floor(i / 8), c = i % 8, loai = p.toUpperCase();
    if (loai === 'P') {
      const dir = trang ? -1 : 1, hangDau = trang ? 6 : 1, hangCuoi = trang ? 0 : 7;
      const mot = i + dir * 8;
      if (mot >= 0 && mot < 64 && !board[mot]) {
        if (Math.floor(mot / 8) === hangCuoi) ['Q','R','B','N'].forEach(x => them(i, mot, { promo: x }));
        else them(i, mot);
        const hai = i + dir * 16;
        if (r === hangDau && !board[hai]) them(i, hai, { double: true });
      }
      for (const dc of [-1, 1]) {
        const cc = c + dc, rr = r + dir;
        if (cc < 0 || cc > 7 || rr < 0 || rr > 7) continue;
        const to = rr * 8 + cc, dich = board[to];
        if (dich && coVuaTrang(dich) !== trang) {
          if (rr === hangCuoi) ['Q','R','B','N'].forEach(x => them(i, to, { promo: x }));
          else them(i, to);
        } else if (to === st.ep) them(i, to, { ep: true });
      }
    } else if (loai === 'N' || loai === 'K') {
      const buoc = loai === 'N'
        ? [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
        : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
      for (const [dr, dc] of buoc) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
        const to = rr * 8 + cc;
        if (!board[to] || coVuaTrang(board[to]) !== trang) them(i, to);
      }
      if (loai === 'K') { // Nhap thanh
        const hangVua = trang ? 60 : 4;
        if (i === hangVua && !coVuaBiTanCong(board, i, !trang)) {
          const quyen = trang ? ['K', 'Q'] : ['k', 'q'];
          // Canh vua: o +1,+2 trong, khong bi chieu, xe o +3
          if (st.castling.includes(quyen[0]) && board[hangVua + 3] === (trang ? 'R' : 'r')
              && !board[hangVua + 1] && !board[hangVua + 2]
              && !coVuaBiTanCong(board, hangVua + 1, !trang) && !coVuaBiTanCong(board, hangVua + 2, !trang))
            them(i, hangVua + 2, { castle: 'K' });
          if (st.castling.includes(quyen[1]) && board[hangVua - 4] === (trang ? 'R' : 'r')
              && !board[hangVua - 1] && !board[hangVua - 2] && !board[hangVua - 3]
              && !coVuaBiTanCong(board, hangVua - 1, !trang) && !coVuaBiTanCong(board, hangVua - 2, !trang))
            them(i, hangVua - 2, { castle: 'Q' });
        }
      }
    } else {
      const huong = loai === 'R' ? [[-1,0],[1,0],[0,-1],[0,1]]
        : loai === 'B' ? [[-1,-1],[-1,1],[1,-1],[1,1]]
        : [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
      for (const [dr, dc] of huong) {
        let rr = r + dr, cc = c + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
          const to = rr * 8 + cc;
          if (!board[to]) them(i, to);
          else { if (coVuaTrang(board[to]) !== trang) them(i, to); break; }
          rr += dr; cc += dc;
        }
      }
    }
  }
  return moves;
}
function coVuaDi(st, m) {
  const board = st.board.slice(), trang = st.turn === 'w';
  const p = board[m.from], anQuan = !!board[m.to] || !!m.ep;
  board[m.from] = '';
  if (m.ep) board[m.to + (trang ? 8 : -8)] = '';
  board[m.to] = m.promo ? (trang ? m.promo : m.promo.toLowerCase()) : p;
  if (m.castle === 'K') { board[m.from + 1] = board[m.from + 3]; board[m.from + 3] = ''; }
  if (m.castle === 'Q') { board[m.from - 1] = board[m.from - 4]; board[m.from - 4] = ''; }
  let castling = st.castling;
  if (p === 'K') castling = castling.replace('K', '').replace('Q', '');
  if (p === 'k') castling = castling.replace('k', '').replace('q', '');
  const oXe = { 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };
  if (oXe[m.from]) castling = castling.replace(oXe[m.from], '');
  if (oXe[m.to]) castling = castling.replace(oXe[m.to], '');
  return { board, turn: trang ? 'b' : 'w', castling,
           ep: m.double ? (m.from + m.to) / 2 : -1,
           half: (p.toUpperCase() === 'P' || anQuan) ? 0 : (st.half || 0) + 1 };
}
function coVuaDangChieu(st) {
  const vua = st.board.indexOf(st.turn === 'w' ? 'K' : 'k');
  return vua >= 0 && coVuaBiTanCong(st.board, vua, st.turn !== 'w');
}
function coVuaNuocHopLe(st) {
  return coVuaNuocTho(st).filter(m => {
    const sau = coVuaDi(st, m);
    const vua = sau.board.indexOf(st.turn === 'w' ? 'K' : 'k');
    return vua >= 0 && !coVuaBiTanCong(sau.board, vua, st.turn !== 'w');
  });
}
function coVuaHetQuanAn(st) { // hoa do khong du quan chieu het (K vs K, K+minor vs K)
  const con = st.board.filter(p => p && p.toUpperCase() !== 'K');
  if (!con.length) return true;
  if (con.length === 1 && 'BN'.includes(con[0].toUpperCase())) return true;
  return false;
}
// Tra ve: null (dang choi) | { ketQua:'checkmate'|'stalemate'|'draw', thang:'w'|'b'|null }
function coVuaKetThuc(st) {
  const hopLe = coVuaNuocHopLe(st);
  if (!hopLe.length) {
    if (coVuaDangChieu(st)) return { ketQua: 'checkmate', thang: st.turn === 'w' ? 'b' : 'w' };
    return { ketQua: 'stalemate', thang: null };
  }
  if ((st.half || 0) >= 100 || coVuaHetQuanAn(st)) return { ketQua: 'draw', thang: null };
  return null;
}

// ---------- Engine co tuong gon (dung chung may chu + trinh duyet) ----------
// Ban 9 cot x 10 hang, o = hang*9+cot, hang 0 = ben Den (tren), hang 9 = ben Do (duoi).
// Quan Do chu hoa, Den chu thuong: K Tuong, A Si, B Tuong(voi), N Ma, R Xe, C Phao, P Tot.
function coTuongBanDau() {
  const b = new Array(90).fill('');
  const hang = 'rnbakabnr';
  for (let c = 0; c < 9; c++) { b[c] = hang[c]; b[81 + c] = hang[c].toUpperCase(); }
  b[2 * 9 + 1] = 'c'; b[2 * 9 + 7] = 'c'; b[7 * 9 + 1] = 'C'; b[7 * 9 + 7] = 'C';
  for (const c of [0, 2, 4, 6, 8]) { b[3 * 9 + c] = 'p'; b[6 * 9 + c] = 'P'; }
  return { board: b, turn: 'r' };
}
function coTuongDo(p) { return p && p === p.toUpperCase(); }
function coTuongNuocTho(st) {
  const board = st.board, doDi = st.turn === 'r', moves = [];
  const trong = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
  const them = (from, r, c) => {
    if (!trong(r, c)) return false;
    const to = r * 9 + c, dich = board[to];
    if (!dich) { moves.push({ from, to }); return true; }
    if (coTuongDo(dich) !== doDi) moves.push({ from, to });
    return false;
  };
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || coTuongDo(p) !== doDi) continue;
    const r = Math.floor(i / 9), c = i % 9, loai = p.toUpperCase();
    const cung = (rr, cc) => cc >= 3 && cc <= 5 && (doDi ? (rr >= 7 && rr <= 9) : (rr >= 0 && rr <= 2));
    if (loai === 'K') {
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]])
        if (cung(r + dr, c + dc)) them(i, r + dr, c + dc);
      // Tuong bay: hai Tuong doi mat tren cung cot, khong quan chan -> an thang
      const dir = doDi ? -1 : 1;
      let rr = r + dir;
      while (trong(rr, c)) {
        const q = board[rr * 9 + c];
        if (q) { if (q.toUpperCase() === 'K' && coTuongDo(q) !== doDi) moves.push({ from: i, to: rr * 9 + c }); break; }
        rr += dir;
      }
    } else if (loai === 'A') {
      for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]])
        if (cung(r + dr, c + dc)) them(i, r + dr, c + dc);
    } else if (loai === 'B') {
      for (const [dr, dc] of [[-2,-2],[-2,2],[2,-2],[2,2]]) {
        const rr = r + dr, cc = c + dc;
        if (!trong(rr, cc)) continue;
        if (doDi ? rr < 5 : rr > 4) continue; // khong qua song
        if (board[(r + dr / 2) * 9 + (c + dc / 2)]) continue; // can mat tuong
        them(i, rr, cc);
      }
    } else if (loai === 'N') {
      const nhay = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      for (const [dr, dc] of nhay) {
        const chanR = Math.abs(dr) === 2 ? r + dr / 2 : r;
        const chanC = Math.abs(dc) === 2 ? c + dc / 2 : c;
        if (trong(chanR, chanC) && board[chanR * 9 + chanC]) continue; // can chan ma
        them(i, r + dr, c + dc);
      }
    } else if (loai === 'R' || loai === 'C') {
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        let rr = r + dr, cc = c + dc, ngoi = 0; // ngoi = so quan lam ngoi cho phao
        while (trong(rr, cc)) {
          const dich = board[rr * 9 + cc];
          if (loai === 'R') {
            if (!them(i, rr, cc)) break;
          } else if (!ngoi) {
            if (!dich) moves.push({ from: i, to: rr * 9 + cc });
            else ngoi = 1;
          } else if (dich) {
            if (coTuongDo(dich) !== doDi) moves.push({ from: i, to: rr * 9 + cc });
            break;
          }
          rr += dr; cc += dc;
        }
      }
    } else if (loai === 'P') {
      const dir = doDi ? -1 : 1;
      them(i, r + dir, c);
      const quaSong = doDi ? r <= 4 : r >= 5;
      if (quaSong) { them(i, r, c - 1); them(i, r, c + 1); }
    }
  }
  return moves;
}
function coTuongDi(st, m) {
  const board = st.board.slice();
  board[m.to] = board[m.from]; board[m.from] = '';
  return { board, turn: st.turn === 'r' ? 'b' : 'r' };
}
function coTuongDangChieu(st) {
  // Tuong cua ben sap di co bi ben kia tan cong khong (ke ca tuong bay)
  const tuong = st.board.indexOf(st.turn === 'r' ? 'K' : 'k');
  if (tuong < 0) return true;
  const doi = { board: st.board, turn: st.turn === 'r' ? 'b' : 'r' };
  return coTuongNuocTho(doi).some(m => m.to === tuong);
}
function coTuongNuocHopLe(st) {
  return coTuongNuocTho(st).filter(m => {
    if (st.board[m.to] && st.board[m.to].toUpperCase() === 'K') return false; // khong an Tuong truc tiep
    const sau = coTuongDi(st, m);
    // Sau khi di, Tuong cua minh khong duoc bi tan cong (gom ca doi mat Tuong)
    const gia = { board: sau.board, turn: st.turn };
    return !coTuongDangChieu(gia);
  });
}
// Het nuoc di hop le = thua (ca chieu het lan het nuoc trong co tuong)
function coTuongKetThuc(st) {
  if (coTuongNuocHopLe(st).length) return null;
  return { ketQua: coTuongDangChieu(st) ? 'checkmate' : 'stalemate',
           thang: st.turn === 'r' ? 'b' : 'r' };
}

// ---------- Engine bi-a 8 bong gon (dung chung may chu + trinh duyet) ----------
// Mat ban logic 1000x500, ban kinh bi 14, lo o 4 goc + giua 2 canh dai.
const BIA_W = 1000, BIA_H = 500, BIA_R = 14;
const BIA_LO = [[0,0],[500,0],[1000,0],[0,500],[500,500],[1000,500]];
function biaXepBanDau() {
  const balls = [{ n: 0, x: 250, y: 250, vx: 0, vy: 0, pocketed: false }];
  // Tam giac chuan: dinh 1, bi 8 o giua hang 3, hai goc hang cuoi mot tron mot soc
  const thuTu = [[1], [9, 2], [10, 8, 3], [11, 4, 12, 5], [6, 13, 14, 15, 7]];
  const dx = BIA_R * 2 * 0.87, dy = BIA_R * 2 + 0.5;
  thuTu.forEach((hang, ri) => {
    hang.forEach((n, ci) => {
      balls.push({ n, x: 700 + ri * dx, y: 250 + (ci - ri / 2) * dy, vx: 0, vy: 0, pocketed: false });
    });
  });
  return balls.sort((a, b) => a.n - b.n);
}
function biaTrangThaiDau() {
  return { balls: biaXepBanDau(), groups: { p1: null, p2: null },
           ballInHand: false, shotId: 0, lastShot: null, msg: 'Phá bóng! Kéo để ngắm và chỉnh lực, rồi bấm Đánh.' };
}
// Mot buoc vat ly dt giay. ev gom su kien cua ca cu danh.
function biaBuoc(balls, dt, ev) {
  const maSat = 150; // giam toc don vi/giay^2
  for (const b of balls) {
    if (b.pocketed) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    const toc = Math.hypot(b.vx, b.vy);
    if (toc > 0) {
      const moi = Math.max(0, toc - maSat * dt);
      b.vx *= moi / toc; b.vy *= moi / toc;
      if (moi < 4) { b.vx = 0; b.vy = 0; }
    }
  }
  // Vao lo?
  for (const b of balls) {
    if (b.pocketed) continue;
    for (const [lx, ly] of BIA_LO) {
      const banKinhLo = (lx === 500) ? 30 : 34;
      if (Math.hypot(b.x - lx, b.y - ly) < banKinhLo) {
        b.pocketed = true; b.vx = 0; b.vy = 0;
        if (ev && !ev.pocketed.includes(b.n)) ev.pocketed.push(b.n);
        break;
      }
    }
  }
  // Cham thanh ban
  for (const b of balls) {
    if (b.pocketed) continue;
    if (b.x < BIA_R) { b.x = BIA_R; if (b.vx < 0) { b.vx = -b.vx * 0.85; if (ev) { ev.rail = true; if (ev.firstContact) ev.railAfterContact = true; } } }
    if (b.x > BIA_W - BIA_R) { b.x = BIA_W - BIA_R; if (b.vx > 0) { b.vx = -b.vx * 0.85; if (ev) { ev.rail = true; if (ev.firstContact) ev.railAfterContact = true; } } }
    if (b.y < BIA_R) { b.y = BIA_R; if (b.vy < 0) { b.vy = -b.vy * 0.85; if (ev) { ev.rail = true; if (ev.firstContact) ev.railAfterContact = true; } } }
    if (b.y > BIA_H - BIA_R) { b.y = BIA_H - BIA_R; if (b.vy > 0) { b.vy = -b.vy * 0.85; if (ev) { ev.rail = true; if (ev.firstContact) ev.railAfterContact = true; } } }
  }
  // Bi cham bi (dan hoi, cung khoi luong)
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
    const a = balls[i], b = balls[j];
    if (a.pocketed || b.pocketed) continue;
    let dx = b.x - a.x, dy = b.y - a.y;
    const d2 = dx * dx + dy * dy, min = BIA_R * 2;
    if (d2 >= min * min || d2 === 0) continue;
    const d = Math.sqrt(d2); dx /= d; dy /= d;
    const chong = (min - d) / 2;
    a.x -= dx * chong; a.y -= dy * chong;
    b.x += dx * chong; b.y += dy * chong;
    const van = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
    if (van >= 0) continue;
    const xung = -van * 0.96;
    a.vx -= xung * dx; a.vy -= xung * dy;
    b.vx += xung * dx; b.vy += xung * dy;
    if (ev && !ev.firstContact && (a.n === 0 || b.n === 0))
      ev.firstContact = a.n === 0 ? b.n : a.n;
  }
}
function biaDangChay(balls) {
  return balls.some(b => !b.pocketed && (b.vx !== 0 || b.vy !== 0));
}
// Mo phong tron mot cu danh tu trang thai balls (khong sua ban goc).
// Tra ve { balls: trang thai cuoi, ev: su kien }
function biaMoPhong(ballsGoc, angle, power, cuePos) {
  const balls = ballsGoc.map(b => ({ ...b, vx: 0, vy: 0 }));
  const cue = balls.find(b => b.n === 0);
  if (cuePos) { cue.x = cuePos.x; cue.y = cuePos.y; cue.pocketed = false; }
  const toc = 250 + Math.max(0, Math.min(1, power)) * 1250;
  cue.vx = Math.cos(angle) * toc; cue.vy = Math.sin(angle) * toc;
  const ev = { pocketed: [], firstContact: null, rail: false, railAfterContact: false };
  const dt = 1 / 480;
  for (let buoc = 0; buoc < 480 * 25 && biaDangChay(balls); buoc++) biaBuoc(balls, dt, ev);
  balls.forEach(b => { b.vx = 0; b.vy = 0; });
  return { balls, ev };
}
function biaNhomCua(n) { return n >= 1 && n <= 7 ? 'solid' : (n >= 9 && n <= 15 ? 'stripe' : null); }
function biaConBiNhom(balls, nhom) {
  return balls.some(b => !b.pocketed && biaNhomCua(b.n) === nhom);
}
// Ap dung luat sau cu danh. pool = trang thai truoc, benDanh = 'p1'|'p2', kq = biaMoPhong().
// Tra ve { pool: trang thai moi, tiepLuot: bool, thang: 'p1'|'p2'|null, reason, msg }
function biaApDungLuat(pool, benDanh, kq) {
  const benKia = benDanh === 'p1' ? 'p2' : 'p1';
  const moi = { balls: kq.balls, groups: { ...pool.groups },
                ballInHand: false, shotId: pool.shotId + 1, lastShot: pool.lastShot, msg: '' };
  const ev = kq.ev;
  const vaoLo = ev.pocketed.filter(n => n !== 0);
  const scratch = ev.pocketed.includes(0);
  const nhomToi = pool.groups[benDanh];
  const daSachNhomTruoc = nhomToi && !biaConBiNhom(pool.balls, nhomToi);
  // Bi 8 vao lo: phai sach nhom tu truoc va khong scratch moi thang
  if (vaoLo.includes(8)) {
    if (daSachNhomTruoc && !scratch)
      return { pool: moi, tiepLuot: false, thang: benDanh, reason: 'pool-eight',
               msg: 'Bi 8 vào lỗ đúng lúc!' };
    return { pool: moi, tiepLuot: false, thang: benKia, reason: 'pool-early-eight',
             msg: scratch ? 'Bi trắng và bi 8 cùng vào lỗ!' : 'Bi 8 vào lỗ quá sớm!' };
  }
  // Xac dinh nhom khi ban dang mo va co bi vao lo
  if (!nhomToi && vaoLo.length) {
    const nhom = biaNhomCua(vaoLo[0]);
    if (nhom) { moi.groups[benDanh] = nhom; moi.groups[benKia] = nhom === 'solid' ? 'stripe' : 'solid'; }
  }
  // Pham loi
  let loi = null;
  if (scratch) loi = 'Bi trắng vào lỗ';
  else if (!ev.firstContact) loi = 'Không chạm bi nào';
  else if (nhomToi && !daSachNhomTruoc && biaNhomCua(ev.firstContact) !== nhomToi)
    loi = 'Chạm bi đối thủ trước';
  else if (daSachNhomTruoc && ev.firstContact !== 8) loi = 'Phải chạm bi 8 trước';
  else if (!nhomToi && ev.firstContact === 8) loi = 'Chạm bi 8 trước khi chia nhóm';
  else if (!vaoLo.length && !ev.railAfterContact) loi = 'Không bi nào chạm thành sau khi chạm';
  const nhomSau = moi.groups[benDanh];
  const vaoBiCuaMinh = vaoLo.some(n => !nhomSau || biaNhomCua(n) === nhomSau);
  if (loi) {
    moi.ballInHand = true;
    moi.msg = 'Phạm lỗi: ' + loi + '. Đối thủ được đặt bi trắng tùy ý.';
    return { pool: moi, tiepLuot: false, thang: null, reason: null, msg: moi.msg };
  }
  if (vaoBiCuaMinh) {
    moi.msg = 'Vào lỗ bi ' + vaoLo.join(', ') + '! Đánh tiếp.';
    return { pool: moi, tiepLuot: true, thang: null, reason: null, msg: moi.msg };
  }
  moi.msg = vaoLo.length ? 'Bi đối thủ vào lỗ, mất lượt.' : 'Không vào bi nào, đổi lượt.';
  return { pool: moi, tiepLuot: false, thang: null, reason: null, msg: moi.msg };
}

const loiMoiGame = new Map(); // khoaCap -> { from, to, type, timer }
const vanGame = new Map();    // khoaCap -> trang thai van dang choi/da ket thuc
const henMatKetNoiGame = new Map(); // nick -> timer cho 30s truoc khi xu thua
const TEN_GAME = { caro: 'Cờ caro', chess: 'Cờ vua', xiangqi: 'Cờ tướng', pool: 'Bi-a' };
const BEN_DI_TRUOC = { caro: 'X', chess: 'w', xiangqi: 'r', pool: 'p1' };
const GAME_IDLE_MS = 60 * 1000; // 60 giay khong ai di nuoc/danh -> tu huy van, khong tinh ty so (chinh tai day neu muon doi)
const GAME_HUY_TU_DO_MS = 60 * 1000; // 60 giay dau + chua qua 1 nuoc: huy don phuong duoc
function duocHuyTuDo(g) {
  return !g.over && ((g.soNuocChung || 0) === 0
    || ((g.soNuocChung || 0) < 2 && Date.now() - (g.batDauLuc || 0) < GAME_HUY_TU_DO_MS));
}
function datHenTuHuyGame(g) {
  if (g.henTuHuy) clearTimeout(g.henTuHuy);
  g.henTuHuy = null;
  if (g.over) return;
  g.tuHuyLuc = Date.now() + GAME_IDLE_MS;
  g.henTuHuy = setTimeout(() => {
    g.henTuHuy = null;
    if (g.over) return;
    const [a, b] = Object.values(g.players);
    if (vanGame.get(khoaCap(a, b)) !== g) return; // van da bi thay the/xoa
    huyVanGame(g, 'idle-cancel', null);
  }, GAME_IDLE_MS);
  if (g.henTuHuy.unref) g.henTuHuy.unref();
}
function huyVanGame(g, reason, by) {
  // Huy van: ket thuc khong thang/thua/hoa, khong ghi ty so, khong thong bao
  g.over = true; g.cancelled = true; g.winner = null; g.draw = false;
  g.reason = reason; g.cancelledBy = by || null; g.turnNick = null;
  g.drawOfferBy = null; g.cancelOfferBy = null;
  phatTrangThaiGame(g);
}

// ---------- Ty so thang/hoa/thua + doi dau + thong bao ket qua ----------
// Luu trong db (MongoDB + sao luu) nen ben qua cap nhat. Chi tinh dung 1 lan
// khi van ket thuc nho co g.daTinhTySo.
function tySoCua(nick, loai) {
  const t = db.gameStats[nick] && db.gameStats[nick][loai];
  return { win: (t && t.win) || 0, draw: (t && t.draw) || 0, loss: (t && t.loss) || 0 };
}
function doiDauCua(a, b, loai) {
  const t = db.gameH2H[khoaCap(a, b)] && db.gameH2H[khoaCap(a, b)][loai];
  if (!t) return { a: 0, b: 0, draw: 0 };
  return { a: t.thang[a] || 0, b: t.thang[b] || 0, draw: t.hoa || 0 };
}
function tySoVanGame(g) {
  const [a, b] = Object.values(g.players);
  return { stats: { [a]: tySoCua(a, g.type), [b]: tySoCua(b, g.type) },
           h2h: { [a]: doiDauCua(a, b, g.type).a, [b]: doiDauCua(a, b, g.type).b,
                  draw: doiDauCua(a, b, g.type).draw } };
}
const lucThongBaoGameCuoi = new Map(); // khoaCap|loai -> luc thong bao gan nhat (chong spam phong chung)
let lucThongBaoGameToanCuc = 0;
function ghiTySoVaThongBao(g) {
  if (g.daTinhTySo) return;
  g.daTinhTySo = true;
  const [a, b] = Object.values(g.players);
  const truoc = doiDauCua(a, b, g.type);
  const danTruoc = Math.sign(truoc.a - truoc.b);
  for (const nick of [a, b]) {
    if (!db.gameStats[nick]) db.gameStats[nick] = {};
    if (!db.gameStats[nick][g.type]) db.gameStats[nick][g.type] = { win: 0, draw: 0, loss: 0 };
  }
  const khoa = khoaCap(a, b);
  if (!db.gameH2H[khoa]) db.gameH2H[khoa] = {};
  if (!db.gameH2H[khoa][g.type]) db.gameH2H[khoa][g.type] = { thang: { [a]: 0, [b]: 0 }, hoa: 0 };
  const dd = db.gameH2H[khoa][g.type];
  if (g.draw || !g.winner) {
    db.gameStats[a][g.type].draw++; db.gameStats[b][g.type].draw++; dd.hoa++;
  } else {
    const thua = g.winner === a ? b : a;
    db.gameStats[g.winner][g.type].win++;
    db.gameStats[thua][g.type].loss++;
    dd.thang[g.winner] = (dd.thang[g.winner] || 0) + 1;
  }
  saveDb();
  // Thong bao vao Phong chung de moi nguoi dang online to mo vao choi, nhung
  // chong spam: cung cap + cung game chi bao neu 30 phut qua chua bao, hoac
  // nguoi dan dau doi dau vua thay doi sau van nay.
  const sau = doiDauCua(a, b, g.type);
  const danSau = Math.sign(sau.a - sau.b);
  const khoaBao = khoa + '|' + g.type;
  const lucBaoCuoi = lucThongBaoGameCuoi.get(khoaBao) || 0;
  if (Date.now() - lucBaoCuoi < 30 * 60 * 1000 && danTruoc === danSau) return;
  // Chong spam toan cuc: nhieu cap alt dau lien tuc cung chi thong bao
  // toi da 1 lan / 20 giay cho ca phong chung lan dong chu chay
  if (Date.now() - lucThongBaoGameToanCuc < 20 * 1000) return;
  lucThongBaoGameToanCuc = Date.now();
  lucThongBaoGameCuoi.set(khoaBao, Date.now());
  const text = (g.draw || !g.winner)
    ? `🎮 ${a} hòa ${b} ở ${TEN_GAME[g.type]} (đối đầu ${sau.a}-${sau.b})`
    : `🎮 ${g.winner} vừa thắng ${g.winner === a ? b : a} ở ${TEN_GAME[g.type]} (đối đầu ${sau.a}-${sau.b})`;
  const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), room: 'Phòng chung',
                from: '🎮', avatar: '🎮', status: '', text, image: null, time: Date.now(), gameAnnounce: true };
  luuLichSu('room:Phòng chung', msg);
  io.to('room:Phòng chung').emit('room-chat', msg); // khong gui push cho thong bao game
  io.emit('game-ticker', { text, time: msg.time }); // dong chu chay ngang tren app cho moi nguoi dang online
}
function bangXepHangGame() {
  const bxh = {};
  for (const loai of CAC_LOAI_GAME) {
    bxh[loai] = Object.keys(db.gameStats)
      .map(nick => ({ nick, avatar: (db.users[nick] || {}).avatar || '😀', ...tySoCua(nick, loai) }))
      .filter(x => x.win + x.draw + x.loss > 0)
      .sort((x, y) => (y.win - x.win) || (x.loss - y.loss)
        || ((y.win / Math.max(1, y.win + y.draw + y.loss)) - (x.win / Math.max(1, x.win + x.draw + x.loss)))
        || x.nick.localeCompare(y.nick))
      .slice(0, 20);
  }
  return bxh;
}

function duocMoiGame(tu, den) {
  // Cung quy tac dong y/chan nhu goi dien: bi chan thi khong, quan tri duoc mien,
  // chua tung chat rieng va chua duoc dong y thi khong moi duoc (chong spam)
  if (tu === den || !coUser(den)) return false;
  const khoa = khoaCap(tu, den), quyen = db.chatPerms[khoa];
  if (typeof quyen === 'string' && quyen.startsWith('blocked:')) return false;
  if (ADMIN_NICKS.includes(tu)) return true;
  return quyen === 'ok' || (db.history[khoa] || []).length > 0;
}
function dangTrongVan(nick) {
  for (const g of vanGame.values())
    if (!g.over && Object.values(g.players).includes(nick)) return g;
  return null;
}
function trangThaiGame(g) {
  const base = { type: g.type, players: g.players, turnNick: g.turnNick, over: g.over,
                 winner: g.winner, draw: g.draw, reason: g.reason, lastMove: g.lastMove,
                 drawOfferBy: g.drawOfferBy || null, rematchBy: g.rematchBy || null,
                 cancelled: !!g.cancelled, cancelledBy: g.cancelledBy || null,
                 cancelOfferBy: g.cancelOfferBy || null,
                 soNuocChung: g.soNuocChung || 0, huyTuDo: duocHuyTuDo(g),
                 tuHuyLuc: g.over ? null : (g.tuHuyLuc || null),
                 tuHuyConLai: g.over || !g.tuHuyLuc ? null : Math.max(0, g.tuHuyLuc - Date.now()),
                 tySo: tySoVanGame(g) };
  if (g.type === 'caro') base.board = g.board;
  else if (g.type === 'chess') {
    base.board = g.chess.board;
    base.chess = { turn: g.chess.turn, castling: g.chess.castling, ep: g.chess.ep, half: g.chess.half };
    base.check = !g.over && coVuaDangChieu(g.chess) ? g.chess.turn : null;
  } else if (g.type === 'xiangqi') {
    base.board = g.xiangqi.board;
    base.xiangqi = { turn: g.xiangqi.turn };
    base.check = !g.over && coTuongDangChieu(g.xiangqi) ? g.xiangqi.turn : null;
  } else if (g.type === 'pool') {
    base.pool = g.pool;
  }
  return base;
}
function phatTrangThaiGame(g) {
  if (g.over && !g.cancelled) ghiTySoVaThongBao(g); // van huy thi khong tinh ty so/thong bao
  datHenTuHuyGame(g); // con choi thi hen lai tu thao tac nay, ket thuc thi xoa hen
  g.capNhatLuc = Date.now();
  if (g.over && !g.ketThucLuc) g.ketThucLuc = Date.now();
  const st = trangThaiGame(g);
  Object.values(g.players).forEach(n => io.to('user:' + n).emit('game-state', st));
}
function taoVanGame(type, nickA, nickB) {
  // nickA di truoc (X / quan trang), nickB di sau
  const g = { type, over: false, winner: null, draw: false, reason: null,
              lastMove: null, drawOfferBy: null, rematchBy: null, turnNick: nickA,
              cancelled: false, cancelledBy: null, cancelOfferBy: null,
              soNuocChung: 0, batDauLuc: Date.now(), lucHuyCuoi: {}, henTuHuy: null, tuHuyLuc: null };
  if (type === 'caro') { g.players = { X: nickA, O: nickB }; g.board = new Array(225).fill(''); g.soNuoc = 0; }
  else if (type === 'chess') { g.players = { w: nickA, b: nickB }; g.chess = coVuaBanDau(); }
  else if (type === 'xiangqi') { g.players = { r: nickA, b: nickB }; g.xiangqi = coTuongBanDau(); }
  else { g.players = { p1: nickA, p2: nickB }; g.pool = biaTrangThaiDau(); }
  vanGame.set(khoaCap(nickA, nickB), g);
  return g;
}
function caroThang(board, x, y, quan) {
  for (const [dx, dy] of [[1,0],[0,1],[1,1],[1,-1]]) {
    let dem = 1;
    for (const s of [1, -1]) {
      let xx = x + dx * s, yy = y + dy * s;
      while (xx >= 0 && xx < 15 && yy >= 0 && yy < 15 && board[yy * 15 + xx] === quan) {
        dem++; xx += dx * s; yy += dy * s;
      }
    }
    if (dem >= 5) return true;
  }
  return false;
}
function huyLoiMoiGame(khoa, baoHetHan) {
  const m = loiMoiGame.get(khoa);
  if (!m) return;
  clearTimeout(m.timer);
  loiMoiGame.delete(khoa);
  lucMoiGameCapCuoi.set(khoa, Date.now());
  if (baoHetHan) {
    io.to('user:' + m.from).emit('game-invite-expired', { to: m.to, type: m.type });
    io.to('user:' + m.to).emit('game-invite-expired', { from: m.from, type: m.type });
  }
}
function xuLyGameMatKetNoi(nick) {
  // Mat ket noi han: cho 30 giay de vao lai (mang chap chon), qua han moi xu thua
  const g = dangTrongVan(nick);
  [...loiMoiGame.entries()].forEach(([khoa, m]) => {
    if (m.from === nick || m.to === nick) huyLoiMoiGame(khoa, true);
  });
  if (!g || henMatKetNoiGame.has(nick)) return;
  const doiThu = Object.values(g.players).find(n => n !== nick);
  io.to('user:' + doiThu).emit('game-opponent-offline', { nick, giay: 30 });
  henMatKetNoiGame.set(nick, setTimeout(() => {
    henMatKetNoiGame.delete(nick);
    if (g.over || dangOnline(nick)) return;
    g.over = true; g.winner = doiThu; g.reason = 'disconnect'; g.turnNick = null;
    phatTrangThaiGame(g);
  }, 30000));
}
function huyHenGameMatKetNoi(nick) {
  const t = henMatKetNoiGame.get(nick);
  if (!t) return;
  clearTimeout(t);
  henMatKetNoiGame.delete(nick);
  const g = dangTrongVan(nick);
  if (g) {
    const doiThu = Object.values(g.players).find(n => n !== nick);
    io.to('user:' + doiThu).emit('game-opponent-online', { nick });
    io.to('user:' + nick).emit('game-state', trangThaiGame(g));
  }
}

const lucMoiGameCuoi = new Map(); // nick -> luc moi gan nhat (theo nick, reconnect khong reset duoc)
const lucMoiGameCapCuoi = new Map(); // khoaCap -> luc loi moi ket thuc (tu choi/het han/huy): 30 giay moi moi lai cap nay duoc, chong spam thong bao
setInterval(() => {
  const now = Date.now();
  for (const [khoa, g] of vanGame)
    if (g.over && g.ketThucLuc && now - g.ketThucLuc > 30 * 60 * 1000) vanGame.delete(khoa);
  for (const [nick, luc] of lucMoiGameCuoi)
    if (now - luc > 60000) lucMoiGameCuoi.delete(nick);
  for (const [khoa, luc] of lucMoiGameCapCuoi)
    if (now - luc > 60000) lucMoiGameCapCuoi.delete(khoa);
  for (const [khoa, luc] of lucThongBaoGameCuoi)
    if (now - luc > 30 * 60 * 1000) lucThongBaoGameCuoi.delete(khoa);
  for (const [khoa, t] of thuDangNhap)
    if (t.chanDen < now - 60 * 60 * 1000) thuDangNhap.delete(khoa);
  // Cuoc goi da nghe may ma ca hai ben bien mat khong gui 'end': dong so sau 3 gio
  for (const [khoa, c] of Object.entries(cuocGoiCho))
    if (c.answered && now - (c.answeredAt || c.at) > 3 * 60 * 60 * 1000) ketThucCuocGoi(khoa, 'ended');
}, 5 * 60 * 1000).unref();

function dangKyXuLyGame(socket, layNick) {
  let lucDiCuoi = 0;
  socket.on('game-invite', ({ to, type } = {}, ack) => {
    const me = layNick();
    const tra = (ok, error) => { if (typeof ack === 'function') ack({ ok, error }); };
    if (!me || !to || !Object.prototype.hasOwnProperty.call(TEN_GAME, type))
      return tra(false, 'Lời mời không hợp lệ');
    if (Date.now() - (lucMoiGameCuoi.get(me) || 0) < 3000)
      return tra(false, 'Mời chậm lại một chút nhé');
    if (Date.now() - (lucMoiGameCapCuoi.get(khoaCap(me, to)) || 0) < 30000)
      return tra(false, 'Vừa mời người này xong, chờ 30 giây rồi mời lại nhé');
    if (!duocMoiGame(me, to))
      return tra(false, 'Cần người kia đồng ý chat riêng trước khi mời chơi game');
    if (dangTrongVan(me)) return tra(false, 'Bạn đang trong một ván chưa kết thúc');
    if (dangTrongVan(to)) return tra(false, to + ' đang chơi dở một ván khác');
    const khoa = khoaCap(me, to);
    const dangCho = loiMoiGame.get(khoa);
    if (dangCho && dangCho.from === to)
      return tra(false, to + ' cũng vừa mời bạn chơi — bấm Chơi luôn ở lời mời của họ nhé');
    if (dangCho) return tra(false, 'Đã gửi lời mời rồi, chờ người kia trả lời');
    // Moi nguoi chi co 1 loi moi dang cho: loi moi thu hai se ghi de hop thoai
    // ben kia, loi moi dau tien bien mat khong ai biet
    for (const m of loiMoiGame.values()) {
      if (m.from === me) return tra(false, 'Bạn đang chờ ' + m.to + ' trả lời lời mời trước');
      if (m.to === to) return tra(false, to + ' đang có một lời mời chơi khác chờ trả lời');
    }
    lucMoiGameCuoi.set(me, Date.now());
    const timer = setTimeout(() => huyLoiMoiGame(khoa, true), 60000);
    loiMoiGame.set(khoa, { from: me, to, type, timer, hetHan: Date.now() + 60000 });
    io.to('user:' + to).emit('game-invite', { from: me, type, avatar: db.users[me].avatar, conLai: 60000 });
    guiPush(to, '🎮 Yahoo Chat', me + ' mời bạn chơi ' + TEN_GAME[type], me, null, false, false, 60);
    if (typeof ack === 'function') ack({ ok: true, offline: !dangOnline(to) });
  });

  socket.on('game-accept', ({ from } = {}, ack) => {
    const me = layNick();
    if (!me || !from) return;
    const khoa = khoaCap(me, from), m = loiMoiGame.get(khoa);
    if (!m || m.to !== me) { if (typeof ack === 'function') ack({ ok: false, error: 'Lời mời đã hết hạn' }); return; }
    huyLoiMoiGame(khoa, false);
    lucMoiGameCapCuoi.delete(khoa); // da chap nhan choi thi khong ap dung cho 30 giay
    if (!duocMoiGame(from, me)) {
      io.to('user:' + from).emit('game-declined', { from: me, type: m.type });
      if (typeof ack === 'function') ack({ ok: false, error: 'Không chơi được với người này lúc này' });
      return;
    }
    if (dangTrongVan(me) || dangTrongVan(from)) {
      io.to('user:' + from).emit('game-declined', { from: me, type: m.type });
      if (typeof ack === 'function') ack({ ok: false, error: 'Một trong hai người đang chơi ván khác' });
      return;
    }
    // Nguoi duoc moi di truoc (X / quan trang) cho cong bang
    const g = taoVanGame(m.type, me, from);
    phatTrangThaiGame(g);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('game-decline', ({ from } = {}) => {
    const me = layNick();
    if (!me || !from) return;
    const khoa = khoaCap(me, from), m = loiMoiGame.get(khoa);
    if (!m || m.to !== me) return;
    huyLoiMoiGame(khoa, false);
    io.to('user:' + from).emit('game-declined', { from: me, type: m.type });
  });

  socket.on('game-cancel-invite', ({ to } = {}) => {
    const me = layNick();
    if (!me || !to) return;
    const khoa = khoaCap(me, to), m = loiMoiGame.get(khoa);
    if (!m || m.from !== me) return;
    huyLoiMoiGame(khoa, false);
    io.to('user:' + to).emit('game-invite-expired', { from: me, type: m.type });
  });

  socket.on('game-move', ({ to, move } = {}, ack) => {
    const me = layNick();
    const tra = (ok, error) => { if (typeof ack === 'function') ack({ ok, error }); };
    if (!me || !to || !move) return tra(false, 'Nước đi không hợp lệ');
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || !Object.values(g.players).includes(me)) return tra(false, 'Không có ván đang chơi');
    if (g.turnNick !== me) return tra(false, 'Chưa đến lượt bạn');
    if (Date.now() - lucDiCuoi < 350) return tra(false, 'Đi chậm lại một chút nhé');
    lucDiCuoi = Date.now();
    if (g.type === 'caro') {
      const { x, y } = move;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 14 || y < 0 || y > 14)
        return tra(false, 'Ô ngoài bàn cờ');
      if (g.board[y * 15 + x]) return tra(false, 'Ô này đã có quân');
      const quan = g.players.X === me ? 'X' : 'O';
      g.board[y * 15 + x] = quan;
      g.soNuoc++;
      g.lastMove = { x, y, quan };
      if (caroThang(g.board, x, y, quan)) { g.over = true; g.winner = me; g.reason = 'five'; g.turnNick = null; }
      else if (g.soNuoc >= 225) { g.over = true; g.draw = true; g.reason = 'full'; g.turnNick = null; }
      else g.turnNick = to;
    } else if (g.type === 'xiangqi') {
      const { from, to: dich } = move;
      if (!Number.isInteger(from) || !Number.isInteger(dich) || from < 0 || from > 89 || dich < 0 || dich > 89)
        return tra(false, 'Nước đi không hợp lệ');
      const hopLe = coTuongNuocHopLe(g.xiangqi).filter(m => m.from === from && m.to === dich);
      if (!hopLe.length) return tra(false, 'Nước đi không hợp lệ');
      g.xiangqi = coTuongDi(g.xiangqi, hopLe[0]);
      g.lastMove = { from, to: dich };
      const ket = coTuongKetThuc(g.xiangqi);
      if (ket) {
        g.over = true; g.reason = ket.ketQua; g.turnNick = null;
        g.winner = g.players[ket.thang];
      } else g.turnNick = to;
    } else if (g.type === 'pool') {
      const { angle, power, cuePos } = move;
      if (!Number.isFinite(angle) || !Number.isFinite(power) || power < 0.03 || power > 1)
        return tra(false, 'Cú đánh không hợp lệ');
      let datBiTrang = null;
      if (g.pool.ballInHand || g.pool.balls[0].pocketed) {
        if (!cuePos || !Number.isFinite(cuePos.x) || !Number.isFinite(cuePos.y)
            || cuePos.x < BIA_R || cuePos.x > BIA_W - BIA_R || cuePos.y < BIA_R || cuePos.y > BIA_H - BIA_R)
          return tra(false, 'Hãy đặt bi trắng vào vị trí hợp lệ trước');
        if (g.pool.balls.some(b => b.n !== 0 && !b.pocketed
            && Math.hypot(b.x - cuePos.x, b.y - cuePos.y) < BIA_R * 2))
          return tra(false, 'Bi trắng đang chồng lên bi khác');
        datBiTrang = { x: cuePos.x, y: cuePos.y };
      }
      const benDanh = g.players.p1 === me ? 'p1' : 'p2';
      const truoc = g.pool.balls.map(b => ({ n: b.n, x: b.x, y: b.y, pocketed: b.pocketed }));
      const kq = biaMoPhong(g.pool.balls, angle, power, datBiTrang);
      const ap = biaApDungLuat(g.pool, benDanh, kq);
      ap.pool.lastShot = { shotId: ap.pool.shotId, by: me, angle, power, cuePos: datBiTrang, prevBalls: truoc };
      g.pool = ap.pool;
      g.lastMove = { shotId: ap.pool.shotId };
      if (ap.thang) {
        g.over = true; g.reason = ap.reason; g.winner = g.players[ap.thang]; g.turnNick = null;
      } else g.turnNick = ap.tiepLuot ? me : to;
    } else {
      const { from, to: dich, promo } = move;
      if (!Number.isInteger(from) || !Number.isInteger(dich) || from < 0 || from > 63 || dich < 0 || dich > 63)
        return tra(false, 'Nước đi không hợp lệ');
      const hopLe = coVuaNuocHopLe(g.chess).filter(m => m.from === from && m.to === dich
        && (m.promo ? m.promo === (promo || 'Q') : !promo));
      if (!hopLe.length) return tra(false, 'Nước đi không hợp lệ');
      g.chess = coVuaDi(g.chess, hopLe[0]);
      g.lastMove = { from, to: dich };
      const ket = coVuaKetThuc(g.chess);
      if (ket) {
        g.over = true; g.reason = ket.ketQua; g.turnNick = null;
        if (ket.thang) g.winner = g.players[ket.thang]; else g.draw = true;
      } else g.turnNick = to;
    }
    g.soNuocChung = (g.soNuocChung || 0) + 1;
    g.drawOfferBy = null; // di nuoc hop le thi loi xin hoa cu het hieu luc
    g.cancelOfferBy = null; // va ca yeu cau huy van dang cho
    phatTrangThaiGame(g);
    tra(true);
  });

  socket.on('game-resign', ({ to } = {}) => {
    const me = layNick();
    if (!me || !to) return;
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || !Object.values(g.players).includes(me)) return;
    g.over = true; g.winner = to; g.reason = 'resign'; g.turnNick = null;
    phatTrangThaiGame(g);
  });

  socket.on('game-draw-offer', ({ to } = {}) => {
    const me = layNick();
    if (!me || !to) return;
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || !Object.values(g.players).includes(me)) return;
    if (g.drawOfferBy === me) return; // da xin hoa roi, bam nua khong bao lai
    if (g.drawOfferBy === to) { // doi thu da moi hoa truoc, minh bam = dong y
      g.over = true; g.draw = true; g.reason = 'draw-agree'; g.turnNick = null; g.drawOfferBy = null;
      phatTrangThaiGame(g);
      return;
    }
    g.drawOfferBy = me;
    io.to('user:' + to).emit('game-draw-offer', { from: me, type: g.type });
    phatTrangThaiGame(g);
  });

  socket.on('game-draw-decline', ({ to } = {}) => {
    const me = layNick();
    if (!me || !to) return;
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || g.drawOfferBy !== to) return;
    g.drawOfferBy = null;
    io.to('user:' + to).emit('game-draw-declined', { from: me });
    phatTrangThaiGame(g);
  });

  socket.on('game-cancel-request', ({ to } = {}, ack) => {
    const me = layNick();
    const tra = (ok, error, extra) => { if (typeof ack === 'function') ack({ ok, error, ...(extra || {}) }); };
    if (!me || !to) return tra(false, 'Yêu cầu hủy ván không hợp lệ');
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || !Object.values(g.players).includes(me)) return tra(false, 'Không có ván đang chơi');
    // Doi thu da xin huy truoc, minh bam Hủy ván / Đồng ý hủy = chap nhan huy
    if (g.cancelOfferBy === to) { huyVanGame(g, 'cancelled', to); return tra(true, null, { cancelled: true }); }
    // Chua di nuoc nao, hoac 60 giay dau chua qua 1 nuoc: huy don phuong, khong tinh ty so
    if (duocHuyTuDo(g)) { huyVanGame(g, 'cancelled', me); return tra(true, null, { cancelled: true }); }
    if (g.cancelOfferBy === me) return tra(true, null, { pending: true }); // da gui roi, khong bao lai
    if (Date.now() - ((g.lucHuyCuoi || {})[me] || 0) < 30000)
      return tra(false, 'Vừa xin hủy ván xong, chờ 30 giây rồi xin lại nhé');
    g.lucHuyCuoi[me] = Date.now();
    g.cancelOfferBy = me;
    io.to('user:' + to).emit('game-cancel-offer', { from: me, type: g.type });
    phatTrangThaiGame(g);
    tra(true, null, { pending: true });
  });

  socket.on('game-cancel-decline', ({ to } = {}) => {
    const me = layNick();
    if (!me || !to) return;
    const g = vanGame.get(khoaCap(me, to));
    if (!g || g.over || g.cancelOfferBy !== to) return;
    g.cancelOfferBy = null;
    io.to('user:' + to).emit('game-cancel-declined', { from: me });
    phatTrangThaiGame(g);
  });

  socket.on('game-rematch', ({ to } = {}, ack) => {
    const me = layNick();
    if (!me || !to) return;
    const g = vanGame.get(khoaCap(me, to));
    if (!g || !g.over || !Object.values(g.players).includes(me)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Ván chưa kết thúc' });
      return;
    }
    if (!duocMoiGame(me, to)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Không chơi được với người này lúc này' });
      return;
    }
    if (dangTrongVan(me) || dangTrongVan(to)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Một trong hai người đang chơi ván khác' });
      return;
    }
    if (g.rematchBy === me) { // da xin choi lai roi, bam nua khong bao/push lai
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }
    if (g.rematchBy === to) {
      // Doi thu da muon choi lai truoc: doi ben di truoc so voi van truoc cho cong bang
      const diTruocVanCu = g.players[BEN_DI_TRUOC[g.type]];
      const diTruocVanMoi = diTruocVanCu === me ? to : me;
      const gMoi = taoVanGame(g.type, diTruocVanMoi, diTruocVanCu);
      phatTrangThaiGame(gMoi);
    } else {
      g.rematchBy = me;
      io.to('user:' + to).emit('game-rematch-request', { from: me, type: g.type });
      guiPush(to, '🎮 Yahoo Chat', me + ' muốn chơi lại ' + TEN_GAME[g.type] + ' với bạn', me, null, false, false, 1800);
      phatTrangThaiGame(g);
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  let lucXemBxhCuoi = 0;
  socket.on('game-leaderboard', (ack) => {
    if (!layNick() || typeof ack !== 'function') return;
    if (Date.now() - lucXemBxhCuoi < 2000) return; // tinh bang xep hang ton CPU khi nhieu nguoi choi
    lucXemBxhCuoi = Date.now();
    ack({ ok: true, bxh: bangXepHangGame() });
  });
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

  // Mot payload doc (null, sai kieu...) khong duoc lam sap ca may chu:
  // boc moi handler, loi thi ghi log va bo qua su kien do
  const onGoc = socket.on.bind(socket);
  socket.on = (suKien, fn) => onGoc(suKien, (...args) => {
    try { fn(...args); } catch (e) { console.log('Loi xu ly su kien', suKien, ':', e.message); }
  });

  dangKyXuLyGame(socket, () => myNick);

  socket.on('login', (payload, cb) => {
    if (typeof cb !== 'function') cb = () => {};
    let { nick, password } = payload || {};
    if (typeof nick !== 'string' || typeof password !== 'string' || password.length > 200)
      return cb({ ok: false, error: 'Nhập đủ nick và mật khẩu' });
    nick = nick.trim().slice(0, 30);
    if (!nick || !password) return cb({ ok: false, error: 'Nhập đủ nick và mật khẩu' });
    if (!NICK_HOP_LE.test(nick) || NICK_CAM.has(nick)) return cb({ ok: false, error: 'Nick chỉ gồm chữ, số và dấu _ . - (không dấu cách, không ký tự đặc biệt)' });
    // Cung mot ket noi da dang nhap: dang nhap lai cung nick chi tra ve thong tin
    // (khong phat lai danh sach/lich su/thong bao "vua dang nhap" cho ca phong),
    // doi sang nick khac tren cung ket noi thi tu choi (tranh nick ma ket trong phong)
    if (myNick === nick && coUser(nick))
      return cb({ ok: true, nick, status: db.users[nick].status, avatar: db.users[nick].avatar, isAdmin: ADMIN_NICKS.includes(nick), profile: db.users[nick].profile || {}, vapidKey: db.vapid.publicKey, mutes: db.mutes[nick] || { all: false, users: [], rooms: [] }, blocked: Object.entries(db.chatPerms).filter(([k,v]) => v === 'blocked:' + nick).map(([k]) => k.split('|').find(n => n !== nick)) });
    if (myNick) return cb({ ok: false, error: 'Kết nối này đã đăng nhập nick khác. Hãy đăng xuất trước.' });
    // Sau proxy cua Render, handshake.address la IP proxy dung chung cho moi nguoi:
    // lay IP that tu x-forwarded-for de khoa do mat khau khong khoa nham nguoi khac
    const ipThat = String((socket.handshake.headers || {})['x-forwarded-for'] || '').split(',')[0].trim()
      || socket.handshake.address || '';
    const khoaThu = ipThat + '|' + nick;
    const lanThu = thuDangNhap.get(khoaThu);
    if (lanThu && lanThu.chanDen > Date.now())
      return cb({ ok: false, error: 'Đăng nhập sai quá nhiều lần. Chờ vài phút rồi thử lại.' });
    if (db.banned.includes(nick)) return cb({ ok: false, error: 'Tài khoản này đã bị quản trị viên khóa' });
    if (coUser(nick)) {
      if (db.users[nick].passHash !== hash(password)) {
        const t = thuDangNhap.get(khoaThu) || { sai: 0, chanDen: 0 };
        t.sai += 1;
        if (t.sai >= 8) { t.chanDen = Date.now() + 5 * 60 * 1000; t.sai = 0; }
        thuDangNhap.set(khoaThu, t);
        return cb({ ok: false, error: 'Sai mật khẩu cho nick này' });
      }
      thuDangNhap.delete(khoaThu);
    } else {
      if (password.length < 6)
        return cb({ ok: false, error: 'Nick mới cần mật khẩu từ 6 ký tự trở lên' });
      // Chong gia mao: khong cho tao nick chi khac nick da co o chu hoa/thuong
      // (vd viet_ngan85 la quan tri, Viet_Ngan85 la nguoi khac de lua dao)
      const trungKhacHoaThuong = Object.keys(db.users).some(n => n.toLowerCase() === nick.toLowerCase());
      if (trungKhacHoaThuong)
        return cb({ ok: false, error: 'Nick này đã có người dùng (khác nhau chỉ ở chữ hoa/thường). Hãy chọn nick khác.' });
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
    huyHenGameMatKetNoi(nick);
    for (const m of loiMoiGame.values())
      if (m.to === nick)
        socket.emit('game-invite', { from: m.from, type: m.type,
          avatar: (db.users[m.from] || {}).avatar,
          conLai: Math.max(1000, (m.hetHan || Date.now() + 60000) - Date.now()) });
    const vanCuaToi = [...vanGame.values()]
      .filter(g => Object.values(g.players).includes(nick))
      .sort((a, b) => ((!b.over) - (!a.over)) || ((b.capNhatLuc || 0) - (a.capNhatLuc || 0)));
    if (vanCuaToi.length) {
      const g = vanCuaToi[0];
      socket.emit('game-state', { ...trangThaiGame(g), khoiPhuc: true });
      if (g.over && g.rematchBy && g.rematchBy !== nick)
        socket.emit('game-rematch-request', { from: g.rematchBy, type: g.type });
    }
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

  socket.on('chat', ({ to, text, image, voice, voiceDuration } = {}, ack) => {
    if (!myNick || !to || (!text && !image && !voice)) return;
    if (quaNhanh()) { if (typeof ack === 'function') ack({ ok: false, lyDo: 'fast' }); return; }
    if (!coUser(to)) return;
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
    if (image && !anhHopLe(image, 900000)) { if (ack) ack({ ok: false, lyDo: 'image' }); return; }
    if (voice && !amThanhHopLe(voice, voiceDuration)) { if (ack) ack({ ok: false, lyDo: 'voice' }); return; }
    if (ack) ack({ ok: true });
    const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), from: myNick, to, avatar: db.users[myNick].avatar, status: db.users[myNick].status, text: voice ? '' : locTuBay(String(text || '')).slice(0, 1000), image: voice ? null : (image || null), voice: voice || null, voiceDuration: voice ? Math.round(voiceDuration * 10) / 10 : null, time: Date.now() };
    luuLichSu(khoaCap(myNick, to), msg);
    io.to('user:' + to).emit('chat', msg);
    if (to !== myNick) guiPush(to, 'Yahoo Chat: ' + myNick, msg.voice ? '🎤 Tin nhắn thoại' : (msg.text || 'Đã gửi một ảnh'), myNick, null);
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
    if (!to || to === myNick || !coUser(to)) return;
    const khoa = khoaCap(myNick, to);
    const quyen = db.chatPerms[khoa];
    if (typeof quyen === 'string' && quyen.startsWith('blocked:')) return;
    if (!ADMIN_NICKS.includes(myNick) && quyen !== 'ok' && !(!quyen && (db.history[khoa] || []).length)) return;
    io.to('user:' + to).emit('typing', { from: myNick });
  });

  socket.on('chat-respond', ({ from, dongY }) => {
    if (!myNick || !from || !coUser(from)) return;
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
    if (!myNick || !nick || nick === myNick || !coUser(nick)) return;
    const khoa = khoaCap(myNick, nick);
    if (chan) db.chatPerms[khoa] = 'blocked:' + myNick;
    else if (db.chatPerms[khoa] === 'blocked:' + myNick) db.chatPerms[khoa] = 'unblocked:' + myNick; // bo chan xong phai xin chat lai, khong tu mo lai du da co lich su cu
    saveDb();
    if (chan) {
      if (loiMoiGame.has(khoa)) huyLoiMoiGame(khoa, true);
      const g = vanGame.get(khoa);
      if (g && g.over && g.rematchBy) { g.rematchBy = null; phatTrangThaiGame(g); }
    }
  });

  // ---------- Chat video webcam (WebRTC, may chu chi chuyen tin hieu) ----------
  // ---------- Goi video / goi thuong (WebRTC) + nhat ky cuoc goi ----------
  let lucGoiCuoi = 0;
  socket.on('call-signal', ({ to, data } = {}) => {
    if (!myNick || !to || !data || typeof data !== 'object' || !coUser(to)) return;
    if (!['offer', 'answer', 'ice', 'busy', 'end'].includes(data.type)) return;
    // SDP/ICE that chi vai KB; payload khong lo thi bo, tranh chuyen tiep du lieu rac
    try { if (JSON.stringify(data).length > 100000) return; } catch (e) { return; }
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
    // answer/busy/end/ice chi hop le khi that su co cuoc goi giua hai nguoi nay
    // va dung vai: nguoi thu ba khong ket thuc/chen vao cuoc goi cua nguoi khac duoc
    if (data.type !== 'offer') {
      const c = cuocGoiCho[khoa];
      if (!c) return;
      if ((data.type === 'answer' || data.type === 'busy') && myNick !== c.to) return;
    }
    if (data.type === 'offer') {
      if (Date.now() - lucGoiCuoi < 4000) return; // chong spam cuoc goi/thong bao day
      lucGoiCuoi = Date.now();
      const cu = cuocGoiCho[khoa];
      if (cu) { clearTimeout(cu.timer); if (cu.timerNhac) clearInterval(cu.timerNhac); }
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
  let lucXemHoSoCuoi = 0;
  socket.on('get-profile', ({ nick } = {}, cb) => {
    if (Date.now() - lucXemHoSoCuoi < 400) return; // chong quet so dien thoai hang loat
    lucXemHoSoCuoi = Date.now();
    if (!myNick || !nick || !coUser(nick) || typeof cb !== 'function') return;
    const tySo = {};
    for (const loai of CAC_LOAI_GAME) tySo[loai] = tySoCua(nick, loai);
    cb({ ok: true, profile: db.users[nick].profile || {}, gameStats: tySo });
  });

  socket.on('buzz', ({ to }) => {
    if (!myNick || !to || !coUser(to) || quaNhanh()) return;
    // BUZZ cung phai qua co che dong y/chan nhu tin nhan, khong thi nguoi la
    // rung man hinh spam duoc du chua duoc dong y chat
    const khoa = khoaCap(myNick, to);
    const quyen = db.chatPerms[khoa];
    if (quyen === 'blocked:' + to) return;
    if (to !== myNick && !ADMIN_NICKS.includes(myNick)
        && quyen !== 'ok' && !(!quyen && (db.history[khoa] || []).length)) return;
    io.to('user:' + to).emit('buzz', { from: myNick });
  });

  socket.on('set-status', ({ status, avatar } = {}) => {
    if (!myNick || !coUser(myNick)) return;
    let doi = false;
    if (typeof status === 'string') {
      const moi = locTuBay(status).slice(0, 80);
      if (moi !== db.users[myNick].status) { db.users[myNick].status = moi; doi = true; }
    }
    if (avatarHopLe(avatar) && avatar !== db.users[myNick].avatar) { db.users[myNick].avatar = avatar; doi = true; }
    // Chi phat danh sach ban be (kem avatar base64) khi that su thay doi,
    // tranh khuech dai luu luong khi client gui set-status rong lien tuc
    if (doi) { saveDb(); phatDanhSach(); }
  });


  socket.on('set-profile', ({ phone, job, area } = {}) => {
    if (!myNick || !coUser(myNick)) return;
    const moi = {
      phone: locTuBay(String(phone || '')).slice(0, 20),
      job: locTuBay(String(job || '')).slice(0, 60),
      area: locTuBay(String(area || '')).slice(0, 60)
    };
    const cu = db.users[myNick].profile || {};
    if (cu.phone === moi.phone && cu.job === moi.job && cu.area === moi.area) return;
    db.users[myNick].profile = moi;
    saveDb();
    phatDanhSach();
  });

  // Quan tri chi dinh quan ly phong
  socket.on('set-room-manager', ({ room, nick }, cb) => {
    if (!ADMIN_NICKS.includes(myNick) || !rooms.has(room)) return;
    nick = String(nick || '').trim();
    if (nick && !coUser(nick)) return cb && cb({ ok: false, error: 'Không có nick "' + nick + '" trong hệ thống' });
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
    if (guiThu && Date.now() - (socket._lucPushThu || 0) > 10000) {
      socket._lucPushThu = Date.now();
      guiPush(myNick, 'Yahoo Chat', 'Thông báo đã bật thành công! Có tin nhắn mới bạn sẽ nhận được như thế này.');
    }
  });

  socket.on('logout', () => {
    if (!myNick) return;
    delete db.pushSubs[myNick];
    saveDb();
  });

  let lucLuuMuteCuoi = 0;
  socket.on('set-mutes', (mutes) => {
    if (!myNick || !mutes || typeof mutes !== 'object') return;
    if (Date.now() - lucLuuMuteCuoi < 500) return;
    lucLuuMuteCuoi = Date.now();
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
    delete db.pins[name]; // khong thi tao lai phong trung ten, tin ghim cu song lai
    delete db.history['room:' + name];
    saveDb();
    io.in('room:' + name).socketsLeave('room:' + name);
    io.emit('room-deleted', { room: name, by: myNick });
    phatDanhSachPhong();
    cb && cb({ ok: true, name });
  });

  let lucVaoPhongCuoi = 0;
  socket.on('join-room', ({ name } = {}) => {
    if (!myNick || !rooms.has(name)) return;
    if (Date.now() - lucVaoPhongCuoi < 700) return; // lich su phong kem anh, tranh gui lai lien tuc
    lucVaoPhongCuoi = Date.now();
    const daTrongPhong = rooms.get(name).has(myNick);
    rooms.get(name).add(myNick);
    socket.join('room:' + name);
    const fl = db.roomFollowers[name] = db.roomFollowers[name] || [];
    if (!fl.includes(myNick)) { fl.push(myNick); saveDb(); }
    socket.emit('room-history', { room: name, msgs: db.history['room:' + name] || [] });
    socket.emit('room-pin', { room: name, pin: db.pins[name] || null });
    if (!daTrongPhong) {
      io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã vào phòng` });
      phatDanhSachPhong();
    }
    phatThanhVien(name);
  });

  // ---------- Ghim tin nhan/anh trong phong (quan tri + quan ly phong) ----------
  socket.on('pin-msg', ({ room, id }) => {
    if (!myNick || !rooms.has(room)) return;
    if (!ADMIN_NICKS.includes(myNick) && db.roomManagers[room] !== myNick) return;
    const msg = (db.history['room:' + room] || []).find(m => m.id === id);
    if (!msg || msg.recalled) return;
    db.pins[room] = { id: msg.id, from: msg.from, text: msg.text, image: msg.image, voice: msg.voice || null, voiceDuration: msg.voiceDuration || null, time: msg.time, pinnedBy: myNick };
    saveDb();
    io.to('room:' + room).emit('room-pin', { room, pin: db.pins[room] });
  });
  socket.on('unpin-msg', ({ room }) => {
    if (!myNick || !rooms.has(room)) return;
    if (!ADMIN_NICKS.includes(myNick) && db.roomManagers[room] !== myNick) return;
    delete db.pins[room]; saveDb();
    io.to('room:' + room).emit('room-pin', { room, pin: null });
  });

  socket.on('leave-room', ({ name } = {}) => {
    if (!myNick || !rooms.has(name)) return;
    const daTrongPhong = rooms.get(name).delete(myNick);
    socket.leave('room:' + name);
    if (daTrongPhong) {
      io.to('room:' + name).emit('room-system', { room: name, text: `${myNick} đã rời phòng` });
      phatDanhSachPhong(); phatThanhVien(name);
    }
  });

  socket.on('room-chat', ({ room, text, image, voice, voiceDuration } = {}, ack) => {
    if (!myNick || !rooms.has(room) || (!text && !image && !voice)) return;
    if (quaNhanh()) { if (typeof ack === 'function') ack({ ok: false, lyDo: 'fast' }); return; }
    if (!rooms.get(room).has(myNick)) { if (typeof ack === 'function') ack({ ok: false, lyDo: 'room' }); return; } // phai o trong phong moi chat duoc
    if (image && !anhHopLe(image, 900000)) { if (typeof ack === 'function') ack({ ok: false, lyDo: 'image' }); return; }
    if (voice && !amThanhHopLe(voice, voiceDuration)) { if (typeof ack === 'function') ack({ ok: false, lyDo: 'voice' }); return; }
    if (typeof ack === 'function') ack({ ok: true });
    const msg = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), room, from: myNick, avatar: db.users[myNick].avatar, status: db.users[myNick].status,
                  text: voice ? '' : locTuBay(String(text || '')).slice(0, 1000), image: voice ? null : (image || null), voice: voice || null, voiceDuration: voice ? Math.round(voiceDuration * 10) / 10 : null, time: Date.now() };
    luuLichSu('room:' + room, msg);
    io.to('room:' + room).emit('room-chat', msg);
    (db.roomFollowers[room] || []).forEach(nick => {
      if (nick !== myNick) guiPush(nick, 'Yahoo Chat: ' + myNick + ' trong phòng ' + room, msg.voice ? '🎤 Tin nhắn thoại' : (msg.text || 'Đã gửi một ảnh'), myNick, room);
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
                  text: msg.text, image: msg.image, voice: msg.voice || null, voiceDuration: msg.voiceDuration || null, recalled: !!msg.recalled, edited: !!msg.edited };
    if (room) io.to('room:' + room).emit('msg-updated', goi);
    else { io.to('user:' + msg.from).emit('msg-updated', goi); io.to('user:' + msg.to).emit('msg-updated', goi); }
  }
  socket.on('msg-recall', ({ id, room, to }) => {
    if (!myNick || !id) return;
    const { msg } = timTin(id, room, to);
    if (!msg || msg.recalled || msg.gameAnnounce) return;
    const laQuanTri = ADMIN_NICKS.includes(myNick);
    if (msg.callLog && !laQuanTri) return; // nhat ky cuoc goi khong tu thu hoi duoc
    const laQuanLyPhong = room && db.roomManagers[room] === myNick;
    if (msg.from !== myNick && !laQuanTri && !laQuanLyPhong) return;
    msg.recalled = true; msg.text = ''; msg.image = null; msg.voice = null; msg.voiceDuration = null;
    msg.recalledBy = msg.from === myNick ? 'self' : 'admin';
    // Tin dang ghim thi go ghim luon: ban sao trong pins van phat duoc
    // (nhat la tin thoai) du tin goc da thu hoi/xoa
    const phongGhim = room || msg.room;
    if (phongGhim && db.pins[phongGhim] && db.pins[phongGhim].id === msg.id) {
      delete db.pins[phongGhim];
      io.to('room:' + phongGhim).emit('room-pin', { room: phongGhim, pin: null });
    }
    saveDb(); phatCapNhatTin(msg, room);
  });
  socket.on('msg-edit', ({ id, room, to, text }) => {
    if (!myNick || !id || !text) return;
    const { msg } = timTin(id, room, to);
    if (!msg || msg.recalled || msg.callLog || msg.gameAnnounce || msg.from !== myNick || msg.image || msg.voice) return;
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
    // Bi kich thi khong con nhan thong bao day cua phong nua (ke ca tin
    // thoai/tin nhan moi), khong thi noi dung phong van lo qua thong bao
    if (Array.isArray(db.roomFollowers[room]))
      db.roomFollowers[room] = db.roomFollowers[room].filter(n => n !== nick);
    saveDb();
    io.in('user:' + nick).socketsLeave('room:' + room);
    io.to('user:' + nick).emit('kicked-room', { room });
    io.to('room:' + room).emit('room-system', { room, text: `${nick} đã bị ${myNick} mời ra khỏi phòng` });
    phatDanhSachPhong(); phatThanhVien(room);
  });

  socket.on('ban-user', ({ nick }) => {
    if (!ADMIN_NICKS.includes(myNick) || !nick || ADMIN_NICKS.includes(nick)) return;
    if (!db.banned.includes(nick)) db.banned.push(nick);
    // Xoa avatar + status cua nguoi bi khoa
    if (coUser(nick)) { db.users[nick].avatar = '🚫'; db.users[nick].status = 'Đã bị khóa'; }
    delete db.pushSubs[nick]; // khoa roi thi khong gui thong bao day nua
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
    if (!nick || !coUser(nick)) return cb({ ok: false, error: 'Không có nick này trong hệ thống' });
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
    donDepTinThoaiCu(); // file sao luu phai nho hon tran socket 20MB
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
        if (!NICK_HOP_LE.test(nick) || NICK_CAM.has(nick) || !u || !/^[a-f0-9]{64}$/.test(u.passHash || '')) continue;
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
          if (!Array.isArray(msgs) || NICK_CAM.has(key)) continue;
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
            gameAnnounce: !!m.gameAnnounce,
            image: m.recalled ? null : (anhHopLe(m.image, 900000) ? m.image : null),
            voice: (!m.recalled && amThanhHopLe(m.voice, m.voiceDuration)) ? m.voice : null,
            voiceDuration: (!m.recalled && amThanhHopLe(m.voice, m.voiceDuration)) ? Math.round(m.voiceDuration * 10) / 10 : null,
            time: typeof m.time === 'number' ? m.time : Date.now()
          }));
        }
      }
      const roomNames = Array.isArray(data.rooms)
        ? data.rooms.filter(n => typeof n === 'string' && n.trim()).map(n => locTuBay(n.trim()).slice(0, 40)).slice(0, 100) : [];
      const roomAvatars = {};
      if (data.roomAvatars && typeof data.roomAvatars === 'object') {
        for (const [n, a] of Object.entries(data.roomAvatars).slice(0, 100)) {
          if (avatarHopLe(a) && !NICK_CAM.has(n)) roomAvatars[String(n).slice(0, 40)] = a;
        }
      }
      const roomManagers = {};
      if (data.roomManagers && typeof data.roomManagers === 'object') {
        for (const [n, nick] of Object.entries(data.roomManagers).slice(0, 100)) {
          if (typeof nick === 'string' && NICK_HOP_LE.test(nick) && !NICK_CAM.has(n)) roomManagers[String(n).slice(0, 40)] = nick;
        }
      }
      // Khoa bao mat thong bao + dang ky thong bao cua tung may + nguoi theo
      // doi phong cung phai khoi phuc tu file sao luu. Neu giu khoa moi cua
      // may chu sau khi Render xoa du lieu, moi dang ky thong bao cu se lech
      // khoa va khong ai nhan duoc thong bao nua.
      let vapid = db.vapid;
      if (data.vapid && typeof data.vapid.publicKey === 'string' && typeof data.vapid.privateKey === 'string'
          && /^[A-Za-z0-9_-]{80,100}$/.test(data.vapid.publicKey)
          && /^[A-Za-z0-9_-]{40,60}$/.test(data.vapid.privateKey)) {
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
          if (Array.isArray(nicks) && !NICK_CAM.has(n))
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
          if (typeof v !== 'string' || NICK_CAM.has(k)) continue;
          if (v === 'ok' || /^(pending|blocked|unblocked):[^|:]{1,30}$/.test(v) || /^rejected:[^|:]{1,30}:\d+$/.test(v))
            chatPerms[String(k).slice(0, 70)] = v;
        }
      }
      const pins = {};
      if (data.pins && typeof data.pins === 'object') {
        for (const [n, pin] of Object.entries(data.pins).slice(0, 100)) {
          if (!pin || typeof pin !== 'object' || NICK_CAM.has(n)) continue;
          // Chi giu tin ghim cua phong co that trong file (phong mac dinh +
          // phong tu tao), tranh tin ghim mo coi song lai khi tao phong trung ten
          if (!PHONG_MAC_DINH.includes(n) && !roomNames.includes(n)) continue;
          pins[String(n).slice(0, 40)] = {
            id: typeof pin.id === 'string' ? pin.id.slice(0, 60) : '',
            from: typeof pin.from === 'string' ? pin.from.slice(0, 30) : '',
            text: locTuBay(String(pin.text || '')).slice(0, 1000),
            image: anhHopLe(pin.image, 900000) ? pin.image : null,
            voice: amThanhHopLe(pin.voice, pin.voiceDuration) ? pin.voice : null,
            voiceDuration: amThanhHopLe(pin.voice, pin.voiceDuration) ? Math.round(pin.voiceDuration * 10) / 10 : null,
            time: typeof pin.time === 'number' ? pin.time : Date.now(),
            pinnedBy: typeof pin.pinnedBy === 'string' ? pin.pinnedBy.slice(0, 30) : '' };
        }
      }
      const tySoKhoiPhuc = lamSachTySoGame(data.gameStats, data.gameH2H);
      db = { users, banned, history, rooms: roomNames, roomAvatars, roomManagers, vapid, pushSubs, roomFollowers, mutes, chatPerms, pins,
             gameStats: tySoKhoiPhuc.gameStats, gameH2H: tySoKhoiPhuc.gameH2H };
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
      // Phien dang nhap cua nick khong con trong du lieu moi (hoac vua bi khoa)
      // phai ngat ngay, neu khong cac thao tac sau se loi vi tai khoan khong ton tai.
      // Van game/cuoc goi dang do cung huy sach vi du lieu da thay doi toan bo.
      for (const [sid, nick] of [...online.entries()]) {
        if (!coUser(nick) || db.banned.includes(nick)) {
          const s = io.sockets.sockets.get(sid);
          if (s) s.disconnect(true);
        }
      }
      rooms.forEach(members => { for (const n of [...members]) if (!coUser(n)) members.delete(n); });
      for (const khoa of [...loiMoiGame.keys()]) huyLoiMoiGame(khoa, true);
      for (const g of vanGame.values()) if (g.henTuHuy) clearTimeout(g.henTuHuy);
      vanGame.clear();
      for (const t of henMatKetNoiGame.values()) clearTimeout(t);
      henMatKetNoiGame.clear();
      for (const [khoa, c] of Object.entries(cuocGoiCho)) {
        clearTimeout(c.timer); if (c.timerNhac) clearInterval(c.timerNhac);
        delete cuocGoiCho[khoa];
      }
      io.emit('system', 'Dữ liệu vừa được quản trị viên khôi phục. Nếu thấy thiếu tin nhắn/tài khoản, hãy tải lại trang.');
      donDepTinThoaiCu();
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
      xuLyGameMatKetNoi(myNick);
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
