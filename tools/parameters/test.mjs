import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
import {PARAMETER_DATA} from '../../lib/parameter-catalog.mjs';
import {CRISM_BLUE_KERNEL} from '../../lib/parameter-blue-kernel.mjs';
import {parseSpectrum} from '../../lib/spectra.mjs';
import {PARAMETERS,PARAMETER_MAP,parameterRecipeVersion,calculateParameters,cleanParameterSelections,formatParameter,parameterIntegral,parameterColumns} from '../../lib/parameters.mjs';
import {INSTRUMENT_PROFILES} from '../../lib/instruments.mjs';
import {cleanProject,fresh} from '../../lib/projects.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
let checks=0;
const check=(name,fn)=>{fn();checks++;console.log('PASS',name);};
const near=(a,b,eps=1e-10)=>assert(Math.abs(a-b)<=eps*Math.max(1,Math.abs(b)),`${a} vs ${b}`);
const choice=id=>({id,version:parameterRecipeVersion,yOffset:0});
const calculate=(source,id)=>calculateParameters(source,[choice(id)])[0];
const x=Array.from({length:4901},(_,i)=>.3+i*.001),flat={x,y:x.map(()=>.5)};
const native=(instrument,fn=(wave)=>.4+.02*wave)=>{
 const p=INSTRUMENT_PROFILES[instrument];return {x:p.channels.map(c=>c.center),y:p.channels.map(c=>fn(c.center,c.detector)),segments:p.channels.map(c=>c.detector),metadata:{Instrument:instrument.toUpperCase()}};
};
check('all catalogue rows retained; only 125 Y entries available',()=>{
 assert.equal(PARAMETER_DATA.catalogue.length,138);assert.equal(PARAMETERS.length,125);
 assert.equal(PARAMETERS.filter(p=>p.experimental).length,10);
 assert(!PARAMETER_MAP.has('mHCP_Klidaras'));assert(!PARAMETER_MAP.has('BD1047_Thollot2012'));
});
check('all supported flat-spectrum recipes and the four remaining profile guards',()=>{
 const results=calculateParameters(flat,PARAMETERS.map(p=>choice(p.id)));
 assert.deepEqual(results.filter(r=>r.value===null).map(r=>r.id).sort(),['BDI1000VIS','BDI1000IR','VAR','R3920'].sort());
 assert.equal(results.filter(r=>r.value!==null).length,121);
 for(const r of results.filter(r=>r.value!=null)){
  const d=PARAMETER_MAP.get(r.id);
  if(d.units==='reflectance')near(r.value,.5);
  else if(/RBR|IRR|ZCAM_/.test(r.id))near(r.value,1);
  else if(r.id!=='RPEAK1')near(r.value,0);
 }
});
check('complete calibrated blue kernel supports the actual Thanos spectra',()=>{
 const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const interp=(source,nm)=>{
  const x=source.x.map(v=>v*1000),j=x.findIndex(v=>v>=nm);assert(j>0);
  return source.y[j-1]+(source.y[j]-source.y[j-1])*(nm-x[j-1])/(x[j]-x[j-1]);
 };
 const profile=INSTRUMENT_PROFILES.crism.channels.filter(c=>c.detector==='S');
 for(const name of ['thanos_face','thanos_arm']){
  const source=parseSpectrum(fs.readFileSync(new URL('../../spectra/organism spectra/Thanos Klidaras/'+name+'.csv',import.meta.url),'utf8'));
  const before=JSON.stringify(source),r440=med(CRISM_BLUE_KERNEL.kernel.map(k=>interp(source,k.wavelengthNm)));
  const band=nm=>{const centre=profile.reduce((a,b)=>Math.abs(b.center*1000-nm)<Math.abs(a.center*1000-nm)?b:a),j=profile.indexOf(centre);return {r:med(profile.slice(j-2,j+3).map(c=>interp(source,c.center*1000))),w:centre.center*1000};};
  const r770=band(770),r530=band(530),r614=band(614),continuum=r440+(r614.r-r440)*(r530.w-442.63)/(r614.w-442.63);
  near(calculate(source,'R440').value,r440);near(calculate(source,'RBR').value,r770.r/r440);near(calculate(source,'BD530_2').value,1-r530.r/continuum);
  assert.equal(JSON.stringify(source),before);assert.match(calculate(source,'RBR').profileVersion,/crism-parameter-blue/);
 }
 assert.equal(INSTRUMENT_PROFILES.crism.channels.length,489);
 assert(!INSTRUMENT_PROFILES.crism.channels.some(c=>Math.abs(c.center-.42963)<1e-10));
});
check('blue sampling requires every original sample and never extrapolates',()=>{
 const trimmed=native('crism');
 for(const id of ['R440','RBR','BD530_2']){const r=calculate(trimmed,id);assert.equal(r.value,null);assert.match(r.reason,/original spectrum.*429.63/);}
 const full=native('crism');full.x.unshift(.42963);full.y.unshift(.4+.02*.42963);full.segments.unshift('S');
 near(calculate(full,'R440').value,.4+.02*.44263);near(calculate(full,'BD530_2').value,0);
 const masked={...full,y:[...full.y]};masked.y[0]=null;assert.equal(calculate(masked,'BD530_2').value,null);
 const gap={x:[.40,.41,.42,.46,.47,.48,.50,.53,.60,.61,.62,.75,.76,.77,.78,.79],y:Array(16).fill(.4)};
 assert.equal(calculate(gap,'RBR').value,null);
 const crossing={...full,segments:[...full.segments]};crossing.segments[0]='L';assert.equal(calculate(crossing,'R440').value,null);
});
const fixtures=JSON.parse(fs.readFileSync(new URL('./reference-fixtures.json',import.meta.url),'utf8'));
for(const f of fixtures.cases)check(`independent Python ${f.instrument} reference recipes (${Object.keys(f.expected).length})`,()=>{
 const got=calculateParameters(f.source,Object.keys(f.expected).map(choice));
 for(const r of got){assert.notEqual(r.value,null,`${r.id}: ${r.reason}`);near(r.value,f.expected[r.id],f.instrument==='omega'&&!PARAMETER_MAP.get(r.id).experimental?1e-11:2e-7);}
});
check('frozen OMEGA selection identity matches every detector and wavelength',()=>{
 const p=INSTRUMENT_PROFILES.omega;
 for(const entry of PARAMETER_DATA.frozen.parameters){
  const members=Array.isArray(entry.selection)?entry.selection.flatMap(k=>k.kernel):Object.values(entry.selection).flat();
  for(const c of members)assert(p.channels.some(k=>k.detector===c.detector&&Math.abs(k.center*1000-c.wavelength_nm)<=.02));
 }
});
check('natural-spline/Boole and trapezoidal quadrature retain µm units',()=>{
 const waves=[1,1.013,1.041,1.075,1.1],values=waves.map(w=>.3+.2*w);
 near(parameterIntegral(waves,values),.051);near(parameterIntegral(waves,values,'trapezoid'),.051);
 assert.throws(()=>parameterIntegral([1,1],[.3,.3]),/increasing/);
});
check('OMEGA repair uses original same-detector brackets up to 65 nm',()=>{
 const source=native('omega'),i=source.x.findIndex((x,j)=>source.segments[j]==='C'&&Math.abs(x-1.328)<1e-8);
 source.y[i]=null;const before=JSON.stringify(source),r=calculate(source,'ΩR1330');
 near(r.value,.4+.02*1.328);assert.equal(r.repairCount,1);assert(r.maxRepairBracketNm<65);assert.equal(JSON.stringify(source),before);
});
check('OMEGA wider gaps do not recursively acquire repair anchors',()=>{
 const source=native('omega');
 source.y=source.y.map((v,i)=>source.segments[i]==='C'&&source.x[i]>1.299&&source.x[i]<1.357?null:v);
 const r=calculate(source,'ΩR1330');assert.equal(r.value,null);assert.match(r.reason,/65 nm/);
});
check('OMEGA never extrapolates or repairs across detectors',()=>{
 const source=native('omega');source.y=source.y.map((v,i)=>source.segments[i]==='C'?null:v);
 const r=calculate(source,'ΩR1330');assert.equal(r.value,null);assert.match(r.reason,/two-sided/);
 const shorter={x:[1.35,1.5,1.7],y:[.3,.3,.3]};assert.equal(calculate(shorter,'ΩR1330').value,null);
});
check('real zero results stay numeric; zero denominators become N/A',()=>{
 near(calculate(flat,'BD2165').value,0);const zeros={x,y:x.map(()=>0)};
 assert.equal(calculate(zeros,'BD2165').value,null);assert.match(calculate(zeros,'BD2165').reason,/zero/);
 near(calculate(zeros,'R770').value,0);
});
check('negative finite reflectance and negative band depths are retained',()=>{
 const negative={x,y:x.map(()=>-.5)};near(calculate(negative,'R770').value,-.5);
 const emission=native('crism',(w)=>.4+.1*Math.exp(-(((w-2.165)/.006)**2)));
 assert(calculate(emission,'BD2165').value<0);
});
check('CRISM proxy ratios use their exact CRISM channels',()=>{
 const source=native('crism',w=>.2+.1*w);
 const r=calculate(source,'ZCAM_R1R3_ratio');near(r.value,(.2+.1*.80104)/(.2+.1*.91209));
 assert(r.quality.some(v=>/proxy/.test(v)));
});
check('BDa formulas retain equal-shoulder sums and single-channel samples',()=>{
 const source=native('crism',w=>.2+.02*w*w);
 const R=n=>{const cs=source.x.filter((_,i)=>source.segments[i]==='L');const w=cs.reduce((a,b)=>Math.abs(b*1000-n)<Math.abs(a*1000-n)?b:a);return .2+.02*w*w;};
 near(calculate(source,'BDa2200').value,1-2*R(2200)/(R(2120)+R(2230)));
 near(calculate(source,'BDa2300').value,1-(R(2290)+R(2360))/(R(2230)+R(2420)));
});
check('partial and completely out-of-range spectra return unavailable results',()=>{
 const source={x:[1.3,1.4,1.5,1.6],y:[.4,.4,.4,.4]};
 assert.equal(calculate(source,'ZCAM_R1R3_ratio').value,null);assert.equal(calculate(source,'ΩBDI2000').value,null);
 const far={x:[6,7,8],y:[.5,.5,.5]};assert(calculateParameters(far,PARAMETERS.map(p=>choice(p.id))).every(r=>r.value===null));
});
check('coarse source sampling is reported even for a single-channel parameter',()=>{
 const x=Array.from({length:197},(_,i)=>.3+i*.025),r=calculate({x,y:x.map(()=>.4)},'ZCAM_R1R3_ratio');
 assert.notEqual(r.value,null);assert(r.quality.some(v=>/coarser/.test(v)));assert(r.sourceSamplingNm>r.targetSamplingNm);
});
check('native overlapping OMEGA detectors stay distinct',()=>{
 const source=native('omega',(w,d)=>d==='L'?.8:.4);
 near(calculate(source,'ΩR2529').value,.4);near(calculate(source,'ΩR3920').value,.8);
});
check('fifth-order VNIR maximum recovers a known smooth peak',()=>{
 const source=native('crism',w=>.5-.1*(w-.72)**2),r=calculate(source,'RPEAK1');near(r.value,.72,.0003);
});
check('recipe versions prevent silent recalculation under changed definitions',()=>{
 const r=calculateParameters(flat,[{id:'OLINDEX3',version:'older-recipe'}])[0];assert.equal(r.value,null);assert.match(r.reason,/version/);
 assert(parameterRecipeVersion.includes(INSTRUMENT_PROFILES.crism.version.split('-').at(-1)));
 assert(parameterRecipeVersion.includes(INSTRUMENT_PROFILES.omega.version.split('-').at(-1)));
 assert.equal(calculate(flat,'OLINDEX3').version,parameterRecipeVersion);
});
check('formatting uses signed significant figures without losing small slopes',()=>{
 assert.equal(formatParameter(.15),'+0.150');assert.equal(formatParameter(-.15),'-0.150');assert.equal(formatParameter(.00001234),'+1.23e-5');assert.equal(formatParameter(0),'0');assert.equal(formatParameter(null),'N/A');
});
check('project validation preserves selections, precision and vertical adjustments',()=>{
 const p={...fresh(),settings:{...fresh().settings,parameterPrecision:5},spectra:[{id:'test',parameters:[{...choice('ΩBDI2000'),yOffset:.15}]}]};
 const saved=cleanProject(p,()=>true);assert.equal(saved.settings.parameterPrecision,5);assert.equal(saved.spectra[0].parameters[0].yOffset,.15);
 assert.deepEqual(parameterColumns(saved.spectra),['ΩBDI2000']);assert.deepEqual(parameterColumns([{...saved.spectra[0],visible:false}]),[]);
 assert.throws(()=>cleanParameterSelections([{id:'mHCP_Klidaras',version:parameterRecipeVersion}]),/unavailable/);
 assert.throws(()=>cleanParameterSelections([choice('OLINDEX3'),choice('OLINDEX3')]),/duplicated/);
 assert.equal(cleanProject({...fresh(),spectra:[{id:'old'}]},()=>true).spectra[0].parameters.length,0);
});
console.log(`PASS ${checks} parameter test groups.`);
