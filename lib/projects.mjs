import { DEFAULT_SETTINGS, COLORS, STYLES, extent, spectrumCategories, cleanSmoothing } from './spectra.mjs';
import { cleanConvolution } from './convolution.mjs';
import { cleanParameterSelections } from './parameters.mjs';

const defaultName = 'Untitled plot';
const oldName = 'ginkgoplot.workspace.v1';
export const key = () => crypto.randomUUID();
export const fresh = () => ({ name: defaultName, presetId: '', settings: { ...DEFAULT_SETTINGS }, spectra: [], bands: [] });

export function fromPreset(preset) {
  return {
    name: preset.name, presetId: preset.id, settings: cleanSettings(preset.settings),
    spectra: preset.spectra.map(row => ({ ...row, key: key() })),
    bands: preset.bands.map(band => ({ ...band, key: key() })),
  };
}

export const readDraft = () => JSON.parse(localStorage.getItem(oldName) || 'null');
export const saveDraft = state => localStorage.setItem(oldName, JSON.stringify(state));
export const projectSignature = project => JSON.stringify(cleanProject(project, () => true, true), (name, value) => name === 'key' ? undefined : value);

export async function writeProjectFile(handle, portable) {
  const writable = await handle.createWritable();
  try {
    await writable.write(JSON.stringify(portable, null, 2));
    await writable.close();
  } catch (error) {
    try { await writable.abort(); } catch {}
    throw error;
  }
}

const text = (value, fallback = '') => typeof value === 'string' ? value.slice(0, 300) : fallback;
const number = (value, fallback) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e9 ? value : fallback;
const boolean = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const color = (value, fallback) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

function cleanLabel(item) {
  const fontSize = number(item.labelFontSize, null);
  return {
    label: text(item.label),
    labelVisible: boolean(item.labelVisible, true),
    labelX: number(item.labelX, null),
    labelY: number(item.labelY, null),
    labelFontSize: fontSize >= 5 && fontSize <= 48 ? fontSize : null,
    labelColor: color(item.labelColor, null),
    labelRotation: number(item.labelRotation, null),
    labelAlign: ['left', 'center', 'right'].includes(item.labelAlign) ? item.labelAlign : null,
  };
}

export function cleanSettings(value = {}) {
  const settings = {};
  for (const [name, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    const clean = fallback == null || typeof fallback === 'number' ? number : typeof fallback === 'boolean' ? boolean : text;
    settings[name] = clean(value[name], fallback);
  }
  if (!['none', 'minmax', 'one_at'].includes(settings.normalization)) settings.normalization = 'none';
  if (!['nearest', 'interp'].includes(settings.normMethod)) settings.normMethod = 'nearest';
  if (![150, 300, 600].includes(settings.dpi)) settings.dpi = 300;
  if (!['inside', 'outside'].includes(settings.legendPlacement)) settings.legendPlacement = 'inside';
  for (const name of ['titleX', 'titleY', 'xTitleX', 'xTitleY', 'yTitleX', 'yTitleY']) {
    if (settings[name] != null) settings[name] = Math.max(0, Math.min(1, settings[name]));
  }
  for (const name of ['legendX', 'legendY']) {
    if (settings[name] != null && (settings[name] < 0 || settings[name] > 100)) throw new Error('Legend position must be between 0 and 100 percent.');
  }
  // Older plots stored null as the automatic default. Only an explicit new
  // choice of Auto should override the requested two-decimal default.
  settings.bandLabelAutoPrecision = value.bandLabelDecimals === null && value.bandLabelAutoPrecision === true;
  if (settings.bandLabelAutoPrecision) settings.bandLabelDecimals = null;
  const decimals = settings.bandLabelDecimals;
  if (!Number.isInteger(settings.parameterPrecision) || settings.parameterPrecision<1 || settings.parameterPrecision>10) throw new Error('Parameter precision must be between 1 and 10 significant figures.');
  if (decimals != null && (!Number.isInteger(decimals) || decimals < 0 || decimals > 12)) throw new Error('Marker label decimal places must be a whole number from 0 to 12.');
  if (settings.xMax - settings.xMin < 1e-9 || settings.co2Max <= settings.co2Min) throw new Error('Wavelength ranges must have a maximum greater than the minimum.');
  if (settings.yMin != null && settings.yMax != null && settings.yMax <= settings.yMin) throw new Error('The maximum y value must be greater than the minimum.');
  if (settings.width < 2 || settings.width > 30 || settings.height < 2 || settings.height > 30) throw new Error('Figure width and height must be between 2 and 30 inches.');
  if (settings.fontSize < 5 || settings.fontSize > 48) throw new Error('Font size must be between 5 and 48 points.');
  return settings;
}

export function cleanProject(project, knowsSpectrum, preserveKeys = false) {
  if (!project || !Array.isArray(project.spectra) || !Array.isArray(project.bands)) throw new Error('This file does not contain an editable GinkgoPlot project.');
  const { name, presetId, settings, spectra, bands } = project;
  return {
    name: text(name, defaultName), presetId: text(presetId), settings: cleanSettings(settings),
    spectra: spectra.map(row => {
      if (!row || typeof row.id !== 'string' || !knowsSpectrum(row.id)) throw new Error(`Project spectrum is unavailable: ${row?.id || 'unknown'}.`);
      return {
        id: row.id, key: preserveKeys ? row.key : key(), ...cleanLabel(row), legendLabel: text(row.legendLabel), legendVisible: boolean(row.legendVisible, true), color: color(row.color, COLORS[0]),
        style: Object.prototype.hasOwnProperty.call(STYLES, row.style) ? row.style : '-',
        offset: number(row.offset, 0), labelPadding: number(row.labelPadding, 0.05), lineWidth: Math.max(0.15, Math.min(15, number(row.lineWidth, 1.6))),
        co2Eligible: boolean(row.co2Eligible, true), visible: boolean(row.visible, true),
        convolution: cleanConvolution(row.convolution),
        smoothing: cleanSmoothing(row.smoothing),
        parameters: cleanParameterSelections(row.parameters),
      };
    }),
    bands: bands.map(band => {
      if (!band || !Number.isFinite(band.x) || Math.abs(band.x) >= 1e9) throw new Error('A marker has an invalid wavelength.');
      const bottom = number(band.bottom, null);
      const top = number(band.top, null);
      if (bottom != null && top != null && bottom > top) throw new Error('A marker has its upper endpoint below its lower endpoint.');
      return { x: band.x, bottom, top, key: preserveKeys ? band.key : key(), ...cleanLabel(band), labelPadding: number(band.labelPadding, null) };
    }),
  };
}

export function cleanImport(entry) {
  if (!entry || typeof entry.id !== 'string' || !entry.id.startsWith('local-')) throw new Error('A project contains an invalid imported spectrum.');
  const data = entry.data;
  if (!data || !Array.isArray(data.x) || !Array.isArray(data.y) || !data.x.length || data.x.length !== data.y.length || !data.x.every(v => Number.isFinite(v)) || !data.y.every(v => v === null || Number.isFinite(v)) || !data.y.some(v=>Number.isFinite(v))) {
    throw new Error('A project contains invalid spectral samples.');
  }
  if (data.x.some((value, i) => i > 0 && value < data.x[i - 1])) throw new Error('An imported spectrum has unordered wavelengths.');
  if (data.segments && (!Array.isArray(data.segments) || data.segments.length!==data.x.length || !data.segments.every(v=>typeof v==='string'&&v.length<=80))) throw new Error('An imported spectrum has invalid detector segments.');
  if (data.breaks && (!Array.isArray(data.breaks) || data.breaks.length!==data.x.length || !data.breaks.every(v=>typeof v==='boolean'))) throw new Error('An imported spectrum has invalid sample gaps.');
  const [min, max] = extent(data.x);
  return {
    id: entry.id, filename: text(entry.filename, 'Imported sample'), kind: 'imported', group: text(entry.group, 'Imported'),
    category: spectrumCategories(entry)[0],
    projects: Array.isArray(entry.projects) ? entry.projects.filter(value => typeof value === 'string') : [],
    collection: text(entry.collection, 'Imported'), suggestedName: text(entry.suggestedName),
    inputUnit: ['nm', 'um', 'cm-1'].includes(entry.inputUnit) ? entry.inputUnit : 'um',
    sources: Array.isArray(entry.sources) ? entry.sources.filter(item => typeof item === 'string') : [],
    co2Eligible: boolean(entry.co2Eligible, true), min, max, points: data.x.length,
    data: { x: data.x, y: data.y, ...(data.segments?{segments:data.segments}:{}), ...(data.breaks?{breaks:data.breaks}:{}), notices: Array.isArray(data.notices) ? data.notices.filter(value => typeof value === 'string') : [], metadata:entry.metadata || data.metadata || {} }, metadata: entry.metadata && typeof entry.metadata === 'object' ? entry.metadata : {},
  };
}

let database;
function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('GinkgoPlot.library', 4);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('spectra')) db.createObjectStore('spectra', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' }).createIndex('nameKey', 'nameKey', { unique: true });
        if (!db.objectStoreNames.contains('recoveries')) db.createObjectStore('recoveries', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences', { keyPath: 'id' });
      };
      request.onblocked = () => {
        database = null;
        reject(new Error('Close other GinkgoPlot tabs and try again to update local plot storage.'));
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          database = null;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => {
      database = null;
      throw error;
    });
  }
  return database;
}

export async function readImports() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('spectra').objectStore('spectra').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readLibraryConnection() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('preferences').objectStore('preferences').get('library-folder');
    request.onsuccess = () => resolve(request.result?.handle || null);
    request.onerror = () => reject(request.error);
  });
}

export async function saveLibraryConnection(handle) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('preferences', 'readwrite');
    transaction.objectStore('preferences').put({ id: 'library-folder', handle });
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => {};
  });
}

export async function saveImports(entries) {
  if (!entries.length) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('spectra', 'readwrite');
    const store = transaction.objectStore('spectra');
    for (const entry of entries) store.put(entry);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error('The library changes could not be saved.'));
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function readPresets() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('presets').objectStore('presets').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveUserPreset(preset, { overwrite = false } = {}) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['presets', 'spectra'], 'readwrite');
    transaction.objectStore('presets')[overwrite ? 'put' : 'add'](preset);
    for (const entry of preset.imports) transaction.objectStore('spectra').put(entry);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error?.name === 'ConstraintError'
      ? new Error('Another saved plot uses this name. Select it for replacement or choose another name.')
      : transaction.error || new Error('The plot could not be saved.'));
    transaction.onerror = () => {};
  });
}

export async function readRecoveries() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('recoveries').objectStore('recoveries').getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.savedAt - a.savedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function saveRecovery(record) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['recoveries', 'spectra'], 'readwrite');
    const store = transaction.objectStore('recoveries');
    store.put(record);
    for (const entry of record.imports) transaction.objectStore('spectra').put(entry);
    const request = store.getAll();
    request.onsuccess = () => {
      for (const old of request.result.sort((a, b) => b.savedAt - a.savedAt).slice(20)) store.delete(old.id);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error('The recovery draft could not be saved.'));
    transaction.onerror = () => {};
  });
}
