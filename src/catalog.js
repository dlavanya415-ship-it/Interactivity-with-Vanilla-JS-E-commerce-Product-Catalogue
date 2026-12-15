import {
  validateAllowlistValue,
  validateMaxPrice,
  validatePageNumber,
  validateSearchQuery,
} from './security.js';

const BRANDS = [
  'Kestrel Audio',
  'Solvay Craft',
  'Vektor Precision',
  'Nordic Loom',
  'Aurelia Optics',
  'Monolith Foundry',
  'Cairn Field',
  'Bramwell Objects',
];

const WAREHOUSES = [
  'Portland West',
  'Newark Hub',
  'Chicago Central',
  'Austin South',
];

const CATEGORY_CATALOG_PARTS = {
  'Studio Audio': {
    adjectives: ['Reference', 'Balanced', 'Analog', 'Isolated', 'Low-Noise', 'Master', 'Dual-Mono', 'Ribbon'],
    materials: ['Anodized', 'Brushed Steel', 'Carbon', 'Copper-Shielded', 'Matte Zinc', 'Acoustic Felt'],
    nouns: ['Condenser Mic', 'Preamp Module', 'Monitor Stand', 'Patchbay Unit', 'Audio Interface', 'Headphone Amp'],
    minPrice: 65,
    maxPrice: 1850,
  },
  'Workspace Furniture': {
    adjectives: ['Cantilever', 'Modular', 'Architectural', 'Drafting', 'Ergonomic', 'Low-Profile', 'Acoustic', 'Split-Top'],
    materials: ['White Oak', 'Smoked Ash', 'Powder-Coated Steel', 'Walnut Veneer', 'Linoleum', 'Cast Aluminum'],
    nouns: ['Worktable', 'Task Chair', 'Monitor Riser', 'Pedestal Cabinet', 'Library Shelf', 'Cable Tray'],
    minPrice: 48,
    maxPrice: 2450,
  },
  'Precision Hardware': {
    adjectives: ['Calibrated', 'Micro-Indexed', 'Torque-Set', 'Machined', 'Hardened', 'Zero-Backlash', 'Metric', 'Knurled'],
    materials: ['Titanium', '316L Stainless', 'Tool Steel', 'Brass', 'Hard-Coat Alloy', 'Tungsten'],
    nouns: ['Caliper Gauge', 'Driver Set', 'Bench Vise', 'Linear Rail', 'Angle Block', 'Micrometer'],
    minPrice: 24,
    maxPrice: 920,
  },
  'Task Lighting': {
    adjectives: ['Articulated', 'High-CRI', 'Diffused', 'Weighted', 'Dimmable', 'Counterbalanced', 'Glare-Free', 'Linear'],
    materials: ['Spun Brass', 'Matte Graphite', 'Opal Glass', 'Raw Aluminum', 'Blackened Bronze', 'Ceramic'],
    nouns: ['Desk Lamp', 'Floor Sconce', 'Track Bar', 'Studio Pendant', 'Drafting Light', 'Clamp Lamp'],
    minPrice: 55,
    maxPrice: 1120,
  },
  'Optical Instruments': {
    adjectives: ['Achromatic', 'Multi-Coated', 'Fixed-Focal', 'Compact', 'Wide-Field', 'Waterproof', 'Low-Dispersion', 'Planar'],
    materials: ['Magnesium Alloy', 'ED Glass', 'Optical Crown', 'Rubberized Grip', 'Brass Barrel', 'Fluorite'],
    nouns: ['Field Loupe', 'Monocular', 'Rangefinder', 'Inspection Scope', 'Prismatic Lens', 'Tripod Head'],
    minPrice: 70,
    maxPrice: 1980,
  },
  'Ceramics & Vessel': {
    adjectives: ['Wheel-Thrown', 'Kiln-Fired', 'Stoneware', 'Hand-Glazed', 'Fluted', 'Minimal', 'Matte-Slip', 'Raw-Rim'],
    materials: ['Speckled Clay', 'Porcelain', 'Basalt Glaze', 'Terracotta', 'Iron Stoneware', 'Ash Glaze'],
    nouns: ['Pour-Over Carafe', 'Espresso Cup Set', 'Serving Bowl', 'Tea Pitcher', 'Planter Cylinder', 'Storage Jar'],
    minPrice: 18,
    maxPrice: 340,
  },
  'Field Equipment': {
    adjectives: ['All-Weather', 'Ripstop', 'Seam-Sealed', 'Ultralight', 'Insulated', 'Expedition', 'Packable', 'Reinforced'],
    materials: ['Cordura 500D', 'Waxed Canvas', 'Dyneema Grid', 'Titanium Foil', 'Merino Blend', 'Anodized Alloy'],
    nouns: ['Daypack', 'Dry Duffel', 'Vacuum Flask', 'Storm Shell', 'Camp Lantern', 'Gear Organizer'],
    minPrice: 28,
    maxPrice: 780,
  },
  'Architectural Textile': {
    adjectives: ['Acoustic', 'Heavyweight', 'Hand-Loomed', 'Herringbone', 'Boucle', 'Unbleached', 'Sound-Dampening', 'Woven'],
    materials: ['Belgian Linen', 'New Zealand Wool', 'Organic Cotton', 'Recycled Felt', 'Alpaca Blend', 'Hemp Canvas'],
    nouns: ['Throw Blanket', 'Wall Panel', 'Bench Cushion', 'Studio Rug', 'Drapery Panel', 'Table Runner'],
    minPrice: 32,
    maxPrice: 1290,
  },
};

const STOCK_FILTERS = Object.freeze(['all', 'in-stock', 'low-stock', 'out-of-stock']);

/**
 * Deterministic fast PRNG (Mulberry32) for reproducible 5,000-record datasets.
 * @param {number} seed
 */
export function createRng(seed = 133742) {
  let t = seed >>> 0;
  return function nextRandom() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates `count` deterministic e-commerce product records and measures generation time.
 * @param {number} count
 * @param {{ categories: readonly string[], lowStockThreshold: number }} config
 * @param {number} [seed]
 */
export function generateCatalogue(count, config, seed = 20261214) {
  const start = performance.now();
  const rand = createRng(seed);
  const productCategories = config.categories.filter((c) => c !== 'All');
  const records = new Array(count);

  for (let i = 0; i < count; i++) {
    const id = i + 1;
    const category = productCategories[i % productCategories.length];
    const parts = CATEGORY_CATALOG_PARTS[category] ?? CATEGORY_CATALOG_PARTS['Precision Hardware'];

    const adj = parts.adjectives[Math.floor(rand() * parts.adjectives.length)];
    const mat = parts.materials[Math.floor(rand() * parts.materials.length)];
    const noun = parts.nouns[Math.floor(rand() * parts.nouns.length)];
    const seriesCode = `${String.fromCharCode(65 + (i % 26))}${((i * 7) % 89) + 10}`;
    const name = `${adj} ${mat} ${noun} ${seriesCode}`;

    const brand = BRANDS[Math.floor(rand() * BRANDS.length)];
    const warehouse = WAREHOUSES[Math.floor(rand() * WAREHOUSES.length)];
    const sku = `MRD-${String(id).padStart(5, '0')}`;

    const priceRange = parts.maxPrice - parts.minPrice;
    const rawPrice = parts.minPrice + rand() * priceRange;
    const price = Math.round(rawPrice * 100) / 100;

    // ~12% out of stock, ~16% low stock, ~72% healthy inventory
    const stockRoll = rand();
    let stock = 0;
    if (stockRoll >= 0.12 && stockRoll < 0.28) {
      stock = 1 + Math.floor(rand() * config.lowStockThreshold);
    } else if (stockRoll >= 0.28) {
      stock = config.lowStockThreshold + 1 + Math.floor(rand() * 170);
    }

    const rating = Math.round((3.4 + rand() * 1.6) * 10) / 10;
    const unitsSold = 12 + Math.floor(rand() * 1450);

    records[i] = {
      id,
      sku,
      name,
      brand,
      category,
      warehouse,
      price,
      stock,
      inStock: stock > 0,
      lowStock: stock > 0 && stock <= config.lowStockThreshold,
      rating,
      unitsSold,
      inventoryValue: Math.round(price * stock * 100) / 100,
      searchBlob: `${sku} ${name} ${brand} ${category} ${warehouse}`.toLowerCase(),
    };
  }

  const generationMs = performance.now() - start;
  return {records, generationMs};
}

/**
 * Validates all user-supplied filter, sort, and pagination parameters.
 * @param {Record<string, unknown>} rawParams
 * @param {import('./config.js').DEFAULT_CONFIG} config
 * @param {{ strictPageBounds?: boolean, totalPagesHint?: number }} [options]
 */
export function validateFilterParams(rawParams, config, options = {}) {
  const search = validateSearchQuery(rawParams.search ?? '', config.maxSearchLength);
  const category = validateAllowlistValue(
    rawParams.category ?? 'All',
    config.categories,
    'category',
  );
  const stockFilter = validateAllowlistValue(
    rawParams.stockFilter ?? 'all',
    STOCK_FILTERS,
    'stockFilter',
  );
  const maxPrice = validateMaxPrice(
    rawParams.maxPrice ?? null,
    config.minAllowedPrice,
    config.maxAllowedPrice,
  );
  const sortBy = validateAllowlistValue(
    rawParams.sortBy ?? 'sku-asc',
    config.sortOptions,
    'sortBy',
  );
  const pageSize = validateAllowlistValue(
    Number(rawParams.pageSize ?? config.defaultPageSize),
    config.allowedPageSizes,
    'pageSize',
  );

  const requestedPage = rawParams.page ?? 1;
  const page = options.strictPageBounds
    ? validatePageNumber(requestedPage, options.totalPagesHint ?? 1)
    : validatePageNumber(requestedPage, Math.max(1, config.catalogSize));

  return {
    search,
    category,
    stockFilter,
    maxPrice,
    sortBy,
    pageSize,
    page,
  };
}

/**
 * Performs single-pass filtering + KPI aggregation + sorting + pagination over the catalogue.
 * @param {Array<Record<string, any>>} records
 * @param {Record<string, unknown>} rawParams
 * @param {import('./config.js').DEFAULT_CONFIG} config
 * @param {{ strictPageBounds?: boolean }} [options]
 */
export function queryCatalogue(records, rawParams, config, options = {}) {
  const validated = validateFilterParams(rawParams, config);
  const start = performance.now();

  const searchLower = validated.search.toLowerCase();
  const hasSearch = searchLower.length > 0;
  const hasCategory = validated.category !== 'All';
  const hasMaxPrice = validated.maxPrice !== null;

  const matched = [];
  let inStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalStockUnits = 0;
  let priceSum = 0;
  let totalInventoryValue = 0;
  let ratingSum = 0;

  for (let i = 0; i < records.length; i++) {
    const item = records[i];

    if (hasCategory && item.category !== validated.category) {
      continue;
    }
    if (hasMaxPrice && item.price > validated.maxPrice) {
      continue;
    }
    if (validated.stockFilter === 'in-stock' && !item.inStock) {
      continue;
    }
    if (validated.stockFilter === 'low-stock' && !item.lowStock) {
      continue;
    }
    if (validated.stockFilter === 'out-of-stock' && item.inStock) {
      continue;
    }
    if (hasSearch && !item.searchBlob.includes(searchLower)) {
      continue;
    }

    matched.push(item);
    if (item.inStock) {
      inStockCount++;
    } else {
      outOfStockCount++;
    }
    if (item.lowStock) {
      lowStockCount++;
    }
    totalStockUnits += item.stock;
    priceSum += item.price;
    totalInventoryValue += item.inventoryValue;
    ratingSum += item.rating;
  }

  // Sort matched subset
  switch (validated.sortBy) {
    case 'price-asc':
      matched.sort((a, b) => a.price - b.price || a.id - b.id);
      break;
    case 'price-desc':
      matched.sort((a, b) => b.price - a.price || a.id - b.id);
      break;
    case 'stock-desc':
      matched.sort((a, b) => b.stock - a.stock || a.id - b.id);
      break;
    case 'rating-desc':
      matched.sort((a, b) => b.rating - a.rating || b.unitsSold - a.unitsSold);
      break;
    case 'name-asc':
      matched.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
      break;
    case 'sku-asc':
    default:
      // Records are already generated in sku-asc order; skip redundant sort when default
      break;
  }

  const totalMatched = matched.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / validated.pageSize));

  if (options.strictPageBounds) {
    validatePageNumber(validated.page, totalPages);
  }

  const currentPage = Math.min(validated.page, totalPages);
  const startIndex = (currentPage - 1) * validated.pageSize;
  const endIndex = Math.min(startIndex + validated.pageSize, totalMatched);
  const pageItems = matched.slice(startIndex, endIndex);

  const filterAndKpiMs = performance.now() - start;

  return {
    items: pageItems,
    matchedCount: totalMatched,
    matchedRecords: matched,
    kpis: {
      totalCatalogRecords: records.length,
      matchingProducts: totalMatched,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      inStockRatePct: totalMatched > 0 ? Math.round((inStockCount / totalMatched) * 1000) / 10 : 0,
      totalStockUnits,
      averagePrice: totalMatched > 0 ? Math.round((priceSum / totalMatched) * 100) / 100 : 0,
      totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
      averageRating: totalMatched > 0 ? Math.round((ratingSum / totalMatched) * 100) / 100 : 0,
    },
    pagination: {
      page: currentPage,
      pageSize: validated.pageSize,
      totalPages,
      startRow: totalMatched === 0 ? 0 : startIndex + 1,
      endRow: endIndex,
    },
    normalizedParams: {
      ...validated,
      page: currentPage,
    },
    timing: {
      filterAndKpiMs,
    },
  };
}

/**
 * Executes a deterministic multi-scenario benchmark over 5,000 records.
 * @param {import('./config.js').DEFAULT_CONFIG} config
 * @param {number} iterations
 */
export function runPerformanceBenchmark(config, iterations = 30) {
  const {records, generationMs} = generateCatalogue(config.catalogSize, config);

  const scenarios = [
    {search: '', category: 'All', stockFilter: 'all', maxPrice: null, sortBy: 'sku-asc', pageSize: config.defaultPageSize, page: 1},
    {search: 'anodized', category: 'Studio Audio', stockFilter: 'in-stock', maxPrice: 1200, sortBy: 'price-asc', pageSize: config.defaultPageSize, page: 1},
    {search: 'brass', category: 'All', stockFilter: 'all', maxPrice: 900, sortBy: 'price-desc', pageSize: 50, page: 1},
    {search: '', category: 'Precision Hardware', stockFilter: 'low-stock', maxPrice: 600, sortBy: 'rating-desc', pageSize: 25, page: 1},
    {search: 'oak', category: 'Workspace Furniture', stockFilter: 'in-stock', maxPrice: 2500, sortBy: 'name-asc', pageSize: 25, page: 1},
  ];

  const durations = [];
  for (let i = 0; i < iterations; i++) {
    const scenario = scenarios[i % scenarios.length];
    const result = queryCatalogue(records, scenario, config);
    durations.push(result.timing.filterAndKpiMs);
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));

  return {
    recordCount: records.length,
    iterations,
    generationMs: Number(generationMs.toFixed(3)),
    avgFilterKpiMs: Number((sum / sorted.length).toFixed(3)),
    minFilterKpiMs: Number(sorted[0].toFixed(3)),
    p95FilterKpiMs: Number(sorted[p95Index].toFixed(3)),
    maxFilterKpiMs: Number(sorted[sorted.length - 1].toFixed(3)),
  };
}
