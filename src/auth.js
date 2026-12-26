'use strict';

const { createHmac, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const cookieName = 'blog_session';
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const salt = randomBytes(16);
const passwordHash = scryptSync(process.env.ADMIN_PASSWORD || 'admin123', salt, 64);
const sessions = new Map();
const likeSecret = process.env.LIKE_COOKIE_SECRET || randomBytes(32);
const likeCookieLimit = 64;

function verifyPassword(password) {
  if (typeof password !== 'string') return false;
  return timingSafeEqual(passwordHash, scryptSync(password, salt, passwordHash.length));
}

function createSession() {
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { expiresAt: Date.now() + sessionAge });
  return token;
}

function destroySession(token) {
  sessions.delete(token);
}

function getSession(token) {
  const session = sessions.get(token);
  if (session?.expiresAt > Date.now()) return session;
  destroySession(token);
  return null;
}

function parseCookies(header = '') {
  const cookies = Object.create(null);
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 1) continue;
    const name = pair.slice(0, separator).trim();
    try {
      cookies[name] ??= decodeURIComponent(pair.slice(separator + 1).trim());
    } catch {
      // 忽略编码无效的单个 cookie。
    }
  }
  return cookies;
}

function sessionToken(req) {
  return parseCookies(req.headers.cookie)[cookieName];
}

function setSessionCookie(res, token) {
  const age = token ? sessionAge / 1000 : 0;
  const secure = res.socket?.encrypted ? '; Secure' : '';
  res.setHeader('Set-Cookie',
    `${cookieName}=${encodeURIComponent(token || '')}; Max-Age=${age}; HttpOnly; SameSite=Lax; Path=/${secure}`);
}

function signLikes(name, value) {
  return createHmac('sha256', likeSecret).update(name + '.' + value).digest();
}

function likedIds(req, name) {
  const [value, signature, extra] = (parseCookies(req.headers.cookie)[name] || '').split('.');
  if (!value || extra !== undefined || !/^[a-f0-9]{64}$/.test(signature)) return [];
  if (!timingSafeEqual(signLikes(name, value), Buffer.from(signature, 'hex'))) return [];
  return value.split(',');
}

function setLikeCookie(res, name, ids) {
  // 限制单个 cookie 的大小，较早的点赞仍由 IP 记录识别。
  const value = ids.slice(-likeCookieLimit).join(',');
  const signature = signLikes(name, value).toString('hex');
  const secure = res.socket?.encrypted ? '; Secure' : '';
  res.setHeader('Set-Cookie',
    `${name}=${value}.${signature}; Max-Age=31536000; HttpOnly; SameSite=Lax; Path=/api${secure}`);
}

// 清理长期未访问、因而没有机会在 getSession 中被删除的会话。
setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) destroySession(token);
  }
}, 60 * 60 * 1000).unref();

module.exports = {
  verifyPassword, createSession, destroySession, getSession, parseCookies, sessionToken, setSessionCookie,
  likedIds, setLikeCookie,
};
