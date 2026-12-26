'use strict';

const { getDb, save, createId } = require('./store');
const auth = require('./auth');
const { renderMarkdown, extractToc } = require('./markdown');
const { version } = require('../package.json');

const maxBody = 1024 * 1024;
const day = 24 * 60 * 60 * 1000;
const loginWindow = 5 * 60 * 1000;
const submissionWindow = 10 * 1000;
const loginAttempts = new Map();
const submissions = new Map();
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  if (Number(req.headers['content-length']) > maxBody) {
    req.resume();
    throw new HttpError(413, '请求体超过 1 MB');
  }
  const chunks = [];
  let size = 0;
  // 超限时保留连接写出 413，丢弃剩余请求内容。
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) {
      req.resume();
      throw new HttpError(413, '请求体超过 1 MB');
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
  } catch {
    throw new HttpError(400, 'JSON 格式无效');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求体必须是 JSON 对象');
  }
  return body;
}

function readText(value, label, maxLength, required = false) {
  if (required && value == null) throw new HttpError(400, `请填写${label}`);
  if (typeof value !== 'string') throw new HttpError(400, `${label}必须是文本`);
  const text = value.trim();
  if (required && !text) throw new HttpError(400, `请填写${label}`);
  if ([...text].length > maxLength) throw new HttpError(400, `${label}不能超过 ${maxLength} 个字符`);
  return text;
}

function postFields(body, previous = {}) {
  const title = readText(Object.hasOwn(body, 'title') ? body.title : previous.title, '标题', 120, true);
  // Markdown 保留原始缩进及尾部空白，只在校验时检查空内容。
  const content = Object.hasOwn(body, 'content') ? body.content : previous.content;
  if (typeof content !== 'string' || !content.trim()) throw new HttpError(400, '请填写正文');
  const summary = Object.hasOwn(body, 'summary') ? readText(body.summary, '摘要', 400)
    : (previous.summary ?? [...content.trim().replace(/\s+/g, ' ')].slice(0, 120).join(''));
  const cover = Object.hasOwn(body, 'cover') ? readText(body.cover, '封面标识', 40, true)
    : (previous.cover ?? 'violet');
  if (!slugPattern.test(cover)) throw new HttpError(400, '封面标识只能包含小写字母、数字和连字符');
  let tags = previous.tags ?? [];
  if (Object.hasOwn(body, 'tags')) {
    if (!Array.isArray(body.tags) || body.tags.length > 20) {
      throw new HttpError(400, '标签必须是数组，最多 20 个');
    }
    tags = [...new Set(body.tags.map((tag) => readText(tag, '标签', 30, true)))];
  }
  const status = Object.hasOwn(body, 'status') ? body.status : (previous.status ?? 'published');
  if (status !== 'published' && status !== 'draft') throw new HttpError(400, 'status 必须是 published 或 draft');
  const pinned = Object.hasOwn(body, 'pinned') ? body.pinned : (previous.pinned ?? false);
  if (typeof pinned !== 'boolean') throw new HttpError(400, 'pinned 必须是布尔值');
  return { title, content, summary, cover, tags, status, pinned };
}

function postSlug(db, body, title, previous) {
  const exists = (slug) => db.posts.some((post) => post !== previous && post.slug === slug);
  if (Object.hasOwn(body, 'slug') && body.slug !== '') {
    const slug = readText(body.slug, 'slug', 100, true);
    if (!slugPattern.test(slug)) throw new HttpError(400, 'slug 只能包含小写英文字母、数字和分隔用的连字符');
    if (exists(slug)) throw new HttpError(409, 'slug 已存在');
    return slug;
  }
  if (previous) return previous.slug;
  const base = title.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-|-$/g, '') || 'post-' + createId();
  let slug = base;
  for (let suffix = 2; exists(slug); suffix++) slug = `${base}-${suffix}`;
  return slug;
}

function findPost(db, slug, allowDraft = true) {
  const post = db.posts.find((entry) => entry.slug === slug);
  if (!post || (!allowDraft && !published(post))) throw new HttpError(404, '文章不存在');
  return post;
}

function tagCounts(posts) {
  const counts = new Map();
  for (const { tags } of posts) {
    for (const tag of new Set(tags)) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

const newestFirst = (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt);
const published = (post) => (post.status ?? 'published') === 'published';
const publicationDate = (post) => post.publishedAt ?? post.createdAt;

function publishedPosts(db = getDb()) {
  return db.posts.filter(published)
    .sort((a, b) => Date.parse(publicationDate(b)) - Date.parse(publicationDate(a)));
}

function readingMinutes({ content }) {
  let length = 0;
  for (const character of content) length++;
  return Math.max(1, Math.ceil(length / 400));
}

function summary(post) {
  const { content, ...fields } = post;
  return { ...fields, readingMinutes: readingMinutes(post) };
}

function positiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value === null || !/^[0-9]+$/.test(value)) return fallback;
  const number = Number(value);
  return number > 0 ? Math.min(number, max) : fallback;
}

function listPosts({ query, admin }) {
  const { posts } = getDb();
  const page = positiveInt(query.get('page'), 1);
  const pageSize = positiveInt(query.get('pageSize'), 9, 100);
  const tag = query.get('tag')?.trim();
  const keyword = query.get('q')?.trim().toLowerCase();
  const visible = admin && query.get('all') === '1' ? posts : posts.filter(published);
  const matching = visible.filter((post) =>
    (!tag || post.tags.includes(tag)) &&
    (!keyword || [post.title, post.summary, post.content, ...post.tags]
      .some((value) => value.toLowerCase().includes(keyword))))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || newestFirst(a, b));
  const start = (page - 1) * pageSize;
  return {
    posts: matching.slice(start, start + pageSize).map(summary),
    total: matching.length,
    page,
    pageSize,
    tags: tagCounts(visible),
  };
}

function getArchive() {
  const groups = new Map();
  for (const post of publishedPosts()) {
    const date = new Date(publicationDate(post)).toISOString();
    const key = date.slice(0, 7);
    if (!groups.has(key)) {
      const [year, month] = key.split('-').map(Number);
      groups.set(key, { year, month, count: 0, posts: [] });
    }
    const group = groups.get(key);
    group.posts.push(summary(post));
    group.count++;
  }
  return [...groups.values()];
}

function escapeXml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return text.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"']/g, (character) => entities[character]);
}

function siteUrl(req) {
  return (process.env.SITE_URL || `http://localhost:${req.socket.localPort ?? process.env.PORT ?? 3210}`)
    .replace(/\/+$/, '');
}

function serveXml(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    throw new HttpError(405, '请求方法不受支持');
  }
  const base = siteUrl(req);
  const posts = publishedPosts();
  const rss = pathname === '/feed.xml';
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  if (rss) {
    const items = posts.map((post) => {
      const link = escapeXml(`${base}/#/post/${encodeURIComponent(post.slug)}`);
      return `<item><title>${escapeXml(post.title)}</title><link>${link}</link><guid>${link}</guid>`
        + `<description>${escapeXml(post.summary)}</description>`
        + `<pubDate>${new Date(publicationDate(post)).toUTCString()}</pubDate></item>`;
    });
    xml += `<rss version="2.0"><channel><title>Shuai&apos;s Blog</title><link>${escapeXml(base + '/')}</link>`
      + `<description>个人博客与留言板</description>\n${items.join('\n')}\n</channel></rss>`;
  } else {
    // Sitemap 使用可被爬虫请求的路径，RSS 使用 SPA 的 hash 路由。
    const paths = ['/', '/archive', '/guestbook', '/about', ...posts.map((post) => '/post/' + encodeURIComponent(post.slug))];
    const urls = paths.map((pathname) => `<url><loc>${escapeXml(base + pathname)}</loc></url>`);
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
  }
  res.writeHead(200, {
    'Content-Type': rss ? 'application/rss+xml; charset=utf-8' : 'application/xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(xml),
  });
  res.end(req.method === 'HEAD' ? undefined : xml);
}

async function getPost({ params: [slug], admin }) {
  const { post, visible } = await save((db) => {
    const post = findPost(db, slug, admin);
    if (published(post)) post.views++;
    return { post, visible: publishedPosts(db) };
  }, ({ post }) => published(post));
  const index = visible.indexOf(post);
  const related = visible.filter((entry) => entry !== post && entry.tags.some((tag) => post.tags.includes(tag)));
  return {
    ...post,
    readingMinutes: readingMinutes(post),
    contentHtml: renderMarkdown(post.content),
    toc: extractToc(post.content),
    prev: index >= 0 && visible[index + 1] ? summary(visible[index + 1]) : null,
    next: index > 0 ? summary(visible[index - 1]) : null,
    related: related.slice(0, 3).map(summary),
  };
}

function createPost({ body }) {
  const fields = postFields(body);
  return save((db) => {
    const now = new Date().toISOString();
    const post = {
      id: createId(), slug: postSlug(db, body, fields.title), ...fields,
      createdAt: now, updatedAt: now, views: 0, likes: 0,
    };
    db.posts.push(post);
    return post;
  });
}

function updatePost({ body, params: [slug] }) {
  return save((db) => {
    const post = findPost(db, slug);
    const fields = postFields(body, post);
    if (published(post)) post.publishedAt ??= post.createdAt;
    if (fields.status === 'published') post.publishedAt ??= new Date().toISOString();
    const nextSlug = postSlug(db, body, fields.title, post);
    if (nextSlug !== slug) {
      for (const comment of db.comments) {
        if (comment.postSlug === slug) comment.postSlug = nextSlug;
      }
    }
    return Object.assign(post, fields, { slug: nextSlug, updatedAt: new Date().toISOString() });
  });
}

function deletePost({ params: [slug] }) {
  return save((db) => {
    const post = findPost(db, slug);
    db.posts.splice(db.posts.indexOf(post), 1);
    removeLikeIps(db, 'liked_posts', [post]);
    removeLikeIps(db, 'liked_comments', db.comments.filter((comment) => comment.postSlug === slug));
    db.comments = db.comments.filter((comment) => comment.postSlug !== slug);
    return { ok: true };
  });
}

function getComments({ params: [slug], admin }) {
  const db = getDb();
  findPost(db, slug, admin);
  // 评论返回一层树形结构，顶层评论带 replies 数组。
  const roots = [];
  const replies = new Map();
  for (const comment of db.comments.filter((entry) => entry.postSlug === slug).sort(newestFirst)) {
    if (comment.parentId === null) {
      roots.push(comment);
    } else {
      if (!replies.has(comment.parentId)) replies.set(comment.parentId, []);
      replies.get(comment.parentId).push(comment);
    }
  }
  return roots.map((comment) => ({ ...comment, replies: replies.get(comment.id) ?? [] }));
}

async function submit({ body, ip, params: [slug], admin }) {
  if (slug !== undefined) findPost(getDb(), slug, admin);
  const now = Date.now();
  if (submissions.get(ip) > now) throw new HttpError(429, '请间隔 10 秒再发表评论或留言');
  const name = readText(body.name, '昵称', 30, true);
  const content = readText(body.content, '内容', 500, true);
  const expiresAt = now + submissionWindow;

  // 在异步落盘前占用该 IP 的提交时段，避免并行请求同时通过限流。
  submissions.set(ip, expiresAt);
  try {
    return await save((db) => {
      const entry = { id: createId(), name, content, createdAt: new Date().toISOString(), likes: 0 };
      if (slug !== undefined) {
        findPost(db, slug, admin);
        entry.parentId = null;
        if (body.parentId != null) {
          const parent = db.comments.find((comment) => comment.id === body.parentId && comment.postSlug === slug);
          if (!parent || parent.parentId !== null) throw new HttpError(400, '回复必须指向本文章的顶层评论');
          entry.parentId = parent.id;
        }
        entry.postSlug = slug;
        db.comments.push(entry);
      } else {
        db.messages.push(entry);
      }
      return entry;
    });
  } catch (error) {
    if (submissions.get(ip) === expiresAt) submissions.delete(ip);
    throw error;
  }
}

function findEntry(db, collection, id) {
  const entry = db[collection].find((item) => item.id === id);
  if (!entry) throw new HttpError(404, collection === 'comments' ? '评论不存在' : '留言不存在');
  return entry;
}

function likeEntry(collection) {
  return async ({ req, res, ip, admin, params: [target] }) => {
    const name = 'liked_' + collection;
    const ids = auth.likedIds(req, name);
    const { id, ...result } = await save((db) => {
      const entry = collection === 'posts' ? findPost(db, target, admin) : findEntry(db, collection, target);
      if (collection === 'comments') findPost(db, entry.postSlug, admin);
      const key = name + ':' + entry.id;
      const addresses = db.likeIps?.[key] ?? [];
      const alreadyLiked = ids.includes(entry.id) || addresses.includes(ip);
      if (!alreadyLiked) {
        db.likeIps ??= {};
        db.likeIps[key] = [...addresses, ip];
        entry.likes++;
      }
      return { id: entry.id, likes: entry.likes, alreadyLiked };
    }, ({ alreadyLiked }) => !alreadyLiked);
    if (!ids.includes(id)) auth.setLikeCookie(res, name, [...ids, id]);
    return result;
  };
}

function removeLikeIps(db, name, entries) {
  if (!db.likeIps) return;
  for (const { id } of entries) delete db.likeIps[name + ':' + id];
}

function deleteEntry(collection) {
  return ({ params: [id] }) => save((db) => {
    const entry = findEntry(db, collection, id);
    db[collection].splice(db[collection].indexOf(entry), 1);
    removeLikeIps(db, 'liked_' + collection, [entry]);
    if (collection === 'comments') {
      removeLikeIps(db, 'liked_comments', db.comments.filter((comment) => comment.parentId === id));
      db.comments = db.comments.filter((comment) => comment.parentId !== id);
    }
    return { ok: true };
  });
}

function getStats({ admin }) {
  const { posts, comments, messages, meta } = getDb();
  const visible = admin ? posts : posts.filter(published);
  const slugs = new Set(visible.map((post) => post.slug));
  return {
    postCount: visible.length,
    messageCount: messages.length,
    commentCount: comments.filter((comment) => slugs.has(comment.postSlug)).length,
    totalViews: visible.reduce((total, post) => total + post.views, 0),
    totalLikes: [...visible, ...messages].reduce((total, entry) => total + entry.likes, 0),
    runningDays: Math.max(0, Math.floor((Date.now() - Date.parse(meta.createdAt)) / day)),
    tags: tagCounts(visible),
    ...(admin ? { draftCount: posts.filter((post) => !published(post)).length } : {}),
  };
}

function activeAttempts(ip, now) {
  const attempt = loginAttempts.get(ip);
  if (attempt?.expiresAt > now) return attempt;
  loginAttempts.delete(ip);
  return { count: 0 };
}

function checkLoginLimit(ip) {
  if (activeAttempts(ip, Date.now()).count >= 5) {
    throw new HttpError(429, '登录失败次数过多，请在 5 分钟后重试');
  }
}

function login({ req, res, body, ip }) {
  checkLoginLimit(ip);
  if (!auth.verifyPassword(body.password)) {
    const now = Date.now();
    const { count } = activeAttempts(ip, now);
    loginAttempts.set(ip, { count: count + 1, expiresAt: now + loginWindow });
    throw new HttpError(401, '密码错误');
  }
  loginAttempts.delete(ip);
  auth.destroySession(auth.sessionToken(req));
  auth.setSessionCookie(res, auth.createSession());
  return { ok: true };
}

function logout({ req, res }) {
  auth.destroySession(auth.sessionToken(req));
  auth.setSessionCookie(res);
  return { ok: true };
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, expiresAt] of submissions) {
    if (expiresAt <= now) submissions.delete(ip);
  }
  for (const [ip, attempt] of loginAttempts) {
    if (attempt.expiresAt <= now) loginAttempts.delete(ip);
  }
}, 60_000).unref();

const routes = [
  { path: /^\/api\/posts$/, method: 'GET', handle: listPosts },
  { path: /^\/api\/posts$/, method: 'POST', admin: true, json: true, status: 201, handle: createPost },
  { path: /^\/api\/posts\/([^/]+)$/, method: 'GET', handle: getPost },
  { path: /^\/api\/posts\/([^/]+)$/, method: 'PUT', admin: true, json: true, handle: updatePost },
  { path: /^\/api\/posts\/([^/]+)$/, method: 'DELETE', admin: true, handle: deletePost },
  { path: /^\/api\/posts\/([^/]+)\/comments$/, method: 'GET', handle: getComments },
  { path: /^\/api\/posts\/([^/]+)\/comments$/, method: 'POST', json: true, status: 201, handle: submit },
  { path: /^\/api\/posts\/([^/]+)\/like$/, method: 'POST', handle: likeEntry('posts') },
  { path: /^\/api\/comments\/([^/]+)\/like$/, method: 'POST', handle: likeEntry('comments') },
  { path: /^\/api\/messages$/, method: 'GET', handle: () => [...getDb().messages].sort(newestFirst) },
  { path: /^\/api\/messages$/, method: 'POST', json: true, status: 201, handle: submit },
  { path: /^\/api\/messages\/([^/]+)\/like$/, method: 'POST', handle: likeEntry('messages') },
  { path: /^\/api\/comments\/([^/]+)$/, method: 'DELETE', admin: true, handle: deleteEntry('comments') },
  { path: /^\/api\/messages\/([^/]+)$/, method: 'DELETE', admin: true, handle: deleteEntry('messages') },
  { path: /^\/api\/stats$/, method: 'GET', handle: getStats },
  { path: /^\/api\/archive$/, method: 'GET', handle: getArchive },
  { path: /^\/api\/tags$/, method: 'GET', handle: () => tagCounts(publishedPosts()) },
  { path: /^\/api\/search$/, method: 'GET', handle: ({ query }) => listPosts({ query }) },
  { path: /^\/api\/health$/, method: 'GET', handle: () => ({ ok: true, uptime: process.uptime(), version }) },
  { path: /^\/api\/login$/, method: 'POST', json: true, handle: login },
  { path: /^\/api\/logout$/, method: 'POST', handle: logout },
  { path: /^\/api\/me$/, method: 'GET', handle: ({ admin }) => ({ admin }) },
];

async function handleApi(req, res, pathname, query) {
  const matches = routes.filter((route) => route.path.test(pathname));
  const route = matches.find((entry) => entry.method === req.method);
  if (!matches.length) throw new HttpError(404, '接口不存在');
  if (!route) {
    res.setHeader('Allow', matches.map((entry) => entry.method).join(', '));
    throw new HttpError(405, '请求方法不受支持');
  }
  const admin = Boolean(auth.getSession(auth.sessionToken(req)));
  if (route.admin && !admin) throw new HttpError(401, '请先登录管理员账户');
  // 以连接地址为准，避免客户端伪造转发头绕过限流。
  const ip = req.socket.remoteAddress;
  if (route.handle === login) checkLoginLimit(ip);
  if (Number(req.headers['content-length']) > maxBody) throw new HttpError(413, '请求体超过 1 MB');
  const hasBody = Boolean(req.headers['transfer-encoding']) || Number(req.headers['content-length']) > 0;
  const body = route.json || hasBody ? await readJson(req) : undefined;
  const params = route.path.exec(pathname).slice(1);
  const data = await route.handle({ req, res, params, query, body, admin, ip });
  sendJson(res, route.status || 200, data);
}

module.exports = { handleApi, serveXml, sendJson, HttpError };
