import {CatalogueError, ERROR_CODES} from './errors.js';
import {
  assertNoSecretsInObject,
  hasControlOrCrlf,
  hasHtmlAngleBrackets,
} from './security.js';

export const DEFAULT_CONFIG = Object.freeze({
  appTitle: 'Meridian Catalogue Console',
  catalogSize: 5000,
  defaultPageSize: 25,
  allowedPageSizes: [25, 50, 100],
  maxSearchLength: 80,
  maxAllowedPrice: 10000,
  minAllowedPrice: 0,
  currencyCode: 'USD',
  locale: 'en-US',
  lowStockThreshold: 12,
  serverHost: '127.0.0.1',
  serverPort: 3000,
  categories: [
    'All',
    'Studio Audio',
    'Workspace Furniture',
    'Precision Hardware',
    'Task Lighting',
    'Optical Instruments',
    'Ceramics & Vessel',
    'Field Equipment',
    'Architectural Textile',
  ],
  sortOptions: [
    'sku-asc',
    'price-asc',
    'price-desc',
    'stock-desc',
    'rating-desc',
    'name-asc',
  ],
});

function assertSafeString(value, fieldName, maxLen = 120) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      `Configuration field "${fieldName}" must be a non-empty string.`,
      {field: fieldName, statusCode: 500},
    );
  }
  if (hasControlOrCrlf(value) || hasHtmlAngleBrackets(value)) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      `Configuration field "${fieldName}" contains prohibited characters.`,
      {field: fieldName, statusCode: 500},
    );
  }
  if (value.length > maxLen) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      `Configuration field "${fieldName}" exceeds ${maxLen} characters.`,
      {field: fieldName, statusCode: 500},
    );
  }
  return value.trim();
}

function assertBoundedInt(value, fieldName, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      `Configuration field "${fieldName}" must be an integer between ${min} and ${max}.`,
      {field: fieldName, statusCode: 500},
    );
  }
  return value;
}

/**
 * Validates externalized configuration object and enforces zero-secret policy.
 * @param {unknown} rawConfig
 */
export function validateConfig(rawConfig) {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      'External configuration must be a JSON object.',
      {statusCode: 500},
    );
  }

  const candidate = /** @type {Record<string, unknown>} */ (rawConfig);
  assertNoSecretsInObject(candidate, 'catalogue.config.json');

  const appTitle = assertSafeString(candidate.appTitle, 'appTitle', 80);
  const catalogSize = assertBoundedInt(candidate.catalogSize, 'catalogSize', 1, 100000);
  const maxSearchLength = assertBoundedInt(candidate.maxSearchLength, 'maxSearchLength', 8, 200);
  const minAllowedPrice = assertBoundedInt(candidate.minAllowedPrice ?? 0, 'minAllowedPrice', 0, 100000);
  const maxAllowedPrice = assertBoundedInt(candidate.maxAllowedPrice, 'maxAllowedPrice', minAllowedPrice + 1, 1000000);
  const lowStockThreshold = assertBoundedInt(candidate.lowStockThreshold ?? 12, 'lowStockThreshold', 1, 500);
  const serverHost = assertSafeString(candidate.serverHost ?? '127.0.0.1', 'serverHost', 64);
  const serverPort = assertBoundedInt(candidate.serverPort ?? 3000, 'serverPort', 1, 65535);
  const currencyCode = assertSafeString(candidate.currencyCode ?? 'USD', 'currencyCode', 8);
  const locale = assertSafeString(candidate.locale ?? 'en-US', 'locale', 16);

  if (!Array.isArray(candidate.allowedPageSizes) || candidate.allowedPageSizes.length === 0) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      'Configuration field "allowedPageSizes" must be a non-empty array.',
      {field: 'allowedPageSizes', statusCode: 500},
    );
  }
  const allowedPageSizes = candidate.allowedPageSizes.map((size, idx) =>
    assertBoundedInt(size, `allowedPageSizes[${idx}]`, 5, 250),
  );
  const defaultPageSize = assertBoundedInt(candidate.defaultPageSize, 'defaultPageSize', 5, 250);
  if (!allowedPageSizes.includes(defaultPageSize)) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      'Configuration field "defaultPageSize" must be included in "allowedPageSizes".',
      {field: 'defaultPageSize', statusCode: 500},
    );
  }

  if (!Array.isArray(candidate.categories) || candidate.categories.length < 2) {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      'Configuration field "categories" must include "All" and at least one product category.',
      {field: 'categories', statusCode: 500},
    );
  }
  const categories = candidate.categories.map((cat, idx) =>
    assertSafeString(cat, `categories[${idx}]`, 48),
  );
  if (categories[0] !== 'All') {
    throw new CatalogueError(
      ERROR_CODES.CONFIG_INVALID,
      'Configuration field "categories" must start with "All".',
      {field: 'categories', statusCode: 500},
    );
  }

  const sortOptions = Array.isArray(candidate.sortOptions) && candidate.sortOptions.length > 0
    ? candidate.sortOptions.map((opt, idx) => assertSafeString(opt, `sortOptions[${idx}]`, 32))
    : [...DEFAULT_CONFIG.sortOptions];

  return Object.freeze({
    appTitle,
    catalogSize,
    defaultPageSize,
    allowedPageSizes: Object.freeze(allowedPageSizes),
    maxSearchLength,
    minAllowedPrice,
    maxAllowedPrice,
    currencyCode,
    locale,
    lowStockThreshold,
    serverHost,
    serverPort,
    categories: Object.freeze(categories),
    sortOptions: Object.freeze(sortOptions),
  });
}

/**
 * Merges external environment variable overrides cleanly and verifies zero secrets.
 * @param {ReturnType<typeof validateConfig>} baseConfig
 * @param {Record<string, string | undefined>} env
 */
export function mergeEnvOverrides(baseConfig, env = {}) {
  const scopedEnv = {};
  for (const [key, val] of Object.entries(env)) {
    if (key.startsWith('CATALOG_') || key.startsWith('APP_') || /SECRET|TOKEN|PASSWORD|API_KEY/i.test(key)) {
      if (key.startsWith('CATALOG_') || key.startsWith('APP_')) {
        scopedEnv[key] = val;
      }
    }
  }
  assertNoSecretsInObject(scopedEnv, 'environment');

  const merged = {
    ...baseConfig,
    allowedPageSizes: [...baseConfig.allowedPageSizes],
    categories: [...baseConfig.categories],
    sortOptions: [...baseConfig.sortOptions],
  };

  if (env.APP_HOST) {
    merged.serverHost = env.APP_HOST;
  }
  if (env.APP_PORT) {
    merged.serverPort = Number(env.APP_PORT);
  }
  if (env.CATALOG_RECORD_COUNT) {
    merged.catalogSize = Number(env.CATALOG_RECORD_COUNT);
  }
  if (env.CATALOG_DEFAULT_PAGE_SIZE) {
    merged.defaultPageSize = Number(env.CATALOG_DEFAULT_PAGE_SIZE);
  }
  if (env.CATALOG_MAX_PRICE) {
    merged.maxAllowedPrice = Number(env.CATALOG_MAX_PRICE);
  }
  if (env.CATALOG_MAX_SEARCH_LENGTH) {
    merged.maxSearchLength = Number(env.CATALOG_MAX_SEARCH_LENGTH);
  }
  if (env.CATALOG_CURRENCY_CODE) {
    merged.currencyCode = env.CATALOG_CURRENCY_CODE;
  }

  return validateConfig(merged);
}

/**
 * Loads external configuration in browser runtime with structured error reporting.
 * @param {typeof fetch} [fetchFn]
 */
export async function loadBrowserConfig(fetchFn = globalThis.fetch) {
  if (typeof fetchFn !== 'function') {
    return {
      config: validateConfig(DEFAULT_CONFIG),
      source: 'built-in-default',
      error: null,
    };
  }
  try {
    const response = await fetchFn('/config/catalogue.config.json', {
      method: 'GET',
      headers: {Accept: 'application/json'},
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new CatalogueError(
        ERROR_CODES.CONFIG_LOAD_FAILED,
        `Unable to load external config (HTTP ${response.status}).`,
        {statusCode: response.status},
      );
    }
    const raw = await response.json();
    const validated = validateConfig(raw);
    return {
      config: validated,
      source: '/config/catalogue.config.json',
      error: null,
    };
  } catch (err) {
    const wrapped =
      err instanceof CatalogueError
        ? err
        : new CatalogueError(
            ERROR_CODES.CONFIG_LOAD_FAILED,
            'External configuration failed validation; using verified safe defaults.',
            {statusCode: 500},
          );
    return {
      config: validateConfig(DEFAULT_CONFIG),
      source: 'verified-fallback',
      error: wrapped,
    };
  }
}
