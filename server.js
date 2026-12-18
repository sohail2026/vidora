// Vidora - standalone deployable server (no framework, optional Postgres persistence)
// Persistence: if DATABASE_URL is set, all state + media blobs live in Postgres
// (survives Render free-tier spin-down/restart/redeploy). Without it, state is
// kept in ./data/state.json (local development only; Render free disk is ephemeral).
// Email verification codes: if SMTP_HOST/SMTP_USER/SMTP_PASS are set, the 6-digit
// registration code is really emailed to the user's Gmail/email (free via Brevo
// SMTP) and never shown on screen. Without SMTP env, a clearly labeled on-screen
// preview fallback is used for local testing only. Phone codes stay preview
// (SMS is not free) and are labeled as such.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const OWNER_CODE = process.env.OWNER_CLAIM_CODE || '';
const SMTP = {
  host: process.env.SMTP_HOST || '',
  port: Number(process.env.SMTP_PORT || 587),
  user: process.env.SMTP_USER || '',
  pass: process.env.SMTP_PASS || '',
  from: process.env.SMTP_FROM || ''
};
const BREVO_API_KEY = process.env.BREVO_API_KEY || '';
const smtpConfigured = !!BREVO_API_KEY || !!(SMTP.host && SMTP.user && SMTP.pass);
let mailer = null;
function getMailer() {
  if (!smtpConfigured) return null;
  if (!mailer) {
    const nodemailer = require('nodemailer');
    mailer = nodemailer.createTransport({
      host: SMTP.host, port: SMTP.port, secure: SMTP.port === 465,
      auth: { user: SMTP.user, pass: SMTP.pass }
    });
  }
  return mailer;
}
async function sendCodeEmail(to, code) {
  if (BREVO_API_KEY) {
    const fromRaw = SMTP.from || 'Vidora <sohailahmod2026@gmail.com>';
    const m = /^(.*)<([^>]+)>$/.exec(fromRaw);
    const sender = m ? { name: m[1].trim() || 'Vidora', email: m[2].trim() } : { name: 'Vidora', email: fromRaw };
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }],
        subject: 'Your Vidora verification code: ' + code,
        textContent: 'Welcome to Vidora!\n\nYour 6-digit verification code is: ' + code + '\n\nEnter this code in Vidora to finish creating your account. The code expires in 10 minutes.',
        htmlContent: '<h2 style="color:#7c3aed">Welcome to Vidora!</h2><p>Your 6-digit verification code is:</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px">' + code + '</p><p>Enter this code in Vidora. It expires in 10 minutes.</p>' })
    });
    if (!r.ok) throw new Error('Brevo API ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return;
  }
  const t = getMailer();
  if (!t) throw new Error('SMTP not configured');
  await t.sendMail({
    from: SMTP.from || SMTP.user,
    to,
    subject: 'Your Vidora verification code: ' + code,
    text: 'Welcome to Vidora!\n\nYour 6-digit verification code is: ' + code +
      '\n\nEnter this code in Vidora to finish creating your account. The code expires in 10 minutes.\n' +
      'If you did not request this code, you can ignore this email.',
    html: '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto">' +
      '<h2 style="color:#7c3aed">Welcome to Vidora!</h2>' +
      '<p>Your 6-digit verification code is:</p>' +
      '<p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#111">' + code + '</p>' +
      '<p>Enter this code in Vidora to finish creating your account. The code expires in 10 minutes.</p>' +
      '<p style="color:#666">If you did not request this code, you can ignore this email.</p></div>'
  });
}
function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
const MAX_VIDEO = 20 * 1024 * 1024; // 20MB direct upload cap on free hosting
const MAX_PHOTO = 3 * 1024 * 1024;
const DATA_DIR = path.join(__dirname, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');

let state = null;
let pool = null;
let saveTimer = null;

function emptyState() {
  return { users: [], posts: [], groups: [], questions: [], earnings: [], notifications: [], pending: {}, sessions: {}, ownerClaimed: false, seq: 1 };
}
function id(p) { return p + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'); }
function hashPw(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString('hex'); }

async function initStore() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await pool.query('CREATE TABLE IF NOT EXISTS vidora_kv (k TEXT PRIMARY KEY, v JSONB NOT NULL)');
    await pool.query('CREATE TABLE IF NOT EXISTS vidora_media (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL)');
    const r = await pool.query("SELECT v FROM vidora_kv WHERE k='state'");
    state = r.rows.length ? r.rows[0].v : emptyState();
    console.log('Vidora: Postgres persistence ON');
  } else {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const f = path.join(DATA_DIR, 'state.json');
    state = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : emptyState();
    console.log('Vidora: file persistence (local only) - set DATABASE_URL for permanent data');
  }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      if (pool) await pool.query("INSERT INTO vidora_kv(k,v) VALUES('state',$1) ON CONFLICT(k) DO UPDATE SET v=$1", [JSON.stringify(state)]);
      else { fs.mkdirSync(MEDIA_DIR, { recursive: true }); fs.writeFileSync(path.join(DATA_DIR, 'state.json'), JSON.stringify(state)); }
    } catch (e) { console.error('save failed', e.message); }
  }, 150);
}
async function putMedia(mime, buf) {
  const mid = id('m');
  if (pool) await pool.query('INSERT INTO vidora_media(id,mime,data) VALUES($1,$2,$3)', [mid, mime, buf]);
  else { fs.mkdirSync(MEDIA_DIR, { recursive: true }); fs.writeFileSync(path.join(MEDIA_DIR, mid), buf); fs.writeFileSync(path.join(MEDIA_DIR, mid + '.mime'), mime); }
  return '/media/' + mid;
}
async function getMedia(mid) {
  if (!/^[a-z0-9]+$/i.test(mid)) return null;
  if (pool) { const r = await pool.query('SELECT mime,data FROM vidora_media WHERE id=$1', [mid]); return r.rows.length ? { mime: r.rows[0].mime, data: r.rows[0].data } : null; }
  const f = path.join(MEDIA_DIR, mid);
  if (!fs.existsSync(f)) return null;
  return { mime: fs.readFileSync(f + '.mime', 'utf8'), data: fs.readFileSync(f) };
}

function publicUser(u, me) {
  if (!u) return null;
  const followers = state.users.filter(x => (x.following || []).includes(u.id)).length;
  return { id: u.id, name: u.name, username: u.username, bio: u.bio || '', niche: u.niche || '', location: u.location || '',
    photo: u.photo || '', cover: u.cover || '', verified: !!u.verified, isOwner: !!u.isOwner, followers,
    following: (u.following || []).length, isFollowing: me ? (me.following || []).includes(u.id) : false,
    level: levelFor(followers) };
}
function levelFor(f) { return f >= 10000 ? 'Star Creator' : f >= 1000 ? 'Pro Creator' : f >= 100 ? 'Rising Creator' : f >= 10 ? 'Creator' : 'New Creator'; }
function publicPost(p, me) {
  const author = state.users.find(u => u.id === p.authorId);
  return { id: p.id, author: publicUser(author, me), caption: p.caption, videoUrl: p.videoUrl, views: p.views || 0,
    likes: (p.likes || []).length, liked: me ? (p.likes || []).includes(me.id) : false,
    comments: p.comments || [], shares: p.shares || 0, groupId: p.groupId || null, createdAt: p.createdAt,
    sharedFrom: p.sharedFrom || null };
}
function notify(userId, text) { if (userId) state.notifications.unshift({ id: id('n'), userId, text, read: false, createdAt: Date.now() }); }
function meOf(req) { const t = (req.headers.authorization || '').replace('Bearer ', ''); const uid = state.sessions[t]; return state.users.find(u => u.id === uid) || null; }
function ageOk(dob) { const d = new Date(dob); if (isNaN(d)) return false; const now = new Date(); let a = now.getFullYear() - d.getFullYear(); if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 13; }

function send(res, code, obj) { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(b); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 32 * 1024 * 1024) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
function decodeDataUrl(s, max) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(s || '');
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > max) return { tooBig: true };
  return { mime: m[1], buf };
}

const routes = {
  'POST /api/request-code': async (req, res, b) => {
    const contact = String(b.contact || '').trim().toLowerCase();
    if (!contact) return send(res, 400, { error: 'Enter your Gmail/email or phone number.' });
    if (state.users.some(u => u.contact === contact)) return send(res, 400, { error: 'An account already exists with this email/phone. Please log in.' });
    const code = String(crypto.randomInt(100000, 1000000));
    state.pending[contact] = { code, expires: Date.now() + 10 * 60 * 1000 };
    save();
    if (isEmail(contact) && smtpConfigured) {
      try {
        await sendCodeEmail(contact, code);
      } catch (e) {
        console.error('code email failed', e.message);
        delete state.pending[contact]; save();
        return send(res, 502, { error: 'Could not send the code to your email. Check the address and try again.' });
      }
      // Real delivery: the code goes to the user's inbox only, never in this response.
      return send(res, 200, { ok: true, delivery: 'email', note: 'We emailed a 6-digit code to ' + contact + '. Check your inbox (and spam folder), then enter the code here.' });
    }
    if (isEmail(contact)) {
      // SMTP not set yet: labeled preview fallback for local testing only.
      return send(res, 200, { ok: true, delivery: 'preview', previewCode: code, note: 'Preview only (email delivery not connected yet): your code is shown here.' });
    }
    // Phone number: SMS is not free, so the code stays an honestly labeled preview.
    send(res, 200, { ok: true, delivery: 'preview', previewCode: code, note: 'Phone preview: SMS delivery is not connected yet, so your code is shown here. For a code by email, register with Gmail/email instead.' });
  },
  'POST /api/register': async (req, res, b) => {
    const contact = String(b.contact || '').trim().toLowerCase();
    const username = String(b.username || '').trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
    const first = String(b.firstName || '').trim(), last = String(b.lastName || '').trim();
    if (!first || !last) return send(res, 400, { error: 'Enter your first name and surname.' });
    if (!ageOk(b.dob)) return send(res, 400, { error: 'You must be at least 13 years old.' });
    if (!['Female', 'Male', 'Other'].includes(b.gender)) return send(res, 400, { error: 'Select your gender.' });
    if (username.length < 3) return send(res, 400, { error: 'Username must be at least 3 characters.' });
    if (String(b.password || '').length < 6) return send(res, 400, { error: 'Password must be at least 6 characters.' });
    if (state.users.some(u => u.username === username)) return send(res, 400, { error: 'That username is taken.' });
    if (state.users.some(u => u.contact === contact)) return send(res, 400, { error: 'An account already exists with this email/phone.' });
    const pend = state.pending[contact];
    if (!pend || pend.expires < Date.now()) return send(res, 400, { error: 'Code expired. Request a new code.' });
    if (String(b.code || '').trim() !== pend.code) return send(res, 400, { error: 'Wrong code. Check and try again.' });
    delete state.pending[contact];
    const wantsOwner = b.ownerCode && OWNER_CODE && String(b.ownerCode).trim() === OWNER_CODE && !state.ownerClaimed;
    const salt = crypto.randomBytes(16).toString('hex');
    const u = { id: id('u'), name: first + ' ' + last, firstName: first, lastName: last, dob: b.dob, gender: b.gender,
      contact, username, salt, pw: hashPw(b.password, salt), bio: '', niche: '', location: '',
      photo: wantsOwner ? '/owner.jpg' : '', cover: wantsOwner ? '/owner.jpg' : '',
      verified: !!wantsOwner, isOwner: !!wantsOwner, following: [], createdAt: Date.now() };
    if (wantsOwner) state.ownerClaimed = true;
    state.users.push(u);
    const token = crypto.randomBytes(24).toString('hex');
    state.sessions[token] = u.id; save();
    send(res, 200, { token, user: publicUser(u, u), isOwner: u.isOwner });
  },
  'POST /api/login': async (req, res, b) => {
    const ident = String(b.identifier || '').trim().toLowerCase();
    const u = state.users.find(x => x.contact === ident || x.username === ident);
    if (!u || hashPw(String(b.password || ''), u.salt) !== u.pw) return send(res, 401, { error: 'Wrong email/phone/username or password.' });
    const token = crypto.randomBytes(24).toString('hex');
    state.sessions[token] = u.id; save();
    send(res, 200, { token, user: publicUser(u, u), isOwner: u.isOwner });
  },
  'POST /api/logout': async (req, res) => { const t = (req.headers.authorization || '').replace('Bearer ', ''); delete state.sessions[t]; save(); send(res, 200, { ok: true }); },
  'GET /api/state': async (req, res) => {
    const me = meOf(req);
    send(res, 200, {
      me: me ? publicUser(me, me) : null, isOwner: !!(me && me.isOwner),
      creators: state.users.map(u => publicUser(u, me)).sort((a, b) => b.followers - a.followers),
      posts: state.posts.slice().sort((a, b) => b.createdAt - a.createdAt).map(p => publicPost(p, me)),
      groups: state.groups.map(g => ({ ...g, memberCount: g.members.length, joined: me ? g.members.includes(me.id) : false })),
      questions: state.questions.slice().sort((a, b) => b.createdAt - a.createdAt),
      notifications: me ? state.notifications.filter(n => n.userId === me.id).slice(0, 50) : [],
      earnings: me && me.isOwner ? state.earnings : []
    });
  },
  'POST /api/profile': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    if (b.name) me.name = String(b.name).slice(0, 60);
    me.bio = String(b.bio || '').slice(0, 300); me.niche = String(b.niche || '').slice(0, 60); me.location = String(b.location || '').slice(0, 60);
    save(); send(res, 200, { user: publicUser(me, me) });
  },
  'POST /api/photo': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const field = b.kind === 'cover' ? 'cover' : 'photo';
    if (!b.image) { me[field] = ''; save(); return send(res, 200, { user: publicUser(me, me) }); }
    const d = decodeDataUrl(b.image, MAX_PHOTO);
    if (!d) return send(res, 400, { error: 'Invalid image.' });
    if (d.tooBig) return send(res, 400, { error: 'Photo must be under 3 MB.' });
    me[field] = await putMedia(d.mime, d.buf); save();
    send(res, 200, { user: publicUser(me, me) });
  },
  'POST /api/post': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in to post a video.' });
    let videoUrl = String(b.videoUrl || '').trim();
    if (b.videoData) {
      const d = decodeDataUrl(b.videoData, MAX_VIDEO);
      if (!d) return send(res, 400, { error: 'Invalid video file.' });
      if (d.tooBig) return send(res, 400, { error: 'Video must be under 20 MB on free hosting.' });
      videoUrl = await putMedia(d.mime, d.buf);
    }
    if (!videoUrl) return send(res, 400, { error: 'Upload a video file or paste a video link.' });
    const p = { id: id('p'), authorId: me.id, caption: String(b.caption || '').slice(0, 500), videoUrl,
      views: 0, likes: [], comments: [], shares: 0, groupId: b.groupId || null, createdAt: Date.now() };
    state.posts.unshift(p); save();
    send(res, 200, { post: publicPost(p, me) });
  },
  'POST /api/like': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const p = state.posts.find(x => x.id === b.postId); if (!p) return send(res, 404, { error: 'Post not found.' });
    p.likes = p.likes || [];
    const i = p.likes.indexOf(me.id);
    if (i >= 0) p.likes.splice(i, 1); else { p.likes.push(me.id); if (p.authorId !== me.id) notify(p.authorId, me.name + ' liked your video.'); }
    save(); send(res, 200, { post: publicPost(p, me) });
  },
  'POST /api/comment': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const p = state.posts.find(x => x.id === b.postId); if (!p) return send(res, 404, { error: 'Post not found.' });
    const text = String(b.text || '').trim(); if (!text) return send(res, 400, { error: 'Write a comment.' });
    p.comments = p.comments || [];
    p.comments.push({ id: id('c'), authorId: me.id, authorName: me.name, text: text.slice(0, 500), createdAt: Date.now() });
    if (p.authorId !== me.id) notify(p.authorId, me.name + ' commented on your video.');
    save(); send(res, 200, { post: publicPost(p, me) });
  },
  'POST /api/share': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const p = state.posts.find(x => x.id === b.postId); if (!p) return send(res, 404, { error: 'Post not found.' });
    p.shares = (p.shares || 0) + 1;
    const np = { id: id('p'), authorId: me.id, caption: String(b.caption || p.caption || '').slice(0, 500), videoUrl: p.videoUrl,
      views: 0, likes: [], comments: [], shares: 0, groupId: null, createdAt: Date.now(), sharedFrom: p.authorId };
    state.posts.unshift(np);
    if (p.authorId !== me.id) notify(p.authorId, me.name + ' shared your video.');
    save(); send(res, 200, { post: publicPost(np, me) });
  },
  'POST /api/watch': async (req, res, b) => {
    const p = state.posts.find(x => x.id === b.postId); if (p) { p.views = (p.views || 0) + 1; save(); }
    send(res, 200, { ok: true });
  },
  'POST /api/follow': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const target = state.users.find(u => u.id === b.userId);
    if (!target || target.id === me.id) return send(res, 400, { error: 'Cannot follow.' });
    me.following = me.following || [];
    const i = me.following.indexOf(target.id);
    if (i >= 0) me.following.splice(i, 1); else { me.following.push(target.id); notify(target.id, me.name + ' started following you.'); }
    save(); send(res, 200, { user: publicUser(target, me) });
  },
  'POST /api/group': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const name = String(b.name || '').trim(); if (!name) return send(res, 400, { error: 'Group name needed.' });
    const g = { id: id('g'), name: name.slice(0, 80), about: String(b.about || '').slice(0, 300), adminId: me.id, members: [me.id], createdAt: Date.now() };
    state.groups.unshift(g); save(); send(res, 200, { group: g });
  },
  'POST /api/group-join': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const g = state.groups.find(x => x.id === b.groupId); if (!g) return send(res, 404, { error: 'Group not found.' });
    const i = g.members.indexOf(me.id);
    if (i >= 0) g.members.splice(i, 1); else g.members.push(me.id);
    save(); send(res, 200, { ok: true });
  },
  'POST /api/question': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const text = String(b.text || '').trim(); if (!text) return send(res, 400, { error: 'Write your question.' });
    const q = { id: id('q'), authorId: me.id, authorName: me.name, text: text.slice(0, 500), answers: [], resolved: false, createdAt: Date.now() };
    state.questions.unshift(q); save(); send(res, 200, { question: q });
  },
  'POST /api/answer': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const q = state.questions.find(x => x.id === b.questionId); if (!q) return send(res, 404, { error: 'Question not found.' });
    const text = String(b.text || '').trim(); if (!text) return send(res, 400, { error: 'Write an answer.' });
    q.answers.push({ id: id('a'), authorId: me.id, authorName: me.name, text: text.slice(0, 500), createdAt: Date.now() });
    if (q.authorId !== me.id) notify(q.authorId, me.name + ' answered your question.');
    save(); send(res, 200, { ok: true });
  },
  'POST /api/resolve': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const q = state.questions.find(x => x.id === b.questionId); if (!q) return send(res, 404, { error: 'Question not found.' });
    if (q.authorId !== me.id && !me.isOwner) return send(res, 403, { error: 'Only the asker or owner can do this.' });
    q.resolved = !q.resolved; save(); send(res, 200, { ok: true });
  },
  'POST /api/notifications-read': async (req, res) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    state.notifications.forEach(n => { if (n.userId === me.id) n.read = true; }); save(); send(res, 200, { ok: true });
  },
  'POST /api/delete-post': async (req, res, b) => {
    const me = meOf(req); if (!me) return send(res, 401, { error: 'Log in first.' });
    const p = state.posts.find(x => x.id === b.postId); if (!p) return send(res, 404, { error: 'Post not found.' });
    if (p.authorId !== me.id && !me.isOwner) return send(res, 403, { error: 'Not your post.' });
    state.posts = state.posts.filter(x => x.id !== p.id); save(); send(res, 200, { ok: true });
  },
  'POST /api/admin': async (req, res, b) => {
    const me = meOf(req); if (!me || !me.isOwner) return send(res, 403, { error: 'Owner only.' });
    if (b.action === 'removePost') state.posts = state.posts.filter(x => x.id !== b.postId);
    else if (b.action === 'toggleVerified') { const u = state.users.find(x => x.id === b.userId); if (u) u.verified = !u.verified; }
    else if (b.action === 'removeCreator') {
      const u = state.users.find(x => x.id === b.userId);
      if (u && !u.isOwner) { state.users = state.users.filter(x => x.id !== u.id); state.posts = state.posts.filter(x => x.authorId !== u.id); }
    } else if (b.action === 'logEarning') {
      state.earnings.unshift({ id: id('e'), source: String(b.source || 'Ads').slice(0, 40), amount: Number(b.amount) || 0, note: String(b.note || '').slice(0, 200), createdAt: Date.now() });
    } else if (b.action === 'deleteEarning') state.earnings = state.earnings.filter(x => x.id !== b.earningId);
    save(); send(res, 200, { ok: true });
  }
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') return send(res, 200, { ok: true, app: 'vidora', persistent: !!pool, emailCodes: smtpConfigured });
    if (url.pathname.startsWith('/media/')) {
      const m = await getMedia(url.pathname.slice(7));
      if (!m) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=86400' });
      return res.end(m.data);
    }
    const key = req.method + ' ' + url.pathname;
    if (routes[key]) return await routes[key](req, res, req.method === 'POST' ? await readBody(req) : {});
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found.' });
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    const fp = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
      return res.end(fs.readFileSync(fp));
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
  } catch (e) { console.error(e); send(res, 500, { error: 'Server error. Please try again.' }); }
});

initStore().then(() => server.listen(PORT, () => console.log('Vidora listening on ' + PORT)));
