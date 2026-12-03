import { INSTRUMENT_PROFILES } from './instruments.mjs';
import { spectralBreaks } from './spectra.mjs';

const convolutionCache = new WeakMap();

// Recover channel identity in imports saved by older versions, which retained
// wavelengths but discarded detector metadata. Only use exact known grids.
export function restoreInstrumentSampling(source, hint = '') {
  if(source.segments)return source;
  const fallback=()=>{
    const restored={...source,segments:source.x.map(()=>'spectrum')};
    return {...restored,breaks:spectralBreaks(restored)};
  };
  const instrument=String(source.metadata?.Instrument||hint).match(/^(CRISM|OMEGA)\b/i)?.[1]?.toLowerCase();
  const profile=INSTRUMENT_PROFILES[instrument];
  if(!profile)return fallback();
  const detectorByWave=new Map(profile.channels.map(c=>[c.center.toFixed(8),c.detector]));
  const segments=source.x.map(x=>detectorByWave.get(x.toFixed(8)));
  if(segments.some(v=>!v))return fallback();
  const restored={...source,segments,metadata:{...source.metadata,Instrument:profile.instrument}};
  return {...restored,breaks:spectralBreaks(restored)};
}

export function cleanConvolution(value) {
  if (value == null) return null;
  const profile = INSTRUMENT_PROFILES[value.profileId];
  if (!profile || (value.version !== profile.version && !profile.previousVersions?.includes(value.version))) throw new Error('This convolution profile/version is unavailable. Open the project with the app version used to create it.');
  if (!['both','L','R'].includes(value.camera) || typeof value.includeBayer !== 'boolean') throw new Error('Invalid convolution channel selection.');
  return { profileId:profile.id, version:profile.version, camera:value.camera, includeBayer:value.includeBayer,
    sourceLabel:typeof value.sourceLabel === 'string' ? value.sourceLabel.slice(0,300) : '' };
}

export function convolutionChannels(config) {
  const profile=INSTRUMENT_PROFILES[config.profileId];
  return profile.channels.filter(c=>(config.camera==='both'||c.camera==='both'||c.camera===config.camera) && (config.includeBayer||!c.bayer));
}

function sourceRuns(data) {
  const groups = new Map(), breaks=spectralBreaks(data);
  data.x.forEach((x,i)=>{
    const detector=data.segments?.[i]||'spectrum';
    if(!groups.has(detector)) groups.set(detector,[]);
    groups.get(detector).push(i);
  });
  return [...groups].map(([detector,indices])=>({detector,indices,breaks}));
}

function sampleRun(data,run,wavelength) {
  const ids=run.indices;
  let lo=0,hi=ids.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(data.x[ids[mid]]<wavelength)lo=mid+1;else hi=mid;}
  const right=ids[lo];
  if(right!=null && Math.abs(data.x[right]-wavelength)<1e-12 && Number.isFinite(data.y[right])) return {value:data.y[right],step:0};
  if(!lo||lo===ids.length) return null;
  const left=ids[lo-1];
  if(run.breaks[right]||!Number.isFinite(data.y[left])||!Number.isFinite(data.y[right]))return null;
  const step=data.x[right]-data.x[left];
  if(step<=0)return null;
  return {value:data.y[left]+(wavelength-data.x[left])/step*(data.y[right]-data.y[left]),step};
}

// Bridge internal gaps for Mastcam-Z only, without extending source bounds.
// Average exact duplicate wavelengths to keep interpolation well-defined.
function continuousMastcamSource(source) {
  const pairs=source.x.map((x,i)=>[x,source.y[i]]).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)).sort((a,b)=>a[0]-b[0]);
  const x=[],y=[],counts=[];
  for(const [wave,value] of pairs) {
    const last=x.length-1;
    if(last>=0&&wave===x[last]) {const n=counts[last]+1;y[last]+=(value-y[last])/n;counts[last]=n;}
    else {x.push(wave);y.push(value);counts.push(1);}
  }
  if(x.length<2)throw new Error('Mastcam-Z convolution needs finite samples at two or more distinct wavelengths.');
  return {data:{x,y},runs:[{detector:'continuous',indices:x.map((_,i)=>i),breaks:x.map(()=>false)}]};
}

// Main-band eligibility uses the outer half-maximum crossings, not weak tails.
export function mastcamBandpass(channel) {
  const x=channel.x,y=channel.response,half=Math.max(...y)/2;
  const first=y.findIndex(value=>value>=half);
  let last=y.length-1;
  while(last>first&&y[last]<half)last--;
  const crossing=(a,b)=>x[a]+(half-y[a])/(y[b]-y[a])*(x[b]-x[a]);
  return {min:first>0?crossing(first-1,first):x[0],max:last<x.length-1?crossing(last,last+1):x[last]};
}

function sourceSample(data,runs,wavelength,detector,matchDetector) {
  const eligible=matchDetector?runs.filter(r=>r.detector===detector):runs;
  const samples=eligible.map(run=>sampleRun(data,run,wavelength)).filter(Boolean);
  // Overlapping source detectors must never be averaged or interleaved silently.
  return samples.length===1?samples[0]:null;
}

// Parameter-only channel requests use the same source coverage, detector and
// gap rules as normal resampling, independently of the selected plotting grid.
export function resampleParameterChannels(source,channels,instrument) {
  const runs=sourceRuns(source);
  const sameInstrument=String(source.metadata?.Instrument||'').toUpperCase()===instrument.toUpperCase()
    && runs.some(run=>channels.some(channel=>channel.detector===run.detector));
  const samples=channels.map(c=>sourceSample(source,runs,c.center,c.detector,sameInstrument));
  const result={x:channels.map(c=>c.center),y:samples.map(s=>s?.value??null),segments:channels.map(c=>c.detector),channels:channels.map(c=>c.id),
    coverage:samples.map(s=>s?1:0),quality:samples.map(s=>s?'ok':'insufficient-coverage'),metadata:{Instrument:instrument}};
  return {...result,breaks:spectralBreaks(result)};
}

function responseAt(channel,wavelength) {
  const x=channel.x,y=channel.response;
  if(wavelength<x[0]||wavelength>x[x.length-1])return 0;
  let lo=0,hi=x.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(x[mid]<wavelength)lo=mid+1;else hi=mid;}
  if(!lo)return y[0];
  const fraction=(wavelength-x[lo-1])/(x[lo]-x[lo-1]);
  return y[lo-1]+fraction*(y[lo]-y[lo-1]);
}

function booleWeights(length,step) {
  const weights=Array(length).fill(0);
  for(let i=0;i<length-1;i+=4) [7,32,12,32,7].forEach((w,j)=>{weights[i+j]+=2*step*w/45;});
  return weights;
}

function integrateChannel(data,runs,channel,legacy) {
  let total=0,covered=0,numerator=0,maxStep=0;
  const peak=Math.max(...channel.response), half=channel.x.filter((x,i)=>channel.response[i]>=peak/2);
  const width=half[half.length-1]-half[0];
  if(legacy) {
    const weights=booleWeights(channel.x.length,channel.x[1]-channel.x[0]);
    channel.x.forEach((x,i)=>{
      const weight=weights[i]*channel.response[i];
      const sample=sourceSample(data,runs,x,channel.detector,false);
      total+=weight;
      if(sample){covered+=weight;numerator+=weight*sample.value;if(channel.response[i]>=peak*.01) maxStep=Math.max(maxStep,sample.step);}
    });
  } else {
    const min=channel.x[0],max=channel.x[channel.x.length-1];
    const knots=[...new Set([...channel.x,...data.x.filter(x=>x>min&&x<max)])].sort((a,b)=>a-b);
    for(let i=1;i<knots.length;i++) {
      const a=knots[i-1],b=knots[i],h=b-a,ra=responseAt(channel,a),rb=responseAt(channel,b),area=h*(ra+rb)/2;
      total+=area;
      const mid=sourceSample(data,runs,(a+b)/2,channel.detector,false);
      if(!mid)continue;
      const sa=sourceSample(data,runs,a,channel.detector,false),sb=sourceSample(data,runs,b,channel.detector,false);
      if(!sa||!sb)continue;
      covered+=area;
      // Exact integral of the product of two linear functions on this interval.
      numerator+=h*(2*ra*sa.value+ra*sb.value+rb*sa.value+2*rb*sb.value)/6;
      if(Math.max(ra,rb)>=peak*.01)maxStep=Math.max(maxStep,mid.step);
    }
  }
  const coverage=total>0?Math.max(0,Math.min(1,covered/total)):0;
  return {value:covered>0?numerator/covered:null,coverage,coarse:maxStep>width/2};
}

export function convolveSpectrum(source, options) {
  const config=cleanConvolution(options),profile=INSTRUMENT_PROFILES[config.profileId];
  const cacheKey=JSON.stringify([config.profileId,config.version,config.camera,config.includeBayer]);
  if(!convolutionCache.has(source))convolutionCache.set(source,new Map());
  const cache=convolutionCache.get(source);
  if(cache.has(cacheKey))return cache.get(cacheKey);
  const channels=convolutionChannels(config),runs=sourceRuns(source);
  const mastcam=profile.instrument==='Mastcam-Z'?continuousMastcamSource(source):null;
  const sameInstrument=String(source.metadata?.Instrument||'').toUpperCase()===profile.instrument.toUpperCase()
    && runs.some(run=>profile.channels.some(channel=>channel.detector===run.detector));
  const result={x:[],y:[],segments:[],channels:[],coverage:[],quality:[],notices:[],metadata:{Instrument:profile.instrument},profileId:profile.id};
  let coarse=0,unsupported=0,interpolated=0,truncated=0;
  for(const channel of channels) {
    const sample=profile.method==='resample'
      ? sourceSample(source,runs,channel.center,channel.detector,sameInstrument)
      : null;
    const band=mastcam?mastcamBandpass(channel):null;
    const eligible=!mastcam||(band.min>=mastcam.data.x[0]-1e-12&&band.max<=mastcam.data.x[mastcam.data.x.length-1]+1e-12);
    const bounded=mastcam&&eligible?integrateChannel(mastcam.data,mastcam.runs,channel,false):null;
    const calculated=mastcam?(eligible?(profile.integration==='boole-5nm'?integrateChannel(mastcam.data,mastcam.runs,channel,true):bounded):{value:null,coverage:0,coarse:false})
      :{value:sample?sample.value:null,coverage:sample?1:0,coarse:false};
    // Original segmented coverage is diagnostic; only main-band bounds reject.
    const coverage=mastcam?integrateChannel(source,runs,channel,false).coverage:calculated.coverage;
    const gapFilled=bounded&&bounded.coverage>coverage+1e-10;
    const tailsTruncated=bounded&&bounded.coverage<1-1e-10;
    if(gapFilled)interpolated++;
    if(tailsTruncated)truncated++;
    if(calculated.value==null)unsupported++;
    if(calculated.coarse)coarse++;
    result.x.push(channel.center);result.y.push(calculated.value);result.segments.push(channel.detector);
    result.channels.push(channel.id);result.coverage.push(coverage);
    result.quality.push(calculated.value==null?(mastcam?'outside-source-range':'insufficient-coverage'):[gapFilled?'gap-interpolated':'',tailsTruncated?'truncated-response':'',calculated.coarse?'coarse-source':''].filter(Boolean).join(';')||'ok');
  }
  result.breaks=spectralBreaks(result);
  if(unsupported)result.notices.push(mastcam
    ? `${unsupported}/${channels.length} Mastcam-Z filters unavailable: their full main bandpasses (FWHM) are not inside the source range (${(mastcam.data.x[0]*1000).toFixed(1)}–${(mastcam.data.x[mastcam.data.x.length-1]*1000).toFixed(1)} nm). No extrapolation was used.`
    : `${unsupported}/${channels.length} channels unavailable: insufficient wavelength coverage, a gap, or overlapping source detectors. No extrapolation was used.`);
  if(interpolated)result.notices.push(`${interpolated}/${channels.length} Mastcam-Z filters use linear interpolation across internal missing samples or detector gaps.`);
  if(truncated)result.notices.push(`${truncated}/${channels.length} filters omit response tails outside the source range and renormalize the supported response. Original-data coverage is retained in CSV exports.`);
  if(coarse)result.notices.push(`${coarse} channels use source sampling coarser than half the filter width; fine spectral detail cannot be recovered.`);
  if(profile.method==='resample')result.notices.push('Channel resampling only; this does not simulate the instrument spectral response or recover finer spectral resolution.');
  cache.set(cacheKey,result);
  return result;
}
