import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const browser = process.argv.includes('--browser');
const tests = browser ? ['spectra/v02-browser-test.mjs', 'spectra/browser-test.mjs', 'library/browser-test.mjs', 'library/refresh-browser-test.mjs', 'markers/browser-test.mjs', 'saving/browser-test.mjs', 'convolution/browser-test.mjs', 'parameters/browser-test.mjs']
  : ['spectra/smoothing-test.mjs', 'spectra/test.mjs', 'library/test.mjs', 'library/refresh-test.mjs', 'library/release-test.mjs', 'saving/test.mjs', 'convolution/test.mjs', 'parameters/test.mjs'];
for (const test of tests) {
  console.log(`\nRunning ${test}`);
  const result = spawnSync(process.execPath, [path.join(root, 'tools', test), ...(process.env.GINKGOPLOT_PLAYWRIGHT_PATH && browser ? [process.env.GINKGOPLOT_PLAYWRIGHT_PATH] : [])], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log(`\nPassed ${tests.length} ${browser ? 'browser' : 'unit/regression'} suites.`);
