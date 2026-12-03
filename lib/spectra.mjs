export const COLORS = ['#537446', '#b26d31', '#806099', '#397f85', '#b84b5e', '#809124', '#536eaf', '#996457'];
export const STYLES = { '-': 'Solid', '--': 'Dashed', '-.': 'Dash-dot', ':': 'Dotted' };

export const DEFAULT_SETTINGS = {
  title: '', xMin: 0.4, xMax: 2.6, yMin: null, yMax: null, continuum: false,
  normalization: 'none', normWavelength: 2.2, normMethod: 'nearest',
  maskCO2: false, co2Min: 1.94, co2Max: 2.11,
  width: 6, height: 6, fontSize: 11, spectrumLabels: true,
  bandLabels: true, bandLabelDecimals: 2, bandLabelAutoPrecision: false, snapBands: false, grid: false, legend: false, yTicks: false, dpi: 300,
  xTitle: 'Wavelength (µm)', yTitle: '',
  xTitleVisible: true, yTitleVisible: true,
  titleX: null, titleY: null, xTitleX: null, xTitleY: null, yTitleX: null, yTitleY: null,
  co2Label: 'Residual\natm CO₂', co2LabelX: null, co2LabelY: null,
  legendPlacement: 'inside', legendX: null, legendY: null,
  parameterPrecision: 3,
};

const numberText = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function spectrumFileIssue(name) {
  if (/\.(csv|tsv|txt)$/i.test(name)) return '';
  return 'Unsupported file format. Export one sample as a two-column CSV, TSV, or TXT file (wavelength, reflectance); renaming the extension is not sufficient.';
}

// Excel's Unicode Text export is UTF-16, whereas CSV exports are usually UTF-8.
// Use this same decoder for disk builds, imports, and bundled originals.
export function decodeSpectrumText(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let encoding = 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  else {
    const sample = bytes.subarray(0, 256);
    let even = 0, odd = 0;
    sample.forEach((byte, i) => { if (!byte) i % 2 ? odd++ : even++; });
    if (odd > sample.length / 5 && even < sample.length / 20) encoding = 'utf-16le';
    else if (even > sample.length / 5 && odd < sample.length / 20) encoding = 'utf-16be';
  }
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('Binary data');
    return text;
  } catch {
    throw new Error('Cannot decode this text file. Export as UTF-8 CSV or Excel Unicode Text (UTF-16), with wavelength and reflectance columns.');
  }
}

function spectrumColumns(line, separator) {
  if (separator === 'space') return line.split(/\s+/).map(part => part.replace(/^"|"$/g, ''));
  const columns = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === separator && !quoted) { columns.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  if (quoted) throw new Error('Unclosed quoted field. Use one wavelength and reflectance pair per line.');
  columns.push(cell.trim());
  return columns;
}

function spectrumHeaderUnit(label) {
  if (/cm\s*(?:\^?\s*[-−]\s*1|⁻¹)|1\s*\/\s*cm/i.test(label)) return 'cm-1';
  if (/^wavenumber$/i.test(label)) return 'cm-1';
  if (/\bnm\b|nanomet/i.test(label)) return 'nm';
  if (/[µμu]m\b|micron|micromet/i.test(label)) return 'um';
  if (/\([^)]*\)|\[[^\]]*\]/.test(label)) throw new Error(`Unsupported wavelength unit in "${label}". Use nm, µm, or wavenumber (cm^-1).`);
  return null;
}

function spectrumSeparator(line) {
  if (line.includes(';')) return ';';
  if (line.includes('\t')) return '\t';
  const tokens = line.split(/\s+/);
  if (tokens.length === 2 && tokens.every(value => !/^,|,$/.test(value) && numberText.test(value.replace(/−/g, '-').replace(',', '.')))) return 'space';
  return line.includes(',') ? ',' : 'space';
}

export function parseSpectrum(csv, unit = 'auto', { allowExtraColumns = false } = {}) {
  const pairs = [];
  const metadata = {};
  const notices = [];
  let delimiter;
  let headerUnit;
  let reversed = false;
  let hasHeader = false;
  let missing = 0;
  let run = 0;
  let previous = -Infinity;
  const lines = csv.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const visorPreamble = lines.some(line => /^"?(?:Sample Name|Spectrum ID|Database of Origin)"?\s*,/i.test(line));
  const axisLabel = /^(?:wavelength|wavenumber|lambda|λ)(?:\s*(?:\([^)]*\)|\[[^\]]*\]))?$/i;
  const headerColumns = (content, separator) => {
    if (separator === 'space') {
      const match = content.match(/^((?:wavelength|wavenumber|lambda|λ)(?:\s*[([][^)\]]*[)\]])?)\s+((?:reflectance|response)(?:\s*[([][^)\]]*[)\]])?)$/i)
        || content.match(/^((?:reflectance|response)(?:\s*[([][^)\]]*[)\]])?)\s+((?:wavelength|wavenumber|lambda|λ)(?:\s*[([][^)\]]*[)\]])?)$/i);
      if (match) return match.slice(1);
    }
    return spectrumColumns(content, separator);
  };
  // VISOR has free-form, sometimes numeric-looking metadata before its table.
  const tableStart = lines.findIndex(line => {
    const content = line.trim().replace(/^#\s*/, '');
    if (!/wavelength|wavenumber|lambda|λ/i.test(content)) return false;
    const separator = spectrumSeparator(content);
    return headerColumns(content, separator).some(value => axisLabel.test(value));
  });
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const clean = lines[lineIndex].trim();
    if (!clean) continue;
    const content = clean.replace(/^#\s*/, '');
    const separator = delimiter || spectrumSeparator(content);
    // VISOR metadata may itself contain commas or quoted JSON.
    const at = content.indexOf(',');
    const key = content.slice(0, at).trim().replace(/^"|"$/g, '');
    if (!pairs.length && at >= 0 && ['Sample Name', 'Spectrum ID', 'Database of Origin', 'Grain Size Description', 'Locality', 'Viewing Geometry', 'Sample Description', 'Instrument', 'Spectral processing', 'Band support JSON'].includes(key)) {
      metadata[key] = content.slice(at + 1).trim().replace(/^"|"$/g, '').replace(/""/g, '"');
      continue;
    }
    if (visorPreamble && tableStart >= 0 && lineIndex < tableStart) continue;
    const columns = headerColumns(content, separator);
    while (columns.length > 2 && columns[columns.length - 1] === '') columns.pop();
    if (columns.every(value => !value)) continue;
    const numeric = value => {
      let normalized = String(value ?? '').replace(/−/g, '-');
      if (separator !== ',') normalized = normalized.replace(',', '.');
      return numberText.test(normalized) ? Number(normalized) : NaN;
    };
    const wavelengthColumn = columns.findIndex(value => axisLabel.test(value));
    if (wavelengthColumn >= 0) {
      if (pairs.length || hasHeader) throw new Error(`Line ${lineIndex + 1}: repeated table header. Export one sample per file.`);
      if (columns.length > 2) throw new Error(`Line ${lineIndex + 1}: multiple sample columns or transposed data. Export one sample per file as two columns, with one wavelength per row.`);
      // Whitespace headers may have a unit separated from the column name.
      hasHeader = true;
      delimiter = separator;
      reversed = wavelengthColumn === 1;
      headerUnit = spectrumHeaderUnit(columns[wavelengthColumn]);
      if (reversed) notices.push('Reordered the labeled columns to wavelength, reflectance.');
      continue;
    }
    if (clean.startsWith('#')) continue;
    const [a, b] = reversed ? [columns[1], columns[0]] : columns;
    const x = numeric(a);
    if (!Number.isFinite(x)) {
      if (hasHeader || pairs.length) throw new Error(`Line ${lineIndex + 1}: invalid wavelength. Use numeric wavelength and reflectance columns; mark missing reflectance as NaN.`);
      continue;
    }
    if (columns.length !== 2 && !(allowExtraColumns && columns.length > 2)) throw new Error(`Line ${lineIndex + 1}: found ${columns.length} columns. Export one sample per file as two columns (wavelength, reflectance), with one wavelength per row; transpose horizontal tables first.`);
    let y = numeric(b);
    if (!Number.isFinite(y) && !/^(?:nan|null|n\/a|na|nodata)?$/i.test(b)) throw new Error(`Line ${lineIndex + 1}: invalid reflectance "${b}". Use numeric values or NaN for missing data.`);
    if (x <= 0) throw new Error(`Line ${lineIndex + 1}: wavelength or wavenumber must be greater than zero.`);
    if (y === 65535 || y === -9999) { y = NaN; missing++; }
    if (x < previous) run++;
    pairs.push([x, Number.isFinite(y) ? y : null, 'segment-' + run]);
    previous = x;
    delimiter = separator;
  }
  if (!pairs.length) throw new Error('No numeric wavelength and reflectance pairs were found. Export one sample as a two-column CSV, TSV, or TXT file (wavelength, reflectance), with one wavelength per row.');
  if (pairs.length < 2 || new Set(pairs.map(pair => pair[0])).size < 2) throw new Error('At least two distinct wavelengths are required. Transpose horizontal tables to one wavelength and reflectance pair per row.');
  if (!pairs.some(pair=>Number.isFinite(pair[1]))) throw new Error('No finite reflectance samples were found.');
  if (allowExtraColumns) notices.push('Known bundled source: using wavelength and reflectance from columns 1 and 2; additional columns are omitted.');
  if (!hasHeader) {
    const xs = pairs.map(pair => pair[0]), ys = pairs.map(pair => pair[1]).filter(Number.isFinite);
    const [, xMax] = extent(xs), [yMin] = extent(ys);
    if (xMax <= 100 && yMin >= 300) throw new Error('The columns appear reversed: reflectance first, wavelength second. Put wavelength first or add a Reflectance,Wavelength (nm) header.');
    notices.push('No axis header: assumed wavelength first, reflectance second; inferred nm when the maximum wavelength exceeds 20, otherwise µm. Add a header to specify units (including cm^-1) and column order.');
  }
  const inputUnit = unit !== 'auto' ? unit : headerUnit || (extent(pairs.map(pair => pair[0]))[1] > 20 ? 'nm' : 'um');
  if (!['nm', 'um', 'cm-1'].includes(inputUnit)) throw new Error('Unsupported wavelength unit. Use nm, µm, or cm^-1.');
  const wavelength = x => inputUnit === 'cm-1' ? 10000 / x : inputUnit === 'nm' ? x / 1000 : x;
  // A descending wavenumber table is an ascending wavelength run.
  if (inputUnit === 'cm-1') {
    run = 0; previous = -Infinity;
    for (const pair of pairs) {
      const x = wavelength(pair[0]);
      if (x < previous) run++;
      pair[2] = 'segment-' + run;
      previous = x;
    }
    notices.push('Converted wavenumber (cm^-1) to wavelength (µm).');
  }
  for (const pair of pairs) pair[0] = wavelength(pair[0]);
  if (pairs.some(pair => !Number.isFinite(pair[0]) || pair[0] <= 0)) throw new Error('Wavelength conversion is outside the supported numeric range. Check the axis values and units.');
  const directions = new Set(pairs.slice(1).map((pair, i) => Math.sign(pair[0] - pairs[i][0])).filter(Boolean));
  if (directions.size === 1) for (const pair of pairs) pair[2] = 'segment-0';
  pairs.sort((a, b) => a[0] - b[0]);
  if (missing) notices.push(`Treated ${missing} no-data reflectance value${missing === 1 ? '' : 's'} (65535 or -9999) as gaps.`);
  if (!hasHeader && pairs[0][0] >= 3) notices.push('The inferred wavelength range starts above 3 µm. If the first column is wavenumber, add a Wavenumber (cm^-1) header before importing.');
  let support = [];
  try { support = JSON.parse(metadata['Band support JSON'] || '[]'); } catch {}
  const detectors = new Map(support.map(row => [Number(row[0]).toFixed(3), String(row[1])]));
  const instrument = String(metadata.Instrument || '').toUpperCase();
  const segments = pairs.map(([x,,segment]) => detectors.get((x * 1000).toFixed(3))
    || (instrument === 'CRISM' ? (x <= 1.0102 ? 'S' : 'L') : segment));
  const result = { x: pairs.map(pair => pair[0]), y: pairs.map(pair => pair[1]), segments, metadata, inputUnit, notices };
  return { ...result, breaks: spectralBreaks(result) };
}

// Keep detector runs and missing-channel gaps even when overlapping detectors
// are interleaved by wavelength sorting. The threshold is relative to each run.
export function spectralBreaks(data) {
  const groups = new Map();
  data.x.forEach((x,i) => {
    const segment = data.segments?.[i] || 'spectrum';
    if (!groups.has(segment)) groups.set(segment, []);
    groups.get(segment).push(i);
  });
  const breaks = data.x.map(() => false);
  for (const indices of groups.values()) {
    const steps = indices.slice(1).map((i,j) => data.x[i]-data.x[indices[j]]).filter(v=>v>0).sort((a,b)=>a-b);
    const median = steps[Math.floor(steps.length/2)] || Infinity;
    indices.forEach((i,j) => {
      const prev = indices[j-1];
      breaks[i] = Boolean(data.breaks?.[i] || !j || data.x[i]-data.x[prev]>3*median
        || !Number.isFinite(data.y[i]) || !Number.isFinite(data.y[prev]));
    });
  }
  return breaks;
}

export function extent(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

// Ranges include processing and any existing offsets. Place each new trace
// below the visible stack, retaining the original reflectance scale.
export function nextStackOffset(range, stackedRanges) {
  const valid = stackedRanges.filter(([low, high]) => Number.isFinite(low) && Number.isFinite(high));
  if (!valid.length || !range.every(Number.isFinite)) return 0;
  const ranges = [range, ...valid];
  const height = Math.max(...ranges.map(([low, high]) => high - low));
  const magnitude = Math.max(...ranges.map(([low, high]) => Math.abs(high - low) || Math.max(Math.abs(low), Math.abs(high))));
  const gap = Math.max(0.015, height * 0.17, magnitude * 0.015);
  return Math.min(...valid.map(([low]) => low)) - range[1] - gap;
}

function normalizationValue(x, y, target, method, segments, breaks) {
  if (target <= x[0]) return y[0];
  const last = x.length - 1;
  if (target >= x[last]) return y[last];
  const right = x.findIndex(value => value >= target);
  const left = right - 1;
  if (method === 'nearest') return target - x[left] <= x[right] - target ? y[left] : y[right];
  if (segments[left] !== segments[right] || breaks[right]) return null;
  const fraction = (target - x[left]) / (x[right] - x[left]);
  return y[left] + fraction * (y[right] - y[left]);
}

export function cleanSmoothing(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 2) throw new Error('Smoothing supports up to two ordered passes.');
  return value.map(pass => {
    if (!pass || !['median', 'mean'].includes(pass.type) || !Number.isInteger(pass.width) || pass.width < 3 || pass.width > 101 || pass.width % 2 !== 1) throw new Error('Filter width must be an odd number from 3 to 101.');
    return { type: pass.type, width: pass.width };
  });
}

export function smoothSpectrum(spectrum, passes) {
  passes = cleanSmoothing(passes);
  if (!passes.length) return spectrum;
  let y = spectrum.y;
  // Shorten centered windows at endpoints and gaps; never bridge missing data
  // or detector boundaries. Each pass reads the completed previous pass.
  const runs = [];
  for (let i = 0; i < y.length;) {
    if (!Number.isFinite(y[i])) { i++; continue; }
    const start = i++;
    while (i < y.length && Number.isFinite(y[i]) && !spectrum.breaks?.[i] && spectrum.segments?.[i] === spectrum.segments?.[i-1]) i++;
    runs.push([start, i]);
  }
  for (const pass of passes) {
    const next = [...y], radius = (pass.width - 1) / 2;
    for (const [start, end] of runs) for (let i = start; i < end; i++) {
      const window = y.slice(Math.max(start, i-radius), Math.min(end, i+radius+1));
      if (pass.type === 'mean') next[i] = window.reduce((sum, v) => sum+v, 0) / window.length;
      else { window.sort((a,b) => a-b); const n=window.length; next[i]=(window[(n-1)>>1]+window[n>>1])/2; }
    }
    y = next;
  }
  return { ...spectrum, y };
}

export function prepareSpectrum(spectrum, settings, offset = 0) {
  const x = [];
  let y = [];
  const indices = [];
  for (let i = 0; i < spectrum.x.length; i++) {
    const wavelength = spectrum.x[i];
    if (wavelength < settings.xMin || wavelength > settings.xMax) continue;
    x.push(wavelength);
    y.push(spectrum.y[i]);
    indices.push(i);
  }
  if (!x.length) return { x, y, notices: [] };
  const notices = [...(spectrum.notices || [])];
  const segments = indices.map(i => spectrum.segments?.[i] || 'spectrum');
  const breaks = indices.map(i => Boolean(spectrum.breaks?.[i]));
  const valid = y.map((v,i)=>Number.isFinite(v)?i:-1).filter(i=>i>=0);
  if (!valid.length) return { x, y, segments, breaks, notices };
  const last = x.length - 1;
  const firstValid = valid[0], lastValid = valid[valid.length-1];
  if (settings.continuum && x[lastValid] > x[firstValid]) {
    const firstY = y[firstValid];
    const slope = (y[lastValid] - firstY) / (x[lastValid] - x[firstValid]);
    y = y.map((value, i) => Number.isFinite(value) ? value / ((firstY + slope * (x[i] - x[firstValid])) || 1e-6) : null);
  }
  if (settings.normalization === 'minmax') {
    const [min, max] = extent(y);
    y = y.map(value => Number.isFinite(value) ? max > min ? (value - min) / (max - min) : 0 : null);
  } else if (settings.normalization === 'one_at') {
    const target = settings.normWavelength;
    const vx=valid.map(i=>x[i]), vy=valid.map(i=>y[i]);
    const divisor = normalizationValue(vx, vy, target, settings.normMethod,valid.map(i=>segments[i]),valid.map(i=>breaks[i] || (i>0&&!Number.isFinite(y[i-1]))));
    if (target < vx[0] || target > vx[vx.length-1]) notices.push('Normalization wavelength is outside the sampled range. The nearest endpoint was used.');
    if (divisor && Number.isFinite(divisor)) y = y.map(value => Number.isFinite(value) ? value / divisor : null);
    else notices.push('Normalization was skipped because the reference reflectance is zero or invalid.');
  }
  const result = { x, y: y.map(value => Number.isFinite(value) ? value + offset : null), segments, breaks, notices };
  for (const field of ['channels','coverage','quality']) if (spectrum[field]) result[field] = indices.map(i=>spectrum[field][i]);
  return result;
}

export function yAxisLabel(settings) {
  const terms = ['offset'];
  if (settings.continuum) terms.push('continuum-removed');
  if (settings.normalization === 'minmax') terms.push('normalized to min-max');
  if (settings.normalization === 'one_at') terms.push(`normalized to 1 at ${settings.normWavelength} µm`);
  return `Reflectance (${terms.join(', ')})`;
}

export function safeName(value) {
  return String(value || 'GinkgoPlot').trim().replace(/[<>:"/\\|?*\x00-\x1f]+/g, '–').replace(/[. ]+$/, '').slice(0, 110) || 'GinkgoPlot';
}

export function csvCell(value) {
  const str = String(value ?? '');
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
export const SPECTRUM_DIRECTORIES = {
  'laboratory spectra': 'laboratory',
  'spacecraft spectra': 'planetary',
  'organism spectra': 'organism',
  // Keep previously imported folder layouts readable.
  'laboratory': 'laboratory',
  'non-laboratory': 'planetary',
};

export const SPECTRUM_CATEGORY_LABELS = { laboratory: 'Laboratory', planetary: 'Spacecraft', organism: 'Organism', other: 'Other' };

export function spectrumLocation(parts) {
  const index = parts.findIndex(part => Object.prototype.hasOwnProperty.call(SPECTRUM_DIRECTORIES, part.toLowerCase()));
  if (index < 0) return null;
  const kind = SPECTRUM_DIRECTORIES[parts[index].toLowerCase()];
  const folder = index + 2 < parts.length ? parts[index + 1] : '';
  if (kind === 'laboratory') {
    const group = folder ? folder.charAt(0).toUpperCase() + folder.slice(1) : 'Other laboratory spectra';
    return { kind, group, project: null };
  }
  const group = folder || (kind === 'organism' ? 'Organism spectra' : 'Spacecraft observations');
  return { kind, group, project: folder || null };
}

export function spectrumCategories(entry) {
  const explicit = entry.categories || [entry.category || entry.kind];
  const categories = explicit.filter(value => Object.prototype.hasOwnProperty.call(SPECTRUM_CATEGORY_LABELS, value));
  if (categories.length) return [...new Set(categories)];
  const inferred = (entry.sources || []).map(source => spectrumLocation(source.split('/'))?.kind).filter(Boolean);
  return inferred.length ? [...new Set(inferred)] : ['other'];
}

export function spectrumName(entry) {
  if (spectrumCategories(entry).includes('laboratory')) return entry.group || entry.filename.replace(/\.[^.]+$/, '');
  return entry.suggestedName || entry.metadata?.['Sample Name'] || entry.filename.replace(/\.[^.]+$/, '');
}

export function spectrumProjects(entry) {
  if (entry.projects?.length) return entry.projects;
  const folders = (entry.sources || []).map(source => spectrumLocation(source.split('/'))?.project).filter(Boolean);
  return [...new Set(folders.length ? folders : [entry.collection || entry.group || 'Ungrouped'])];
}

