import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { HttpError } from './domain.mjs';

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const compressible = /\.(?:js|mjs|css|html|svg|json|webmanifest|txt)$/;

/**
 * Cache policy for the built frontend: Vite fingerprints everything under /assets/, so those never change and are
 * cached for a year; the page, manifest, icon and robots.txt revalidate every time so a new build shows at once.
 */
export function staticCacheHeaders(res, file) {
  res.set('Cache-Control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
}

/**
 * Serves text files of the built frontend Brotli- or gzip-compressed, compressing each file once per build and keeping
 * the result in memory. Anything else (images, missing files, clients without br/gzip) falls through to express.static.
 */
export function staticCompression(staticDir) {
  const root = resolve(staticDir);
  const cache = new Map();
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname); } catch { return next(); }
    // Match express.static's dotfile policy before the compressed path reads from disk.
    if (pathname.split(/[\\/]/).some(segment => segment.startsWith('.'))) return next();
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolve(root, `.${pathname}`);
    if (!file.startsWith(root + sep) || !compressible.test(file)) return next();
    const encoding = req.acceptsEncodings('br', 'gzip', 'identity');
    if (encoding !== 'br' && encoding !== 'gzip') { res.vary('Accept-Encoding'); return next(); }
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size < 1024) return next();
      const version = `${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}`;
      const key = `${encoding}:${file}`;
      let entry = cache.get(key);
      if (!entry || entry.version !== version) {
        const body = readFile(file).then(raw => encoding === 'br'
          ? brotli(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
          : gzipAsync(raw, { level: 9 }));
        entry = { version, body };
        cache.set(key, entry);
        body.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
      }
      const body = await entry.body;
      if (res.headersSent) return;
      res.vary('Accept-Encoding');
      res.type(extname(file));
      staticCacheHeaders(res, file);
      res.set({ 'Content-Encoding': encoding, 'Content-Length': String(body.length), ETag: `"${version}-${encoding}"`, 'Last-Modified': info.mtime.toUTCString() });
      if (req.fresh) return res.status(304).end();
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      next();
    }
  };
}

export function jsonCompression(req, res, next) {
  const originalJson = res.json;
  res.vary('Accept-Encoding');
  res.json = function json(value) {
    const raw = Buffer.from(JSON.stringify(value));
    if (raw.length < 1024 || req.method === 'HEAD' || [204, 304].includes(res.statusCode)
        || req.acceptsEncodings('gzip', 'identity') !== 'gzip' || res.get('Content-Encoding')) {
      return originalJson.call(this, value);
    }
    gzip(raw, { level: 4 }, (error, zipped) => {
      if (res.destroyed || res.writableEnded) return;
      if (error) { originalJson.call(res, value); return; }
      res.type('application/json').set('Content-Encoding', 'gzip').send(zipped);
    });
    return this;
  };
  next();
}

export function requestLimiter({ limit, windowMs = 60_000, clock = Date.now, key = (req) => req.ip }) {
  const buckets = new Map();
  let lastSweep = clock();
  return (req, res, next) => {
    const now = clock();
    if (now - lastSweep >= windowMs || buckets.size >= 10_000) {
      for (const [bucketKey, value] of buckets) if (value.expiresAt <= now) buckets.delete(bucketKey);
      lastSweep = now;
    }
    const bucketKey = key(req);
    let bucket = buckets.get(bucketKey);
    if (!bucket || bucket.expiresAt <= now) {
      if (buckets.size >= 10_000 && !bucket) {
        res.set('Retry-After', '60'); return next(new HttpError(429, 'RATE_LIMIT', '服务繁忙，请稍后重试'));
      }
      bucket = { count: 0, expiresAt: now + windowMs }; buckets.set(bucketKey, bucket);
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000))));
      return next(new HttpError(429, 'RATE_LIMIT', '请求过于频繁，请稍后重试'));
    }
    next();
  };
}
