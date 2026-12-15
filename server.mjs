import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {mergeEnvOverrides, validateConfig} from './src/config.js';
import {CatalogueError, ERROR_CODES} from './src/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
});

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
});

export function loadServerConfig(env = process.env, rootDir = __dirname) {
  const rawConfigPath = env.CATALOG_CONFIG_PATH ?? './config/catalogue.config.json';
  const resolvedConfigPath = path.resolve(rootDir, rawConfigPath);
  const allowedBase = path.resolve(rootDir, 'config');
  if (
    resolvedConfigPath !== allowedBase &&
    !resolvedConfigPath.startsWith(allowedBase + path.sep)
  ) {
    throw new CatalogueError(
      ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
      'Configuration path must remain inside the config directory.',
      {field: 'CATALOG_CONFIG_PATH', statusCode: 500},
    );
  }
  const rawJson = JSON.parse(fs.readFileSync(resolvedConfigPath, 'utf8'));
  const baseConfig = validateConfig(rawJson);
  return mergeEnvOverrides(baseConfig, env);
}

function applySecurityHeaders(res, extraHeaders = {}) {
  for (const [key, val] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(key, val);
  }
  for (const [key, val] of Object.entries(extraHeaders)) {
    res.setHeader(key, val);
  }
}

function sendJsonError(res, err) {
  const catErr =
    err instanceof CatalogueError
      ? err
      : new CatalogueError(ERROR_CODES.VALIDATION_ERROR, 'Request could not be processed.', {
          statusCode: 500,
        });
  applySecurityHeaders(res, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.statusCode = catErr.statusCode;
  res.end(JSON.stringify(catErr.toSafeJSON()));
}

/**
 * Resolves a request pathname safely inside `serveRoot`, blocking directory traversal
 * and restricting served files strictly to public frontend assets.
 * @param {string} rawUrlPath
 * @param {string} serveRoot
 */
export function resolveSafeStaticPath(rawUrlPath, serveRoot) {
  if (rawUrlPath.includes('\0') || /\\|%2e/i.test(rawUrlPath)) {
    throw new CatalogueError(
      ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
      'Prohibited path sequence detected.',
      {statusCode: 403},
    );
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawUrlPath);
  } catch {
    throw new CatalogueError(
      ERROR_CODES.VALIDATION_ERROR,
      'Malformed URL encoding.',
      {statusCode: 400},
    );
  }

  if (decoded.split('/').some((segment) => segment === '..' || segment.startsWith('.'))) {
    throw new CatalogueError(
      ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
      'Path traversal and hidden files are forbidden.',
      {statusCode: 403},
    );
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const isAllowedPublicFile =
    relativePath === 'index.html' ||
    relativePath.startsWith('assets/') ||
    relativePath.startsWith('src/') ||
    relativePath === 'favicon.ico';

  if (!isAllowedPublicFile) {
    throw new CatalogueError(
      ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
      'Access to non-public server paths is forbidden.',
      {statusCode: 403},
    );
  }

  const resolvedRoot = path.resolve(serveRoot);
  const candidate = path.resolve(resolvedRoot, relativePath);

  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    throw new CatalogueError(
      ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
      'Path traversal outside static root is forbidden.',
      {statusCode: 403},
    );
  }
  return candidate;
}

export function createCatalogueServer(options = {}) {
  const rootDir = options.rootDir ?? __dirname;
  const config = options.config ?? loadServerConfig(options.env ?? process.env, rootDir);
  const distDir = path.resolve(rootDir, 'dist');
  const serveRoot = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : rootDir;

  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        applySecurityHeaders(res, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.statusCode = 405;
        res.end(JSON.stringify({error: {code: 'METHOD_NOT_ALLOWED', message: 'Only GET and HEAD are permitted.'}}));
        return;
      }

      const rawReqUrl = req.url ?? '/';
      if (/\\|%2e|\.\./i.test(rawReqUrl)) {
        throw new CatalogueError(
          ERROR_CODES.PATH_TRAVERSAL_BLOCKED,
          'Path traversal sequence is forbidden.',
          {statusCode: 403},
        );
      }

      const urlObj = new URL(rawReqUrl, 'http://127.0.0.1');
      const pathname = urlObj.pathname;

      if (pathname === '/healthz') {
        applySecurityHeaders(res, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.statusCode = 200;
        res.end(JSON.stringify({status: 'ok', catalogSize: config.catalogSize}));
        return;
      }

      if (pathname === '/config/catalogue.config.json') {
        applySecurityHeaders(res, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.statusCode = 200;
        res.end(JSON.stringify(config));
        return;
      }

      const targetPath = resolveSafeStaticPath(pathname, serveRoot);
      if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
        applySecurityHeaders(res, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.statusCode = 404;
        res.end(JSON.stringify({error: {code: 'NOT_FOUND', message: 'Requested resource not found.'}}));
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      const cacheControl = ext === '.html' ? 'no-store' : 'public, max-age=300';

      applySecurityHeaders(res, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      });
      res.statusCode = 200;
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(targetPath).pipe(res);
    } catch (err) {
      sendJsonError(res, err);
    }
  });

  return {server, config, serveRoot};
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  try {
    const {server, config} = createCatalogueServer();
    server.listen(config.serverPort, config.serverHost, () => {
      console.log(
        `Meridian Catalogue Console listening on http://${config.serverHost}:${config.serverPort} (catalogSize=${config.catalogSize})`,
      );
    });
  } catch (err) {
    const safeMsg = err instanceof CatalogueError ? `${err.code}: ${err.message}` : 'Server startup failed.';
    console.error(safeMsg);
    process.exit(1);
  }
}
