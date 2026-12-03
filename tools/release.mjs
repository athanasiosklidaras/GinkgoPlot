import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gunzipSync, deflateRawSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { parseSpectrum, decodeSpectrumText } from '../lib/spectra.mjs';
import { excludedReleaseSpectrum, spectrumCurveBytes } from '../lib/library.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const policyFile = path.join(root, 'release-policy.json');
if (!fs.existsSync(policyFile)) throw new Error('Run this tool in the prepared release source folder, which contains release-policy.json.');
const policy = JSON.parse(fs.readFileSync(policyFile, 'utf8'));
const exclusions = policy.excludedSpectra;
const relative = file => path.relative(root, file).split(path.sep).join('/');
const ignoredDirectory = name => ['node_modules', '.git', 'dist', 'outputs', 'test-output', '__pycache__', 'GitHub releases'].includes(name);
const rootFiles = new Set(['app.mjs', 'styles.css', 'GinkgoPlot.html', 'Start GinkgoPlot.cmd', 'Spectral parameters for Mars V2.xlsx', 'package.json', 'package-lock.json', 'release-policy.json', 'RELEASE-MANIFEST.json', '.gitignore', '.gitattributes', '.nvmrc', 'README.md', 'START HERE.md', 'DEVELOPMENT.md', 'RELEASE NOTES.md', 'VALIDATION.md', 'LICENSE.md']);
function files(directory = root) {
  return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en')).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return ignoredDirectory(entry.name) || relative(file) === 'spectra/added spectra' || (directory === root && !['assets', 'lib', 'spectra', 'tools'].includes(entry.name)) ? [] : files(file);
    if (directory === root && !rootFiles.has(entry.name)) return [];
    return /\.ginkgo\.json$/i.test(entry.name) ? [] : [file];
  });
}
function checkBytes(bytes, filename, entry = {}) {
  if (excludedReleaseSpectrum(exclusions, { filename, sha256: hash(bytes), id: entry.id })) throw new Error(`Restricted source found: ${filename}`);
  if (/\.(csv|txt|tsv)$/i.test(filename)) {
    const parsed = parseSpectrum(decodeSpectrumText(bytes), 'auto', { allowExtraColumns: entry.allowExtraColumns || false });
    if (excludedReleaseSpectrum(exclusions, { curveSha256: hash(spectrumCurveBytes(parsed)) })) throw new Error(`Restricted spectral values found in ${filename}`);
  }
}
function embeddedLibrary() {
  const html = fs.readFileSync(path.join(root, 'GinkgoPlot.html'), 'utf8');
  const payload = html.match(/id="library-data"[^>]*>([^<]+)/)?.[1];
  if (!payload) throw new Error('Build GinkgoPlot.html before auditing the release.');
  return JSON.parse(gunzipSync(Buffer.from(payload, 'base64')));
}
function verify() {
  const bundle = embeddedLibrary();
  if (bundle.catalog.length !== policy.expectedSpectrumCount) throw new Error(`Expected ${policy.expectedSpectrumCount} library spectra, found ${bundle.catalog.length}.`);
  if (bundle.report.skipped) throw new Error(`${bundle.report.skipped} spectra were skipped during the release build.`);
  const live = new Map(bundle.catalog.map(entry => [entry.id, entry]));
  for (const entry of bundle.catalog) checkBytes(Buffer.from(bundle.originals[entry.id], 'base64'), entry.filename, entry);
  for (const [id, row] of Object.entries(bundle.archives || {})) checkBytes(Buffer.from(row.original, 'base64'), row.entry.filename, { ...row.entry, id });
  for (const row of bundle.sourceRecords || []) if (excludedReleaseSpectrum(exclusions, row)) throw new Error('Restricted provenance record in embedded library.');
  const sourceRecords = JSON.parse(fs.readFileSync(path.join(root, 'tools/spectrum-sources.json'), 'utf8'));
  for (const row of sourceRecords) if (excludedReleaseSpectrum(exclusions, row)) throw new Error('Restricted provenance record in source tree.');
  const frozen = JSON.parse(gunzipSync(fs.readFileSync(path.join(root, 'tools/example-spectra.json.gz'))));
  for (const [id, row] of Object.entries(frozen)) checkBytes(Buffer.from(row.original, 'base64'), row.entry.filename, { ...row.entry, id });
  for (const preset of bundle.presets) for (const row of preset.spectra) {
    if (!live.has(row.id) && !bundle.archives?.[row.id]) throw new Error(`Example ${preset.name} has an unavailable source.`);
    if (excludedReleaseSpectrum(exclusions, { id: row.id })) throw new Error('Example references a restricted spectrum.');
  }
  let spectra = 0;
  for (const file of files()) {
    const name = relative(file), bytes = fs.readFileSync(file);
    if (/\.(zip|rar|7z)$/i.test(name)) throw new Error(`Unreviewed source archive in release: ${name}`);
    if (/^(?:desktop\.ini|Thumbs\.db|\.DS_Store)$/i.test(path.basename(name))) throw new Error(`OS metadata in release: ${name}`);
    if (excludedReleaseSpectrum(exclusions, { filename: path.basename(name), sha256: hash(bytes) })) throw new Error(`Restricted file in release: ${name}`);
    if (name.startsWith('spectra/') && /\.(csv|txt|tsv)$/i.test(name)) {
      const entry = bundle.catalog.find(row => row.paths.includes(name.slice(8)));
      if (!entry) throw new Error(`Uncatalogued spectrum in release: ${name}`);
      checkBytes(bytes, entry.filename, entry); spectra++;
    }
  }
  const result = { version: policy.version, spectra, bundledSpectra: bundle.catalog.length, examples: bundle.presets.length, exampleSources: Object.keys(frozen).length, archivedSources: Object.keys(bundle.archives || {}).length, excludedSpectra: exclusions.length, restrictedDataFound: false };
  console.log('Release audit passed:', JSON.stringify(result));
  return result;
}

// Small standard ZIP writer, using only Node's built-in modules. Entries have
// fixed timestamps and UTF-8 paths so packaging needs no OS-specific command.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(bytes) { let value = 0xffffffff; for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8); return (value ^ 0xffffffff) >>> 0; }
function zip(output, entries) {
  const fd = fs.openSync(output, 'w'), central = []; let offset = 0;
  try {
    for (const { filename, bytes } of entries) {
      const name = Buffer.from(filename), data = deflateRawSync(bytes, { level: 6 }), crc = crc32(bytes);
      const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(33, 12);
      local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(name.length, 26);
      fs.writeSync(fd, local); fs.writeSync(fd, name); fs.writeSync(fd, data);
      const row = Buffer.alloc(46); row.writeUInt32LE(0x02014b50); row.writeUInt16LE(20, 4); row.writeUInt16LE(20, 6); row.writeUInt16LE(0x800, 8); row.writeUInt16LE(8, 10); row.writeUInt16LE(33, 14);
      row.writeUInt32LE(crc, 16); row.writeUInt32LE(data.length, 20); row.writeUInt32LE(bytes.length, 24); row.writeUInt16LE(name.length, 28); row.writeUInt32LE(offset, 42);
      central.push(row, name); offset += local.length + name.length + data.length;
    }
    const centralSize = central.reduce((sum, row) => sum + row.length, 0);
    for (const row of central) fs.writeSync(fd, row);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16); fs.writeSync(fd, end);
  } finally { fs.closeSync(fd); }
}

if (!process.argv.includes('--verify-only') && !process.argv.includes('--manifest-only')) {
  const built = spawnSync(process.execPath, [path.join(root, 'tools/build.mjs'), '--clean'], { cwd: root, encoding: 'utf8' });
  if (built.status) throw new Error(built.stdout + built.stderr);
  console.log(built.stdout.trim());
}
const result = verify();
if (process.argv.includes('--verify-only')) process.exit(0);
const manifest = { ...result, files: files().filter(file => relative(file) !== 'RELEASE-MANIFEST.json').map(file => ({ path: relative(file), bytes: fs.statSync(file).size, sha256: hash(fs.readFileSync(file)) })) };
fs.writeFileSync(path.join(root, 'RELEASE-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
if (process.argv.includes('--manifest-only')) { console.log('Wrote RELEASE-MANIFEST.json; ZIP creation skipped.'); process.exit(0); }
const output = path.join(root, 'dist'); fs.mkdirSync(output, { recursive: true });
const zipPath = path.join(output, `GinkgoPlot-v${policy.versionLabel}.zip`);
zip(zipPath + '.tmp', files().map(file => ({ filename: `GinkgoPlot v${policy.versionLabel}/${relative(file)}`, bytes: fs.readFileSync(file) })));
fs.renameSync(zipPath + '.tmp', zipPath);
fs.writeFileSync(zipPath + '.sha256', `${hash(fs.readFileSync(zipPath))}  ${path.basename(zipPath)}\n`);
console.log(`Packaged ${zipPath}`);
