import { COLORS, DEFAULT_SETTINGS, STYLES, SPECTRUM_CATEGORY_LABELS, spectrumCategories, spectrumName, spectrumProjects, parseSpectrum, decodeSpectrumText, spectrumFileIssue, nextStackOffset, prepareSpectrum, extent, safeName, csvCell, spectrumLocation, yAxisLabel, cleanSmoothing, smoothSpectrum } from './lib/spectra.mjs';
import { paintChart, chartDimensions, legendText, plotBounds, sampledY, snapWavelength, dragTarget, nearestPoint, pngAtDpi, labelCenter, rotatedLabelAnchor } from './lib/chart.mjs';
import { key, fresh, fromPreset, readDraft, saveDraft, projectSignature, writeProjectFile, cleanSettings, cleanProject, cleanImport, readImports, saveImports, readPresets, saveUserPreset, readRecoveries, saveRecovery, readLibraryConnection, saveLibraryConnection } from './lib/projects.mjs';
import { rebuildSpectrumLibrary, mergeLibraryHistory, excludedReleaseSpectrum, spectrumCurveBytes } from './lib/library.mjs';
import { readDiskLibrary, readLibraryApplication, libraryApplicationHtml, writeLibraryApplication, copySpectrumToDisk } from './lib/disk-library.mjs';
import { initGinkgo } from './lib/ginkgo.mjs';
import { INSTRUMENT_PROFILES } from './lib/instruments.mjs';
import { cleanConvolution, convolveSpectrum, restoreInstrumentSampling } from './lib/convolution.mjs';
import { PARAMETERS, PARAMETER_MAP, parameterRecipeVersion, calculateParameters, formatParameter, parameterColumns } from './lib/parameters.mjs';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const pretty = value => Number(Number(value).toPrecision(7)).toString();
const stem = value => value.replace(/\.[^.]+$/, '');
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const shortLabel = value => value.trim().split('\n')[0].trim();
const isSpacecraft = entry => spectrumCategories(entry).includes('planetary');
const kindLabel = entry => [...spectrumCategories(entry).map(value => SPECTRUM_CATEGORY_LABELS[value]), ...(entry.kind === 'imported' ? ['Browser only'] : [])].join(' · ');
const displayName = spectrumName;

let state;
let presets = [];
let userPresets = [];
let recoveryDrafts = [];
let projectSaveInProgress = false;
let workspaceSwitchInProgress = false;
let draftStorageAvailable = true;
const projectFiles = new WeakMap();
const downloadedProjects = new WeakMap();
const workspaceLineages = new WeakMap();
let catalog = [];
let entries = new Map();
const imported = new Map();
let libraryData;
let libraryRoot = null;
let libraryWritable = false;
let libraryRefreshInProgress = false;
let pendingLibraryDownload = null;
let lastLibraryReport = null;
let lastLibraryMessage = '';
const bundledSpectra = new Map();
const undo = [];
const redo = [];
let kind = 'all';
let selected = null;
let previewMode = 'raw';
let listLimit = 40;
let actualRatio = true;
let toastTimer;
let drawId = 0;
let previewId = 0;
let traces = [];
let layout;
let paintedProject;
let plotDrag = null;
let previewDrag = null;
let viewport = null;
let panMode = false;
let lastPlotDragAt = -Infinity;
let plotSelection = null;
let editingTarget = null;
const positionOrigins = new WeakMap();
let hoverFrame;
let touchedDraft = false;
let exportInProgress = false;
let importInProgress = false;
let convolutionInProgress = false;
let parameterInProgress = false;
let parameterChoices = null;
const recentColorsKey = 'ginkgoplot.recent-colors.v1';
let recentColors = [];
try {
  const saved = JSON.parse(localStorage.getItem(recentColorsKey) || '[]');
  if (Array.isArray(saved)) recentColors = [...new Set(saved.map(hexColor).filter(Boolean))].slice(0, 16);
} catch {}

function hexColor(value) {
  const hex = String(value ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) return '#' + [...hex].map(char => char + char).join('').toUpperCase();
  return /^[0-9a-f]{6}$/i.test(hex) ? '#' + hex.toUpperCase() : null;
}

function colorSwatches() {
  return recentColors.map(color => `<button type="button" class="recent-color" data-recent-color="${color}" style="background:${color}" title="Use ${color}" aria-label="Use color ${color}"></button>`).join('');
}

function rememberColor(color) {
  color = hexColor(color);
  if (!color) return;
  recentColors = [color, ...recentColors.filter(item => item !== color)].slice(0, 16);
  try { localStorage.setItem(recentColorsKey, JSON.stringify(recentColors)); } catch {}
}

function notify(message, error = false) {
  const toast = $('toast');
  toast.classList.toggle('error', error);
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 6500 : 3600);
}

const entryFor = id => imported.get(id) || entries.get(id) || libraryData?.archives?.[id]?.entry;

function decodeBase64(value) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(value);
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function readBundledLibrary() {
  const bytes = decodeBase64($('library-data').textContent.trim());
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

async function getSpectrum(id) {
  const local = imported.get(id);
  if (local) {
    if(!local.data.segments) local.data=restoreInstrumentSampling({...local.data,metadata:local.metadata||local.data.metadata},local.filename);
    return local.data;
  }
  if (!bundledSpectra.has(id)) {
    const encoded = libraryData.originals[id] || libraryData.archives?.[id]?.original;
    if (!encoded) throw new Error('Spectrum data is unavailable.');
    const text = decodeSpectrumText(decodeBase64(encoded));
    const entry = entryFor(id);
    const data = parseSpectrum(text, entry?.inputUnit, { allowExtraColumns: entry?.allowExtraColumns });
    if (!entries.has(id)) data.notices.push('Using an archived source copy. The source was changed, removed, or could not be read during library refresh.');
    bundledSpectra.set(id, data);
  }
  return bundledSpectra.get(id);
}

async function getRowSpectrum(row) {
  const source = await getSpectrum(row.id);
  return smoothSpectrum(row.convolution ? convolveSpectrum(source, row.convolution) : source, row.smoothing);
}

function smoothingPaths(row) {
  const entry = entryFor(row.id);
  return (entry?.paths?.length ? entry.paths : entry?.sources || []).map(path => path.replaceAll('\\', '/').replace(/^spectra\//, ''));
}

function refreshSmoothing(load = true) {
  const select = $('smoothing-spectrum'), previous = select.value;
  select.innerHTML = state.spectra.map(row => `<option value="${escape(row.key)}">${escape(shortLabel(row.label) || entryFor(row.id)?.filename || row.id)}</option>`).join('');
  select.value = state.spectra.some(row => row.key === plotSelection?.key) ? plotSelection.key : state.spectra.some(row => row.key === previous) ? previous : state.spectra[0]?.key || '';
  const folder = $('smoothing-folder'), previousFolder = folder.value, folders = new Set();
  for (const row of state.spectra) for (const path of smoothingPaths(row)) {
    const parts = path.split('/'); parts.pop();
    while (parts.length) { folders.add(parts.join('/')); parts.pop(); }
  }
  folder.innerHTML = [...folders].sort().map(path => `<option value="${escape(path)}">spectra / ${escape(path.replaceAll('/', ' / '))}</option>`).join('');
  if (folders.has(previousFolder)) folder.value = previousFolder;
  const scope = $('smoothing-scope').value;
  $('smoothing-spectrum-field').hidden = scope !== 'selected';
  $('smoothing-folder-field').hidden = scope !== 'folder';
  $('smoothing-apply').disabled = !state.spectra.length || scope === 'folder' && !folder.value;
  if (load && scope === 'selected') {
    const row = state.spectra.find(row => row.key === select.value);
    for (const [index, name] of ['first', 'second'].entries()) {
      const pass = row?.smoothing?.[index];
      $('smoothing-' + name).value = pass?.type || 'none';
      $('smoothing-' + name + '-width').value = pass?.width || 3;
    }
  }
  $('smoothing-status').textContent = `${state.spectra.filter(row => row.smoothing?.length).length} of ${state.spectra.length} plotted spectra smoothed.`;
}

function applySmoothing() {
  try {
    const passes = cleanSmoothing(['first', 'second'].flatMap(name => {
      const type = $('smoothing-' + name).value;
      return type === 'none' ? [] : [{type, width:Number($('smoothing-' + name + '-width').value)}];
    }));
    const scope = $('smoothing-scope').value, folder = $('smoothing-folder').value;
    const targets = state.spectra.filter(row => scope === 'all' || (scope === 'folder' ? smoothingPaths(row).some(path => path.startsWith(folder + '/')) : row.key === $('smoothing-spectrum').value));
    if (!targets.length) return;
    const keys = new Set(targets.map(row => row.key));
    setState({...state, spectra:state.spectra.map(row => keys.has(row.key) ? {...row, smoothing:passes.map(pass => ({...pass}))} : row)});
    notify(`${passes.length ? 'Smoothing applied to' : 'Smoothing removed from'} ${targets.length} spectrum/spectra.`);
  } catch (error) { notify(error.message, true); }
}

async function spectrumDigest(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function renderLibraryConnection() {
  $('library-storage-status').textContent = libraryWritable ? 'Disk library connected. Import saves originals to disk.'
    : libraryRoot ? 'Disk library requires reconnection.'
    : 'Imports are stored in this browser until the disk library is connected.';
  $('import-file-help').textContent = libraryWritable ? 'Save originals to the disk library' : 'Browser only · export a project to keep these samples';
  $('import-folder-help').textContent = libraryWritable ? 'Copy spectra into the disk library' : 'Browser only · grouped by subfolders';
  $('refresh-library').disabled = libraryRefreshInProgress || importInProgress;
  $('library-last-report').hidden = !lastLibraryReport && !libraryData?.report;
}

function showLibraryReport(report, message = '') {
  if (!report) { report = lastLibraryReport || libraryData.report; message = lastLibraryMessage; }
  if (!report) return;
  lastLibraryReport = report; lastLibraryMessage = message;
  $('library-report-summary').textContent = message || `${report.loaded} spectra loaded. ${report.added} added, ${report.changed} changed, ${report.removed} removed or unreadable; ${report.skipped} skipped. Changes saved in GinkgoPlot.html.`;
  const list = $('library-report-list'); list.replaceChildren();
  for (const issue of [...(report.issues || [])].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'))) {
    const item = document.createElement('li');
    item.textContent = `${issue.path}: ${issue.level === 'error' ? 'Skipped. ' : ''}${issue.message}`;
    list.append(item);
  }
  $('download-library').hidden = !pendingLibraryDownload;
  if (!$('library-report').open) $('library-report').showModal();
}

function applyLibraryBundle(bundle, payload) {
  libraryData = bundle; catalog = bundle.catalog; presets = bundle.presets;
  entries = new Map(catalog.map(entry => [entry.id, entry]));
  bundledSpectra.clear();
  const folder = $('folder-filter').value;
  $('folder-filter').replaceChildren(new Option('All library spectra', ''), ...bundle.folders.map(path => new Option(path ? 'spectra / ' + path.replaceAll('/', ' / ') : 'spectra /', path || '.')));
  $('folder-filter').value = [...$('folder-filter').options].some(option => option.value === folder) ? folder : '';
  $('library-data').textContent = payload;
  renderPresets(); renderGroups(); renderLibrary(); renderLibraryConnection();
  if (selected && !entryFor(selected)) selected = null;
  refresh(); drawPreview();
}

async function refreshLibraryFromRoot(root, extraIssues = []) {
  const disk = await readDiskLibrary(root);
  const previous = mergeLibraryHistory(libraryData, await readLibraryApplication(disk.html));
  const bundle = await rebuildSpectrumLibrary(disk.files, { previous, digest: spectrumDigest,
    onProgress: ({ done, total }) => { $('library-count').textContent = `Refreshing ${done} of ${total} files…`; } });
  bundle.folders = [...new Set([...bundle.folders, ...disk.folders])].sort();
  bundle.report.issues.push(...extraIssues);
  bundle.report.skipped += extraIssues.filter(issue => issue.level === 'error').length;
  const output = await libraryApplicationHtml(disk.html, bundle);
  await writeLibraryApplication(disk.appHandle, output.html);
  libraryRoot = root; libraryWritable = true; pendingLibraryDownload = null;
  try { await saveLibraryConnection(root); }
  catch { bundle.report.issues.push({ path: 'Folder connection', level: 'notice', message: 'The library was saved to disk, but this browser could not remember the folder. Choose it again on the next Refresh.' }); }
  applyLibraryBundle(bundle, output.payload);
  showLibraryReport(bundle.report);
  notify(`Library refreshed: ${bundle.catalog.length} spectra, ${bundle.report.skipped} skipped.`, Boolean(bundle.report.skipped));
  return bundle;
}

async function refreshDiskLibrary(chooseFolder = false) {
  if (libraryRefreshInProgress || importInProgress || projectSaveInProgress || workspaceSwitchInProgress) return;
  if (typeof window.showDirectoryPicker !== 'function') { $('library-folder').click(); return; }
  libraryRefreshInProgress = true; renderLibraryConnection();
  try {
    const root = !chooseFolder && libraryRoot ? libraryRoot : await window.showDirectoryPicker({ id: 'ginkgoplot-library', mode: 'readwrite' });
    let permission = root.queryPermission ? await root.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (permission !== 'granted' && root.requestPermission) permission = await root.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') throw new Error('Read/write permission is needed to refresh the disk library. Click Refresh and allow access to the GinkgoPlot folder.');
    await refreshLibraryFromRoot(root);
  } catch (error) {
    if (error.name !== 'AbortError') {
      libraryWritable = false;
      showLibraryReport({ issues: [{ path: 'Library refresh', message: error.message, level: 'error' }] }, `The library was not refreshed. ${error.message} Your current library is unchanged.`);
      notify('Library refresh failed. See the refresh report.', true);
    }
  } finally { libraryRefreshInProgress = false; renderLibraryConnection(); renderLibrary(); }
}

async function refreshSelectedFolder(input) {
  if (libraryRefreshInProgress || importInProgress) return;
  const chosen = [...input]; if (!chosen.length) return;
  libraryRefreshInProgress = true; renderLibraryConnection();
  try {
    const paths = chosen.map(file => ({ file, path: file.webkitRelativePath.split('/').slice(1).join('/') }));
    const app = paths.find(item => item.path === 'GinkgoPlot.html');
    if (!app) throw new Error('Choose the GinkgoPlot app folder containing GinkgoPlot.html and spectra.');
    const files = paths.filter(item => item.path.startsWith('spectra/')).map(item => ({ path: item.path.slice(8), read: () => item.file.arrayBuffer() }));
    if (!files.length) throw new Error('The selected folder has no files in spectra.');
    const html = await app.file.text();
    const previous = mergeLibraryHistory(libraryData, await readLibraryApplication(html));
    const bundle = await rebuildSpectrumLibrary(files, { previous, digest: spectrumDigest });
    const output = await libraryApplicationHtml(html, bundle);
    pendingLibraryDownload = output.html; libraryWritable = false;
    applyLibraryBundle(bundle, output.payload);
    showLibraryReport(bundle.report, `${bundle.catalog.length} spectra loaded; ${bundle.report.skipped} skipped. This browser cannot update GinkgoPlot.html directly. Download the updated app below and replace your old copy to keep the refreshed library. Original spectrum files remain on disk.`);
  } catch (error) { showLibraryReport({ issues: [] }, `The library was not refreshed. ${error.message}`); }
  finally { libraryRefreshInProgress = false; renderLibraryConnection(); renderLibrary(); }
}

async function addFilesToDiskLibrary(files) {
  importInProgress = true; $('import-spectrum').disabled = true; renderLibraryConnection();
  const issues = [], copied = [];
  const destination = $('folder-filter').value;
  try {
    const validations = await Promise.allSettled(files.map(file => spectrumFileIssue(file.name) ? Promise.reject(new Error(spectrumFileIssue(file.name))) : importRecord(file)));
    for (let i = 0; i < files.length; i++) {
      const file = files[i], result = validations[i], relative = file.webkitRelativePath || file.name;
      if (result.status === 'rejected') { issues.push({ path: relative, message: result.reason.message, level: 'error' }); continue; }
      try {
        const parts = relative.split('/');
        const at = parts.findIndex(part => ['laboratory spectra', 'spacecraft spectra', 'organism spectra', 'laboratory', 'non-laboratory'].includes(part.toLowerCase()));
        const target = at >= 0 ? parts.slice(at) : [...(destination && destination !== '.' ? destination.split('/') : ['added spectra']), ...parts];
        const stored = await copySpectrumToDisk(libraryRoot, target, new Uint8Array(await file.arrayBuffer()));
        copied.push(stored.path);
        if (stored.renamed) issues.push({ path: stored.path, message: 'Renamed on import to preserve an existing file with different contents.', level: 'notice' });
      } catch (error) { issues.push({ path: relative, message: error.message, level: 'error' }); }
    }
    if (!copied.length) { showLibraryReport({ issues }, 'No spectrum files were added to disk. See each reason below.'); return; }
    const bundle = await refreshLibraryFromRoot(libraryRoot, issues);
    kind = 'all'; changeKind('all'); $('search').value = ''; renderGroups(); renderLibrary();
    const added = bundle.catalog.find(entry => entry.paths.some(path => copied.includes(path)));
    if (added) selectSpectrum(added.id);
    notify(`${copied.length} file(s) saved to the disk library and GinkgoPlot.html updated.`, issues.some(issue => issue.level === 'error'));
  } catch (error) {
    showLibraryReport({ issues }, `${copied.length} files were copied to disk, but the library refresh failed. ${error.message} Click Refresh to retry; the previous app file is unchanged.`);
  } finally { importInProgress = false; $('import-spectrum').disabled = false; renderLibraryConnection(); renderLibrary(); }
}

function refreshParameters() {
  if(parameterChoices==null)parameterChoices=new Set(state.spectra.flatMap(row=>(row.parameters||[]).map(p=>p.id)));
  const select=$('parameter-spectrum'),previous=select.value;
  select.innerHTML=state.spectra.map(row=>`<option value="${escape(row.key)}">${escape(shortLabel(row.label)||entryFor(row.id)?.filename||row.id)}${row.visible?'':' (hidden)'}</option>`).join('');
  const selectedKey=plotSelection?.kind==='parameter'?plotSelection.key.split('|')[0]:plotSelection?.key;
  select.value=state.spectra.some(row=>row.key===selectedKey)?selectedKey:state.spectra.some(row=>row.key===previous)?previous:state.spectra[0]?.key||'';
  $('parameter-spectrum-field').hidden=$('parameter-scope').value==='all';
  const query=$('parameter-search').value.trim().toLowerCase().replaceAll('ω','omega'),filter=$('parameter-filter').value;
  const matches=PARAMETERS.filter(p=>(filter==='all'||filter===p.instrument||filter==='experimental'&&p.experimental)&&[p.name,p.instrument,p.description,p.proxy?'CRISM-channel proxy':'',p.experimental?'experimental':''].join(' ').toLowerCase().replaceAll('ω','omega').includes(query));
  const unavailable=new Set(['BDI1000VIS','BDI1000IR','VAR','R3920']);
  const scroll=$('parameter-list').scrollTop;
  $('parameter-list').innerHTML=matches.length?matches.map(p=>`<label class="parameter-choice"><input type="checkbox" data-parameter-id="${escape(p.id)}" ${parameterChoices.has(p.id)?'checked':''}><span>${escape(p.name)}<small>${p.instrument.toUpperCase()}${p.experimental?' / Experimental':''}${p.proxy?' / Channel proxy':''}${unavailable.has(p.id)?' / Required channels absent in current profile':''}</small></span></label>`).join(''):'<p class="field-help">No matching parameters.</p>';
  $('parameter-list').scrollTop=scroll;
  $('parameter-choice-count').textContent=`${parameterChoices.size} selected; ${matches.length} of ${PARAMETERS.length} shown.`;
  const active=parameterColumns(state.spectra);
  $('parameter-active-count').textContent=active.length?`(${active.length} active)`:'';
  $('parameter-calculate').textContent=parameterInProgress?'Calculating…':'Calculate';
  $('parameter-calculate').disabled=parameterInProgress||!parameterChoices.size||($('parameter-scope').value==='all'?!state.spectra.some(row=>row.visible):!select.value);
  $('parameter-export-table').disabled=exportInProgress||!active.length;
  $('parameter-clear').disabled=parameterInProgress||!state.spectra.some(row=>row.parameters?.length);
  $('parameter-precision').value=state.settings.parameterPrecision;
}

function showParameterRecipe(id) {
  const p=PARAMETER_MAP.get(id);if(!p)return;
  $('parameter-help').innerHTML=`<strong>${escape(p.name)} (${p.instrument.toUpperCase()})</strong><p>${escape(p.definition)}</p><p>${escape(p.bands)}</p><p>${escape(p.notes)}</p><p>Source: ${escape(p.source)}. Units: ${escape(p.units)}.${p.proxy?' CRISM-channel proxy; Mastcam-Z response methods are not used.':''}</p>`;
}

async function applyParameters() {
  if(parameterInProgress)return;
  const project=state,ids=[...(parameterChoices||[])],scope=$('parameter-scope').value;
  const targets=project.spectra.filter(row=>scope==='all'?row.visible:row.key===$('parameter-spectrum').value);
  if(!ids.length||!targets.length)return;
  parameterInProgress=true;refreshParameters();
  try{
    const bindings=ids.map(id=>({id,version:parameterRecipeVersion,yOffset:0}));
    let available=0,unavailable=0;
    for(const row of targets){
      const results=calculateParameters(await getSpectrum(row.id),bindings);
      available+=results.filter(r=>r.value!=null).length;unavailable+=results.filter(r=>r.value==null).length;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(state!==project){notify('The plot changed during calculation. Calculate again for the current plot.',true);return;}
    const keys=new Set(targets.map(row=>row.key));
    setState({...project,spectra:project.spectra.map(row=>{
      if(!keys.has(row.key))return row;
      const previous=row.parameters||[];
      return {...row,parameters:[...previous.filter(p=>!ids.includes(p.id)),...bindings.map(p=>({...p,yOffset:previous.find(old=>old.id===p.id)?.yOffset||0}))]};
    })},{rebuild:false});
    $('parameter-report').textContent=`${available} values calculated; ${unavailable} unavailable. ${targets.length} ${targets.length===1?'spectrum':'spectra'}. See Results and diagnostics for details.`;
  }catch(error){$('parameter-report').textContent=error.message;notify(error.message,true);}
  finally{parameterInProgress=false;refreshParameters();}
}

function renderParameterResults(rows) {
  const blocks=[];
  for(const trace of rows){
    for(const result of trace.parameterResults||[]){
      const binding=trace.row.parameters.find(p=>p.id===result.id),info=PARAMETER_MAP.get(result.id);
      const message=[result.reason,...result.quality||[]].filter(Boolean).join(' ');
      blocks.push(`<div class="parameter-result" data-key="${escape(trace.row.key)}" data-result-id="${escape(result.id)}"><strong>${escape(shortLabel(trace.row.label)||trace.row.filename)}<br>${escape(result.id)}: <output style="color:${trace.row.color}">${escape(formatParameter(result.value,state.settings.parameterPrecision))}</output>${result.units==='1'?'':' '+escape(result.units)}</strong><p class="field-help">${escape(message||'Complete required channel coverage.')}</p><details><summary>Input and recipe</summary><p class="field-help">Original source, values as supplied. ${info?.instrument.toUpperCase()}. ${escape(result.version||'')}. ${escape(result.profileVersion||'')}. ${escape(info?.definition||'')}</p></details><label>Label vertical adjustment<input data-parameter-y type="number" step="any" value="${binding.yOffset}" aria-label="${escape(result.id)} label vertical adjustment"></label><button class="button quiet compact" data-remove-parameter type="button">Remove result</button></div>`);
    }
  }
  $('parameter-result-list').innerHTML=blocks.join('')||'<p class="field-help">No active results for visible spectra.</p>';
}

function editParameterBinding(rowKey,id,change) {
  setState({...state,spectra:state.spectra.map(row=>row.key!==rowKey?row:{...row,parameters:(row.parameters||[]).flatMap(p=>p.id!==id?[p]:change==null?[]:[{...p,...change}])})},{rebuild:false});
}

function refreshConvolution() {
  const profile = INSTRUMENT_PROFILES[$('convolve-instrument').value];
  const spectrumSelect = $('convolve-spectrum');
  const current = ['spectrum','label','legend-entry'].includes(plotSelection?.kind) ? plotSelection.key : spectrumSelect.value;
  spectrumSelect.replaceChildren(new Option('Choose a plotted spectrum…',''), ...state.spectra.map(row=>new Option(shortLabel(row.label)||entryFor(row.id)?.filename||'Spectrum',row.key)));
  spectrumSelect.value = state.spectra.some(row=>row.key===current) ? current : '';
  $('convolve-spectrum-field').hidden = $('convolve-scope').value === 'all';
  $('convolve-camera-field').hidden = profile.method !== 'response';
  $('convolve-bayer-field').hidden = profile.method !== 'response';
  $('convolve-about').textContent = `${profile.credit} ${profile.description} ${profile.method==='response'?'A filter requires its main bandpass (full width at half maximum) inside the measured source range. Internal detector gaps are interpolated; no endpoint extrapolation is used. Response tails outside that range are omitted and the remaining response is renormalized.':''}`;
  $('convolve-apply').textContent = convolutionInProgress ? 'Working…' : profile.method === 'resample' ? 'Resample' : 'Convolve';
  $('convolve-apply').disabled = convolutionInProgress || ($('convolve-scope').value==='all' ? !state.spectra.some(row=>row.visible) : !spectrumSelect.value);
}

async function applyConvolution() {
  if (convolutionInProgress) return;
  const project = state, profile = INSTRUMENT_PROFILES[$('convolve-instrument').value];
  const rows = $('convolve-scope').value==='all' ? project.spectra.filter(row=>row.visible) : project.spectra.filter(row=>row.key===$('convolve-spectrum').value);
  const replace = $('convolve-replace').checked;
  const camera = profile.method==='response'?$('convolve-camera').value:'both';
  const includeBayer = profile.method==='response'&&$('convolve-bayer').checked;
  const additions=[], replacements=new Map(), report=[];
  let skipped=0, unavailable=0;
  convolutionInProgress=true; refreshConvolution();
  try {
    for (let i=0;i<rows.length;i++) {
      const row=rows[i], sourceLabel=row.convolution?.sourceLabel ?? row.label;
      const config=cleanConvolution({profileId:profile.id,version:profile.version,camera,includeBayer,sourceLabel});
      if (row.convolution && ['profileId','version','camera','includeBayer'].every(field=>row.convolution[field]===config[field])) {skipped++;continue;}
      try {
        const data=convolveSpectrum(await getSpectrum(row.id),config);
        if(!data.y.some(v=>Number.isFinite(v))) {unavailable++; report.push(`${shortLabel(row.label)}: ${data.notices[0]||'no supported channels.'}`); continue;}
        const suffix=(profile.instrument==='Mastcam-Z'?'ZCAM':profile.instrument)+'-convolved';
        const next={...row,key:replace?row.key:key(),convolution:config,style:'--',label:sourceLabel.slice(0,300-suffix.length-3)+' ['+suffix+']',labelX:null,labelY:null};
        if(replace)replacements.set(row.key,next);else additions.push(next);
        for(const notice of data.notices)report.push(`${shortLabel(sourceLabel)}: ${notice}`);
      } catch(error) {unavailable++;report.push(`${shortLabel(row.label)}: ${error.message}`);}
      if(i%4===3)await new Promise(resolve=>requestAnimationFrame(resolve));
    }
    if(state!==project)throw new Error('The plot changed while processing. Apply again to the current plot.');
    const count=additions.length+replacements.size;
    if(count) {
      setState({...project,spectra:[...project.spectra.map(row=>replacements.get(row.key)||row),...additions]});
      const last=additions[additions.length-1]||[...replacements.values()].pop();
      selectPlotItem({kind:'spectrum',key:last.key});
    }
    const summary=`${count} ${profile.method==='resample'?'resampled':'convolved'}; ${skipped} already use this selection; ${unavailable} unavailable.`;
    $('convolve-report').textContent=[summary,...report].join('\n');
    notify(summary,unavailable>0);
  } catch(error) { $('convolve-report').textContent=error.message; notify(error.message,true); }
  finally {convolutionInProgress=false;refreshConvolution();}
}

function saveLocal() {
  if (touchedDraft) {
    try { saveDraft(state); draftStorageAvailable = true; }
    catch { draftStorageAvailable = false; }
  }
  updateSaveStatus();
}

function updateSaveStatus() {
  const file = projectFiles.get(workspaceLineages.get(state));
  const saved = userPresets.find(item => item.id === state.presetId);
  const signature = projectSignature(state);
  const status = $('save-status');
  status.textContent = file ? (file.signature === signature ? `Saved: ${file.handle.name}` : 'File has unsaved changes')
    : saved ? (projectSignature(saved.project) === signature ? 'Saved in My plots' : 'Plot has unsaved changes')
    : downloadedProjects.get(state) === signature ? 'Project copy downloaded'
    : !draftStorageAvailable ? 'Draft storage unavailable' : touchedDraft ? 'Browser draft only' : 'New plot · not saved';
  status.title = 'The current browser draft is temporary. Recent drafts keep the last 20 changed plots when switching. Save a named plot in My plots or save a project file for reuse. Browser storage can be cleared; project files are portable. Undo history lasts only for this tab.';
  $('save-project').title = file ? `Save changes to ${file.handle.name} (Ctrl+S)` : saved ? `Update “${saved.name}” in My saved plots (Ctrl+S)` : 'Save plot (Ctrl+S)';
  $('save-project').disabled = projectSaveInProgress;
  $('update-preset').hidden = !saved;
  $('update-preset').disabled = projectSaveInProgress;
}

function portableProject(project) {
  const imports = [...new Set(project.spectra.map(row => row.id))].map(id => imported.get(id)).filter(Boolean).map(cleanImport);
  return { format: 'GinkgoPlot', version: 3, project, imports };
}

async function preserveCurrentDraft() {
  if (!state.spectra.length && !state.bands.length && state.name === 'Untitled plot' && JSON.stringify(state.settings) === JSON.stringify(DEFAULT_SETTINGS)) return true;
  const signature = projectSignature(state);
  if (projectFiles.get(workspaceLineages.get(state))?.signature === signature
    || userPresets.some(item => item.id === state.presetId && projectSignature(item.project) === signature)
    || presets.some(item => item.id === state.presetId && projectSignature(fromPreset(item)) === signature)
    || recoveryDrafts.some(item => item.signature === signature)) return true;
  const snapshot = state;
  const record = { id: 'recovery-' + key(), name: snapshot.settings.title || snapshot.name, savedAt: Date.now(), signature,
    project: snapshot, imports: portableProject(snapshot).imports };
  try {
    await saveRecovery(record);
    recoveryDrafts = [record, ...recoveryDrafts].slice(0, 20);
    renderPresets();
    return state === snapshot;
  } catch (error) {
    notify(`Could not preserve the current draft. Save it before switching plots. ${error.message}`, true);
    return false;
  }
}

async function switchWorkspace(next, records = [], file) {
  if (workspaceSwitchInProgress || projectSaveInProgress) { $('presets').value = state.presetId; return false; }
  workspaceSwitchInProgress = true;
  try {
    if (!await preserveCurrentDraft()) return false;
    for (const entry of records) imported.set(entry.id, entry);
    setState(next, { resetView: true, resetPositions: true });
    if (file) projectFiles.set(workspaceLineages.get(state), { handle: file, signature: projectSignature(state) });
    renderGroups(); renderLibrary(); updateSaveStatus();
    selectSpectrum(next.spectra[0]?.id || null);
    showTab('spectra');
    return true;
  } finally {
    workspaceSwitchInProgress = false;
    $('presets').value = state.presetId;
  }
}

function wavelengthWindowChanged(before, after) {
  return before.settings.xMin !== after.settings.xMin || before.settings.xMax !== after.settings.xMax;
}

function capturePositions(project, previous = new Map()) {
  const positions = new Map(previous);
  const fields = (item, names) => Object.fromEntries(names.map(name => [name, item[name] ?? null]));
  for (const row of project.spectra) {
    const id = 'spectrum:' + row.key;
    if (!positions.has(id)) positions.set(id, fields(row, ['offset', 'labelX', 'labelY', 'labelPadding', 'labelRotation']));
  }
  for (const band of project.bands) {
    const id = 'band:' + band.key;
    if (!positions.has(id)) positions.set(id, fields(band, ['x', 'bottom', 'top', 'labelX', 'labelY', 'labelPadding']));
  }
  for (const title of ['title', 'xTitle', 'yTitle', 'co2Label']) {
    if (!positions.has(title)) positions.set(title, fields(project.settings, [title + 'X', title + 'Y']));
  }
  if (!positions.has('legend')) positions.set('legend', fields(project.settings, ['legendPlacement', 'legendX', 'legendY']));
  return positions;
}

function setState(next, { rebuild = true, resetView = false, resetPositions = false } = {}) {
  if (next === state) return;
  if (plotDrag) releasePlotDrag();
  closePlotTextEditor();
  if (resetView || wavelengthWindowChanged(state, next)) viewport = null;
  positionOrigins.set(next, capturePositions(next, resetPositions ? undefined : positionOrigins.get(state)));
  undo.push(state);
  if (undo.length > 40) undo.shift();
  redo.length = 0;
  workspaceLineages.set(next, !resetPositions ? workspaceLineages.get(state) || {} : {});
  state = next;
  if(resetView||resetPositions)parameterChoices=null;
  touchedDraft = true;
  refresh(rebuild);
}

function history(from, to) {
  if (!from.length) return;
  if (plotDrag) releasePlotDrag();
  closePlotTextEditor();
  to.push(state);
  const next = from.pop();
  if (state.presetId !== next.presetId || wavelengthWindowChanged(state, next)) viewport = null;
  state = next;
  parameterChoices=null;
  touchedDraft = true;
  refresh(true);
}

function refresh(rebuild = true) {
  refreshFigure();
  refreshSmoothing();
  refreshConvolution();
  refreshParameters();
  if (rebuild) {
    renderStack();
    renderBands();
  }
  renderLegendLabels();
  saveLocal();
  drawPlot();
  if (previewMode === 'plotted') drawPreview();
}

function showTab(tab) {
  for (const button of all('#inspector-tabs button')) {
    const active = button.dataset.tab === tab;
    button.setAttribute('aria-selected', active);
    button.tabIndex = active ? 0 : -1;
    $(`pane-${button.dataset.tab}`).hidden = !active;
  }
}

function refreshFigure() {
  const settings = state.settings;
  const visible = state.spectra.filter(row => row.visible).length;
  $('presets').value = state.presetId;
  $('reload-preset').disabled = !state.presetId;
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('auto-stack').disabled = state.spectra.length < 2;
  $('clear-offsets').disabled = !state.spectra.some(row => row.offset !== 0);
  $('fit-range').disabled = visible === 0;
  $('auto-y').hidden = settings.yMin == null && settings.yMax == null;
  $('project-title').textContent = state.presetId ? state.name.replace(/_/g, ' ') : settings.title || state.name;
  $('plot-summary').textContent = `${visible} visible ${visible === 1 ? 'spectrum' : 'spectra'} · ${pretty(settings.xMin)}–${pretty(settings.xMax)} µm`;
  const dimensions = chartDimensions(settings, state.spectra);
  $('png-details').textContent = `${settings.dpi} dpi · ${Math.round(dimensions.width / 72 * settings.dpi)} × ${Math.round(dimensions.height / 72 * settings.dpi)} px`;
  $('inspector-status').textContent = `${state.spectra.length} ${state.spectra.length === 1 ? 'spectrum' : 'spectra'} · ${state.bands.length} ${state.bands.length === 1 ? 'marker' : 'markers'}`;
  for (const control of all('[data-setting]')) {
    const value = settings[control.dataset.setting];
    if (control.type === 'checkbox') control.checked = value;
    else control.value = value ?? '';
  }
  $('normalization-controls').hidden = settings.normalization !== 'one_at';
  $('co2-controls').hidden = !settings.maskCO2;
  const faded = state.spectra.filter(row => row.visible && row.co2Eligible).length;
  $('co2-status').textContent = `${faded} of ${visible} visible spectra selected for fading. New spectra are selected by default; uncheck individual traces under Spectra.`;
  $('co2-enable-all').disabled = !state.spectra.length || (settings.maskCO2 && state.spectra.every(row => row.co2Eligible));
}

function labelEditor(item, target, open) {
  const band = target === 'band';
  const field = `data-${target}-field`;
  const align = band ? 'center' : 'left';
  const rotation = band ? 90 : 0;
  return `<details class="label-editor" ${open ? 'open' : ''}>
    <summary>Label position and style</summary>
    <div class="label-editor-body">
      <label class="check"><input ${field}="labelVisible" type="checkbox" ${item.labelVisible !== false ? 'checked' : ''}> Show this label</label>
      <div class="field-grid">
        <label>Label x (µm)<input ${field}="labelX" data-optional type="number" step="any" value="${item.labelX ?? ''}" placeholder="${band ? 'Marker center' : 'First sample'}"></label>
        <label>Label y<input ${field}="labelY" data-optional type="number" step="any" value="${item.labelY ?? ''}" placeholder="Auto"></label>
        <label>Label y padding<input ${field}="labelPadding" ${band ? 'data-optional' : ''} type="number" step="any" value="${item.labelPadding ?? ''}" placeholder="Auto" title="Applied in plotted y units when Label y is blank"></label>
        <label>Label size (pt)<input ${field}="labelFontSize" data-optional type="number" min="5" max="48" step="any" value="${item.labelFontSize ?? ''}" placeholder="Figure default"></label>
        ${band ? '' : `<label>Rotation (°)<input ${field}="labelRotation" data-optional type="number" step="any" value="${item.labelRotation ?? ''}" placeholder="${rotation}"></label>`}
        <label>Alignment<select ${field}="labelAlign" data-optional>
          <option value="">Default (${align})</option>
          ${['left', 'center', 'right'].map(option => `<option value="${option}" ${item.labelAlign === option ? 'selected' : ''}>${option}</option>`).join('')}
        </select></label>
        <label>Label color<input ${field}="labelColor" data-optional type="text" pattern="#[0-9a-fA-F]{6}" value="${item.labelColor ?? ''}" placeholder="#RRGGBB"></label>
      </div>
      <p class="field-help">Leave y blank to follow the ${band ? 'marker top' : 'first plotted point'}. Padding adds to that y value. Enter y for an exact position.</p>
    </div>
  </details>`;
}

function renderStack({ expand } = {}) {
  const container = $('spectrum-rows');
  const open = new Set(all('#spectrum-rows .stack[open]').map(el => el.dataset.key));
  const labelOpen = new Set(all('#spectrum-rows .label-editor[open]').map(el => el.closest('.stack').dataset.key));
  if (expand) open.add(expand);
  container.innerHTML = state.spectra.map((row, index) => {
    const name = shortLabel(row.label) || entryFor(row.id).filename;
    return `<details class="stack${row.visible ? '' : ' off'}" data-key="${row.key}" ${open.has(row.key) ? 'open' : ''}>
      <summary><span class="swatch" style="background:${row.color}"></span><span class="stack-name"><span class="stack-title" title="${escape(name)}">${escape(name)}</span><span class="stack-sub">${row.visible ? 'Offset ' + pretty(row.offset) : 'Hidden'}</span></span></summary>
      <div class="stack-body">
        ${row.convolution ? `<div class="convolution-badge">${escape(INSTRUMENT_PROFILES[row.convolution.profileId]?.label || 'Convolved')} · ${escape(row.convolution.version)}<button class="button quiet compact" data-row-action="restore-source">Restore source spectrum</button></div>` : ''}
        <label>Label<textarea data-row-field="label" maxlength="300" rows="2">${escape(row.label)}</textarea></label>
        <div class="field-grid">
          <label>Color<input data-row-field="color" type="color" value="${row.color}"></label>
          <label>HEX<input data-row-field="color" data-hex-color type="text" value="${hexColor(row.color) || row.color}" maxlength="7" spellcheck="false" placeholder="#4A7050" aria-label="Spectrum HEX color"></label>
          <label>Line style<select data-row-field="style">${Object.entries(STYLES).map(([style, label]) => `<option value="${style}" ${style === row.style ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          <label>Line width (pt)<input data-row-field="lineWidth" type="number" min="0.15" max="15" step="any" value="${row.lineWidth}"></label>
          <label>Vertical offset<input data-row-field="offset" type="number" step="any" value="${row.offset}"></label>
        </div>
        <div class="recent-colors"><span>Recent colors</span><div class="color-swatches">${colorSwatches()}</div></div>
        <label class="check"><input data-row-field="visible" type="checkbox" ${row.visible ? 'checked' : ''}> Show this spectrum</label>
        <label class="check"><input data-row-field="co2Eligible" type="checkbox" ${row.co2Eligible ? 'checked' : ''}> Apply CO₂ fade when enabled</label>
        ${labelEditor(row, 'row', labelOpen.has(row.key))}
        <div class="row-actions">
          <button class="icon-button" data-row-action="up" title="Move spectrum up" aria-label="Move spectrum up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon-button" data-row-action="down" title="Move spectrum down" aria-label="Move spectrum down" ${index === state.spectra.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="button quiet compact" data-row-action="preview">Preview</button>
          <button class="button quiet compact" data-row-action="convolve">Convolve…</button>
          <button class="button quiet compact remove" data-row-action="remove">Remove</button>
        </div>
      </div>
    </details>`;
  }).join('') || '<p class="empty-message">Choose a spectrum in the library and add it to the plot.</p>';
}

function renderBands() {
  const open = new Set(all('#band-rows .label-editor[open]').map(el => el.closest('.band-row').dataset.key));
  $('band-rows').innerHTML = state.bands.map(band => `<div class="band-row" data-key="${band.key}">
    <div class="field-grid">
      <label>Wavelength (µm)<input data-band-field="x" type="number" step="any" value="${band.x}"></label>
      <label>Label<input data-band-field="label" type="text" maxlength="100" value="${escape(band.label)}" placeholder="Wavelength"></label>
      <label>Lower endpoint <input data-band-field="bottom" data-optional type="number" step="any" value="${band.bottom ?? ''}" placeholder="Auto"></label>
      <label>Upper endpoint <input data-band-field="top" data-optional type="number" step="any" value="${band.top ?? ''}" placeholder="Auto"></label>
    </div>
    ${labelEditor(band, 'band', open.has(band.key))}
    <button class="button quiet compact remove" data-band-remove>Remove marker</button>
  </div>`).join('') || '<p class="empty-message">Add a marker to annotate a wavelength.</p>';
}

function renderLegendLabels() {
  $('legend-labels').innerHTML = state.spectra.map(row => `<div data-key="${row.key}">
    <label>${escape(shortLabel(row.label) || entryFor(row.id).filename)}
      <textarea data-legend-label rows="2" maxlength="300" placeholder="Use spectrum label">${escape(row.legendLabel ?? '')}</textarea>
    </label>
    <label class="check"><input data-legend-visible type="checkbox" ${row.legendVisible !== false ? 'checked' : ''}> Include in legend</label>
  </div>`).join('');
}

function libraryEntries() {
  return [...catalog, ...imported.values()];
}

function matchesKind(entry) {
  return kind === 'all' || (kind === 'imported' ? entry.kind === 'imported' : spectrumCategories(entry).includes(kind));
}

const sourceProjects = spectrumProjects;
const matchesProject = (entry, project) => !project || sourceProjects(entry).includes(project);

function renderGroups() {
  const projectFilter = $('project-filter');
  const project = projectFilter.value;
  const entries = libraryEntries().filter(matchesKind);
  const projects = [...new Set(entries.flatMap(sourceProjects))].sort((a, b) => a.localeCompare(b));
  projectFilter.replaceChildren(new Option('All projects / collections', ''), ...projects.map(name => new Option(name, name)));
  projectFilter.value = projects.includes(project) ? project : '';
  const filter = $('group-filter');
  const value = filter.value;
  const groups = [...new Set(entries.filter(entry => matchesProject(entry, projectFilter.value)).map(entry => entry.group))].sort((a, b) => a.localeCompare(b));
  filter.replaceChildren(new Option('All groups', ''), ...groups.map(group => new Option(group, group)));
  filter.value = groups.includes(value) ? value : '';
}

function folderSpectra(folder) {
  const prefix = folder === '.' ? '' : folder + '/';
  return catalog.flatMap(entry => {
    const path = entry.paths.find(path => path.startsWith(prefix));
    return path ? [{ ...entry, filename: path.split('/').pop(), rawFile: path }] : [];
  });
}

function renderLibrary({ resetScroll = false } = {}) {
  const folder = $('folder-filter').value;
  const candidates = folder ? folderSpectra(folder) : libraryEntries();
  for (const id of ['kind-filters', 'project-filter', 'group-filter']) $(id).hidden = Boolean(folder);
  const addFolder = $('add-folder');
  addFolder.hidden = !folder;
  addFolder.disabled = !candidates.length;
  addFolder.textContent = `Add all spectra in this folder (${candidates.length})`;
  addFolder.title = 'Includes subfolders, even when search hides some spectra. Each distinct spectrum is added once.';
  const project = $('project-filter').value;
  const group = $('group-filter').value;
  const terms = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = candidates.filter(entry => {
    if (!folder && (!matchesKind(entry) || !matchesProject(entry, project) || (group && entry.group !== group))) return false;
    if (!terms.length) return true;
    const searchable = [entry.filename, ...(entry.paths || []), entry.group, entry.collection, entry.suggestedName, ...sourceProjects(entry), ...Object.values(entry.metadata || {})].join(' ').toLowerCase();
    return terms.every(term => searchable.includes(term));
  });
  const list = $('library-list');
  if (resetScroll) list.scrollTop = 0;
  $('library-count').textContent = `${matches.length.toLocaleString()} ${matches.length === 1 ? 'spectrum' : 'spectra'}`;
  list.innerHTML = matches.slice(0, listLimit).map(entry => `<button class="library-row" data-id="${escape(entry.id)}" aria-pressed="${entry.id === selected}" title="${escape(entry.rawFile || entry.filename)}">
    <span class="library-mark ${isSpacecraft(entry) ? 'planetary' : ''}" aria-hidden="true">${isSpacecraft(entry) ? '∿' : '⌁'}</span>
    <span><strong>${escape(displayName(entry))}</strong><small>${escape(stem(entry.filename))}</small></span>
  </button>`).join('') || '<p class="empty-message">No matches. Try another search or filter.</p>';
  if (matches.length > listLimit) list.insertAdjacentHTML('beforeend', '<button id="more-results" class="button quiet compact more-results">Show more spectra</button>');
  if (folder) {
    const prefix = folder === '.' ? '' : folder + '/';
    for (const child of libraryData.folders.filter(path => path && path.startsWith(prefix) && !path.slice(prefix.length).includes('/')).reverse()) {
      list.insertAdjacentHTML('afterbegin', `<button class="library-row" data-folder="${escape(child)}"><span aria-hidden="true">▸</span><strong>${escape(child.slice(prefix.length))}/</strong></button>`);
    }
    if (folder !== '.') {
      const parent = folder.split('/').slice(0, -1).join('/') || '.';
      list.insertAdjacentHTML('afterbegin', `<button class="library-row" data-folder="${escape(parent)}"><span aria-hidden="true">↑</span><strong>Parent folder</strong></button>`);
    }
  }
}

function selectSpectrum(id) {
  selected = id;
  for (const row of all('.library-row')) row.setAttribute('aria-pressed', row.dataset.id === id);
  drawPreview();
}

function previewMessage(message) {
  $('preview-empty').textContent = message;
  $('preview-empty').hidden = !message;
}

async function drawPreview() {
  const request = ++previewId;
  const entry = selected && entryFor(selected);
  const add = $('add-spectrum');
  const downloadOriginal = $('raw-download');
  const graph = $('preview-graph');
  add.disabled = true;
  graph.classList.remove('preview-draggable');
  downloadOriginal.hidden = !entry?.rawFile;
  if (!entry) {
    previewMessage('Select a spectrum to preview it.');
    $('preview-info').textContent = '';
    return;
  }
  if (entry.rawFile) downloadOriginal.href = '#';
  const format = [kindLabel(entry), `Group: ${entry.group}`, `${entry.points.toLocaleString()} points`, `${pretty(entry.min)}–${pretty(entry.max)} µm`].filter(Boolean).join(' · ');
  $('preview-info').innerHTML = `<strong title="${escape(entry.filename)}">${escape(entry.filename)}</strong><span>${escape(format)}</span>`;
  $('preview-info').insertAdjacentHTML('beforeend', `<span>Projects / collections: ${escape(sourceProjects(entry).join(', '))}</span><span>New trace label: ${escape(displayName(entry))}. CO₂ fade selected by default.</span>`);
  $('preview-info').title = [entry.rawFile && 'spectra/' + entry.rawFile, entry.collection, entry.metadata?.['Database of Origin'], entry.metadata?.['Grain Size Description'], ...(entry.sources ?? [])].filter(Boolean).join('\n');
  previewMessage('Loading spectrum…');
  try {
    const spectrum = await getSpectrum(entry.id);
    if (previewId !== request) return;
    for (const notice of spectrum.notices || []) $('preview-info').insertAdjacentHTML('beforeend', `<span class="import-notice">${escape(notice)}</span>`);
    const settings = previewMode === 'raw'
      ? { ...DEFAULT_SETTINGS, xMin: entry.min, xMax: Math.max(entry.min + 0.00001, entry.max) }
      : state.settings;
    const data = prepareSpectrum(spectrum, settings);
    add.disabled = false;
    graph.classList.add('preview-draggable');
    if (!data.x.length) {
      previewMessage('This sample is outside the current plot window.');
      return;
    }
    const canvas = $('preview-chart');
    paintChart(canvas, {
      settings, traces: [{ row: { color: previewMode === 'raw' ? '#58774e' : COLORS[state.spectra.length % COLORS.length], co2Eligible: true }, data }],
      width: canvas.clientWidth, height: canvas.clientHeight, pixelRatio: Math.min(2, devicePixelRatio || 1), preview: true,
    });
    previewMessage('');
  } catch (error) {
    if (previewId === request) previewMessage(error.message);
  }
}

async function prepareTraces(project) {
  const rows = project.spectra.filter(row => row.visible);
  const results = await Promise.all(rows.map(async row => {
    const filename = entryFor(row.id)?.filename || row.id;
    try {
      const spectrum = await getRowSpectrum(row);
      const parameterResults=calculateParameters(await getSpectrum(row.id),row.parameters||[]);
      return { row: { ...row, filename }, data: prepareSpectrum(spectrum, project.settings, row.offset),parameterResults };
    } catch (error) {
      return { error: `${filename}: ${error.message}` };
    }
  }));
  return {
    traces: results.filter(result => result.data?.y.some(value=>Number.isFinite(value))),
    outside: results.filter(result => result.data && !result.data.x.length).length,
    errors: results.filter(result => result.error).map(result => result.error),
    parameterRows: results.filter(result=>result.parameterResults),
  };
}

function sizeArtboard() {
  const stage = $('plot-stage');
  const artboard = $('artboard');
  const width = Math.max(90, stage.clientWidth - 26);
  const height = Math.max(170, stage.clientHeight - 26);
  const dimensions = chartDimensions(state.settings, state.spectra);
  const ratio = dimensions.width / dimensions.height;
  artboard.style.width = `${actualRatio ? Math.min(width, height * ratio) : width}px`;
  artboard.style.height = `${actualRatio ? Math.min(height, width / ratio) : height}px`;
}

async function drawPlot() {
  if (!state || plotDrag) return;
  const request = ++drawId;
  const current = state;
  $('tooltip').hidden = true;
  sizeArtboard();
  const result = await prepareTraces(current);
  if (drawId !== request) return;
  traces = result.traces;
  renderParameterResults(result.parameterRows);
  const canvas = $('plot');
  if (viewport) {
    const [minY, maxY] = plotBounds(traces, current.settings);
    viewport = limitViewport(viewport, current.settings, minY, maxY);
  }
  layout = paintWorkspace(canvas, current, traces);
  paintedProject = current;
  updatePlotSelection();
  updateViewButtons();
  const overlay = $('plot-overlay');
  overlay.hidden = traces.length > 0;
  overlay.textContent = current.spectra.length ? 'No visible spectra in this wavelength window.' : 'Add a spectrum or open an example to start plotting.';
  const warnings = [...result.errors, ...new Set(traces.flatMap(trace => trace.data.notices))];
  $('plot-status').textContent = [
    result.errors.length ? `${result.errors.length} failed to load` : '',
    result.outside ? `${result.outside} outside window` : '',
    warnings.length > result.errors.length ? 'Processing notices' : '',
  ].filter(Boolean).join(' · ') || 'Wheel to zoom · Double-click to add a band';
  $('plot-status').title = warnings.join('\n');
}

function paintWorkspace(canvas, project, plotted, view = viewport) {
  return paintChart(canvas, {
    settings: project.settings, traces: plotted, legendRows: project.spectra, bands: project.bands, viewport: view,
    width: canvas.clientWidth, height: canvas.clientHeight, pixelRatio: Math.min(2, devicePixelRatio || 1),
  });
}

function holdYLimits(settings, plotted, scale) {
  const [min, max] = plotBounds(plotted, settings);
  const changed = (a, b) => Math.abs(a - b) > 1e-10 * Math.max(1, Math.abs(b));
  const yMin = changed(min, scale.figureYMin) ? scale.figureYMin : settings.yMin;
  const yMax = changed(max, scale.figureYMax) ? scale.figureYMax : settings.yMax;
  return yMin === settings.yMin && yMax === settings.yMax ? settings : { ...settings, yMin, yMax };
}

function shiftTraceData(data, delta) {
  return { ...data, y: data.y.map(value => Number.isFinite(value) ? value + delta : null) };
}

function newSpectrumRow(entry, number, offset) {
  const name = displayName(entry);
  const label = spectrumCategories(entry).includes('laboratory') || name !== stem(entry.filename)
    ? `${name}\n(${stem(entry.filename)})` : name;
  return {
    id: entry.id, key: key(), label, color: COLORS[number % COLORS.length], style: '-', lineWidth: 1.6,
    offset,
    labelPadding: state.settings.normalization === 'none' ? 0.01 : 0.06,
    visible: true, co2Eligible: true,
  };
}

async function addFolderSpectra() {
  const folder = $('folder-filter').value;
  if (!folder) return;
  const items = folderSpectra(folder);
  if (!items.length) return;
  const project = state;
  try {
    const ranges = await Promise.all(project.spectra.map(async row => extent(prepareSpectrum(await getRowSpectrum(row), project.settings, row.offset).y)));
    const addedRanges = await Promise.all(items.map(async entry => extent(prepareSpectrum(await getSpectrum(entry.id), project.settings).y)));
    if (state !== project) return;
    const spectra = [...project.spectra];
    items.forEach((entry, i) => {
      const offset = +pretty(nextStackOffset(addedRanges[i], ranges));
      spectra.push(newSpectrumRow(entry, spectra.length, offset));
      ranges.push(addedRanges[i].map(value => value + offset));
    });
    setState({ ...project, spectra });
    showTab('spectra');
    notify(`Added ${items.length} spectra from ${folder === '.' ? 'spectra' : folder}.`);
  } catch (error) {
    notify(error.message, true);
  }
}

async function addSelected({ id = selected, placement } = {}) {
  const entry = entryFor(id);
  if (!entry) return;
  const project = state;
  let offset = placement?.offset ?? 0;
  if (!placement && project.spectra.length) {
    try {
      const data = prepareSpectrum(await getSpectrum(id), project.settings);
      const ranges = await Promise.all(project.spectra.map(async row => extent(prepareSpectrum(await getRowSpectrum(row), project.settings, row.offset).y)));
      if (state !== project) return;
      offset = +pretty(nextStackOffset(extent(data.y), ranges));
    } catch (error) {
      notify(error.message, true);
      return;
    }
  }
  const number = project.spectra.length;
  const row = newSpectrumRow(entry, number, offset);
  const settings = placement
    ? holdYLimits(state.settings, [...traces, { data: shiftTraceData(placement.data, row.offset) }], placement.scale)
    : state.settings;
  const held = settings !== state.settings;
  setState({ ...state, settings, spectra: [...state.spectra, row] });
  showTab('spectra');
  notify(`Added ${stem(entry.filename)}.${held ? ' Use Auto y to rescale.' : ''}`);
}

function renderPresets() {
  const select = $('presets');
  select.replaceChildren(new Option('New plot', ''));
  for (const [label, items] of [['My saved plots', userPresets], ['Recent drafts (last 20)', recoveryDrafts], ['Examples · Paper 2', presets]]) {
    if (!items.length) continue;
    const group = document.createElement('optgroup');
    group.label = label;
    const sorted = label === 'My saved plots' ? [...items].sort((a, b) => a.name.localeCompare(b.name)) : items;
    for (const preset of sorted) {
      const unavailable = label.startsWith('Examples') && preset.spectra.some(row => !entryFor(row.id));
      const option = new Option((preset.savedAt && label.startsWith('Recent') ? `${preset.name} · ${new Date(preset.savedAt).toLocaleString()}` : preset.name) + (unavailable ? ' (source unavailable)' : ''), preset.id);
      option.disabled = unavailable;
      if (unavailable) option.title = 'One or more example sources are unavailable. Other examples and library spectra remain usable.';
      group.append(option);
    }
    select.append(group);
  }
  if (state) select.value = state.presetId;
}

function openSaveDialog() {
  $('preset-error').hidden = true;
  $('preset-name').value = userPresets.find(item => item.id === state.presetId)?.name || state.settings.title || '';
  $('replace-preset').checked = false;
  refreshSaveDialog();
  $('preset-dialog').showModal();
  $('preset-name').focus();
}

function refreshSaveDialog() {
  const nameKey = $('preset-name').value.trim().normalize('NFKC').toLocaleLowerCase();
  const existing = userPresets.find(item => item.nameKey === nameKey);
  $('replace-preset-label').hidden = !existing;
  $('replace-preset-text').textContent = existing ? `Replace saved plot “${existing.name}”` : '';
  $('confirm-preset').textContent = existing ? 'Replace saved plot' : 'Save plot';
  $('confirm-preset').disabled = projectSaveInProgress || !nameKey || Boolean(existing && !$('replace-preset').checked);
}

async function saveNamedPlot(name, replace = false) {
  name = name.trim();
  if (!name) throw new Error('Enter a plot name.');
  const nameKey = name.normalize('NFKC').toLocaleLowerCase();
  const existing = userPresets.find(item => item.nameKey === nameKey);
  if (existing && !replace) throw new Error('Select Replace saved plot to update this name.');
  const snapshot = state;
  const id = existing?.id || 'user-' + key();
  const project = cleanProject({ ...snapshot, name, presetId: id }, entryFor);
  const preset = { id, name, nameKey, project, imports: portableProject(snapshot).imports };
  await saveUserPreset(preset, { overwrite: Boolean(existing) });
  userPresets = [...userPresets.filter(item => item.id !== id), preset];
  if (workspaceLineages.get(state) === workspaceLineages.get(snapshot)) setState({ ...state, name, presetId: id }, { rebuild: false });
  renderPresets(); updateSaveStatus();
  notify(`${existing ? 'Updated' : 'Saved'} “${name}” in My saved plots.`);
}

async function saveCurrentPreset(event) {
  event.preventDefault();
  if (projectSaveInProgress) return;
  projectSaveInProgress = true;
  refreshSaveDialog();
  $('preset-error').hidden = true;
  try {
    await saveNamedPlot($('preset-name').value, $('replace-preset').checked);
    $('preset-dialog').close();
  } catch (failure) {
    $('preset-error').textContent = failure.message || 'The plot could not be saved in this browser.';
    $('preset-error').hidden = false;
  } finally {
    projectSaveInProgress = false;
    refreshSaveDialog(); updateSaveStatus();
  }
}

async function updateSavedPlot() {
  const saved = userPresets.find(item => item.id === state.presetId);
  if (!saved || projectSaveInProgress) return;
  projectSaveInProgress = true; updateSaveStatus();
  try { await saveNamedPlot(saved.name, true); }
  catch (error) { notify(error.message, true); }
  finally { projectSaveInProgress = false; updateSaveStatus(); }
}

async function applyPreset(id) {
  const recovery = recoveryDrafts.find(item => item.id === id);
  const userPreset = userPresets.find(item => item.id === id) || recovery;
  if (userPreset) {
    try {
      const records = userPreset.imports.map(cleanImport);
      const ids = new Set(records.map(entry => entry.id));
      const project = cleanProject(userPreset.project, id => entryFor(id) || ids.has(id));
      if (recovery) project.presetId = '';
      await switchWorkspace(project, records);
    } catch (failure) {
      notify(failure.message, true);
      $('presets').value = state.presetId;
    }
    return;
  }
  const preset = presets.find(item => item.id === id);
  if (!preset) {
    await switchWorkspace(fresh());
    return;
  }
  if (preset.spectra.some(row => !entryFor(row.id))) { notify('This example has unavailable source spectra. Refresh the library and see its report; other examples remain available.', true); $('presets').value = state.presetId; return; }
  await switchWorkspace(fromPreset(preset));
}

function inputValue(input, fallback) {
  if (input.type === 'checkbox') return input.checked;
  if (!input.checkValidity()) throw new Error(input.validationMessage);
  if (input.hasAttribute('data-optional') && !input.value.trim()) return null;
  if (input.type === 'number' || typeof fallback === 'number') {
    const value = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(value) || Math.abs(value) >= 1e9) throw new Error('Enter a valid number.');
    return value;
  }
  return input.value;
}

function editSetting(input) {
  const name = input.dataset.setting;
  try {
    const value = inputValue(input, state.settings[name]);
    if (value === state.settings[name]) return;
    const settings = cleanSettings({ ...state.settings, [name]: value,
      ...(name === 'bandLabelDecimals' ? { bandLabelAutoPrecision: value === null } : {}) });
    setState({ ...state, settings }, { rebuild: false });
  } catch (error) {
    notify(error.message, true);
    refreshFigure();
  }
}

function editRow(input) {
  const detail = input.closest('.stack');
  const row = state.spectra.find(item => item.key === detail.dataset.key);
  const field = input.dataset.rowField;
  try {
    const value = field === 'color' ? hexColor(input.value) : inputValue(input, row[field]);
    if (field === 'color' && !value) throw new Error('Enter a HEX color with 3 or 6 digits, such as #4A7050.');
    if (field === 'color') {
      rememberColor(row.color);
      rememberColor(value);
      for (const control of detail.querySelectorAll('[data-row-field="color"]')) control.value = control.type === 'color' ? value.toLowerCase() : value;
      for (const palette of all('.color-swatches')) palette.innerHTML = colorSwatches();
    }
    if (row[field] === value) return;
    let updated = { ...row, [field]: value };
    if (field === 'labelRotation') {
      const item = selectedPlotItem(layout, { kind: 'label', key: row.key });
      if (item) {
        const anchor = rotatedLabelAnchor(item, value ?? 0, row.labelAlign ?? 'left');
        updated = { ...updated, labelX: layout.unX(anchor.x), labelY: layout.unY(anchor.y) };
      }
    }
    const name = shortLabel(updated.label) || entryFor(row.id).filename;
    const title = detail.querySelector('.stack-title');
    title.textContent = title.title = name;
    detail.querySelector('.swatch').style.background = updated.color;
    detail.querySelector('.stack-sub').textContent = updated.visible ? `Offset ${pretty(updated.offset)}` : 'Hidden';
    detail.classList.toggle('off', !updated.visible);
    setState({ ...state, spectra: state.spectra.map(item => item.key === row.key ? updated : item) }, { rebuild: false });
  } catch (error) {
    input.value = row[field] ?? '';
    notify(error.message, true);
  }
}

function editBand(input) {
  const id = input.closest('.band-row').dataset.key;
  const band = state.bands.find(item => item.key === id);
  const field = input.dataset.bandField;
  try {
    const value = inputValue(input, band[field]);
    if (band[field] === value) return;
    const updated = { ...band, [field]: value };
    if (updated.bottom != null && updated.top != null && updated.bottom > updated.top) throw new Error('The lower endpoint must be below the upper endpoint.');
    setState({ ...state, bands: state.bands.map(item => item.key === id ? updated : item) }, { rebuild: false });
  } catch (error) {
    input.value = band[field] ?? '';
    notify(error.message, true);
  }
}

function rowAction(button) {
  const id = button.closest('.stack').dataset.key;
  const rows = [...state.spectra];
  const index = rows.findIndex(row => row.key === id);
  switch (button.dataset.rowAction) {
    case 'convolve':
      $('convolve-scope').value='selected';
      selectPlotItem({kind:'spectrum',key:id});
      $('convolve-instrument').focus();
      return;
    case 'restore-source':
      rows[index]={...rows[index],label:rows[index].convolution.sourceLabel,convolution:null,labelX:null,labelY:null};
      break;
    case 'preview':
      selectSpectrum(rows[index].id);
      return;
    case 'remove':
      rows.splice(index, 1);
      break;
    case 'up':
      if (!index) return;
      [rows[index], rows[index - 1]] = [rows[index - 1], rows[index]];
      break;
    case 'down':
      if (index === rows.length - 1) return;
      [rows[index], rows[index + 1]] = [rows[index + 1], rows[index]];
      break;
  }
  setState({ ...state, spectra: rows });
}

async function fitRange() {
  const project=state;
  const visible = await Promise.all(state.spectra.filter(row => row.visible).map(async row => {
    const data=await getRowSpectrum(row),x=data.x.filter((_,i)=>Number.isFinite(data.y[i]));
    return x.length ? {min:Math.min(...x),max:Math.max(...x)} : null;
  }));
  if(state!==project)return;
  const supported=visible.filter(Boolean);
  if (!supported.length) return;
  let xMin = Math.min(...supported.map(entry => entry.min));
  let xMax = Math.max(...supported.map(entry => entry.max));
  if (xMax - xMin < 1e-9) {
    xMin -= 0.001;
    xMax += 0.001;
  }
  setState({ ...state, settings: { ...state.settings, xMin, xMax } }, { rebuild: false, resetView: true });
}

async function autoStack() {
  const project = state;
  const button = $('auto-stack');
  button.disabled = true;
  try {
    const ranges = await Promise.all(project.spectra.map(async row => {
      const rendered = prepareSpectrum(await getRowSpectrum(row), project.settings);
      return extent(rendered.y);
    }));
    if (state !== project) return;
    const heights = ranges.map(([low, high]) => Number.isFinite(low) ? high - low : 0);
    const gap = Math.max(0.015, Math.max(...heights) * 0.17);
    let baseline = 0;
    const stacked = [...project.spectra];
    for (let i = stacked.length - 1; i >= 0; i--) {
      const [low] = ranges[i];
      if (!Number.isFinite(low)) continue;
      stacked[i] = { ...stacked[i], offset: +pretty(baseline - low) };
      baseline += heights[i] + gap;
    }
    setState({ ...project, spectra: stacked });
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = state.spectra.length < 2;
  }
}

function pointerOnPlot(event) {
  const rect = $('plot').getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height };
}

function insideAxes(point, scale) {
  return point.x >= scale.left && point.x <= scale.right && point.y >= scale.top && point.y <= scale.bottom;
}

function limitViewport(view, settings, yMin, yMax) {
  if (!view) return null;
  function limitAxis(start, end, min, max) {
    const span = end - start;
    if (span >= (max - min) * (1 - 1e-12)) return [min, max];
    const left = Math.max(min, Math.min(max - span, start));
    return [left, left + span];
  }
  const x = limitAxis(view.xMin, view.xMax, settings.xMin, settings.xMax);
  const y = limitAxis(view.yMin, view.yMax, yMin, yMax);
  if (x[0] === settings.xMin && x[1] === settings.xMax && y[0] === yMin && y[1] === yMax) return null;
  return { xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1] };
}

function updateViewButtons() {
  $('zoom-out').disabled = !viewport;
  $('reset-view').disabled = !viewport;
}

function setViewport(view) {
  if (!layout || paintedProject !== state) return;
  viewport = limitViewport(view, state.settings, layout.figureYMin, layout.figureYMax);
  $('tooltip').hidden = true;
  layout = paintWorkspace($('plot'), state, traces);
  updatePlotSelection();
  updateViewButtons();
}

function zoomView(factor, point) {
  if (!layout || paintedProject !== state || plotDrag || previewDrag) return;
  const x = point ? layout.unX(point.x) : (layout.xMin + layout.xMax) / 2;
  const y = point ? layout.unY(point.y) : (layout.yMin + layout.yMax) / 2;
  const zoomAxis = (min, max, anchor, total) => {
    const span = max - min;
    const ratio = Math.min(total, Math.max(total / 10000, span * factor)) / span;
    return [anchor + (min - anchor) * ratio, anchor + (max - anchor) * ratio];
  };
  const [xMin, xMax] = zoomAxis(layout.xMin, layout.xMax, x, state.settings.xMax - state.settings.xMin);
  const [yMin, yMax] = zoomAxis(layout.yMin, layout.yMax, y, layout.figureYMax - layout.figureYMin);
  setViewport({ xMin, xMax, yMin, yMax });
}

function wheelZoom(event) {
  const point = pointerOnPlot(event);
  if (!layout || !insideAxes(point, layout)) return;
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? layout.height : 1;
  const change = Math.max(-0.85, Math.min(0.85, event.deltaY * unit * 0.002));
  if (change) zoomView(Math.exp(change), point);
}

function bandWavelength(wavelength, project, plotted, scale) {
  const x = Math.max(scale.xMin, Math.min(scale.xMax, wavelength));
  return project.settings.snapBands ? snapWavelength(plotted, x, scale.xMin, scale.xMax) : x;
}

function placeBand(wavelength) {
  const scale = layout && paintedProject === state ? layout : state.settings;
  const x = bandWavelength(wavelength ?? (scale.xMin + scale.xMax) / 2, state, traces, scale);
  const band = { x, label: '', top: null, bottom: null, key: key() };
  setState({ ...state, bands: [...state.bands, band] });
  showTab('bands');
  $('band-rows').lastElementChild?.querySelector('input')?.focus();
}

function placeBandOnPlot(event) {
  if (panMode || previewDrag || plotDrag || paintedProject !== state || !layout || performance.now() - lastPlotDragAt < 200) return;
  const point = pointerOnPlot(event);
  if (!insideAxes(point, layout)) return;
  event.preventDefault();
  placeBand(layout.unX(point.x));
}

function dropPoint(event) {
  const point = pointerOnPlot(event);
  return point.x >= 0 && point.x <= point.width && point.y >= 0 && point.y <= point.height ? point : null;
}

function startPreviewDrag(event) {
  if (event.button !== 0 || !event.isPrimary || $('add-spectrum').disabled || plotDrag || previewDrag) return;
  previewDrag = { id: selected, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  $('drag-ghost').textContent = displayName(entryFor(selected));
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
}

function movePreviewDrag(event) {
  const drag = previewDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
  drag.moved = true;
  const ghost = $('drag-ghost');
  ghost.hidden = false;
  ghost.style.transform = `translate(${event.clientX + 14}px, ${event.clientY + 12}px)`;
  $('artboard').classList.toggle('is-drop-target', Boolean(dropPoint(event)));
}

function releasePreviewDrag() {
  const drag = previewDrag;
  previewDrag = null;
  $('drag-ghost').hidden = true;
  $('artboard').classList.remove('is-drop-target');
  const graph = $('preview-graph');
  if (graph.hasPointerCapture(drag.pointerId)) graph.releasePointerCapture(drag.pointerId);
  return drag;
}

async function placeSpectrum(id, point) {
  const project = state;
  const scale = layout;
  if (paintedProject !== project || !traces.length || !insideAxes(point, scale)) {
    addSelected({ id });
    return;
  }
  try {
    const spectrum = await getSpectrum(id);
    if (project !== state) return;
    const data = prepareSpectrum(spectrum, project.settings);
    if (!data.x.length) {
      addSelected({ id });
      return;
    }
    const offset = scale.unY(point.y) - sampledY(data, scale.unX(point.x));
    addSelected({ id, placement: { offset, data, scale } });
  } catch (error) {
    notify(error.message, true);
  }
}

function finishPreviewDrag(event) {
  if (previewDrag?.pointerId !== event.pointerId) return;
  const { id, moved } = releasePreviewDrag();
  const point = moved && dropPoint(event);
  if (point) placeSpectrum(id, point);
}

function selectedPlotItem(scale = layout, target = plotSelection) {
  if (!scale || !target) return null;
  return scale.items.find(item => item.kind === target.kind && item.key === target.key);
}

function updatePlotSelection(scale = layout) {
  const box = $('plot-selection');
  const tools = $('selection-tools');
  const item = selectedPlotItem(scale);
  const rotate = $('rotate-plot-label');
  const stem = $('rotation-stem');
  rotate.hidden = stem.hidden = !item || plotSelection.kind !== 'label';
  for (const detail of all('.stack')) detail.classList.toggle('is-selected', detail.dataset.key === plotSelection?.key && ['spectrum', 'label'].includes(plotSelection?.kind));
  box.hidden = tools.hidden = !item;
  if (!item) return;
  const bounds = item.bounds;
  const left = Math.max(1, bounds.left - 4);
  const top = Math.max(1, bounds.top - 4);
  const right = Math.min(scale.width - 1, bounds.left + bounds.width + 4);
  const bottom = Math.min(scale.height - 1, bounds.top + bounds.height + 4);
  if (right <= left || bottom <= top) {
    box.hidden = tools.hidden = true;
    return;
  }
  box.style.transform = '';
  box.classList.remove('rotation-below');
  if (plotSelection.kind === 'label') {
    const center = labelCenter(item);
    const width = item.label.width + 8;
    const height = item.label.textHeight + 8;
    Object.assign(box.style, { left: center.x - width / 2 + 'px', top: center.y - height / 2 + 'px', width: width + 'px', height: height + 'px', transform: `rotate(${item.label.angle}rad)` });
    const reach = height / 2 + 34;
    const gripX = center.x + Math.sin(item.label.angle) * reach;
    const gripY = center.y - Math.cos(item.label.angle) * reach;
    box.classList.toggle('rotation-below', gripX < 16 || gripX > scale.width - 16 || gripY < 16 || gripY > scale.height - 16);
    const row = state.spectra.find(row => row.key === item.key);
    const rotation = plotDrag?.mode === 'rotate' ? plotDrag.rotation : row.labelRotation ?? 0;
    rotate.title = `Drag to rotate spectrum label (${pretty(rotation)}°). Hold Shift to snap to 15°.`;
  } else {
    Object.assign(box.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
  }
  $('edit-plot-text').hidden = !['label', 'text', 'legend-entry'].includes(plotSelection.kind);
  const toolsLeft = plotSelection.kind === 'label' ? right + 8 : left;
  tools.style.left = Math.max(1, Math.min(scale.width - tools.offsetWidth - 2, toolsLeft)) + 'px';
  const toolsTop = plotSelection.kind === 'label' && !box.classList.contains('rotation-below')
    ? bottom + 7 : top >= tools.offsetHeight + 5 ? top - tools.offsetHeight - 5 : bottom + 5;
  tools.style.top = Math.max(1, Math.min(scale.height - tools.offsetHeight - 2, toolsTop)) + 'px';
}

function focusPlotSettings(target) {
  for (const detail of all('.stack')) detail.classList.toggle('is-selected', detail.dataset.key === target?.key && ['spectrum', 'label'].includes(target?.kind));
  if (!target) return;
  if(target.kind==='parameter'){
    showTab('parameters');$('parameter-controls').open=true;$('parameter-results').open=true;
    return;
  }
  if (['spectrum', 'label'].includes(target.kind)) {
    showTab('spectra');
    const detail = all('.stack').find(item => item.dataset.key === target.key);
    if (detail) {
      detail.open = true;
      if (target.kind === 'label') detail.querySelector('.label-editor').open = true;
      detail.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  } else if (target.kind === 'band') {
    showTab('bands');
    all('.band-row').find(item => item.dataset.key === target.key)?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  } else {
    showTab('plot');
    if (target.kind.startsWith('legend')) $('legend-settings').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
}

function selectPlotItem(target) {
  plotSelection = target ? { kind: target.kind, key: target.key } : null;
  refreshConvolution();
  refreshParameters();
  refreshSmoothing();
  updatePlotSelection();
  focusPlotSettings(plotSelection);
}

function plotText(target) {
  const row = state.spectra.find(item => item.key === target.key);
  if (target.kind === 'label') return row?.label ?? '';
  if (target.kind === 'legend-entry') return row ? legendText(row) : '';
  if (target.key === 'yTitle') return state.settings.yTitle || yAxisLabel(state.settings);
  return state.settings[target.key] ?? '';
}

function closePlotTextEditor() {
  editingTarget = null;
  $('plot-text-editor').hidden = true;
}

function editSelectedPlotText() {
  if (!plotSelection || !['label', 'text', 'legend-entry'].includes(plotSelection.kind)) return;
  const item = selectedPlotItem();
  if (!item) return;
  editingTarget = { ...plotSelection };
  const editor = $('plot-text-editor');
  editor.hidden = false;
  $('plot-text-value').value = plotText(editingTarget);
  editor.style.left = Math.max(2, Math.min(layout.width - editor.offsetWidth - 2, item.bounds.left)) + 'px';
  const tools = $('selection-tools');
  const below = tools.offsetTop + tools.offsetHeight + 7;
  const top = below + editor.offsetHeight < layout.height ? below : tools.offsetTop - editor.offsetHeight - 7;
  editor.style.top = Math.max(2, Math.min(layout.height - editor.offsetHeight - 2, top)) + 'px';
  $('plot-text-value').focus({ preventScroll: true });
  $('plot-text-value').select();
}

function applyPlotText(event) {
  event.preventDefault();
  if (!editingTarget) return;
  const target = editingTarget;
  const text = $('plot-text-value').value;
  closePlotTextEditor();
  if (text === plotText(target)) return;
  if (target.kind === 'text') setState({ ...state, settings: { ...state.settings, [target.key]: text } });
  else {
    const field = target.kind === 'label' ? 'label' : 'legendLabel';
    setState({ ...state, spectra: state.spectra.map(row => row.key === target.key ? { ...row, [field]: text } : row) });
  }
}

function deletePlotSelection() {
  if (!plotSelection || !selectedPlotItem()) return;
  const { kind, key } = plotSelection;
  if(kind==='parameter'){
    const [rowKey,id]=key.split('|');selectPlotItem(null);editParameterBinding(rowKey,id,null);return;
  }
  let next;
  if (kind === 'spectrum') next = { ...state, spectra: state.spectra.filter(row => row.key !== key) };
  else if (kind === 'band') next = { ...state, bands: state.bands.filter(band => band.key !== key) };
  else if (kind === 'legend') next = { ...state, settings: { ...state.settings, legend: false } };
  else if (kind === 'text') {
    const field = ['xTitle', 'yTitle'].includes(key) ? key + 'Visible' : key;
    next = { ...state, settings: { ...state.settings, [field]: field.endsWith('Visible') ? false : '' } };
  } else {
    const field = kind === 'legend-entry' ? 'legendVisible' : 'labelVisible';
    next = { ...state, spectra: state.spectra.map(row => row.key === key ? { ...row, [field]: false } : row) };
  }
  selectPlotItem(null);
  setState(next);
}

function resetPlotSelection() {
  if (!plotSelection || !selectedPlotItem()) return;
  const { kind, key } = plotSelection;
  if(kind==='parameter'){const [rowKey,id]=key.split('|');editParameterBinding(rowKey,id,{yOffset:0});return;}
  const origins = positionOrigins.get(state);
  let next;
  if (kind === 'spectrum' || kind === 'label') {
    const original = origins?.get('spectrum:' + key);
    if (!original) return;
    const spectra = state.spectra.map(row => {
      if (row.key !== key) return row;
      if (kind === 'label') {
        const { offset, ...position } = original;
        const labelY = position.labelY == null ? null : position.labelY + row.offset - offset;
        return { ...row, ...position, labelY };
      }
      const delta = original.offset - row.offset;
      return { ...row, offset: original.offset, labelY: row.labelY == null ? row.labelY : row.labelY + delta };
    });
    next = { ...state, spectra };
  } else if (kind === 'band') {
    const original = origins?.get('band:' + key);
    if (!original) return;
    next = { ...state, bands: state.bands.map(band => band.key === key ? { ...band, ...original } : band) };
  } else {
    const original = origins?.get(kind === 'text' ? key : 'legend');
    if (!original) return;
    next = { ...state, settings: { ...state.settings, ...original } };
  }
  setState(next);
}

function nudgePlotSelection(direction, fine = false) {
  const item = selectedPlotItem();
  if (!item || (['spectrum','parameter'].includes(plotSelection.kind) && ['left', 'right'].includes(direction))) return;
  const step = fine ? 0.5 : 3;
  const x = direction === 'left' ? -step : direction === 'right' ? step : 0;
  const y = direction === 'up' ? step : direction === 'down' ? -step : 0;
  const marker = layout.markers.find(marker => marker.key === plotSelection.key);
  const drag = {
    project: state, plotted: traces, scale: layout, target: { ...plotSelection, ...marker },
    dx: x * (layout.xMax - layout.xMin) / (layout.right - layout.left),
    dy: y * (layout.yMax - layout.yMin) / (layout.bottom - layout.top),
    pixelX: x, pixelY: -y, axis: x ? 'x' : 'y',
  };
  const draft = dragDraft(drag);
  const settings = plotSelection.kind === 'spectrum' ? holdYLimits(draft.project.settings, draft.plotted, layout) : draft.project.settings;
  if (draft.project !== state) setState({ ...draft.project, settings });
}

function plotDragTarget(event) {
  if (!layout || paintedProject !== state) return null;
  const point = pointerOnPlot(event);
  if (panMode) return insideAxes(point, layout) ? { kind: 'pan' } : null;
  return dragTarget(traces, layout, point.x, point.y, event.pointerType === 'touch' ? 13 : 7);
}

function startPlotDrag(event) {
  if (event.button !== 0 || !event.isPrimary || plotDrag || previewDrag) return;
  const target = plotDragTarget(event);
  $('plot').focus({ preventScroll: true });
  closePlotTextEditor();
  if (!target) {
    selectPlotItem(null);
    return;
  }
  if (target.kind !== 'pan') selectPlotItem(target);
  plotDrag = {
    pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, moved: false, frame: 0,
    target: { ...target, ...layout.markers.find(marker => target.kind === 'band' && marker.key === target.key) }, project: state, plotted: traces, scale: layout, view: viewport,
  };
  drawId++;
  cancelAnimationFrame(hoverFrame);
  $('tooltip').hidden = true;
  event.currentTarget.classList.add('is-moving');
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
}

function startLabelRotation(event) {
  if (event.button !== 0 || !event.isPrimary || plotDrag || previewDrag || plotSelection?.kind !== 'label' || paintedProject !== state) return;
  const item = selectedPlotItem();
  if (!item) return;
  const row = state.spectra.find(row => row.key === plotSelection.key);
  const center = labelCenter(item);
  const rect = $('plot').getBoundingClientRect();
  const pivot = { x: center.x + rect.left, y: center.y + rect.top };
  closePlotTextEditor();
  $('plot').focus({ preventScroll: true });
  plotDrag = {
    pointerId: event.pointerId, captureTarget: event.currentTarget, mode: 'rotate',
    target: { ...plotSelection }, project: state, plotted: traces, scale: layout, view: viewport,
    pivot, previousAngle: Math.atan2(event.clientY - pivot.y, event.clientX - pivot.x),
    initialRotation: row.labelRotation ?? 0, rotation: row.labelRotation ?? 0, turn: 0, moved: false, frame: 0,
  };
  drawId++;
  cancelAnimationFrame(hoverFrame);
  $('tooltip').hidden = true;
  $('plot').classList.add('is-moving');
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
}

function dragDraft(drag) {
  const { project, plotted, target, scale, dy } = drag;
  if(target.kind==='parameter'){
    if(!dy)return {project,plotted};
    const [rowKey,id]=target.key.split('|');
    const spectra=project.spectra.map(row=>row.key!==rowKey?row:{...row,parameters:row.parameters.map(p=>p.id===id?{...p,yOffset:(p.yOffset||0)+dy}:p)});
    return {project:{...project,spectra},plotted:plotted.map(trace=>trace.row.key===rowKey?{...trace,row:{...trace.row,...spectra.find(row=>row.key===rowKey)}}:trace)};
  }
  if (drag.mode === 'rotate') {
    if (target.kind !== 'label') return { project, plotted };
    const original = project.spectra.find(row => row.key === target.key);
    const item = selectedPlotItem(scale, target);
    const anchor = rotatedLabelAnchor(item, drag.rotation, original.labelAlign ?? 'left');
    const row = { ...original, labelRotation: drag.rotation, labelX: scale.unX(anchor.x), labelY: scale.unY(anchor.y) };
    return {
      project: { ...project, spectra: project.spectra.map(item => item.key === row.key ? row : item) },
      plotted: plotted.map(trace => trace.row.key === row.key ? { ...trace, row: { ...trace.row, ...row } } : trace),
    };
  }
  if (target.kind === 'legend' || target.kind === 'legend-entry') {
    const legend = scale.legend;
    const x = Math.max(legend.minX, Math.min(legend.maxX, legend.left + drag.pixelX));
    const y = Math.max(legend.minY, Math.min(legend.maxY, legend.top + drag.pixelY));
    return { project: { ...project, settings: { ...project.settings, legendX: x / scale.width * 100, legendY: y / scale.height * 100 } }, plotted };
  }
  if (target.kind === 'text') {
    const item = selectedPlotItem(scale, target);
    const xField = target.key + 'X';
    const yField = target.key + 'Y';
    const x = item.x + drag.pixelX;
    const y = item.y + drag.pixelY;
    const dataCoordinates = target.key === 'co2Label';
    const settings = {
      ...project.settings,
      [xField]: dataCoordinates ? scale.unX(x) : Math.max(0, Math.min(1, x / scale.width)),
      [yField]: dataCoordinates ? scale.unY(y) : Math.max(0, Math.min(1, y / scale.height)),
    };
    return { project: { ...project, settings }, plotted };
  }
  if (target.kind === 'band') {
    const band = project.bands.find(item => item.key === target.key);
    let updated;
    if (drag.axis === 'x') {
      const x = bandWavelength(band.x + drag.dx, project, plotted, scale);
      if (!drag.dx || x === band.x) return { project, plotted };
      updated = { ...band, x, labelX: band.labelX == null ? band.labelX : band.labelX + (x - band.x) };
    } else {
      if (!dy) return { project, plotted };
      const labelY = band.labelY ?? (band.top == null ? target.labelY : null);
      updated = {
        ...band, bottom: (band.bottom ?? scale.figureYMin) + dy, top: (band.top ?? scale.figureYMax) + dy,
        labelY: labelY == null ? band.labelY : labelY + dy,
      };
    }
    const bands = project.bands.map(item => item.key === band.key ? updated : item);
    return { project: { ...project, bands }, plotted };
  }
  if (!dy && (target.kind === 'spectrum' || !drag.dx)) return { project, plotted };
  const original = project.spectra.find(row => row.key === target.key);
  const row = { ...original };
  if (target.kind === 'spectrum') {
    row.offset += dy;
    if (row.labelY != null) row.labelY += dy;
  } else {
    const anchor = row.labelY == null ? 'labelPadding' : 'labelY';
    row[anchor] += dy;
    if (drag.dx) {
      const trace = plotted.find(trace => trace.row.key === row.key);
      row.labelX = (row.labelX ?? trace.data.x[0]) + drag.dx;
    }
  }
  const spectra = project.spectra.map(item => item.key === row.key ? row : item);
  const shifted = plotted.map(trace => {
    if (trace.row.key !== row.key) return trace;
    const data = target.kind === 'spectrum' ? shiftTraceData(trace.data, dy) : trace.data;
    return { ...trace,row: { ...trace.row, ...row }, data };
  });
  return { project: { ...project, spectra }, plotted: shifted };
}

function readDragDelta(drag, event) {
  if (drag.mode === 'rotate') {
    const angle = Math.atan2(event.clientY - drag.pivot.y, event.clientX - drag.pivot.x);
    const delta = Math.atan2(Math.sin(drag.previousAngle - angle), Math.cos(drag.previousAngle - angle));
    drag.turn += delta * 180 / Math.PI;
    drag.previousAngle = angle;
    const rotation = drag.initialRotation + drag.turn;
    drag.rotation = event.shiftKey ? Math.round(rotation / 15) * 15 : Math.round(rotation * 1000) / 1000;
    if (Math.abs(drag.rotation - drag.initialRotation) >= 0.05) drag.moved = true;
    return;
  }
  const x = event.clientX - drag.startX;
  const y = drag.startY - event.clientY;
  const twoAxes = !['spectrum','parameter'].includes(drag.target.kind);
  if (!drag.moved && (twoAxes ? Math.max(Math.abs(x), Math.abs(y)) >= 4 : Math.abs(y) >= 3)) {
    drag.moved = true;
    if (drag.target.kind === 'band') drag.axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
  }
  drag.dx = x * (drag.scale.xMax - drag.scale.xMin) / (drag.scale.right - drag.scale.left);
  drag.dy = y * (drag.scale.yMax - drag.scale.yMin) / (drag.scale.bottom - drag.scale.top);
  drag.pixelX = x;
  drag.pixelY = -y;
}

function panViewport(drag) {
  const { scale, dx, dy } = drag;
  return {
    xMin: scale.xMin - dx, xMax: scale.xMax - dx,
    yMin: scale.yMin - dy, yMax: scale.yMax - dy,
  };
}

function movePlotDrag(event) {
  const drag = plotDrag;
  if (drag.pointerId !== event.pointerId) return;
  readDragDelta(drag, event);
  if (!drag.moved || drag.frame) return;
  drag.frame = requestAnimationFrame(() => {
    drag.frame = 0;
    if (drag.target.kind === 'pan') {
      const { figureYMin, figureYMax } = drag.scale;
      const view = limitViewport(panViewport(drag), drag.project.settings, figureYMin, figureYMax);
      paintWorkspace($('plot'), drag.project, drag.plotted, view);
      return;
    }
    const draft = dragDraft(drag);
    const { figureYMin, figureYMax } = drag.scale;
    const project = { ...draft.project, settings: { ...draft.project.settings, yMin: figureYMin, yMax: figureYMax } };
    const movingLayout = paintWorkspace($('plot'), project, draft.plotted, drag.view);
    updatePlotSelection(movingLayout);
  });
}

function releasePlotDrag() {
  const drag = plotDrag;
  plotDrag = null;
  cancelAnimationFrame(drag.frame);
  const canvas = $('plot');
  canvas.classList.remove('is-moving', 'can-move', 'band-move');
  const captureTarget = drag.captureTarget ?? canvas;
  if (captureTarget.hasPointerCapture(drag.pointerId)) captureTarget.releasePointerCapture(drag.pointerId);
  return drag;
}

function finishPlotDrag(event) {
  if (plotDrag?.pointerId !== event.pointerId) return;
  const drag = releasePlotDrag();
  readDragDelta(drag, event);
  if (!drag.moved) {
    if (['text', 'label', 'legend-entry'].includes(drag.target.kind)) editSelectedPlotText();
    else drawPlot();
    return;
  }
  lastPlotDragAt = performance.now();
  if (drag.target.kind === 'pan') {
    setViewport(panViewport(drag));
    return;
  }
  const { project, plotted } = dragDraft(drag);
  if (project === drag.project) {
    drawPlot();
    return;
  }
  const settings = drag.target.kind === 'spectrum' ? holdYLimits(project.settings, plotted, drag.scale) : project.settings;
  if (settings !== project.settings) notify('Y limits held for positioning. Use Auto y to rescale.');
  setState({ ...project, settings });
}

function cancelDrag() {
  if (previewDrag) releasePreviewDrag();
  if (plotDrag) {
    releasePlotDrag();
    drawPlot();
  }
}

function showPoint(event) {
  if (!layout) return;
  const canvas = $('plot');
  const { x, y } = pointerOnPlot(event);
  const target = plotDragTarget(event);
  if(target?.kind==='parameter'){
    const tooltip=$('tooltip'),r=target.result;
    tooltip.hidden=panMode;
    tooltip.innerHTML=`<strong>${escape(r.id)}: ${escape(formatParameter(r.value,state.settings.parameterPrecision))}${r.units==='1'?'':' '+escape(r.units)}</strong>${escape([r.reason,...r.quality||[]].filter(Boolean).join(' ')||'Complete required channel coverage.')}`;
    tooltip.style.left=`${Math.max(4,Math.min(canvas.clientWidth-tooltip.offsetWidth-5,x+12))}px`;
    tooltip.style.top=`${Math.max(4,Math.min(canvas.clientHeight-tooltip.offsetHeight-5,y-tooltip.offsetHeight-9))}px`;
    canvas.classList.toggle('can-move',!panMode);return;
  }
  canvas.classList.toggle('can-move', Boolean(target) && target.kind !== 'pan');
  canvas.classList.toggle('band-move', target?.kind === 'band');
  canvas.classList.toggle('editable-text', ['text', 'label', 'legend-entry'].includes(target?.kind));
  const point = nearestPoint(traces, layout, x, y);
  const tooltip = $('tooltip');
  tooltip.hidden = panMode || !point;
  if (tooltip.hidden) return;
  tooltip.innerHTML = `<strong>${escape(point.name)}</strong>${pretty(point.x)} µm · ${pretty(point.y)} plotted reflectance`;
  tooltip.style.left = `${Math.max(4, Math.min(canvas.clientWidth - tooltip.offsetWidth - 5, x + 12))}px`;
  tooltip.style.top = `${Math.max(4, Math.min(canvas.clientHeight - tooltip.offsetHeight - 5, y - tooltip.offsetHeight - 9))}px`;
}

function download(blob, extension, name = state.settings.title || state.name) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${safeName(name)}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function saveProjectFile(saveAs = false) {
  if (projectSaveInProgress || workspaceSwitchInProgress) return;
  const snapshot = state;
  const binding = projectFiles.get(workspaceLineages.get(snapshot));
  if ((!binding || saveAs) && typeof window.showSaveFilePicker !== 'function') {
    await exportPlot('project');
    notify('Project copy downloaded. This browser cannot overwrite project files directly; use Save in My plots to update a named plot.');
    return;
  }
  projectSaveInProgress = true; updateSaveStatus();
  try {
    const handle = !saveAs && binding ? binding.handle : await window.showSaveFilePicker({
      suggestedName: `${safeName(snapshot.settings.title || snapshot.name)}.ginkgo.json`,
      types: [{ description: 'GinkgoPlot editable project', accept: { 'application/json': ['.ginkgo.json', '.json'] } }],
    });
    await writeProjectFile(handle, portableProject(snapshot));
    const saved = { handle, signature: projectSignature(snapshot) };
    projectFiles.set(workspaceLineages.get(snapshot), saved);
    notify(`Saved ${handle.name}. Ctrl+S updates this file.`);
  } catch (error) {
    if (error.name !== 'AbortError') notify(`Project file was not saved. ${error.message} Use Save as… for another location, or Save in My plots.`, true);
  } finally {
    projectSaveInProgress = false; updateSaveStatus();
  }
}

function saveCurrentPlot() {
  if (projectSaveInProgress || workspaceSwitchInProgress) return;
  if (projectFiles.has(workspaceLineages.get(state))) return saveProjectFile();
  if (userPresets.some(item => item.id === state.presetId)) return updateSavedPlot();
  if (typeof window.showSaveFilePicker === 'function') return saveProjectFile();
  openSaveDialog();
}

async function chooseProjectFile() {
  if (typeof window.showOpenFilePicker !== 'function') { $('project-file').click(); return; }
  try {
    const [handle] = await window.showOpenFilePicker({ multiple: false, types: [{ description: 'GinkgoPlot editable project', accept: { 'application/json': ['.ginkgo.json', '.json'] } }] });
    await openProject(await handle.getFile(), handle);
  } catch (error) {
    if (error.name !== 'AbortError') notify(`Project could not be opened. ${error.message}`, true);
  }
}

async function exportPlot(format) {
  if (exportInProgress) return;
  const project = state;
  const { settings, bands } = project;
  const filename = settings.title || project.name;
  const button = $('export-button');
  exportInProgress = true;
  button.disabled = true;
  try {
    if (format === 'project') {
      const portable = portableProject(project);
      download(new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json' }), 'ginkgo.json', filename);
      downloadedProjects.set(project, projectSignature(project));
      updateSaveStatus();
      notify('Editable project exported.');
      return;
    }
    if (format === 'parameter-table') {
      const columns = parameterColumns(project.spectra);
      if (!columns.length) throw new Error('Calculate a parameter for a visible spectrum before exporting results.');
      const lines = [['Spectrum name', ...columns.map(id => PARAMETER_MAP.get(id).name)].map(csvCell).join(',')];
      for (const row of project.spectra) {
        if (!row.visible || !row.parameters?.length) continue;
        const results = new Map(calculateParameters(await getSpectrum(row.id), row.parameters).map(r => [r.id, r]));
        lines.push([row.label, ...columns.map(id => results.has(id) ? results.get(id).value ?? 'N/A' : '')].map(csvCell).join(','));
      }
      download(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'csv', filename + ' - parameter table');
      notify('Calculated parameter table exported.'); return;
    }
    if(format==='parameters'){
      const lines=['trace_index,filename,label,parameter,instrument,value,units,status,reason,recipe_version,profile_version,quality,repair_count,max_repair_bracket_nm,source_sampling_nm,target_sampling_nm,input_scale'];
      for(const [index,row] of project.spectra.entries()){
        if(!row.visible||!row.parameters?.length)continue;
        const results=calculateParameters(await getSpectrum(row.id),row.parameters);
        for(const r of results)lines.push([index+1,entryFor(row.id)?.filename||row.id,row.label,r.id,PARAMETER_MAP.get(r.id)?.instrument.toUpperCase(),r.value??'',r.units,r.status,r.reason||'',r.version||'',r.profileVersion||'',(r.quality||[]).join('; '),r.repairCount??'',r.maxRepairBracketNm??'',r.sourceSamplingNm??'',r.targetSamplingNm??'','as supplied'].map(csvCell).join(','));
      }
      if(lines.length===1)throw new Error('Calculate a parameter for a visible spectrum before exporting results.');
      download(new Blob([lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),'csv',filename+' - parameters');notify('Parameter results exported.');return;
    }
    const result = await prepareTraces(project);
    if (result.errors.length) throw new Error(result.errors[0]);
    if (!result.traces.length) throw new Error('Add a visible spectrum in the plot window before exporting.');
    if (format === 'csv') {
      const lines = ['trace_index,filename,label,wavelength_um,plotted_reflectance,co2_faded,instrument,method,profile_id,profile_version,channel_id,detector,response_coverage,quality,unscaled_reflectance,method_credit'];
      for (const [traceIndex,{row,data}] of result.traces.entries()) {
        const physical=await getRowSpectrum(row);
        const profile=row.convolution?INSTRUMENT_PROFILES[row.convolution.profileId]:null;
        const prefix = [traceIndex + 1, row.filename, row.label].map(csvCell).join(',');
        let sourceIndex=0;
        data.x.forEach((x, i) => {
          const faded = settings.maskCO2 && row.co2Eligible && x >= settings.co2Min && x <= settings.co2Max;
          while(sourceIndex<physical.x.length && physical.x[sourceIndex]<x)sourceIndex++;
          lines.push(`${prefix},${x},${data.y[i]??''},${faded},`+[profile?.instrument||'',profile?.method||'',profile?.id||'',profile?.version||'',data.channels?.[i]||'',data.segments?.[i]||'',data.coverage?.[i]??'',data.quality?.[i]||(Number.isFinite(data.y[i])?'ok':'missing'),physical.y[sourceIndex++]??'',profile?.credit||''].map(csvCell).join(','));
        });
      }
      download(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'csv', filename);
      notify('Plotted data exported.');
      return;
    }
    const dimensions = chartDimensions(settings, project.spectra);
    const pixelWidth = Math.round(dimensions.width / 72 * settings.dpi);
    const pixelHeight = Math.round(dimensions.height / 72 * settings.dpi);
    if (pixelWidth * pixelHeight > 85000000 || Math.max(pixelWidth, pixelHeight) > 16000) throw new Error('This PNG is too large for the canvas. Reduce the DPI or figure dimensions.');
    const canvas = document.createElement('canvas');
    paintChart(canvas, { settings, traces: result.traces, legendRows: project.spectra, bands, width: dimensions.width, height: dimensions.height, pixelRatio: settings.dpi / 72 });
    const png = await pngAtDpi(canvas, settings.dpi);
    download(png, 'png', filename);
    notify(`PNG exported at ${settings.dpi} dpi.`);
  } catch (error) {
    notify(error.message, true);
  } finally {
    exportInProgress = false;
    button.disabled = false;
  }
}

async function saveLibrary(records) {
  if (!records.length) return true;
  let persisted = true;
  try {
    await saveImports(records);
  } catch {
    persisted = false;
  }
  for (const entry of records) imported.set(entry.id, entry);
  renderGroups();
  renderLibrary();
  return persisted;
}

async function openProject(file, handle) {
  if (!file) return;
  try {
    const packed = JSON.parse(await file.text());
    if (packed?.format !== 'GinkgoPlot' || ![1,2,3].includes(packed.version)) throw new Error('Choose a GinkgoPlot project exported from this app.');
    const records = Array.isArray(packed.imports) ? packed.imports.map(cleanImport) : [];
    const ids = new Set(records.map(record => record.id));
    const next = cleanProject(packed.project, id => entryFor(id) || ids.has(id));
    if (![...presets, ...userPresets].some(item => item.id === next.presetId)) next.presetId = '';
    if (!await switchWorkspace(next, records, handle)) return;
    const saved = await saveLibrary(records);
    notify(saved ? 'Project opened.' : 'Project opened. Imported spectra are available for this session.');
  } catch (error) {
    notify(error.message, true);
  }
}

async function importRecord(file) {
  const relative = file.webkitRelativePath || file.name;
  const parts = relative.split('/');
  const location = spectrumLocation(parts);
  const group = location?.group || (parts.length > 1 ? parts[parts.length - 2] : 'Ungrouped');
  const collection = location?.project || (parts.length > 1 ? parts[0] : 'Imported');
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const fullHash = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const exclusions = libraryData.releaseExclusions || [];
  if (excludedReleaseSpectrum(exclusions, { filename: file.name, sha256: fullHash })) throw new Error('This spectrum is excluded from this release and cannot be imported.');
  const hash = fullHash.slice(0, 32);
  const known = catalog.find(entry => entry.sha256 === fullHash)
    || Object.values(libraryData.archives || {}).find(row => row.entry.sha256 === fullHash)?.entry
    || libraryData.sourceRecords?.find(entry => entry.sha256 === fullHash);
  const csv = decodeSpectrumText(bytes);
  const { x, y, segments, breaks, metadata, inputUnit, notices } = parseSpectrum(csv, 'auto', { allowExtraColumns: Boolean(known?.allowExtraColumns || (known && /^\d+_Group/i.test(known.filename))) });
  if (exclusions.length && excludedReleaseSpectrum(exclusions, { curveSha256: await spectrumDigest(spectrumCurveBytes({ x, y })) })) throw new Error('This spectrum is excluded from this release and cannot be imported.');
  return {
    id: `local-${hash}-${file.name}`, filename: file.name, kind: 'imported',
    category: location?.kind || (known ? spectrumCategories(known)[0] : 'other'),
    group, collection, projects: location?.project ? [location.project] : [],
    suggestedName: metadata['Sample Name'] || '', min: x[0], max: x[x.length - 1], points: x.length,
    inputUnit, metadata, sources: [relative], co2Eligible: true, data: { x, y, segments, breaks, metadata, notices },
  };
}

async function importFiles(input) {
  if (importInProgress || libraryRefreshInProgress) return;
  const files = [...input];
  if (!files.length) {
    notify('Choose a CSV, TSV, TXT, or a folder containing spectra.', true);
    return;
  }
  if (libraryRoot && libraryWritable) return addFilesToDiskLibrary(files);
  importInProgress = true;
  $('import-spectrum').disabled = true;
  const issues = [];
  const records = [];
  try {
    for (let i = 0; i < files.length; i += 16) {
      $('library-count').textContent = `Reading ${Math.min(i + 16, files.length)} of ${files.length} files…`;
      const batch = files.slice(i, i + 16);
      const results = await Promise.allSettled(batch.map(file => {
        const issue = spectrumFileIssue(file.name);
        return issue ? Promise.reject(new Error(issue)) : importRecord(file);
      }));
      results.forEach((result, index) => {
        const name = batch[index].webkitRelativePath || batch[index].name;
        if (result.status === 'fulfilled') {
          records.push(result.value);
          for (const notice of result.value.data.notices) issues.push({ name, message: notice, skipped: false });
        }
        else {
          issues.push({ name, message: result.reason?.message || String(result.reason), skipped: true });
        }
      });
    }
    const saved = await saveLibrary(records);
    if (records.length) {
      changeKind('imported');
      $('search').value = '';
      $('project-filter').value = '';
      $('group-filter').value = '';
      renderGroups();
      renderLibrary({ resetScroll: true });
      selectSpectrum(records[0].id);
    }
    const report = [`${records.length} ${records.length === 1 ? 'spectrum' : 'spectra'} imported.`];
    const failures = issues.filter(issue => issue.skipped).length;
    if (failures) report.push(`${failures} skipped. See Import results for each reason.`);
    else if (issues.length) report.push('See Import results for format notices.');
    if (!saved) report.push('Library storage is unavailable. Export a project to keep imported samples used in it.');
    report.push('Browser only: clearing browser data removes these imports. Export a project, or connect the disk library with Refresh before importing.');
    $('import-results').hidden = false;
    $('import-results').open = issues.length > 0 || !saved;
    $('import-result-summary').textContent = `${report[0]} ${failures} skipped. ${issues.length - failures} format notice(s).${saved ? '' : ' Library storage is unavailable; export a project to keep these samples.'}`;
    $('import-result-list').replaceChildren();
    for (const issue of [...issues].sort((a, b) => Number(b.skipped) - Number(a.skipped))) {
      const item = document.createElement('li');
      item.textContent = `${issue.name}: ${issue.skipped ? 'Skipped. ' : ''}${issue.message}`;
      $('import-result-list').append(item);
    }
    notify(report.join(' '), failures > 0 || !saved);
  } catch (error) {
    notify(`Import failed: ${error.message}`, true);
  } finally {
    importInProgress = false;
    $('import-spectrum').disabled = false;
    renderLibrary();
  }
}

function changeKind(nextKind) {
  $('folder-filter').value = '';
  kind = nextKind;
  for (const button of all('#kind-filters button')) button.setAttribute('aria-pressed', button.dataset.kind === kind);
  listLimit = 40;
  renderGroups();
  renderLibrary({ resetScroll: true });
}

function menu(button, popup, visible) {
  popup.hidden = !visible;
  button.setAttribute('aria-expanded', visible);
}

function bindEvents() {
  $('refresh-library').onclick = () => refreshDiskLibrary();
  $('change-library-folder').onclick = () => refreshDiskLibrary(true);
  $('library-last-report').onclick = () => showLibraryReport();
  $('close-library-report').onclick = () => $('library-report').close();
  $('download-library').onclick = () => {
    if (pendingLibraryDownload) download(new Blob([pendingLibraryDownload], { type: 'text/html' }), 'html', 'GinkgoPlot');
  };
  $('library-folder').onchange = event => { refreshSelectedFolder(event.target.files); event.target.value = ''; };
  $('co2-enable-all').onclick = () => setState({ ...state, settings: { ...state.settings, maskCO2: true }, spectra: state.spectra.map(row => ({ ...row, co2Eligible: true })) });
  $('smoothing-apply').onclick = applySmoothing;
  $('smoothing-scope').onchange = () => refreshSmoothing(false);
  $('smoothing-spectrum').onchange = () => { plotSelection = {kind:'spectrum', key:$('smoothing-spectrum').value}; refreshSmoothing(); };
  $('parameter-export-table').onclick = () => exportPlot('parameter-table');
  $('parameter-calculate').onclick=applyParameters;
  $('parameter-search').oninput=$('parameter-filter').onchange=$('parameter-scope').onchange=refreshParameters;
  $('parameter-spectrum').onchange=()=>{plotSelection={kind:'spectrum',key:$('parameter-spectrum').value};refreshParameters();};
  $('parameter-list').onchange=event=>{
    const id=event.target.dataset.parameterId;if(!id)return;
    if(event.target.checked)parameterChoices.add(id);else parameterChoices.delete(id);
    showParameterRecipe(id);refreshParameters();
  };
  $('parameter-clear').onclick=()=>{
    parameterChoices=new Set();$('parameter-report').textContent='';
    setState({...state,spectra:state.spectra.map(row=>({...row,parameters:[]}))},{rebuild:false});
  };
  $('parameter-precision').onchange=event=>{
    const value=Number(event.target.value);
    if(!event.target.value||!Number.isInteger(value)||value<1||value>10){notify('Choose 1 to 10 significant figures.',true);refreshParameters();return;}
    setState({...state,settings:{...state.settings,parameterPrecision:value}},{rebuild:false});
  };
  $('parameter-result-list').onchange=event=>{
    if(!event.target.hasAttribute('data-parameter-y'))return;
    const item=event.target.closest('[data-result-id]'),value=Number(event.target.value);
    if(!event.target.value||!Number.isFinite(value)||Math.abs(value)>=1e9){notify('Enter a finite label adjustment.',true);drawPlot();return;}
    editParameterBinding(item.dataset.key,item.dataset.resultId,{yOffset:value});
  };
  $('parameter-result-list').onclick=event=>{
    if(!event.target.hasAttribute('data-remove-parameter'))return;
    const item=event.target.closest('[data-result-id]');editParameterBinding(item.dataset.key,item.dataset.resultId,null);
  };
  $('convolve-apply').onclick=applyConvolution;
  for(const id of ['convolve-instrument','convolve-scope','convolve-spectrum']) $(id).onchange=()=>{
    if(id==='convolve-spectrum')plotSelection=$('convolve-spectrum').value?{kind:'spectrum',key:$('convolve-spectrum').value}:null;
    refreshConvolution();
  };
  $('new-plot').onclick = () => switchWorkspace(fresh());
  $('open-project').onclick = chooseProjectFile;
  $('save-project').onclick = saveCurrentPlot;
  $('save-file-as').onclick = () => { menu($('save-options'), $('save-menu'), false); saveProjectFile(true); };
  $('save-browser-as').onclick = () => { menu($('save-options'), $('save-menu'), false); openSaveDialog(); };
  $('update-preset').onclick = updateSavedPlot;
  $('project-file').onchange = event => {
    openProject(event.target.files[0]);
    event.target.value = '';
  };
  $('undo').onclick = () => history(undo, redo);
  $('redo').onclick = () => history(redo, undo);
  $('presets').onchange = event => applyPreset(event.target.value);
  $('reload-preset').onclick = () => applyPreset(state.presetId);
  $('edit-plot-text').onclick = editSelectedPlotText;
  $('reset-plot-item').onclick = resetPlotSelection;
  $('delete-plot-item').onclick = deletePlotSelection;
  $('rotate-plot-label').onpointerdown = startLabelRotation;
  $('rotate-plot-label').onlostpointercapture = event => {
    if (plotDrag?.mode === 'rotate' && plotDrag.pointerId === event.pointerId && !event.buttons) cancelDrag();
  };
  $('plot-text-editor').onsubmit = applyPlotText;
  $('cancel-plot-text').onclick = closePlotTextEditor;
  $('save-preset').onclick = openSaveDialog;
  $('preset-name').oninput = () => { $('replace-preset').checked = false; refreshSaveDialog(); };
  $('replace-preset').onchange = refreshSaveDialog;
  $('cancel-preset').onclick = () => $('preset-dialog').close();
  $('preset-form').onsubmit = saveCurrentPreset;
  $('fit-range').onclick = () => fitRange().catch(error=>notify(error.message,true));
  $('auto-y').onclick = () => setState({ ...state, settings: { ...state.settings, yMin: null, yMax: null } }, { rebuild: false });
  $('zoom-in').onclick = () => zoomView(0.75);
  $('zoom-out').onclick = () => zoomView(1 / 0.75);
  $('reset-view').onclick = () => setViewport(null);
  $('pan-view').onclick = event => {
    panMode = !panMode;
    event.currentTarget.setAttribute('aria-pressed', panMode);
    $('plot').classList.toggle('pan-mode', panMode);
    $('plot').classList.remove('can-move', 'band-move');
    $('tooltip').hidden = true;
  };
  $('figure-ratio').onclick = event => {
    actualRatio = !actualRatio;
    event.target.setAttribute('aria-pressed', actualRatio);
    drawPlot();
  };
  $('auto-stack').onclick = autoStack;
  $('clear-offsets').onclick = () => {
    setState({ ...state, spectra: state.spectra.map(row => ({
      ...row, offset: 0, labelY: row.labelY == null ? row.labelY : row.labelY - row.offset,
    })) });
  };
  $('add-band').onclick = () => placeBand();
  $('band-rows').onchange = event => { if (event.target.dataset.bandField) editBand(event.target); };
  $('band-rows').onclick = event => {
    if (!event.target.hasAttribute('data-band-remove')) return;
    const id = event.target.closest('.band-row').dataset.key;
    setState({ ...state, bands: state.bands.filter(band => band.key !== id) });
  };
  $('spectrum-rows').onchange = event => { if (event.target.dataset.rowField) editRow(event.target); };
  $('spectrum-rows').addEventListener('click', event => {
    const swatch = event.target.closest('[data-recent-color]');
    if (!swatch) return;
    const input = swatch.closest('.stack').querySelector('[data-hex-color]');
    input.value = swatch.dataset.recentColor;
    editRow(input);
  });
  $('spectrum-rows').onclick = event => {
    const button = event.target.closest('[data-row-action]');
    if (button) rowAction(button);
  };
  $('pane-plot').onchange = event => {
    const input = event.target;
    if (input.dataset.setting) editSetting(input);
    if (input.hasAttribute('data-legend-label') || input.hasAttribute('data-legend-visible')) {
      const key = input.closest('[data-key]').dataset.key;
      const field = input.hasAttribute('data-legend-label') ? 'legendLabel' : 'legendVisible';
      const value = input.type === 'checkbox' ? input.checked : input.value;
      setState({ ...state, spectra: state.spectra.map(row => row.key === key ? { ...row, [field]: value } : row) }, { rebuild: false });
    }
  };
  $('pane-bands').onchange = event => { if (event.target.dataset.setting) editSetting(event.target); };
  $('inspector-tabs').onclick = event => { if (event.target.dataset.tab) showTab(event.target.dataset.tab); };
  $('inspector-tabs').onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = all('#inspector-tabs [role=tab]');
    const index = tabs.indexOf(event.target);
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
    event.preventDefault();
    showTab(tabs[target].dataset.tab);
    tabs[target].focus();
  };
  $('search').oninput = $('group-filter').onchange = () => { listLimit = 40; renderLibrary({ resetScroll: true }); };
  $('project-filter').onchange = () => { listLimit = 40; renderGroups(); renderLibrary({ resetScroll: true }); };
  $('kind-filters').onclick = event => { if (event.target.dataset.kind) changeKind(event.target.dataset.kind); };
  $('add-folder').onclick = addFolderSpectra;
  $('folder-filter').onchange = () => {
    listLimit = 40;
    selectSpectrum(null);
    renderLibrary({ resetScroll: true });
  };
  $('library-list').onclick = event => {
    const folder = event.target.closest('[data-folder]');
    if (folder) {
      $('folder-filter').value = folder.dataset.folder;
      $('folder-filter').onchange();
      return;
    }
    const row = event.target.closest('[data-id]');
    if (row) selectSpectrum(row.dataset.id);
    if (event.target.id === 'more-results') {
      listLimit += 45;
      renderLibrary();
    }
  };
  $('add-spectrum').onclick = () => addSelected();
  const graph = $('preview-graph');
  graph.onpointerdown = startPreviewDrag;
  graph.onlostpointercapture = event => {
    if (previewDrag?.pointerId === event.pointerId && !event.buttons) cancelDrag();
  };
  $('raw-download').onclick = event => {
    event.preventDefault();
    const entry = entryFor(selected);
    const encoded = entry && (libraryData.originals[entry.id] || libraryData.archives?.[entry.id]?.original);
    if (!encoded) return;
    const extension = entry.filename.split('.').at(-1);
    download(new Blob([decodeBase64(encoded)], { type: 'text/plain' }), extension, stem(entry.filename));
  };
  for (const button of all('[data-preview]')) {
    button.onclick = () => {
      previewMode = button.dataset.preview;
      for (const control of all('[data-preview]')) control.setAttribute('aria-pressed', control === button);
      drawPreview();
    };
  }
  for (const [buttonId, popupId] of [['export-button', 'export-menu'], ['import-spectrum', 'import-menu'], ['save-options', 'save-menu']]) {
    const button = $(buttonId);
    const popup = $(popupId);
    button.onclick = () => {
      menu(button, popup, popup.hidden);
      if (!popup.hidden) popup.querySelector('button')?.focus();
    };
    document.addEventListener('click', event => {
      if (!event.target.closest('.menu-wrap')?.contains(popup)) menu(button, popup, false);
    });
    popup.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      menu(button, popup, false);
      button.focus();
    });
  }
  $('import-files').onclick = () => $('spectrum-files').click();
  $('import-folder').onclick = () => $('spectrum-folder').click();
  for (const id of ['spectrum-files', 'spectrum-folder']) {
    $(id).onchange = event => {
      importFiles(event.target.files);
      event.target.value = '';
      menu($('import-spectrum'), $('import-menu'), false);
    };
  }
  $('export-menu').onclick = event => {
    const item = event.target.closest('[data-export]');
    if (!item) return;
    menu($('export-button'), $('export-menu'), false);
    exportPlot(item.dataset.export);
  };
  const library = document.querySelector('.library');
  library.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    library.classList.add('is-dropping');
  };
  library.ondragleave = event => { if (!library.contains(event.relatedTarget)) library.classList.remove('is-dropping'); };
  library.ondrop = event => {
    event.preventDefault();
    library.classList.remove('is-dropping');
    importFiles(event.dataTransfer.files);
  };
  const canvas = $('plot');
  canvas.onpointerdown = startPlotDrag;
  canvas.addEventListener('wheel', wheelZoom, { passive: false });
  canvas.ondblclick = placeBandOnPlot;
  canvas.onlostpointercapture = event => {
    if (plotDrag?.pointerId === event.pointerId && !event.buttons) cancelDrag();
  };
  canvas.onpointermove = event => {
    if (plotDrag || previewDrag) return;
    cancelAnimationFrame(hoverFrame);
    hoverFrame = requestAnimationFrame(() => showPoint(event));
  };
  canvas.onpointerleave = () => {
    cancelAnimationFrame(hoverFrame);
    canvas.classList.remove('can-move', 'band-move', 'editable-text');
    $('tooltip').hidden = true;
  };
  document.addEventListener('pointermove', event => {
    const drag = previewDrag || plotDrag;
    if (drag?.pointerId !== event.pointerId) return;
    if (!event.buttons) cancelDrag();
    else if (previewDrag) movePreviewDrag(event);
    else movePlotDrag(event);
  });
  document.addEventListener('pointerup', event => {
    if (previewDrag) finishPreviewDrag(event);
    else if (plotDrag) finishPlotDrag(event);
  });
  document.addEventListener('pointercancel', event => {
    if ((previewDrag || plotDrag)?.pointerId === event.pointerId) cancelDrag();
  });
  window.addEventListener('blur', cancelDrag);
  document.addEventListener('keydown', event => {
    const typing = event.target.matches('input, textarea, select, [contenteditable]');
    if (event.key === 'Escape' && !$('plot-text-editor').hidden) {
      event.preventDefault();
      closePlotTextEditor();
      return;
    }
    if (!typing && !plotDrag && plotSelection) {
      if (event.key === 'Delete') {
        event.preventDefault();
        deletePlotSelection();
        return;
      }
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        nudgePlotSelection(event.key.slice(5).toLowerCase(), event.shiftKey);
        return;
      }
    }
    if (event.key === 'Escape' && (previewDrag || plotDrag)) {
      event.preventDefault();
      cancelDrag();
      return;
    }
    if (event.key === 'Escape' && !typing) selectPlotItem(null);
    if (event.key === 'Enter' && event.target.matches('input[data-setting], input[data-row-field], input[data-band-field]')) event.target.blur();
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const shortcut = event.key.toLowerCase();
    if (shortcut === 's') {
      event.preventDefault();
      if (event.shiftKey) saveProjectFile(true);
      else saveCurrentPlot();
      return;
    }
    // Keep native text undo while allowing plot history from toggles and dropdowns.
    if (event.target.isContentEditable || event.target.matches('textarea, input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="url"], input[type="email"], input[type="tel"], input[type="password"]')) return;
    if (shortcut === 'z' || shortcut === 'y') {
      event.preventDefault();
      if (shortcut === 'y' || event.shiftKey) history(redo, undo);
      else history(undo, redo);
    }
  });
  const resize = new ResizeObserver(() => {
    if (plotDrag && (canvas.clientWidth !== plotDrag.scale.width || canvas.clientHeight !== plotDrag.scale.height)) releasePlotDrag();
    drawPlot();
    drawPreview();
  });
  resize.observe($('plot-stage'));
  resize.observe(document.querySelector('.preview-graph'));
}

async function start() {
  try {
    const [bundle, localImports, savedPresets, savedRecoveries, savedLibraryRoot] = await Promise.all([
      readBundledLibrary(),
      readImports().catch(() => []),
      readPresets().catch(error => {
        notify(`Saved plots could not be loaded. ${error.message}`, true);
        return [];
      }),
      readRecoveries().catch(() => []),
      readLibraryConnection().catch(() => null),
      document.fonts.load('12px "Ginkgo DejaVu Sans"').catch(() => []),
    ]);
    libraryData = bundle;
    ({ catalog, presets } = libraryData);
    libraryRoot = savedLibraryRoot;
    if (libraryRoot) {
      try { libraryWritable = !libraryRoot.queryPermission || await libraryRoot.queryPermission({ mode: 'readwrite' }) === 'granted'; }
      catch { libraryWritable = false; }
    }
    for (const folder of libraryData.folders) {
      $('folder-filter').add(new Option(folder ? 'spectra / ' + folder.replaceAll('/', ' / ') : 'spectra /', folder || '.'));
    }
    userPresets = savedPresets;
    recoveryDrafts = savedRecoveries;
    for (const entry of localImports) imported.set(entry.id, entry);
    entries = new Map(catalog.map(entry => [entry.id, entry]));
    renderPresets();
    try {
      const draft = readDraft();
      if (draft) {
        state = cleanProject(draft, entryFor);
        touchedDraft = true;
      }
    } catch (error) {
      notify(`The saved draft could not be restored. ${error.message}`, true);
    }
    if (!state) {
      const startupPreset = presets.find(preset => preset.id === 'acid-sulfates');
      state = startupPreset ? fromPreset(startupPreset) : fresh();
    }
    workspaceLineages.set(state, {});
    positionOrigins.set(state, capturePositions(state));
    renderGroups();
    renderLibrary();
    renderLibraryConnection();
    showTab('spectra');
    refresh();
    selectSpectrum(state.spectra[0]?.id || null);
    bindEvents();
    initGinkgo();
  } catch (error) {
    $('plot-summary').textContent = 'Could not start the local plotting app.';
    notify(error.message, true);
  }
}

start();
