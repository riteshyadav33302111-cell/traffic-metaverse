/**
 * utils.js — Helper functions: pathfinding, math, geometry
 */

// ─── A* Pathfinding ────────────────────────────────────────────────────────

/**
 * A* algorithm on the road graph.
 * @param {Object} graph  - adjacency map: { nodeId: [{to, weight, edgeId}] }
 * @param {string} start  - start node id
 * @param {string} goal   - goal node id
 * @param {Object} nodes  - map of nodeId → {x, y}
 * @returns {string[]} array of node ids from start to goal, or [] if no path
 */
export function aStar(graph, start, goal, nodes) {
  if (!graph[start] || !graph[goal]) return [];
  if (start === goal) return [start];

  const heuristic = (a, b) => {
    const na = nodes[a], nb = nodes[b];
    if (!na || !nb) return 0;
    return Math.hypot(na.x - nb.x, na.y - nb.y);
  };

  const openSet = new Set([start]);
  const cameFrom = {};
  const gScore = { [start]: 0 };
  const fScore = { [start]: heuristic(start, goal) };

  const getMin = () => {
    let best = null, bestF = Infinity;
    for (const n of openSet) {
      const f = fScore[n] ?? Infinity;
      if (f < bestF) { bestF = f; best = n; }
    }
    return best;
  };

  while (openSet.size > 0) {
    const current = getMin();
    if (current === goal) return reconstructPath(cameFrom, current);

    openSet.delete(current);
    const neighbors = graph[current] || [];

    for (const { to, weight } of neighbors) {
      const tentativeG = (gScore[current] ?? Infinity) + weight;
      if (tentativeG < (gScore[to] ?? Infinity)) {
        cameFrom[to] = current;
        gScore[to] = tentativeG;
        fScore[to] = tentativeG + heuristic(to, goal);
        openSet.add(to);
      }
    }
  }
  return []; // no path
}

function reconstructPath(cameFrom, current) {
  const path = [current];
  while (cameFrom[current]) {
    current = cameFrom[current];
    path.unshift(current);
  }
  return path;
}

// ─── Geometry helpers ──────────────────────────────────────────────────────

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function lerpPoint(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function randBetween(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

export function randInt(lo, hi) {
  return Math.floor(randBetween(lo, hi + 1));
}

export function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Snap a canvas point to nearest grid intersection */
export function snapToGrid(x, y, cellSize) {
  return {
    x: Math.round(x / cellSize) * cellSize,
    y: Math.round(y / cellSize) * cellSize,
  };
}

/** Angle from point a to point b in radians */
export function angleTo(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

// ─── Color utilities ───────────────────────────────────────────────────────

/**
 * Map a congestion ratio [0..1] to a color string.
 * 0 = free flow (green), 1 = gridlock (red)
 */
export function congestionColor(ratio) {
  const r = ratio;
  const red   = Math.round(clamp(r * 2, 0, 1) * 220 + 20);
  const green = Math.round(clamp((1 - r) * 2, 0, 1) * 200 + 20);
  return `rgb(${red},${green},30)`;
}

/** Hex color with alpha */
export function hexAlpha(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// ─── Stats ─────────────────────────────────────────────────────────────────

export function average(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

export function movingAverage(history, maxLen, newVal) {
  history.push(newVal);
  if (history.length > maxLen) history.shift();
  return average(history);
}

// ─── ID generator ──────────────────────────────────────────────────────────

let _idCounter = 0;
export function newId(prefix = 'id') {
  return `${prefix}_${++_idCounter}`;
}
