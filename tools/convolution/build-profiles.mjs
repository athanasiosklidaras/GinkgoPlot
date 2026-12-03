import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { parseSpectrum } from '../../lib/spectra.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '../..');
const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
const legacy = JSON.parse(read('sources/legacy.json'));
const grid = Array.from({ length: 161 }, (_, i) => 300 + i * 5);
const interpolate = (x, y, t) => {
  let i = x.findIndex(v => v >= t);
  if (i < 0) i = x.length - 1;
  if (!i) i = 1;
  return y[i - 1] + (t - x[i - 1]) / (x[i] - x[i - 1]) * (y[i] - y[i - 1]);
};
const legacyCurve = (file, name) => {
  const v = legacy[file].variables;
  return grid.map(x => interpolate(v[name + '_wvl'], v[name], x));
};
const profiles = {};
const heritage = [
  ['L6',445,'filter2_440nm_34mm.sav','filter2_440nm'],
  ['L5',527,'filter1_525nm_34mm.sav','filter1_525nm'],
  ['L4',600], ['L3',676,'filter4_675nm_34mm.sav','filter4_675nm'],
  ['L2',751,'filter3_750nm_34mm.sav','filter3_750nm'],
  ['L1/R1',805,'filter3_800nm_100mm.sav','filter3_800nm'],
  ['R2',867,'filter5_865nm_34mm.sav','filter5_865nm'],
  ['R3',908,'filter4_905nm_100mm.sav','filter4_905nm'],
  ['R4',937,'filter5_935nm_100mm.sav','filter5_935nm'], ['R5',975],
  ['R6',1013,'filter6_1035nm_34mm.sav','filter6_1035nm'],
];
const base805 = legacyCurve('filter3_800nm_100mm.sav', 'filter3_800nm');
const legacyChannels = heritage.map(([id, center, file, name]) => {
  let response = file ? legacyCurve(file, name) : grid.map((_, i) => base805[(i + (center === 600 ? 41 : -35) + 161) % 161]);
  if (center === 445) response = response.map((r,i) => grid[i] < 400 || grid[i] > 500 ? 0.00015 : r);
  return { id, center: center / 1000, detector: 'Mastcam', camera: id === 'L1/R1' ? 'both' : id[0], bayer: false, x: grid.map(v=>v/1000), response };
});
const bayer = legacy['filter0_bayer.sav'].variables;
for (const [color, center] of [['r',640],['g',554],['b',495]]) {
  legacyChannels.push({ id: 'RGB-' + color.toUpperCase(), center: center/1000, detector:'Mastcam', camera:'both', bayer:true,
    x:grid.map(v=>v/1000), response:grid.map(x=>interpolate(bayer.bayer_wvl,bayer['bayer'+color],x)) });
}
profiles['mastcamz-rice'] = { id:'mastcamz-rice', version:'rice-v2-3', instrument:'Mastcam-Z', label:'Mastcam-Z · Original (Melissa Rice)', method:'response', integration:'boole-5nm',
  credit:'Original convolution method: Melissa Rice; adaptations by Ryan Anderson, Briony Horgan and collaborators.',
  description:'Heritage Mastcam responses, shifted 600/975 nm profiles and 5 nm grid from the supplied mcz_filters_convolve_v2.pro. Internal gaps are linearly interpolated. Filters require their full main bandpasses inside the source range; no endpoint extrapolation. Negative input values are preserved; no solar weighting.',
  source:'Supplied mcz_filters_convolve_v2.pro and mastcam/*.sav', channels:legacyChannels };

const readCurve = file => read('sources/measured/'+file).trim().split(/\r?\n/).map(line=>line.split(',').map(Number)).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
const mergeCurve = (filter,color) => {
  const points = new Map();
  for (const band of ['OutBand','InBand']) for(const [x,y] of readCurve(`MastcamZ_Throughput_${band}_${filter}_${color}_V1.csv`)) points.set(x,Math.max(0,y));
  const rows=[...points].sort((a,b)=>a[0]-b[0]);
  const max=Math.max(...rows.map(r=>r[1]));
  return {x:rows.map(r=>r[0]),y:rows.map(r=>r[1]/max)};
};
const measuredChannels=[];
for(const camera of ['L','R']) for(let n=0;n<=6;n++) {
  const colors=n===0?['r','g','b']: camera==='L' && n>=2 ? [n<=4?'r':n===5?'g':'b'] : ['r','g','b'];
  const groups=n===0?colors.map(c=>[c]):[colors];
  for(const group of groups) {
    const curves=group.map(c=>mergeCurve(camera+n,c));
    const x=[...new Set(curves.flatMap(c=>c.x))].sort((a,b)=>a-b);
    const response=x.map(w=>curves.reduce((s,c)=>s+(w<c.x[0]||w>c.x[c.x.length-1]?0:interpolate(c.x,c.y,w)),0)/curves.length);
    let area=0,moment=0;
    for(let i=1;i<x.length;i++) { const h=x[i]-x[i-1],a=response[i-1],b=response[i]; area+=h*(a+b)/2; moment+=h*((2*x[i-1]+x[i])*a+(x[i-1]+2*x[i])*b)/6; }
    measuredChannels.push({ id:camera+n+(n===0?'-'+group[0].toUpperCase():''),center:moment/area/1000,detector:camera,camera,bayer:n===0,x:x.map(v=>v/1000),response });
  }
}
profiles['mastcamz-measured']={id:'mastcamz-measured',version:'hayes-2021-v1-3',instrument:'Mastcam-Z',label:'Mastcam-Z · Measured (Hayes et al., 2021)',method:'response',integration:'piecewise-linear',
  credit:'Hayes et al. (2021), pre-flight Mastcam-Z calibration; spectral throughput analysis by Paul Corlies and collaborators. CC BY 4.0.',
  source:'https://doi.org/10.1007/s11214-021-00795-x',
  description:'Measured in/out-of-band V1 response tables (Supplement 3). In-band samples override matching out-of-band wavelengths. Negative response noise is clipped to zero. L2–L4 use red, L5 green, L6 blue; L1 and R1–R6 average peak-normalized RGB profiles. Separate camera/Bayer channels retained. Centers are response-only centroids; no solar weighting.',channels:measuredChannels};

const refs={crism:'CRISM MTRDR and MTRDR-Klidaras/CRISM MTRDR Alluvial fans (mean, n=101326 px).csv',omega:'OMEGA-Py-Klidaras/OMEGA Alluvial fans (mean, n=795 px).csv'};
for(const [id,file] of Object.entries(refs)) {
  const source='spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/'+file;
  const data=parseSpectrum(fs.readFileSync(path.join(root,source),'utf8'));
  const channels=data.x.map((center,i)=>({id:(data.segments?.[i]||id)+'-'+(i+1),center,detector:data.segments?.[i]||id,camera:'both',bayer:false}));
  profiles[id]={id,version:'klidaras-2026-11-23-v1',instrument:id.toUpperCase(),label:id.toUpperCase()+' · Selected channels (resampling)',method:'resample',credit:'User-supplied channel selection for GinkgoPlot.',source,description:'Linear interpolation onto the retained wavelengths in the supplied reference spectrum. Preserves detector identity and excluded-channel gaps. This is channel resampling, not a calibrated spectral response simulation.',channels};
}
for(const profile of Object.values(profiles)) {
  profile.channels.sort((a,b)=>a.center-b.center||a.id.localeCompare(b.id));
  const hash=createHash('sha256').update(JSON.stringify(profile.channels)).digest('hex').slice(0,12);
  if(profile.id==='mastcamz-rice'||profile.id==='mastcamz-measured')profile.previousVersions=[1,2].map(version=>(profile.id==='mastcamz-rice'?'rice-v2-':'hayes-2021-v1-')+version+'-'+hash);
  profile.version+='-'+hash;
}
fs.writeFileSync(path.join(root,'lib/instruments.mjs'),'// Generated by tools/convolution/build-profiles.mjs. See tools/convolution/README.md.\nexport const INSTRUMENT_PROFILES = '+JSON.stringify(profiles)+';\n');
console.log('Built instrument profiles:',Object.values(profiles).map(p=>p.id+'='+p.channels.length).join(', '));
