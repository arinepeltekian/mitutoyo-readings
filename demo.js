
const el = id => document.getElementById(id);
const plot = el('plot'), context = plot.getContext('2d');
const headings = {readings:'Gauge readings', drift:'Touch drift', touches:'Touch table', summary:'Run telemetry'};
const colors = ['#006756','#a24b23','#4654a7','#872f74'];
const modes = {
  readings: [['value','Raw reading']],
  drift: [['correctedDrift','Corrected drift'],['settledDrift','Settled drift'],['baselineDrift','Baseline drift'],['corrected','Baseline-corrected contact']]
};
let view = 'readings', data, zoom, hover, archiveId = '1';
let shown = new Set(['value','correctedDrift','settledDrift','baselineDrift']);
const fmt = value => value === null || value === undefined ? 'Unavailable' : Number(value).toLocaleString(undefined,{maximumFractionDigits:6});
const at = seconds => new Date(seconds * 1000).toISOString();
function elapsed(seconds, fractions = false) {
  const whole = Math.floor(seconds);
  return String(Math.floor(whole / 60)).padStart(2, '0') + ':' +
    String(whole % 60).padStart(2, '0') +
    (fractions ? '.' + String(Math.round(seconds * 1000) % 1000).padStart(3, '0') : '');
}
const stamp = value => elapsed(Date.parse(value) / 1000, true);
function add(parent, tag, value) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  parent.append(node);
  return node;
}
function table(columns, values) {
  const host = el('data-table');
  host.replaceChildren();
  const table = add(host,'table');
  const tr = add(add(table,'thead'),'tr');
  columns.forEach(column => add(tr,'th',column));
  const body = add(table,'tbody');
  values.forEach(row => {
    const line = add(body,'tr');
    row.forEach(value => add(line,'td',value));
  });
}
function touchRows() {
  const first = data.touches[0];
  return data.touches.map(t => ({...t, at:t.started_at,
    correctedDrift:Number(t.corrected)-Number(first.corrected),
    settledDrift:Number(t.settled)-Number(first.settled),
    baselineDrift:Number(t.baseline)-Number(first.baseline)}));
}
function points() {
  return view === 'readings' ? data.readings.map(r => ({at:r.captured_at,value:r.value})) : touchRows();
}
function draw() {
  if (!data || !modes[view] || el('graph').hidden) return;
  const w = plot.clientWidth, h = plot.clientHeight, dpr = devicePixelRatio;
  if (!w) return;
  plot.width = w*dpr; plot.height = h*dpr;
  context.scale(dpr,dpr);
  const rows = points();
  const active = modes[view].filter(([key]) => shown.has(key));
  const l = 76, r = w-15, t = 12, b = h-36;
  context.font = '12px system-ui';
  context.fillStyle = '#536766';
  el('point').textContent = '';
  if (!rows.length || !active.length) {
    context.fillText(rows.length ? 'Choose a series.' : 'Waiting for data.',l,36);
    return;
  }
  const first = Date.parse(rows[0].at), last = Date.parse(rows.at(-1).at);
  const [start,end] = zoom || [first,Math.max(first+1000,last)];
  const visible = rows.filter(point => Date.parse(point.at)>=start && Date.parse(point.at)<=end);
  if (!visible.length) { context.fillText('No samples in this range.',l,36); return; }
  let min = Infinity, max = -Infinity;
  visible.forEach(row => active.forEach(([key]) => {
    min = Math.min(min,row[key]); max = Math.max(max,row[key]);
  }));
  const margin = (max-min)*.08 || .001;
  min -= margin; max += margin;
  const x = at => l+(Date.parse(at)-start)/(end-start)*(r-l);
  const y = val => b-(val-min)/(max-min)*(b-t);
  for(let i=0;i<=4;i++) {
    const value = min+(max-min)*i/4, yy=y(value);
    context.strokeStyle='#d9e5e1'; context.beginPath(); context.moveTo(l,yy); context.lineTo(r,yy); context.stroke();
    context.fillText(fmt(value),3,yy+4);
  }
  context.fillText(elapsed(start / 1000),l,b+20);
  const endLabel = elapsed(end / 1000);
  context.fillText(endLabel,r-context.measureText(endLabel).width,b+20);
  active.forEach(([key]) => {
    const color = colors[modes[view].findIndex(([mode])=>mode===key)];
    context.strokeStyle=color; context.fillStyle=color; context.lineWidth=1.5;
    context.beginPath();
    visible.forEach((row,i) => {
      if (!i || (view==='readings' && Date.parse(row.at)-Date.parse(visible[i-1].at)>3000))
        context.moveTo(x(row.at),y(row[key]));
      else context.lineTo(x(row.at),y(row[key]));
    });
    context.stroke();
    if (visible.length<160) visible.forEach(row => {context.beginPath();context.arc(x(row.at),y(row[key]),2,0,Math.PI*2);context.fill();});
  });
  if (hover !== undefined) {
    const i = Math.round(Math.max(0,Math.min(1,hover))*(visible.length-1));
    const row = visible[i], xx = x(row.at);
    context.strokeStyle='#536766'; context.beginPath(); context.moveTo(xx,t);context.lineTo(xx,b);context.stroke();
    el('point').textContent = stamp(row.at)+' | '+active.map(([key,label])=>label+' '+fmt(row[key])).join(' | ');
  }
}
function render() {
  if (!data) return;
  el('status').textContent = archiveId ? 'Saved run' : playing ? 'Playing replay' : 'Replay paused';
  el('playback').hidden = Boolean(archiveId);
  el('play').textContent = playing ? 'Pause' : 'Play';
  el('scrub').value = position;
  el('playhead').textContent = elapsed(position) + ' / ' + elapsed(duration);
  el('session').textContent = archiveId ?
    'Run 1 | '+runOne.readings.length.toLocaleString()+' readings | '+runOne.touches.length+' completed touches | '+elapsed(duration) :
    data.readings.length.toLocaleString()+' readings replayed';
  if (!el('downloads').childElementCount) {
    const link = add(el('downloads'),'a','Touches CSV');
    link.className='download';
    link.href = touchDownload;
    link.download = 'mitutoyo-run-1-touches.csv';
  }
  const latest = data.readings.at(-1), stats = data.telemetry;
  const target = el('target').valueAsNumber, tolerance = el('tolerance').valueAsNumber;
  const outside = Number.isFinite(target) && tolerance >= 0 && data.touches.length ?
    data.touches.filter(t=>Math.abs(Number(t.settled)-target)>tolerance).length : null;
  const metrics = [['Latest reading',fmt(latest?.value)],['Touches',stats?.touches ?? 0],
    ['Corrected drift',fmt(stats?.corrected_shift)],['Outside tolerance',outside ?? 'Unavailable']];
  const cards = el('cards'); cards.replaceChildren();
  for (const [label,value] of metrics) {
    const card = add(cards,'div'); card.className='card'; add(card,'small',label);add(card,'strong',value);
  }
  el('heading').textContent=headings[view];
  el('graph').hidden=!modes[view];
  el('data-table').hidden=Boolean(modes[view]);
  el('method').textContent = 'Values are in gauge units. Charts and tables use elapsed time from the first sample. Unloaded magnitude up to '+
    data.thresholds.unloaded+', contact peak '+data.thresholds.low+' to '+data.thresholds.high+'.';
  if (modes[view]) { draw(); return; }
  if (view==='touches') {
    table(['Contact','Release','Baseline','Settled','Corrected','Corrected drift','Settled samples'],
      touchRows().map(t=>[stamp(t.at),stamp(t.released_at),t.baseline,t.settled,t.corrected,fmt(t.correctedDrift),t.samples]));
  } else {
    const labels = [['touches','Completed touches'],['comparison_group','Touches per early/late group'],
      ['baseline_shift','Early-to-late baseline shift'],['settled_shift','Early-to-late settled shift'],
      ['corrected_shift','Early-to-late corrected shift'],['median_cycle_s','Median cycle (s)'],
      ['median_dwell_s','Median contact duration (s)'],['median_adjacent_change','Median adjacent settled change'],
      ['p95_adjacent_change','95th percentile adjacent settled change'],['baseline_median','Median unloaded baseline'],
      ['baseline_largest','Largest absolute unloaded'],['baseline_over_threshold','Unloaded estimates at or above 0.05']];
    table(['Metric','Value'],stats ? labels.map(([key,label])=>[label,fmt(stats[key])]) : [['Completed touches',0]]);
  }
}
function setView(name) {
  view=name; zoom=undefined;hover=undefined;
  document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
  const series = el('series'); series.replaceChildren();
  (modes[view] || []).forEach(([key,label],i)=>{
    const wrap=add(series,'label');
    wrap.style.color=colors[i];
    const input=add(wrap,'input');input.type='checkbox';input.checked=shown.has(key);
    wrap.append(' '+label);
    input.onchange=()=>{if(input.checked) shown.add(key); else shown.delete(key);draw();};
  });
  render();
}
const duration = runOne.readings.at(-1)[0];
const raw = runOne.readings.map(([time,value])=>({captured_at:at(time),value}));
const touches = runOne.touches.map(([start,release,baseline,settled,corrected,samples])=>({
  started_at:at(start), released_at:at(release), baseline, settled, corrected, samples
}));
let position = 0, playing = false, lastFrame = 0, lastRender = 0;
function csvUrl(headings, rows) {
  const content = [headings, ...rows].map(row=>row.join(',')).join('\r\n')+'\r\n';
  return URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
}
const touchDownload = csvUrl(['contact_elapsed_s','release_elapsed_s','baseline','settled','corrected','settled_samples'],runOne.touches);
el('all-readings').href = csvUrl(['elapsed_s','value'],runOne.readings);
el('all-readings').download = 'mitutoyo-run-1-readings.csv';
function median(values) {
  const sorted = [...values].sort((a,b)=>a-b);
  const middle = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
}
function summarize(rows) {
  if (!rows.length) return null;
  const base = rows.map(t=>Number(t.baseline));
  const settled = rows.map(t=>Number(t.settled));
  const corrected = rows.map(t=>Number(t.corrected));
  const size = Math.min(10,Math.max(1,Math.floor(rows.length/2)));
  const shift = values => median(values.slice(-size))-median(values.slice(0,size));
  const cycles = rows.slice(1).map((t,i)=>(Date.parse(t.started_at)-Date.parse(rows[i].started_at))/1000);
  const dwells = rows.map(t=>(Date.parse(t.released_at)-Date.parse(t.started_at))/1000);
  const changes = settled.slice(1).map((v,i)=>Math.abs(v-settled[i])).sort((a,b)=>a-b);
  const rank = .95*(changes.length-1), lower = Math.floor(rank);
  const p95 = changes.length>1 ? changes[lower]+(changes[Math.ceil(rank)]-changes[lower])*(rank-lower) : null;
  return {
    touches:rows.length, comparison_group:size, baseline_shift:shift(base),
    settled_shift:shift(settled), corrected_shift:shift(corrected),
    median_cycle_s:cycles.length ? median(cycles) : null, median_dwell_s:median(dwells),
    median_adjacent_change:changes.length ? median(changes) : null, p95_adjacent_change:p95,
    baseline_median:median(base), baseline_largest:Math.max(...base.map(Math.abs)),
    baseline_over_threshold:base.filter(v=>Math.abs(v)>=.05).length
  };
}
function refresh() {
  const releaseCount = archiveId ? touches.length : runOne.touches.filter(t=>t[1]<=position).length;
  const availableTouches = touches.slice(0,releaseCount);
  data = {
    readings:archiveId ? raw : raw.slice(0,runOne.readings.filter(r=>r[0]<=position).length),
    touches:availableTouches, telemetry:archiveId ? runOne.telemetry : summarize(availableTouches),
    thresholds:runOne.thresholds
  };
  render();
}
function frame(now) {
  if (!playing) return;
  if (lastFrame) position = Math.min(duration,position+(now-lastFrame)/1000*Number(el('speed').value));
  lastFrame = now;
  if (position >= duration) playing = false;
  if (!playing || now-lastRender >= 160) {lastRender=now;refresh();}
  if (playing) requestAnimationFrame(frame);
}
el('scrub').max = duration;
el('scrub').oninput = event=>{
  position=Number(event.target.value);zoom=undefined;hover=undefined;refresh();
};
el('run').onchange = event=>{
  archiveId=event.target.value || null;playing=false;zoom=undefined;hover=undefined;refresh();
};
el('rewind').onclick = ()=>{position=0;zoom=undefined;hover=undefined;refresh();};
el('play').onclick = ()=>{
  playing=!playing;
  if (playing) {
    if (position>=duration) position=0;
    lastFrame=0;lastRender=0;requestAnimationFrame(frame);
  }
  refresh();
};document.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>setView(button.dataset.view));
el('target').oninput=el('tolerance').oninput=render;
el('reset').onclick=()=>{zoom=undefined;draw();};
plot.onpointermove=event=>{hover=(event.offsetX-76)/(plot.clientWidth-91);draw();};
plot.onpointerleave=()=>{hover=undefined;draw();};
plot.onkeydown=event=>{
  if(!['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  hover=Math.max(0,Math.min(1,(hover ?? 0)+(event.key==='ArrowRight'?1:-1)/Math.max(1,points().length-1)));draw();
};
plot.addEventListener('wheel',event=>{
  if(!data) return;
  const rows=points(); if(rows.length<2) return;
  event.preventDefault();
  const first=Date.parse(rows[0].at),last=Date.parse(rows.at(-1).at);
  const [start,end]=zoom || [first,last];
  const f=Math.max(0,Math.min(1,(event.offsetX-76)/(plot.clientWidth-91)));
  const range=Math.min(last-first,Math.max(3000,(end-start)*(event.deltaY<0?.8:1.25)));
  const left=Math.max(first,Math.min(last-range,start+(end-start-range)*f));
  zoom=[left,left+range];draw();
},{passive:false});
new ResizeObserver(draw).observe(plot);
setView('readings');refresh();
