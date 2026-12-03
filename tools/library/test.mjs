import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { spectrumLocation, spectrumCategories, spectrumName, spectrumProjects } from '../../lib/spectra.mjs';
import { cleanImport, cleanProject, fresh } from '../../lib/projects.mjs';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS', name); }

check('canonical categories and arbitrary spacecraft/organism project names', () => {
  assert.deepEqual(spectrumLocation(['spectra', 'laboratory spectra', "Mike's samples", 'sample.csv']), { kind: 'laboratory', group: "Mike's samples", project: null });
  for (const folder of ['Hargraves', 'SuperCam', 'Paper2 CRISM', 'My observations']) {
    assert.deepEqual(spectrumLocation(['spectra', 'spacecraft spectra', folder, 'nested', 'sample.csv']), { kind: 'planetary', group: folder, project: folder });
  }
  assert.deepEqual(spectrumLocation(['organism spectra', 'Grass', 'leaf.csv']), { kind: 'organism', group: 'Grass', project: 'Grass' });
  assert.equal(spectrumLocation(['ORGANISM SPECTRA', 'Grass', 'leaf.csv']).kind, 'organism');
  assert.equal(spectrumLocation(['custom', 'leaf.csv']), null);
  assert.equal(spectrumLocation(['organism spectra', 'leaf.csv']).kind, 'organism');
});
check('imports participate in their category and legacy source paths migrate', () => {
  for (const [folder, category] of [['laboratory spectra', 'laboratory'], ['spacecraft spectra', 'planetary'], ['organism spectra', 'organism'], ['laboratory', 'laboratory'], ['non-laboratory', 'planetary']]) {
    assert.deepEqual(spectrumCategories({ kind: 'imported', sources: [`Folder/${folder}/Collection/sample.csv`] }), [category]);
  }
  assert.deepEqual(spectrumCategories({ kind: 'imported', group: 'SuperCam', filename: '1_fake.csv' }), ['other']);
  assert.deepEqual(spectrumCategories({ kind: 'other', filename: 'CRISM.csv' }), ['other']);
  assert.deepEqual(spectrumCategories({ kind: 'laboratory', categories: ['laboratory', 'organism', 'laboratory'] }), ['laboratory', 'organism']);
});
check('laboratory labels keep the folder convention; other labels use source names or filenames', () => {
  const entry = { group: "Mike's samples", filename: 'sample.csv', metadata: {} };
  assert.equal(spectrumName(entry), 'sample');
  assert.equal(spectrumName({ ...entry, metadata: { 'Sample Name': 'Leaf A' } }), 'Leaf A');
  assert.equal(spectrumName({ ...entry, suggestedName: 'Named reference', metadata: { 'Sample Name': 'Leaf A' } }), 'Named reference');
  assert.equal(spectrumName({ ...entry, kind: 'laboratory' }), "Mike's samples");
  assert.equal(spectrumName({ ...entry, kind: 'imported', category: 'laboratory' }), "Mike's samples");
});
check('projects retain provenance and infer arbitrary folder names for old imports', () => {
  assert.deepEqual(spectrumProjects({ projects: ['Paper 2', 'Paper2 CRISM'] }), ['Paper 2', 'Paper2 CRISM']);
  assert.deepEqual(spectrumProjects({ kind: 'imported', collection: 'Imported', sources: ['spacecraft spectra/Hargraves/sample.csv'] }), ['Hargraves']);
  assert.deepEqual(spectrumProjects({ kind: 'imported', sources: ['organism spectra/Grass/sample.csv'] }), ['Grass']);
  assert.deepEqual(spectrumProjects({ kind: 'other', group: 'Custom folder' }), ['Custom folder']);
});
check('import round trips preserve categories/projects and legacy imports are classified by source', () => {
  const base = { id: 'local-test', filename: 'sample.csv', group: 'Grass', data: { x: [.4, .5], y: [.2, .3] } };
  const old = cleanImport({ ...base, sources: ['organism spectra/Grass/sample.csv'] });
  assert.equal(old.category, 'organism');
  assert.equal(old.co2Eligible, true);
  const saved = cleanImport({ ...base, category: 'planetary', projects: ['Hargraves'], co2Eligible: false });
  assert.equal(saved.category, 'planetary');
  assert.deepEqual(saved.projects, ['Hargraves']);
  assert.equal(saved.co2Eligible, false);
});
check('project labels and explicit CO2 selections survive; missing selections default on', () => {
  const project = { ...fresh(), spectra: [{ id: 'first', label: 'My saved label', co2Eligible: false }, { id: 'second', label: "Mike's chosen label" }] };
  const saved = cleanProject(project, () => true);
  assert.equal(saved.spectra[0].label, 'My saved label');
  assert.equal(saved.spectra[0].co2Eligible, false);
  assert.equal(saved.spectra[1].label, "Mike's chosen label");
  assert.equal(saved.spectra[1].co2Eligible, true);
});
console.log(`PASS ${checks} library organization test groups.`);
