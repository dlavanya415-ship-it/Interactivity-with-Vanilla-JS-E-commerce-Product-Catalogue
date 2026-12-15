import {CatalogueError, ERROR_CODES} from './errors.js';

// Matches ASCII control characters (0x00-0x1F, including CR/LF/TAB) and DEL (0x7F)
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const CONTROL_CHAR_GLOBAL_REGEX = /[\u0000-\u001F\u007F]/g;
const ANGLE_BRACKET_REGEX = /[<>]/;

const SECRET_KEY_REGEX =
  /(api[_-]?key|secret|token|password|passwd|private[_-]?key|credential|auth[_-]?header|bearer|client[_-]?secret|signing[_-]?key|access[_-]?key)/i;

const SECRET_VALUE_PATTERNS = [
  /^AIza[0-9A-Za-z_-]{20,}$/,
  /^sk-[A-Za-z0-9_-]{16,}$/,
  /^gh[pousr]_[A-Za-z0-9]{20,}$/,
  /^xox[baprs]-[A-Za-z0-9-]{10,}$/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/,
];

export function hasControlOrCrlf(value) {
  return typeof value === 'string' && CONTROL_CHAR_REGEX.test(value);
}

export function hasHtmlAngleBrackets(value) {
  return typeof value === 'string' && ANGLE_BRACKET_REGEX.test(value);
}

export function stripControlAndCrlf(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(CONTROL_CHAR_GLOBAL_REGEX, '');
}

/**
 * Validates that a configuration or environment object contains zero secret-like keys or credential values.
 * @param {Record<string, unknown>} obj
 * @param {string} sourceLabel
 */
export function assertNoSecretsInObject(obj, sourceLabel = 'config') {
  if (!obj || typeof obj !== 'object') {
    return;
  }

  for (const [key, value] of Object.entries(obj)) {
    if (SECRET_KEY_REGEX.test(key)) {
      throw new CatalogueError(
        ERROR_CODES.CONFIG_SECRET_DETECTED,
        `Rejected secret-like configuration key "${key}" in ${sourceLabel}.`,
        {field: key, statusCode: 500},
      );
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      for (const pattern of SECRET_VALUE_PATTERNS) {
        if (pattern.test(trimmed)) {
          throw new CatalogueError(
            ERROR_CODES.CONFIG_SECRET_DETECTED,
            `Rejected secret-like value for key "${key}" in ${sourceLabel}.`,
            {field: key, statusCode: 500},
          );
        }
      }
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') {
          for (const pattern of SECRET_VALUE_PATTERNS) {
            if (pattern.test(item.trim())) {
              throw new CatalogueError(
                ERROR_CODES.CONFIG_SECRET_DETECTED,
                `Rejected secret-like array value in "${key}" from ${sourceLabel}.`,
                {field: key, statusCode: 500},
              );
            }
          }
        }
      }
    } else if (value && typeof value === 'object') {
      assertNoSecretsInObject(/** @type {Record<string, unknown>} */ (value), `${sourceLabel}.${key}`);
    }
  }
}

/**
 * Strictly validates a search query string:
 * - rejects non-strings
 * - rejects CRLF and ASCII control characters
 * - rejects HTML angle brackets (< or >)
 * - enforces bounded character length
 * @param {unknown} rawValue
 * @param {number} maxLength
 * @returns {string}
 */
export function validateSearchQuery(rawValue, maxLength = 80) {
  if (rawValue === undefined || rawValue === null) {
    return '';
  }
  if (typeof rawValue !== 'string') {
    throw new CatalogueError(
      ERROR_CODES.VALIDATION_ERROR,
      'Search query must be a text string.',
      {field: 'search'},
    );
  }
  if (hasControlOrCrlf(rawValue)) {
    throw new CatalogueError(
      ERROR_CODES.CONTROL_CHAR_DETECTED,
      'Search query cannot contain control, carriage return, or newline characters.',
      {field: 'search'},
    );
  }
  if (hasHtmlAngleBrackets(rawValue)) {
    throw new CatalogueError(
      ERROR_CODES.HTML_INJECTION_DETECTED,
      'Search query cannot contain HTML angle brackets (< or >).',
      {field: 'search'},
    );
  }
  const normalized = rawValue.trim();
  if (normalized.length > maxLength) {
    throw new CatalogueError(
      ERROR_CODES.BOUND_EXCEEDED,
      `Search query exceeds maximum length of ${maxLength} characters.`,
      {field: 'search', details: {maxLength, actualLength: normalized.length}},
    );
  }
  return normalized;
}

/**
 * Sanitizes untrusted search input safely by stripping CRLF/control chars,
 * while still throwing if HTML angle brackets or oversized length remain.
 * @param {unknown} rawValue
 * @param {number} maxLength
 * @returns {string}
 */
export function sanitizeSearchInput(rawValue, maxLength = 80) {
  const stripped = stripControlAndCrlf(typeof rawValue === 'string' ? rawValue : '');
  return validateSearchQuery(stripped, maxLength);
}

/**
 * Validates numeric max price input within configured inclusive bounds.
 * @param {unknown} rawValue
 * @param {number} minPrice
 * @param {number} maxPrice
 * @returns {number | null}
 */
export function validateMaxPrice(rawValue, minPrice = 0, maxPrice = 10000) {
  if (rawValue === '' || rawValue === null || rawValue === undefined) {
    return null;
  }
  if (typeof rawValue === 'string') {
    if (hasControlOrCrlf(rawValue)) {
      throw new CatalogueError(
        ERROR_CODES.CONTROL_CHAR_DETECTED,
        'Maximum price contains invalid control characters.',
        {field: 'maxPrice'},
      );
    }
    if (hasHtmlAngleBrackets(rawValue)) {
      throw new CatalogueError(
        ERROR_CODES.HTML_INJECTION_DETECTED,
        'Maximum price cannot contain HTML angle brackets.',
        {field: 'maxPrice'},
      );
    }
  }
  const parsed = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(parsed)) {
    throw new CatalogueError(
      ERROR_CODES.VALIDATION_ERROR,
      'Maximum price must be a finite numeric value.',
      {field: 'maxPrice'},
    );
  }
  if (parsed < minPrice || parsed > maxPrice) {
    throw new CatalogueError(
      ERROR_CODES.BOUND_EXCEEDED,
      `Maximum price must be between ${minPrice} and ${maxPrice}.`,
      {field: 'maxPrice', details: {minPrice, maxPrice, received: parsed}},
    );
  }
  return Math.round(parsed * 100) / 100;
}

/**
 * Validates a value against a strict allowlist.
 * @template T
 * @param {T} rawValue
 * @param {readonly T[]} allowedValues
 * @param {string} fieldName
 * @returns {T}
 */
export function validateAllowlistValue(rawValue, allowedValues, fieldName) {
  if (typeof rawValue === 'string') {
    if (hasControlOrCrlf(rawValue)) {
      throw new CatalogueError(
        ERROR_CODES.CONTROL_CHAR_DETECTED,
        `${fieldName} contains disallowed control characters.`,
        {field: fieldName},
      );
    }
    if (hasHtmlAngleBrackets(rawValue)) {
      throw new CatalogueError(
        ERROR_CODES.HTML_INJECTION_DETECTED,
        `${fieldName} contains disallowed HTML angle brackets.`,
        {field: fieldName},
      );
    }
  }
  if (!allowedValues.includes(rawValue)) {
    throw new CatalogueError(
      ERROR_CODES.INVALID_ALLOWLIST_VALUE,
      `Invalid value for ${fieldName}.`,
      {field: fieldName, details: {allowedValues}},
    );
  }
  return rawValue;
}

/**
 * Validates page number bounds (1..maxPage).
 * @param {unknown} rawPage
 * @param {number} maxPage
 * @returns {number}
 */
export function validatePageNumber(rawPage, maxPage = 1) {
  const safeMax = Math.max(1, maxPage);
  const parsed = typeof rawPage === 'number' ? rawPage : Number(rawPage);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > safeMax) {
    throw new CatalogueError(
      ERROR_CODES.BOUND_EXCEEDED,
      `Page must be an integer between 1 and ${safeMax}.`,
      {field: 'page', details: {min: 1, max: safeMax, received: rawPage}},
    );
  }
  return parsed;
}

/**
 * Neutralizes CSV formula injection (=, +, -, @, TAB, CR) before quoting.
 * @param {unknown} rawValue
 * @returns {string}
 */
export function sanitizeCsvCell(rawValue) {
  const str = stripControlAndCrlf(String(rawValue ?? ''));
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

/**
 * Safe DOM element creation using textContent only (zero innerHTML usage).
 * Rejects inline event attributes (on*) and unsafe attribute names.
 * @param {string} tag
 * @param {{
 *   className?: string,
 *   text?: string,
 *   attrs?: Record<string, string | number | boolean>
 * }} [options]
 * @returns {HTMLElement}
 */
export function createSafeElement(tag, options = {}) {
  const el = document.createElement(tag);
  if (options.className) {
    el.className = options.className;
  }
  if (options.text !== undefined && options.text !== null) {
    el.textContent = String(options.text);
  }
  if (options.attrs) {
    for (const [attrName, attrValue] of Object.entries(options.attrs)) {
      if (attrValue === false || attrValue === null || attrValue === undefined) {
        continue;
      }
      if (/^on/i.test(attrName)) {
        throw new CatalogueError(
          ERROR_CODES.VALIDATION_ERROR,
          `Inline event attribute "${attrName}" is prohibited.`,
          {field: attrName},
        );
      }
      el.setAttribute(attrName, attrValue === true ? '' : String(attrValue));
    }
  }
  return el;
}

/**
 * Safely clears all child nodes without innerHTML = ''.
 * @param {Element} node
 */
export function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}
