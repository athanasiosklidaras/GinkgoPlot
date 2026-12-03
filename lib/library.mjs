import { parseSpectrum, decodeSpectrumText, spectrumFileIssue, spectrumLocation } from './spectra.mjs';

export const ancillaryLibraryFile = name => /\.(md|pdf|zip|rar|7z|png|jpe?g|gif|svg|ini|db)$/i.test(name);
export const libraryBase64 = bytes => {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};

export function excludedReleaseSpectrum(exclusions, { filename, sha256, curveSha256, id } = {}) {
  return exclusions.some(row => (filename && row.filename?.toLowerCase() === filename.toLowerCase())
    || (sha256 && row.sha256 === sha256) || (curveSha256 && row.curveSha256 === curveSha256) || (id && row.ids?.includes(id)));
}

export const spectrumCurveBytes = parsed => new TextEncoder().encode(JSON.stringify({ x: parsed.x, y: parsed.y }));

export function mergeLibraryHistory(current, disk) {
  const archives = Object.assign(Object.create(null), current.archives || {}, disk.archives || {});
  const live = new Set((disk.catalog || []).map(entry => entry.id));
  for (const entry of current.catalog || []) {
    if (!live.has(entry.id) && current.originals?.[entry.id]) archives[entry.id] = { entry, original: current.originals[entry.id] };
  }
  return { ...disk, archives, sourceRecords: disk.sourceRecords || current.sourceRecords || [], releaseExclusions: current.releaseExclusions || disk.releaseExclusions || [] };
}

// Shared by the browser Refresh button and the optional developer build.
// IDs identify content; previous versions remain available to existing plots.
export async function rebuildSpectrumLibrary(files, { previous = {}, sourceRecords = previous.sourceRecords || [], digest, onProgress = () => {} } = {}) {
  const exclusions = previous.releaseExclusions || [];
  sourceRecords = sourceRecords.filter(row => !excludedReleaseSpectrum(exclusions, row));
  const provenance = new Map(sourceRecords.map(entry => [entry.sha256, entry]));
  const byHash = new Map((previous.catalog || []).map(entry => [entry.sha256, entry]));
  const byPath = new Map((previous.catalog || []).flatMap(entry => (entry.paths || [entry.rawFile]).map(path => [path, entry])));
  const catalog = [], originals = Object.create(null), byId = new Map(), paths = new Set(), folders = new Set(['']);
  const issues = [];
  let added = 0, changed = 0, skipped = 0;
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  for (let start = 0; start < sorted.length; start += 16) {
    const results = await Promise.all(sorted.slice(start, start + 16).map(async file => {
      const filename = file.path.split('/').pop();
      const parts = file.path.split('/');
      for (let j = 1; j < parts.length; j++) folders.add(parts.slice(0, j).join('/'));
      if (ancillaryLibraryFile(filename)) return null;
      try {
        const unsupported = spectrumFileIssue(filename);
        if (unsupported) throw new Error(unsupported);
        const bytes = new Uint8Array(await file.read());
        const hash = await digest(bytes);
        if (excludedReleaseSpectrum(exclusions, { filename, sha256: hash })) throw new Error('This spectrum is excluded from this release and cannot be bundled.');
        const saved = provenance.get(hash) || byHash.get(hash);
        const old = byPath.get(file.path);
        const allowExtraColumns = Boolean(saved?.allowExtraColumns || old?.allowExtraColumns || (saved && /^\d+_Group/i.test(saved.filename)));
        const parsed = parseSpectrum(decodeSpectrumText(bytes), 'auto', { allowExtraColumns });
        if (exclusions.length && excludedReleaseSpectrum(exclusions, { curveSha256: await digest(spectrumCurveBytes(parsed)) })) throw new Error('This spectrum is excluded from this release and cannot be bundled.');
        const location = spectrumLocation(parts) || { kind: 'other', group: parts.length > 1 ? parts[parts.length - 2] : 'Spectra', project: null };
        const projects = [...new Set([location.project, ...(saved?.projects || old?.projects || [])].filter(Boolean))];
        const entry = {
          id: saved?.id || 'spectrum-' + hash, sha256: hash, filename, rawFile: file.path, paths: [file.path],
          kind: location.kind, categories: [location.kind], group: location.group, project: projects[0] || null, projects,
          collection: saved?.collection || old?.collection || location.group,
          sources: [...new Set([file.path, ...(saved?.sources || old?.sources || [])])], suggestedName: saved?.suggestedName || old?.suggestedName || '',
          inputUnit: parsed.inputUnit, min: parsed.x[0], max: parsed.x[parsed.x.length - 1], points: parsed.x.length,
          metadata: parsed.metadata, notices: parsed.notices, allowExtraColumns, co2Eligible: true,
        };
        return { entry, original: libraryBase64(bytes), old };
      } catch (error) {
        return { error: { path: file.path, message: error.message, level: 'error', type: 'file' } };
      }
    }));
    for (const result of results) {
      if (!result) continue;
      if (result.error) { issues.push(result.error); skipped++; continue; }
      const { entry, original, old } = result;
      paths.add(entry.rawFile);
      if (!old) added++;
      else if (old.sha256 !== entry.sha256) changed++;
      const existing = byId.get(entry.id);
      if (existing) {
        existing.paths.push(entry.rawFile);
        for (const field of ['projects', 'categories', 'sources']) existing[field] = [...new Set([...existing[field], ...entry[field]])];
      } else {
        catalog.push(entry); byId.set(entry.id, entry); originals[entry.id] = original;
      }
      for (const message of entry.notices) issues.push({ path: entry.rawFile, message, level: 'notice', type: 'format' });
    }
    onProgress({ done: Math.min(start + 16, sorted.length), total: sorted.length });
  }
  catalog.sort((a, b) => a.group.localeCompare(b.group) || a.filename.localeCompare(b.filename, undefined, { numeric: true }) || a.rawFile.localeCompare(b.rawFile));
  const archives = Object.assign(Object.create(null), previous.archives || {});
  for (const entry of previous.catalog || []) {
    if (!byId.has(entry.id) && previous.originals?.[entry.id]) archives[entry.id] = { entry, original: previous.originals[entry.id] };
  }
  for (const entry of catalog) delete archives[entry.id];
  for (const [id, row] of Object.entries(archives)) {
    if (!exclusions.length) break;
    let blocked = excludedReleaseSpectrum(exclusions, { ...row.entry, id });
    if (!blocked) {
      const bytes = typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(row.original, 'base64')) : Uint8Array.from(atob(row.original), char => char.charCodeAt(0));
      blocked = excludedReleaseSpectrum(exclusions, { sha256: await digest(bytes) });
      if (!blocked) {
        const parsed = parseSpectrum(decodeSpectrumText(bytes), 'auto', { allowExtraColumns: row.entry.allowExtraColumns });
        blocked = excludedReleaseSpectrum(exclusions, { curveSha256: await digest(spectrumCurveBytes(parsed)) });
      }
    }
    if (blocked) delete archives[id];
  }
  const exampleIds = new Set((previous.presets || []).flatMap(preset => preset.spectra.map(row => row.id)));
  for (const id of exampleIds) {
    if (!byId.has(id)) issues.push({ path: archives[id]?.entry?.filename || id,
      message: archives[id] ? 'An example uses its archived original because the source was edited, removed, or could not be read. The current file, if valid, is listed separately in the library.' : 'An example source is unavailable. The affected example is disabled; the rest of the library can still be refreshed.',
      level: 'notice', type: 'example' });
  }
  const removed = [...byPath.keys()].filter(path => !paths.has(path)).length;
  const report = { added, changed, removed, skipped, loaded: catalog.length, archived: Object.keys(archives).length, updatedAt: Date.now(), issues };
  return { catalog, originals, folders: [...folders].sort(), archives, presets: previous.presets || [], sourceRecords, report, ...(exclusions.length ? { releaseExclusions: exclusions } : {}) };
}

export function replaceLibraryPayload(html, base64) {
  const pattern = /(<script\b[^>]*\bid="library-data"[^>]*>)[\s\S]*?(<\/script>)/g;
  const matches = [...html.matchAll(pattern)];
  if (matches.length !== 1) throw new Error('This folder does not contain a compatible GinkgoPlot.html. Choose the GinkgoPlot app folder.');
  return html.replace(pattern, (_, start, end) => start + base64 + end);
}
