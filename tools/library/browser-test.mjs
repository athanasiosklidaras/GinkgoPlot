// node tools/library/browser-test.mjs [absolute path to playwright]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const context = await browser.newContext({ viewport: { width: 1500, height: 1100 }, acceptDownloads: true });
await context.addInitScript(() => {
  window.__traceStrokes = [];
  const stroke = CanvasRenderingContext2D.prototype.stroke;
  CanvasRenderingContext2D.prototype.stroke = function (...args) {
    if (this.canvas.id === 'plot') window.__traceStrokes.push({ alpha: this.globalAlpha, color: this.strokeStyle });
    return stroke.apply(this, args);
  };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const output = path.resolve('tools/library/test-output');
fs.mkdirSync(output, { recursive: true });
async function download(format) {
  await page.locator('#export-button').click();
  const event = page.waitForEvent('download');
  await page.locator(`[data-export="${format}"]`).click();
  const stream = await (await event).createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}
const project = async () => JSON.parse(await download('project'));
async function select(name) {
  await page.locator('#search').fill(name);
  await page.locator('.library-row[data-id]').first().click();
  await page.waitForFunction(() => !document.getElementById('add-spectrum').disabled);
}
async function category(name) {
  await page.locator(`#kind-filters [data-kind="${name}"]`).click();
  await page.locator('#search').fill('');
}
async function importFolder(categoryFolder, group, filename, text) {
  const folder = fs.mkdtempSync(path.join(output, 'input-'));
  try {
    const dest = path.join(folder, categoryFolder, group);
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, filename), text);
    await page.locator('#spectrum-folder').setInputFiles(folder);
    await page.waitForFunction(() => !document.getElementById('import-spectrum').disabled);
    assert.match(await page.locator('#import-result-summary').textContent(), /1 spectrum imported\. 0 skipped/);
  } finally {
    assert(path.resolve(folder).startsWith(output + path.sep));
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
try {
  const html = fs.readFileSync(path.resolve('GinkgoPlot.html'), 'utf8');
  const packed = html.match(/id="library-data"[^>]*>([^<]+)/)[1];
  const bundle = JSON.parse(gunzipSync(Buffer.from(packed, 'base64')));
  const organisms = bundle.catalog.filter(entry => entry.paths.some(source => source.startsWith('organism spectra/')));
  assert(organisms.length > 0);
  assert(organisms.every(entry => entry.categories.includes('organism') && entry.projects.length));
  assert(bundle.catalog.every(entry => entry.co2Eligible));
  assert(bundle.catalog.filter(entry => entry.kind === 'planetary').every(entry => entry.projects.length));

  await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
  await page.waitForFunction(() => document.getElementById('plot-summary').textContent.includes('visible'));
  await page.locator('#presets').selectOption('hydrated-sulfates');
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length > 0);
  const initial = await project();
  assert.equal(initial.project.spectra[0].label, bundle.presets.find(p=>p.id==='hydrated-sulfates').spectra[0].label);
  assert.equal(initial.project.spectra[0].co2Eligible, bundle.presets.find(p=>p.id==='hydrated-sulfates').spectra[0].co2Eligible);
  assert.deepEqual(await page.locator('#kind-filters button').allTextContents(), ['All', 'Laboratory', 'Spacecraft', 'Organism', 'Other', 'Browser only']);
  await category('organism');
  assert.equal(await page.locator('#library-count').textContent(), `${organisms.length} spectra`);
  assert((await page.locator('#project-filter option').allTextContents()).includes('Grass'));
  await select('thanos_arm');
  assert.match(await page.locator('#preview-info').textContent(), /Organism.*Group: Thanos Klidaras/);
  await page.locator('#library-refresh-help').evaluate(el => { el.open = true; });
  assert.match(await page.locator('#library-refresh-help').textContent(), /Laboratory labels use the group folder name/);
  await page.screenshot({ path: path.join(output, 'organism-category.png'), fullPage: true });
  await page.locator('#library-refresh-help').evaluate(el => { el.open = false; });
  console.log(`PASS all ${organisms.length} bundled organism spectra have a visible category and collection; saved preset labels are preserved.`);

  await category('planetary');
  assert((await page.locator('#project-filter option').allTextContents()).includes('CRISM type spectra'));
  await page.locator('#new-plot').click();
  await select('Hargraves d.csv');
  await page.locator('#add-spectrum').click();
  let saved = await project();
  assert.equal(saved.project.spectra[0].co2Eligible, true);
  await page.locator('#tab-plot').click();
  await page.evaluate(() => { window.__traceStrokes = []; });
  await page.locator('[data-setting="maskCO2"]').check();
  await page.waitForFunction(() => window.__traceStrokes.some(stroke => stroke.alpha === .15));
  assert.match(await page.locator('#co2-status').textContent(), /1 of 1 visible spectra/);
  assert.match(await download('csv'), /,true,/);
  await page.locator('#tab-spectra').click();
  await page.locator('#spectrum-rows .stack').evaluate(el => { el.open = true; });
  await page.locator('[data-row-field="co2Eligible"]').uncheck();
  assert.doesNotMatch(await download('csv'), /,true,/);
  await page.locator('#tab-plot').click();
  assert.match(await page.locator('#co2-status').textContent(), /0 of 1 visible spectra/);
  await page.locator('#co2-enable-all').click();
  assert.match(await page.locator('#co2-status').textContent(), /1 of 1 visible spectra/);
  await page.locator('#undo').click();
  assert.match(await page.locator('#co2-status').textContent(), /0 of 1 visible spectra/);
  saved = await project();
  assert.equal(saved.project.spectra[0].co2Eligible, false);
  await page.locator('#project-file').setInputFiles({ name: 'saved.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)) });
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Project opened'));
  assert.equal((await project()).project.spectra[0].co2Eligible, false);
  await page.locator('#tab-plot').click();
  await page.locator('#co2-enable-all').click();
  await page.screenshot({ path: path.join(output, 'co2-fade.png'), fullPage: true });
  console.log('PASS Hargraves d.csv fades in the canvas and CSV regardless of filename; per-trace opt-out, enable-all, Undo and saved settings work.');

  const csv = 'Wavelength (nm),Reflectance\n400,.2\n500,.3\n2000,.4\n2100,.3';
  await page.locator('#new-plot').click();
  await importFolder('laboratory spectra', "Mike's samples", 'reference.csv', csv);
  await category('laboratory');
  await select('reference.csv');
  await page.locator('#add-spectrum').click();
  saved = await project();
  assert.equal(saved.project.spectra[0].label, "Mike's samples\n(reference)");
  console.log('PASS laboratory folder-label convention is retained for browser folder imports.');

  await importFolder('spacecraft spectra', 'My observations', 'custom.csv', csv);
  await category('planetary');
  assert((await page.locator('#project-filter option').allTextContents()).includes('My observations'));
  await page.locator('#project-filter').selectOption('My observations');
  assert.equal(await page.locator('#library-count').textContent(), '1 spectrum');
  await importFolder('organism spectra', 'New collection', 'new-leaf.csv', csv);
  await category('organism');
  assert((await page.locator('#project-filter option').allTextContents()).includes('New collection'));
  await page.locator('#project-filter').selectOption('New collection');
  await select('new-leaf.csv');
  await page.locator('#add-spectrum').click();
  saved = await project();
  assert.equal(saved.imports.find(entry => entry.filename === 'new-leaf.csv').category, 'organism');
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length > 0);
  await category('organism');
  assert((await page.locator('#project-filter option').allTextContents()).includes('New collection'));
  await category('imported');
  await page.locator('#search').fill('');
  assert.equal(await page.locator('#library-count').textContent(), '3 spectra');
  console.log('PASS arbitrary spacecraft project names and organism collections filter correctly; imported categories survive reload and remain under Imported.');

  await page.setViewportSize({ width: 900, height: 850 });
  await page.screenshot({ path: path.join(output, 'library-narrow.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  assert.deepEqual(errors, []);
  console.log('PASS category controls fit the narrow layout; no browser errors.');
} finally {
  await browser.close();
}
