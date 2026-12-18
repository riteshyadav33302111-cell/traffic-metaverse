/**
 * agents.js — Vehicle agent definitions and behavior logic
 */
import { dist, lerpPoint, clamp, randBetween, pickRandom, angleTo, newId } from './utils.js';

// ─── Behavior profiles ─────────────────────────────────────────────────────

export const BEHAVIOR_PROFILES = {
  aggressive: {
    maxSpeed: 3.8,
    acceleration: 0.18,
    deceleration: 0.25,
    followDistance: 18,
    reactionTime: 0.5,
    signalObedience: 0.75,
    color: '#ff4444',
  },
  normal: {
    maxSpeed: 2.6,
    acceleration: 0.10,
    deceleration: 0.18,
    followDistance: 28,
    reactionTime: 0.8,
    signalObedience: 0.95,
    color: '#44aaff',
  },
  cautious: {
    maxSpeed: 1.8,
    acceleration: 0.06,
    deceleration: 0.22,
    followDistance: 40,
    reactionTime: 1.2,
    signalObedience: 1.0,
    color: '#44ff88',
  },
};

// Vehicle type size/weight multipliers
export const VEHICLE_TYPES = {
  car:   { label: 'Car',   size: 8,  speedMult: 1.0, emoji: '🚗' },
  bus:   { label: 'Bus',   size: 14, speedMult: 0.6, emoji: '🚌' },
  truck: { label: 'Truck', size: 12, speedMult: 0.7, emoji: '🚛' },
};

// ─── Agent class ───────────────────────────────────────────────────────────

export class VehicleAgent {
  /**
   * @param {Object} opts
   * @param {Object} opts.startNode  - {id, x, y}
   * @param {Object} opts.goalNode   - {id, x, y}
   * @param {string} opts.behavior   - 'aggressive'|'normal'|'cautious'
   * @param {string} opts.type       - 'car'|'bus'|'truck'
   */
  constructor({ startNode, goalNode, behavior = 'normal', type = 'car' }) {
    this.id = newId('v');
    this.type = type;
    this.behavior = behavior;
    this.profile = BEHAVIOR_PROFILES[behavior];
    this.vehicleType = VEHICLE_TYPES[type];

    // Position & movement
    this.x = startNode.x;
    this.y = startNode.y;
    this.speed = 0;
    this.angle = 0;
    this.targetX = startNode.x;
    this.targetY = startNode.y;

    // Path
    this.startNodeId = startNode.id;
    this.goalNodeId = goalNode.id;
    this.path = []; // array of node ids
    this.pathEdges = []; // edge ids along path
    this.currentPathIndex = 0; // which node we're heading toward
    this.distanceTraveled = 0;

    // Timing
    this.spawnTime = performance.now();
    this.travelTime = 0;
    this.waitTime = 0;
    this.age = 0; // ticks alive

    // State
    this.state = 'moving'; // 'moving' | 'waiting' | 'arrived' | 'blocked'
    this.waitingAtSignal = false;
    this.blockedBy = null; // id of vehicle ahead

    // Stats per edge (for heatmap)
    this.currentEdgeId = null;

    // Trail for rendering
    this.trail = [];
    this.maxTrail = 6;
  }

  /** Set a pre-computed path (array of node ids) */
  setPath(path, edges) {
    this.path = path;
    this.pathEdges = edges || [];
    this.currentPathIndex = 0;
    if (path.length > 1) {
      this.state = 'moving';
    }
  }

  /** Get the node id this vehicle is currently heading toward */
  getNextNodeId() {
    return this.path[this.currentPathIndex + 1] || null;
  }

  /** Get current edge id */
  getCurrentEdgeId() {
    return this.pathEdges[this.currentPathIndex] || null;
  }

  /**
   * Main update tick.
   * @param {Object} env - environment reference (nodes, edges, signals, vehicles)
   * @param {number} dt  - delta time (seconds)
   * @param {number} simSpeed - speed multiplier
   */
  update(env, dt, simSpeed) {
    if (this.state === 'arrived') return;
    this.age++;
    this.travelTime += dt;

    if (!this.path.length || this.currentPathIndex >= this.path.length - 1) {
      this.state = 'arrived';
      return;
    }

    const nextNodeId = this.path[this.currentPathIndex + 1];
    const nextNode = env.nodes[nextNodeId];
    if (!nextNode) { this.state = 'arrived'; return; }

    const dx = nextNode.x - this.x;
    const dy = nextNode.y - this.y;
    const distToNext = Math.hypot(dx, dy);

    // Face target
    if (distToNext > 0.5) {
      this.angle = Math.atan2(dy, dx);
    }

    // ── Signal check ──────────────────────────────────────────────────────
    const signal = env.signals[nextNodeId];
    const distToSignal = distToNext;
    const shouldStop = signal &&
      signal.phase === 'red' &&
      distToSignal < 35 &&
      Math.random() < this.profile.signalObedience;

    if (shouldStop) {
      this.waitingAtSignal = true;
      this.waitTime += dt;
      this._decelerate(dt);
      this.state = 'waiting';
      this._move(dt, simSpeed);
      return;
    } else {
      this.waitingAtSignal = false;
    }

    // ── Leader/follower: find vehicle ahead on same edge ──────────────────
    const edgeId = this.getCurrentEdgeId();
    const leader = this._findLeader(env.vehicles, edgeId, nextNode);
    const followDist = this.profile.followDistance * this.vehicleType.size / 8;

    if (leader && dist(this, leader) < followDist) {
      this.blockedBy = leader.id;
      this.waitTime += dt;
      // Match leader speed, decelerate if too close
      const gap = dist(this, leader) - this.vehicleType.size;
      if (gap < followDist * 0.4) {
        this._decelerate(dt, 1.5);
      } else {
        // Gradually match
        const targetSpd = leader.speed * 0.9;
        if (this.speed > targetSpd) this._decelerate(dt, 0.5);
        else this._accelerate(dt);
      }
      this.state = 'blocked';
    } else {
      this.blockedBy = null;
      this._accelerate(dt);
      this.state = 'moving';
    }

    // ── Advance along path ────────────────────────────────────────────────
    this.currentEdgeId = edgeId;
    this._move(dt, simSpeed);

    // Reached next node?
    if (dist(this, nextNode) < 5) {
      this.x = nextNode.x;
      this.y = nextNode.y;
      this.currentPathIndex++;
      if (this.currentPathIndex >= this.path.length - 1) {
        this.state = 'arrived';
      }
    }

    // Trail
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > this.maxTrail) this.trail.shift();
  }

  _findLeader(vehicles, edgeId, nextNode) {
    let closest = null, closestDist = Infinity;
    for (const v of vehicles) {
      if (v.id === this.id || v.state === 'arrived') continue;
      if (v.getCurrentEdgeId() !== edgeId) continue;
      const d = dist(this, v);
      // Must be ahead (closer to next node)
      const vToNode = dist(v, nextNode);
      const meToNode = dist(this, nextNode);
      if (vToNode < meToNode && d < closestDist) {
        closestDist = d;
        closest = v;
      }
    }
    return closest;
  }

  _accelerate(dt) {
    const maxSpd = this.profile.maxSpeed * this.vehicleType.speedMult;
    this.speed = clamp(
      this.speed + this.profile.acceleration * dt * 60,
      0,
      maxSpd
    );
  }

  _decelerate(dt, factor = 1) {
    this.speed = clamp(
      this.speed - this.profile.deceleration * factor * dt * 60,
      0,
      this.speed
    );
  }

  _move(dt, simSpeed) {
    const step = this.speed * simSpeed;
    this.x += Math.cos(this.angle) * step;
    this.y += Math.sin(this.angle) * step;
    this.distanceTraveled += step;
  }

  /** Draw vehicle on canvas */
  draw(ctx, selected = false) {
    const { size } = this.vehicleType;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);

    // Trail
    if (this.trail.length > 1) {
      ctx.save();
      ctx.rotate(-this.angle);
      ctx.translate(-this.x, -this.y);
      for (let i = 1; i < this.trail.length; i++) {
        const alpha = (i / this.trail.length) * 0.18;
        ctx.beginPath();
        ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
        ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shadow
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 4;

    // Body
    ctx.fillStyle = selected ? '#fff' : this.profile.color;
    ctx.beginPath();
    ctx.roundRect(-size, -size * 0.5, size * 2, size, size * 0.35);
    ctx.fill();

    // Windshield
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(size * 0.1, -size * 0.35, size * 0.6, size * 0.7);

    // Headlights
    ctx.fillStyle = '#ffee88';
    ctx.fillRect(size * 0.75, -size * 0.4, size * 0.22, size * 0.28);
    ctx.fillRect(size * 0.75, size * 0.12, size * 0.22, size * 0.28);

    // Tail lights
    ctx.fillStyle = '#ff2222';
    ctx.fillRect(-size * 0.95, -size * 0.4, size * 0.2, size * 0.28);
    ctx.fillRect(-size * 0.95, size * 0.12, size * 0.2, size * 0.28);

    ctx.shadowBlur = 0;
    ctx.restore();

    // Selection ring
    if (selected) {
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.beginPath();
      ctx.arc(0, 0, size + 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  getStats() {
    return {
      id: this.id,
      type: this.type,
      behavior: this.behavior,
      speed: this.speed.toFixed(2),
      state: this.state,
      travelTime: this.travelTime.toFixed(1),
      waitTime: this.waitTime.toFixed(1),
      distanceTraveled: this.distanceTraveled.toFixed(0),
    };
  }
}
