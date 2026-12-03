import { DEFAULT_SETTINGS, yAxisLabel } from './spectra.mjs';
import { parameterColumns, PARAMETER_MAP, formatParameter } from './parameters.mjs';

const dashes = { '-': [], '--': [3.7, 1.6], '-.': [6.4, 1.6, 1, 1.6], ':': [1, 1.65] };
const plotFont = (size, style = '') => `${style}${size}px "Ginkgo DejaVu Sans", "DejaVu Sans", Arial, sans-serif`;

function ticks(min, max, count) {
  const ideal = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(ideal));
  const step = magnitude * ([1, 2, 2.5, 5, 10].find(value => value * magnitude >= ideal) || 10);
  if (!Number.isFinite(step) || step <= 0) return [];
  let decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  if (Math.abs(step * 10 ** decimals - Math.round(step * 10 ** decimals)) > 1e-6) decimals++;
  const start = Math.ceil(min / step - 1e-9);
  const values = [];
  for (let i = 0; i <= count + 1; i++) {
    const value = +(((start + i) * step).toPrecision(15));
    if (value > max + step * 1e-9) break;
    values.push({ value, label: decimals <= 12 ? value.toFixed(decimals) : value.toExponential(3) });
  }
  return values;
}

function line(context, points, project, visible) {
  context.beginPath();
  const groups = new Map();
  for (let i = 0; i < points.x.length; i++) {
    const segment = points.segments?.[i] || 'spectrum';
    if(!groups.has(segment))groups.set(segment,[]);
    groups.get(segment).push(i);
  }
  const isolated=[];
  for(const indices of groups.values()) {
    let active=false;
    for(let j=0;j<indices.length;j++) {
      const i=indices[j];
      if(!visible(points.x[i])||!Number.isFinite(points.y[i])) {active=false;continue;}
      const point=[project.x(points.x[i]),project.y(points.y[i])];
      const fromPrevious=active&&!points.breaks?.[i],next=indices[j+1];
      const toNext=next!=null&&visible(points.x[next])&&Number.isFinite(points.y[next])&&!points.breaks?.[next];
      if(fromPrevious)context.lineTo(...point);else context.moveTo(...point);
      if(points.channels&&!fromPrevious&&!toNext)isolated.push(point);
      active=true;
    }
  }
  context.stroke();
  // A partial-range spectrum may support just one filter. Show a short line
  // there, without circular markers or a connection across missing filters.
  if(isolated.length) {
    context.save();context.setLineDash([]);context.beginPath();
    for(const [x,y] of isolated){context.moveTo(x-3,y);context.lineTo(x+3,y);}
    context.stroke();context.restore();
  }
  if(!points.channels&&points.x.length===1) {
    context.save();context.setLineDash([]);context.beginPath();
    points.x.forEach((x,i)=>{
      if(!visible(x)||!Number.isFinite(points.y[i]))return;
      const px=project.x(x),py=project.y(points.y[i]);
      context.moveTo(px+1.5,py);context.arc(px,py,1.5,0,Math.PI*2);
    });
    context.fillStyle=context.strokeStyle;context.fill();context.restore();
  }
}

function labelGeometry(ctx, text, size, rotation, align) {
  const lines = text.split('\n');
  const lineHeight = size * 1.16;
  const fontMetrics = ctx.measureText('lp');
  const width = Math.max(...lines.map(line => ctx.measureText(line).width));
  const height = fontMetrics.actualBoundingBoxAscent + fontMetrics.actualBoundingBoxDescent + (lines.length - 1) * lineHeight;
  const angle = -(rotation % 360) * Math.PI / 180;
  const xWidth = width * Math.cos(angle);
  const xHeight = height * Math.sin(angle);
  const yWidth = width * Math.sin(angle);
  const yHeight = -height * Math.cos(angle);
  const left = Math.min(0, xWidth) + Math.min(0, xHeight);
  const right = Math.max(0, xWidth) + Math.max(0, xHeight);
  const bottom = Math.max(0, yWidth) + Math.max(0, yHeight);
  const top = Math.min(0, yWidth) + Math.min(0, yHeight);
  return {
    lines, lineHeight, angle, bottom, height: bottom - top, width, textHeight: height,
    anchorX: align === 'center' ? (left + right) / 2 : align === 'right' ? right : left,
    firstBaseline: -fontMetrics.actualBoundingBoxDescent - (lines.length - 1) * lineHeight,
  };
}

function drawLabel(ctx, label, x, y) {
  ctx.save();
  ctx.translate(x - label.anchorX, y - label.bottom);
  ctx.rotate(label.angle);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  label.lines.forEach((line, i) => ctx.fillText(line, 0, label.firstBaseline + i * label.lineHeight));
  ctx.restore();
}

function textBounds(label, x, y) {
  const cos = Math.cos(label.angle);
  const sin = Math.sin(label.angle);
  const corners = [[0, 0], [label.width, 0], [0, -label.textHeight], [label.width, -label.textHeight]]
    .map(([xx, yy]) => [x - label.anchorX + xx * cos - yy * sin, y - label.bottom + xx * sin + yy * cos]);
  const left = Math.min(...corners.map(point => point[0]));
  const top = Math.min(...corners.map(point => point[1]));
  return { left, top, width: Math.max(...corners.map(point => point[0])) - left, height: Math.max(...corners.map(point => point[1])) - top };
}

export function labelCenter(item) {
  const { label, x, y } = item;
  const cos = Math.cos(label.angle);
  const sin = Math.sin(label.angle);
  return {
    x: x - label.anchorX + label.width / 2 * cos + label.textHeight / 2 * sin,
    y: y - label.bottom + label.width / 2 * sin - label.textHeight / 2 * cos,
  };
}

export function rotatedLabelAnchor(item, rotation, align) {
  const center = labelCenter(item);
  const { width, textHeight: height } = item.label;
  const angle = -rotation * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const left = Math.min(0, width * cos) + Math.min(0, height * sin);
  const right = Math.max(0, width * cos) + Math.max(0, height * sin);
  const bottom = Math.max(0, width * sin) + Math.max(0, -height * cos);
  const anchorX = align === 'center' ? (left + right) / 2 : align === 'right' ? right : left;
  return {
    x: center.x - width / 2 * cos - height / 2 * sin + anchorX,
    y: center.y - width / 2 * sin + height / 2 * cos + bottom,
  };
}

function chartText(ctx, project, target, text, font, rotation, align, x, y) {
  const label = labelGeometry(ctx, text, font, rotation, align);
  const bounds = textBounds(label, x, y);
  const item = { ...target, x, y, label, bounds };
  project.labels.push(item);
  project.items.push(item);
  drawLabel(ctx, label, x, y);
}

export function legendText(row) {
  return row.legendLabel?.trim() || row.label.trim().replace(/\s*\n\s*/g, ' ');
}

function legendMetrics(settings, rows, ctx) {
  const font = settings.fontSize;
  ctx.font = plotFont(font);
  const maxWidth = Math.max(70, settings.width * 72 * 0.8 - 43);
  const entries = rows.filter(row => row.visible !== false && row.legendVisible !== false && legendText(row)).map(row => {
    const lines = [];
    for (const paragraph of legendText(row).split('\n')) {
      let line = '';
      for (const char of paragraph) {
        if (line && ctx.measureText(line + char).width > maxWidth) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
      lines.push(line);
    }
    return { row, lines, height: lines.length * font * 1.16 + font * 0.45 };
  });
  return {
    entries, width: entries.length ? 43 + Math.max(...entries.flatMap(entry => entry.lines.map(line => ctx.measureText(line).width))) : 0,
    height: entries.reduce((total, entry) => total + entry.height, 14),
  };
}

function parameterMetrics(settings, rows, ctx) {
  ctx.font=plotFont(settings.fontSize);
  const columns=parameterColumns(rows).map(id=>{
    const p=PARAMETER_MAP.get(id);
    return {id,units:p.units,width:Math.max(65,ctx.measureText(id).width+18,ctx.measureText(p.units==='1'?'':p.units).width+18)};
  });
  return {columns,width:columns.reduce((sum,c)=>sum+c.width,0)+(columns.length?15:0)};
}

export function chartDimensions(settings, rows) {
  const width = settings.width * 72;
  const height = settings.height * 72;
  const ctx = document.createElement('canvas').getContext('2d');
  const parameters=parameterMetrics(settings,rows,ctx);
  const expanded=width+parameters.width;
  if (!settings.legend) return { width:expanded, height };
  const legend = legendMetrics(settings, rows, ctx);
  if (!legend.entries.length) return { width:expanded, height };
  if (settings.legendPlacement === 'outside') {
    return { width: expanded + legend.width + 50.4, height: Math.max(height, legend.height + 28.8) };
  }
  return { width:expanded, height: Math.max(height, legend.height + 80) };
}

export function plotBounds(traces, settings) {
  let min = Infinity;
  let max = -Infinity;
  for (const { data } of traces) {
    for (const value of data.y) {
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  if (!Number.isFinite(min)) [min, max] = [0, 1];
  const pad = (max - min) * 0.05 || Math.max(Math.abs(max) * 0.05, 0.05);
  min = settings.yMin ?? min - pad;
  max = settings.yMax ?? max + pad;
  if (max <= min) {
    if (settings.yMin != null) max = min + 2 * pad;
    else min = max - 2 * pad;
  }
  return [min, max];
}

export function bandLabelText(band, decimals = DEFAULT_SETTINGS.bandLabelDecimals) {
  const wavelength = decimals == null ? String(+band.x.toPrecision(12)) : band.x.toFixed(decimals);
  return band.label ? band.label.replace(/\{wavelength\}/g, wavelength) : wavelength;
}

export function paintChart(canvas, { settings, traces, legendRows = traces.map(trace => trace.row), bands = [], viewport = null, width, height, pixelRatio = 1, preview = false, highlight = null }) {
  const { xMin, xMax } = viewport ?? settings;
  const dimensions = preview ? { width, height } : chartDimensions(settings, legendRows);
  const pointScale = preview ? 1 : Math.min(width / dimensions.width, height / dimensions.height);
  const ctx = canvas.getContext('2d');
  const parameterLayout=preview?{columns:[],width:0}:parameterMetrics(settings,legendRows,ctx);
  const outsideLegend = !preview && settings.legend && settings.legendPlacement === 'outside' && dimensions.width > settings.width * 72;
  const plotWidth = outsideLegend||parameterLayout.columns.length ? settings.width * 72 * pointScale : width;
  const font = preview ? 10 : settings.fontSize * pointScale;
  const titleFont = (settings.fontSize + 2) * pointScale;
  const edge = 7.2 * pointScale;
  const tickLength = (preview ? 3 : 3.5) * pointScale;
  const tickPadding = (preview ? 3 : 3.5) * pointScale;
  const labelPadding = 4 * pointScale;
  const titlePadding = 6 * pointScale;
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const [figureYMin, figureYMax] = plotBounds(traces, settings);
  const minY = viewport?.yMin ?? figureYMin;
  const maxY = viewport?.yMax ?? figureYMax;
  const top = preview ? 10 : Math.min(height * 0.25, Math.max(parameterLayout.columns.length?edge+font*2.9:0,edge + (settings.title ? titlePadding + titleFont * 0.77 : 0)));
  const bottom = preview ? height - 25 : height - Math.min(height * 0.48, edge + tickLength + tickPadding + font * 2 + labelPadding);
  const yTicks = ticks(minY, maxY, Math.max(2, Math.min(9, Math.floor((bottom - top) / (2 * font)))));
  ctx.font = plotFont(font);
  const yTickSpace = settings.yTicks && !preview ? Math.max(0, ...yTicks.map(tick => ctx.measureText(tick.label).width)) + tickPadding : 0;
  let left = preview ? 12 : Math.min(plotWidth * 0.44, edge + font + tickLength + labelPadding + yTickSpace);
  let right = plotWidth - (preview ? 12 : edge);
  const xTicks = ticks(xMin, xMax, Math.max(2, Math.min(preview ? 4 : 9, Math.floor((right - left) / (3 * font)))));
  if (xTicks.length) {
    const first = xTicks[0];
    const last = xTicks[xTicks.length - 1];
    const overshoot = tick => ctx.measureText(tick.label).width / 2;
    const rangeScale = (right - left) / (xMax - xMin);
    left = Math.min(plotWidth * 0.45, Math.max(left, edge + overshoot(first) - (first.value - xMin) * rangeScale));
    right = Math.max(plotWidth * 0.55, Math.min(right, plotWidth - edge - overshoot(last) + (xMax - last.value) * rangeScale));
  }
  const boxWidth = right - left;
  const project = {
    x: value => left + (value - xMin) / (xMax - xMin) * boxWidth,
    y: value => bottom - (value - minY) / (maxY - minY) * (bottom - top),
    unX: pixel => xMin + (pixel - left) / boxWidth * (xMax - xMin),
    unY: pixel => minY + (bottom - pixel) / (bottom - top) * (maxY - minY),
    left, right, top, bottom, width, height, xMin, xMax, yMin: minY, yMax: maxY, figureYMin, figureYMax, zoomed: Boolean(viewport),
    labels: [], markers: [], items: [], pointScale, outsideLegend, settings,
    legendStart:plotWidth+parameterLayout.width*pointScale,
  };
  const markerLabels = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, boxWidth, bottom - top);
  ctx.clip();

  if (settings.grid && !preview) {
    ctx.beginPath();
    ctx.strokeStyle = '#e0e4dc';
    ctx.lineWidth = 0.8 * pointScale;
    ctx.setLineDash([2 * pointScale, 3 * pointScale]);
    for (const { value } of xTicks) {
      ctx.moveTo(project.x(value), top);
      ctx.lineTo(project.x(value), bottom);
    }
    for (const { value } of settings.yTicks ? yTicks : []) {
      ctx.moveTo(left, project.y(value));
      ctx.lineTo(right, project.y(value));
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (!preview) {
    ctx.strokeStyle = 'rgba(128,128,128,0.35)';
    ctx.lineWidth = 1.5 * pointScale;
    for (const band of bands) {
      if (band.x < xMin || band.x > xMax) continue;
      const x = project.x(band.x);
      const lower = Math.min(bottom, project.y(band.bottom ?? figureYMin));
      let upper = Math.max(top, project.y(band.top ?? figureYMax));
      if (lower < top || upper > lower) continue;
      let labelY;
      if (settings.bandLabels && band.labelVisible !== false) {
        const size = (band.labelFontSize ?? (settings.fontSize - 1)) * pointScale;
        ctx.font = plotFont(size);
        const decimals = settings.bandLabelAutoPrecision ? null : settings.bandLabelDecimals ?? DEFAULT_SETTINGS.bandLabelDecimals;
        const label = labelGeometry(ctx, bandLabelText(band, decimals), size, band.labelRotation ?? 90, band.labelAlign ?? 'center');
        const autoY = band.top == null ? project.unY(top + label.height + labelPadding) : band.top;
        labelY = project.y(band.labelY ?? (autoY + (band.labelPadding ?? (band.top == null ? 0 : 0.02))));
        // Fit automatic labels to the visible y range, then leave room below
        // the text for the line. Keep the saved endpoints and exact anchors.
        if (band.labelY == null) labelY = Math.min(bottom, Math.max(top + label.height + labelPadding, labelY));
        const labelX = project.x(band.labelX ?? band.x);
        const bounds = textBounds(label, labelX, labelY);
        markerLabels.push({ kind: 'band', key: band.key, x: labelX, y: labelY, label, bounds, size, color: band.labelColor ?? '#696969' });
        if (bounds.left <= x && x <= bounds.left + bounds.width && labelY >= upper && bounds.top <= lower) {
          upper = Math.max(upper, labelY + labelPadding);
        }
      }
      if (upper > lower) continue;
      project.markers.push({ key: band.key, x, upper, lower, labelY: labelY == null ? undefined : project.unY(labelY) });
      project.items.push({ kind: 'band', key: band.key, bounds: { left: x - 2, top: upper, width: 4, height: lower - upper } });
      ctx.beginPath();
      ctx.moveTo(x, lower);
      ctx.lineTo(x, upper);
      ctx.stroke();
    }
  }

  for (const { row, data } of traces) {
    if (!preview) {
      const visiblePoints = data.x.flatMap((x, i) => x >= xMin && x <= xMax && Number.isFinite(data.y[i]) ? [[project.x(x), project.y(data.y[i])]] : []);
      if (visiblePoints.length) {
        const yValues = visiblePoints.map(point => point[1]);
        const l = Math.max(left, visiblePoints[0][0]);
        const r = Math.min(right, visiblePoints[visiblePoints.length - 1][0]);
        const t = Math.max(top, Math.min(...yValues));
        const b = Math.min(bottom, Math.max(...yValues));
        if (b >= t) project.items.push({ kind: 'spectrum', key: row.key, bounds: { left: l, top: t, width: r - l, height: Math.max(1, b - t) } });
      }
    }
    ctx.strokeStyle = row.color;
    ctx.lineWidth = preview ? 1.55 : row.lineWidth * pointScale;
    ctx.lineJoin = 'round';
    ctx.lineCap = row.style && row.style !== '-' ? 'butt' : 'square';
    ctx.setLineDash((dashes[row.style] || []).map(length => length * ctx.lineWidth));
    if (settings.maskCO2 && row.co2Eligible) {
      ctx.globalAlpha = 0.15;
      line(ctx, data, project, () => true);
      ctx.globalAlpha = 1;
      line(ctx, data, project, x => x < settings.co2Min);
      line(ctx, data, project, x => x > settings.co2Max);
    } else {
      line(ctx, data, project, () => true);
    }
  }
  ctx.restore();

  ctx.strokeStyle = preview ? '#ccd3c4' : '#000';
  ctx.fillStyle = preview ? '#303930' : '#000';
  ctx.lineWidth = preview ? 1 : 0.8 * pointScale;
  if (preview) {
    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(right, bottom);
    ctx.stroke();
  } else {
    ctx.strokeRect(left, top, boxWidth, bottom - top);
  }
  ctx.font = plotFont(font);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  for (const { value, label } of xTicks) {
    const x = project.x(value);
    ctx.beginPath();
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, bottom + tickLength);
    ctx.stroke();
    ctx.fillText(label, x, bottom + tickLength + tickPadding + 0.82 * font);
  }
  if (!preview) {
    if (settings.xTitleVisible !== false && settings.xTitle) {
      const baseline = bottom + tickLength + tickPadding + font + labelPadding + 0.82 * font;
      const descent = ctx.measureText(settings.xTitle).actualBoundingBoxDescent;
      chartText(ctx, project, { kind: 'text', key: 'xTitle' }, settings.xTitle, font, 0, 'center',
        settings.xTitleX == null ? (left + right) / 2 : settings.xTitleX * width,
        settings.xTitleY == null ? baseline + descent : settings.xTitleY * height);
    }
    if (settings.yTicks) {
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      for (const { value, label } of yTicks) {
        const y = project.y(value);
        ctx.beginPath();
        ctx.moveTo(left - tickLength, y);
        ctx.lineTo(left, y);
        ctx.stroke();
        ctx.fillText(label, left - tickLength - tickPadding, y);
      }
    }
    if (settings.yTitleVisible !== false) {
      const axisLabel = settings.yTitle || yAxisLabel(settings);
      ctx.font = plotFont(font);
      const geo = labelGeometry(ctx, axisLabel, font, 90, 'center');
      chartText(ctx, project, { kind: 'text', key: 'yTitle' }, axisLabel, font, 90, 'center',
        settings.yTitleX == null ? left - tickLength - labelPadding - yTickSpace - geo.textHeight / 2 : settings.yTitleX * width,
        settings.yTitleY == null ? (top + bottom) / 2 + geo.width / 2 : settings.yTitleY * height);
    }
    if (settings.title) {
      ctx.font = plotFont(titleFont);
      chartText(ctx, project, { kind: 'text', key: 'title' }, settings.title, titleFont, 0, 'center',
        settings.titleX == null ? (left + right) / 2 : settings.titleX * width,
        settings.titleY == null ? top - titlePadding : settings.titleY * height);
    }
    if (viewport) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, boxWidth, bottom - top);
      ctx.clip();
    }
    if (settings.spectrumLabels) {
      for (const { row, data } of traces) {
        if (row.labelVisible === false || !row.label.trim() || !data.x.length) continue;
        const size = (row.labelFontSize ?? settings.fontSize) * pointScale;
        ctx.font = plotFont(size);
        ctx.fillStyle = row.labelColor ?? row.color;
        const firstValid = data.y.findIndex(value=>Number.isFinite(value));
        if (firstValid < 0) continue;
        const x = project.x(row.labelX ?? data.x[firstValid]);
        const y = project.y(row.labelY ?? (data.y[firstValid] + row.labelPadding));
        chartText(ctx, project, { kind: 'label', key: row.key }, row.label, size, row.labelRotation ?? 0, row.labelAlign ?? 'left', x, y);
      }
    }
    for (const item of markerLabels) {
      ctx.font = plotFont(item.size);
      ctx.fillStyle = item.color;
      project.labels.push(item);
      drawLabel(ctx, item.label, item.x, item.y);
    }
    if (viewport) ctx.restore();
    const co2Center = (settings.co2Min + settings.co2Max) / 2;
    if (settings.maskCO2 && settings.co2Label && xMin <= (settings.co2LabelX ?? co2Center) && (settings.co2LabelX ?? co2Center) <= xMax) {
      ctx.font = plotFont(font, 'italic ');
      ctx.fillStyle = '#696969';
      chartText(ctx, project, { kind: 'text', key: 'co2Label' }, settings.co2Label, font, 0, 'center',
        project.x(settings.co2LabelX ?? co2Center), settings.co2LabelY == null ? bottom - 0.02 * (bottom - top) : project.y(settings.co2LabelY));
    }
    drawParameterLabels(ctx, traces, parameterLayout, project, font, pointScale, plotWidth);
    if (settings.legend) drawLegend(ctx, legendRows, project, font, pointScale);
  }
  if (highlight) {
    ctx.beginPath();
    ctx.arc(project.x(highlight.x), project.y(highlight.y), 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = highlight.color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  return project;
}

function drawParameterLabels(ctx,traces,metrics,project,font,pointScale,plotWidth) {
  if(!metrics.columns.length)return;
  let x=plotWidth+10*pointScale;
  for(const column of metrics.columns){
    ctx.font=plotFont(font);ctx.textAlign='left';ctx.fillStyle='#3d493c';
    ctx.fillText(column.id,x,project.top-font*1.65);
    if(column.units!=='1')ctx.fillText(column.units,x,project.top-font*.45);
    for(const trace of traces){
      const binding=trace.row.parameters?.find(p=>p.id===column.id);if(!binding)continue;
      const result=trace.parameterResults?.find(p=>p.id===column.id);if(!result)continue;
      let i=trace.data.x.length-1;
      while(i>=0&&(!Number.isFinite(trace.data.y[i])||trace.data.x[i]>project.xMax||trace.data.x[i]<project.xMin))i--;
      if(i<0)continue;
      const base=trace.data.y[i],y=project.y(base+(binding.yOffset||0));
      if(y<project.top||y>project.bottom)continue;
      if(binding.yOffset){ctx.save();ctx.strokeStyle=trace.row.color;ctx.lineWidth=.5*pointScale;ctx.setLineDash([2*pointScale,2*pointScale]);ctx.beginPath();ctx.moveTo(project.right+2*pointScale,project.y(base));ctx.lineTo(x-4*pointScale,y);ctx.stroke();ctx.restore();}
      ctx.fillStyle=trace.row.color;ctx.font=plotFont(font);
      chartText(ctx,project,{kind:'parameter',key:trace.row.key+'|'+column.id,result,traceKey:trace.row.key},formatParameter(result.value,project.settings.parameterPrecision),font,0,'left',x,y+font*.35);
    }
    x+=column.width*pointScale;
  }
}

function drawLegend(ctx, rows, project, font, pointScale) {
  const metrics = legendMetrics({ ...project.settings, fontSize: font / pointScale }, rows, ctx);
  if (!metrics.entries.length) return;
  const padding = 7 * pointScale;
  const lineStart = 8 * pointScale;
  const lineEnd = 23 * pointScale;
  const textStart = 29 * pointScale;
  ctx.font = plotFont(font);
  const width = metrics.width * pointScale;
  const height = metrics.height * pointScale;
  const minX = project.outsideLegend ? project.legendStart + 2 * padding : project.left + padding;
  const maxX = Math.max(minX, (project.outsideLegend ? project.width : project.right) - padding - width);
  const minY = project.top + padding;
  const maxY = Math.max(minY, project.height - padding - height);
  const x = Math.max(minX, Math.min(maxX, project.settings.legendX == null
    ? project.outsideLegend ? minX : maxX : project.settings.legendX / 100 * project.width));
  const y = Math.max(minY, Math.min(maxY, project.settings.legendY == null ? minY : project.settings.legendY / 100 * project.height));
  project.legend = { left: x, top: y, width, height, minX, maxX, minY, maxY };
  project.items.push({ kind: 'legend', key: 'legend', bounds: project.legend });
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.94)';
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = '#d9ded4';
  ctx.lineWidth = 0.8 * pointScale;
  ctx.strokeRect(x, y, width, height);
  let offset = padding;
  for (const { row, lines, height: entryHeight } of metrics.entries) {
    const yy = y + offset + font * 0.58;
    ctx.strokeStyle = row.color;
    ctx.lineWidth = row.lineWidth * pointScale;
    ctx.setLineDash((dashes[row.style] || []).map(length => length * ctx.lineWidth));
    ctx.beginPath();
    ctx.moveTo(x + lineStart, yy);
    ctx.lineTo(x + lineEnd, yy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#303930';
    chartText(ctx, project, { kind: 'legend-entry', key: row.key }, lines.join('\n'), font, 0, 'left',
      x + textStart, y + offset + lines.length * font * 1.16);
    offset += entryHeight * pointScale;
  }
  ctx.restore();
}

function lowerSampleIndex(values, wavelength) {
  let lo = 0;
  let hi = values.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < wavelength) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function sampledY(data, wavelength) {
  const right = lowerSampleIndex(data.x, wavelength);
  if (right === 0 || wavelength >= data.x[right]) return data.y[right];
  const left = right - 1;
  if (data.segments?.[left] !== data.segments?.[right] || data.breaks?.[right]) return wavelength-data.x[left] < data.x[right]-wavelength ? data.y[left] : data.y[right];
  const fraction = (wavelength - data.x[left]) / (data.x[right] - data.x[left]);
  return data.y[left] + fraction * (data.y[right] - data.y[left]);
}

export function snapWavelength(traces, wavelength, min, max) {
  let nearest = wavelength;
  let distance = Infinity;
  for (const { data } of traces) {
    const right = lowerSampleIndex(data.x, wavelength);
    for (const i of [right - 1, right]) {
      const value = data.x[i];
      if (value == null || value < min || value > max) continue;
      const candidate = Math.abs(value - wavelength);
      if (candidate < distance) {
        nearest = value;
        distance = candidate;
      }
    }
  }
  return nearest;
}

function distanceToSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const along = length ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length)) : 0;
  return Math.hypot(x - x1 - dx * along, y - y1 - dy * along);
}

export function dragTarget(traces, scale, x, y, radius) {
  const outside = x < scale.left || x > scale.right || y < scale.top || y > scale.bottom;
  const padding = radius / 2;
  for (let i = scale.labels.length - 1; i >= 0; i--) {
    const target = scale.labels[i];
    if (scale.zoomed && outside && (target.kind === 'label' || target.kind === 'band')) continue;
    const { label } = target;
    const dx = x - target.x + label.anchorX;
    const dy = y - target.y + label.bottom;
    const cos = Math.cos(label.angle);
    const sin = Math.sin(label.angle);
    const localX = dx * cos + dy * sin;
    const localY = dy * cos - dx * sin;
    if (localX >= -padding && localX <= label.width + padding && localY >= -label.textHeight - padding && localY <= padding) return target;
  }
  if (scale.legend && x >= scale.legend.left && x <= scale.legend.left + scale.legend.width
    && y >= scale.legend.top && y <= scale.legend.top + scale.legend.height) return { kind: 'legend', key: 'legend' };
  if (outside) return null;

  let best = null;
  let distance = radius;
  for (const marker of scale.markers) {
    const candidate = distanceToSegment(x, y, marker.x, marker.upper, marker.x, marker.lower);
    if (candidate < distance) {
      distance = candidate;
      best = { kind: 'band', ...marker };
    }
  }
  const minX = scale.unX(x - radius);
  const maxX = scale.unX(x + radius);
  for (const { row, data } of traces) {
    const first = Math.max(0, lowerSampleIndex(data.x, minX) - 1);
    const end = lowerSampleIndex(data.x, maxX);
    for (let i = first; i <= end; i++) {
      if(!Number.isFinite(data.y[i]))continue;
      let next=i+1;
      while(next<data.x.length && data.segments?.[next]!==data.segments?.[i])next++;
      if(next>=data.x.length || data.breaks?.[next] || !Number.isFinite(data.y[next]))next=i;
      const candidate = distanceToSegment(x, y, scale.x(data.x[i]), scale.y(data.y[i]), scale.x(data.x[next]), scale.y(data.y[next]));
      if (candidate <= distance) {
        distance = candidate;
        best = { kind: 'spectrum', key: row.key };
      }
    }
  }
  return best;
}

export function nearestPoint(traces, scale, mouseX, mouseY) {
  if (mouseX < scale.left || mouseX > scale.right || mouseY < scale.top || mouseY > scale.bottom) return null;
  const wavelength = scale.unX(mouseX);
  let best = null;
  let distance = 19;
  for (const { row, data } of traces) {
    if (!data.x.length) continue;
    const lo = lowerSampleIndex(data.x, wavelength);
    for (const i of [lo, lo - 1]) {
      if (i < 0) continue;
      const x = data.x[i];
      const y = data.y[i];
      const dist = Math.hypot(scale.x(x) - mouseX, scale.y(y) - mouseY);
      if (dist < distance) {
        distance = dist;
        best = { x, y, color: row.color, name: row.label.trim().replace(/\n/g, ' ') || row.filename };
      }
    }
  }
  return best;
}

export async function pngAtDpi(canvas, dpi) {
  const png = await new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The PNG could not be encoded.')), 'image/png');
  });
  const bytes = new Uint8Array(await png.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const density = new Uint8Array(21);
  const chunk = new DataView(density.buffer);
  chunk.setUint32(0, 9);
  density.set([112, 72, 89, 115], 4);
  const perMeter = Math.round(dpi / 0.0254);
  chunk.setUint32(8, perMeter);
  chunk.setUint32(12, perMeter);
  density[16] = 1;
  let crc = 0xffffffff;
  for (const byte of density.subarray(4, 17)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  chunk.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  const parts = [bytes.subarray(0, 33), density];
  for (let start = 33; start + 12 <= bytes.length;) {
    const end = start + view.getUint32(start) + 12;
    if (view.getUint32(start + 4) !== 0x70485973) parts.push(bytes.subarray(start, end));
    start = end;
  }
  return new Blob(parts, { type: 'image/png' });
}
