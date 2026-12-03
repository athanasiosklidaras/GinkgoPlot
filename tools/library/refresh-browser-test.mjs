// Uses real browser-private directory/file handles; substitutes only the folder picker.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { rebuildSpectrumLibrary, replaceLibraryPayload } from '../../lib/library.mjs';
import { DEFAULT_SETTINGS } from '../../lib/spectra.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const source = 'Wavelength (nm),Reflectance\n400,.2\n500,.3';
const other = 'Wavelength (nm),Reflectance\n400,.4\n500,.5';
const bundle = await rebuildSpectrumLibrary([{ path: 'spacecraft spectra/Example/source.csv', read: async () => Buffer.from(source) }], { digest: bytes => createHash('sha256').update(bytes).digest('hex') });
const originalId = bundle.catalog[0].id;
bundle.presets = [{ id: 'fixture-example', name: 'Fixture example', settings: DEFAULT_SETTINGS, spectra: [{ id: originalId, label: 'Original example', color: '#537446', style: '-', lineWidth: 1.6, offset: 0, visible: true, co2Eligible: true }], bands: [] }];
const app = replaceLibraryPayload(fs.readFileSync(path.resolve('GinkgoPlot.html'), 'utf8'), gzipSync(JSON.stringify(bundle)).toString('base64'));
let updated = app;
const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(req.url === '/updated' ? updated : app); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const context = await browser.newContext({ viewport: { width: 1500, height: 1100 }, acceptDownloads: true });
await context.addInitScript(() => {
  window.__directoryPicks = 0;
  window.showDirectoryPicker = async () => {
    window.__directoryPicks++;
    if (window.__cancelFolder) throw new DOMException('Cancelled', 'AbortError');
    return (await navigator.storage.getDirectory()).getDirectoryHandle('app', { create: true });
  };
  const create = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = function (...args) {
    if (window.__failAppWrite && this.name === 'GinkgoPlot.html') throw new DOMException('App file is read-only', 'NotAllowedError');
    return create.apply(this, args);
  };
});
const page = await context.newPage(), errors = [];
page.on('pageerror', error => errors.push(error.message));
const output = path.resolve('tools/library/test-output'); fs.mkdirSync(output, { recursive: true });
const ready = async p => p.waitForFunction(() => document.getElementById('plot-summary')?.textContent.includes('visible'));
async function write(relative, text) {
  await page.evaluate(async ({ relative, text }) => {
    let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('app', { create: true });
    const parts = relative.split('/');
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part, { create: true });
    const handle = await directory.getFileHandle(parts[parts.length - 1], { create: true });
    const writable = await handle.createWritable(); await writable.write(text); await writable.close();
  }, { relative, text });
}
async function read(relative) {
  return page.evaluate(async relative => {
    let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('app');
    const parts = relative.split('/');
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
    return (await (await directory.getFileHandle(parts[parts.length - 1])).getFile()).text();
  }, relative);
}
async function refresh() {
  await page.locator('#refresh-library').click();
  await page.waitForFunction(() => document.getElementById('library-report').open && !document.getElementById('refresh-library').disabled);
}
async function closeReport() { await page.locator('#close-library-report').click(); }
function packed(html) { return JSON.parse(gunzipSync(Buffer.from(html.match(/id="library-data"[^>]*>([^<]+)/)[1], 'base64'))); }
try {
  await page.goto(url); await ready(page);
  assert.match(await page.locator('#library-storage-status').textContent(), /stored in this browser/);
  await write('GinkgoPlot.html', app);
  await write('spectra/spacecraft spectra/Example/source.csv', source);
  await write('spectra/laboratory spectra/Group/good.csv', other);
  await write('spectra/bad.xlsx', 'spreadsheet');
  await write('spectra/broken.csv', 'Wavelength,A,B\n400,.2,.3\n500,.3,.4');
  await refresh();
  assert.match(await page.locator('#library-report-summary').textContent(), /2 spectra loaded.*2 skipped.*saved in GinkgoPlot.html/);
  assert.match(await page.locator('#library-report-list').textContent(), /bad.xlsx: Skipped.*Unsupported file format/);
  assert.match(await page.locator('#library-report-list').textContent(), /broken.csv: Skipped.*multiple sample/);
  assert.match(await page.locator('#library-storage-status').textContent(), /Disk library connected/);
  let saved = packed(await read('GinkgoPlot.html'));
  assert.equal(saved.catalog.length, 2);
  await page.screenshot({ path: path.join(output, 'refresh-report.png'), fullPage: true });
  await closeReport();
  await write('spectra/spacecraft spectra/Example/source.csv', 'Wavelength (nm),Reflectance\n400,.25\n500,.3');
  await refresh();
  saved = packed(await read('GinkgoPlot.html'));
  assert(saved.archives[originalId]);
  assert(saved.catalog.some(entry => entry.rawFile.endsWith('source.csv') && entry.id !== originalId));
  assert.match(await page.locator('#library-report-list').textContent(), /archived original/);
  await closeReport();
  await page.locator('#presets').selectOption('fixture-example');
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length === 1);
  assert.equal(await page.locator('#plot-overlay').isHidden(), true);
  assert.match(await page.locator('#plot-status').getAttribute('title'), /archived source copy/);
  await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('app');
    const spectra = await root.getDirectoryHandle('spectra'), spacecraft = await spectra.getDirectoryHandle('spacecraft spectra'), folder = await spacecraft.getDirectoryHandle('Example');
    await folder.removeEntry('source.csv');
  });
  await refresh();
  saved = packed(await read('GinkgoPlot.html'));
  assert.equal(saved.catalog.length, 1); assert(saved.archives[originalId]);
  assert.equal(await page.locator('#plot-overlay').isHidden(), true);
  await closeReport();
  assert.equal(await page.evaluate(() => window.__directoryPicks), 1);
  console.log('PASS Refresh writes the app library without Node, reports bad files, reuses its folder connection, and preserves examples after source edits and deletions.');

  await page.locator('#folder-filter').selectOption('laboratory spectra/Group');
  await page.locator('#spectrum-files').setInputFiles({ name: 'good.csv', mimeType: 'text/csv', buffer: Buffer.from('Wavelength (nm),Reflectance\n400,.8\n500,.9') });
  await page.waitForFunction(() => document.getElementById('library-report').open && !document.getElementById('import-spectrum').disabled);
  assert.equal(await read('spectra/laboratory spectra/Group/good.csv'), other);
  assert.match(await read('spectra/laboratory spectra/Group/good (2).csv'), /400,.8/);
  assert.match(await page.locator('#library-report-list').textContent(), /Renamed on import/);
  saved = packed(await read('GinkgoPlot.html')); assert.equal(saved.catalog.length, 2);
  await closeReport();
  await page.reload(); await ready(page);
  assert.match(await page.locator('#library-storage-status').textContent(), /Disk library connected/);
  await write('spectra/laboratory spectra/Group/new.csv', source);
  const beforeFailure = await read('GinkgoPlot.html');
  await page.evaluate(() => { window.__failAppWrite = true; });
  await refresh();
  assert.match(await page.locator('#library-report-summary').textContent(), /not refreshed.*read-only.*unchanged/);
  assert.equal(await read('GinkgoPlot.html'), beforeFailure);
  await closeReport();
  await page.locator('#library-refresh-help').evaluate(el => { el.open = true; });
  await page.locator('#library-last-report').click();
  assert.match(await page.locator('#library-report-summary').textContent(), /not refreshed.*read-only/);
  await closeReport();
  await page.locator('#library-refresh-help').evaluate(el => { el.open = false; });
  await page.evaluate(() => { window.__failAppWrite = false; });
  const diskHtml = await read('GinkgoPlot.html'), external = packed(diskHtml);
  external.archives['other-session'] = { entry: { ...bundle.catalog[0], id: 'other-session' }, original: bundle.originals[originalId] };
  await write('GinkgoPlot.html', replaceLibraryPayload(diskHtml, gzipSync(JSON.stringify(external)).toString('base64')));
  await refresh(); await closeReport();
  updated = await read('GinkgoPlot.html');
  assert.equal(packed(updated).catalog.length, 3);
  assert(packed(updated).archives['other-session']);
  console.log('PASS connected Import writes permanent originals without overwriting collisions; remembered connections survive reload and failed app writes leave the previous library intact.');

  const fresh = await browser.newContext();
  const freshPage = await fresh.newPage(); freshPage.on('pageerror', error => errors.push(error.message));
  await freshPage.goto(url + '/updated'); await ready(freshPage);
  assert.equal(await freshPage.locator('#library-count').textContent(), '3 spectra');
  await freshPage.locator('#presets').selectOption('fixture-example');
  await freshPage.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length === 1);
  assert.equal(await freshPage.locator('#plot-overlay').isHidden(), true);
  await fresh.close();
  console.log('PASS the updated app contains the library and archived examples in a fresh browser context with no cached imports or settings.');

  const fallback = await browser.newContext({ acceptDownloads: true });
  await fallback.addInitScript(() => { window.showDirectoryPicker = undefined; });
  const fallbackPage = await fallback.newPage(); fallbackPage.on('pageerror', error => errors.push(error.message));
  await fallbackPage.goto(url); await ready(fallbackPage);
  const fixture = fs.mkdtempSync(path.join(output, 'refresh-input-'));
  try {
    fs.writeFileSync(path.join(fixture, 'GinkgoPlot.html'), app);
    fs.mkdirSync(path.join(fixture, 'spectra', 'organism spectra', 'Grass'), { recursive: true });
    fs.writeFileSync(path.join(fixture, 'spectra', 'organism spectra', 'Grass', 'leaf.csv'), other);
    await fallbackPage.locator('#library-folder').setInputFiles(fixture);
    await fallbackPage.waitForFunction(() => document.getElementById('library-report').open && !document.getElementById('refresh-library').disabled);
    assert.match(await fallbackPage.locator('#library-report-summary').textContent(), /cannot update GinkgoPlot.html directly/);
    const event = fallbackPage.waitForEvent('download');
    await fallbackPage.locator('#download-library').click();
    const download = await event, stream = await download.createReadStream(), chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    assert.equal(download.suggestedFilename(), 'GinkgoPlot.html');
    assert.equal(packed(Buffer.concat(chunks).toString()).catalog[0].kind, 'organism');
  } finally { assert(path.resolve(fixture).startsWith(output + path.sep)); fs.rmSync(fixture, { recursive: true, force: true }); }
  await fallback.close();
  await page.setViewportSize({ width: 900, height: 850 });
  await page.screenshot({ path: path.join(output, 'refresh-narrow.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  assert.deepEqual(errors, []);
  console.log('PASS read-only browser fallback downloads a permanent updated app; Refresh and Import fit the narrow layout with no browser errors.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
