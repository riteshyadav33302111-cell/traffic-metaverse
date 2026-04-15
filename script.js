/**
 * script.js — Main UI controller, rendering loop, event wiring
 */
import { SimulationEngine } from './simulation.js';
import { congestionColor, dist, newId } from './utils.js';
import { VEHICLE_TYPES, BEHAVIOR_PROFILES } from './agents.js';

// ─── Globals ───────────────────────────────────────────────────────────────

const sim = new SimulationEngine();

const canvas = document.getElementById('sim-canvas');
const ctx    = canvas.getContext('2d');
const miniCanvas = document.getElementById('minimap');
const miniCtx    = miniCanvas.getContext('2d');
const sparkCanvas = document.getElementById('sparkline-canvas');
const sparkCtx    = sparkCanvas.getContext('2d');

// Camera / viewport
let camera = { x: 0, y: 0, zoom: 1 };
let isDragging = false, dragStart = { x: 0, y: 0 }, dragCam = { x: 0, y: 0 };

// Interaction mode
let editorMode = 'select'; // 'select'|'add-node'|'add-edge'|'delete'|'accident'
let edgeStart = null; // nodeId when drawing edge
let selectedVehicleId = null;
let hoveredNodeId = null;

// Spawn preferences
let spawnType = 'car';
let spawnBehavior = 'normal';

// Log
const eventLog = [];

// ─── Canvas resize ─────────────────────────────────────────────────────────

function resizeCanvas() {
  const wrap = document.getElementById('canvas-wrap');
  canvas.width  = wrap.clientWidth;
  canvas.height = wrap.clientHeight;
  miniCanvas.width  = miniCanvas.offsetWidth;
  miniCanvas.height = miniCanvas.offsetHeight;
  sparkCanvas.width  = sparkCanvas.offsetWidth;
  sparkCanvas.height = sparkCanvas.offsetHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ─── World ↔ screen transforms ─────────────────────────────────────────────

function worldToScreen(wx, wy) {
  return {
    x: (wx - camera.x) * camera.zoom + canvas.width  / 2,
    y: (wy - camera.y) * camera.zoom + canvas.height / 2,
  };
}
function screenToWorld(sx, sy) {
  return {
    x: (sx - canvas.width  / 2) / camera.zoom + camera.x,
    y: (sy - canvas.height / 2) / camera.zoom + camera.y,
  };
}

// ─── Render ────────────────────────────────────────────────────────────────

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Background grid
  drawGrid();

  ctx.save();
  const ox = canvas.width / 2 - camera.x * camera.zoom;
  const oy = canvas.height / 2 - camera.y * camera.zoom;
  ctx.translate(ox, oy);
  ctx.scale(camera.zoom, camera.zoom);

  drawEdges();
  drawSignals();
  drawNodes();
  drawVehicles();
  drawEdgeStart();

  ctx.restore();

  renderMinimap();
  renderSparkline();
  updateAnalyticsUI();
  updateVehicleInfoPanel();
}

function drawGrid() {
  const step = 40 * camera.zoom;
  if (step < 10) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(26,45,74,0.3)';
  ctx.lineWidth = 0.5;
  const offX = ((canvas.width / 2) - camera.x * camera.zoom) % step;
  const offY = ((canvas.height / 2) - camera.y * camera.zoom) % step;
  for (let x = offX; x < canvas.width; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
  }
  for (let y = offY; y < canvas.height; y += step) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }
  ctx.restore();
}

function drawEdges() {
  for (const edge of Object.values(sim.edges)) {
    const from = sim.nodes[edge.from];
    const to   = sim.nodes[edge.to];
    if (!from || !to) continue;

    const color = edge.accident ? '#ff2d55' : edge.blocked ? '#555' : congestionColor(edge.congestion);
    const lw = Math.max(2, 3 * camera.zoom <= 1 ? 3 : 3);

    // Road shadow
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = lw + 4;
    ctx.stroke();

    // Road surface
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.setLineDash(edge.blocked ? [8, 6] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    // Direction arrow
    if (camera.zoom > 0.7) {
      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-6, -3);
      ctx.lineTo(-6, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Accident icon
    if (edge.accident) {
      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      ctx.font = `${14 / camera.zoom}px serif`;
      ctx.fillText('💥', mx - 7, my + 5);
    }

    // Flow count label
    if (camera.zoom > 1.2 && edge.vehicleCount > 0) {
      ctx.font = `${8 / camera.zoom}px 'Share Tech Mono', monospace`;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText(edge.vehicleCount, (from.x + to.x) / 2, (from.y + to.y) / 2 - 5);
    }
  }
}

function drawNodes() {
  for (const [id, node] of Object.entries(sim.nodes)) {
    const isHovered = hoveredNodeId === id;
    const isEdgeStart = edgeStart === id;

    // Node dot
    ctx.beginPath();
    ctx.arc(node.x, node.y, isHovered ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isEdgeStart ? '#ffab00' : isHovered ? '#00e5ff' : '#1a2d4a';
    ctx.fill();
    ctx.strokeStyle = isEdgeStart ? '#ffab00' : '#00e5ff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Signal indicator ring
    const sig = sim.signals[id];
    if (sig && camera.zoom > 0.5) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = sig.phase === 'green' ? 'rgba(0,255,136,0.6)' : 'rgba(255,45,85,0.6)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Label
    if (camera.zoom > 1.5) {
      ctx.font = `${8 / camera.zoom}px 'Share Tech Mono'`;
      ctx.fillStyle = 'rgba(138,160,192,0.6)';
      ctx.fillText(node.label, node.x + 8, node.y - 8);
    }
  }
}

function drawSignals() {
  for (const [nodeId, sig] of Object.entries(sim.signals)) {
    const node = sim.nodes[nodeId];
    if (!node || camera.zoom < 0.4) continue;
    const r = 4;
    const ox = node.x + 10, oy = node.y - 10;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fillStyle = sig.phase === 'green'
      ? `rgba(0,255,136,${0.4 + sig.timer * 0.1})`
      : `rgba(255,45,85,${0.4 + sig.timer * 0.1})`;
    ctx.fill();
  }
}

function drawVehicles() {
  for (const v of sim.vehicles) {
    v.draw(ctx, v.id === selectedVehicleId);
  }
}

function drawEdgeStart() {
  if (!edgeStart || editorMode !== 'add-edge') return;
  const node = sim.nodes[edgeStart];
  if (!node) return;
  ctx.beginPath();
  ctx.arc(node.x, node.y, 10, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,171,0,0.6)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
}

// ─── Minimap ───────────────────────────────────────────────────────────────

function renderMinimap() {
  const W = miniCanvas.width, H = miniCanvas.height;
  miniCtx.clearRect(0, 0, W, H);
  miniCtx.fillStyle = 'rgba(6,10,16,0.85)';
  miniCtx.fillRect(0, 0, W, H);

  // Scale world to minimap
  const allNodes = Object.values(sim.nodes);
  if (!allNodes.length) return;
  const xs = allNodes.map(n => n.x), ys = allNodes.map(n => n.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const pw = maxX - minX || 1, ph = maxY - minY || 1;
  const scale = Math.min((W - 16) / pw, (H - 16) / ph);
  const ox = (W - pw * scale) / 2 - minX * scale;
  const oy = (H - ph * scale) / 2 - minY * scale;

  const toM = (wx, wy) => ({ x: wx * scale + ox, y: wy * scale + oy });

  // Edges
  for (const e of Object.values(sim.edges)) {
    const f = sim.nodes[e.from], t = sim.nodes[e.to];
    if (!f || !t) continue;
    miniCtx.beginPath();
    miniCtx.moveTo(...Object.values(toM(f.x, f.y)));
    miniCtx.lineTo(...Object.values(toM(t.x, t.y)));
    miniCtx.strokeStyle = congestionColor(e.congestion);
    miniCtx.lineWidth = 1;
    miniCtx.stroke();
  }
  // Vehicles
  for (const v of sim.vehicles) {
    const p = toM(v.x, v.y);
    miniCtx.beginPath();
    miniCtx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    miniCtx.fillStyle = BEHAVIOR_PROFILES[v.behavior].color;
    miniCtx.fill();
  }
  // Viewport rect
  const tl = screenToWorld(0, 0), br = screenToWorld(canvas.width, canvas.height);
  const tlm = toM(tl.x, tl.y), brm = toM(br.x, br.y);
  miniCtx.strokeStyle = 'rgba(0,229,255,0.4)';
  miniCtx.lineWidth = 1;
  miniCtx.strokeRect(tlm.x, tlm.y, brm.x - tlm.x, brm.y - tlm.y);
}

// ─── Sparkline ─────────────────────────────────────────────────────────────

function renderSparkline() {
  const W = sparkCanvas.width, H = sparkCanvas.height;
  if (!W || !H) return;
  sparkCtx.clearRect(0, 0, W, H);

  const drawLine = (data, color) => {
    if (data.length < 2) return;
    const max = Math.max(...data, 0.1);
    sparkCtx.beginPath();
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * W;
      const y = H - (v / max) * (H - 4) - 2;
      i === 0 ? sparkCtx.moveTo(x, y) : sparkCtx.lineTo(x, y);
    });
    sparkCtx.strokeStyle = color;
    sparkCtx.lineWidth = 1.5;
    sparkCtx.stroke();
  };

  drawLine(sim.analytics.speedHistory, '#00e5ff');
  drawLine(sim.analytics.travelTimeHistory, '#ffab00');
}

// ─── Analytics UI ──────────────────────────────────────────────────────────

function updateAnalyticsUI() {
  setText('stat-vehicles',   sim.vehicles.length);
  setText('stat-completed',  sim.analytics.completedTrips);
  setText('stat-travel',     sim.analytics.avgTravelTime + 's');
  setText('stat-congestion', sim.analytics.congestionLevel + '%');
  setText('stat-speed',      sim.analytics.avgSpeed);
  setText('stat-wait',       sim.analytics.avgWaitTime + 's');
  setText('stat-simtime',    formatTime(sim.simTime));
  setText('stat-total',      sim.analytics.totalVehicles);

  // Congestion bar
  const fill = document.getElementById('congestion-fill');
  if (fill) {
    const c = parseFloat(sim.analytics.congestionLevel);
    fill.style.width = c + '%';
    fill.style.background = congestionColor(c / 100);
  }

  // Running status
  const dot = document.getElementById('run-status-dot');
  if (dot) {
    dot.className = 'status-dot ' + (sim.running ? '' : 'amber');
  }
  const runLabel = document.getElementById('run-status-label');
  if (runLabel) runLabel.textContent = sim.running ? 'LIVE' : 'PAUSED';
}

function updateVehicleInfoPanel() {
  const panel = document.getElementById('vehicle-info');
  if (!selectedVehicleId) { panel.classList.remove('visible'); return; }
  const v = sim.vehicles.find(v => v.id === selectedVehicleId);
  if (!v) { panel.classList.remove('visible'); selectedVehicleId = null; return; }

  panel.classList.add('visible');
  const stats = v.getStats();
  document.getElementById('vi-id').textContent = stats.id;
  document.getElementById('vi-type').textContent = `${v.vehicleType.emoji} ${stats.type}`;
  document.getElementById('vi-behavior').textContent = stats.behavior;
  document.getElementById('vi-speed').textContent = stats.speed + ' u/s';
  document.getElementById('vi-state').textContent = stats.state;
  document.getElementById('vi-travel').textContent = stats.travelTime + 's';
  document.getElementById('vi-wait').textContent = stats.waitTime + 's';
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

// ─── Main loop ─────────────────────────────────────────────────────────────

let lastTime = 0;
function loop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  sim.tick(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(ts => { lastTime = ts; loop(ts); });

// ─── Canvas mouse events ────────────────────────────────────────────────────

canvas.addEventListener('mousedown', e => {
  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    // Pan
    isDragging = true;
    dragStart = { x: e.clientX, y: e.clientY };
    dragCam = { ...camera };
    e.preventDefault();
    return;
  }
  if (e.button === 0) {
    const world = screenToWorld(e.offsetX, e.offsetY);
    handleCanvasClick(world, e);
  }
});
canvas.addEventListener('mousemove', e => {
  if (isDragging) {
    camera.x = dragCam.x - (e.clientX - dragStart.x) / camera.zoom;
    camera.y = dragCam.y - (e.clientY - dragStart.y) / camera.zoom;
    return;
  }
  const world = screenToWorld(e.offsetX, e.offsetY);
  hoveredNodeId = findNearestNode(world, 15);
});
canvas.addEventListener('mouseup', () => { isDragging = false; });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const factor = e.deltaY > 0 ? 0.9 : 1.1;
  camera.zoom = Math.max(0.2, Math.min(4, camera.zoom * factor));
}, { passive: false });

canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  const world = screenToWorld(e.offsetX, e.offsetY);
  handleRightClick(world);
});

function handleCanvasClick(world, e) {
  const wrap = document.getElementById('canvas-wrap');

  switch (editorMode) {
    case 'select': {
      // Select vehicle
      const v = findVehicleAt(world);
      if (v) { selectedVehicleId = v.id; return; }
      selectedVehicleId = null;
      break;
    }
    case 'add-node': {
      const id = sim.addNode(world.x, world.y);
      sim.addSignal(id);
      logEvent('Node added: ' + id, 'info');
      toast('Node added', 'info');
      break;
    }
    case 'add-edge': {
      const nodeId = findNearestNode(world, 20);
      if (!nodeId) return;
      if (!edgeStart) {
        edgeStart = nodeId;
        toast('Select destination node', 'info');
      } else if (edgeStart !== nodeId) {
        sim.addEdgeBetween(edgeStart, nodeId);
        logEvent(`Edge: ${edgeStart} ↔ ${nodeId}`, 'info');
        toast('Edge added', 'info');
        edgeStart = null;
      }
      break;
    }
    case 'delete': {
      const nodeId = findNearestNode(world, 15);
      if (nodeId) {
        sim.removeNode(nodeId);
        logEvent('Node removed: ' + nodeId, 'warn');
        toast('Node removed', 'warn');
        return;
      }
      const edgeId = findNearestEdge(world, 12);
      if (edgeId) {
        sim.removeEdge(edgeId);
        logEvent('Edge removed', 'warn');
        toast('Edge removed', 'warn');
      }
      break;
    }
    case 'accident': {
      const edgeId = findNearestEdge(world, 15);
      if (edgeId) {
        sim.triggerAccident(edgeId);
        logEvent('Accident triggered!', 'error');
        toast('💥 Accident triggered', 'warn');
      }
      break;
    }
    case 'closure': {
      const edgeId = findNearestEdge(world, 15);
      if (edgeId) {
        sim.toggleBlockEdge(edgeId);
        const blocked = sim.edges[edgeId]?.blocked;
        logEvent(`Road ${blocked ? 'closed' : 'opened'}`, blocked ? 'warn' : 'info');
        toast(`Road ${blocked ? 'closed 🚧' : 'opened ✓'}`, blocked ? 'warn' : 'info');
      }
      break;
    }
  }
}

function handleRightClick(world) {
  // Spawn vehicle at nearest node
  const nodeId = findNearestNode(world, 30);
  if (nodeId) {
    const nodeIds = Object.keys(sim.nodes);
    let goalId = nodeIds[Math.floor(Math.random() * nodeIds.length)];
    let tries = 0;
    while (goalId === nodeId && tries++ < 10) goalId = nodeIds[Math.floor(Math.random() * nodeIds.length)];

    const v = sim.spawnVehicle(spawnType, spawnBehavior);
    if (v) toast(`${VEHICLE_TYPES[spawnType].emoji} ${spawnType} spawned`, 'info');
  }
}

// ─── Hit testing ───────────────────────────────────────────────────────────

function findNearestNode(world, threshold) {
  let best = null, bestD = threshold;
  for (const [id, node] of Object.entries(sim.nodes)) {
    const d = dist(world, node);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

function findNearestEdge(world, threshold) {
  let best = null, bestD = threshold;
  for (const [id, edge] of Object.entries(sim.edges)) {
    const from = sim.nodes[edge.from], to = sim.nodes[edge.to];
    if (!from || !to) continue;
    const d = distPointToSegment(world, from, to);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

function distPointToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function findVehicleAt(world) {
  for (const v of sim.vehicles) {
    if (dist(world, v) < 12) return v;
  }
  return null;
}

// ─── UI controls wiring ─────────────────────────────────────────────────────

document.getElementById('btn-start').addEventListener('click', () => {
  sim.start();
  document.getElementById('btn-start').classList.add('active');
  document.getElementById('btn-pause').classList.remove('active');
  toast('Simulation started', 'info');
  logEvent('Simulation started', 'info');
});
document.getElementById('btn-pause').addEventListener('click', () => {
  sim.pause();
  document.getElementById('btn-pause').classList.add('active');
  document.getElementById('btn-start').classList.remove('active');
  toast('Simulation paused', 'warn');
  logEvent('Simulation paused', 'warn');
});
document.getElementById('btn-reset').addEventListener('click', () => {
  sim.reset();
  camera = { x: 0, y: 0, zoom: 1 };
  selectedVehicleId = null;
  edgeStart = null;
  toast('Simulation reset', 'warn');
  logEvent('Reset', 'warn');
});

// Speed slider
const speedSlider = document.getElementById('slider-speed');
const speedVal    = document.getElementById('val-speed');
speedSlider.addEventListener('input', () => {
  sim.simSpeed = parseFloat(speedSlider.value);
  speedVal.textContent = speedSlider.value + 'x';
});

// Spawn rate slider
const spawnSlider = document.getElementById('slider-spawn');
const spawnVal    = document.getElementById('val-spawn');
spawnSlider.addEventListener('input', () => {
  sim.spawnRate = parseFloat(spawnSlider.value);
  spawnVal.textContent = spawnSlider.value;
});

// Max vehicles slider
const maxVehSlider = document.getElementById('slider-maxveh');
const maxVehVal    = document.getElementById('val-maxveh');
maxVehSlider.addEventListener('input', () => {
  sim.maxVehicles = parseInt(maxVehSlider.value);
  maxVehVal.textContent = maxVehSlider.value;
});

// Signal timing slider
const sigSlider = document.getElementById('slider-signal');
const sigVal    = document.getElementById('val-signal');
sigSlider.addEventListener('input', () => {
  const dur = parseFloat(sigSlider.value);
  sigVal.textContent = dur + 's';
  for (const sig of Object.values(sim.signals)) {
    sig.greenDuration = dur;
    sig.redDuration = dur;
  }
});

// Peak mode toggle
document.getElementById('toggle-peak').addEventListener('change', e => {
  sim.peakMode = e.target.checked;
  toast(sim.peakMode ? '🏙️ Peak hour mode ON' : 'Peak hour mode OFF', 'warn');
  logEvent(`Peak mode: ${sim.peakMode}`, 'warn');
});

// Adaptive signals toggle
document.getElementById('toggle-adaptive').addEventListener('change', e => {
  sim.signalAdaptive = e.target.checked;
  toast(`Adaptive signals: ${sim.signalAdaptive ? 'ON' : 'OFF'}`, 'info');
});

// Editor mode buttons
document.querySelectorAll('[data-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    editorMode = btn.dataset.mode;
    edgeStart = null;
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('canvas-wrap').dataset.mode = editorMode;
    document.getElementById('mode-badge').textContent = editorMode.toUpperCase().replace('-', ' ');
  });
});

// Vehicle type picker
document.querySelectorAll('.vtype-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    spawnType = btn.dataset.type;
    document.querySelectorAll('.vtype-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

// Behavior select
document.getElementById('sel-behavior').addEventListener('change', e => {
  spawnBehavior = e.target.value;
});

// Spawn button
document.getElementById('btn-spawn').addEventListener('click', () => {
  const v = sim.spawnVehicle(spawnType, spawnBehavior);
  if (v) {
    toast(`${VEHICLE_TYPES[spawnType].emoji} Spawned ${spawnType} (${spawnBehavior})`, 'info');
  } else {
    toast('Max vehicles reached or no path found', 'warn');
  }
});

// Spawn 10
document.getElementById('btn-spawn10').addEventListener('click', () => {
  let count = 0;
  for (let i = 0; i < 10; i++) {
    if (sim.spawnVehicle(spawnType, spawnBehavior)) count++;
  }
  toast(`+${count} vehicles spawned`, 'info');
});

// Clear vehicles
document.getElementById('btn-clear-veh').addEventListener('click', () => {
  sim.vehicles = [];
  toast('All vehicles removed', 'warn');
});

// Accident button
document.getElementById('btn-accident').addEventListener('click', () => {
  const eid = sim.getRandomEdgeId();
  if (eid) {
    sim.triggerAccident(eid);
    toast('💥 Random accident triggered!', 'warn');
    logEvent('Random accident!', 'error');
  }
});

// Zoom controls
document.getElementById('btn-zoom-in').addEventListener('click',  () => { camera.zoom = Math.min(4,   camera.zoom * 1.3); });
document.getElementById('btn-zoom-out').addEventListener('click', () => { camera.zoom = Math.max(0.2, camera.zoom * 0.77); });
document.getElementById('btn-zoom-reset').addEventListener('click', () => { camera.zoom = 1; camera.x = 0; camera.y = 0; });

// Export
document.getElementById('btn-export').addEventListener('click', () => {
  const data = sim.exportState();
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'traffic-sim-state.json'; a.click();
  URL.revokeObjectURL(url);
  toast('State exported', 'info');
});

// Import
document.getElementById('btn-import').addEventListener('click', () => {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      sim.importState(ev.target.result);
      toast('State imported', 'info');
    };
    reader.readAsText(file);
  };
  input.click();
});

// Right panel stats toggle (right-click on canvas clears selection)
canvas.addEventListener('click', e => {
  if (editorMode === 'select') {
    const world = screenToWorld(e.offsetX, e.offsetY);
    const v = findVehicleAt(world);
    if (!v) selectedVehicleId = null;
  }
});

// ─── Toast notifications ────────────────────────────────────────────────────

function toast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type === 'warn' ? 'warn' : type === 'error' ? 'err' : ''}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

function logEvent(msg, type = 'info') {
  eventLog.unshift({ msg, type, time: formatTime(sim.simTime) });
  if (eventLog.length > 20) eventLog.pop();
  const container = document.getElementById('event-log');
  if (!container) return;
  container.innerHTML = eventLog.slice(0, 12).map(e =>
    `<div class="event-entry ${e.type}">[${e.time}] ${e.msg}</div>`
  ).join('');
}

// ─── Initial setup ──────────────────────────────────────────────────────────

// Start paused, spawn initial vehicles
for (let i = 0; i < 15; i++) sim.spawnVehicle();
toast('🚀 Traffic Metaverse ready. Press START to begin.', 'info');
logEvent('System initialised', 'info');
document.getElementById('mode-badge').textContent = 'SELECT';
