# Meridian Catalogue Console

A zero-dependency, pure Vanilla JavaScript (ES Modules) e-commerce product catalogue dashboard engineered for 5,000 product records with real-time filtering, single-pass KPI aggregation, strict input/config security validation, measured execution timing instrumentation, and one-command execution.

---

## One-Command Execution & Verification

| Task | Command | Notes |
| :--- | :--- | :--- |
| **Run full test suite** | `npm test` | Executes 9 unit, security, edge-case, config, and HTTP server tests via `node:test`. |
| **Launch via Docker** | `docker compose up --build` | Builds the non-root Alpine container and binds strictly to `http://127.0.0.1:3000`. |
| **Build & start locally** | `npm run build && npm start` | Builds `dist/` and starts the zero-dependency `server.mjs` on `127.0.0.1:3000`. |
| **Run 5,000-record benchmark** | `npm run benchmark` | Measures 5,000-record generation, 50 multi-filter/KPI/sort passes, and row formatting. |
| **Run security & lint checks** | `npm run security:check && npm run lint` | Verifies zero secrets, zero runtime deps, safe DOM APIs, least-privilege configs, and syntax/types. |

---

## Measured Execution Times

Measured on `Node.js v22.24.0` (`linux/x64`) across `5,000` generated SKU records (`config/catalogue.config.json`):

| Metric | Measured Result | Scope & Notes |
| :--- | :--- | :--- |
| **5,000-record generation** | **35.258 ms** | Deterministic Mulberry32 PRNG + precomputed `searchBlob` (`generateCatalogue`). |
| **Filter + KPI + Sort + Page (avg)** | **1.300 ms** | Mean across 50 multi-scenario query iterations (`queryCatalogue`). |
| **Filter + KPI + Sort + Page (min / p95 / max)** | **0.060 ms / 4.231 ms / 20.417 ms** | Cold JIT first pass accounts for max; steady-state passes execute under 5 ms. |
| **25-row page payload formatting** | **0.372 ms** | Row preparation prior to single `DocumentFragment` DOM commit. |
| **Full automated test suite (`npm test`)** | **682.27 ms** | All 9 normal, edge-case, security, config, and HTTP server tests passing. |

In the browser dashboard, `performance.now()` continuously measures and displays:
1. Initial 5,000-record dataset generation time (`ms`)
2. Live single-pass filter + KPI aggregation + sort time (`ms`)
3. Single-reflow `DocumentFragment` DOM update time (`ms`)
4. On-demand 30-pass interactive benchmark (`Run Benchmark` / `Run 30-Pass Suite`)

---

## Architecture & Design Notes

- **Zero Third-Party Runtime Dependencies**: `package.json` declares `"dependencies": {}`. Both the browser UI (`src/main.js`, `src/dashboard.js`, `src/catalog.js`, `src/security.js`, `src/config.js`, `src/errors.js`) and the production HTTP server (`server.mjs`) rely exclusively on standard Web APIs and built-in Node.js modules (`node:http`, `node:fs`, `node:path`, `node:test`).
- **Single-Pass Filter & KPI Pipeline**: `queryCatalogue()` evaluates category, stock state (`all` / `in-stock` / `low-stock` / `out-of-stock`), maximum price, and case-insensitive substring search against a precomputed `searchBlob` in one linear pass over the 5,000 records while simultaneously accumulating matching count, in-stock count, low-stock count, total stock units, price sum, total inventory valuation, and rating sum. Sorting only runs on the matched subset (and skips sorting entirely when `sku-asc` default order is active).
- **Batched DOM Updates**: `CatalogueDashboard.renderDataViews()` clears the `<tbody>` via `removeChild` loops (`clearNode`) and inserts all visible page rows through a single `DocumentFragment`, avoiding layout thrashing while supporting immediate feedback on every keystroke and slider tick.
- **Externalized Settings Outside Source Code**: Runtime limits, categories, page sizes, currency/locale, and server host/port live in `config/catalogue.config.json` and `.env.example`. Both browser (`loadBrowserConfig`) and server (`loadServerConfig` + `mergeEnvOverrides`) validate the configuration through `validateConfig()` before use.
- **Structured Error Handling**: All validation, config, secret-detection, and path-traversal failures raise `CatalogueError` (`src/errors.js`) with typed `ERROR_CODES`, HTTP status codes, field identifiers, and `toSafeJSON()` serialization that omits stack traces and filesystem paths.

---

## Security Notes

1. **Zero Hardcoded Secrets & Config Rejection**:
   - No API keys, tokens, passwords, or credentials exist anywhere in source files, `config/catalogue.config.json`, or `.env.example`.
   - `assertNoSecretsInObject()` recursively inspects external configuration objects and scoped environment overrides, throwing `CONFIG_SECRET_DETECTED` if any key matches secret-like names (`apiKey`, `secret`, `token`, `password`, `privateKey`, etc.) or any value matches common credential formats (`AIza...`, `sk-...`, `ghp_...`, `xox...`, PEM private keys, JWTs).
   - `npm run security:check` enforces these checks statically on every CI run.
2. **Strict Input Sanitization & Safe DOM**:
   - `validateSearchQuery()`, `validateMaxPrice()`, `validateAllowlistValue()`, and `validatePageNumber()` reject ASCII control characters (`0x00–0x1F`, `0x7F`, including `\r` and `\n` CRLF), reject HTML angle brackets (`<` and `>`), enforce strict string length and numeric min/max bounds, and verify category/sort/page-size values against frozen allowlists.
   - `createSafeElement()` and `clearNode()` construct every DOM node via `document.createElement` and `textContent` only—never `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, or inline `on*` attributes.
   - `sanitizeCsvCell()` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) when exporting filtered results to CSV.
3. **Least-Privilege Runtime, Container, and CI**:
   - **Loopback Binding**: `server.mjs` binds to `127.0.0.1` by default, restricts HTTP methods to `GET` and `HEAD`, blocks path traversal (`..`, `%2e`, `\`, `\0`), restricts static serving to public frontend assets, and emits strict security headers (`Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; ... frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`).
   - **Hardened Container**: `Dockerfile` runs as non-root `USER node` on `node:22-alpine`. `docker-compose.yml` publishes `127.0.0.1:3000:3000` (loopback-only on the host), mounts the root filesystem `read_only: true`, drops all Linux capabilities (`cap_drop: [ALL]`), enforces `no-new-privileges:true`, and caps PIDs (`64`) and memory (`256m`).
   - **Minimal CI Permissions**: `.github/workflows/ci.yml` runs on every `push` and `pull_request` with `permissions: contents: read`.

---

## Short Report: Trade-Offs, Limits, and Next Improvements

### Trade-Offs
- **Client-Side In-Memory Dataset vs. Backend Query API**: Generating and indexing 5,000 products in browser memory eliminates network round-trips (~1.3 ms filter/KPI latency) and removes database infrastructure overhead. The trade-off is that initial dataset memory (~2–3 MB including `searchBlob`) resides in the client tab and reflects deterministic/static inventory rather than multi-user transactional writes.
- **Substring Scan (`searchBlob.includes`) vs. Inverted Index**: At 5,000 records, a single linear pass with precomputed lowercased strings completes in ~1.3 ms with zero index-build or memory overhead. An inverted trigram index would speed up 100k+ record lookups but would add complexity and memory footprint unnecessary at 5,000 SKUs.
- **Strict `default-src 'self'` CSP vs. External Web Font CDNs**: Keeping styles, scripts, and config strictly same-origin avoids external font CDN trust exceptions (`fonts.googleapis.com`), ensuring air-gapped container compatibility at the cost of relying on local/system sans and monospace font stacks.
- **Zero `innerHTML` `createElement` Assembly vs. Template Strings**: Constructing cells exclusively via `document.createElement` + `textContent` is slightly more verbose than HTML string interpolation, but it eliminates DOM XSS vectors by construction and pairs cleanly with `DocumentFragment` batching.

### Current Limits
- **Dataset Scale Ceiling**: Linear scanning (`O(N)`) and in-memory sorting (`O(M log M)`) remain interactive (<16 ms frame budget) up to roughly `25,000–40,000` records on desktop hardware. Above `100,000` records, synchronous filtering on the main thread would begin dropping frames.
- **Single-Tab Ephemeral State**: Filter state and product records are not persisted across reloads or synchronized across multiple warehouse operators.
- **Substring-Only Search**: Queries match contiguous substrings rather than fuzzy/typo-tolerant matching or tokenized boolean expressions.

### Next Improvements
1. **Web Worker Offloading**: Move `generateCatalogue()` and `queryCatalogue()` into a dedicated Web Worker using structured cloning or `Transferable` buffers so even 100,000+ record datasets never block UI input frames.
2. **Tokenized Multi-Term & Prefix Indexing**: Split search queries on whitespace to support multi-attribute matching (e.g., `"oak chair portland"`) and build a lightweight category/price bucket index for sub-millisecond narrowing at larger scales.
3. **URL Query-Parameter State Sync**: Synchronize validated filter state with `URLSearchParams` (re-validating every URL parameter through `validateFilterParams()` on load) so filtered views are bookmarkable without weakening sanitization.
4. **Virtual Scrolling Option**: Add optional row virtualization alongside pagination for operators who want continuous scrolling across large matched slices without increasing DOM node count.
