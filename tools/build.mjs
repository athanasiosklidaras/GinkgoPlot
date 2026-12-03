import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { gzipSync, gunzipSync } from 'zlib';
import { rebuildSpectrumLibrary } from '../lib/library.mjs';
import { relativePath, sha256, spectrumFiles } from './library.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const clean = process.argv.includes('--clean');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const spectraDirectory = path.join(root, 'spectra');
const presets = JSON.parse(read('tools/presets.json'));
const sourceRecords = JSON.parse(read('tools/spectrum-sources.json'));
const folders = [];
const unsupported = [];
let files = [...spectrumFiles(spectraDirectory, dir => folders.push(relativePath(spectraDirectory, dir)), file => unsupported.push(file)), ...unsupported];
let previous = {};
if (!clean) {
try {
  const html = read('GinkgoPlot.html');
  const payload = html.match(/id="library-data"[^>]*>([^<]+)/)?.[1];
  if (payload) previous = JSON.parse(gunzipSync(Buffer.from(payload, 'base64')));
} catch (error) { if (error.code !== 'ENOENT') console.warn('Previous library could not be read; rebuilding from sources and frozen examples.'); }
}
const frozen = path.join(root, 'tools/example-spectra.json.gz');
const policyPath = path.join(root, 'release-policy.json');
const releasePolicy = fs.existsSync(policyPath) ? JSON.parse(fs.readFileSync(policyPath, 'utf8')) : null;
if (clean && releasePolicy) files = files.filter(file => !relativePath(spectraDirectory, file).startsWith('added spectra/'));
const archives = { ...previous.archives, ...(fs.existsSync(frozen) ? JSON.parse(gunzipSync(fs.readFileSync(frozen))) : {}) };
const bundle = await rebuildSpectrumLibrary(files.map(file => ({ path: relativePath(spectraDirectory, file), read: () => fs.promises.readFile(file) })), {
  previous: { ...previous, archives, presets, ...(releasePolicy ? { releaseExclusions: releasePolicy.excludedSpectra } : {}) }, sourceRecords, digest: sha256,
});
if (clean) bundle.report.updatedAt = 0;
bundle.folders = [...new Set([...bundle.folders, ...folders])].sort();
const { catalog, report: { skipped } } = bundle;
const notices = new Set(bundle.report.issues.filter(issue => issue.level === 'notice').map(issue => issue.path)).size;
for (const issue of bundle.report.issues) console.warn(`${issue.level === 'error' ? 'Skipped' : 'Notice'} ${issue.path}: ${issue.message}`);

const libraries = ['lib/spectra.mjs', 'lib/library.mjs', 'lib/disk-library.mjs', 'lib/instruments.mjs', 'lib/convolution.mjs', 'lib/parameter-catalog.mjs', 'lib/parameter-blue-kernel.mjs', 'lib/parameters.mjs', 'lib/chart.mjs', 'lib/projects.mjs', 'lib/ginkgo.mjs', 'app.mjs'];
const scripts = libraries.map(file => read(file)
  .replace(/^import [^\n]+\r?\n/gm, '')
  .replace(/^export (?=(?:async )?function |const )/gm, '')).join('\n');
const data = gzipSync(JSON.stringify(bundle)).toString('base64');
const font = fs.readFileSync(path.join(root, 'assets/DejaVuSans.ttf')).toString('base64');
const fontLicense = read('assets/DejaVu-LICENSE.txt').replace(/\*\//g, '* /');
const chartFont = `/*\n${fontLicense}\n*/\n@font-face {
  font-family: "Ginkgo DejaVu Sans";
  src: url(data:font/ttf;base64,${font}) format("truetype");
}`;
const ginkgo = fs.readFileSync(path.join(root, 'assets/ginkgo-peek.png')).toString('base64');
const ginkgoArtwork = fs.readdirSync(path.join(root, 'assets'))
  .filter(file => /\.png$/i.test(file) && file !== 'ginkgo-peek.png')
  .sort()
  .map(file => 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'assets', file)).toString('base64'));
const licensePath = path.join(root, 'LICENSE.md');
const licenseNotice = fs.existsSync(licensePath) ? `\n<!--\n${read('LICENSE.md').replaceAll('--', '—')}\n-->` : '';
const html = read('tools/app-template.html')
  .replace('<!doctype html>', '<!doctype html>' + licenseNotice)
  .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>\n${chartFont}\n${read('styles.css')}\n</style>`)
  .replace('<script type="module" src="/app.mjs"></script>', () => `<script id="library-data" type="application/octet-stream">${data}</script>\n<script id="ginkgo-portrait" type="application/octet-stream">${ginkgo}</script>\n<script id="ginkgo-artwork" type="application/json">${JSON.stringify(ginkgoArtwork)}</script>\n<script type="module">\n${scripts}\n</script>`);
const output = path.join(root, 'GinkgoPlot.html');
const temp = output + '.' + process.pid + '.tmp';
try {
  fs.writeFileSync(temp, html, { flag: 'wx' });
  fs.renameSync(temp, output);
} finally {
  if (fs.existsSync(temp)) fs.unlinkSync(temp);
}
console.log(`Built GinkgoPlot.html with ${presets.length} presets and ${catalog.length} bundled spectra.`);
console.log(`Library update: ${skipped} file(s) skipped; ${notices} spectrum/spectra with import notices.`);
if (skipped) {
  console.warn('PARTIAL UPDATE: skipped files are absent from the rebuilt library. Fix or convert them using the messages above, then run the updater again.');
  process.exitCode = 2;
}
