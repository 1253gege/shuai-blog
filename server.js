'use strict';

const http = require('node:http');
const { open, realpath } = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');
const { handleApi, serveXml, sendJson, HttpError } = require('./src/api');
const { load, flush } = require('./src/store');

const publicDir = path.join(__dirname, 'public');
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

async function openStatic(filename) {
  const resolved = path.resolve(publicDir, filename);
  if (!resolved.startsWith(publicDir + path.sep)) return null;
  try {
    // 校验真实路径，防止 public 内的符号链接指向外部文件。
    const actual = await realpath(resolved);
    if (!actual.startsWith(publicDir + path.sep)) return null;
    const handle = await open(actual, 'r');
    try {
      const info = await handle.stat();
      if (info.isFile()) return { handle, info };
    } catch (error) {
      await handle.close();
      throw error;
    }
    await handle.close();
    return null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function acceptsGzip(header = '') {
  const encodings = new Map(header.split(',').map((entry) => {
    const [encoding, ...parameters] = entry.trim().toLowerCase().split(';');
    const quality = parameters.map((parameter) => parameter.trim()).find((parameter) => parameter.startsWith('q='));
    return [encoding.trim(), quality === undefined ? 1 : Number(quality.slice(2))];
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    throw new HttpError(405, '请求方法不受支持');
  }
  if (pathname.split('/').some((segment) => segment.startsWith('.'))) {
    throw new HttpError(404, '文件不存在');
  }
  let filename = pathname.replace(/^\/+/, '');
  let extension = path.extname(filename).toLowerCase();
  let file = mime.has(extension) ? await openStatic(filename) : null;
  // 无扩展名的页面地址可以交给 SPA，缺失的静态资源返回 404。
  if (!file && !extension) {
    filename = 'index.html';
    extension = '.html';
    file = await openStatic(filename);
  }
  if (!file) throw new HttpError(404, '文件不存在');

  const { size, mtimeMs, ctimeMs } = file.info;
  const etag = '"' + size + '-' + mtimeMs + '-' + ctimeMs + '"';
  const type = mime.get(extension);
  const compressible = /^(?:text\/|application\/json|image\/svg\+xml)/.test(type);
  const gzip = compressible && acceptsGzip(req.headers['accept-encoding']);
  const headers = {
    'Content-Type': type,
    'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=86400',
    ETag: 'W/' + etag,
    ...(compressible ? { Vary: 'Accept-Encoding' } : {}),
  };
  const entityHeaders = gzip ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': size };
  const matches = req.headers['if-none-match']?.split(',').some((value) => {
    const tag = value.trim().replace(/^W\//, '');
    return tag === '*' || tag === etag;
  });
  if (matches || req.method === 'HEAD') {
    await file.handle.close();
    if (matches) res.writeHead(304, headers);
    else res.writeHead(200, { ...headers, ...entityHeaders });
    res.end();
    return;
  }
  res.writeHead(200, { ...headers, ...entityHeaders });
  const stream = file.handle.createReadStream();
  if (gzip) await pipeline(stream, createGzip(), res);
  else await pipeline(stream, res);
}

function requestTarget(target) {
  const separator = target.indexOf('?');
  const rawPath = separator < 0 ? target : target.slice(0, separator);
  let pathname;
  try {
    pathname = decodeURIComponent(rawPath);
  } catch {
    throw new HttpError(400, '请求路径编码无效');
  }
  // 使用原始路径，避免 URL 解析器提前折叠点号目录。
  if (!pathname.startsWith('/') || pathname.startsWith('//') ||
      /[\x00-\x1f\x7f\\]/.test(pathname) ||
      pathname.split('/').some((segment) => segment === '..' || segment === '.')) {
    throw new HttpError(400, '请求路径无效');
  }
  return { pathname, query: new URLSearchParams(separator < 0 ? '' : target.slice(separator + 1)) };
}

function checkOrigin(req) {
  if (!['POST', 'PUT', 'DELETE'].includes(req.method)) return;
  const source = req.headers.origin ?? req.headers.referer;
  if (source === undefined) return;
  try {
    if (req.headers.host) {
      const protocol = req.socket.encrypted ? 'https:' : 'http:';
      const host = new URL(protocol + '//' + req.headers.host);
      const configured = process.env.SITE_URL && new URL(process.env.SITE_URL);
      // HTTPS 反代可通过 SITE_URL 声明站点协议，Host 仍需与请求一致。
      const expected = configured && configured.host === new URL(configured.protocol + '//' + req.headers.host).host
        ? configured : host;
      if (new URL(source).origin === expected.origin) return;
    }
  } catch {
    // 无效的来源也按跨源请求处理。
  }
  throw new HttpError(403, '请求来源与站点不同源');
}

async function handleRequest(req, res) {
  const started = process.hrtime.bigint();
  const time = new Date().toISOString();
  const rawPath = req.url.split('?', 1)[0];
  const log = () => {
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    const status = res.headersSent ? res.statusCode : 0;
    console.log(time, req.method, rawPath, status, elapsed.toFixed(1) + 'ms');
  };
  res.once('finish', log);
  res.once('close', () => {
    if (!res.writableFinished) log();
  });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  try {
    const { pathname, query } = requestTarget(req.url);
    checkOrigin(req);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname.replace(/\/+$/, ''), query);
    } else if (pathname === '/feed.xml' || pathname === '/sitemap.xml') {
      serveXml(req, res, pathname);
    } else {
      await serveStatic(req, res, pathname);
    }
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    req.resume();
    if (error instanceof HttpError) {
      if (error.status === 413) res.setHeader('Connection', 'close');
      sendJson(res, error.status, { error: error.message });
    } else {
      console.error(error);
      sendJson(res, 500, { error: '服务器内部错误' });
    }
  }
}

async function start() {
  const port = Number(process.env.PORT ?? 3210);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT 必须是有效端口');
  await load();
  const requests = new Set();
  const server = http.createServer((req, res) => {
    const request = handleRequest(req, res);
    requests.add(request);
    request.finally(() => requests.delete(request)).catch((error) => {
      console.error(error);
      res.destroy();
    });
  });
  server.on('error', (error) => {
    console.error('服务器启动失败', error);
    process.exitCode = 1;
  });
  server.listen(port, () => {
    console.log(`Shuai's Blog 正在监听 http://localhost:${server.address().port}`);
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(async () => {
      await Promise.allSettled(requests);
      await flush();
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  start().catch((error) => {
    console.error('服务器启动失败', error);
    process.exitCode = 1;
  });
}

module.exports = { handleRequest };
