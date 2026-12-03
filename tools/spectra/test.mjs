import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { gunzipSync } from 'zlib';
import { parseSpectrum, decodeSpectrumText, nextStackOffset, prepareSpectrum, DEFAULT_SETTINGS } from '../../lib/spectra.mjs';
import { cleanImport } from '../../lib/projects.mjs';
import { spectrumFiles } from '../library.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS', name); }
function near(actual, expected) { assert(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`); }

check('plain comma, tab, space, and semicolon files with optional headers', () => {
  for (const separator of [',', '\t', ' ', ';']) {
    for (const header of ['', `Wavelength${separator}Reflectance\n`]) {
      const data = parseSpectrum(header + `400${separator}.24\n500${separator}.31\n600${separator}.28`);
      assert.deepEqual(data.x, [.4, .5, .6]);
      assert.deepEqual(data.y, [.24, .31, .28]);
    }
  }
  assert.deepEqual(parseSpectrum('Wavelength (nm) Reflectance\n400 .24\n500 .31').x, [.4, .5]);
  assert.deepEqual(parseSpectrum('Wavelength (µm)\tReflectance\r0.4\t0.24\r0.5\t0.31').x, [.4, .5]);
  assert.deepEqual(parseSpectrum('"Wavelength (nm)","Reflectance"\n"400",".24"\n"500",".31"').y, [.24, .31]);
  assert.deepEqual(parseSpectrum('400, .24\n500,.31').y, [.24, .31]);
});
check('decimal commas, scientific notation and Unicode minus', () => {
  for (const separator of [';', '\t', ' ']) {
    const data = parseSpectrum(`Wavelength (µm)${separator}Reflectance\n0,4${separator}2,4e-1\n0,5${separator}−0,31`);
    assert.deepEqual(data.x, [.4, .5]);
    assert.deepEqual(data.y, [.24, -.31]);
    assert.deepEqual(parseSpectrum(`0,4${separator}0,24\n0,5${separator}0,31`).y, [.24, .31]);
  }
});
check('UTF-8 and Excel Unicode Text with either UTF-16 byte order', () => {
  const text = 'Wavelength (µm)\tReflectance\r\n0.4\t0.24\r\n0.5\t0.31';
  const little = Buffer.from(text, 'utf16le');
  const big = Buffer.from(little).swap16();
  for (const bytes of [Buffer.from(text), Buffer.from('\uFEFF' + text), little, big,
    Buffer.concat([Buffer.from([255, 254]), little]), Buffer.concat([Buffer.from([254, 255]), big])]) {
    assert.deepEqual(parseSpectrum(decodeSpectrumText(bytes)).y, [.24, .31]);
  }
  assert.throws(() => decodeSpectrumText(Buffer.from([0xc3, 0x28])), /Cannot decode/);
  assert.throws(() => decodeSpectrumText(Buffer.from([0, 0, 0, 0])), /Cannot decode/);
});
check('labeled units override magnitude, including wavelength above 20 µm', () => {
  assert.deepEqual(parseSpectrum('Wavelength (um),Reflectance\n25,.2\n26,.3').x, [25, 26]);
  assert.deepEqual(parseSpectrum('Wavelength (nm),Reflectance\n10,.2\n20,.3').x, [.01, .02]);
  for (const unit of ['mm', 'm', 'angstrom']) assert.throws(() => parseSpectrum(`Wavelength (${unit}),Reflectance\n400,.2\n500,.3`), /Unsupported wavelength unit/);
  assert.throws(() => parseSpectrum('Wavenumber (m^-1),Reflectance\n400,.2\n500,.3'), /Unsupported wavelength unit/);
});
check('reversed labeled columns and suspicious unlabeled reversal', () => {
  const data = parseSpectrum('Reflectance (%),Wavelength (nm)\n24,400\n31,500');
  assert.deepEqual(data.x, [.4, .5]);
  assert.deepEqual(data.y, [24, 31]);
  assert(data.notices.some(value => /Reordered/.test(value)));
  assert.throws(() => parseSpectrum('0.24,400\n0.31,500'), /appear reversed/);
  assert(parseSpectrum('.24,.4\n.31,.5').notices.some(value => /No axis header/.test(value)));
});
check('wavenumbers convert and sort x/y together, preserving continuous runs', () => {
  for (const header of ['Wavenumber (cm^-1)', 'Wavenumber (cm⁻¹)', 'Wavelength (1/cm)']) {
    for (const rows of ['25000,.2\n20000,.3\n10000,.4', '10000,.4\n20000,.3\n25000,.2']) {
      const data = parseSpectrum(`${header},Reflectance\n${rows}`);
      assert.deepEqual(data.x, [.4, .5, 1]);
      assert.deepEqual(data.y, [.2, .3, .4]);
      assert.deepEqual(data.breaks, [true, false, false]);
      assert.equal(data.inputUnit, 'cm-1');
    }
  }
  assert(parseSpectrum('1000,.2\n2500,.3').notices.some(value => /No axis header/.test(value)));
  assert(parseSpectrum('4000,.2\n10000,.3').notices.some(value => /above 3/.test(value)));
});
check('missing samples become gaps; valid negatives and percent values remain', () => {
  const data = parseSpectrum('Wavelength (nm),Reflectance\n400,24\n500,65535\n600,−9999\n700,NaN\n800,\n900,null\n1000,N/A\n1100,NA\n1200,nodata\n1300,-.1\n1400,31');
  assert.deepEqual(data.y, [24, null, null, null, null, null, null, null, null, -.1, 31]);
  assert(data.notices.some(value => /2 no-data/.test(value)));
  assert(data.breaks[1] && data.breaks[9]);
  assert.throws(() => parseSpectrum('400,65535\n500,-9999'), /No finite reflectance/);
});
check('multiple samples and transposed tables fail with conversion guidance', () => {
  for (const text of ['Wavelength,A,B\n400,.2,.3\n500,.4,.5', '400,.2,.3\n500,.4,.5',
    'Wavelength,400,500,600\nReflectance,.2,.3,.4', '400,500,600\n.2,.3,.4']) {
    assert.throws(() => parseSpectrum(text), /two columns|two-column|multiple sample/);
  }
  assert.throws(() => parseSpectrum('400,.2\n500,.3\n600,.4,.5'), /Line 3: found 3 columns/);
  assert.throws(() => parseSpectrum('400,.2\n500,.3\nWavelength,Reflectance\n600,.4'), /repeated table header/);
});
check('bad numeric rows are reported instead of silently dropped', () => {
  assert.throws(() => parseSpectrum('Wavelength,Reflectance\nwrong,.2\n500,.3'), /Line 2: invalid wavelength/);
  assert.throws(() => parseSpectrum('Wavelength,Reflectance\n400,.2\n500,bad'), /Line 3: invalid reflectance/);
  assert.throws(() => parseSpectrum('400,.2\nwrong,.3'), /Line 2: invalid wavelength/);
  assert.throws(() => parseSpectrum('0,.2\n500,.3'), /greater than zero/);
  assert.throws(() => parseSpectrum('400,.2'), /two distinct wavelengths/);
  assert.throws(() => parseSpectrum('400,.2\n400,.3'), /two distinct wavelengths/);
  assert.throws(() => parseSpectrum('Wavelength,Reflectance'), /No numeric/);
});
check('VISOR metadata, numeric-looking prose and detector support survive', () => {
  const csv = 'Sample Name,"Test, sample"\nWavelength units,nm\n1000 and 1830 breaks removed\n5 Torr\nInstrument,CRISM\nBand support JSON,"[[400,""S""],[500,""L""]]"\nWavelength,Response\n400,.2\n,\n500,.3';
  const data = parseSpectrum(csv);
  assert.equal(data.metadata['Sample Name'], 'Test, sample');
  assert.deepEqual(data.x, [.4, .5]);
  assert.deepEqual(data.segments, ['S', 'L']);
  assert.deepEqual(parseSpectrum('Wavelength (nm),Reflectance\n500,.3\n400,.2').breaks, [true, false]);
});
check('stack spacing follows percent ranges without rescaling reflectance', () => {
  const settings = { ...DEFAULT_SETTINGS, xMin: .4, xMax: .6 };
  const data = parseSpectrum('Wavelength (nm),Reflectance\n400,20\n500,50\n600,30');
  const range = [20, 50];
  const offset = nextStackOffset(range, [range]);
  assert(range[1] + offset < range[0] - 1);
  assert.deepEqual(prepareSpectrum(data, settings).y, [20, 50, 30]);
  near(nextStackOffset([.2, .5], [[.2, .5]]) * 100, offset);
  assert(nextStackOffset([50, 50], [[50, 50]]) < -.5);
  assert.equal(nextStackOffset(range, []), 0);
});
check('editable imports retain axis units and format notices', () => {
  const data = parseSpectrum('Wavenumber (cm^-1),Reflectance\n25000,.2\n20000,.3');
  const saved = cleanImport({ id: 'local-test', filename: 'test.csv', inputUnit: data.inputUnit, data });
  assert.equal(saved.inputUnit, 'cm-1');
  assert.deepEqual(saved.data.notices, data.notices);
});

// Exercise the real updater in an isolated fixture app; never mutate the user's library.
check('updater reports unsupported/invalid files, returns partial status and preserves output on fatal failure', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ginkgoplot-formats-'));
  const write = (file, text) => { const dest = path.join(fixture, file); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, text); };
  try {
    for (const file of ['tools/build.mjs', 'tools/library.mjs', 'lib/spectra.mjs', 'lib/library.mjs']) write(file, fs.readFileSync(path.join(root, file)));
    for (const file of ['lib/disk-library.mjs', 'lib/instruments.mjs', 'lib/convolution.mjs', 'lib/parameter-catalog.mjs', 'lib/parameter-blue-kernel.mjs', 'lib/parameters.mjs', 'lib/chart.mjs', 'lib/projects.mjs', 'lib/ginkgo.mjs', 'app.mjs', 'styles.css', 'assets/DejaVuSans.ttf', 'assets/DejaVu-LICENSE.txt', 'assets/ginkgo-peek.png']) write(file, '');
    write('tools/app-template.html', '<link rel="stylesheet" href="/styles.css"><script type="module" src="/app.mjs"></script>');
    write('tools/presets.json', '[]');
    const crism = Buffer.from('400,.2,.01\n500,.3,.02');
    write('tools/spectrum-sources.json', JSON.stringify([{ id: 'known', filename: '1_Group1.csv', sha256: createHash('sha256').update(crism).digest('hex') }]));
    write('spectra/laboratory spectra/test/unicode.txt', Buffer.concat([Buffer.from([255, 254]), Buffer.from('Wavelength (nm)\tReflectance\n400\t.2\n500\t.3', 'utf16le')]));
    write('spectra/spacecraft spectra/test/1_Group1.csv', crism);
    write('spectra/README.md', '# Help');
    write('spectra/desktop.ini', 'Windows settings');
    write('spectra/source.zip', 'archive');
    const run = () => spawnSync(process.execPath, [path.join(fixture, 'tools/build.mjs')], { encoding: 'utf8' });
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /0 file\(s\) skipped/);
    assert.match(result.stdout, /2 bundled spectra/);
    for (const extension of ['xlsx', 'asd', 'sed']) write(`spectra/test.${extension}`, 'unsupported');
    write('spectra/bad.csv', 'Wavelength,A,B\n400,.2,.3\n500,.3,.4');
    result = run();
    assert.equal(result.status, 2, result.stderr);
    for (const extension of ['xlsx', 'asd', 'sed']) assert.match(result.stderr, new RegExp(`Skipped test\\.${extension}: Unsupported file format`));
    assert.match(result.stderr, /Skipped bad.csv:.*multiple sample columns/);
    assert.match(result.stderr, /PARTIAL UPDATE/);
    assert.match(result.stdout, /4 file\(s\) skipped/);
    const html = fs.readFileSync(path.join(fixture, 'GinkgoPlot.html'), 'utf8');
    const packed = html.match(/id="library-data"[^>]*>([^<]+)/)[1];
    const bundle = JSON.parse(gunzipSync(Buffer.from(packed, 'base64')));
    assert.equal(bundle.catalog.length, 2);
    assert.equal(bundle.catalog.find(entry => entry.id === 'known').allowExtraColumns, true);
    write('tools/presets.json', '[{"name":"Broken","spectra":[{"id":"missing"}]}]');
    result = run();
    assert.equal(result.status, 2);
    assert.match(result.stderr, /example source is unavailable/i);
    const withMissingExample = fs.readFileSync(path.join(fixture, 'GinkgoPlot.html'), 'utf8');
    write('tools/presets.json', '{');
    result = run();
    assert.equal(result.status, 1);
    assert.equal(fs.readFileSync(path.join(fixture, 'GinkgoPlot.html'), 'utf8'), withMissingExample);
  } finally {
    assert(path.resolve(fixture).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
check('all current library files remain readable with checksum-based legacy compatibility', () => {
  const records = JSON.parse(fs.readFileSync(path.join(root, 'tools/spectrum-sources.json'), 'utf8'));
  const files = spectrumFiles(path.join(root, 'spectra'));
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const source = records.find(record => record.sha256 === digest);
    const data = parseSpectrum(decodeSpectrumText(bytes), 'auto', { allowExtraColumns: Boolean(source && /^\d+_Group/i.test(source.filename)) });
    assert(data.y.some(Number.isFinite), file);
    assert(data.x.every((x, i) => x > 0 && (!i || x >= data.x[i - 1])), file);
  }
  console.log(`  Read ${files.length} spectrum files.`);
});
console.log(`PASS ${checks} spectrum-format test groups.`);
