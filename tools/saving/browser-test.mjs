// node tools/saving/browser-test.mjs [absolute path to playwright]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const html = fs.readFileSync(path.resolve('GinkgoPlot.html'));
const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(req.url === '/blank' ? '<html></html>' : html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const context = await browser.newContext({ viewport: { width: 1500, height: 1100 }, acceptDownloads: true });
const output = path.resolve('tools/saving/test-output');
fs.mkdirSync(output, { recursive: true });
await context.addInitScript(() => {
  window.__picks = 0;
  window.showSaveFilePicker = async options => {
    window.__picks++;
    window.__pickerOptions = options;
    if (window.__cancelSave) throw new DOMException('Cancelled', 'AbortError');
    const root = await navigator.storage.getDirectory();
    const name = window.__targetFile || sessionStorage.getItem('test-project-file') || 'working.ginkgo.json';
    const handle = await root.getFileHandle(name, { create: true });
    sessionStorage.setItem('test-project-file', name);
    return {
      name: handle.name,
      getFile: () => handle.getFile(),
      createWritable: async () => {
        if (window.__writeError) throw new DOMException('Permission denied', 'NotAllowedError');
        const writable = await handle.createWritable();
        return {
          write: async data => { if (window.__delayWrite) await new Promise(resolve => { window.__continueWrite = resolve; }); await writable.write(data); },
          close: () => writable.close(), abort: () => writable.abort(),
        };
      },
    };
  };
  window.showOpenFilePicker = async () => {
    const root = await navigator.storage.getDirectory();
    return [await root.getFileHandle(sessionStorage.getItem('test-project-file') || 'working.ginkgo.json')];
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (window.__failRecovery && this.name === 'recoveries') throw new Error('Recovery storage full');
    return put.apply(this, args);
  };
});
const page = await context.newPage(), errors = [];
page.on('pageerror', error => errors.push(error.message));
const ready = async p => p.waitForFunction(() => document.getElementById('plot-summary')?.textContent.includes('visible'));
async function title(text) {
  await page.locator('#tab-plot').click();
  await page.locator('[data-setting="title"]').fill(text);
  await page.locator('[data-setting="title"]').blur();
}
async function records(store = 'presets') {
  return page.evaluate(store => new Promise((resolve, reject) => {
    const request = indexedDB.open('GinkgoPlot.library');
    request.onsuccess = () => {
      const db = request.result, read = db.transaction(store).objectStore(store).getAll();
      read.onsuccess = () => { resolve(read.result); db.close(); };
      read.onerror = () => reject(read.error);
    };
  }), store);
}
async function savedFile(name) {
  return page.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(name || sessionStorage.getItem('test-project-file'));
    return JSON.parse(await (await handle.getFile()).text());
  }, name);
}
async function waitSaved() { await page.waitForFunction(() => !document.getElementById('save-project').disabled); }
async function newPlot() { await page.locator('#new-plot').click(); await page.waitForFunction(() => document.getElementById('project-title').textContent === 'Untitled plot'); }
try {
  await page.goto(url); await ready(page);
  assert((await page.locator('#spectrum-rows .stack').count()) > 0);
  assert.equal(await page.locator('#presets').inputValue(), 'acid-sulfates');
  assert.equal(await page.locator('#presets option').first().textContent(), 'New plot');
  assert.equal(await page.locator('#presets optgroup[label="Examples · Paper 2"] option').count(), 17);
  await page.screenshot({ path: path.join(output, 'first-launch.png'), fullPage: true });
  console.log('PASS first launch opens Acid sulfates; New plot and optional Paper 2 examples remain available.');
  await newPlot();
  assert.equal(await page.locator('#spectrum-rows .stack').count(), 0);
  assert.equal(await page.locator('#save-status').textContent(), 'Browser draft only');

  await page.locator('#spectrum-files').setInputFiles({ name: 'Save test.csv', mimeType: 'text/csv', buffer: Buffer.from('Wavelength (nm),Reflectance\n400,.2\n500,.3\n600,.25') });
  await page.waitForFunction(() => !document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  await title('Initial layout');
  assert.equal(await page.locator('#save-status').textContent(), 'Browser draft only');
  await page.locator('#save-preset').click();
  await page.locator('#preset-name').fill('My plot');
  await page.locator('#confirm-preset').click();
  await page.waitForFunction(() => !document.getElementById('preset-dialog').open);
  assert.equal(await page.locator('#save-status').textContent(), 'Saved in My plots');
  const id = await page.locator('#presets').inputValue();
  await title('Updated layout');
  assert.equal(await page.locator('#save-status').textContent(), 'Plot has unsaved changes');
  await page.keyboard.press('Control+s'); await waitSaved();
  assert.equal((await records()).length, 1);
  assert.equal((await records())[0].project.settings.title, 'Updated layout');
  assert.equal((await records())[0].id, id);
  assert.equal(await page.evaluate(() => window.__picks), 0);
  assert.equal(await page.locator('#save-status').textContent(), 'Saved in My plots');
  await page.locator('#save-preset').click();
  assert.equal(await page.locator('#replace-preset-label').isVisible(), true);
  assert.equal(await page.locator('#confirm-preset').isDisabled(), true);
  await page.locator('#replace-preset').check();
  await page.locator('#confirm-preset').click();
  await page.waitForFunction(() => !document.getElementById('preset-dialog').open);
  assert.equal((await records()).length, 1);
  assert.equal((await records())[0].imports.length, 1);
  await page.reload(); await ready(page);
  assert.equal(await page.locator('#presets').inputValue(), id);
  assert.equal(await page.locator('#save-status').textContent(), 'Saved in My plots');
  console.log('PASS named plots update in place with Ctrl+S, explicitly replace duplicate names, and persist imports across reload.');

  await title('Recover these edits');
  await newPlot();
  let drafts = await records('recoveries');
  assert(drafts.some(item => item.project.settings.title === 'Recover these edits' && item.imports.length === 1));
  await page.reload(); await ready(page);
  const recovery = (await records('recoveries')).find(item => item.project.settings.title === 'Recover these edits');
  await page.locator('#presets').selectOption(recovery.id);
  await page.waitForFunction(() => document.getElementById('project-title').textContent === 'Recover these edits');
  assert.equal(await page.locator('#spectrum-rows .stack').count(), 1);
  assert.equal(await page.locator('#presets').inputValue(), '');
  await page.evaluate(() => { window.__failRecovery = true; });
  await title('Recovery failure keeps workspace');
  await page.locator('#new-plot').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Could not preserve'));
  assert.equal(await page.locator('#project-title').textContent(), 'Recovery failure keeps workspace');
  await page.evaluate(() => { window.__failRecovery = false; });
  console.log('PASS switching preserves recoverable edits and imports across reload; failed recovery storage leaves the workspace intact.');

  await page.locator('#save-project').click(); await waitSaved();
  assert.match(await page.locator('#save-status').textContent(), /^Saved: working/);
  assert.equal((await savedFile()).project.settings.title, 'Recovery failure keeps workspace');
  assert.equal((await savedFile()).imports.length, 1);
  await title('File overwritten');
  const picks = await page.evaluate(() => window.__picks);
  await page.keyboard.press('Control+s'); await waitSaved();
  assert.equal(await page.evaluate(() => window.__picks), picks);
  assert.equal((await savedFile()).project.settings.title, 'File overwritten');
  await page.locator('#undo').click();
  assert.equal(await page.locator('#save-status').textContent(), 'File has unsaved changes');
  assert.match(await page.locator('#save-project').getAttribute('title'), /working.ginkgo.json/);
  await page.locator('#redo').click();
  assert.match(await page.locator('#save-status').textContent(), /^Saved: working/);
  await page.evaluate(() => { window.__cancelSave = true; });
  await page.keyboard.press('Control+Shift+s'); await waitSaved();
  assert.equal((await savedFile()).project.settings.title, 'File overwritten');
  await page.evaluate(() => { window.__cancelSave = false; window.__targetFile = 'second.ginkgo.json'; });
  await page.keyboard.press('Control+Shift+s'); await waitSaved();
  assert.match(await page.locator('#save-status').textContent(), /second.ginkgo.json/);
  await title('Second file update');
  await page.locator('#save-project').click(); await waitSaved();
  assert.equal((await savedFile('second.ginkgo.json')).project.settings.title, 'Second file update');
  assert.equal((await savedFile('working.ginkgo.json')).project.settings.title, 'File overwritten');
  await page.locator('#undo').click();
  assert.equal(await page.locator('#save-status').textContent(), 'File has unsaved changes');
  assert.match(await page.locator('#save-project').getAttribute('title'), /second.ginkgo.json/);
  await page.locator('#redo').click();
  assert.match(await page.locator('#save-status').textContent(), /^Saved: second/);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory(), handle = await root.getFileHandle('second.ginkgo.json');
    const writable = await handle.createWritable(); await writable.write('pre-existing file contents'); await writable.close();
  });
  await page.keyboard.press('Control+Shift+s'); await waitSaved();
  assert.equal((await savedFile('second.ginkgo.json')).project.settings.title, 'Second file update');
  await page.evaluate(() => { window.__writeError = true; });
  await title('Failed write');
  await page.locator('#save-project').click(); await waitSaved();
  assert.equal((await savedFile()).project.settings.title, 'Second file update');
  assert.equal(await page.locator('#save-status').textContent(), 'File has unsaved changes');
  assert.match(await page.locator('#toast').textContent(), /not saved.*Permission denied/);
  await page.evaluate(() => { window.__writeError = false; window.__delayWrite = true; });
  await page.locator('#save-project').click();
  await page.waitForFunction(() => typeof window.__continueWrite === 'function');
  await title('Edited during save');
  await page.evaluate(() => { window.__delayWrite = false; window.__continueWrite(); });
  await waitSaved();
  assert.equal((await savedFile()).project.settings.title, 'Failed write');
  assert.equal(await page.locator('#save-status').textContent(), 'File has unsaved changes');
  await page.keyboard.press('Control+s'); await waitSaved();
  assert.equal((await savedFile()).project.settings.title, 'Edited during save');
  await page.reload(); await ready(page);
  assert.equal(await page.locator('#save-status').textContent(), 'Browser draft only');
  await page.locator('#open-project').click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Project opened'));
  assert.match(await page.locator('#save-status').textContent(), /^Saved: second/);
  await title('Opened file edited');
  await page.keyboard.press('Control+s'); await waitSaved();
  assert.equal((await savedFile()).project.settings.title, 'Opened file edited');
  await page.screenshot({ path: path.join(output, 'saved-file.png'), fullPage: true });
  console.log('PASS real browser-private file writes overwrite the connected file; Save as, cancellation, permission errors, edits during save and reconnecting files behave correctly.');

  await newPlot();
  for (let i = 0; i < 22; i++) { await title(`Recent ${i}`); await newPlot(); }
  drafts = await records('recoveries');
  assert.equal(drafts.length, 20);
  assert(drafts.some(item => item.project.settings.title === 'Recent 21'));
  assert(!drafts.some(item => item.project.settings.title === 'Recent 0'));
  assert.equal((await records()).length, 1);
  await page.locator('#presets').selectOption(id);
  await page.waitForFunction(id => document.getElementById('presets').value === id && document.querySelectorAll('#spectrum-rows .stack').length === 1, id);
  assert.equal(await page.locator('#save-status').textContent(), 'Saved in My plots');
  await page.setViewportSize({ width: 900, height: 850 });
  await page.screenshot({ path: path.join(output, 'saving-narrow.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  assert.equal(await page.locator('#update-preset').evaluate(button => button.getBoundingClientRect().right <= document.querySelector('.studio').getBoundingClientRect().right), true);
  assert.deepEqual(errors, []);
  console.log('PASS recent drafts are capped at 20 without deleting named plots; controls fit the narrow layout.');

  const fallback = await browser.newContext();
  await fallback.addInitScript(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; });
  const other = await fallback.newPage();
  other.on('pageerror', error => errors.push(error.message));
  await other.goto(url + '/blank');
  await other.evaluate(() => localStorage.setItem('ginkgoplot.workspace.v1', JSON.stringify({ name: 'Old draft', presetId: '', settings: { title: 'Old draft restored' }, spectra: [], bands: [] })));
  await other.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('GinkgoPlot.library', 2);
    request.onupgradeneeded = () => { request.result.createObjectStore('spectra', { keyPath: 'id' }); request.result.createObjectStore('presets', { keyPath: 'id' }).createIndex('nameKey', 'nameKey', { unique: true }); };
    request.onsuccess = () => {
      const db = request.result, transaction = db.transaction('presets', 'readwrite');
      transaction.objectStore('presets').add({ id: 'user-legacy', name: 'Legacy preset', nameKey: 'legacy preset', imports: [], project: { name: 'Legacy preset', presetId: 'user-legacy', settings: {}, spectra: [], bands: [] } });
      transaction.oncomplete = () => { db.close(); resolve(); }; transaction.onerror = () => reject(transaction.error);
    };
  }));
  await other.goto(url); await ready(other);
  assert.equal(await other.locator('#project-title').textContent(), 'Old draft restored');
  assert.equal(await other.locator('#presets option[value="user-legacy"]').textContent(), 'Legacy preset');
  await other.locator('#save-project').click();
  assert.equal(await other.locator('#preset-dialog').isVisible(), true);
  await other.locator('#preset-name').fill('Fallback save');
  await other.locator('#confirm-preset').click();
  await other.waitForFunction(() => !document.getElementById('preset-dialog').open);
  assert.equal(await other.locator('#save-status').textContent(), 'Saved in My plots');
  await other.locator('#save-options').click();
  const download = other.waitForEvent('download');
  await other.locator('#save-file-as').click();
  assert.match((await download).suggestedFilename(), /\.ginkgo\.json$/);
  await other.locator('#project-file').setInputFiles({ name: 'portable.ginkgo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'GinkgoPlot', version: 3, project: { name: 'Portable plot', presetId: 'user-from-another-browser', settings: { title: 'Portable from elsewhere' }, spectra: [], bands: [] }, imports: [] })) });
  await other.waitForFunction(() => document.getElementById('toast').textContent.includes('Project opened'));
  assert.equal(await other.locator('#presets').inputValue(), '');
  assert.equal(await other.locator('#project-title').textContent(), 'Portable from elsewhere');
  assert.deepEqual(errors, []);
  await fallback.close();
  console.log('PASS browsers without file pickers retain named saves and project downloads; existing v2 personal presets migrate intact.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
