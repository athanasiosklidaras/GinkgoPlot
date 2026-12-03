// Developer tool: freeze the exact source data used by the shipped examples.
import fs from 'fs';
import { gzipSync, gunzipSync } from 'zlib';
const html = fs.readFileSync(new URL('../../GinkgoPlot.html', import.meta.url), 'utf8');
const bundle = JSON.parse(gunzipSync(Buffer.from(html.match(/id="library-data"[^>]*>([^<]+)/)[1], 'base64')));
const ids = [...new Set(bundle.presets.flatMap(preset => preset.spectra.map(row => row.id)))];
const archives = Object.fromEntries(ids.map(id => [id, bundle.archives?.[id] || { entry: bundle.catalog.find(entry => entry.id === id), original: bundle.originals[id] }]));
if (Object.values(archives).some(row => !row.entry || !row.original)) throw new Error('An example source is missing; existing frozen data was left intact.');
fs.writeFileSync(new URL('../example-spectra.json.gz', import.meta.url), gzipSync(JSON.stringify(archives)));
console.log(`Archived ${ids.length} example source spectra.`);
