// node tools/spectra/browser-test.mjs [absolute path to playwright]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] || 'playwright');
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const context = await browser.newContext({ viewport: { width: 1500, height: 1050 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const output = path.resolve('tools/spectra/test-output');
fs.mkdirSync(output, { recursive: true });
const file = (name, text, encoding = 'utf8') => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text, encoding) });
async function project() {
  await page.locator('#export-button').click();
  const event = page.waitForEvent('download');
  await page.locator('[data-export="project"]').click();
  const download = await event, stream = await download.createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}
async function choose(name) {
  await page.locator('#search').fill(name);
  await page.locator('.library-row[data-id]').first().click();
  await page.waitForFunction(() => !document.getElementById('add-spectrum').disabled);
}
try {
  await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
  await page.waitForFunction(() => document.getElementById('plot-summary').textContent.includes('visible'));
  await page.locator('#presets').selectOption('hydrated-sulfates');
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length > 0);
  assert.equal(await page.locator('#plot-overlay').isHidden(), true);
  assert.equal(await page.locator('#plot-status').textContent(), 'Processing notices');
  await page.locator('#new-plot').click();
  await page.locator('#spectrum-files').setInputFiles([
    file('European.csv', 'Wavelength (µm);Reflectance\n0,4;0,24\n0,5;0,31\n0,6;0,28'),
    file('Unicode.txt', '\uFEFFWavelength (µm)\tReflectance\r\n0.4\t.24\r\n0.5\t.31', 'utf16le'),
    file('Percent.csv', 'Wavelength (nm),Reflectance (%)\n400,20\n500,50\n600,30'),
    file('Wavenumber.csv', 'Wavenumber (cm^-1),Reflectance\n25000,.2\n20000,.3\n10000,.4'),
    file('Reversed.csv', 'Reflectance,Wavelength (nm)\n.2,400\n.3,500'),
    file('Missing.csv', 'Wavelength (nm),Reflectance\n400,.2\n500,65535\n600,-9999\n700,.3'),
    file('NoHeader.csv', '400,.2\n500,.3'),
    file('Multi.csv', 'Wavelength,A,B\n400,.2,.3\n500,.3,.4'),
    file('Transposed.csv', 'Wavelength,400,500,600\nReflectance,.2,.3,.4'),
    file('Bad.csv', 'Wavelength,Reflectance\n400,bad\n500,.3'),
    file('Workbook.xlsx', 'not an actual text spectrum'),
    file('Instrument.asd', 'binary instrument data'),
    file('Instrument.sed', 'instrument data'),
  ]);
  await page.waitForFunction(() => !document.getElementById('import-spectrum').disabled);
  const report = page.locator('#import-results');
  assert.equal(await report.isVisible(), true);
  assert.equal(await report.getAttribute('open'), '');
  assert.match(await page.locator('#import-result-summary').textContent(), /7 spectra imported\. 6 skipped/);
  const details = await page.locator('#import-result-list').textContent();
  for (const name of ['Multi.csv', 'Transposed.csv', 'Bad.csv', 'Workbook.xlsx', 'Instrument.asd', 'Instrument.sed']) assert(details.includes(`${name}: Skipped.`), name);
  assert.match(details, /invalid reflectance "bad"/);
  assert.match(details, /Export one sample/);
  assert.match(details, /not sufficient/);
  assert.match(details, /Reordered/);
  assert.match(details, /Converted wavenumber/);
  assert.match(details, /2 no-data/);
  assert.match(details, /No axis header/);
  await page.screenshot({ path: path.join(output, 'import-diagnostics.png'), fullPage: true });
  console.log('PASS browser import: decimal commas, Unicode text, explicit units, reversed columns, missing values, and per-file failure reasons.');

  await choose('Percent.csv');
  await page.locator('#add-spectrum').click();
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length === 1);
  await page.locator('#add-spectrum').click();
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length === 2);
  let saved = await project();
  const rows = saved.project.spectra;
  assert.equal(rows[0].offset, 0);
  assert(rows[1].offset < -30);
  assert.deepEqual(saved.imports[0].data.y, [20, 50, 30]);
  await page.locator('#undo').click();
  assert.equal(await page.locator('#spectrum-rows .stack').count(), 1);
  await page.locator('#redo').click();
  assert.equal(await page.locator('#spectrum-rows .stack').count(), 2);
  await page.screenshot({ path: path.join(output, 'percent-stack.png'), fullPage: true });
  console.log('PASS browser percent reflectance: unchanged values, separated automatic offsets, and undo/redo.');

  await choose('Wavenumber.csv');
  assert.match(await page.locator('#preview-info').textContent(), /Converted wavenumber/);
  await page.locator('#add-spectrum').click();
  await page.waitForFunction(() => document.querySelectorAll('#spectrum-rows .stack').length === 3);
  saved = await project();
  const wavenumber = saved.imports.find(item => item.filename === 'Wavenumber.csv');
  assert.deepEqual(wavenumber.data.x, [.4, .5, 1]);
  assert.equal(wavenumber.inputUnit, 'cm-1');
  await page.locator('#project-file').setInputFiles(file('round-trip.json', JSON.stringify(saved)));
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Project opened'));
  saved = await project();
  assert(saved.imports.find(item => item.filename === 'Wavenumber.csv').data.notices.some(value => /Converted wavenumber/.test(value)));
  console.log('PASS browser project round trip: converted axes and format notices persist.');

  const legacy = fs.readFileSync(path.resolve('spectra/spacecraft spectra/Paper2 CRISM/1_Group1_spectrum_FerrousSlope.csv'));
  await page.locator('#spectrum-files').setInputFiles({ name: 'Legacy CRISM.csv', mimeType: 'text/csv', buffer: legacy });
  await page.waitForFunction(() => !document.getElementById('import-spectrum').disabled);
  assert.match(await page.locator('#import-result-summary').textContent(), /1 spectrum imported\. 0 skipped/);
  assert.match(await page.locator('#import-result-list').textContent(), /Known bundled source/);
  console.log('PASS trusted CRISM originals retain checksum-based compatibility through browser import.');

  const folder = fs.mkdtempSync(path.join(output, 'folder-'));
  try {
    const samples = path.join(folder, 'laboratory spectra', 'Test mineral');
    fs.mkdirSync(samples, { recursive: true });
    fs.writeFileSync(path.join(samples, 'Folder Unicode.txt'), '\uFEFFWavelength (nm)\tReflectance\n400\t.2\n500\t.3', 'utf16le');
    fs.writeFileSync(path.join(samples, 'Unsupported.xlsx'), 'unsupported');
    await page.locator('#spectrum-folder').setInputFiles(folder);
    await page.waitForFunction(() => !document.getElementById('import-spectrum').disabled);
    assert.match(await page.locator('#import-result-summary').textContent(), /1 spectrum imported\. 1 skipped/);
    assert.match(await page.locator('#import-result-list').textContent(), /laboratory spectra\/Test mineral\/Unsupported.xlsx: Skipped/);
    await page.locator('#add-spectrum').click();
    saved = await project();
    assert.equal(saved.imports.find(item => item.filename === 'Folder Unicode.txt').group, 'Test mineral');
  } finally {
    assert(path.resolve(folder).startsWith(output + path.sep));
    fs.rmSync(folder, { recursive: true, force: true });
  }
  console.log('PASS folder imports share Unicode decoding and show full paths for unsupported files.');

  await page.locator('#new-plot').click();
  await page.locator('#folder-filter').selectOption('laboratory spectra/Kieserite');
  await page.locator('#search').fill('hidden by search');
  const batchCount = Number((await page.locator('#add-folder').textContent()).match(/\((\d+)\)/)[1]);
  assert(batchCount > 0);
  await page.locator('#add-folder').click();
  await page.waitForFunction(count => document.querySelectorAll('#spectrum-rows .stack').length === count, batchCount);
  await page.locator('#add-folder').click();
  await page.waitForFunction(count => document.querySelectorAll('#spectrum-rows .stack').length === count * 2, batchCount);
  saved = await project();
  assert(saved.project.spectra[1].offset < saved.project.spectra[0].offset);
  await page.locator('#auto-stack').click();
  await page.waitForFunction(() => !document.getElementById('auto-stack').disabled);
  console.log('PASS folder batch addition retains full-folder behavior, spaces new traces, and supports Auto-stack.');

  await page.locator('#new-plot').click();
  await page.locator('#spectrum-files').setInputFiles(file('Only failure.xlsx', 'unsupported'));
  await page.waitForFunction(() => !document.getElementById('import-spectrum').disabled);
  assert.match(await page.locator('#import-result-summary').textContent(), /0 spectra imported\. 1 skipped/);
  assert.match(await page.locator('#import-result-list').textContent(), /Only failure.xlsx: Skipped.*Unsupported file format/);
  assert.deepEqual(errors, []);
  console.log('PASS unsupported-only selection shows the exact filename and conversion instructions; no browser errors.');
} finally {
  await browser.close();
}
