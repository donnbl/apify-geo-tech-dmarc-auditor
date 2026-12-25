import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeDomain } from '../src/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const storageDir = path.join(rootDir, 'storage');
const inputPath = path.join(storageDir, 'key_value_stores', 'default', 'INPUT.json');
const datasetDir = path.join(storageDir, 'datasets', 'default');

// 1. Unit assertions for domain normalization
assert.equal(normalizeDomain('https://www.dprime.org/tools/html-editor/'), 'dprime.org');
assert.equal(normalizeDomain('STRIPE.COM'), 'stripe.com');
assert.equal(normalizeDomain('not a domain'), null);
assert.equal(normalizeDomain(''), null);

// 2. Clean storage & write E2E INPUT.json
fs.rmSync(storageDir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(inputPath), { recursive: true });
fs.writeFileSync(
  inputPath,
  JSON.stringify(
    {
      domains: ['https://www.dprime.org/', 'stripe.com', 'example.com'],
      concurrency: 3,
      timeoutMs: 12000,
      checkContactPage: true,
    },
    null,
    2,
  ),
);

// 3. Execute real actor entrypoint
console.log('Running local E2E Actor test via src/main.js...');
execFileSync(process.execPath, [path.join(rootDir, 'src', 'main.js')], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, APIFY_LOCAL_STORAGE_DIR: storageDir },
});

// 4. Inspect & assert dataset outputs
assert.ok(fs.existsSync(datasetDir), 'Dataset directory must exist');
const files = fs
  .readdirSync(datasetDir)
  .filter((f) => f.endsWith('.json'))
  .sort();
assert.equal(files.length, 3, `Expected 3 dataset items, found ${files.length}`);

const records = files.map((f) => JSON.parse(fs.readFileSync(path.join(datasetDir, f), 'utf8')));
const byDomain = Object.fromEntries(records.map((r) => [r.domain, r]));

for (const d of ['dprime.org', 'stripe.com', 'example.com']) {
  const rec = byDomain[d];
  assert.ok(rec, `Missing record for ${d}`);
  assert.equal(rec.httpStatus, 200, `${d} expected HTTP 200, got ${rec.httpStatus}`);
  assert.equal(typeof rec.geoScore, 'number');
  assert.equal(typeof rec.leadOpportunityScore, 'number');
  assert.ok(Array.isArray(rec.salesOpportunities), `${d} salesOpportunities must be array`);
  assert.ok(typeof rec.sslDaysRemaining === 'number' && rec.sslDaysRemaining > 0, `${d} sslDaysRemaining must be > 0`);
}

console.log('\n=== E2E SUMMARY ===');
for (const r of records) {
  console.log(
    JSON.stringify(
      {
        domain: r.domain,
        httpStatus: r.httpStatus,
        geoScore: r.geoScore,
        leadOpportunityScore: r.leadOpportunityScore,
        hasLlmsTxt: r.hasLlmsTxt,
        schemaTypes: r.schemaTypes,
        dmarcPolicy: r.dmarcPolicy,
        spfPolicy: r.spfPolicy,
        emailProvider: r.emailProvider,
        sslDaysRemaining: r.sslDaysRemaining,
        techStack: r.techStack,
        emailsFound: r.emailsFound,
        topSalesHook: r.topSalesHook,
      },
      null,
      2,
    ),
  );
}

console.log('\nALL E2E ASSERTIONS PASSED!');
