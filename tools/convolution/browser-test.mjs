// node browser-test.mjs [absolute path to the bundled playwright package]
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { INSTRUMENT_PROFILES } from '../../lib/instruments.mjs';
import { mastcamBandpass } from '../../lib/convolution.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.argv[2]||'playwright');
const browser=await chromium.launch({headless:true,channel:'msedge'});
const context=await browser.newContext({viewport:{width:1500,height:1100},acceptDownloads:true});
await context.addInitScript(()=>{
  window.__plotArcs=0;
  window.__plotStrokes=[];
  window.__plotLines=[];
  const arc=CanvasRenderingContext2D.prototype.arc,stroke=CanvasRenderingContext2D.prototype.stroke,lineTo=CanvasRenderingContext2D.prototype.lineTo;
  CanvasRenderingContext2D.prototype.arc=function(...args){if(this.canvas.id==='plot')window.__plotArcs++;return arc.apply(this,args);};
  CanvasRenderingContext2D.prototype.stroke=function(...args){if(this.canvas.id==='plot')window.__plotStrokes.push({dash:this.getLineDash(),color:this.strokeStyle});return stroke.apply(this,args);};
  CanvasRenderingContext2D.prototype.lineTo=function(...args){if(this.canvas.id==='plot')window.__plotLines.push({dash:this.getLineDash(),color:this.strokeStyle});return lineTo.apply(this,args);};
});
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const output=path.resolve('tools/convolution/test-output');fs.mkdirSync(output,{recursive:true});
async function download(format) {
  await page.locator('#export-button').click();
  const wait=page.waitForEvent('download');
  await page.locator(`[data-export="${format}"]`).click();
  const d=await wait, stream=await d.createReadStream(),chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks);
}
async function apply() {
  await page.locator('#convolve-apply').click();
  await page.waitForFunction(()=>!document.getElementById('convolve-apply').disabled);
}
function csvRow(line) {
  const cells=[];let cell='',quoted=false;
  for(let i=0;i<line.length;i++) {
    if(line[i]==='"') {if(quoted&&line[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(line[i]===','&&!quoted){cells.push(cell);cell='';}else cell+=line[i];
  }
  cells.push(cell);return cells;
}
try {
  await page.goto(pathToFileURL(path.resolve('GinkgoPlot.html')).href);
  await page.waitForFunction(()=>document.getElementById('plot-summary').textContent.includes('visible'));
  await page.locator('#presets').selectOption('hydrated-sulfates');
  await page.waitForFunction(()=>document.querySelectorAll('#spectrum-rows .stack').length>0);
  assert.equal(await page.locator('#pane-spectra > .convolution-controls').count(),1);
  assert.equal(await page.locator('.studio .convolution-controls').count(),0);
  assert.equal(await page.locator('#pane-spectra').evaluate(el=>el.firstElementChild.id),'smoothing-controls');
  assert.equal(await page.getByLabel('Replace prior spectrum',{exact:true}).isChecked(),true);
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  const csv='Wavelength,Response\n'+Array.from({length:981},(_,i)=>`${300+i*5},${.2+.01*Math.sin(i/20)}`).join('\n');
  await page.locator('#spectrum-files').setInputFiles({name:'Convolution test.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await page.waitForFunction(()=>!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  const sourceKey=await page.locator('#spectrum-rows .stack').getAttribute('data-key');
  const original=JSON.parse((await download('project')).toString()).project.spectra[0];
  await page.locator('#convolve-spectrum').selectOption(sourceKey);
  await page.locator('#convolve-camera').selectOption('L');
  await page.locator('#convolve-bayer').uncheck();
  await apply();
  // The new default replaces the existing row and uses an editable dashed line.
  assert.equal(await page.locator('#spectrum-rows .stack').count(),1);
  const replaced=JSON.parse((await download('project')).toString()).project.spectra[0];
  assert.equal(replaced.key,original.key);
  assert.equal(replaced.color,original.color);assert.equal(replaced.style,'--');
  assert.equal(replaced.label,original.label+' [ZCAM-convolved]');
  await page.locator('[data-row-field="style"]').selectOption('-.');
  const edited=JSON.parse((await download('project')).toString()).project.spectra[0];
  assert.equal(edited.style,'-.');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>window.__plotArcs),0);
  assert.equal(await page.evaluate(color=>window.__plotStrokes.some(s=>s.color.toLowerCase()===color.toLowerCase()&&s.dash.length===4),original.color),true);
  await page.locator('#undo').click(); // Line style edit.
  await page.locator('#undo').click(); // Replacement.
  assert.equal(await page.locator('.convolution-badge').count(),0);
  await page.locator('#convolve-replace').uncheck();
  await apply();
  assert.equal(await page.locator('#spectrum-rows .stack').count(),2);
  assert.match(await page.locator('#convolve-report').innerText(),/1 convolved/);
  await page.locator('#undo').click();assert.equal(await page.locator('#spectrum-rows .stack').count(),1);
  await page.locator('#redo').click();assert.equal(await page.locator('#spectrum-rows .stack').count(),2);
  await page.locator('#convolve-instrument').selectOption('mastcamz-rice');
  await page.locator('#convolve-camera').selectOption('both');
  await page.locator('#convolve-bayer').check();await apply();
  assert.equal(await page.locator('#spectrum-rows .stack').count(),3);
  assert.match(await page.locator('#convolve-about').textContent(),/Melissa Rice/);
  const packed=JSON.parse((await download('project')).toString());
  assert.equal(packed.version,3);assert.equal(packed.project.spectra[1].convolution.profileId,'mastcamz-measured');
  assert.equal(packed.project.spectra[2].convolution.profileId,'mastcamz-rice');
  for(const row of packed.project.spectra.slice(1)) {
    assert.equal(row.label,original.label+' [ZCAM-convolved]');
    assert.equal(row.style,'--');assert.equal(row.color,original.color);
  }
  assert.equal(packed.imports.length,1);
  await page.locator('#convolve-instrument').selectOption('crism');
  await page.locator('#convolve-scope').selectOption('all');await page.locator('#convolve-replace').check();await apply();
  assert.match(await page.locator('#convolve-report').innerText(),/3 resampled/);
  assert.equal(await page.locator('#spectrum-rows .stack').count(),3);
  const crismPacked=JSON.parse((await download('project')).toString());
  assert(crismPacked.project.spectra.every(row=>row.label===original.label+' [CRISM-convolved]'&&row.style==='--'));
  await page.locator('#undo').click();
  assert.match(await page.locator('.convolution-badge').nth(0).textContent(),/Measured/);
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  const previousPacked=JSON.parse(JSON.stringify(packed));
  previousPacked.project.spectra.forEach(row=>{if(row.convolution)row.convolution.version=row.convolution.version.replace('rice-v2-3','rice-v2-1').replace('hayes-2021-v1-3','hayes-2021-v1-2');});
  await page.locator('#project-file').setInputFiles({name:'roundtrip.ginkgo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(previousPacked))});
  await page.waitForFunction(()=>document.querySelectorAll('#spectrum-rows .stack').length===3);
  assert.equal(await page.locator('.convolution-badge').count(),2);
  await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.convolution-badge').length===2);
  const csvExport=(await download('csv')).toString();
  assert.match(csvExport,/response_coverage,quality,unscaled_reflectance,method_credit/);
  assert.match(csvExport,/Melissa Rice/);assert.match(csvExport,/hayes-2021-v1-3/);
  const png=await download('png');assert.equal(png.subarray(1,4).toString(),'PNG');
  await page.screenshot({path:path.join(output,'convolution-desktop.png'),fullPage:true});
  // Restore is a trace operation and remains undoable.
  await page.locator('#spectrum-rows .stack').nth(2).locator('summary').first().click();
  await page.locator('[data-row-action="restore-source"]').last().click();
  assert.equal(await page.locator('.convolution-badge').count(),1);
  await page.locator('#undo').click();assert.equal(await page.locator('.convolution-badge').count(),2);
  await page.setViewportSize({width:760,height:1000});
  await page.screenshot({path:path.join(output,'convolution-narrow.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // Exercise the actual OMEGA reference, including its C/L detector overlap.
  await page.setViewportSize({width:1500,height:1100});
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  await page.locator('#spectrum-files').setInputFiles({name:path.basename('spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/OMEGA-Py-Klidaras/OMEGA Alluvial fans (mean, n=795 px).csv'),mimeType:'text/csv',buffer:fs.readFileSync(path.resolve('spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/OMEGA-Py-Klidaras/OMEGA Alluvial fans (mean, n=795 px).csv'))});
  await page.waitForFunction(()=>document.getElementById('preview-info').textContent.includes('OMEGA Alluvial fans')&&!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  const omegaKey=await page.locator('#spectrum-rows .stack').getAttribute('data-key');
  await page.locator('#convolve-scope').selectOption('selected');
  await page.locator('#convolve-spectrum').selectOption(omegaKey);
  await page.locator('#convolve-replace').uncheck();
  await page.locator('#convolve-instrument').selectOption('omega');await apply();
  assert.equal(await page.locator('#spectrum-rows .stack').count(),2);
  await page.locator('#fit-range').click();
  await page.waitForFunction(()=>document.getElementById('plot-summary').textContent.includes('5.08898'));
  const omegaCsv=(await download('csv')).toString();
  assert.match(omegaCsv,/,V-/);assert.match(omegaCsv,/,C-/);assert.match(omegaCsv,/,L-/);
  assert.match(omegaCsv,/,resample,omega,/);
  await page.screenshot({path:path.join(output,'omega-detectors.png'),fullPage:true});
  // Hidden traces must not participate in All visible spectra.
  const second=page.locator('#spectrum-rows .stack').nth(1);
  await second.locator('[data-row-field="visible"]').uncheck();
  await page.locator('#convolve-scope').selectOption('all');
  await page.locator('#convolve-instrument').selectOption('mastcamz-measured');await apply();
  assert.match(await page.locator('#convolve-report').innerText(),/1 convolved/);
  assert.equal(await page.locator('#spectrum-rows .stack').count(),3);
  const omegaPacked=JSON.parse((await download('project')).toString());
  assert.match(omegaPacked.project.spectra[1].label,/ \[OMEGA-convolved\]$/);
  assert.deepEqual([...new Set(omegaPacked.imports[0].data.segments)],['V','C','L']);
  assert(omegaPacked.imports[0].data.y.some(v=>v<0));
  // Both Mastcam-Z methods must calculate and export all six right filters,
  // including R6 in the real CRISM detector gap, regardless of coverage.
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  await page.locator('#spectrum-files').setInputFiles({name:path.basename('spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/CRISM MTRDR and MTRDR-Klidaras/CRISM MTRDR Alluvial fans (mean, n=101326 px).csv'),mimeType:'text/csv',buffer:fs.readFileSync(path.resolve('spectra/spacecraft spectra/Paper3 CRISM/All Goudge units/Mean/CRISM MTRDR and MTRDR-Klidaras/CRISM MTRDR Alluvial fans (mean, n=101326 px).csv'))});
  await page.waitForFunction(()=>document.getElementById('preview-info').textContent.includes('CRISM MTRDR Alluvial fans')&&!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  await page.locator('#convolve-scope').selectOption('selected');
  await page.locator('#convolve-spectrum').selectOption(await page.locator('#spectrum-rows .stack').getAttribute('data-key'));
  await page.locator('#convolve-camera').selectOption('R');
  await page.locator('#convolve-bayer').uncheck();
  await page.locator('#convolve-replace').check();
  for(const method of ['mastcamz-measured','mastcamz-rice']) {
    await page.locator('#convolve-instrument').selectOption(method);await apply();
    assert.match(await page.locator('#convolve-report').innerText(),/1 convolved; 0 already use this selection; 0 unavailable/);
    const rows=(await download('csv')).toString().trim().split(/\r?\n/).slice(1).map(csvRow);
    assert.equal(rows.length,6);assert(rows.every(row=>row[4]!==''&&Number.isFinite(Number(row[4]))));
    const r6=rows.find(row=>row[10]==='R6');assert(r6);assert(Number(r6[12])<.995);
    assert.match(r6[13],/gap-interpolated/);
    assert.doesNotMatch(await page.locator('#convolve-about').innerText(),/99\.5%/);
  }
  await page.screenshot({path:path.join(output,'crism-complete-right-filters.png'),fullPage:true});
  // An out-of-range SuperCam spectrum must remain unchanged after rejection.
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  await page.locator('#spectrum-files').setInputFiles({name:path.basename('spectra/spacecraft spectra/SuperCam/Leffonds_mean_pt1to9.csv'),mimeType:'text/csv',buffer:fs.readFileSync(path.resolve('spectra/spacecraft spectra/SuperCam/Leffonds_mean_pt1to9.csv'))});
  await page.waitForFunction(()=>document.getElementById('preview-info').textContent.includes('Leffonds')&&!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  await page.locator('#convolve-spectrum').selectOption(await page.locator('#spectrum-rows .stack').getAttribute('data-key'));
  for(const method of ['mastcamz-measured','mastcamz-rice']) {
    await page.locator('#convolve-instrument').selectOption(method);await apply();
    assert.match(await page.locator('#convolve-report').innerText(),/0 convolved; 0 already use this selection; 1 unavailable/);
    assert.match(await page.locator('#convolve-report').innerText(),/FWHM.*source range/);
    assert.equal(await page.locator('.convolution-badge').count(),0);
    assert.equal(await page.locator('#spectrum-rows .stack').count(),1);
  }
  // Partial coverage produces a mixture of finite and explicitly missing filters.
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  await page.locator('#spectrum-files').setInputFiles({name:'Partial coverage.csv',mimeType:'text/csv',buffer:Buffer.from('Wavelength,Response\n650,.2\n700,.2\n800,.2\n900,.2\n1000,.2\n1100,.2')});
  await page.waitForFunction(()=>document.getElementById('preview-info').textContent.includes('Partial coverage')&&!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  await page.locator('#convolve-spectrum').selectOption(await page.locator('#spectrum-rows .stack').getAttribute('data-key'));
  await page.locator('#convolve-camera').selectOption('both');
  for(const method of ['mastcamz-measured','mastcamz-rice']) {
    await page.locator('#convolve-instrument').selectOption(method);await apply();
    const rows=(await download('csv')).toString().trim().split(/\r?\n/).slice(1).map(csvRow);
    assert.equal(rows.find(row=>row[10]==='L4')[4],'');
    assert.match(rows.find(row=>row[10]==='L4')[13],/outside-source-range/);
    assert(rows.find(row=>row[10]==='R6')[4]!=='');
    assert(rows.some(row=>row[4]==='')&&rows.some(row=>row[4]!==''));
  }
  // A lone supported R6 remains visible as a short line, without a dot.
  const bands=['mastcamz-measured','mastcamz-rice'].map(id=>mastcamBandpass(INSTRUMENT_PROFILES[id].channels.find(c=>c.id==='R6')));
  const min=Math.min(...bands.map(b=>b.min))-.0001,max=Math.max(...bands.map(b=>b.max))+.0001;
  await page.locator('#new-plot').click();
  await page.waitForFunction(()=>document.getElementById('project-title').textContent==='Untitled plot'&&document.querySelectorAll('#spectrum-rows .stack').length===0);
  await page.locator('#spectrum-files').setInputFiles({name:'R6 only.csv',mimeType:'text/csv',buffer:Buffer.from(`Wavelength,Response\n${min},.2\n${max},.2`)});
  await page.waitForFunction(()=>document.getElementById('preview-info').textContent.includes('R6 only')&&!document.getElementById('add-spectrum').disabled);
  await page.locator('#add-spectrum').click();
  await page.locator('#convolve-spectrum').selectOption(await page.locator('#spectrum-rows .stack').getAttribute('data-key'));
  for(const method of ['mastcamz-measured','mastcamz-rice']) {
    await page.locator('#convolve-instrument').selectOption(method);
    const color=JSON.parse((await download('project')).toString()).project.spectra[0].color;
    await page.evaluate(()=>{window.__plotLines=[];window.__plotArcs=0;});await apply();
    const rows=(await download('csv')).toString().trim().split(/\r?\n/).slice(1).map(csvRow);
    assert.equal(rows.filter(row=>row[4]!=='').length,1);assert.equal(rows.find(row=>row[4]!=='')[10],'R6');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(color=>window.__plotLines.some(line=>line.color.toLowerCase()===color.toLowerCase()&&line.dash.length===0),color),true);
    assert.equal(await page.evaluate(()=>window.__plotArcs),0);
  }
  await page.locator('#fit-range').click();
  await page.screenshot({path:path.join(output,'mastcam-partial-coverage.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS browser: both Mastcam-Z methods reject SuperCam, omit unsupported partial-range filters, retain gap-interpolated CRISM R6, render lone R6 as a dash, migrate previous projects, and preserve controls, styles, exports, persistence and narrow layout; no browser errors.');
} catch(error) {
  await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});
  console.error('Browser errors:',errors);console.error(error.stack);throw error;
} finally {await browser.close();}
