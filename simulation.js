/**
 * simulation.js — Core simulation engine
 * Manages the road graph, agents, signals, and events.
 */
import { aStar, pickRandom, randBetween, randInt, newId, congestionColor, dist } from './utils.js';
import { VehicleAgent, BEHAVIOR_PROFILES, VEHICLE_TYPES } from './agents.js';

// ─── Default city layout ───────────────────────────────────────────────────

const GRID_COLS = 7;
const GRID_ROWS = 6;
const CELL_W = 110;
const CELL_H = 90;
const OFFSET_X = 60;
const OFFSET_Y = 60;

export class SimulationEngine {
  constructor() {
    // Graph data
    this.nodes = {};   // id → {id, x, y, label}
    this.edges = {};   // id → {id, from, to, weight, blocked, accident, congestion}
    this.signals = {}; // nodeId → {phase, timer, greenDuration, redDuration, adaptive}

    // Agents
    this.vehicles = [];
    this.vehicleHistory = []; // completed trips

    // Simulation state
    this.running = false;
    this.tickCount = 0;
    this.simTime = 0;  // seconds of sim time
    this.simSpeed = 1.0;

    // Settings
    this.maxVehicles = 120;
    this.spawnRate = 0.3; // vehicles/tick probability
    this.peakMode = false;
    this.signalAdaptive = true;

    // Analytics
    this.analytics = {
      avgTravelTime: 0,
      avgWaitTime: 0,
      totalVehicles: 0,
      completedTrips: 0,
      avgSpeed: 0,
      congestionLevel: 0,
      travelTimeHistory: [],
      speedHistory: [],
    };

    // Build default city
    this._buildDefaultGrid();
    this._initSignals();
  }

  // ─── Graph construction ────────────────────────────────────────────────

  _buildDefaultGrid() {
    // Create grid nodes
    for (let row = 0; row < GRID_ROWS; row++) {
      for (let col = 0; col < GRID_COLS; col++) {
        const id = `n_${row}_${col}`;
        this.nodes[id] = {
          id,
          x: OFFSET_X + col * CELL_W,
          y: OFFSET_Y + row * CELL_H,
          row, col,
          label: `(${col},${row})`,
        };
      }
    }
    // Connect horizontally and vertically
    for (let row = 0; row < GRID_ROWS; row++) {
      for (let col = 0; col < GRID_COLS; col++) {
        const fromId = `n_${row}_${col}`;
        // Right
        if (col + 1 < GRID_COLS) {
          this._addEdge(fromId, `n_${row}_${col + 1}`);
          this._addEdge(`n_${row}_${col + 1}`, fromId);
        }
        // Down
        if (row + 1 < GRID_ROWS) {
          this._addEdge(fromId, `n_${row + 1}_${col}`);
          this._addEdge(`n_${row + 1}_${col}`, fromId);
        }
      }
    }
  }

  _addEdge(fromId, toId, weight = null) {
    const from = this.nodes[fromId];
    const to = this.nodes[toId];
    if (!from || !to) return null;
    const w = weight ?? dist(from, to);
    const id = newId('e');
    this.edges[id] = {
      id, from: fromId, to: toId,
      weight: w,
      blocked: false,
      accident: false,
      congestion: 0,
      flowCount: 0,
      vehicleCount: 0,
    };
    return id;
  }

  addNode(x, y) {
    const id = newId('n');
    this.nodes[id] = { id, x, y, label: id };
    return id;
  }

  removeNode(nodeId) {
    delete this.nodes[nodeId];
    delete this.signals[nodeId];
    for (const [eid, edge] of Object.entries(this.edges)) {
      if (edge.from === nodeId || edge.to === nodeId) {
        delete this.edges[eid];
      }
    }
    // Remove vehicles heading for this node
    this.vehicles = this.vehicles.filter(v =>
      v.goalNodeId !== nodeId && v.startNodeId !== nodeId
    );
  }

  addEdgeBetween(fromId, toId) {
    const e1 = this._addEdge(fromId, toId);
    const e2 = this._addEdge(toId, fromId);
    return { e1, e2 };
  }

  removeEdge(edgeId) {
    delete this.edges[edgeId];
  }

  toggleBlockEdge(edgeId) {
    if (this.edges[edgeId]) {
      this.edges[edgeId].blocked = !this.edges[edgeId].blocked;
    }
  }

  triggerAccident(edgeId) {
    if (this.edges[edgeId]) {
      this.edges[edgeId].accident = true;
      this.edges[edgeId].blocked = true;
      // Auto-clear after 20s
      setTimeout(() => {
        if (this.edges[edgeId]) {
          this.edges[edgeId].accident = false;
          this.edges[edgeId].blocked = false;
        }
      }, 20000 / this.simSpeed);
    }
  }

  // ─── Signals ───────────────────────────────────────────────────────────

  _initSignals() {
    // Place signals at every intersection (all grid nodes)
    for (const nodeId of Object.keys(this.nodes)) {
      this._createSignal(nodeId);
    }
  }

  _createSignal(nodeId, greenDur = 4, redDur = 4) {
    this.signals[nodeId] = {
      nodeId,
      phase: Math.random() < 0.5 ? 'green' : 'red',
      timer: randBetween(0, greenDur),
      greenDuration: greenDur,
      redDuration: redDur,
      queueLength: 0,
    };
  }

  addSignal(nodeId) {
    this._createSignal(nodeId);
  }

  removeSignal(nodeId) {
    delete this.signals[nodeId];
  }

  _updateSignals(dt) {
    for (const sig of Object.values(this.signals)) {
      sig.timer -= dt;

      // Adaptive: measure queue at this node
      if (this.signalAdaptive) {
        sig.queueLength = this.vehicles.filter(v =>
          v.waitingAtSignal &&
          v.path[v.currentPathIndex + 1] === sig.nodeId
        ).length;

        // Extend green if heavy queue
        if (sig.phase === 'green' && sig.queueLength > 4 && sig.timer > 0) {
          sig.timer += dt * 0.5; // slow down countdown
        }
        // Shorten red if no queue on red side
        if (sig.phase === 'red' && sig.queueLength === 0 && sig.timer < 1) {
          sig.timer = 0;
        }
      }

      if (sig.timer <= 0) {
        if (sig.phase === 'green') {
          sig.phase = 'red';
          sig.timer = sig.redDuration;
        } else {
          sig.phase = 'green';
          sig.timer = sig.greenDuration;
        }
      }
    }
  }

  // ─── Graph adjacency (live) ────────────────────────────────────────────

  _buildGraph() {
    const graph = {};
    for (const nodeId of Object.keys(this.nodes)) graph[nodeId] = [];
    for (const edge of Object.values(this.edges)) {
      if (edge.blocked) continue;
      const w = edge.weight * (1 + edge.congestion * 2); // penalise congested roads
      if (!graph[edge.from]) graph[edge.from] = [];
      graph[edge.from].push({ to: edge.to, weight: w, edgeId: edge.id });
    }
    return graph;
  }

  // ─── Vehicle spawning ──────────────────────────────────────────────────

  spawnVehicle(type = null, behavior = null) {
    if (this.vehicles.length >= this.maxVehicles) return null;

    const nodeIds = Object.keys(this.nodes);
    if (nodeIds.length < 2) return null;

    const startId = pickRandom(nodeIds);
    let goalId = pickRandom(nodeIds);
    let tries = 0;
    while (goalId === startId && tries++ < 10) goalId = pickRandom(nodeIds);

    const graph = this._buildGraph();
    const path = aStar(graph, startId, goalId, this.nodes);
    if (path.length < 2) return null;

    const t = type || pickRandom(['car', 'car', 'car', 'bus', 'truck']);
    const b = behavior || pickRandom(['aggressive', 'normal', 'normal', 'cautious']);

    const v = new VehicleAgent({
      startNode: this.nodes[startId],
      goalNode: this.nodes[goalId],
      behavior: b,
      type: t,
    });

    // Map path to edges
    const edges = [];
    for (let i = 0; i < path.length - 1; i++) {
      const from = path[i], to = path[i + 1];
      const edge = Object.values(this.edges).find(e =>
        e.from === from && e.to === to && !e.blocked
      );
      edges.push(edge?.id || null);
    }
    v.setPath(path, edges);
    v.x = this.nodes[startId].x;
    v.y = this.nodes[startId].y;

    this.vehicles.push(v);
    this.analytics.totalVehicles++;
    return v;
  }

  removeVehicle(vehicleId) {
    this.vehicles = this.vehicles.filter(v => v.id !== vehicleId);
  }

  // ─── Main tick ─────────────────────────────────────────────────────────

  tick(dt) {
    if (!this.running) return;

    const scaledDt = dt * this.simSpeed;
    this.simTime += scaledDt;
    this.tickCount++;

    // Update signals
    this._updateSignals(scaledDt);

    // Auto-spawn
    const spawnProb = this.peakMode ? this.spawnRate * 2.5 : this.spawnRate;
    if (Math.random() < spawnProb && this.vehicles.length < this.maxVehicles) {
      this.spawnVehicle();
    }

    // Build graph once per tick
    const graph = this._buildGraph();

    // Update vehicles
    const env = { nodes: this.nodes, edges: this.edges, signals: this.signals, vehicles: this.vehicles };

    for (const v of this.vehicles) {
      // Re-route if blocked
      if ((v.state === 'blocked' || v.waitingAtSignal) && this.tickCount % 60 === 0) {
        const path = aStar(graph, this.nodes[v.path[v.currentPathIndex]]?.id ?? v.startNodeId, v.goalNodeId, this.nodes);
        if (path.length > 1) {
          const edges = [];
          for (let i = 0; i < path.length - 1; i++) {
            const edge = Object.values(this.edges).find(e =>
              e.from === path[i] && e.to === path[i + 1] && !e.blocked
            );
            edges.push(edge?.id || null);
          }
          v.path = path;
          v.pathEdges = edges;
          v.currentPathIndex = 0;
        }
      }
      v.update(env, dt, this.simSpeed);
    }

    // Remove arrived vehicles, collect stats
    const arrived = this.vehicles.filter(v => v.state === 'arrived');
    for (const v of arrived) {
      if (v.travelTime > 0) {
        this.vehicleHistory.push(v.getStats());
        if (this.vehicleHistory.length > 200) this.vehicleHistory.shift();
      }
    }
    this.vehicles = this.vehicles.filter(v => v.state !== 'arrived');

    // Update edge congestion
    this._updateEdgeCongestion();

    // Update analytics
    this._updateAnalytics();
  }

  _updateEdgeCongestion() {
    // Reset counts
    for (const e of Object.values(this.edges)) {
      e.vehicleCount = 0;
    }
    for (const v of this.vehicles) {
      const eid = v.getCurrentEdgeId();
      if (eid && this.edges[eid]) {
        this.edges[eid].vehicleCount++;
        this.edges[eid].flowCount = (this.edges[eid].flowCount || 0) + 1;
      }
    }
    // Compute congestion ratio
    for (const e of Object.values(this.edges)) {
      const capacity = Math.max(1, Math.floor(e.weight / 20));
      e.congestion = Math.min(1, e.vehicleCount / capacity);
    }
  }

  _updateAnalytics() {
    const recent = this.vehicleHistory.slice(-50);
    const allTimes = recent.map(v => parseFloat(v.travelTime));
    const allWaits = recent.map(v => parseFloat(v.waitTime));

    this.analytics.avgTravelTime = allTimes.length ? (allTimes.reduce((a, b) => a + b, 0) / allTimes.length).toFixed(1) : 0;
    this.analytics.avgWaitTime = allWaits.length ? (allWaits.reduce((a, b) => a + b, 0) / allWaits.length).toFixed(1) : 0;
    this.analytics.completedTrips = this.vehicleHistory.length;

    const speeds = this.vehicles.map(v => v.speed);
    this.analytics.avgSpeed = speeds.length ?
      (speeds.reduce((a, b) => a + b, 0) / speeds.length).toFixed(2) : 0;

    const congest = Object.values(this.edges).map(e => e.congestion);
    this.analytics.congestionLevel = congest.length ?
      (congest.reduce((a, b) => a + b, 0) / congest.length * 100).toFixed(1) : 0;

    // Rolling history
    this.analytics.speedHistory.push(parseFloat(this.analytics.avgSpeed));
    if (this.analytics.speedHistory.length > 60) this.analytics.speedHistory.shift();
    this.analytics.travelTimeHistory.push(parseFloat(this.analytics.avgTravelTime));
    if (this.analytics.travelTimeHistory.length > 60) this.analytics.travelTimeHistory.shift();
  }

  // ─── State export / import ─────────────────────────────────────────────

  exportState() {
    return JSON.stringify({
      nodes: this.nodes,
      edges: this.edges,
      signals: this.signals,
      analytics: this.analytics,
      vehicleHistory: this.vehicleHistory,
      simTime: this.simTime,
    }, null, 2);
  }

  importState(jsonStr) {
    try {
      const state = JSON.parse(jsonStr);
      this.nodes = state.nodes || {};
      this.edges = state.edges || {};
      this.signals = state.signals || {};
      this.analytics = { ...this.analytics, ...state.analytics };
      this.vehicleHistory = state.vehicleHistory || [];
      this.simTime = state.simTime || 0;
      this.vehicles = [];
    } catch (e) {
      console.error('Import failed:', e);
    }
  }

  reset() {
    this.vehicles = [];
    this.vehicleHistory = [];
    this.tickCount = 0;
    this.simTime = 0;
    this.analytics = {
      avgTravelTime: 0, avgWaitTime: 0,
      totalVehicles: 0, completedTrips: 0,
      avgSpeed: 0, congestionLevel: 0,
      travelTimeHistory: [], speedHistory: [],
    };
    this.nodes = {};
    this.edges = {};
    this.signals = {};
    this._buildDefaultGrid();
    this._initSignals();
  }

  // ─── Convenience ───────────────────────────────────────────────────────

  start()  { this.running = true; }
  pause()  { this.running = false; }
  toggle() { this.running = !this.running; }

  getNodeIds() { return Object.keys(this.nodes); }
  getEdgeIds() { return Object.keys(this.edges); }

  getRandomEdgeId() {
    const ids = Object.keys(this.edges);
    return ids[Math.floor(Math.random() * ids.length)];
  }
}
