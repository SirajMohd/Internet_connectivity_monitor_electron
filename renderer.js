(function(){
  const startBtn = document.getElementById('start');
  const stopBtn = document.getElementById('stop');
  const exportBtn = document.getElementById('export');
  const clearBtn = document.getElementById('clear');
  const targetInput = document.getElementById('target');
  const continuousCheckbox = document.getElementById('continuous');
  const statusBadge = document.getElementById('status-badge');
  const lastCheck = document.getElementById('last-check');
  const lastRtt = document.getElementById('last-rtt');
  const failCount = document.getElementById('fail-count');
  const graphCanvas = document.getElementById('graphCanvas');
  let graphCtx = graphCanvas && graphCanvas.getContext ? graphCanvas.getContext('2d') : null;
  const historyList = document.getElementById('history-list');
  const dataUsageEl = document.getElementById('data-usage');
  let dataUsageBytes = 0;
  let wsClient = null;
  let latestHistory = [];

  function setStatus(state){
    statusBadge.textContent = state;
    if(state==='Online') statusBadge.style.backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--good');
    else if(state==='Unstable') statusBadge.style.backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--warn');
    else statusBadge.style.backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--bad');
  }

  startBtn.addEventListener('click', async ()=>{
    const settings = {
      target: targetInput.value,
      // interval is removed; continuous mode uses default continuousIntervalMs in prober
      timeoutMs: 5000,
      failureThreshold: 1,
      continuous: !!continuousCheckbox && continuousCheckbox.checked
    };
    await window.api.startMonitor(settings);
    setStatus('Starting...');
    startBtn.disabled = true;

    // If continuous + target is wss://, open a renderer WebSocket to provide faster detection while UI is open
    if (settings.continuous && settings.target && settings.target.startsWith('wss://')) {
      try {
        if (wsClient) wsClient.close();
        wsClient = new WebSocket(settings.target);
        wsClient.addEventListener('open', () => {
          setStatus('Online');
          // start ping loop from renderer for quick RTT
          wsClient._pingInterval = setInterval(() => {
            try {
              const msg = JSON.stringify({ type: 'echo', ts: Date.now() });
              wsClient._lastPingTs = Date.now();
              wsClient.send(msg);
            } catch (e) {}
          }, 30000);
        });
        wsClient.addEventListener('message', (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data && data.type === 'echo' && wsClient._lastPingTs) {
              const rtt = Date.now() - wsClient._lastPingTs;
              lastCheck.textContent = new Date().toISOString();
              lastRtt.textContent = rtt + ' ms';
              failCount.textContent = '0';
              setStatus('Online');
            }
          } catch (e) {
            // ignore
          }
        });
        wsClient.addEventListener('close', () => {
          setStatus('Offline');
          if (wsClient && wsClient._pingInterval) clearInterval(wsClient._pingInterval);
          wsClient = null;
        });
        wsClient.addEventListener('error', () => {
          setStatus('Unstable');
        });
      } catch (e) {
        console.warn('WS failed', e);
      }
    }
  });

  stopBtn.addEventListener('click', async ()=>{
    await window.api.stopMonitor();
    setStatus('Stopped');
    startBtn.disabled = false;
    if (wsClient) {
      try { wsClient.close(); } catch(e){}
      wsClient = null;
    }
  });

  exportBtn.addEventListener('click', async ()=>{
    const data = await window.api.exportData();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'connectivity-history.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  clearBtn.addEventListener('click', async ()=>{
    await window.api.clearHistory();
    latestHistory = [];
    drawGraph([]);
    if (historyList) historyList.innerHTML = '<em>No data yet</em>';
  });

  function renderOutages(items){
    if (!historyList) return;
    const outages = (items||[]).filter(i=>i.type==='outage').map(i=>i.data).slice().reverse();
    if (!outages || outages.length===0){ historyList.innerHTML = '<em>No outages recorded</em>'; return; }
    const rows = outages.map(o=>{
      const start = o.start_ts || o.timestamp || '';
      const end = o.end_ts || '';
      const dur = o.duration_s != null ? o.duration_s + 's' : (o.fail_count? ('failed attempts: '+o.fail_count) : '');
      return `<div style="padding:8px 0;border-bottom:1px solid #f0f0f0"><strong>Outage</strong> ${start} ${end?('&nbsp;→&nbsp;'+end):''}<div style="font-size:12px;color:#555">${dur}</div></div>`;
    }).join('\n');
    historyList.innerHTML = rows;
  }
  function drawGraph(items){
    if (!graphCtx) return;
    // items: array of history entries {type, data}
    // normalize to probe points with timestamp and success (1/0)
    const probesAll = items.filter(i => i.type === 'probe').map(i => ({
      t: new Date(i.data.timestamp).getTime(),
      ok: i.data.success ? 1 : 0,
      rtt: i.data.rtt_ms || null
    }));
    // rolling window: last 30 minutes
    const windowMs = 30 * 60 * 1000;
    const now = Date.now();
    const tMaxAll = probesAll.length ? probesAll[probesAll.length-1].t : now;
    const tWindowStart = Math.max(tMaxAll - windowMs, now - windowMs);
    const probes = probesAll.filter(p => p.t >= tWindowStart);
    // if empty, clear canvas
    const ctx = graphCtx;
    // handle device pixel ratio correctly (reset transform first)
    const DPR = window.devicePixelRatio || 1;
    const cw = graphCanvas.clientWidth;
    const ch = graphCanvas.clientHeight;
    // set canvas pixel size for crisp rendering
    graphCanvas.width = Math.floor(cw * DPR);
    graphCanvas.height = Math.floor(ch * DPR);
    // map drawing operations to CSS pixels
    ctx.setTransform(DPR,0,0,DPR,0,0);
    // clear in CSS pixel coordinates
    ctx.clearRect(0,0,cw,ch);
    if (probes.length === 0) {
      ctx.fillStyle = '#f7f8fb';
      ctx.fillRect(0,0,cw,ch);
      ctx.fillStyle = '#666';
      ctx.fillText('No data yet', 12, 20);
      return;
    }
    // compute time range
    const tMin = probes.length ? probes[0].t : tWindowStart;
    const tMax = probes.length ? probes[probes.length-1].t : (tMin + 1000);
    // layout paddings: leave extra top space for legend and bottom for labels
    const padding = 12; // side padding
    const topPadding = 28; // reserve space for legend/title
    const bottomPadding = 28; // reserve space for x-axis labels
    const rightMargin = 72; // reserve space for RTT axis labels
    const innerW = cw - padding*2 - rightMargin;
    const innerH = ch - topPadding - bottomPadding;
    // legend positioning (used later)
    const legendX = padding;
    const legendY = topPadding - 18; // place legend in the reserved top area
    const boxSize = 10;

    // draw baseline grid
    ctx.strokeStyle = '#eee';
    ctx.beginPath();
    for (let i=0;i<=4;i++){
      const y = topPadding + (innerH/4)*i;
      ctx.moveTo(padding,y);
      ctx.lineTo(padding+innerW,y);
    }
    ctx.stroke();

    // map function
    const xFor = (t) => padding + ((t - tMin) / Math.max(1, tMax - tMin)) * innerW;
    const yFor = (ok) => topPadding + innerH * (1 - ok); // ok=1 -> top, ok=0 -> bottom

    // draw segments colored by status of start point
    for (let i=0;i<probes.length-1;i++){
      const p0 = probes[i];
      const p1 = probes[i+1];
      const x0 = xFor(p0.t);
      const x1 = xFor(p1.t);
      const y0 = yFor(p0.ok);
      const y1 = yFor(p1.ok);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineWidth = 2;
      ctx.strokeStyle = p0.ok ? getComputedStyle(document.documentElement).getPropertyValue('--good') : getComputedStyle(document.documentElement).getPropertyValue('--bad');
      ctx.stroke();
    }
    // draw small circles for points
    for (let i=0;i<probes.length;i++){
      const p = probes[i];
      const x = xFor(p.t);
      const y = yFor(p.ok);
      ctx.beginPath();
      ctx.arc(x,y,3,0,Math.PI*2);
      ctx.fillStyle = p.ok ? getComputedStyle(document.documentElement).getPropertyValue('--good') : getComputedStyle(document.documentElement).getPropertyValue('--bad');
      ctx.fill();
    }
    // Draw RTT line (blue) on secondary axis (right). compute max RTT for scale
    const rtts = probes.map(p => p.rtt).filter(r => r != null);
    const foundMax = rtts.length ? Math.max(...rtts) : 100;
    const maxRtt = Math.max(100, Math.min(foundMax, 1000)); // cap RTT scale between 100 and 1000ms
    const rttTop = topPadding; // smaller RTT near top
    const rttBottom = topPadding + innerH; // larger RTT near bottom
    const rttFor = (r) => {
      if (r == null) return null;
      const frac = Math.min(1, r / maxRtt);
      return rttTop + frac * (rttBottom - rttTop);
    };
    // draw RTT polyline
    ctx.beginPath();
    let moved = false;
    for (let i=0;i<probes.length;i++){
      const p = probes[i];
      if (p.rtt == null) { moved = false; continue; }
      const x = xFor(p.t);
      const yR = rttFor(p.rtt);
      if (!moved) { ctx.moveTo(x, yR); moved = true; }
      else ctx.lineTo(x, yR);
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#2b87ff';
    ctx.stroke();
    // right-side RTT axis labels
    ctx.fillStyle = '#666';
    ctx.font = '11px sans-serif';
    const axisX = padding + innerW + 12;
    const steps = 3;
    for (let i=0;i<=steps;i++){
      const frac = i/steps;
      const val = Math.round((1-frac) * maxRtt);
      const y = topPadding + frac * (innerH);
      ctx.fillText(val + ' ms', axisX, y+4);
    }
    // X-axis labels (start, mid, end)
    ctx.fillStyle = '#666';
    ctx.font = '12px sans-serif';
    const fmt = (ts) => {
      const d = new Date(ts);
      return d.toLocaleTimeString();
    };
    const labelY = topPadding + innerH + 18;
    const lbls = [tMin, Math.round((tMin + tMax)/2), tMax];
    ctx.fillText(fmt(lbls[0]), padding, labelY);
    const midX = padding + innerW/2 - ctx.measureText(fmt(lbls[1])).width/2;
    ctx.fillText(fmt(lbls[1]), midX, labelY);
    const endText = fmt(lbls[2]);
    const endX = padding + innerW - ctx.measureText(endText).width;
    ctx.fillText(endText, endX, labelY);

    // legend (Good / Down / RTT)
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--good');
    ctx.fillRect(legendX, legendY, boxSize, boxSize);
    ctx.fillStyle = '#222';
    ctx.fillText(' Good', legendX + boxSize + 6, legendY + boxSize);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bad');
    ctx.fillRect(legendX + 80, legendY, boxSize, boxSize);
    ctx.fillStyle = '#222';
    ctx.fillText(' Down', legendX + 80 + boxSize + 6, legendY + boxSize);
    // Blue RTT legend entry
    ctx.fillStyle = '#2b87ff';
    ctx.fillRect(legendX + 160, legendY, boxSize, boxSize);
    ctx.fillStyle = '#222';
    ctx.fillText(' RTT (ms)', legendX + 160 + boxSize + 6, legendY + boxSize);
  }

  window.api.onProbeEvent((p)=>{
    lastCheck.textContent = p.timestamp;
    lastRtt.textContent = p.rtt_ms ? (p.rtt_ms + ' ms') : '-';
    failCount.textContent = p.success ? '0' : (parseInt(failCount.textContent || '0',10) + 1);
    const status = p.success ? 'Online' : 'Unstable';
    setStatus(status);
    // update displayed data usage incrementally if probe carries bytes estimate
    try {
      if (p && typeof p.bytes === 'number' && isFinite(p.bytes)) {
        dataUsageBytes += p.bytes;
        if (dataUsageEl) dataUsageEl.textContent = (dataUsageBytes / (1024*1024)).toFixed(2) + ' MB';
      }
    } catch (e) {}
    // fetch history and update graph
    window.api.getHistory().then(items => { latestHistory = items; drawGraph(items); renderOutages(items); });
  });

  window.api.onOutageEvent((o)=>{
    // refresh history and update graph
    window.api.getHistory().then(items => { latestHistory = items; drawGraph(items); renderOutages(items); });
  });

  // initial load
  window.api.getHistory().then(items => { latestHistory = items; drawGraph(items); renderOutages(items); });

  // initial data usage read from main process
  if (window.api.getDataUsage) {
    window.api.getDataUsage().then(obj => {
      try {
        if (obj && typeof obj.bytes === 'number') {
          dataUsageBytes = obj.bytes;
          if (dataUsageEl) dataUsageEl.textContent = (dataUsageBytes / (1024*1024)).toFixed(2) + ' MB';
        }
      } catch (e) {}
    }).catch(()=>{});
  }

  // Tooltip handling - show nearest probe info on hover
  const tooltip = document.getElementById('tooltip');
  const graphContainer = document.getElementById('graphContainer');
  if (graphCanvas && tooltip && graphContainer) {
    graphCanvas.addEventListener('mousemove', (ev) => {
      const rect = graphCanvas.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      // rebuild probes from latestHistory (same logic as drawGraph)
      const probesAll = latestHistory.filter(i => i.type === 'probe').map(i => ({ t: new Date(i.data.timestamp).getTime(), ok: i.data.success ? 1 : 0, rtt: i.data.rtt_ms || null, raw: i.data }));
      if (probesAll.length === 0) { tooltip.style.display = 'none'; return; }
      const tMaxAll = probesAll[probesAll.length-1].t;
      const windowMs = 30 * 60 * 1000;
      const tWindowStart = Math.max(tMaxAll - windowMs, Date.now() - windowMs);
      const probes = probesAll.filter(p => p.t >= tWindowStart);
      if (probes.length === 0) { tooltip.style.display = 'none'; return; }
      const tMin = probes[0].t;
      const tMax = probes[probes.length-1].t;
      const padding = 12;
      const rightMargin = 72;
      const innerW = graphCanvas.clientWidth - padding*2 - rightMargin;
      // find nearest by time from x position
      const clickedT = tMin + ((x - padding) / innerW) * Math.max(1, tMax - tMin);
      let nearest = null; let nearestD = Infinity;
      for (const p of probes) {
        const d = Math.abs(p.t - clickedT);
        if (d < nearestD) { nearestD = d; nearest = p; }
      }
      if (!nearest) { tooltip.style.display = 'none'; return; }
      // position tooltip
      const tipX = Math.min(rect.width - 10, Math.max(10, x + 10));
      const tipY = Math.max(10, y + 10);
      tooltip.style.left = tipX + 'px';
      tooltip.style.top = tipY + 'px';
      tooltip.style.display = 'block';
      const ts = new Date(nearest.t).toLocaleString();
      const status = nearest.ok ? 'Online' : 'Down';
      const rttText = nearest.rtt != null ? nearest.rtt + ' ms' : '—';
      tooltip.innerHTML = `<div><strong>${status}</strong></div><div style="font-size:12px;color:#444">${ts}</div><div style="font-size:12px;color:#444">RTT: ${rttText}</div>`;
    });
    graphCanvas.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
  }
})();
