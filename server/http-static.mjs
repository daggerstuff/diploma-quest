import fs from 'node:fs';
import zlib from 'node:zlib';

// Static files live at stable URLs, so a validator is enough to keep the service worker's
// refresh honest: an unchanged file answers 304 with no body, while a release still reaches
// the browser on the next load instead of waiting out a max-age.
export function staticTag(stat) {
  return `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
}

export function matchesTag(req, tag) {
  const raw = req.headers['if-none-match'];
  return !!raw && raw.split(',').some((part) => {
    const value = part.trim();
    return value === '*' || value === tag;
  });
}

function notFound() {
  return Object.assign(new Error('Not found'), { status: 404 });
}

// Behind Caddy (DQ_TRUST_PROXY=1) the proxy already negotiates zstd/gzip, so this fallback
// stays off and the proxy keeps the CPU. A direct/local server still compresses text, with
// the compressed copy cached per file version because the shell is served repeatedly.
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|manifest\+json)|image\/svg\+xml)/;
const gzipCache = new Map();

function acceptsGzip(req) {
  return /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
}

function gzipBody(file, stat) {
  const key = `${file}:${stat.size}:${stat.mtimeMs}`;
  let body = gzipCache.get(key);
  if (!body) {
    body = zlib.gzipSync(fs.readFileSync(file));
    gzipCache.set(key, body);
    if (gzipCache.size > 32) gzipCache.delete(gzipCache.keys().next().value);
  }
  return body;
}

export function serveFile(req, res, file, type, { cache = 'no-cache', headers = {} } = {}) {
  let stat;
  try { stat = fs.statSync(file); } catch { throw notFound(); }
  if (!stat.isFile()) throw notFound();
  const tag = staticTag(stat);
  const compressible = COMPRESSIBLE.test(type);
  const base = {
    ...headers,
    'Content-Type': type,
    ETag: tag,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(compressible ? { Vary: 'Accept-Encoding' } : {})
  };
  if (matchesTag(req, tag)) {
    res.writeHead(304, base);
    return res.end();
  }
  const gzip = compressible && stat.size >= 1024 && process.env.DQ_TRUST_PROXY !== '1' && acceptsGzip(req);
  if (gzip) {
    const body = gzipBody(file, stat);
    res.writeHead(200, { ...base, 'Content-Encoding': 'gzip', 'Content-Length': String(body.length) });
    return res.end(body);
  }
  res.writeHead(200, { ...base, 'Content-Length': String(stat.size) });
  return fs.createReadStream(file).pipe(res);
}
