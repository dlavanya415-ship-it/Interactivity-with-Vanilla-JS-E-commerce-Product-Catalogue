import {
  generateCatalogue,
  queryCatalogue,
  runPerformanceBenchmark,
} from './catalog.js';
import {CatalogueError} from './errors.js';
import {
  clearNode,
  createSafeElement,
  sanitizeCsvCell,
} from './security.js';

const SORT_LABELS = Object.freeze({
  'sku-asc': 'SKU (Ascending)',
  'price-asc': 'Price: Low to High',
  'price-desc': 'Price: High to Low',
  'stock-desc': 'Stock: High to Low',
  'rating-desc': 'Rating: High to Low',
  'name-asc': 'Name: A–Z',
});

const STOCK_FILTER_OPTIONS = Object.freeze([
  {value: 'all', label: 'All Stock'},
  {value: 'in-stock', label: 'In Stock'},
  {value: 'low-stock', label: 'Low Stock'},
  {value: 'out-of-stock', label: 'Out of Stock'},
]);

/**
 * Builds pagination sequence with ellipsis (e.g. [1, '...', 4, 5, 6, '...', 200]).
 * @param {number} current
 * @param {number} total
 */
function getPageSequence(current, total) {
  if (total <= 7) {
    return Array.from({length: total}, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) {
    pages.push('...');
  }
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < total - 1) {
    pages.push('...');
  }
  pages.push(total);
  return pages;
}

/**
 * Pure Vanilla JS E-Commerce Product Catalogue Dashboard.
 * Zero innerHTML usage; every DOM node is constructed via createElement + textContent.
 */
export class CatalogueDashboard {
  /**
   * @param {HTMLElement} root
   * @param {import('./config.js').DEFAULT_CONFIG} config
   * @param {{ configSource: string, configError: CatalogueError | null }} meta
   */
  constructor(root, config, meta) {
    this.root = root;
    this.config = config;
    this.configSource = meta.configSource;
    this.configError = meta.configError;

    this.currencyFormatter = new Intl.NumberFormat(config.locale, {
      style: 'currency',
      currency: config.currencyCode,
      maximumFractionDigits: 2,
    });
    this.compactCurrencyFormatter = new Intl.NumberFormat(config.locale, {
      style: 'currency',
      currency: config.currencyCode,
      maximumFractionDigits: 0,
    });
    this.intFormatter = new Intl.NumberFormat(config.locale);

    const {records, generationMs} = generateCatalogue(config.catalogSize, config);
    this.records = records;
    this.generationMs = generationMs;
    this.lastDomRenderMs = 0;
    this.lastBenchmark = null;
    this.selectedProduct = null;

    this.state = {
      search: '',
      category: 'All',
      stockFilter: 'all',
      maxPrice: null,
      sortBy: config.sortOptions[0] ?? 'sku-asc',
      pageSize: config.defaultPageSize,
      page: 1,
    };

    this.latestResult = queryCatalogue(this.records, this.state, this.config);
    this.refs = {};
  }

  mount() {
    clearNode(this.root);

    this.root.appendChild(this.buildTopBar());

    const main = createSafeElement('main', {className: 'main-container'});
    main.appendChild(this.buildPageHeader());
    main.appendChild(this.buildKpiGrid());
    main.appendChild(this.buildFilterPanel());

    this.refs.validationBanner = this.buildValidationBanner();
    main.appendChild(this.refs.validationBanner);

    main.appendChild(this.buildTableSection());
    main.appendChild(this.buildDiagnosticsSection());

    this.root.appendChild(main);
    this.root.appendChild(this.buildFooter());

    this.refs.drawer = this.buildInspectorDrawer();
    this.root.appendChild(this.refs.drawer);

    if (this.configError) {
      this.showValidationError(this.configError);
    }

    this.renderDataViews();
  }

  buildTopBar() {
    const header = createSafeElement('header', {className: 'topbar'});
    const inner = createSafeElement('div', {className: 'topbar-inner'});

    const brand = createSafeElement('a', {
      className: 'brand-wordmark',
      text: this.config.appTitle,
      attrs: {href: '#catalogue-view'},
    });

    const nav = createSafeElement('nav', {
      className: 'topbar-nav',
      attrs: {'aria-label': 'Primary Navigation'},
    });
    nav.appendChild(
      createSafeElement('a', {
        className: 'topbar-link',
        text: 'Catalogue',
        attrs: {href: '#catalogue-view'},
      }),
    );
    nav.appendChild(
      createSafeElement('a', {
        className: 'topbar-link',
        text: 'Performance',
        attrs: {href: '#performance-view'},
      }),
    );
    nav.appendChild(
      createSafeElement('a', {
        className: 'topbar-link',
        text: 'Security',
        attrs: {href: '#security-view'},
      }),
    );

    const exportBtn = createSafeElement('button', {
      className: 'btn btn-primary',
      text: 'Export Filtered CSV',
      attrs: {type: 'button'},
    });
    exportBtn.addEventListener('click', () => this.exportFilteredCsv());

    inner.append(brand, nav, exportBtn);
    header.appendChild(inner);
    return header;
  }

  buildPageHeader() {
    const section = createSafeElement('section', {className: 'page-header'});

    const titleGroup = createSafeElement('div', {className: 'page-title-group'});
    titleGroup.appendChild(
      createSafeElement('h1', {
        className: 'page-title',
        text: 'Inventory & Merchandising Catalogue',
      }),
    );
    titleGroup.appendChild(
      createSafeElement('p', {
        className: 'page-subtitle',
        text: `Pure Vanilla JS real-time filtering, KPI aggregation, and pagination across ${this.intFormatter.format(this.records.length)} validated SKU records.`,
      }),
    );

    const timingBar = createSafeElement('div', {className: 'timing-bar'});
    const readout = createSafeElement('div', {
      className: 'timing-readout',
      attrs: {'aria-live': 'polite'},
    });

    this.refs.genTiming = createSafeElement('span', {className: 'timing-value'});
    this.refs.filterTiming = createSafeElement('span', {className: 'timing-value'});
    this.refs.domTiming = createSafeElement('span', {className: 'timing-value'});

    const m1 = createSafeElement('span', {className: 'timing-metric'});
    m1.append(createSafeElement('span', {text: 'Generate:'}), this.refs.genTiming);

    const m2 = createSafeElement('span', {className: 'timing-metric'});
    m2.append(createSafeElement('span', {text: 'Filter + KPI:'}), this.refs.filterTiming);

    const m3 = createSafeElement('span', {className: 'timing-metric'});
    m3.append(createSafeElement('span', {text: 'DOM Update:'}), this.refs.domTiming);

    readout.append(
      m1,
      createSafeElement('span', {className: 'timing-sep', text: '/'}),
      m2,
      createSafeElement('span', {className: 'timing-sep', text: '/'}),
      m3,
    );

    const benchBtn = createSafeElement('button', {
      className: 'btn btn-compact',
      text: 'Run Benchmark',
      attrs: {type: 'button'},
    });
    benchBtn.addEventListener('click', () => this.handleRunBenchmark());

    timingBar.append(readout, benchBtn);
    section.append(titleGroup, timingBar);
    return section;
  }

  buildKpiGrid() {
    const grid = createSafeElement('section', {
      className: 'kpi-grid',
      attrs: {'aria-label': 'Catalogue Summary Metrics'},
    });

    const createCard = (label) => {
      const card = createSafeElement('article', {className: 'kpi-card'});
      const labelEl = createSafeElement('span', {className: 'kpi-label', text: label});
      const valEl = createSafeElement('span', {className: 'kpi-value', text: '0'});
      const metaEl = createSafeElement('span', {className: 'kpi-meta', text: ''});
      card.append(labelEl, valEl, metaEl);
      grid.appendChild(card);
      return {valEl, metaEl};
    };

    this.refs.kpiMatch = createCard('Matching Products');
    this.refs.kpiStock = createCard('In-Stock Availability');
    this.refs.kpiAvgPrice = createCard('Average Unit Price');
    this.refs.kpiInventoryVal = createCard('Inventory Valuation');

    return grid;
  }

  buildFilterPanel() {
    const panel = createSafeElement('section', {
      className: 'filter-panel',
      attrs: {id: 'catalogue-view', 'aria-label': 'Catalogue Filters'},
    });

    const row = createSafeElement('div', {className: 'filter-row'});

    // 1. Search Input
    const searchGroup = createSafeElement('div', {className: 'field-group'});
    const searchLabelRow = createSafeElement('div', {className: 'field-label-row'});
    searchLabelRow.appendChild(
      createSafeElement('label', {
        className: 'field-label',
        text: 'Search SKU, Product, Brand, or Hub',
        attrs: {for: 'filter-search'},
      }),
    );
    this.refs.searchCounter = createSafeElement('span', {
      className: 'field-hint',
      text: `0/${this.config.maxSearchLength}`,
    });
    searchLabelRow.appendChild(this.refs.searchCounter);

    this.refs.searchInput = createSafeElement('input', {
      className: 'control-input',
      attrs: {
        id: 'filter-search',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: 'e.g. MRD-00120, Anodized, Brass...',
        maxlength: String(this.config.maxSearchLength + 20),
      },
    });
    this.refs.searchInput.addEventListener('input', (e) => {
      this.handleFilterUpdate({search: e.target.value, page: 1});
    });
    searchGroup.append(searchLabelRow, this.refs.searchInput);

    // 2. Category Select
    const catGroup = createSafeElement('div', {className: 'field-group'});
    catGroup.appendChild(
      createSafeElement('label', {
        className: 'field-label',
        text: 'Category',
        attrs: {for: 'filter-category'},
      }),
    );
    this.refs.categorySelect = createSafeElement('select', {
      className: 'control-select',
      attrs: {id: 'filter-category'},
    });
    for (const cat of this.config.categories) {
      this.refs.categorySelect.appendChild(
        createSafeElement('option', {text: cat, attrs: {value: cat}}),
      );
    }
    this.refs.categorySelect.addEventListener('change', (e) => {
      this.handleFilterUpdate({category: e.target.value, page: 1});
    });
    catGroup.appendChild(this.refs.categorySelect);

    // 3. Max Price Input + Range Slider
    const priceGroup = createSafeElement('div', {className: 'field-group'});
    const priceLabelRow = createSafeElement('div', {className: 'field-label-row'});
    priceLabelRow.appendChild(
      createSafeElement('label', {
        className: 'field-label',
        text: `Max Price (${this.config.currencyCode})`,
        attrs: {for: 'filter-max-price'},
      }),
    );
    this.refs.priceBoundHint = createSafeElement('span', {
      className: 'field-hint',
      text: `0–${this.intFormatter.format(this.config.maxAllowedPrice)}`,
    });
    priceLabelRow.appendChild(this.refs.priceBoundHint);

    const priceWrap = createSafeElement('div', {className: 'price-control-wrap'});
    const priceInputs = createSafeElement('div', {className: 'price-inputs'});

    this.refs.maxPriceInput = createSafeElement('input', {
      className: 'control-input price-number-input',
      attrs: {
        id: 'filter-max-price',
        type: 'number',
        min: String(this.config.minAllowedPrice),
        max: String(this.config.maxAllowedPrice),
        step: '10',
        placeholder: 'No cap',
      },
    });
    this.refs.maxPriceSlider = createSafeElement('input', {
      className: 'price-range-input',
      attrs: {
        type: 'range',
        min: String(this.config.minAllowedPrice),
        max: String(this.config.maxAllowedPrice),
        step: '25',
        value: String(this.config.maxAllowedPrice),
        'aria-label': 'Maximum price slider',
      },
    });

    this.refs.maxPriceInput.addEventListener('input', (e) => {
      const val = e.target.value;
      if (val !== '' && Number.isFinite(Number(val))) {
        const clamped = Math.max(
          this.config.minAllowedPrice,
          Math.min(this.config.maxAllowedPrice, Number(val)),
        );
        this.refs.maxPriceSlider.value = String(clamped);
      } else if (val === '') {
        this.refs.maxPriceSlider.value = String(this.config.maxAllowedPrice);
      }
      this.handleFilterUpdate({maxPrice: val, page: 1});
    });

    this.refs.maxPriceSlider.addEventListener('input', (e) => {
      const numVal = Number(e.target.value);
      const effective = numVal >= this.config.maxAllowedPrice ? '' : String(numVal);
      this.refs.maxPriceInput.value = effective;
      this.handleFilterUpdate({maxPrice: effective, page: 1});
    });

    priceInputs.append(this.refs.maxPriceInput, this.refs.maxPriceSlider);
    priceWrap.appendChild(priceInputs);
    priceGroup.append(priceLabelRow, priceWrap);

    // 4. Sort Order
    const sortGroup = createSafeElement('div', {className: 'field-group'});
    sortGroup.appendChild(
      createSafeElement('label', {
        className: 'field-label',
        text: 'Sort Order',
        attrs: {for: 'filter-sort'},
      }),
    );
    this.refs.sortSelect = createSafeElement('select', {
      className: 'control-select',
      attrs: {id: 'filter-sort'},
    });
    for (const sortKey of this.config.sortOptions) {
      this.refs.sortSelect.appendChild(
        createSafeElement('option', {
          text: SORT_LABELS[sortKey] ?? sortKey,
          attrs: {value: sortKey},
        }),
      );
    }
    this.refs.sortSelect.addEventListener('change', (e) => {
      this.handleFilterUpdate({sortBy: e.target.value, page: 1});
    });
    sortGroup.appendChild(this.refs.sortSelect);

    // 5. Reset Button
    const resetGroup = createSafeElement('div', {className: 'field-group'});
    const resetBtn = createSafeElement('button', {
      className: 'btn',
      text: 'Reset Filters',
      attrs: {type: 'button'},
    });
    resetBtn.addEventListener('click', () => this.resetFilters());
    resetGroup.appendChild(resetBtn);

    row.append(searchGroup, catGroup, priceGroup, sortGroup, resetGroup);

    // Secondary row: Stock segmented buttons + Page size selector
    const secondaryRow = createSafeElement('div', {className: 'filter-secondary-row'});
    const stockGroup = createSafeElement('div', {
      className: 'segmented-group',
      attrs: {role: 'group', 'aria-label': 'Stock Availability Filter'},
    });

    this.refs.stockButtons = new Map();
    for (const opt of STOCK_FILTER_OPTIONS) {
      const btn = createSafeElement('button', {
        className: `segmented-btn${opt.value === this.state.stockFilter ? ' is-active' : ''}`,
        text: opt.label,
        attrs: {
          type: 'button',
          'aria-pressed': String(opt.value === this.state.stockFilter),
        },
      });
      btn.addEventListener('click', () => {
        this.handleFilterUpdate({stockFilter: opt.value, page: 1});
      });
      this.refs.stockButtons.set(opt.value, btn);
      stockGroup.appendChild(btn);
    }

    const pageSizeWrap = createSafeElement('div', {className: 'pagination-size-wrap'});
    pageSizeWrap.appendChild(
      createSafeElement('label', {
        className: 'field-label',
        text: 'Rows per page',
        attrs: {for: 'filter-page-size'},
      }),
    );
    this.refs.pageSizeSelect = createSafeElement('select', {
      className: 'control-select inline-select',
      attrs: {id: 'filter-page-size'},
    });
    for (const size of this.config.allowedPageSizes) {
      this.refs.pageSizeSelect.appendChild(
        createSafeElement('option', {
          text: String(size),
          attrs: {value: String(size)},
        }),
      );
    }
    this.refs.pageSizeSelect.value = String(this.state.pageSize);
    this.refs.pageSizeSelect.addEventListener('change', (e) => {
      this.handleFilterUpdate({pageSize: Number(e.target.value), page: 1});
    });
    pageSizeWrap.appendChild(this.refs.pageSizeSelect);

    secondaryRow.append(stockGroup, pageSizeWrap);
    panel.append(row, secondaryRow);
    return panel;
  }

  buildValidationBanner() {
    const banner = createSafeElement('div', {
      className: 'validation-banner',
      attrs: {role: 'alert', hidden: true},
    });
    const textWrap = createSafeElement('div');
    this.refs.validationCode = createSafeElement('span', {className: 'validation-code'});
    this.refs.validationMessage = createSafeElement('span');
    textWrap.append(this.refs.validationCode, this.refs.validationMessage);

    const dismissBtn = createSafeElement('button', {
      className: 'btn btn-compact',
      text: 'Dismiss',
      attrs: {type: 'button'},
    });
    dismissBtn.addEventListener('click', () => this.clearValidationError());

    banner.append(textWrap, dismissBtn);
    return banner;
  }

  buildTableSection() {
    const surface = createSafeElement('section', {
      className: 'table-surface',
      attrs: {'aria-label': 'Product Catalogue Records'},
    });

    const scroll = createSafeElement('div', {className: 'table-scroll'});
    const table = createSafeElement('table', {className: 'catalogue-table'});

    const thead = createSafeElement('thead');
    const headRow = createSafeElement('tr');
    const headers = [
      {label: 'SKU', numeric: false},
      {label: 'Product Name', numeric: false},
      {label: 'Category', numeric: false},
      {label: 'Hub', numeric: false},
      {label: 'Status', numeric: false},
      {label: 'Stock', numeric: true},
      {label: 'Unit Price', numeric: true},
      {label: 'Valuation', numeric: true},
      {label: 'Rating', numeric: true},
    ];
    for (const h of headers) {
      headRow.appendChild(
        createSafeElement('th', {
          text: h.label,
          className: h.numeric ? 'col-num' : '',
          attrs: {scope: 'col'},
        }),
      );
    }
    thead.appendChild(headRow);

    this.refs.tbody = createSafeElement('tbody');
    table.append(thead, this.refs.tbody);
    scroll.appendChild(table);

    // Empty state
    this.refs.emptyState = createSafeElement('div', {
      className: 'empty-state',
      attrs: {hidden: true},
    });
    this.refs.emptyState.appendChild(
      createSafeElement('h2', {
        className: 'empty-title',
        text: 'No matching products in catalogue',
      }),
    );
    this.refs.emptyState.appendChild(
      createSafeElement('p', {
        className: 'empty-desc',
        text: 'Adjust your search query, category selection, stock state, or maximum price cap to inspect matching SKU records.',
      }),
    );
    const emptyResetBtn = createSafeElement('button', {
      className: 'btn btn-primary',
      text: 'Reset All Filters',
      attrs: {type: 'button'},
    });
    emptyResetBtn.addEventListener('click', () => this.resetFilters());
    this.refs.emptyState.appendChild(emptyResetBtn);

    // Pagination Bar
    const paginationBar = createSafeElement('div', {className: 'pagination-bar'});
    this.refs.paginationSummary = createSafeElement('div', {
      className: 'pagination-summary',
    });
    this.refs.paginationControls = createSafeElement('div', {
      className: 'pagination-controls',
    });
    paginationBar.append(this.refs.paginationSummary, this.refs.paginationControls);

    surface.append(scroll, this.refs.emptyState, paginationBar);
    return surface;
  }

  buildDiagnosticsSection() {
    const grid = createSafeElement('section', {className: 'info-grid'});

    // Left: Measured Execution Instrumentation
    const perfPanel = createSafeElement('article', {
      className: 'info-panel',
      attrs: {id: 'performance-view'},
    });
    const perfHeader = createSafeElement('div', {className: 'info-panel-header'});
    perfHeader.appendChild(
      createSafeElement('h2', {
        className: 'info-panel-title',
        text: 'Measured Execution Timings',
      }),
    );
    const perfBtn = createSafeElement('button', {
      className: 'btn btn-compact',
      text: 'Run 30-Pass Suite',
      attrs: {type: 'button'},
    });
    perfBtn.addEventListener('click', () => this.handleRunBenchmark());
    perfHeader.appendChild(perfBtn);

    const perfList = createSafeElement('ul', {className: 'spec-list'});
    const addSpecRow = (list, label, initialValue) => {
      const li = createSafeElement('li', {className: 'spec-row'});
      li.appendChild(createSafeElement('span', {className: 'spec-key', text: label}));
      const val = createSafeElement('span', {className: 'spec-val', text: initialValue});
      li.appendChild(val);
      list.appendChild(li);
      return val;
    };

    this.refs.diagGen = addSpecRow(perfList, '5,000-record dataset generation', '—');
    this.refs.diagFilter = addSpecRow(perfList, 'Latest filter + KPI aggregation', '—');
    this.refs.diagDom = addSpecRow(perfList, 'Latest DocumentFragment DOM update', '—');
    this.refs.diagBenchAvg = addSpecRow(perfList, '30-pass benchmark avg / p95', 'Click "Run 30-Pass Suite"');

    perfPanel.append(perfHeader, perfList);

    // Right: Active Security & External Config Posture
    const secPanel = createSafeElement('article', {
      className: 'info-panel',
      attrs: {id: 'security-view'},
    });
    const secHeader = createSafeElement('div', {className: 'info-panel-header'});
    secHeader.appendChild(
      createSafeElement('h2', {
        className: 'info-panel-title',
        text: 'Active Runtime & Security Configuration',
      }),
    );
    secPanel.appendChild(secHeader);

    const secList = createSafeElement('ul', {className: 'spec-list'});
    addSpecRow(secList, 'Runtime third-party dependencies', '0 (Pure Vanilla JS)');
    addSpecRow(secList, 'DOM rendering strategy', 'createElement + textContent only');
    addSpecRow(secList, 'Input boundary & CRLF / angle-bracket guard', `Enabled (max ${this.config.maxSearchLength} chars)`);
    addSpecRow(secList, 'External config source', this.configSource);
    secPanel.appendChild(secList);

    grid.append(perfPanel, secPanel);
    return grid;
  }

  buildInspectorDrawer() {
    const backdrop = createSafeElement('div', {
      className: 'drawer-backdrop',
      attrs: {hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Product SKU Detail'},
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.closeInspector();
      }
    });

    const panel = createSafeElement('aside', {className: 'drawer-panel'});
    const header = createSafeElement('div', {className: 'drawer-header'});
    const titleWrap = createSafeElement('div');
    this.refs.drawerSku = createSafeElement('div', {className: 'sku-text'});
    this.refs.drawerTitle = createSafeElement('h2', {className: 'drawer-title'});
    titleWrap.append(this.refs.drawerSku, this.refs.drawerTitle);

    const closeBtn = createSafeElement('button', {
      className: 'btn btn-compact',
      text: 'Close',
      attrs: {type: 'button'},
    });
    closeBtn.addEventListener('click', () => this.closeInspector());
    header.append(titleWrap, closeBtn);

    this.refs.drawerSpecs = createSafeElement('ul', {className: 'spec-list'});
    panel.append(header, this.refs.drawerSpecs);
    backdrop.appendChild(panel);
    return backdrop;
  }

  buildFooter() {
    const footer = createSafeElement('footer', {className: 'site-footer'});
    footer.appendChild(
      createSafeElement('span', {
        text: `${this.config.appTitle} · ${this.intFormatter.format(this.config.catalogSize)} SKU records`,
      }),
    );
    footer.appendChild(
      createSafeElement('span', {
        text: `Currency: ${this.config.currencyCode} · Max Price Cap: ${this.currencyFormatter.format(this.config.maxAllowedPrice)}`,
      }),
    );
    return footer;
  }

  /**
   * Applies partial state updates, validates strictly, and updates DOM with measured timing.
   * @param {Partial<typeof this.state>} patch
   */
  handleFilterUpdate(patch) {
    const candidateState = {...this.state, ...patch};
    if (typeof candidateState.search === 'string') {
      this.refs.searchCounter.textContent = `${candidateState.search.length}/${this.config.maxSearchLength}`;
    }

    try {
      const result = queryCatalogue(this.records, candidateState, this.config);
      this.state = result.normalizedParams;
      this.latestResult = result;
      this.clearValidationError();
      this.syncControlStates();
      this.renderDataViews();
    } catch (err) {
      const catErr =
        err instanceof CatalogueError
          ? err
          : new CatalogueError('VALIDATION_ERROR', 'Invalid filter input.');
      this.showValidationError(catErr);
    }
  }

  resetFilters() {
    this.state = {
      search: '',
      category: 'All',
      stockFilter: 'all',
      maxPrice: null,
      sortBy: this.config.sortOptions[0] ?? 'sku-asc',
      pageSize: this.config.defaultPageSize,
      page: 1,
    };
    this.refs.searchInput.value = '';
    this.refs.searchCounter.textContent = `0/${this.config.maxSearchLength}`;
    this.refs.categorySelect.value = 'All';
    this.refs.maxPriceInput.value = '';
    this.refs.maxPriceSlider.value = String(this.config.maxAllowedPrice);
    this.refs.sortSelect.value = this.state.sortBy;
    this.refs.pageSizeSelect.value = String(this.state.pageSize);
    this.clearValidationError();
    this.latestResult = queryCatalogue(this.records, this.state, this.config);
    this.syncControlStates();
    this.renderDataViews();
  }

  syncControlStates() {
    for (const [key, btn] of this.refs.stockButtons.entries()) {
      const active = key === this.state.stockFilter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  showValidationError(err) {
    this.refs.validationCode.textContent = `[${err.code}]`;
    this.refs.validationMessage.textContent = err.message;
    this.refs.validationBanner.removeAttribute('hidden');
    if (err.field === 'search') {
      this.refs.searchInput.classList.add('control-input-invalid');
    }
    if (err.field === 'maxPrice') {
      this.refs.maxPriceInput.classList.add('control-input-invalid');
    }
  }

  clearValidationError() {
    this.refs.validationBanner.setAttribute('hidden', '');
    this.refs.searchInput.classList.remove('control-input-invalid');
    this.refs.maxPriceInput.classList.remove('control-input-invalid');
  }

  renderDataViews() {
    const domStart = performance.now();
    const {items, kpis, pagination, timing} = this.latestResult;

    // 1. Update KPI Strip
    const matchSharePct = kpis.totalCatalogRecords > 0
      ? ((kpis.matchingProducts / kpis.totalCatalogRecords) * 100).toFixed(1)
      : '0.0';
    this.refs.kpiMatch.valEl.textContent = this.intFormatter.format(kpis.matchingProducts);
    this.refs.kpiMatch.metaEl.textContent = `${matchSharePct}% of ${this.intFormatter.format(kpis.totalCatalogRecords)} total SKUs`;

    this.refs.kpiStock.valEl.textContent = `${kpis.inStockRatePct.toFixed(1)}%`;
    this.refs.kpiStock.metaEl.textContent = `${this.intFormatter.format(kpis.inStockCount)} in stock · ${this.intFormatter.format(kpis.outOfStockCount)} out`;

    this.refs.kpiAvgPrice.valEl.textContent = this.currencyFormatter.format(kpis.averagePrice);
    this.refs.kpiAvgPrice.metaEl.textContent = `Avg rating ${kpis.averageRating.toFixed(2)} / 5.0 · ${this.intFormatter.format(kpis.lowStockCount)} low stock`;

    this.refs.kpiInventoryVal.valEl.textContent = this.compactCurrencyFormatter.format(kpis.totalInventoryValue);
    this.refs.kpiInventoryVal.metaEl.textContent = `${this.intFormatter.format(kpis.totalStockUnits)} total units on hand`;

    // 2. Render Table Rows via DocumentFragment (single DOM reflow)
    clearNode(this.refs.tbody);
    if (items.length === 0) {
      this.refs.emptyState.removeAttribute('hidden');
    } else {
      this.refs.emptyState.setAttribute('hidden', '');
      const fragment = document.createDocumentFragment();
      for (const product of items) {
        const tr = createSafeElement('tr', {
          attrs: {tabindex: '0', 'aria-label': `Inspect ${product.name}`},
        });
        tr.addEventListener('click', () => this.openInspector(product));
        tr.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this.openInspector(product);
          }
        });

        tr.appendChild(createSafeElement('td', {className: 'sku-text', text: product.sku}));

        const nameCell = createSafeElement('td');
        nameCell.appendChild(createSafeElement('div', {className: 'product-title', text: product.name}));
        nameCell.appendChild(createSafeElement('div', {className: 'product-meta', text: product.brand}));
        tr.appendChild(nameCell);

        tr.appendChild(createSafeElement('td', {text: product.category}));
        tr.appendChild(createSafeElement('td', {className: 'product-meta', text: product.warehouse}));

        const statusCell = createSafeElement('td');
        const statusInfo = this.getStatusDisplay(product);
        statusCell.appendChild(
          createSafeElement('span', {
            className: `status-label ${statusInfo.className}`,
            text: statusInfo.label,
          }),
        );
        tr.appendChild(statusCell);

        tr.appendChild(createSafeElement('td', {className: 'col-num', text: this.intFormatter.format(product.stock)}));
        tr.appendChild(createSafeElement('td', {className: 'col-num', text: this.currencyFormatter.format(product.price)}));
        tr.appendChild(createSafeElement('td', {className: 'col-num', text: this.compactCurrencyFormatter.format(product.inventoryValue)}));
        tr.appendChild(createSafeElement('td', {className: 'col-num', text: product.rating.toFixed(1)}));

        fragment.appendChild(tr);
      }
      this.refs.tbody.appendChild(fragment);
    }

    // 3. Render Pagination
    this.renderPagination(pagination, kpis.matchingProducts);

    this.lastDomRenderMs = performance.now() - domStart;

    // 4. Update Performance Readouts
    this.refs.genTiming.textContent = `${this.generationMs.toFixed(2)} ms`;
    this.refs.filterTiming.textContent = `${timing.filterAndKpiMs.toFixed(2)} ms`;
    this.refs.domTiming.textContent = `${this.lastDomRenderMs.toFixed(2)} ms`;

    this.refs.diagGen.textContent = `${this.generationMs.toFixed(3)} ms`;
    this.refs.diagFilter.textContent = `${timing.filterAndKpiMs.toFixed(3)} ms`;
    this.refs.diagDom.textContent = `${this.lastDomRenderMs.toFixed(3)} ms`;
  }

  renderPagination(pagination, totalMatched) {
    this.refs.paginationSummary.textContent =
      totalMatched === 0
        ? 'Showing 0 of 0 matching products'
        : `Showing ${this.intFormatter.format(pagination.startRow)}–${this.intFormatter.format(pagination.endRow)} of ${this.intFormatter.format(totalMatched)} products (Page ${pagination.page} of ${pagination.totalPages})`;

    clearNode(this.refs.paginationControls);
    const frag = document.createDocumentFragment();

    const makeNavBtn = (label, targetPage, disabled) => {
      const btn = createSafeElement('button', {
        className: 'page-btn',
        text: label,
        attrs: {type: 'button', disabled},
      });
      if (!disabled) {
        btn.addEventListener('click', () => this.handleFilterUpdate({page: targetPage}));
      }
      return btn;
    };

    frag.appendChild(makeNavBtn('First', 1, pagination.page <= 1));
    frag.appendChild(makeNavBtn('Prev', pagination.page - 1, pagination.page <= 1));

    for (const token of getPageSequence(pagination.page, pagination.totalPages)) {
      if (token === '...') {
        frag.appendChild(createSafeElement('span', {className: 'page-ellipsis', text: '…'}));
      } else {
        const isCurrent = token === pagination.page;
        const btn = createSafeElement('button', {
          className: `page-btn${isCurrent ? ' is-current' : ''}`,
          text: String(token),
          attrs: {
            type: 'button',
            'aria-current': isCurrent ? 'page' : false,
          },
        });
        btn.addEventListener('click', () => this.handleFilterUpdate({page: token}));
        frag.appendChild(btn);
      }
    }

    frag.appendChild(makeNavBtn('Next', pagination.page + 1, pagination.page >= pagination.totalPages));
    frag.appendChild(makeNavBtn('Last', pagination.totalPages, pagination.page >= pagination.totalPages));

    // Bounded Page Jump form
    const jumpForm = createSafeElement('form', {className: 'page-jump-form'});
    const jumpInput = createSafeElement('input', {
      className: 'control-input page-jump-input',
      attrs: {
        type: 'number',
        min: '1',
        max: String(pagination.totalPages),
        placeholder: 'Page',
        'aria-label': 'Jump to page number',
      },
    });
    const jumpBtn = createSafeElement('button', {
      className: 'page-btn',
      text: 'Go',
      attrs: {type: 'submit'},
    });
    jumpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = Number(jumpInput.value);
      try {
        const result = queryCatalogue(
          this.records,
          {...this.state, page: raw},
          this.config,
          {strictPageBounds: true},
        );
        this.state = result.normalizedParams;
        this.latestResult = result;
        this.clearValidationError();
        this.renderDataViews();
      } catch (err) {
        const catErr =
          err instanceof CatalogueError
            ? err
            : new CatalogueError('BOUND_EXCEEDED', 'Invalid page jump value.');
        this.showValidationError(catErr);
      }
    });
    jumpForm.append(jumpInput, jumpBtn);
    frag.appendChild(jumpForm);

    this.refs.paginationControls.appendChild(frag);
  }

  getStatusDisplay(product) {
    if (!product.inStock) {
      return {label: 'Out of Stock', className: 'status-danger'};
    }
    if (product.lowStock) {
      return {label: 'Low Stock', className: 'status-warning'};
    }
    return {label: 'In Stock', className: 'status-nominal'};
  }

  openInspector(product) {
    this.selectedProduct = product;
    this.refs.drawerSku.textContent = `${product.sku} · ${product.category}`;
    this.refs.drawerTitle.textContent = product.name;
    clearNode(this.refs.drawerSpecs);

    const fields = [
      ['Brand', product.brand],
      ['Warehouse Hub', product.warehouse],
      ['Stock Status', this.getStatusDisplay(product).label],
      ['Units on Hand', this.intFormatter.format(product.stock)],
      ['Unit Price', this.currencyFormatter.format(product.price)],
      ['Inventory Valuation', this.currencyFormatter.format(product.inventoryValue)],
      ['Customer Rating', `${product.rating.toFixed(1)} / 5.0`],
      ['Lifetime Units Sold', this.intFormatter.format(product.unitsSold)],
    ];

    for (const [k, v] of fields) {
      const li = createSafeElement('li', {className: 'spec-row'});
      li.appendChild(createSafeElement('span', {className: 'spec-key', text: k}));
      li.appendChild(createSafeElement('span', {className: 'spec-val', text: v}));
      this.refs.drawerSpecs.appendChild(li);
    }

    this.refs.drawer.removeAttribute('hidden');
  }

  closeInspector() {
    this.selectedProduct = null;
    this.refs.drawer.setAttribute('hidden', '');
  }

  handleRunBenchmark() {
    const bench = runPerformanceBenchmark(this.config, 30);
    this.lastBenchmark = bench;
    this.refs.diagBenchAvg.textContent = `avg ${bench.avgFilterKpiMs.toFixed(3)} ms / p95 ${bench.p95FilterKpiMs.toFixed(3)} ms (${bench.iterations} runs)`;
  }

  exportFilteredCsv() {
    const rows = this.latestResult.matchedRecords;
    const header = ['SKU', 'Name', 'Brand', 'Category', 'Warehouse', 'Price', 'Stock', 'InventoryValue', 'Rating']
      .map(sanitizeCsvCell)
      .join(',');

    const lines = [header];
    for (const item of rows) {
      lines.push(
        [
          item.sku,
          item.name,
          item.brand,
          item.category,
          item.warehouse,
          item.price.toFixed(2),
          item.stock,
          item.inventoryValue.toFixed(2),
          item.rating.toFixed(1),
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );
    }

    const blob = new Blob([lines.join('\r\n')], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `meridian-catalogue-${rows.length}-skus.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}
