# 🚦 AI Traffic Metaverse — Agent-Based Urban Simulation Platform

A full-stack, browser-based AI simulation tool for modeling urban transportation systems using an agent-based approach. Roads form a live graph network, vehicles act as autonomous agents, and traffic behavior emerges purely from decentralized interactions — no hardcoded congestion patterns.

![Platform](https://img.shields.io/badge/Platform-Browser-blue?style=flat-square)
![Language](https://img.shields.io/badge/Language-JavaScript%20ES6-yellow?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)
![Status](https://img.shields.io/badge/Status-Live-brightgreen?style=flat-square)

---

## 🌐 Live Demo

👉 [Click here to open the simulation](https://riteshyadav33302111-cell.github.io/traffic-metaverse/)

---

## 🎥 Preview

> Real-time vehicle agents navigating a dynamic city grid with emergent traffic jams, adaptive signals, and live analytics.

---

## 🧠 Core Concept

This platform simulates an urban traffic environment where:

- Roads are structured as a **directed graph network**
- Vehicles are **autonomous agents** with independent goals and behaviors
- **Traffic jams, bottlenecks, and flow breakdowns emerge** from agent density, speed variation, and signal delays
- No traffic patterns are hardcoded — everything is emergent

---

## ✨ Features

### 🚗 Autonomous Vehicle Agents
- 3 vehicle types: **Car, Bus, Truck** (different sizes and speeds)
- 3 behavior profiles: **Aggressive, Normal, Cautious**
- Each agent has: speed, destination, current position, behavior type
- **A\* pathfinding** for route calculation
- **Leader-follower collision avoidance**
- **Traffic signal obedience** (with behavior-based compliance rates)
- Dynamic **re-routing** around blocked roads

### 🌐 Road Network Editor
- Live 7×6 grid city map (fully editable)
- Add / remove **nodes** (intersections)
- Add / remove **edges** (roads)
- Toggle **road closures** by clicking roads
- Trigger **accidents** on any road segment (auto-clears after 20s)

### 🔁 Emergent Traffic Behavior
- Traffic jams arise organically from agent density
- Congestion **heatmap** color-codes roads in real time (green → free flow, red → gridlock)
- **Flow breakdown** and bottleneck formation visible live

### 🌦️ Dynamic Environment
- **Peak hour mode** — doubles spawn rate
- Adjustable **signal timing** (1s – 15s)
- Random or manually triggered **accidents**
- Manual **road closures**

### 🧠 Adaptive Traffic Signals
- Signals automatically **extend green phase** when queues are long
- Signals **shorten red phase** when no vehicles are waiting
- Toggle adaptive mode on/off in real time

### 📊 Live Analytics Dashboard
- Active vehicle count
- Average travel time
- Average wait time
- Congestion level (%)
- Completed trips
- Real-time **sparkline charts** for speed and travel time
- Per-vehicle **intel panel** (click any vehicle)

### 🎮 Interactive Controls
- Start / Pause / Reset simulation
- Adjustable simulation speed (0.1x – 5x)
- Spawn vehicles manually or auto-spawn
- Zoom & pan the city map
- Minimap overview
- Save / Load simulation state (JSON export/import)

---

## 🗂️ File Structure
