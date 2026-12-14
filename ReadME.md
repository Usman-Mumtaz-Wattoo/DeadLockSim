# DeadlockLab v2.0
### Interactive Operating Systems Deadlock Detection Simulator

## 1. Overview

**DeadlockLab** is an interactive operating systems simulation and analysis platform built to visualize, detect, and recover from resource deadlocks.

Designed with an executive dark interface (Obsidian `#10151C`, Midnight Charcoal `#171E27`, Slate `#202A35`, Sapphire Cyan `#4EA8DE`, Periwinkle Violet `#8E84F5`, and Emerald Teal `#52B788`), DeadlockLab pairs a Python/Flask detection engine with real-time Cytoscape.js Resource Allocation Graphs (RAG), step-by-step matrix reduction debuggers, and non-destructive recovery simulations.

---

## 2. Platform Architecture (12 Modules)

1. **Executive Overview** — Live KPIs (processes, resource pools, allocated/available instances, utilization %, system state, deadlock posture), resource utilization charts, process dependency profiles, and recent event stream.
2. **RAG Visualizer** — Interactive Cytoscape.js directed graph with circular process nodes, multi-instance resource chambers, dashed Request edges (`P → R`), solid Allocation edges (`R → P`), cycle & deadlock highlighting, Entity Inspector, 5 layouts, and PNG & vector SVG exports.
3. **Process Manager** — Register, inspect, release held resources, cancel requests, and remove processes.
4. **Resource Manager** — Configure exclusive mutexes (`1` instance) and multi-instance pools (`1–100` instances) with strict conservation validation.
5. **Deadlock Analysis** — Formal multi-instance `Available`, `Allocation`, `Request`, `Work`, and `Finish` matrix workspace with interactive step-by-step execution playback and a live Coffman Four Conditions audit.
6. **Simulation Studio** — Unified topology workbench with validated Allocate/Request/Release operations, Start/Pause auto-stepping, adjustable playback speed, Step Back/Forward, Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), and JSON scenario import/export.
7. **Event Monitor** — High-precision timestamped audit trail with instant search, category filters, expandable JSON payload drawers, and log export.
8. **Recovery Center** — Minimum-victim Process Termination and Resource Preemption (with state rollback) strategies, side-by-side Before-vs-After simulation preview, consequence explanations, and executed recovery audit logs.
9. **Scenario Library** — 7 curated canonical OS deadlock detection scenarios (Simple Deadlock, Sequential Chain, Competing Processes, 4-Node Circular Wait, Multi-Instance Shortage, Multi-Instance Cycle Without Deadlock, and Isolated Subsystem Deadlock) plus user-saved custom scenarios.
10. **Learning Center** — 7-chapter OS deadlock curriculum with an interactive Coffman Necessary Conditions toggle lab and one-click live scenario launchers.
11. **Reports & Analytics** — Backend-compiled system state and deadlock reports with CSV matrix export, JSON telemetry export, PNG/SVG graph export, and formatted Print/PDF engineering report generation.
12. **Settings** — Graph layout defaults, animation & edge badge toggles, auto-detection preferences, session persistence, and workspace factory reset.

---

## 3. Local Setup & Execution

```powershell
# Install dependencies
pip install -r requirements.txt

# Run automated tests
python -m unittest discover -s tests -v

# Start the application
python app.py
```
Then open **http://127.0.0.1:5000** in your browser.

If port `5000` is already in use, start the app on another port:

```powershell
$env:PORT = "5050"
python app.py
```

Then open **http://127.0.0.1:5050** in your browser.
