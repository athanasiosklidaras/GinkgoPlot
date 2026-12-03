import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rebuildSpectrumLibrary, mergeLibraryHistory, spectrumCurveBytes, excludedReleaseSpectrum } from '../../lib/library.mjs';
import { parseSpectrum } from '../../lib/spectra.mjs';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const file = (path, text) => ({ path, read: async () => Buffer.from(text) });
const raw = 'Wavelength (nm),Reflectance\n400,.2\n500,.3';
const original = await rebuildSpectrumLibrary([file('laboratory spectra/Test/private.csv', raw)], { digest });
const id = original.catalog[0].id;
const exclusions = [{ filename: 'private.csv', sha256: digest(raw), curveSha256: digest(spectrumCurveBytes(parseSpectrum(raw))), ids: [id] }];
assert(!excludedReleaseSpectrum(exclusions, { curveSha256: 'unrelated' }));
assert(excludedReleaseSpectrum(exclusions, { filename: 'PRIVATE.CSV' }));
const alias = 'Wavelength (um),Reflectance\n0.4,0.2\n0.5,0.3';
const previous = { ...original, releaseExclusions: exclusions, sourceRecords: [{ filename: 'private.csv', sha256: digest(raw), id }], archives: {
  hidden: { entry: { ...original.catalog[0], id: 'hidden', filename: 'alias.csv', sha256: digest(alias) }, original: Buffer.from(alias).toString('base64') },
} };
const result = await rebuildSpectrumLibrary([file('renamed.csv', alias), file('healthy.csv', 'Wavelength (nm),Reflectance\n400,.8\n500,.9')], { previous, digest });
assert.equal(result.catalog.length, 1);
assert.equal(result.catalog[0].filename, 'healthy.csv');
assert.equal(result.report.skipped, 1);
assert.equal(result.sourceRecords.length, 0);
assert.equal(Object.keys(result.archives).length, 0);
assert(!result.originals[id]);
assert.equal(mergeLibraryHistory(previous, original).releaseExclusions, exclusions);
console.log('PASS release policy excludes names, renamed/reformatted spectral copies, provenance, and archived originals while retaining allowed data.');
