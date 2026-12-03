import assert from 'assert';
import fs from 'fs';
import { webcrypto } from 'crypto';
import { INSTRUMENT_PROFILES } from '../../lib/instruments.mjs';
import { convolveSpectrum, cleanConvolution, convolutionChannels, restoreInstrumentSampling, mastcamBandpass } from '../../lib/convolution.mjs';
import { parseSpectrum, prepareSpectrum, DEFAULT_SETTINGS } from '../../lib/spectra.mjs';
import { cleanProject, cleanImport } from '../../lib/projects.mjs';

if(!globalThis.crypto)globalThis.crypto=webcrypto;
const config=(id,more={})=>({profileId:id,version:INSTRUMENT_PROFILES[id].version,camera:'both',includeBayer:true,sourceLabel:'Test',...more});
const grid=Array.from({length:5001},(_,i)=>.25+i*.001);
const flat={x:grid,y:grid.map(()=>.37)};
let checks=0;
function check(name,fn){fn();checks++;console.log('PASS',name);}
check('profile counts, camera subsets and credits',()=>{
  assert.deepEqual(Object.values(INSTRUMENT_PROFILES).map(p=>p.channels.length),[14,18,489,332]);
  assert.match(INSTRUMENT_PROFILES['mastcamz-rice'].credit,/Melissa Rice/);
  assert.equal(convolutionChannels(config('mastcamz-measured',{camera:'L',includeBayer:false})).length,6);
  assert.equal(convolutionChannels(config('mastcamz-measured',{camera:'both',includeBayer:false})).length,12);
  assert.equal(convolutionChannels(config('mastcamz-rice',{camera:'L',includeBayer:false})).length,6);
});
check('all profiles preserve constant reflectance',()=>{
  for(const id of Object.keys(INSTRUMENT_PROFILES)) {
    const out=convolveSpectrum(flat,config(id));
    assert(out.y.every(v=>v!==null&&Math.abs(v-.37)<1e-10),id);
    assert(out.coverage.every(v=>v>.999999));
  }
});
check('measured integration preserves linear spectra at response centroids',()=>{
  const out=convolveSpectrum({x:grid,y:grid.map(x=>.1+.2*x)},config('mastcamz-measured'));
  out.y.forEach((y,i)=>assert(Math.abs(y-(.1+.2*out.x[i]))<1e-10));
});
check('narrow absorption is integrated, not sampled at its center',()=>{
  const spectrum={x:grid,y:grid.map(x=>1-.7*Math.exp(-(((x-.6)/.002)**2)))};
  const out=convolveSpectrum(spectrum,config('mastcamz-rice'));
  const i=out.channels.indexOf('L4');
  assert(out.y[i]>.65&&out.y[i]<1);
});
check('both Mastcam-Z methods reject entirely out-of-range source spectra',()=>{
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    const out=convolveSpectrum({x:[1.2,1.21,1.22],y:[1,1,1]},config(id));
    assert(out.y.every(v=>v===null));
    assert(out.coverage.every(v=>v===0));
    assert(out.quality.every(v=>v==='outside-source-range'));
  }
});
check('single sample, duplicate-only wavelengths and empty data fail clearly',()=>{
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    for(const source of [{x:[1],y:[-.37]},{x:[1,1],y:[1,2]},{x:[1],y:[null]}])assert.throws(()=>convolveSpectrum(source,config(id)),/two or more distinct wavelengths/);
  }
});
check('every provided SuperCam spectrum is rejected by both Mastcam-Z methods',()=>{
  for(const file of fs.readdirSync('spectra/spacecraft spectra/SuperCam').filter(f=>f.endsWith('.csv'))) {
    const source=parseSpectrum(fs.readFileSync('spectra/spacecraft spectra/SuperCam/'+file,'utf8'));
    for(const id of ['mastcamz-rice','mastcamz-measured'])assert(convolveSpectrum(source,config(id)).y.every(v=>v===null),file+' '+id);
  }
});
check('partial-range spectra return supported red filters, without invented blue values',()=>{
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    const out=convolveSpectrum({x:[.65,.7,.8,.9,1,1.1],y:[.27,.27,.27,.27,.27,.27]},config(id));
    assert.equal(out.y[out.channels.indexOf('L4')],null);
    for(const channel of ['L3','L2','R6'])assert(Math.abs(out.y[out.channels.indexOf(channel)]-.27)<1e-12);
    assert(out.y.some(v=>v===null)&&out.y.some(Number.isFinite));
    out.y.filter(Number.isFinite).forEach(v=>assert(Math.abs(v-.27)<1e-12));
  }
});
check('FWHM eligibility uses interpolated crossings, not just the filter center or tails',()=>{
  const band=mastcamBandpass({x:[.4,.5,.6],response:[0,1,0]});
  assert(Math.abs(band.min-.45)<1e-12&&Math.abs(band.max-.55)<1e-12);
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    const channel=INSTRUMENT_PROFILES[id].channels.find(c=>c.id==='R6'),bounds=mastcamBandpass(channel);
    const tiny=convolveSpectrum({x:[channel.center-.001,channel.center+.001],y:[1,1]},config(id));
    assert.equal(tiny.y[tiny.channels.indexOf('R6')],null);
    const exact=convolveSpectrum({x:[bounds.min,bounds.max],y:[-.27,-.27]},config(id));
    assert(Math.abs(exact.y[exact.channels.indexOf('R6')]+.27)<1e-12);
    assert(exact.quality[exact.channels.indexOf('R6')].includes('truncated-response'));
  }
});
check('masked source samples and large gaps remain unsupported',()=>{
  const source=parseSpectrum('Instrument,CRISM\nWavelength,Response\n436.13,1\n442.63,1\n449.14,NaN\n455.64,1\n462.15,1\n');
  const out=convolveSpectrum(source,config('crism'));
  assert.equal(out.y[0],1);assert.equal(out.y[2],null);assert.equal(out.y[3],1);
});
const refs={crism:'CRISM MTRDR and MTRDR-Klidaras/CRISM MTRDR Alluvial fans (mean, n=101326 px).csv',omega:'OMEGA-Py-Klidaras/OMEGA Alluvial fans (mean, n=795 px).csv'};
for(const [id,file] of Object.entries(refs)) {
  const source=parseSpectrum(fs.readFileSync('spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/'+file,'utf8'));
  check(id+' preserves exact selected grid, detectors and measured negative values',()=>{
    const out=convolveSpectrum(source,config(id));
    assert.deepEqual(out.x,source.x);
    out.y.forEach((v,i)=>assert(Math.abs(v-source.y[i])<1e-12));
    assert.deepEqual(out.segments,source.segments);
    if(id==='omega'){assert(out.y.some(v=>v<0));assert.deepEqual([...new Set(source.segments)],['V','C','L']);}
  });
  check(id+' exportable project data preserves segments and nulls',()=>{
    const imported=cleanImport({id:'local-test',filename:id+'.csv',metadata:source.metadata,data:source});
    const restored=cleanImport(JSON.parse(JSON.stringify(imported)));
    assert.deepEqual(restored.data.segments,source.segments);
    assert.deepEqual(restored.data.breaks,source.breaks);
  });
  check(id+' restores detector identity from old imports on the exact known grid',()=>{
    const restored=restoreInstrumentSampling({x:source.x,y:source.y},id.toUpperCase()+' spectrum.csv');
    assert.deepEqual(restored.segments,source.segments);
    const out=convolveSpectrum(restored,config(id));
    out.y.forEach((v,i)=>assert(Math.abs(v-source.y[i])<1e-12));
  });
  check(id+' retains gap-interpolated R6 and all fully covered main bandpasses',()=>{
    for(const method of ['mastcamz-rice','mastcamz-measured']) for(const camera of ['both','L','R']) for(const includeBayer of [false,true]) {
      const out=convolveSpectrum(source,config(method,{camera,includeBayer}));
      const selected=convolutionChannels(config(method,{camera,includeBayer}));
      selected.forEach((channel,i)=>{
        const band=mastcamBandpass(channel),covered=band.min>=source.x[0]&&band.max<=source.x[source.x.length-1];
        assert.equal(Number.isFinite(out.y[i]),covered,`${id}, ${method}, ${channel.id}`);
      });
      assert.equal(out.y.length,convolutionChannels(config(method,{camera,includeBayer})).length);
      if(camera!=='L')assert(Number.isFinite(out.y[out.channels.indexOf('R6')]));
    }
  });
}
check('overlapping source detectors are never silently averaged',()=>{
  const source={x:[.5,.5,.51,.51,.52,.52],y:[1,2,1,2,1,2],segments:['A','B','A','B','A','B']};
  const out=convolveSpectrum(source,config('crism'));
  assert(out.y.every(v=>v===null));
});
check('display processing follows convolution, keeps missing channels and ignores offsets',()=>{
  const out=convolveSpectrum(flat,config('mastcamz-measured'));
  const data={...out,y:out.y.map((v,i)=>i===0?null:v)};
  const displayed=prepareSpectrum(data,{...DEFAULT_SETTINGS,xMin:.3,xMax:1.2,normalization:'one_at',normWavelength:.8},2);
  assert.equal(displayed.y[0],null);
  assert(displayed.y.slice(1).every(v=>Math.abs(v-3)<1e-12));
  assert(displayed.channels.length===displayed.x.length);
  assert.equal(convolveSpectrum(flat,config('mastcamz-measured')),out);
});
check('project round trip retains versioned operation; unknown versions fail explicitly',()=>{
  const project={settings:DEFAULT_SETTINGS,spectra:[{id:'source',convolution:config('mastcamz-rice')}],bands:[]};
  const restored=cleanProject(JSON.parse(JSON.stringify(project)),()=>true);
  assert.deepEqual(restored.spectra[0].convolution,config('mastcamz-rice'));
  assert.throws(()=>cleanConvolution(config('mastcamz-rice',{version:'unknown'})),/unavailable/);
  assert.equal(cleanProject({settings:DEFAULT_SETTINGS,spectra:[{id:'old'}],bands:[]},()=>true).spectra[0].convolution,null);
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    for(const previous of INSTRUMENT_PROFILES[id].previousVersions)assert.equal(cleanConvolution(config(id,{version:previous})).version,INSTRUMENT_PROFILES[id].version);
  }
});
check('both methods bridge missing samples instead of rejecting low-coverage filters',()=>{
  const x=Array.from({length:801},(_,i)=>.3+i*.001), y=x.map(()=>1);
  y[302]=null; // 602 nm: between the 600 and 605 nm legacy quadrature nodes.
  for(const id of ['mastcamz-rice','mastcamz-measured']) {
    const out=convolveSpectrum({x,y},config(id)), i=out.channels.indexOf('L4');
    assert(out.coverage[i]<.995);assert(Math.abs(out.y[i]-1)<1e-12);
  }
});
check('Mastcam-Z gap interpolation preserves a linear spectrum across detector joins',()=>{
  const source={x:[.4,.6,1.01018,1.0472,1.1],y:[.18,.22,.302036,.30944,.32],segments:['S','S','S','L','L']};
  const out=convolveSpectrum(source,config('mastcamz-measured'));
  const x=Array.from({length:701},(_,i)=>.4+i*.001),baseline=convolveSpectrum({x,y:x.map(w=>.1+.2*w)},config('mastcamz-measured'));
  out.y.forEach((v,i)=>assert(Math.abs(v-baseline.y[i])<1e-12));
  assert(out.quality[out.channels.indexOf('R6')].includes('gap-interpolated'));
});
check('Mastcam-Z resolves exact duplicate wavelengths deterministically',()=>{
  const source={x:[.3,.3,1.1,1.1],y:[1,2,1,2],segments:['A','B','A','B']};
  for(const id of ['mastcamz-rice','mastcamz-measured'])assert(convolveSpectrum(source,config(id)).y.every(v=>Math.abs(v-1.5)<1e-12));
});
console.log(`${checks} convolution checks passed.`);
