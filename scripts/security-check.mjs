import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig} from '../src/config.js';
import {assertNoSecretsInObject} from '../src/security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const failures = [];

function checkZeroRuntimeDeps() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const runtimeDeps = Object.keys(pkg.dependencies ?? {});
  if (runtimeDeps.length > 0) {
    failures.push(`Expected 0 runtime dependencies in package.json, found: ${runtimeDeps.join(', ')}`);
  }
}

function checkUnsafeDomPatterns() {
  const srcDir = path.join(rootDir, 'src');
  const bannedPatterns = [
    {name: 'innerHTML', regex: /\.innerHTML\b/},
    {name: 'outerHTML', regex: /\.outerHTML\b/},
    {name: 'insertAdjacentHTML', regex: /\.insertAdjacentHTML\b/},
    {name: 'document.write', regex: /document\.write\s*\(/},
    {name: 'eval', regex: /\beval\s*\(/},
    {name: 'new Function', regex: /\bnew\s+Function\s*\(/},
  ];
  for (const entry of fs.readdirSync(srcDir, {withFileTypes: true})) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) {
      continue;
    }
    const content = fs.readFileSync(path.join(srcDir, entry.name), 'utf8');
    for (const pat of bannedPatterns) {
      if (pat.regex.test(content)) {
        failures.push(`Unsafe DOM/execution pattern "${pat.name}" detected in src/${entry.name}`);
      }
    }
  }
}

function checkSecretsAcrossFiles() {
  const secretTokenRegexes = [
    /AIza[0-9A-Za-z_-]{20,}/,
    /\bsk-[A-Za-z0-9_-]{20,}/,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  ];

  const scanTargets = [
    'server.mjs',
    'index.html',
    '.env.example',
    'config/catalogue.config.json',
    ...fs.readdirSync(path.join(rootDir, 'src')).map((f) => path.join('src', f)),
  ];

  for (const rel of scanTargets) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    for (const rx of secretTokenRegexes) {
      if (rx.test(content)) {
        failures.push(`Hardcoded credential pattern matched in ${rel}`);
      }
    }
  }

  // Validate external config JSON and .env.example keys/values
  const cfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'config/catalogue.config.json'), 'utf8'));
  validateConfig(cfg);

  const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
  const envMap = {};
  for (const line of envExample.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      envMap[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
    }
  }
  assertNoSecretsInObject(envMap, '.env.example');
}

function checkLeastPrivilegeConfigs() {
  const dockerfile = fs.readFileSync(path.join(rootDir, 'Dockerfile'), 'utf8');
  if (!/\bUSER\s+node\b/.test(dockerfile)) {
    failures.push('Dockerfile must specify non-root USER node.');
  }
  const compose = fs.readFileSync(path.join(rootDir, 'docker-compose.yml'), 'utf8');
  if (!/127\.0\.0\.1:3000:3000/.test(compose)) {
    failures.push('docker-compose.yml must bind host port to loopback 127.0.0.1.');
  }
  if (!/no-new-privileges:true/.test(compose)) {
    failures.push('docker-compose.yml must enforce no-new-privileges:true.');
  }
  const ci = fs.readFileSync(path.join(rootDir, '.github/workflows/ci.yml'), 'utf8');
  if (!/contents:\s*read/.test(ci)) {
    failures.push('.github/workflows/ci.yml must enforce minimal contents: read permissions.');
  }
}

checkZeroRuntimeDeps();
checkUnsafeDomPatterns();
checkSecretsAcrossFiles();
checkLeastPrivilegeConfigs();

if (failures.length > 0) {
  console.error('Security verification failed:');
  for (const item of failures) {
    console.error(` - ${item}`);
  }
  process.exit(1);
}

console.log('Security verification passed: zero secrets, zero runtime deps, safe DOM, least-privilege configs.');
