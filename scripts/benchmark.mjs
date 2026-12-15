import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {generateCatalogue, queryCatalogue, runPerformanceBenchmark} from '../src/catalog.js';
import {validateConfig} from '../src/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const configPath = path.join(rootDir, 'config/catalogue.config.json');
const config = validateConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')));

const bench = runPerformanceBenchmark(config, 50);

// Measure simulated DOM row formatting / batch assembly time for 25 rows
const {records} = generateCatalogue(config.catalogSize, config);
const queryResult = queryCatalogue(
  records,
  {search: '', category: 'All', stockFilter: 'all', maxPrice: null, sortBy: 'price-desc', pageSize: 25, page: 1},
  config,
);

const rowBuildStart = performance.now();
const rowPayloads = queryResult.items.map((item) => ({
  sku: item.sku,
  name: item.name,
  category: item.category,
  warehouse: item.warehouse,
  stock: String(item.stock),
  price: `$${item.price.toFixed(2)}`,
  value: `$${item.inventoryValue.toFixed(0)}`,
  rating: item.rating.toFixed(1),
}));
const rowSerializationMs = Number((performance.now() - rowBuildStart).toFixed(3));

const report = {
  timestamp: new Date().toISOString(),
  nodeVersion: process.version,
  platform: `${process.platform}/${process.arch}`,
  ...bench,
  pageItemsFormatted: rowPayloads.length,
  rowSerializationMs,
};

console.log(JSON.stringify(report, null, 2));
