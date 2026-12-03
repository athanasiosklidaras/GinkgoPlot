import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url);
const {chromium}=require(process.argv[2]||'playwright');
const browser=await chromium.launch({headless:true,channel:'msedge'});
const context=await browser.newContext({viewport:{width:1600,height:1100},acceptDownloads:true});
await context.addInitScript(()=>{
 window.__parameterPaint=[];
 const fillText=CanvasRenderingContext2D.prototype.fillText;
 CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...rest){
  if(this.canvas.id==='plot'){
   const m=this.getTransform(),ratio=this.canvas.width/this.canvas.getBoundingClientRect().width;
   window.__parameterPaint.push({text,x:(m.a*x+m.c*y+m.e)/ratio,y:(m.b*x+m.d*y+m.f)/ratio,color:this.fillStyle});
  }
  return fillText.call(this,text,x,y,...rest);
 };
});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const output=path.resolve('tools/parameters/test-output');fs.mkdirSync(output,{recursive:true});
async function download(format){
 await page.locator('#export-button').click();const promise=page.waitForEvent('download');
 await page.locator(`[data-export="${format}"]`).click();const d=await promise,stream=await d.createReadStream(),chunks=[];
 for await(const chunk of stream)chunks.push(chunk);return Buffer.concat(chunks);
}
const project=async()=>JSON.parse((await download('project')).toString());
async function openParameters(){await page.locator('#tab-parameters').click();await page.locator('#parameter-controls').evaluate(el=>el.open=true);}
async function choose(ids){
 await openParameters();
 for(const id of ids){await page.locator('#parameter-search').fill(id);await page.locator(`[data-parameter-id="${id}"]`).check();}
}
async function calculate(){await page.locator('#parameter-calculate').click();await page.waitForFunction(()=>document.getElementById('parameter-report').textContent.includes('calculated'));await page.waitForTimeout(200);}
try{
 await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
 await page.waitForFunction(()=>document.getElementById('plot-summary').textContent.includes('visible'));
 await page.locator('#presets').selectOption('hydrated-sulfates');
 await page.waitForFunction(()=>document.querySelectorAll('#spectrum-rows .stack').length>0);
 assert.deepEqual(await page.locator('#inspector-tabs [role="tab"]').allTextContents(),['Figure','Spectra','Markers','Calculate parameters']);
 assert.equal(await page.locator('#pane-spectra #parameter-controls').count(),0);
 assert.equal(await page.locator('#pane-parameters #parameter-controls').count(),1);
 assert.equal(await page.locator('#pane-parameters .parameter-help > summary').textContent(),'Parameter details');
 await page.locator('#tab-bands').click();assert(await page.locator('#pane-bands').isVisible());
 await page.locator('#tab-bands').press('Home');assert.equal(await page.locator('#tab-plot').getAttribute('aria-selected'),'true');
 await page.locator('#tab-plot').press('End');assert.equal(await page.locator('#tab-parameters').getAttribute('aria-selected'),'true');
 await page.locator('#tab-parameters').press('ArrowRight');assert.equal(await page.locator('#tab-plot').getAttribute('aria-selected'),'true');
 await page.locator('#new-plot').click();
 const csv='Wavelength,Reflectance\n'+Array.from({length:981},(_,i)=>{const x=300+i*5;return `${x},${.4-.06*Math.exp(-(((x-1000)/150)**2))-.04*Math.exp(-(((x-2200)/80)**2))}`;}).join('\n');
 await page.locator('#spectrum-files').setInputFiles({name:'Parameter test.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.waitForFunction(()=>!document.getElementById('add-spectrum').disabled);await page.locator('#add-spectrum').click();
 await openParameters();
 assert.equal(await page.locator('[data-parameter-id]').count(),125);
 assert.equal(await page.locator('[data-parameter-id="mHCP_Klidaras"]').count(),0);
 assert.equal(await page.locator('[data-parameter-id="BD1047_Thollot2012"]').count(),0);
 await choose(['OLINDEX3','ΩBDI2000','R3920']);await calculate();
 let packed=await project();assert.equal(packed.version,3);assert.equal(packed.project.spectra[0].parameters.length,3);assert(!packed.project.spectra[0].convolution);
 await page.locator('#parameter-results > summary').click();
 assert.match(await page.locator('[data-result-id="R3920"]').textContent(),/N\/A/);
 assert.match(await page.locator('[data-result-id="R3920"]').textContent(),/channel.*3920/i);
 const firstCSV=(await download('parameters')).toString();
 assert.match(firstCSV,/recipe_version,profile_version,quality/);assert.match(firstCSV,/R3920,CRISM,,reflectance,unavailable/);
 assert(await page.evaluate(()=>window.__parameterPaint.some(p=>p.text==='OLINDEX3')));
 assert(await page.evaluate(()=>window.__parameterPaint.some(p=>p.text==='ΩBDI2000')));
 // Plot processing, crop, offsets, and displayed convolution cannot alter results.
 await page.locator('#tab-plot').click();
 await page.locator('[data-setting="continuum"]').check();
 await page.locator('[data-setting="normalization"]').selectOption('minmax');
 await page.locator('[data-setting="xMin"]').fill('1.3');await page.locator('[data-setting="xMin"]').dispatchEvent('change');
 await page.locator('[data-setting="xMax"]').fill('2.4');await page.locator('[data-setting="xMax"]').dispatchEvent('change');
 assert.equal((await download('parameters')).toString(),firstCSV);
 await page.locator('#tab-spectra').click();
 await page.locator('#convolve-spectrum').selectOption(packed.project.spectra[0].key);
 await page.locator('#convolve-camera').selectOption('R');await page.locator('#convolve-bayer').uncheck();
 await page.locator('#convolve-apply').click();await page.waitForFunction(()=>document.querySelector('.convolution-badge'));
 const derivedCSV=(await download('parameters')).toString();
 const values=text=>text.trim().split(/\r?\n/).slice(1).map(line=>line.split(',').slice(3,11));
 assert.deepEqual(values(derivedCSV),values(firstCSV));
 await page.locator('#tab-plot').click();
 await page.locator('[data-setting="xMin"]').fill('0.4');await page.locator('[data-setting="xMin"]').dispatchEvent('change');
 await page.locator('[data-setting="xMax"]').fill('2.6');await page.locator('[data-setting="xMax"]').dispatchEvent('change');
 await page.locator('#tab-spectra').click();
 // Precise label adjustment, auto placement reset, persistence and undo.
 await openParameters();
 await page.locator('#parameter-controls').evaluate(el=>el.open=true);await page.locator('#parameter-results').evaluate(el=>el.open=true);
 await page.locator('[data-result-id="OLINDEX3"] [data-parameter-y]').fill('-0.07');await page.locator('[data-result-id="OLINDEX3"] [data-parameter-y]').dispatchEvent('change');
 packed=await project();assert.equal(packed.project.spectra[0].parameters.find(p=>p.id==='OLINDEX3').yOffset,-.07);
 await page.locator('#parameter-precision').fill('5');await page.locator('#parameter-precision').dispatchEvent('change');
 const png=await download('png');assert.equal(png.subarray(1,4).toString(),'PNG');
 const portable=await project();
 await page.screenshot({path:path.join(output,'parameters-desktop.png'),fullPage:true});
 await page.reload();await page.waitForFunction(()=>document.getElementById('parameter-active-count').textContent.includes('3 active'));
 let restored=await project();assert.equal(restored.project.settings.parameterPrecision,5);assert.equal(restored.project.spectra[0].parameters.length,3);
 await page.locator('#new-plot').click();
 await page.locator('#project-file').setInputFiles({name:'parameters.ginkgo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(portable))});
 await page.waitForFunction(()=>document.getElementById('parameter-active-count').textContent.includes('3 active'));
 restored=await project();assert.deepEqual(restored.project.spectra[0].parameters,portable.project.spectra[0].parameters);
 // Reopen without hiding diagnostics, remove individually, undo, clear, undo.
 await openParameters();
 await page.locator('#parameter-controls').evaluate(el=>el.open=true);await page.locator('#parameter-results').evaluate(el=>el.open=true);
 await page.locator('[data-result-id="R3920"] [data-remove-parameter]').click();assert.equal((await project()).project.spectra[0].parameters.length,2);
 await page.locator('#undo').click();assert.equal((await project()).project.spectra[0].parameters.length,3);
 // Drag a result in the right margin, nudge, reset, delete and undo it.
 await page.waitForTimeout(150);
 const text=await page.locator('[data-result-id="OLINDEX3"] output').innerText();
 const mark=await page.evaluate(text=>window.__parameterPaint.filter(p=>p.text===text).at(-1),text);
 assert(mark,'Result value was painted in its right-side column');
 const rect=await page.locator('#plot').boundingBox();
 await page.mouse.move(rect.x+mark.x+9,rect.y+mark.y-4);await page.mouse.down();await page.mouse.move(rect.x+mark.x+9,rect.y+mark.y+15,{steps:5});await page.mouse.up();
 let moved=await project();assert(moved.project.spectra[0].parameters.find(p=>p.id==='OLINDEX3').yOffset<-.07);
 await page.locator('#plot').press('ArrowDown');
 await page.locator('#reset-plot-item').click();assert.equal((await project()).project.spectra[0].parameters.find(p=>p.id==='OLINDEX3').yOffset,0);
 await page.locator('#delete-plot-item').click();assert.equal((await project()).project.spectra[0].parameters.length,2);await page.locator('#undo').click();
 // Parameters survive user presets and share figure space with an outside legend.
 await page.locator('#save-preset').click();await page.locator('#preset-name').fill('Parameter feature test');await page.locator('#confirm-preset').click();
 await page.waitForFunction(()=>document.querySelector('#presets option:checked')?.textContent==='Parameter feature test');
 const presetId=await page.locator('#presets').inputValue();await page.locator('#new-plot').click();await page.locator('#presets').selectOption(presetId);
 await page.waitForFunction(()=>document.getElementById('parameter-active-count').textContent.includes('3 active'));
 assert.equal((await project()).project.spectra[0].parameters.length,3);
 await page.locator('#tab-plot').click();await page.locator('[data-setting="legend"]').check();await page.locator('[data-setting="legendPlacement"]').selectOption('outside');
 assert.equal((await download('png')).subarray(1,4).toString(),'PNG');await page.screenshot({path:path.join(output,'parameters-with-legend.png'),fullPage:true});
 await page.locator('[data-setting="legend"]').uncheck();await page.locator('#tab-spectra').click();
 // Batch scope affects only visible rows; selected scope affects just one row.
 await openParameters();
 await page.locator('#parameter-controls').evaluate(el=>el.open=true);await page.locator('#parameter-clear').click();
 await page.locator('#add-spectrum').click();await page.locator('#add-spectrum').click();
 const third=page.locator('#spectrum-rows .stack').nth(2);await third.locator('summary').first().click();await third.locator('[data-row-field="visible"]').uncheck();
 await choose(['ΩR770']);await page.locator('#parameter-scope').selectOption('all');await calculate();
 const batch=await project();assert.deepEqual(batch.project.spectra.map(r=>r.parameters?.length||0),[1,1,0]);
 const secondKey=batch.project.spectra[1].key;
 await page.locator('#parameter-scope').selectOption('selected');await page.locator('#parameter-spectrum').selectOption(secondKey);await choose(['R770']);await calculate();
 const selectedOnly=await project();assert.deepEqual(selectedOnly.project.spectra.map(r=>r.parameters?.length||0),[1,2,0]);
 // A readable clean plot for visual review of aligned columns and trace colours.
 await page.locator('#tab-plot').click();await page.locator('[data-setting="continuum"]').uncheck();await page.locator('[data-setting="normalization"]').selectOption('none');await page.locator('#tab-spectra').click();
 await page.screenshot({path:path.join(output,'parameters-batch.png'),fullPage:true});
 await openParameters();
 await page.locator('#parameter-clear').click();assert.equal((await project()).project.spectra[0].parameters.length,0);
 await page.locator('#undo').click();assert.deepEqual((await project()).project.spectra.map(r=>r.parameters?.length||0),[1,2,0]);
 await page.setViewportSize({width:760,height:1000});await page.screenshot({path:path.join(output,'parameters-narrow.png'),fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 // The original continuous organism spectra support all three full blue kernels.
 await page.setViewportSize({width:1600,height:1100});await page.locator('#new-plot').click();
 for(const name of ['thanos_face','thanos_arm']){
  const buffer=fs.readFileSync(new URL('../../spectra/organism spectra/Thanos Klidaras/'+name+'.csv',import.meta.url));
  await page.locator('#spectrum-files').setInputFiles({name:name+'.csv',mimeType:'text/csv',buffer});
  await page.waitForFunction(name=>document.getElementById('preview-info').textContent.includes(name),name);
  await page.locator('#add-spectrum').click();
 }
 await openParameters();await page.locator('#parameter-filter').selectOption('all');
 await choose(['RBR','BD530_2','R440']);await page.locator('#parameter-scope').selectOption('all');await calculate();
 assert.match(await page.locator('#parameter-report').textContent(),/6 values calculated; 0 unavailable/);
 const blueCSV=(await download('parameters')).toString();assert.match(blueCSV,/crism-parameter-blue/);assert.doesNotMatch(blueCSV,/,unavailable,/);
 await page.locator('#parameter-results').evaluate(el=>el.open=true);
 assert.equal(await page.locator('[data-result-id="R440"]').count(),2);
 await page.locator('#parameter-search').fill('R440');assert.doesNotMatch(await page.locator('#parameter-list').textContent(),/Required channels absent/);
 await page.screenshot({path:path.join(output,'thanos-blue-parameters.png'),fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS browser: actual Thanos blue-kernel results/CSV, catalogue/search, selected/batch/hidden scope, guarded N/A, source independence, labels, CSV/PNG, persistence, presets, legend, undo and narrow layout.');
}catch(error){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});console.error('Browser errors:',errors);throw error;}
finally{await browser.close();}
