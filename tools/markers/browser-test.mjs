import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
await page.addInitScript(() => {
  window.__markerLabels = [];
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
    window.__markerLabels.push({ text: String(text), canvas: this.canvas.id });
    return fillText.call(this, text, ...args);
  };
});
const errors = [];
page.on('pageerror', error => errors.push(error.message));
async function download(format) {
  await page.locator('#export-button').click();
  const event = page.waitForEvent('download');
  await page.locator(`[data-export="${format}"]`).click();
  const stream = await (await event).createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}
try {
  await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
  await page.waitForFunction(() => document.getElementById('plot-summary').textContent.includes('visible'));
  await page.locator('#presets').selectOption('hydrated-sulfates');
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length > 0);
  await page.locator('#tab-bands').click();
  assert.equal(await page.locator('[data-setting="bandLabelDecimals"]').inputValue(), '2');
  assert.equal(await page.locator('#pane-bands h3').textContent(), 'Markers');
  const count = await page.locator('.band-row').count();
  await page.locator('#add-band').click();
  assert.equal(await page.locator('.band-row').count(), count + 1);
  const legacy = JSON.parse((await download('project')).toString());
  legacy.project.settings.bandLabelDecimals = null;
  delete legacy.project.settings.bandLabelAutoPrecision;
  await page.locator('#project-file').setInputFiles({ name: 'old-marker-layout.ginkgo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Project opened'));
  await page.locator('#tab-bands').click();
  assert.equal(await page.locator('[data-setting="bandLabelDecimals"]').inputValue(), '2');
  const beforeDoubleClick = await page.locator('.band-row').count();
  const canvas = page.locator('#plot');
  const box = await canvas.boundingBox();
  await page.evaluate(() => { window.__markerLabels = []; });
  await canvas.dblclick({ position: { x: box.width * .57391, y: box.height * .48273 } });
  await page.waitForFunction(count => document.querySelectorAll('.band-row').length === count + 1, beforeDoubleClick);
  const stored = JSON.parse((await download('project')).toString());
  const newMarker = stored.project.bands.at(-1);
  const expected = newMarker.x.toFixed(2), automatic = String(+newMarker.x.toPrecision(12));
  assert.notEqual(expected, automatic);
  assert.equal(newMarker.label, '');
  assert(await page.evaluate(text => window.__markerLabels.some(item => item.canvas === 'plot' && item.text === text), expected));
  assert(!await page.evaluate(text => window.__markerLabels.some(item => item.canvas === 'plot' && item.text === text), automatic));
  await page.evaluate(() => { window.__markerLabels = []; });
  await download('png');
  assert(await page.evaluate(text => window.__markerLabels.some(item => item.canvas === '' && item.text === text), expected));
  assert(!await page.evaluate(text => window.__markerLabels.some(item => item.canvas === '' && item.text === text), automatic));
  console.log('PASS legacy Auto defaults migrate to 2; an actual double-clicked marker renders two decimals on the plot and exported PNG without rounding its wavelength.');
  await page.locator('[data-setting="bandLabelDecimals"]').fill('');
  await page.locator('[data-setting="bandLabelDecimals"]').blur();
  const auto = JSON.parse((await download('project')).toString());
  assert.equal(auto.project.settings.bandLabelDecimals, null);
  assert.equal(auto.project.settings.bandLabelAutoPrecision, true);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.band-row').length > 0);
  await page.locator('#tab-bands').click();
  assert.equal(await page.locator('[data-setting="bandLabelDecimals"]').inputValue(), '');
  console.log('PASS marker controls: two-decimal default, creation, terminology, and automatic precision persists across reload.');

  // Exercise the same renderer with real Canvas text metrics at screen and PNG scales.
  const harness = await browser.newPage();
  await harness.setContent('<canvas id="chart"></canvas>');
  const libraries = ['spectra', 'instruments', 'convolution', 'parameter-catalog', 'parameter-blue-kernel', 'parameters', 'chart', 'projects'];
  const code = libraries.map(name => fs.readFileSync(`lib/${name}.mjs`, 'utf8')
    .replace(/^import [^\n]+\r?\n/gm, '')
    .replace(/^export (?=(?:async )?function |const )/gm, '')).join('\n');
  await harness.addScriptTag({ content: code });
  const results = await harness.evaluate(() => {
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    check(bandLabelText({ x: 1.5, label: '' }, DEFAULT_SETTINGS.bandLabelDecimals) === '1.50', 'Trailing zero');
    check(bandLabelText({ x: 1.23456, label: '{wavelength} µm' }, 2) === '1.23 µm', 'Custom wavelength template');
    check(cleanSettings({}).bandLabelDecimals === 2, 'Missing precision default');
    check(bandLabelText({ x: 1.23456, label: '' }) === '1.23', 'Renderer default precision');
    check(cleanSettings({ bandLabelDecimals: null }).bandLabelDecimals === 2, 'Legacy automatic default migration');
    check(cleanSettings({ bandLabelDecimals: null, bandLabelAutoPrecision: true }).bandLabelDecimals === null, 'Explicit automatic precision');
    check(cleanSettings({ bandLabelDecimals: 4 }).bandLabelDecimals === 4, 'Custom precision');
    const canvas = document.getElementById('chart');
    const settings = { ...DEFAULT_SETTINGS, xMin: 1, xMax: 2, yMin: 0, yMax: 1, xTitleVisible: false, yTitleVisible: false };
    const base = { key: 'marker', x: 1.5, label: '', bottom: -1, top: 2 };
    const draw = (band = base, changes = {}, extra = {}) => paintChart(canvas, {
      settings: { ...settings, ...changes }, bands: [band], traces: [], width: 432, height: 432, ...extra,
    });
    const fits = layout => {
      const label = layout.labels.find(item => item.kind === 'band');
      const marker = layout.markers[0];
      check(label && marker, 'Visible marker and label');
      check(label.bounds.top >= layout.top - 1e-6, 'Label within upper limit');
      check(label.y <= layout.bottom + 1e-6, 'Label within lower limit');
      check(marker.upper >= label.y + 4 * layout.pointScale - 1e-6, 'Line below label with gap');
      check(marker.lower <= layout.bottom, 'Line within lower limit');
      check(dragTarget([], layout, marker.x, (marker.upper + marker.lower) / 2, 2)?.key === 'marker', 'Shortened line remains selectable');
    };
    for (const yRange of [[0, 1], [0.7, 0.8], [-0.8, -0.2]]) {
      for (const band of [base, { ...base, top: null, bottom: null }, { ...base, labelRotation: 0 }, { ...base, label: 'Long label\n{wavelength}', labelFontSize: 24, labelRotation: 45 }]) {
        fits(draw(band, { yMin: yRange[0], yMax: yRange[1] }));
      }
    }
    fits(draw(base, {}, { viewport: { xMin: 1.2, xMax: 1.8, yMin: 0.2, yMax: 0.4 } }));
    fits(draw(base, {}, { width: 864, height: 864, pixelRatio: 300 / 72 }));
    const tall = { ...base, bottom: 0, top: 0.8 };
    const original = draw(tall).markers[0].upper;
    fits(draw(tall, { yMax: 0.5 }));
    check(draw(tall).markers[0].upper === original, 'Expanding bounds restores height');
    check(tall.top === 0.8 && tall.bottom === 0, 'Saved endpoints unchanged');
    const hidden = draw({ ...base, labelVisible: false });
    check(hidden.labels.length === 0 && hidden.markers[0].upper === hidden.top, 'Hidden label leaves full-height line');
    const manual = draw({ ...base, labelY: 0.4 });
    check(manual.labels[0].y === manual.y(0.4), 'Exact label position preserved');
    check(draw({ ...base, bottom: 2, top: 3 }).markers.length === 0, 'Entirely out-of-range marker hidden');
    fits(draw());
    return 'PASS real Canvas: truncated upper/lower bounds, automatic endpoints, zoom, rotated/multiline labels, export scale, height restoration, exact anchors, hidden labels, and line hit testing.';
  });
  console.log(results);
  const output = path.resolve('tools/markers/test-output');
  fs.mkdirSync(output, { recursive: true });
  await harness.locator('canvas').screenshot({ path: path.join(output, 'truncated-marker.png') });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
