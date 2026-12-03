import { PARAMETER_DATA, PARAMETER_VERSION } from './parameter-catalog.mjs';
import { INSTRUMENT_PROFILES } from './instruments.mjs';
import { convolveSpectrum, resampleParameterChannels } from './convolution.mjs';
import { CRISM_BLUE_KERNEL } from './parameter-blue-kernel.mjs';

const pBlueParameters = new Set(['R440','RBR','BD530_2']);
const pBlueNotes = 'The full R440 kernel uses CRISM S-detector standard sampling at 429.63, 436.13, 442.63, 449.14 and 455.64 nm. All five values are sampled directly from the original spectrum, including the calibration-verified 429.63 nm channel omitted from the plotting grid. Every member requires valid source support. No extrapolation, shortened kernel or shifted centre is allowed. This supersedes the V2 catalogue caveat about the trimmed plotting profile.';
export const PARAMETERS = PARAMETER_DATA.catalogue.filter(p => p.eligible).map(p=>pBlueParameters.has(p.id)?{...p,notes:pBlueNotes}:p);
export const PARAMETER_MAP = new Map(PARAMETERS.map(p => [p.id,p]));
// Include the numerical implementation revision and both channel-grid hashes.
// A saved result must never silently adopt a revised instrument sampling grid.
export const parameterRecipeVersion = `${PARAMETER_VERSION}-js2-${INSTRUMENT_PROFILES.crism.version.split('-').at(-1)}-${INSTRUMENT_PROFILES.omega.version.split('-').at(-1)}-${CRISM_BLUE_KERNEL.sha256.slice(0,12)}`;
const parameterSourceCache = new WeakMap();
const pFinite = v => typeof v === 'number' && Number.isFinite(v);
const pMean = a => a.reduce((x,y)=>x+y,0)/a.length;
const pMedian = a => { const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(s[(n-1)>>1]+s[n>>1])/2:NaN; };
const pFail = reason => { throw new Error(reason); };
const pDiv = (a,b) => !pFinite(a)||!pFinite(b)?pFail('A required sample or continuum is unavailable.'):b===0?pFail('A required denominator or continuum is zero.'):a/b;
const pLine = (left,right,wave) => left.r+pDiv(wave-left.w,right.w-left.w)*(right.r-left.r);

export function cleanParameterSelections(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length>PARAMETERS.length) throw new Error('Invalid spectral parameter selections.');
  const seen=new Set();
  return value.map(item=>{
    if(!item || !PARAMETER_MAP.has(item.id) || seen.has(item.id) || typeof item.version!=='string' || item.version.length>100) throw new Error('A saved spectral parameter is unavailable or duplicated.');
    seen.add(item.id);
    return {id:item.id,version:item.version,yOffset:pFinite(item.yOffset)&&Math.abs(item.yOffset)<1e9?item.yOffset:0};
  });
}

export function parameterColumns(rows) {
  return [...new Set(rows.filter(r=>r.visible!==false).flatMap(r=>(r.parameters||[]).map(p=>p.id)))].filter(id=>PARAMETER_MAP.has(id));
}

export function formatParameter(value,precision=3) {
  if(!pFinite(value))return 'N/A';
  precision=Math.max(1,Math.min(10,Math.trunc(precision)||3));
  if(value===0)return '0';
  const magnitude=Math.floor(Math.log10(Math.abs(value)));
  const text=magnitude < -3 || magnitude>=4 ? value.toExponential(precision-1) : value.toFixed(Math.max(0,precision-1-magnitude));
  return (value>0?'+':'')+text;
}

// Natural cubic spline evaluated on the composite five-point Newton–Cotes grid.
// This spline belongs to quadrature only. OMEGA gap repair below remains linear.
export function parameterIntegral(x,y,method='cat') {
  if(x.length!==y.length||x.length<2||!x.every(pFinite)||!y.every(pFinite)||x.some((v,i)=>i&&v<=x[i-1]))pFail('The full increasing integration interval is required.');
  if(method==='trapezoid')return x.slice(1).reduce((s,v,i)=>s+(v-x[i])*(y[i]+y[i+1])/2,0);
  const m=x.length,second=Array(m).fill(0),upper=Array(m).fill(0),rhs=Array(m).fill(0);
  for(let i=1;i<m-1;i++){
    const a=x[i]-x[i-1],b=x[i+1]-x[i],den=2*(a+b)-a*upper[i-1];
    upper[i]=b/den;
    rhs[i]=(6*((y[i+1]-y[i])/b-(y[i]-y[i-1])/a)-a*rhs[i-1])/den;
  }
  for(let i=m-2;i>0;i--)second[i]=rhs[i]-upper[i]*second[i+1];
  const n=4*Math.ceil((m-1)/4),h=(x[m-1]-x[0])/n,values=[];
  let j=0;
  for(let i=0;i<=n;i++){
    const t=x[0]+h*i;while(j<m-2&&x[j+1]<t)j++;
    const width=x[j+1]-x[j],a=(x[j+1]-t)/width,b=(t-x[j])/width;
    values.push(a*y[j]+b*y[j+1]+((a*a*a-a)*second[j]+(b*b*b-b)*second[j+1])*width*width/6);
  }
  let sum=0;for(let i=0;i<n;i+=4)sum+=2*h/45*(7*values[i]+32*values[i+1]+12*values[i+2]+32*values[i+3]+7*values[i+4]);
  return sum;
}

function pRepairOmega(data) {
  const master=new Set(PARAMETER_DATA.frozen.interpolation_anchor_physical_ids);
  const axes=PARAMETER_DATA.frozen.axes;
  const accepted=new Set(axes.physical_channel_id.map((id,i)=>master.has(id)?`${axes.detector[i]}:${axes.wavelength_nm[i].toFixed(2)}`:null));
  const y=data.y.map((v,i)=>accepted.has(`${data.segments[i]}:${(data.x[i]*1000).toFixed(2)}`)&&pFinite(v)?v:null);
  const original=[...y],repairs=Array(y.length).fill(0),repairSpans=y.map(v=>pFinite(v)?0:Infinity),groups={};
  data.segments.forEach((d,i)=>(groups[d]??=[]).push(i));
  for(const indices of Object.values(groups)){
    const measured=indices.filter(i=>pFinite(original[i]));
    let k=0;
    for(const i of indices){
      if(pFinite(y[i]))continue;
      while(k<measured.length && data.x[measured[k]]<data.x[i])k++;
      if(!k||k===measured.length)continue;
      const a=measured[k-1],b=measured[k],span=(data.x[b]-data.x[a])*1000;
      repairSpans[i]=span;
      if(span>65+1e-8)continue;
      y[i]=original[a]+(original[b]-original[a])*(data.x[i]-data.x[a])/(data.x[b]-data.x[a]);repairs[i]=span;
    }
  }
  return {...data,y,repairs,repairSpans};
}

function pPrepare(source,instrument,blue=false) {
  const profile=INSTRUMENT_PROFILES[instrument];
  if(blue&&instrument==='crism'){
    // Extend only the calculation inputs for the three R440-based parameters.
    // Other recipes and the visible CRISM channel selection keep their axes.
    const missing=CRISM_BLUE_KERNEL.kernel.filter(k=>!profile.channels.some(c=>c.detector==='S'&&Math.abs(c.center*1000-k.wavelengthNm)<.001));
    const channels=[...profile.channels,...missing.map(k=>({id:'S-native-'+k.detectorRow,center:k.wavelengthNm/1000,detector:'S'}))].sort((a,b)=>a.center-b.center||a.id.localeCompare(b.id));
    const sampled=resampleParameterChannels(source,channels,'CRISM');
    return {...sampled,repairs:sampled.x.map(()=>0),blueKernel:true,profileVersion:`crism-parameter-blue-v1-${profile.version.split('-').at(-1)}-${CRISM_BLUE_KERNEL.sha256.slice(0,12)}`};
  }
  const sampled=convolveSpectrum(source,{profileId:instrument,version:profile.version,camera:'both',includeBayer:false});
  return instrument==='omega'?pRepairOmega(sampled):{...sampled,repairs:sampled.x.map(()=>0)};
}

class ParameterSampler {
  constructor(data) {this.data=data;this.used=new Set();this.warnings=new Set();this.kernels=new Map();}
  indices(det) {return this.data.x.map((_,i)=>i).filter(i=>this.data.segments[i]===det);}
  native(target,det,tolerance=8) {
    const indices=this.indices(det);
    if(!indices.length)pFail(`Required detector ${det} is unavailable.`);
    const i=indices.reduce((a,b)=>Math.abs(this.data.x[b]*1000-target)<Math.abs(this.data.x[a]*1000-target)?b:a);
    if(Math.abs(this.data.x[i]*1000-target)>tolerance)pFail(`Required ${det} channel near ${target} nm is absent from the channel profile.`);
    return i;
  }
  take(indices) {
    indices.forEach(i=>this.used.add(i));
    if(indices.some(i=>!pFinite(this.data.y[i])&&this.data.repairSpans?.[i]>65&&Number.isFinite(this.data.repairSpans[i])))pFail('A required OMEGA sample needs a measured interpolation bracket wider than 65 nm.');
    if(indices.some(i=>!pFinite(this.data.y[i])&&this.data.repairSpans?.[i]===Infinity))pFail('A required OMEGA sample has no accepted two-sided measured bracket. Extrapolation is disabled.');
    if(!indices.length||indices.some(i=>!pFinite(this.data.y[i])))pFail('Required channel coverage is missing. The kernel or interval has not been shortened.');
    return indices.map(i=>this.data.y[i]);
  }
  sample(target,width=5,det=target<=1000?'S':'L',stat='median',tolerance=8) {
    const key=[target,width,det,stat,tolerance].join(':');
    if(this.kernels.has(key)){const result=this.kernels.get(key);result.indices.forEach(i=>this.used.add(i));return result;}
    const centre=this.native(target,det,tolerance),axis=this.indices(det),j=axis.indexOf(centre),half=Math.floor(width/2);
    // CAT's helper uses both inclusive half-widths (an even argument of 10 selects 11).
    if(j-half<0||j+half>=axis.length)pFail(`The complete ${width}-channel kernel near ${target} nm is absent from the channel profile.`);
    const indices=axis.slice(j-half,j+half+1);
    if(this.data.blueKernel&&target===440&&width===5&&det==='S'&&indices.some(i=>!pFinite(this.data.y[i])))pFail('The original spectrum does not support every required 429.63–455.64 nm R440 kernel sample. No extrapolation or shortened kernel was used.');
    if(indices.length>1&&(this.data.x[indices.at(-1)]-this.data.x[indices[0]])*1000>6.55*(width+2))pFail(`The native kernel near ${target} nm crosses excluded channels.`);
    const vals=this.take(indices),result={r:stat==='mean'?pMean(vals):pMedian(vals),w:this.data.x[centre]*1000,indices};
    this.kernels.set(key,result);return result;
  }
  exact(channels) {
    const indices=channels.map(c=>this.native(c.wavelength_nm,c.detector,.02));
    const vals=this.take(indices);return {r:pMedian(vals),w:pMedian(indices.map(i=>this.data.x[i]*1000)),indices,vals};
  }
  interval(det,lo,hi) {
    const left=this.native(lo,det),right=this.native(hi,det),axis=this.indices(det),a=axis.indexOf(left),b=axis.indexOf(right);
    const indices=axis.slice(a,b+1);
    if(indices.length<2||indices.some((v,i)=>i&&(this.data.x[v]-this.data.x[indices[i-1]])*1000>9))pFail(`The full native ${lo}–${hi} nm interval is unavailable.`);
    return {indices,w:indices.map(i=>this.data.x[i]*1000),r:this.take(indices)};
  }
}

function pPeak(sampler) {
  const all=sampler.indices('S').filter(i=>sampler.data.x[i]*1000>=410&&sampler.data.x[i]*1000<=1025);
  const ids=all.filter(i=>pFinite(sampler.data.y[i]));
  if(ids.length<Math.max(6,.8*all.length)||sampler.data.x[ids[0]]>.480||sampler.data.x[ids.at(-1)]<.970)pFail('RPEAK1 needs adequate VNIR coverage from at least 480 to 970 nm.');
  const y=sampler.take(ids),x=ids.map(i=>(sampler.data.x[i]*1000-700)/300),q=[],R=Array.from({length:6},()=>Array(6).fill(0));
  for(let j=0;j<6;j++){
    let col=x.map(v=>v**j);
    for(let pass=0;pass<2;pass++)for(let k=0;k<j;k++){
      const dot=col.reduce((a,v,i)=>a+v*q[k][i],0);R[k][j]+=dot;col=col.map((v,i)=>v-dot*q[k][i]);
    }
    R[j][j]=Math.hypot(...col);if(R[j][j]<1e-12)pFail('The VNIR polynomial fit is singular.');q.push(col.map(v=>v/R[j][j]));
  }
  const b=q.map(col=>col.reduce((sum,v,i)=>sum+v*y[i],0)),coeff=Array(6).fill(0);
  for(let i=5;i>=0;i--)coeff[i]=(b[i]-coeff.slice(i+1).reduce((sum,v,j)=>sum+R[i][i+j+1]*v,0))/R[i][i];
  const lo=sampler.data.x[ids[0]]*1000,hi=sampler.data.x[ids.at(-1)]*1000,fit=[];
  for(let i=0;i<=2000;i++){const z=(lo+(hi-lo)*i/2000-700)/300;fit.push(coeff.reduceRight((sum,v)=>sum*z+v,0));}
  let peak=fit.reduce((a,v,i)=>v>fit[a]?i:a,0);
  if(lo+(hi-lo)*peak/2000>=900)for(let i=1;i<2000;i++)if(fit[i]>=fit[i-1]&&fit[i]>fit[i+1]){peak=i;break;}
  return {w:(lo+(hi-lo)*peak/2000)/1000,r:fit[peak]};
}

function pCrism(name,s) {
  const sample=(n,w=5,d)=>s.sample(n,w,d),R=(n,w=5)=>sample(n,w).r;
  const depth=(l,c,h,wl=5,wc=5,wh=5,shoulder=false)=>{const centre=sample(c,wc),base=pLine(sample(l,wl),sample(h,wh),centre.w);return 1-(shoulder?pDiv(base,centre.r):pDiv(centre.r,base));};
  if(PARAMETER_DATA.crism.DEPTHS[name])return depth(...PARAMETER_DATA.crism.DEPTHS[name]);
  if(PARAMETER_DATA.crism.SHOULDERS[name])return depth(...PARAMETER_DATA.crism.SHOULDERS[name],true);
  if(/^R\d+$/.test(name)){const n=+name.slice(1);return R(n,n===1330?11:5);}
  if(name==='RBR')return pDiv(R(770),R(440));
  if(name==='IRR1')return pDiv(R(800),R(997));
  if(name==='IRR2')return pDiv(R(2530),R(2210));
  if(name==='IRR3')return pDiv(R(3500,7),R(3390,7));
  const norm=(n,w,left,right)=>{const c=sample(n,w);return pDiv(c.r,pLine(left,right,c.w));};
  const weighted=(lo,hi,terms,absolute=false)=>{const left=sample(lo,7),right=sample(hi,7);return terms.reduce((sum,[n,k,w])=>{const c=sample(n,k),base=pLine(left,right,c.w);return sum+w*pDiv(base-c.r,absolute?Math.abs(base):base);},0);};
  if(name==='OLINDEX3')return weighted(1750,1862,[[1210,7,.1],[1250,7,.1],[1263,7,.2],[1276,7,.2],[1330,7,.4]],true);
  if(name==='LCPINDEX2')return weighted(1560,2450,[[1690,7,.2],[1750,7,.2],[1810,7,.3],[1870,7,.3]]);
  if(name==='HCPINDEX2')return weighted(1690,2530,[[2120,5,.1],[2140,7,.1],[2230,7,.15],[2250,7,.3],[2430,7,.2],[2460,7,.15]]);
  if(name==='ISLOPE1'){const a=sample(1815),b=sample(2530);return 1000*pDiv(a.r-b.r,b.w-a.w);}
  if(name==='ICER1_2')return 1-pDiv(1-pCrism('BD1435',s),1-pCrism('BD1500_2',s));
  if(name==='ICER2_2'){const c=sample(2600),base=pLine(sample(2456),sample(2530),c.w);return pDiv(base-c.r,Math.abs(base));}
  if(name==='BD3000')return 1-pDiv(R(3000),R(2530)*pDiv(R(2530),R(2210)));
  if(name==='MIN2200')return Math.min(depth(2120,2165,2350,5,3,5),depth(2120,2210,2350,5,3,5));
  if(name==='MIN2250')return Math.min(depth(2165,2210,2350,5,3,5),depth(2165,2265,2350,5,3,5));
  if(name==='MIN2295_2480')return Math.min(depth(2165,2295,2364),depth(2364,2480,2570));
  if(name==='MIN2345_2537')return Math.min(depth(2250,2345,2430),depth(2430,2537,2602));
  if(['D2200','D2300','BD1900r2'].includes(name)){
    const config=name==='D2200'?[1815,2430,7,[[2210,7],[2230,7]],[[2165,5],[2165,5]]]:name==='D2300'?[1815,2530,5,[[2290,3],[2320,3],[2330,3]],[[2120,5],[2170,5],[2210,5]]]:[1815,2132,5,[1908,1914,1921,1928,1934,1941].map(n=>[n,1]),[1862,1869,1875,2112,2120,2126].map(n=>[n,1])];
    const [lo,hi,w,num,den]=config,left=sample(lo,w),right=sample(hi,w),sum=terms=>terms.reduce((v,[n,k])=>v+norm(n,k,left,right),0);
    return 1-pDiv(sum(num),sum(den));
  }
  if(name==='VAR'){
    const left=sample(1014,1,'L'),right=sample(2287,1,'L'),a=s.interval('L',1021,2253);
    return a.w.reduce((v,w,i)=>v+(pLine(left,right,w)-a.r[i])**2,0);
  }
  if(name==='RPEAK1')return pPeak(s).w;
  if(name==='BDI1000VIS'){
    const a=s.interval('S',833,1023),peak=pPeak(s);return parameterIntegral(a.w.map(w=>w/1000),a.r.map(v=>1-pDiv(v,peak.r)));
  }
  if(name==='BDI1000IR'||name==='BDI2000'){
    const a=s.interval('L',name==='BDI1000IR'?1020:1660,name==='BDI1000IR'?1255:2390),lo=s.interval('L',1330,1875),hi=s.interval('L',2430,2600);
    const sorted=[...lo.r].sort((a,b)=>a-b),left={r:sorted[Math.floor(.75*sorted.length)],w:pMedian(lo.w)},sortedHi=[...hi.r].sort((a,b)=>a-b),right={r:sortedHi[Math.floor(sortedHi.length/2)],w:pMedian(hi.w)};
    return parameterIntegral(a.w.map(w=>w/1000),a.r.map((v,i)=>1-pDiv(v,pLine(left,right,a.w[i]))));
  }
  pFail('This CRISM recipe has not been implemented.');
}

function pOmega(name,s) {
  const entry=PARAMETER_DATA.frozen.parameters.find(p=>p.definition.Parameter===name);
  if(!entry)pFail('The frozen OMEGA recipe is unavailable.');
  if(!Array.isArray(entry.selection)){
    const a=s.exact(entry.selection.integrand_nm),short=s.exact(entry.selection.short_anchor_nm),long=s.exact(entry.selection.long_anchor_nm),sorted=[...short.vals].sort((a,b)=>a-b),sortedLong=[...long.vals].sort((a,b)=>a-b);
    const rank=.75*(sorted.length-1),j=Math.floor(rank);
    const left={r:name==='BDI1000IR'?sorted[Math.floor(.75*sorted.length)]:sorted[j]+(rank-j)*(sorted[Math.ceil(rank)]-sorted[j]),w:short.w};
    const right={r:name==='BDI1000IR'?sortedLong[Math.floor(sortedLong.length/2)]:long.r,w:long.w};
    const waves=entry.selection.integrand_nm.map(c=>c.wavelength_nm);
    return parameterIntegral(waves.map(w=>w/1000),a.vals.map((v,i)=>1-pDiv(v,pLine(left,right,waves[i]))),name==='BDI1000IR'?'cat':'trapezoid');
  }
  const bands=new Map();
  for(const k of entry.selection){const band=s.exact(k.kernel);band.w=k.center.wavelength_nm;bands.set(k.target_nm,band);}
  const R=n=>bands.get(n)?.r??pFail(`Frozen OMEGA band ${n} is missing.`);
  const C=(l,h,n)=>pLine(bands.get(l),bands.get(h),bands.get(n).w),N=(l,h,n)=>pDiv(R(n),C(l,h,n)),B=(l,c,h)=>1-N(l,h,c);
  const defs=PARAMETER_DATA.omega;
  if(defs.BD[name])return B(...defs.BD[name]);
  if(defs.SH[name]){const [l,c,h]=defs.SH[name];return 1-pDiv(C(l,h,c),R(c));}
  if(defs.MINIMUM[name])return Math.min(...defs.MINIMUM[name].map(v=>B(...v)));
  if(defs.RATIO[name]){const [a,b]=defs.RATIO[name];return pDiv(R(a),R(b));}
  if(/^R\d+$/.test(name))return R(+name.slice(1));
  if(name==='OLINDEX3')return [[1210,.1],[1250,.3],[1276,.2],[1330,.4]].reduce((sum,[n,w])=>sum+w*pDiv(C(1750,1862,n)-R(n),Math.abs(C(1750,1862,n))),0);
  if(name==='LCPINDEX2')return [[1690,.2],[1750,.2],[1810,.3],[1870,.3]].reduce((sum,[n,w])=>sum+w*(1-N(1560,2450,n)),0);
  if(name==='HCPINDEX2')return [[2120,.1],[2140,.1],[2230,.15],[2250,.3],[2430,.2],[2460,.15]].reduce((sum,[n,w])=>sum+w*(1-N(1690,2530,n)),0);
  if(name==='ISLOPE1')return 1000*pDiv(R(1815)-R(2530),bands.get(2530).w-bands.get(1815).w);
  if(name==='BD1900_2')return (B(1850,1930,2067)+B(1850,1985,2067))/2;
  if(name==='BD1900r2')return 1-pDiv(2*N(1815,2132,1928),N(1815,2132,1875)+N(1815,2132,2112));
  if(name==='D2200')return 1-pDiv(N(1815,2430,2210)+N(1815,2430,2230),2*N(1815,2430,2165));
  if(name==='D2300')return 1-pDiv([2290,2320,2330].reduce((v,n)=>v+N(1815,2530,n),0),[2120,2170,2210].reduce((v,n)=>v+N(1815,2530,n),0));
  if(name==='BD3000')return 1-pDiv(R(3000),R(2530)*pDiv(R(2530),R(2210)));
  pFail('This OMEGA recipe has not been implemented.');
}

function pAdditional(id,s) {
  const omega=id.startsWith('Ω'),name=id.replace(/^Ω/,''),det=omega?'C':'L';
  const sample=(n,w=1,stat='mean')=>s.sample(n,w,omega?'C':n<1015?'S':'L',stat,omega?.05:4);
  const composite=targets=>{const a=targets.map(t=>sample(t));return {r:pMean(a.map(c=>c.r)),w:pMean(a.map(c=>c.w))};};
  if(name==='ZCAM_R1R3_ratio'||name==='ZCAM_R3R6_ratio'){
    const a=sample(name==='ZCAM_R1R3_ratio'?801.04:912.09),b=sample(name==='ZCAM_R1R3_ratio'?912.09:1010.18);
    if(b.r<=0)pFail('The proxy ratio denominator must be positive.');return pDiv(a.r,b.r);
  }
  if(name==='BDa2200')return 1-pDiv(2*sample(2200).r,sample(2120).r+sample(2230).r);
  if(name==='BDa2300')return 1-pDiv(sample(2290).r+sample(2360).r,sample(2230).r+sample(2420).r);
  if(name==='HCP_Klidaras'){
    const windows={R1540:[1500,1580],R1720:[1690,1750],R1840:[1810,1870],R2135:[2100,2170],R2250:[2230,2270],R2470:[2440,2500]},bands={};
    for(const [key,[lo,hi]] of Object.entries(windows)){
      const ids=s.indices(det).filter(i=>s.data.x[i]*1000>=lo&&s.data.x[i]*1000<=hi);ids.forEach(i=>s.used.add(i));
      if(!ids.length)pFail(`HCP window ${lo}–${hi} nm is absent from the profile.`);
      const vals=ids.map(i=>s.data.y[i]).filter(v=>pFinite(v)&&v>0&&v<65534),enough=vals.length>=(omega?ids.length:Math.ceil(.6*ids.length));
      if(vals.length<ids.length)s.warnings.add('Partial HCP window support.');
      bands[key]={r:enough?pMedian(vals):null,w:pMean(ids.map(i=>s.data.x[i]*1000))};
      if(!enough&&(omega||key!=='R1720'))pFail(`Insufficient positive samples in HCP window ${lo}–${hi} nm.`);
    }
    if(bands.R1720.r==null)s.warnings.add('HCP uses the 1540 nm short-chord fallback.');
    const depths=['R1840','R2135','R2250'].map(key=>{
      const c=bands[key],c1=bands.R1720.r==null?-Infinity:pLine(bands.R1720,bands.R2470,c.w),c2=pLine(bands.R1540,bands.R2470,c.w);
      return 1-pDiv(c.r,Math.max(c1,c2));
    });
    return Math.min(depths[1],depths[2])-Math.max(depths[0],0);
  }
  if(name==='Ferrous_slope_Klidaras'){
    const explicit=targets=>{const a=targets.map(n=>sample(n));return {r:pMedian(a.map(b=>b.r)),w:pMedian(a.map(b=>b.w))};};
    const left=omega?explicit([1184.23,1198.60,1212.97]):sample(1200,7,'median'),right=omega?explicit([1785.97,1800.16,1814.33]):sample(1800,7,'median');
    return pDiv(right.r-left.r,right.w-left.w);
  }
  const left=omega?sample(2122.49):sample(2120,3),right=omega?composite([2232.44,2246.09]):sample(2240,3);
  if(name==='BD2165_Klidaras'||name==='BD2205_Klidaras'){
    const centre=sample(omega?(name==='BD2165_Klidaras'?2163.88:2205.08):(name==='BD2165_Klidaras'?2165:2205));
    return 1-pDiv(centre.r,pLine(left,right,centre.w));
  }
  if(name==='IBD_Left'||name==='IBD_Right'){
    const a=s.interval('L',left.w,right.w),depths=a.r.map((v,i)=>1-pDiv(v,pLine(left,right,a.w[i])));
    const peak=depths.reduce((best,v,i)=>v>depths[best]?i:best,0);
    return (name==='IBD_Left'?depths.slice(0,peak+1):depths.slice(peak)).reduce((sum,v)=>sum+v,0);
  }
  pFail('This additional recipe has not been implemented.');
}

function pEvaluate(source,definition,data) {
  const s=new ParameterSampler(data),meta={id:definition.id,units:definition.units,version:parameterRecipeVersion,profileVersion:data.profileVersion||INSTRUMENT_PROFILES[definition.instrument].version,quality:[],repairCount:0,maxRepairBracketNm:0};
  try{
    const name=definition.id,value=definition.row<=61?pCrism(name,s):definition.row<=112?pOmega(name.slice(1),s):pAdditional(name,s);
    if(!pFinite(value))pFail('The calculation produced a non-finite result.');
    const indices=[...s.used];
    const repaired=indices.filter(i=>data.repairs[i]>0);meta.repairCount=repaired.length;meta.maxRepairBracketNm=Math.max(0,...repaired.map(i=>data.repairs[i]));
    if(repaired.length)s.warnings.add(`OMEGA linear repair: ${repaired.length} required samples, maximum bracket ${meta.maxRepairBracketNm.toFixed(2)} nm.`);
    const lo=Math.min(...indices.map(i=>data.x[i])),hi=Math.max(...indices.map(i=>data.x[i]));
    const steps=[];for(let i=1;i<source.x.length;i++)if(source.x[i]>=lo&&source.x[i-1]<=hi&&pFinite(source.y[i])&&pFinite(source.y[i-1])&&source.segments?.[i]===source.segments?.[i-1]&&!source.breaks?.[i]&&source.x[i]>source.x[i-1])steps.push((source.x[i]-source.x[i-1])*1000);
    const targetSteps=[];
    for(const i of indices){const axis=s.indices(data.segments[i]),j=axis.indexOf(i);for(const k of [j-1,j+1])if(k>=0&&k<axis.length&&data.x[axis[k]]!==data.x[i])targetSteps.push(Math.abs(data.x[axis[k]]-data.x[i])*1000);}
    meta.sourceSamplingNm=steps.length?pMedian(steps):null;meta.targetSamplingNm=targetSteps.length?pMedian(targetSteps):null;
    if(meta.sourceSamplingNm&&meta.targetSamplingNm&&meta.sourceSamplingNm>1.5*meta.targetSamplingNm)s.warnings.add('Input sampling is coarser than the parameter channels; resampling cannot recover finer spectral detail.');
    const exact=indices.every(i=>source.x.some((x,j)=>Math.abs(x-data.x[i])<1e-10&&pFinite(source.y[j])&&(!source.segments||source.segments[j]===data.segments[i])));
    if(!exact)s.warnings.add('Calculated on instrument-resampled inputs.');
    if(data.blueKernel)s.warnings.add('Full five-channel R440 kernel includes calibration-verified 429.63 nm sampling from the original spectrum; displayed channels are unchanged.');
    if(definition.experimental)s.warnings.add('Experimental parameter; no mineral classification or detection threshold is applied.');
    if(definition.proxy)s.warnings.add('CRISM-channel proxy, not a Mastcam-Z filter convolution.');
    meta.quality=[...s.warnings];return {...meta,value,status:meta.quality.length?'warning':'ok',reason:''};
  }catch(error){return {...meta,value:null,status:'unavailable',reason:error.message};}
}

export function calculateParameters(source,selections) {
  if(!parameterSourceCache.has(source))parameterSourceCache.set(source,{data:new Map(),results:new Map()});
  const cache=parameterSourceCache.get(source);
  return selections.map(item=>{
    const d=PARAMETER_MAP.get(item.id);
    if(!d)return {id:item.id,value:null,status:'unavailable',reason:'This parameter is excluded or unavailable.',units:'',quality:[]};
    if(item.version!==parameterRecipeVersion)return {id:item.id,value:null,status:'unavailable',reason:'The saved recipe version differs. Select this parameter and Calculate to use the current recipe.',units:d.units,version:item.version,quality:[]};
    if(!cache.results.has(d.id)){
      try{
        const blue=pBlueParameters.has(d.id),samplingKey=d.instrument+(blue?'-blue':'');
        if(!cache.data.has(samplingKey))cache.data.set(samplingKey,pPrepare(source,d.instrument,blue));
        cache.results.set(d.id,pEvaluate(source,d,cache.data.get(samplingKey)));
      }catch(error){cache.results.set(d.id,{id:d.id,value:null,status:'unavailable',reason:error.message,units:d.units,version:parameterRecipeVersion,quality:[]});}
    }
    return cache.results.get(d.id);
  });
}
