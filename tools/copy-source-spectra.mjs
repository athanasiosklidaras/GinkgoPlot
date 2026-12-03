import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SPECTRUM_DIRECTORIES } from '../lib/spectra.mjs';
import { relativePath, sha256, spectrumFiles } from './library.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const spectra = path.join(root, 'spectra');
const tools = path.join(root, 'tools');
const visorProject = 'VISOR Al spectra';
const source = process.argv[2];
if (!source) {
  console.error('Usage: node tools/copy-source-spectra.mjs "path to VISOR Al spectra"');
  process.exit(1);
}
const child = path.join(source, visorProject);
const visor = fs.existsSync(child) ? child : source;
if (!fs.existsSync(path.join(visor, 'Kaolinite')) || !fs.existsSync(path.join(visor, 'Halloysite'))) {
  throw new Error('Choose the VISOR Al spectra folder containing the Kaolinite and Halloysite directories.');
}

const recordsPath = path.join(tools, 'spectrum-sources.json');
const prior = fs.existsSync(recordsPath) ? JSON.parse(fs.readFileSync(recordsPath, 'utf8')) : [];
const records = new Map(prior.map(record => [record.sha256, record]));
const existing = new Set();
for (const category of Object.keys(SPECTRUM_DIRECTORIES)) {
  const directory = path.join(spectra, category);
  if (!fs.existsSync(directory)) continue;
  for (const file of spectrumFiles(directory)) existing.add(sha256(fs.readFileSync(file)));
}

function classify(folder, filename) {
  if (folder.includes('SuperCam')) return ['spacecraft spectra', 'SuperCam'];
  if (folder.includes('CRISM')) return ['spacecraft spectra', 'CRISM type spectra'];
  if (folder.startsWith('Trend - Halloysite')) return ['laboratory spectra', 'halloysite'];
  if (folder.startsWith('Trend - Kaolinite heating')) return ['laboratory spectra', 'kaolinite'];
  if (folder.includes('mixtures')) {
    const pure = filename.match(/^100%(kaolinite|montmorillonite)_/i);
    return ['laboratory spectra', pure ? pure[1].toLowerCase() : 'kaolinite + montmorillonite mixtures'];
  }
  return ['laboratory spectra', folder.toLowerCase()];
}

function storeFile(directory, filename, bytes) {
  const target = path.join(spectra, ...directory);
  fs.mkdirSync(target, { recursive: true });
  const { name, ext } = path.parse(filename);
  for (let variation = 1; ; variation++) {
    const actualName = variation === 1 ? filename : `${name} (${variation})${ext}`;
    const destination = path.join(target, actualName);
    if (!fs.existsSync(destination)) fs.writeFileSync(destination, bytes, { flag: 'wx' });
    else if (!fs.readFileSync(destination).equals(bytes)) continue;
    return;
  }
}

function recordCopy(digest, filename, sourcePath, folder, suggestedName) {
  const record = records.get(digest) ?? { sha256: digest, id: 'spectrum-' + digest, filename, collection: folder, suggestedName };
  records.set(digest, {
    ...record,
    projects: [...new Set([...(record.projects ?? []), visorProject])],
    sources: [...new Set([...(record.sources ?? []), sourcePath])],
  });
}

const files = fs.readdirSync(visor, { withFileTypes: true })
  .filter(item => item.isDirectory() && item.name !== 'HTML explorer')
  .flatMap(item => spectrumFiles(path.join(visor, item.name)).map(file => ({ file, folder: item.name })));
if (!files.length) throw new Error('No spectral files were found inside the VISOR folders.');

async function readSource(file) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.promises.readFile(file);
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
}

const errors = [];
let copied = 0;
for (let start = 0; start < files.length; start += 8) {
  const batch = files.slice(start, start + 8);
  const contents = await Promise.allSettled(batch.map(({ file }) => readSource(file)));
  for (const [index, result] of contents.entries()) {
    const { file, folder } = batch[index];
    const sourcePath = `${visorProject}/${relativePath(visor, file)}`;
    if (result.status === 'rejected') {
      errors.push(`${sourcePath}: ${result.reason.message}`);
      continue;
    }
    const bytes = result.value;
    const filename = path.basename(file);
    const digest = sha256(bytes);
    const [category, group] = classify(folder, filename);
    if (!existing.has(digest)) {
      storeFile([category, group], filename, bytes);
      existing.add(digest);
      copied++;
    }
    recordCopy(digest, filename, sourcePath, folder, category === 'spacecraft spectra' ? folder.replace(/_/g, ' ') : '');
  }
}

fs.writeFileSync(recordsPath, JSON.stringify([...records.values()], null, 2) + '\n');
console.log(`Copied ${copied} new VISOR spectra and matched ${files.length - errors.length - copied} already in the library.`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
