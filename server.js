'use strict';
/* Nasiya Daftar: do'kon nasiyalari hisobi. Sayt (PWA) + Telegram bot + eslatma/SMS.
   Har do'kon (akkaunt) faqat o'z mijozlari va yozuvlarini ko'radi: har so'rovda user_id sharti bor. */
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const clean = v => String(v || '').trim().replace(/^["']|["']$/g, '');
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SECRET || crypto.randomBytes(32).toString('hex');
const DB_URL = process.env.DATABASE_URL;
const BOT = clean(process.env.BOT_TOKEN);
let WEBAPP = clean(process.env.WEBAPP_URL).replace(/\/+$/, '');
if (WEBAPP && !/^https?:\/\//i.test(WEBAPP)) WEBAPP = 'https://' + WEBAPP;
if (/^http:\/\//i.test(WEBAPP)) WEBAPP = 'https://' + WEBAPP.slice(7);
const TG_API = process.env.TG_API || 'https://api.telegram.org';
const APP_NAME = process.env.APP_NAME || 'Nasiya Daftar';
const ADMIN_LOGIN = clean(process.env.ADMIN_LOGIN).toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || '');
// SMS: '' (o'chiq), 'test' (yubormaydi, faqat sinov), 'eskiz'
const SMS_PROVIDER = clean(process.env.SMS_PROVIDER).toLowerCase();
const ESKIZ_API = (process.env.ESKIZ_API || 'https://notify.eskiz.uz/api').replace(/\/+$/, '');
const ESKIZ_EMAIL = clean(process.env.ESKIZ_EMAIL), ESKIZ_PASSWORD = String(process.env.ESKIZ_PASSWORD || ''), ESKIZ_FROM = clean(process.env.ESKIZ_FROM) || '4546';
const DEFAULT_QUOTA = process.env.SMS_QUOTA !== undefined && process.env.SMS_QUOTA !== '' && Number.isFinite(Number(process.env.SMS_QUOTA)) ? Number(process.env.SMS_QUOTA) : 30;
if (!process.env.SECRET) console.warn("DIQQAT: SECRET o'zgaruvchisi yo'q. Har qayta ishga tushganda hamma qaytadan kirishi kerak bo'ladi.");

const pool = new Pool({
  connectionString: DB_URL,
  ssl: DB_URL && !DB_URL.includes('railway.internal') && !DB_URL.includes('localhost') ? { rejectUnauthorized: false } : false
});
const q = (sql, p) => pool.query(sql, p);

/* ---------- Xato xabarlari (uz / ru) ---------- */
const LANGS = ['uz', 'ru'];
const M = {
  server:    { uz: 'Server xatosi', ru: 'Ошибка сервера' },
  relogin:   { uz: 'Qayta kiring', ru: 'Войдите заново' },
  forbidden: { uz: "Ruxsat yo'q", ru: 'Нет доступа' },
  notfound:  { uz: 'Topilmadi', ru: 'Не найдено' },
  toomany:   { uz: "Juda ko'p urinish. 15 daqiqadan keyin qayta urining", ru: 'Слишком много попыток. Повторите через 15 минут' },
  regmany:   { uz: "Juda ko'p ro'yxatdan o'tish urinishi. Keyinroq urinib ko'ring", ru: 'Слишком много регистраций. Попробуйте позже' },
  badlogin:  { uz: "Login yoki parol noto'g'ri", ru: 'Неверный логин или пароль' },
  blocked:   { uz: "Akkaunt bloklangan. Administratorga murojaat qiling", ru: 'Аккаунт заблокирован. Обратитесь к администратору' },
  login:     { uz: "Login 3-40 belgi: kichik lotin harflari, raqam, nuqta yoki pastki chiziq", ru: 'Логин 3-40 символов: латинские буквы, цифры, точка или нижнее подчёркивание' },
  passlen:   { uz: "Parol kamida 6 belgi bo'lsin", ru: 'Пароль не короче 6 символов' },
  shopname:  { uz: "Do'kon nomini yozing", ru: 'Введите название магазина' },
  taken:     { uz: 'Bu login band', ru: 'Этот логин уже занят' },
  oldpass:   { uz: "Eski parol noto'g'ri", ru: 'Старый пароль неверный' },
  name:      { uz: 'Ism yozing', ru: 'Введите имя' },
  phone:     { uz: "Telefon raqam noto'g'ri (masalan 90 123 45 67)", ru: 'Неверный номер телефона (например 90 123 45 67)' },
  dup:       { uz: "Bu raqam allaqachon mavjud", ru: 'Этот номер уже есть в списке' },
  limit:     { uz: "Mijozlar soni chegaraga yetdi", ru: 'Достигнут лимит клиентов' },
  amount:    { uz: "Summa noto'g'ri", ru: 'Неверная сумма' },
  kind:      { uz: "Noto'g'ri amal", ru: 'Неверное действие' },
  hasdebt:   { uz: "Mijozda qarz bor. Avval qarzni yoping", ru: 'У клиента есть долг. Сначала закройте долг' },
  remdate:   { uz: "Eslatma sanasi noto'g'ri", ru: 'Неверная дата напоминания' },
  remmode:   { uz: "Eslatma turi noto'g'ri", ru: 'Неверный тип напоминания' },
  smsoff:    { uz: "SMS xizmati ulanmagan. \"Menga eslatma\"ni tanlang", ru: 'SMS-сервис не подключён. Выберите «Напомнить мне»' },
  nophone:   { uz: "SMS uchun mijozning telefon raqami kerak", ru: 'Для SMS нужен номер телефона клиента' },
  smsquota:  { uz: "Bu akkaunt uchun SMS limiti yo'q. Administratorga murojaat qiling", ru: 'Для этого аккаунта нет лимита SMS. Обратитесь к администратору' },
  tgnolink:  { uz: 'Avval Telegramni ulang', ru: 'Сначала подключите Telegram' },
  tgnobot:   { uz: 'Telegram bot hozir ishlamayapti', ru: 'Telegram-бот сейчас не работает' },
  tgbad:     { uz: "Telegram ma'lumoti noto'g'ri", ru: 'Неверные данные Telegram' }
};
const lang = req => { const l = String(req.headers['x-lang'] || '').slice(0, 2).toLowerCase(); return LANGS.includes(l) ? l : 'uz'; };
const fail = (req, res, code, k, extra) => res.status(code).json(Object.assign({ error: M[k][lang(req)] }, extra || {}));
const bad = (req, res, k, extra) => fail(req, res, 400, k, extra);

/* ---------- Yordamchilar ---------- */
const oneLine = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const money = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const normName = s => String(s || '').toLowerCase().replace(/[\u02bb\u02bc'`\u2019\u2018\u2032]/g, '').replace(/\u0451/g, '\u0435');
function parseAmount(v) { const n = typeof v === 'string' ? Number(v.replace(/\s/g, '')) : v; return Number.isSafeInteger(n) && n > 0 && n <= 1e11 ? n : null; }
/** 9 xonali yoki 998 bilan 12 xonali raqam -> '998901234567'; bo'sh -> ''; noto'g'ri -> null */
function normPhone(p) {
  const raw = String(p == null ? '' : p).trim(); if (!raw) return '';
  let d = raw.replace(/\D/g, ''); if (d.length === 9) d = '998' + d;
  return d.length === 12 && d.startsWith('998') ? d : null;
}
const showPhone = d => d && d.length === 12 ? '+998 ' + d.slice(3, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8, 10) + ' ' + d.slice(10) : (d || '');
// Toshkent vaqti (UTC+5, yozgi vaqt yo'q)
const tzDate = (d) => new Date((d || new Date()).getTime() + 5 * 3600e3);
const todayStr = () => tzDate().toISOString().slice(0, 10);
const hourNow = () => tzDate().getUTCHours();
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const monthStart = () => { const t = tzDate(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - 5 * 3600e3); };
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const hits = new Map();
const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); hits.set(key, a); return a.length >= max; };
const hit = key => { const a = hits.get(key) || []; a.push(Date.now()); hits.set(key, a); };
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) { const f = a.filter(t => now - t < 3600e3); if (f.length) hits.set(k, f); else hits.delete(k); } }, 600e3).unref();

/* ---------- Parol va token ---------- */
function hashPass(p) { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 64).toString('hex'); }
function checkPass(p, h) {
  const [s, k] = String(h || '').split(':'); if (!s || !k) return false;
  const a = Buffer.from(k, 'hex'), b = crypto.scryptSync(String(p), s, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const mac = b => crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
const sign = uid => { const b = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 30 * 864e5 })).toString('base64url'); return b + '.' + mac(b); };
function verify(t) {
  const [b, s] = String(t || '').split('.'); if (!b || !s) return null;
  const e = mac(b); if (e.length !== s.length || !crypto.timingSafeEqual(Buffer.from(e), Buffer.from(s))) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch (x) { return null; }
}

/* ---------- Baza ---------- */
async function init() {
  await q(`CREATE TABLE IF NOT EXISTS users(
    id SERIAL PRIMARY KEY, login TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'shop',
    shop_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT 'uz',
    tg_id BIGINT UNIQUE, blocked BOOLEAN NOT NULL DEFAULT false, sms_quota INT NOT NULL DEFAULT 30,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS customers(
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    archived BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS txns(
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_id INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, amount BIGINT NOT NULL, note TEXT NOT NULL DEFAULT '',
    voided BOOLEAN NOT NULL DEFAULT false, voided_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS reminders(
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    customer_id INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    remind_on TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0, try_after TIMESTAMPTZ, result TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`);
  await q(`CREATE TABLE IF NOT EXISTS sms_log(
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, customer_id INT,
    phone TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, provider_id TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS tg_codes(code TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q('CREATE INDEX IF NOT EXISTS customers_user ON customers(user_id)');
  await q('CREATE INDEX IF NOT EXISTS txns_cust ON txns(customer_id)');
  await q('CREATE INDEX IF NOT EXISTS txns_user ON txns(user_id)');
  await q('CREATE INDEX IF NOT EXISTS rem_due ON reminders(status, remind_on)');
  await q("DELETE FROM tg_codes WHERE created_at < now() - interval '1 day'");
  // qayta ishga tushganda yarim yo'lda qolgan eslatmalar qayta navbatga qo'yiladi
  await q("UPDATE reminders SET status='pending' WHERE status='sending' AND updated_at < $1", [new Date(Date.now() - 10 * 60e3)]);
  if (ADMIN_LOGIN && ADMIN_PASSWORD.length >= 6) {
    const r = await q('SELECT id, pass FROM users WHERE login=$1', [ADMIN_LOGIN]);
    if (!r.rows.length) { await q("INSERT INTO users(login,pass,role,shop_name) VALUES($1,$2,'admin','Administrator')", [ADMIN_LOGIN, hashPass(ADMIN_PASSWORD)]); console.log('Administrator akkaunti yaratildi: ' + ADMIN_LOGIN); }
    else if (!checkPass(ADMIN_PASSWORD, r.rows[0].pass)) { await q("UPDATE users SET pass=$1, role='admin' WHERE id=$2", [hashPass(ADMIN_PASSWORD), r.rows[0].id]); console.log('Administrator paroli yangilandi'); }
  } else console.log("Administrator yo'q: ADMIN_LOGIN va ADMIN_PASSWORD (kamida 6 belgi) kiritilmagan");
}

/* ---------- Hisob-kitob ---------- */
const BAL_SQL = `SELECT customer_id, SUM(CASE WHEN kind='debt' THEN amount ELSE -amount END) AS bal, MAX(created_at) AS last_at
  FROM txns WHERE user_id=$1 AND voided=false GROUP BY customer_id`;
async function customersWithBalance(uid) {
  const r = await q(`SELECT c.id, c.name, c.phone, c.note, c.created_at, COALESCE(b.bal,0) AS bal, b.last_at
    FROM customers c LEFT JOIN (${BAL_SQL}) b ON b.customer_id=c.id
    WHERE c.user_id=$1 AND c.archived=false ORDER BY c.id`, [uid]);
  return r.rows.map(c => ({ id: c.id, name: c.name, phone: c.phone, note: c.note, created_at: c.created_at, balance: Number(c.bal) || 0, last_at: c.last_at }));
}
async function balanceOf(uid, cid) {
  const r = await q("SELECT COALESCE(SUM(CASE WHEN kind='debt' THEN amount ELSE -amount END),0) AS bal FROM txns WHERE user_id=$1 AND customer_id=$2 AND voided=false", [uid, cid]);
  return Number(r.rows[0].bal) || 0;
}
async function smsUsed(uid) {
  const r = await q("SELECT COUNT(*) AS n FROM sms_log WHERE user_id=$1 AND created_at >= $2 AND status IN ('sent','test')", [uid, monthStart()]);
  return Number(r.rows[0].n) || 0;
}
const remOut = r => r && ({ id: r.id, customer_id: r.customer_id, remind_on: r.remind_on, mode: r.mode, status: r.status, result: r.result, sent_at: r.sent_at });
const ACTIVE = "('pending','sending','due','failed')";

async function dataFor(u) {
  const custs = await customersWithBalance(u.id);
  const rr = await q(`SELECT * FROM reminders WHERE user_id=$1 AND status IN ${ACTIVE} ORDER BY id`, [u.id]);
  const remBy = {}; for (const r of rr.rows) remBy[r.customer_id] = r;
  const today = todayStr(), byId = {}; custs.forEach(c => { byId[c.id] = c; c.rem = remOut(remBy[c.id]) || null; });
  const due = [];
  for (const r of rr.rows) {
    const c = byId[r.customer_id]; if (!c) continue;
    const isDue = r.mode === 'notify' ? (r.status === 'pending' || r.status === 'due') && r.remind_on <= today && c.balance > 0 : r.status === 'failed';
    if (isDue) due.push({ id: r.id, customer_id: c.id, name: c.name, phone: c.phone, balance: c.balance, mode: r.mode, status: r.status, remind_on: r.remind_on, result: r.result });
  }
  const owed = custs.reduce((a, c) => a + (c.balance > 0 ? c.balance : 0), 0);
  return {
    me: { id: u.id, login: u.login, role: u.role, shop_name: u.shop_name, phone: u.phone, lang: u.lang, tg: !!u.tg_id },
    customers: custs, due,
    totals: { owed, debtors: custs.filter(c => c.balance > 0).length, customers: custs.length },
    sms: { provider: SMS_PROVIDER === 'eskiz' || SMS_PROVIDER === 'test' ? SMS_PROVIDER : '', quota: u.sms_quota, used: await smsUsed(u.id) },
    tg_bot: !!BOT, tg_user: BOT_USER, today
  };
}

/* ---------- Ilova ---------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.get('/health', (req, res) => res.json({ ok: true }));

const auth = wrap(async (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); const p = m && verify(m[1]);
  if (!p) return fail(req, res, 401, 'relogin');
  const r = await q('SELECT * FROM users WHERE id=$1', [p.uid]); const u = r.rows[0];
  if (!u || u.blocked) return fail(req, res, 401, u ? 'blocked' : 'relogin');
  req.user = u; next();
});
const shopOnly = (req, res, next) => req.user.role === 'shop' ? next() : fail(req, res, 403, 'forbidden');
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : fail(req, res, 403, 'forbidden');

app.post('/api/register', wrap(async (req, res) => {
  const b = req.body || {}, ip = req.ip;
  if (limited('reg:' + ip, 8, 3600e3)) return fail(req, res, 429, 'regmany');
  const login = String(b.login || '').trim().toLowerCase(), pass = String(b.password || ''), shop = oneLine(b.shop_name, 60);
  const phone = normPhone(b.phone), lg = LANGS.includes(b.lang) ? b.lang : lang(req);
  if (!/^[a-z0-9._]{3,40}$/.test(login)) return bad(req, res, 'login');
  if (pass.length < 6 || pass.length > 100) return bad(req, res, 'passlen');
  if (shop.length < 2) return bad(req, res, 'shopname');
  if (phone === null) return bad(req, res, 'phone');
  hit('reg:' + ip);
  if ((await q('SELECT 1 FROM users WHERE login=$1', [login])).rows.length) return fail(req, res, 409, 'taken');
  const r = await q("INSERT INTO users(login,pass,role,shop_name,phone,lang,sms_quota) VALUES($1,$2,'shop',$3,$4,$5,$6) RETURNING id", [login, hashPass(pass), shop, phone, lg, DEFAULT_QUOTA]);
  res.json({ token: sign(r.rows[0].id) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const b = req.body || {}, login = String(b.login || '').trim().toLowerCase(), key = 'login:' + req.ip + ':' + login;
  if (limited(key, 6, 900e3)) return fail(req, res, 429, 'toomany');
  const r = await q('SELECT * FROM users WHERE login=$1', [login]); const u = r.rows[0];
  if (!u || !checkPass(b.password, u.pass)) { hit(key); return fail(req, res, 401, 'badlogin'); }
  if (u.blocked) return fail(req, res, 403, 'blocked');
  res.json({ token: sign(u.id) });
}));

app.get('/api/data', auth, wrap(async (req, res) => {
  if (req.user.role === 'admin') return res.json({ me: { id: req.user.id, login: req.user.login, role: 'admin', shop_name: req.user.shop_name, lang: req.user.lang }, customers: [], due: [], totals: { owed: 0, debtors: 0, customers: 0 }, sms: { provider: '', quota: 0, used: 0 }, tg_bot: false, tg_user: '', today: todayStr() });
  res.json(await dataFor(req.user));
}));

app.put('/api/profile', auth, shopOnly, wrap(async (req, res) => {
  const b = req.body || {}, shop = oneLine(b.shop_name, 60), phone = normPhone(b.phone), lg = LANGS.includes(b.lang) ? b.lang : req.user.lang;
  if (shop.length < 2) return bad(req, res, 'shopname');
  if (phone === null) return bad(req, res, 'phone');
  await q('UPDATE users SET shop_name=$1, phone=$2, lang=$3 WHERE id=$4', [shop, phone, lg, req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/password', auth, wrap(async (req, res) => {
  const b = req.body || {}, np = String(b.new_password || '');
  if (req.user.role === 'admin') return fail(req, res, 403, 'forbidden');
  if (!checkPass(b.old_password, req.user.pass)) return bad(req, res, 'oldpass');
  if (np.length < 6 || np.length > 100) return bad(req, res, 'passlen');
  await q('UPDATE users SET pass=$1 WHERE id=$2', [hashPass(np), req.user.id]);
  res.json({ ok: true });
}));

/* ---------- Mijozlar ---------- */
async function ownCustomer(req, id) {
  const cid = Number(id); if (!Number.isInteger(cid)) return null;
  const r = await q('SELECT * FROM customers WHERE id=$1 AND user_id=$2 AND archived=false', [cid, req.user.id]);
  return r.rows[0] || null;
}
async function dupPhone(uid, phone, exceptId) {
  if (!phone) return null;
  const r = await q('SELECT id, name FROM customers WHERE user_id=$1 AND phone=$2 AND archived=false AND id<>$3', [uid, phone, exceptId || 0]);
  return r.rows[0] || null;
}
app.post('/api/customers', auth, shopOnly, wrap(async (req, res) => {
  const b = req.body || {}, name = oneLine(b.name, 80), phone = normPhone(b.phone), note = oneLine(b.note, 200);
  if (name.length < 1) return bad(req, res, 'name');
  if (phone === null) return bad(req, res, 'phone');
  const n = Number((await q('SELECT COUNT(*) AS n FROM customers WHERE user_id=$1 AND archived=false', [req.user.id])).rows[0].n);
  if (n >= 5000) return bad(req, res, 'limit');
  const d = await dupPhone(req.user.id, phone); if (d) return fail(req, res, 409, 'dup', { dup: d });
  const r = await q('INSERT INTO customers(user_id,name,phone,note) VALUES($1,$2,$3,$4) RETURNING id', [req.user.id, name, phone, note]);
  res.json({ id: r.rows[0].id });
}));
app.put('/api/customers/:id', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  const b = req.body || {}, name = oneLine(b.name, 80), phone = normPhone(b.phone), note = oneLine(b.note, 200);
  if (name.length < 1) return bad(req, res, 'name');
  if (phone === null) return bad(req, res, 'phone');
  const d = await dupPhone(req.user.id, phone, c.id); if (d) return fail(req, res, 409, 'dup', { dup: d });
  await q('UPDATE customers SET name=$1, phone=$2, note=$3 WHERE id=$4 AND user_id=$5', [name, phone, note, c.id, req.user.id]);
  res.json({ ok: true });
}));
app.delete('/api/customers/:id', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  if ((await balanceOf(req.user.id, c.id)) !== 0) return bad(req, res, 'hasdebt');
  await q('UPDATE customers SET archived=true WHERE id=$1 AND user_id=$2', [c.id, req.user.id]);
  await q("UPDATE reminders SET status='cancelled', updated_at=now() WHERE customer_id=$1 AND user_id=$2 AND status IN " + ACTIVE, [c.id, req.user.id]);
  res.json({ ok: true });
}));
app.get('/api/customers/:id', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  const t = await q('SELECT id, kind, amount, note, voided, created_at FROM txns WHERE customer_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 500', [c.id, req.user.id]);
  const r = await q('SELECT * FROM reminders WHERE customer_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 5', [c.id, req.user.id]);
  res.json({
    customer: { id: c.id, name: c.name, phone: c.phone, note: c.note, created_at: c.created_at },
    balance: await balanceOf(req.user.id, c.id),
    txns: t.rows.map(x => ({ id: x.id, kind: x.kind, amount: Number(x.amount), note: x.note, voided: x.voided, created_at: x.created_at })),
    reminders: r.rows.map(remOut)
  });
}));

/* ---------- Nasiya / to'lov ---------- */
/** body: { days } yoki { date }, mode: 'sms' | 'notify' -> { remind_on, mode } yoki xato kaliti */
async function parseReminder(u, cust, spec) {
  const mode = spec && spec.mode;
  if (mode !== 'sms' && mode !== 'notify') return { err: 'remmode' };
  let on;
  if (spec.date !== undefined && spec.date !== null && spec.date !== '') { if (!validDate(spec.date)) return { err: 'remdate' }; on = spec.date; }
  else { const d = Number(spec.days); if (!Number.isInteger(d) || d < 0 || d > 365) return { err: 'remdate' }; on = addDays(todayStr(), d); }
  if (on < todayStr() || on > addDays(todayStr(), 366)) return { err: 'remdate' };
  if (mode === 'sms') {
    if (SMS_PROVIDER !== 'eskiz' && SMS_PROVIDER !== 'test') return { err: 'smsoff' };
    if (!cust.phone) return { err: 'nophone' };
    if (u.sms_quota <= 0) return { err: 'smsquota' };
  }
  return { remind_on: on, mode };
}
async function setReminder(uid, cid, rem) {
  await q("UPDATE reminders SET status='cancelled', updated_at=now() WHERE customer_id=$1 AND user_id=$2 AND status IN " + ACTIVE, [cid, uid]);
  const r = await q('INSERT INTO reminders(user_id,customer_id,remind_on,mode) VALUES($1,$2,$3,$4) RETURNING *', [uid, cid, rem.remind_on, rem.mode]);
  return r.rows[0];
}
app.post('/api/customers/:id/txns', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  const b = req.body || {}, kind = b.kind, amount = parseAmount(b.amount), note = oneLine(b.note, 200);
  if (kind !== 'debt' && kind !== 'pay') return bad(req, res, 'kind');
  if (amount === null) return bad(req, res, 'amount');
  let rem = null;
  if (kind === 'debt' && b.remind) { rem = await parseReminder(req.user, c, b.remind); if (rem.err) return bad(req, res, rem.err); }
  const r = await q('INSERT INTO txns(user_id,customer_id,kind,amount,note) VALUES($1,$2,$3,$4,$5) RETURNING id', [req.user.id, c.id, kind, amount, note]);
  let reminder = null; if (rem) reminder = remOut(await setReminder(req.user.id, c.id, rem));
  res.json({ id: r.rows[0].id, balance: await balanceOf(req.user.id, c.id), reminder });
}));
app.delete('/api/txns/:id', auth, shopOnly, wrap(async (req, res) => {
  const id = Number(req.params.id); if (!Number.isInteger(id)) return fail(req, res, 404, 'notfound');
  const r = await q('UPDATE txns SET voided=true, voided_at=now() WHERE id=$1 AND user_id=$2 AND voided=false RETURNING customer_id', [id, req.user.id]);
  if (!r.rows.length) return fail(req, res, 404, 'notfound');
  res.json({ balance: await balanceOf(req.user.id, r.rows[0].customer_id) });
}));

/* ---------- Eslatmalar ---------- */
app.post('/api/customers/:id/reminder', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  const rem = await parseReminder(req.user, c, req.body); if (rem.err) return bad(req, res, rem.err);
  res.json({ reminder: remOut(await setReminder(req.user.id, c.id, rem)) });
}));
app.delete('/api/customers/:id/reminder', auth, shopOnly, wrap(async (req, res) => {
  const c = await ownCustomer(req, req.params.id); if (!c) return fail(req, res, 404, 'notfound');
  await q("UPDATE reminders SET status='cancelled', updated_at=now() WHERE customer_id=$1 AND user_id=$2 AND status IN " + ACTIVE, [c.id, req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/reminders/:id/done', auth, shopOnly, wrap(async (req, res) => {
  const id = Number(req.params.id); if (!Number.isInteger(id)) return fail(req, res, 404, 'notfound');
  const r = await q("UPDATE reminders SET status='done', updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('pending','due','failed') RETURNING id", [id, req.user.id]);
  if (!r.rows.length) return fail(req, res, 404, 'notfound');
  res.json({ ok: true });
}));
app.post('/api/reminders/:id/retry', auth, shopOnly, wrap(async (req, res) => {
  const id = Number(req.params.id); if (!Number.isInteger(id)) return fail(req, res, 404, 'notfound');
  const r = await q("UPDATE reminders SET status='pending', attempts=0, try_after=NULL, remind_on=$3, result='', updated_at=now() WHERE id=$1 AND user_id=$2 AND status='failed' RETURNING id", [id, req.user.id, todayStr()]);
  if (!r.rows.length) return fail(req, res, 404, 'notfound');
  res.json({ ok: true });
}));

/* ---------- Eksport (zaxira nusxa) ---------- */
app.get('/api/export', auth, shopOnly, wrap(async (req, res) => {
  const r = await q(`SELECT c.name, c.phone, t.created_at, t.kind, t.amount, t.note, t.voided
    FROM txns t JOIN customers c ON c.id=t.customer_id WHERE t.user_id=$1 AND c.user_id=$1 ORDER BY t.id`, [req.user.id]);
  // Excel formula in'ektsiyasidan himoya: foydalanuvchi matni (ism, izoh) = + - @ bilan boshlansa, oldiga ' qo'yiladi
  const esc = (v, text) => { let s = String(v == null ? '' : v); if (text && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const head = ['Mijoz', 'Telefon', 'Sana', 'Turi', 'Summa', 'Izoh', 'Bekor qilingan'].map(h => esc(h));
  const lines = r.rows.map(x => [esc(x.name, true), esc(showPhone(x.phone)), esc(new Date(x.created_at).toISOString().replace('T', ' ').slice(0, 16)), esc(x.kind === 'debt' ? 'Nasiya' : "To'lov"), esc(x.amount), esc(x.note, true), esc(x.voided ? 'ha' : '')].join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send('\ufeff' + [head.join(',')].concat(lines).join('\r\n'));
}));

/* ---------- Telegram ---------- */
let BOT_USER = '';
async function tg(method, body) {
  try {
    const r = await fetch(`${TG_API}/bot${BOT}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(35000) });
    const j = await r.json();
    if (!j.ok && method !== 'getUpdates') console.error('Telegram ' + method + ' xatosi:', j.description);
    return j;
  } catch (e) { if (method !== 'getUpdates') console.error('Telegram ' + method + ' xatosi:', e.message); return { ok: false, description: e.message }; }
}
function tgUser(initData) {
  if (!BOT || typeof initData !== 'string' || initData.length > 4000) return null;
  const p = new URLSearchParams(initData), hash = p.get('hash'); if (!hash) return null; p.delete('hash');
  const dcs = [...p.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(([k, v]) => k + '=' + v).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(BOT).digest();
  const calc = Buffer.from(crypto.createHmac('sha256', key).update(dcs).digest('hex')), got = Buffer.from(hash);
  if (calc.length !== got.length || !crypto.timingSafeEqual(calc, got)) return null;
  const ad = Number(p.get('auth_date')); if (!ad || Date.now() / 1000 - ad > 86400) return null;
  try { const u = JSON.parse(p.get('user')); return Number.isSafeInteger(u.id) && u.id > 0 ? u.id : null; } catch (e) { return null; }
}
const BT = {
  uz: {
    desc: APP_NAME + ": do'kon nasiyalari hisobi. Boshlash uchun START ni bosing.",
    hello: "Assalomu alaykum! " + APP_NAME + "ga xush kelibsiz.\n\nMijozlar nasiyasini yozib borish uchun pastdagi tugmani bosing.",
    open: "\u{1F4D2} Daftarni ochish", linked: "\u2705 Telegram ulandi. Eslatmalar va xabarlar shu yerga keladi.",
    badcode: "Kod eskirgan. Ilovada \"Telegramga ulash\"ni qayta bosing.", nolink: "Bu Telegram hali hech qaysi daftarga ulanmagan. Ilovada Profil \u2192 \"Telegramga ulash\"ni bosing.",
    nodebt: "Hozircha qarzdorlar yo'q.", top: "\u{1F4CB} Eng katta nasiyalar:", sum: "Jami nasiya", sosom: "so'm", find: "Qidirish: /qidir ism yoki raqam", none: "Topilmadi.",
    due: n => "\u{1F514} Bugungi eslatmalar (" + n + "):", smsok: (n, a) => "\u2705 " + n + " ga SMS yuborildi (" + a + " so'm)", smsfail: (n, e) => "\u274C " + n + " ga SMS yuborilmadi: " + e,
    test: "\u2705 Sinov xabari: Telegram ishlayapti.", cmd1: 'Daftarni ochish', cmd2: 'Eng katta nasiyalar', cmd3: 'Mijozni qidirish',
    why: { quota: 'SMS limiti tugadi', nophone: "telefon raqam yo'q", nodebt: "qarz yo'q", gone: "mijoz o'chirilgan", off: 'SMS xizmati ulanmagan', cfg: "SMS sozlamasi to'liq emas" }
  },
  ru: {
    desc: APP_NAME + ": учёт долгов покупателей магазина. Нажмите START, чтобы начать.",
    hello: "Здравствуйте! Добро пожаловать в " + APP_NAME + ".\n\nНажмите кнопку ниже, чтобы вести учёт долгов клиентов.",
    open: "\u{1F4D2} Открыть тетрадь", linked: "\u2705 Telegram подключён. Напоминания и сообщения будут приходить сюда.",
    badcode: "Код устарел. Нажмите «Подключить Telegram» в приложении ещё раз.", nolink: "Этот Telegram ещё не подключён. В приложении: Профиль \u2192 «Подключить Telegram».",
    nodebt: "Должников пока нет.", top: "\u{1F4CB} Самые большие долги:", sum: "Всего долгов", sosom: "сум", find: "Поиск: /qidir имя или номер", none: "Не найдено.",
    due: n => "\u{1F514} Напоминания на сегодня (" + n + "):", smsok: (n, a) => "\u2705 SMS отправлено: " + n + " (" + a + " сум)", smsfail: (n, e) => "\u274C SMS не отправлено: " + n + ": " + e,
    test: "\u2705 Тестовое сообщение: Telegram работает.", cmd1: 'Открыть тетрадь', cmd2: 'Самые большие долги', cmd3: 'Найти клиента',
    why: { quota: 'лимит SMS исчерпан', nophone: 'нет номера телефона', nodebt: 'долга нет', gone: 'клиент удалён', off: 'SMS-сервис не подключён', cfg: 'SMS настроен не полностью' }
  }
};
const appBtn = (text, hash) => WEBAPP ? { inline_keyboard: [[{ text, web_app: { url: WEBAPP + '/' + (hash ? '#' + hash : '') } }]] } : undefined;
async function notifyOwner(u, text, hash) {
  if (!BOT || !u.tg_id) return;
  const L = BT[u.lang] || BT.uz;
  await tg('sendMessage', { chat_id: u.tg_id, text, reply_markup: appBtn(L.open, hash) });
}
async function linkFromBot(m, code) {
  const L = BT[(m.from && m.from.language_code) === 'ru' ? 'ru' : 'uz'];
  const r = await q("SELECT c.user_id, u.lang FROM tg_codes c JOIN users u ON u.id=c.user_id WHERE c.code=$1 AND c.created_at > now() - interval '15 minutes' AND u.blocked=false AND u.role='shop'", [code]);
  if (!r.rows.length) return tg('sendMessage', { chat_id: m.chat.id, text: L.badcode });
  const uid = r.rows[0].user_id, LL = BT[r.rows[0].lang] || BT.uz;
  await q('DELETE FROM tg_codes WHERE code=$1', [code]);
  await q('UPDATE users SET tg_id=NULL WHERE tg_id=$1 AND id<>$2', [m.from.id, uid]); // bitta Telegram: bitta daftar
  await q('UPDATE users SET tg_id=$1 WHERE id=$2', [m.from.id, uid]);
  return tg('sendMessage', { chat_id: m.chat.id, text: LL.linked, reply_markup: appBtn(LL.open) });
}
async function botMessage(m) {
  const text = String(m.text || '').trim(), chat = m.chat.id;
  const lk = /^\/start(?:@\w+)?\s+link_([A-Za-z0-9]{6,20})$/.exec(text);
  if (lk) return linkFromBot(m, lk[1]);
  const ur = await q("SELECT * FROM users WHERE tg_id=$1 AND role='shop' AND blocked=false", [m.from.id]); const u = ur.rows[0];
  const L = BT[u ? u.lang : ((m.from.language_code === 'ru') ? 'ru' : 'uz')] || BT.uz;
  const open = t => tg('sendMessage', { chat_id: chat, text: t, reply_markup: appBtn(L.open) });
  if (/^\/start/.test(text) || /^\/menu/.test(text)) return open(L.hello);
  const dm = /^\/(qarzlar|debts)(?:@\w+)?$/.exec(text), fm = /^\/(qidir|find)(?:@\w+)?(?:\s+(.+))?$/.exec(text);
  if (dm || fm) {
    if (!u) return tg('sendMessage', { chat_id: chat, text: L.nolink });
    const all = await customersWithBalance(u.id);
    if (dm) {
      const top = all.filter(c => c.balance > 0).sort((a, b) => b.balance - a.balance);
      if (!top.length) return tg('sendMessage', { chat_id: chat, text: L.nodebt });
      const sum = top.reduce((a, c) => a + c.balance, 0);
      return tg('sendMessage', { chat_id: chat, text: L.top + '\n' + top.slice(0, 15).map(c => '\u2022 ' + c.name + ': ' + money(c.balance) + ' ' + L.sosom).join('\n') + '\n\n' + L.sum + ': ' + money(sum) + ' ' + L.sosom, reply_markup: appBtn(L.open) });
    }
    const term = normName(fm[2] || '').trim(), digits = term.replace(/\D/g, '');
    if (!term) return tg('sendMessage', { chat_id: chat, text: L.find });
    const hit2 = all.filter(c => normName(c.name).includes(term) || (digits.length >= 3 && c.phone.includes(digits))).slice(0, 8);
    if (!hit2.length) return tg('sendMessage', { chat_id: chat, text: L.none });
    return tg('sendMessage', { chat_id: chat, text: hit2.map(c => '\u2022 ' + c.name + (c.phone ? ' (' + showPhone(c.phone) + ')' : '') + ': ' + money(c.balance) + ' ' + L.sosom).join('\n'), reply_markup: appBtn(L.open) });
  }
  return open(L.hello);
}
async function startBot() {
  const me = await tg('getMe');
  if (!me.ok) { console.error("BOT XATOSI: BOT_TOKEN noto'g'ri yoki eskirgan.", me.description || ''); return; }
  BOT_USER = me.result.username || '';
  console.log('Bot topildi: @' + BOT_USER + ' | Ilova manzili: ' + WEBAPP);
  await tg('deleteWebhook');
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Daftar', web_app: { url: WEBAPP + '/' } } });
  for (const l of LANGS) {
    const T = BT[l];
    await tg('setMyCommands', { commands: [{ command: 'start', description: T.cmd1 }, { command: 'qarzlar', description: T.cmd2 }, { command: 'qidir', description: T.cmd3 }], language_code: l });
    await tg('setMyDescription', { description: T.desc, language_code: l });
  }
  await tg('setMyCommands', { commands: [{ command: 'start', description: BT.uz.cmd1 }, { command: 'qarzlar', description: BT.uz.cmd2 }, { command: 'qidir', description: BT.uz.cmd3 }] });
  await tg('setMyDescription', { description: BT.uz.desc });
  console.log('Telegram bot ishga tushdi');
  let offset = 0;
  for (;;) {
    try {
      const r = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
      if (!r.ok) { console.error('Telegram xatosi:', r.description); await new Promise(x => setTimeout(x, 5000)); continue; }
      for (const u of r.result || []) {
        offset = u.update_id + 1;
        try { if (u.message && u.message.text && u.message.chat.type === 'private') await botMessage(u.message); }
        catch (e) { console.error('Bot xatosi:', e.message); }
      }
    } catch (e) { await new Promise(x => setTimeout(x, 5000)); }
  }
}
app.post('/api/auth/tg', wrap(async (req, res) => {
  const id = tgUser(req.body && req.body.initData); if (!id) return bad(req, res, 'tgbad');
  const r = await q("SELECT * FROM users WHERE tg_id=$1 AND role='shop'", [id]); const u = r.rows[0];
  if (!u) return fail(req, res, 404, 'tgnolink');
  if (u.blocked) return fail(req, res, 403, 'blocked');
  res.json({ token: sign(u.id) });
}));
app.post('/api/tg/code', auth, shopOnly, wrap(async (req, res) => {
  if (!BOT || !BOT_USER) return bad(req, res, 'tgnobot');
  await q("DELETE FROM tg_codes WHERE user_id=$1 OR created_at < now() - interval '1 hour'", [req.user.id]);
  const code = crypto.randomBytes(6).toString('hex');
  await q('INSERT INTO tg_codes(code,user_id) VALUES($1,$2)', [code, req.user.id]);
  res.json({ url: 'https://t.me/' + BOT_USER + '?start=link_' + code });
}));
app.post('/api/tg/test', auth, shopOnly, wrap(async (req, res) => {
  if (!req.user.tg_id) return bad(req, res, 'tgnolink');
  if (!BOT) return bad(req, res, 'tgnobot');
  await notifyOwner(req.user, (BT[req.user.lang] || BT.uz).test);
  res.json({ ok: true });
}));
app.post('/api/tg/unlink', auth, shopOnly, wrap(async (req, res) => { await q('UPDATE users SET tg_id=NULL WHERE id=$1', [req.user.id]); res.json({ ok: true }); }));

/* ---------- SMS ---------- */
let eskizToken = '';
async function eskizPost(pathname, params, useToken) {
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (useToken) headers.Authorization = 'Bearer ' + eskizToken;
  const r = await fetch(ESKIZ_API + pathname, { method: 'POST', headers, body: new URLSearchParams(params).toString(), signal: AbortSignal.timeout(20000) });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, ok: r.ok, j: j || {} };
}
async function eskizLogin() {
  const r = await eskizPost('/auth/login', { email: ESKIZ_EMAIL, password: ESKIZ_PASSWORD }, false);
  const t = r.ok && ((r.j.data && r.j.data.token) || r.j.token);
  if (!t) throw new Error('Eskiz: kirish muvaffaqiyatsiz (' + r.status + ')');
  eskizToken = t;
}
/** -> { ok, id } yoki { ok:false, error } */
async function sendSms(phone, text) {
  if (SMS_PROVIDER === 'test') return { ok: true, id: 'test', test: true };
  if (SMS_PROVIDER !== 'eskiz') return { ok: false, error: 'off', permanent: true };
  try {
    if (!ESKIZ_EMAIL || !ESKIZ_PASSWORD) return { ok: false, error: 'cfg', permanent: true };
    if (!eskizToken) await eskizLogin();
    const params = { mobile_phone: phone, message: text, from: ESKIZ_FROM };
    let r = await eskizPost('/message/sms/send', params, true);
    if (r.status === 401) { await eskizLogin(); r = await eskizPost('/message/sms/send', params, true); }
    if (r.ok && r.j.status !== 'error') return { ok: true, id: String(r.j.id || (r.j.data && r.j.data.id) || '') };
    return { ok: false, error: oneLine('Eskiz: ' + (r.j.message || r.j.error || r.status), 200) };
  } catch (e) { return { ok: false, error: oneLine(e.message, 200) }; }
}
function smsText(u, c, bal) {
  const nm = oneLine(c.name, 30), sh = oneLine(u.shop_name, 30), tel = u.phone ? ' Tel: +' + u.phone : '';
  if (u.lang === 'ru') return 'Уважаемый(ая) ' + nm + '! За вами долг ' + money(bal) + ' сум в магазине ' + sh + '. Просим оплатить.' + tel;
  return 'Hurmatli ' + nm + "! " + sh + " do'konida " + money(bal) + " so'm nasiyangiz bor. Iltimos, to'lovni amalga oshiring." + tel;
}

/* ---------- Eslatma rejalashtiruvchisi: har daqiqada tekshiradi, 09:00-20:00 oralig'ida yuboradi ---------- */
let ticking = false;
async function finishReminder(id, status, result) { await q('UPDATE reminders SET status=$1, result=$2, updated_at=now(), sent_at=CASE WHEN $1=\'sent\' THEN now() ELSE sent_at END WHERE id=$3', [status, oneLine(result, 200), id]); }
async function runSmsReminder(r) {
  const ur = await q('SELECT * FROM users WHERE id=$1', [r.user_id]), u = ur.rows[0];
  const cr = await q('SELECT * FROM customers WHERE id=$1 AND user_id=$2', [r.customer_id, r.user_id]), c = cr.rows[0];
  const L = BT[u && u.lang] || BT.uz;
  if (!u || u.blocked || !c || c.archived) return finishReminder(r.id, 'skipped', 'gone');
  const bal = await balanceOf(u.id, c.id);
  if (bal <= 0) return finishReminder(r.id, 'skipped', 'nodebt');
  const permFail = async why => { await finishReminder(r.id, 'failed', why); await notifyOwner(u, L.smsfail(c.name, L.why[why] || why), 'home'); };
  if (!c.phone) return permFail('nophone');
  if (await smsUsed(u.id) >= u.sms_quota) return permFail('quota');
  const text = smsText(u, c, bal), res = await sendSms(c.phone, text);
  await q('INSERT INTO sms_log(user_id,customer_id,phone,body,status,provider_id,error) VALUES($1,$2,$3,$4,$5,$6,$7)', [u.id, c.id, c.phone, text, res.ok ? (res.test ? 'test' : 'sent') : 'failed', res.id || '', res.ok ? '' : res.error]);
  if (res.ok) { await finishReminder(r.id, 'sent', res.test ? 'test' : ''); return notifyOwner(u, L.smsok(c.name, money(bal)) + (res.test ? ' [test]' : ''), 'home'); }
  const attempts = r.attempts + 1;
  if (res.permanent || attempts >= 3) { await q('UPDATE reminders SET attempts=$1 WHERE id=$2', [attempts, r.id]); return permFail(res.error); }
  await q("UPDATE reminders SET status='pending', attempts=$1, try_after=$2, result=$3, updated_at=now() WHERE id=$4", [attempts, new Date(Date.now() + 3600e3), oneLine(res.error, 200), r.id]);
}
async function tick() {
  if (ticking) return; ticking = true;
  try {
    const h = hourNow(); if (process.env.TICK_ANYTIME !== '1' && (h < 9 || h >= 20)) return;
    const due = await q("SELECT * FROM reminders WHERE status='pending' AND remind_on <= $1 AND (try_after IS NULL OR try_after <= now()) ORDER BY id LIMIT 50", [todayStr()]);
    const notify = {};
    for (const r of due.rows) {
      const c = await q("UPDATE reminders SET status=$2, updated_at=now() WHERE id=$1 AND status='pending' RETURNING *", [r.id, r.mode === 'sms' ? 'sending' : 'due']);
      if (!c.rows.length) continue;
      if (r.mode === 'sms') { try { await runSmsReminder(c.rows[0]); } catch (e) { console.error('Eslatma xatosi:', e.message); await finishReminder(r.id, 'failed', e.message); } }
      else (notify[r.user_id] = notify[r.user_id] || []).push(r);
    }
    for (const uid of Object.keys(notify)) {
      const ur = await q('SELECT * FROM users WHERE id=$1', [uid]), u = ur.rows[0]; if (!u || !u.tg_id || u.blocked) continue;
      const lines = [];
      for (const r of notify[uid]) {
        const cr = await q('SELECT * FROM customers WHERE id=$1 AND user_id=$2 AND archived=false', [r.customer_id, uid]), c = cr.rows[0]; if (!c) continue;
        const bal = await balanceOf(uid, c.id); if (bal <= 0) continue;
        lines.push('\u2022 ' + c.name + ': ' + money(bal) + ' ' + (BT[u.lang] || BT.uz).sosom + (c.phone ? ' \u260E ' + showPhone(c.phone) : ''));
      }
      if (lines.length) await notifyOwner(u, (BT[u.lang] || BT.uz).due(lines.length) + '\n' + lines.join('\n'), 'home');
    }
  } catch (e) { console.error('Rejalashtiruvchi xatosi:', e.message); }
  finally { ticking = false; }
}

/* ---------- Administrator ---------- */
app.get('/api/admin/users', auth, adminOnly, wrap(async (req, res) => {
  const [us, cs, ts, ss] = await Promise.all([
    q("SELECT id, login, shop_name, phone, blocked, sms_quota, tg_id, created_at FROM users WHERE role='shop' ORDER BY id DESC"),
    q('SELECT user_id, COUNT(*) AS n FROM customers WHERE archived=false GROUP BY user_id'),
    q('SELECT user_id, COUNT(*) AS n FROM txns WHERE voided=false GROUP BY user_id'),
    q("SELECT user_id, COUNT(*) AS n FROM sms_log WHERE created_at >= $1 AND status IN ('sent','test') GROUP BY user_id", [monthStart()])
  ]);
  const map = r => { const m = {}; for (const x of r.rows) m[x.user_id] = Number(x.n); return m; };
  const cm = map(cs), tm = map(ts), sm = map(ss);
  const users = us.rows.map(x => ({ id: x.id, login: x.login, shop_name: x.shop_name, phone: x.phone, blocked: x.blocked, sms_quota: x.sms_quota, tg: !!x.tg_id, created_at: x.created_at, customers: cm[x.id] || 0, txns: tm[x.id] || 0, sms_month: sm[x.id] || 0 }));
  res.json({ users, sms_provider: SMS_PROVIDER, total_sms: users.reduce((a, x) => a + x.sms_month, 0) });
}));
app.put('/api/admin/users/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id), b = req.body || {}; if (!Number.isInteger(id)) return fail(req, res, 404, 'notfound');
  const quota = b.sms_quota === undefined ? null : Number(b.sms_quota);
  if (quota !== null && (!Number.isInteger(quota) || quota < 0 || quota > 100000)) return bad(req, res, 'amount');
  const r = await q("UPDATE users SET sms_quota=COALESCE($1, sms_quota), blocked=COALESCE($2, blocked) WHERE id=$3 AND role='shop' RETURNING id", [quota, typeof b.blocked === 'boolean' ? b.blocked : null, id]);
  if (!r.rows.length) return fail(req, res, 404, 'notfound');
  res.json({ ok: true });
}));
app.post('/api/admin/users/:id/password', auth, adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id), np = String((req.body || {}).password || ''); if (!Number.isInteger(id)) return fail(req, res, 404, 'notfound');
  if (np.length < 6 || np.length > 100) return bad(req, res, 'passlen');
  const r = await q("UPDATE users SET pass=$1 WHERE id=$2 AND role='shop' RETURNING id", [hashPass(np), id]);
  if (!r.rows.length) return fail(req, res, 404, 'notfound');
  res.json({ ok: true });
}));

app.use('/api', (req, res) => fail(req, res, 404, 'notfound'));
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, p) => { if (/\.(html|webmanifest)$/.test(p) || p.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache'); } }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: M.server[lang(req)] }); });

init().then(() => {
  app.listen(PORT, () => console.log('Server ishlayapti, port', PORT));
  console.log('SMS rejimi: ' + (SMS_PROVIDER || "o'chiq"));
  if (BOT && WEBAPP) startBot(); else console.log("Bot o'chiq: BOT_TOKEN va WEBAPP_URL kiritilmagan");
  if (process.env.NO_AUTO_TICK !== '1') { setInterval(tick, 60e3).unref(); setTimeout(tick, 5e3).unref(); }
}).catch(e => { console.error("Bazaga ulanib bo'lmadi:", e.message); process.exit(1); });

module.exports = { tick };
