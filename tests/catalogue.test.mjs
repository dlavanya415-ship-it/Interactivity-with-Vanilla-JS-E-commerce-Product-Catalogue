import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createCatalogueServer, loadServerConfig, SECURITY_HEADERS} from '../server.mjs';
import {generateCatalogue, queryCatalogue, runPerformanceBenchmark} from '../src/catalog.js';
import {mergeEnvOverrides, validateConfig} from '../src/config.js';
import {CatalogueError, ERROR_CODES} from '../src/errors.js';
import {
  assertNoSecretsInObject,
  sanitizeCsvCell,
  sanitizeSearchInput,
  validateMaxPrice,
  validatePageNumber,
  validateSearchQuery,
} from '../src/security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const rawConfig = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'config/catalogue.config.json'), 'utf8'),
);
const config = validateConfig(rawConfig);

test('5,000-record catalogue generation is deterministic, complete, and fast', () => {
  const first = generateCatalogue(5000, config);
  const second = generateCatalogue(5000, config);

  assert.equal(first.records.length, 5000);
  assert.equal(first.records[0].sku, 'MRD-00001');
  assert.equal(first.records[4999].sku, 'MRD-05000');
  assert.deepEqual(first.records[120], second.records[120]);
  assert.ok(first.generationMs < 500, `Expected generation < 500ms, got ${first.generationMs}ms`);
});

test('5,000-record real-time filter, KPI aggregation, sorting, and pagination benchmark', () => {
  const bench = runPerformanceBenchmark(config, 30);
  assert.equal(bench.recordCount, 5000);
  assert.ok(bench.avgFilterKpiMs < 100, `Expected avgFilterKpiMs < 100ms, got ${bench.avgFilterKpiMs}ms`);

  const {records} = generateCatalogue(5000, config);
  const res = queryCatalogue(
    records,
    {
      search: 'brass',
      category: 'All',
      stockFilter: 'in-stock',
      maxPrice: 1200,
      sortBy: 'price-desc',
      pageSize: 25,
      page: 1,
    },
    config,
  );

  assert.ok(res.matchedCount > 0);
  assert.ok(res.items.length <= 25);
  assert.equal(res.kpis.outOfStockCount, 0);
  for (let i = 1; i < res.items.length; i++) {
    assert.ok(res.items[i - 1].price >= res.items[i].price);
    assert.ok(res.items[i].price <= 1200);
    assert.ok(res.items[i].inStock);
  }
});

test('KPI totals match exact manual aggregation over filtered slice', () => {
  const {records} = generateCatalogue(5000, config);
  const res = queryCatalogue(
    records,
    {category: 'Studio Audio', stockFilter: 'all', pageSize: 50, page: 1},
    config,
  );

  const manual = records.filter((r) => r.category === 'Studio Audio');
  const manualStock = manual.filter((r) => r.inStock).length;
  const manualUnits = manual.reduce((acc, r) => acc + r.stock, 0);

  assert.equal(res.kpis.matchingProducts, manual.length);
  assert.equal(res.kpis.inStockCount, manualStock);
  assert.equal(res.kpis.totalStockUnits, manualUnits);
});

test('Edge cases: rejects CRLF, null bytes, control chars, and HTML angle brackets', () => {
  assert.throws(
    () => validateSearchQuery('chair\r\nSet-Cookie: a=b', 80),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONTROL_CHAR_DETECTED,
  );
  assert.throws(
    () => validateSearchQuery('lamp\x00test', 80),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONTROL_CHAR_DETECTED,
  );
  assert.throws(
    () => validateSearchQuery('<script>alert(1)</script>', 80),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.HTML_INJECTION_DETECTED,
  );
  assert.throws(
    () => validateSearchQuery('mic > amp', 80),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.HTML_INJECTION_DETECTED,
  );
  // sanitizeSearchInput strips CRLF cleanly but still blocks HTML angle brackets
  assert.equal(sanitizeSearchInput('brass\r\nlamp', 80), 'brasslamp');
  assert.throws(
    () => sanitizeSearchInput('brass\r\n<svg>', 80),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.HTML_INJECTION_DETECTED,
  );
});

test('Edge cases: rejects oversized queries, invalid price/category/sort/page bounds', () => {
  const {records} = generateCatalogue(5000, config);

  // Oversized search query
  assert.throws(
    () => queryCatalogue(records, {search: 'a'.repeat(81)}, config),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );

  // Invalid prices
  assert.throws(
    () => validateMaxPrice(-5, 0, 10000),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );
  assert.throws(
    () => validateMaxPrice(10001, 0, 10000),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );
  assert.throws(
    () => validateMaxPrice('not-a-number', 0, 10000),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.VALIDATION_ERROR,
  );
  assert.throws(
    () => validateMaxPrice('<100>', 0, 10000),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.HTML_INJECTION_DETECTED,
  );

  // Invalid allowlist values
  assert.throws(
    () => queryCatalogue(records, {category: 'UnauthorizedCategory'}, config),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.INVALID_ALLOWLIST_VALUE,
  );
  assert.throws(
    () => queryCatalogue(records, {sortBy: 'eval-hack'}, config),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.INVALID_ALLOWLIST_VALUE,
  );
  assert.throws(
    () => queryCatalogue(records, {pageSize: 999}, config),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.INVALID_ALLOWLIST_VALUE,
  );

  // Invalid page bounds
  assert.throws(
    () => validatePageNumber(0, 10),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );
  assert.throws(
    () => validatePageNumber(1.5, 10),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );
  assert.throws(
    () => queryCatalogue(records, {page: 9999}, config, {strictPageBounds: true}),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.BOUND_EXCEEDED,
  );
});

test('CSV export neutralizes formula injection prefixes', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(sanitizeCsvCell('-2+3'), '"\'-2+3"');
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  assert.equal(sanitizeCsvCell('Normal\r\nText'), '"NormalText"');
});

test('External config validation rejects secrets and malformed bounds', () => {
  assert.throws(
    () => validateConfig({...rawConfig, apiKey: 'demo-key-123'}),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONFIG_SECRET_DETECTED,
  );
  assert.throws(
    () => assertNoSecretsInObject({CATALOG_LABEL: 'sk-abcdefghijklmnopqrstuvwxyz1234'}, 'env'),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONFIG_SECRET_DETECTED,
  );
  assert.throws(
    () => validateConfig({...rawConfig, catalogSize: 0}),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONFIG_INVALID,
  );
  assert.throws(
    () => validateConfig({...rawConfig, categories: ['Audio']}),
    (err) => err instanceof CatalogueError && err.code === ERROR_CODES.CONFIG_INVALID,
  );

  const overridden = mergeEnvOverrides(config, {
    APP_HOST: '127.0.0.1',
    APP_PORT: '4040',
    CATALOG_RECORD_COUNT: '5000',
  });
  assert.equal(overridden.serverPort, 4040);
  assert.equal(overridden.serverHost, '127.0.0.1');
});

test('Static invariants: zero runtime dependencies and zero innerHTML usage in src/', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0);

  const srcFiles = fs.readdirSync(path.join(rootDir, 'src')).filter((f) => f.endsWith('.js'));
  for (const file of srcFiles) {
    const content = fs.readFileSync(path.join(rootDir, 'src', file), 'utf8');
    assert.equal(/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write/.test(content), false, `Unsafe DOM API in ${file}`);
  }
});

test('HTTP server enforces security headers, config endpoint, method allowlist, and traversal defense', async () => {
  const serverConfig = loadServerConfig({}, rootDir);
  const {server} = createCatalogueServer({rootDir, config: serverConfig});

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('content-security-policy'), SECURITY_HEADERS['Content-Security-Policy']);

    const cfgRes = await fetch(`${baseUrl}/config/catalogue.config.json`);
    assert.equal(cfgRes.status, 200);
    const cfgBody = await cfgRes.json();
    assert.equal(cfgBody.catalogSize, 5000);

    const postRes = await fetch(`${baseUrl}/healthz`, {method: 'POST'});
    assert.equal(postRes.status, 405);

    const pkgRes = await fetch(`${baseUrl}/package.json`);
    assert.equal(pkgRes.status, 403);

    const rawStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        {host: '127.0.0.1', port: address.port, path: '/%2e%2e/package.json', method: 'GET'},
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(rawStatus, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
