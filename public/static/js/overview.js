// Read-only dashboard. The full visualizer owns editing, exports and simulation.
function createOverview({ state, RAG, $, esc }) {
    const graph = $("ov-graph");
    const empty = message => `<p class="ov-empty">${message}</p>`;
    const counts = (edges, key) => {
        const map = new Map();
        for (const edge of edges) map.set(edge[key], (map.get(edge[key]) || 0) + 1);
        return name => map.get(name) || 0;
    };
    const time = event => new Date(event.timestamp).toLocaleTimeString([], { hour12: false });
    let cy, signature, lastCheck, checkedAt, previousUsage;
    const tooltip = document.createElement("div");
    tooltip.className = "ov-graph-tip";
    tooltip.hidden = true;
    graph.after(tooltip);

    // Topology edits can leave the previous result in the store until detection runs.
    function currentDetection(edges) {
        const d = state.lastDetection;
        if (!d || d.process_names.length !== state.processes.length ||
            d.resource_names.length !== state.resources.length ||
            state.resources.some(r => d.total_resources[r.name] !== r.total) ||
            state.processes.some(p => !d.process_names.includes(p.name))) return null;
        const matches = (matrix, kind, units) => {
            const sum = Object.values(matrix).reduce((n, row) =>
                n + Object.values(row).reduce((a, b) => a + b, 0), 0);
            return sum === units && edges.every(({ data: e }) =>
                e.edgeKind !== kind || matrix[e.process]?.[e.resource] === e.instances);
        };
        return matches(d.request_matrix, "request", state.requests.length) &&
            matches(d.allocation_matrix, "allocation", state.allocations.length) ? d : null;
    }

    function arrange() {
        if (!cy || !graph.clientWidth || !cy.nodes().length) return;
        cy.resize();
        const nodes = cy.nodes();
        const w = graph.clientWidth, h = graph.clientHeight;
        // Follow directed dependencies around an ellipse to keep rings uncrossed.
        const ordered = new Set();
        function visit(node) {
            if (ordered.has(node)) return;
            ordered.add(node);
            node.outgoers("node").forEach(visit);
        }
        if (nodes.length <= 10) nodes.forEach(visit);
        const list = nodes.length <= 10 ? [...ordered] : nodes.toArray();
        // Put resources between two process rows for larger bipartite graphs.
        const processes = nodes.filter(".process").toArray();
        const resources = nodes.filter(".resource").toArray();
        const middle = Math.ceil(processes.length / 2);
        const lanes = [processes.slice(0, middle), resources, processes.slice(middle)];
        cy.batch(() => list.forEach((node, i) => {
            const angle = 2 * Math.PI * i / list.length - Math.PI * 0.75;
            if (list.length > 10) {
                const row = lanes.findIndex(lane => lane.includes(node));
                const lane = lanes[row];
                const col = lane.indexOf(node) - (lane.length - 1) / 2;
                const point = { x: col * 114, y: row * 215 };
                node.position(w > h ? point : { x: point.y, y: point.x });
            } else {
                node.position({
                    x: Math.cos(angle) * Math.max(100, w / 2 - 70),
                    y: Math.sin(angle) * Math.max(95, h / 2 - 50)
                });
            }
        }));
        cy.fit(undefined, 24);
        if (cy.zoom() > 1.2) { cy.zoom(1.2); cy.center(); }
    }
    new ResizeObserver(arrange).observe(graph);

    function renderGraph(elements, detection) {
        const cycles = detection?.cycles || [];
        const blocked = new Set(detection?.deadlocked_processes);
        const critical = new Set();
        for (const path of cycles) {
            if (!path.every((name, i) => i % 2 || blocked.has(name))) continue;
            path.slice(1).forEach((name, i) => critical.add(JSON.stringify(i % 2
                ? ["allocation", name, path[i]] : ["request", path[i], name])));
        }
        $("ov-key").lastElementChild.hidden = !blocked.size;
        $("ov-start").hidden = elements.length > 0;
        const next = JSON.stringify([elements, cycles, [...blocked], state.settings.theme]);
        if (signature === next) return;
        signature = next;
        tooltip.hidden = true;
        if (!elements.length) { cy?.elements().remove(); return; }
        if (!window.cytoscape) {
            graph.innerHTML = empty("Graph unavailable. Check your connection and reload.");
            return;
        }
        if (!cy) {
            cy = window.cytoscape({ container: graph, layout: { name: "preset" },
                userZoomingEnabled: false, userPanningEnabled: false, autounselectify: true });
            cy.on("mouseover tap", "node, edge", e => {
                const d = e.target.data();
                tooltip.textContent = d.source ? `${d.source.slice(2)} → ${d.target.slice(2)} · ${d.instances} ${d.edgeKind}`
                    : d.entityName + (d.total ? ` · ${d.available}/${d.total} available` : "");
                tooltip.hidden = false;
                const focus = d.source ? e.target.connectedNodes().union(e.target) : e.target.closedNeighborhood();
                cy.elements().removeClass("muted").difference(focus).addClass("muted");
            });
            const resetFocus = () => {
                cy.elements().removeClass("muted");
                tooltip.hidden = true;
            };
            cy.on("mouseout grab", resetFocus);
            cy.on("tap", e => { if (e.target === cy) resetFocus(); });
        }
        const palette = RAG.getPalette(state.settings.theme === "light");
        for (const el of elements) {
            const d = el.data;
            el.classes = d.edgeKind || d.entityType;
            if (d.source) {
                if (critical.has(JSON.stringify([d.edgeKind, d.process, d.resource]))) el.classes += " critical";
                d.badge = d.instances > 1 ? "×" + d.instances : "";
            } else {
                if (d.entityType === "process" && blocked.has(d.entityName)) el.classes += " blocked";
                d.short = d.entityName.length > 12 ? d.entityName.slice(0, 11) + "…" : d.entityName;
            }
        }
        const line = color => ({ "line-color": color, "target-arrow-color": color });
        cy.elements().remove();
        cy.style().fromJson([
            { selector: "node", style: {
                label: "data(short)", "font-family": "Consolas, monospace", "font-weight": 600,
                "font-size": 15, "text-valign": "center", color: palette.nodeText,
                width: n => Math.max(56, n.data("short").length * 9 + 16), height: 56,
                "background-color": palette.procFill, "border-color": palette.procBorder, "border-width": 2,
                "underlay-shape": "ellipse", "underlay-color": palette.procBorder, "underlay-opacity": 0.09, "underlay-padding": 6
            }},
            { selector: ".resource", style: { shape: "round-rectangle", "underlay-shape": "roundrectangle", "background-color": palette.resFill,
                "border-color": palette.resBorder, "underlay-color": palette.resBorder, height: 46 }},
            { selector: ".blocked", style: { "background-color": palette.deadFill, "border-color": palette.deadBorder, "underlay-color": palette.deadBorder }},
            { selector: "edge", style: {
                ...line(palette.allocEdge), width: 2, "curve-style": "bezier",
                "target-arrow-shape": "triangle", "arrow-scale": 1.1, "control-point-step-size": 74,
                label: "data(badge)", "font-size": 12, color: palette.edgeLabelText,
                "text-background-color": palette.edgeLabelBg, "text-background-opacity": 1,
                "text-background-padding": 3
            }},
            { selector: ".request", style: { ...line(palette.reqEdge), "line-style": "dashed", "line-dash-pattern": [7, 5] }},
            { selector: ".critical", style: { ...line(palette.deadBorder), width: 2.8 }},
            { selector: ".muted", style: { opacity: 0.24 }}
        ]).update();
        cy.add(elements);
        arrange();
    }

    function resources(m) {
        const target = $("ov-capacity");
        const demand = counts(state.requests, "resource");
        const rows = state.resources.map(r => {
            const held = r.total - r.available, waiting = demand(r.name);
            const info = `${held} allocated · ${r.available} free · ${waiting} requested`;
            return `<div class="ov-pool" tabindex="0" aria-label="${esc(r.name)} · ${info}">
                <div><b>${esc(r.name)}</b>${waiting ? `<em>${waiting} requested</em>` : ""}<span>${held} / ${r.total}</span></div>
                <div class="ov-track"><i style="width:${100 * held / r.total}%"></i></div>
                <small class="ov-tip">${info}</small></div>`;
        }).join("");
        target.innerHTML = `<div class="ov-share">
            <div class="ov-ring">
                <svg class="${m.totalInstances ? "" : "unused"}" viewBox="0 0 120 120" aria-hidden="true">
                    <circle cx="60" cy="60" r="52"/>
                    <circle cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${m.utilization} 100"/>
                </svg>
                <strong>${m.totalInstances ? m.utilization.toFixed(1) + "%" : "—"}</strong><small>In use</small>
            </div>
            <div class="ov-breakdown">
                <span class="blue">Allocated<b>${m.allocatedInstances}</b></span>
                <span class="green">Available<b>${m.availableInstances}</b></span>
                <span>Total<b>${m.totalInstances}</b></span>
            </div></div>
            <div class="ov-caption">Allocation by resource</div><div class="ov-scroll">${rows || empty("Add a resource to see capacity and demand.")}</div>`;
        if (previousUsage != null && previousUsage !== m.utilization &&
            !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            target.querySelector("circle + circle").animate([
                { strokeDasharray: previousUsage + " 100" },
                { strokeDasharray: m.utilization + " 100" }
            ], { duration: 320, easing: "ease-out" });
        }
        previousUsage = m.totalInstances ? m.utilization : null;
    }

    function processes(blocked) {
        const held = counts(state.allocations, "process"), waiting = counts(state.requests, "process");
        const groups = { Active: "green", Waiting: "purple", Deadlocked: "red", Idle: "gray" };
        const target = $("ov-processes");
        if (!state.processes.length) {
            target.innerHTML = empty("Process states will appear when you add a process.");
            return;
        }
        const rows = state.processes.map(({ name }) => {
            const status = blocked.has(name) ? "Deadlocked" : waiting(name) ? "Waiting" : held(name) ? "Active" : "Idle";
            return { name, status };
        });
        const totals = counts(rows, "status");
        const summary = Object.entries(groups).map(([label, tone]) => {
            const n = totals(label);
            return `<span class="${tone}">${label} <b>${n}</b></span>`;
        }).join("");
        const bars = Object.entries(groups).filter(([label]) => totals(label)).map(([label, tone]) =>
            `<i class="${tone}" style="flex:${totals(label)}" title="${label} · ${totals(label)} of ${rows.length}"></i>`).join("");
        target.innerHTML = `<div class="ov-strip">${bars}</div><div class="ov-summary">${summary}</div>
            <div class="ov-scroll"><table><thead><tr><th>Process</th><th>State</th><th>Held</th><th>Requests</th></tr></thead>
            <tbody>${rows.map(({ name, status }) => `<tr><td>${esc(name)}</td><td class="${groups[status]}">${status}</td>
            <td>${held(name)}</td><td>${waiting(name)}</td></tr>`).join("")}</tbody></table></div>`;
    }

    function activity() {
        const checks = state.events.filter(e => typeof e.details?.deadlock === "boolean").slice(0, 24).reverse();
        $("ov-checks").innerHTML = checks.length ? `<div class="ov-caption">Logged checks · oldest first</div>
            <div class="ov-history">${checks.map(e => `<i tabindex="0" class="${e.details.deadlock ? "red" : "green"}"
            title="${esc(new Date(e.timestamp).toLocaleString())} · ${esc(e.message)}"></i>`).join("")}</div>
            <small>${checks.filter(e => e.details.deadlock).length} of ${checks.length} checks found a deadlock</small>` : "";
        $("ov-events").innerHTML = state.events.slice(0, 6).map(e => `
            <div class="ov-event ${({ deadlock: "red", request: "purple", release: "green", detection: "green", recovery: "green" })[e.category] || "blue"}">
                <div><b>${esc(e.category)}</b> ${esc(e.message)}</div>
                <time title="${esc(new Date(e.timestamp).toLocaleString())}">${time(e)}</time>
            </div>`).join("") || empty("Workspace changes and logged checks will appear here.");
    }

    return function renderOverview(m) {
        const elements = RAG.buildElements(state);
        const detection = currentDetection(elements.filter(e => e.data.source));
        const blocked = new Set(detection?.deadlocked_processes);
        if (detection && detection !== lastCheck) {
            lastCheck = detection;
            checkedAt = new Date().toLocaleTimeString([], { hour12: false });
        }
        $("kpi-processes").textContent = m.totalProcesses;
        $("kpi-processes-meta").textContent = `${m.activeProcs} holding · ${m.waitingProcs} waiting`;
        $("kpi-resources").textContent = m.totalResourceTypes;
        $("kpi-resources-meta").textContent = `${m.totalInstances} total instances`;
        $("kpi-allocated").textContent = m.allocatedInstances;
        $("kpi-allocated-meta").textContent = m.totalInstances ? `${m.utilization.toFixed(1)}% of capacity` : "No capacity";
        $("kpi-available").textContent = m.availableInstances;
        $("kpi-available-meta").textContent = `${m.pendingRequests} pending requests`;
        const status = $("ov-state");
        status.className = blocked.size ? "red" : !elements.length || !detection ? "gray" : m.pendingRequests ? "purple" : "green";
        status.textContent = !elements.length ? "Idle" : !detection ? "Unchecked" : blocked.size ? "Deadlocked" : m.pendingRequests ? "Contention" : "Nominal";
        $("ov-result").className = blocked.size ? "red" : detection && elements.length ? "green" : "gray";
        $("ov-result").textContent = !elements.length ? "Empty workspace" : !detection ? "Awaiting detection"
            : blocked.size ? `Deadlocked · ${[...blocked].join(", ")}` : "No deadlock detected";
        const cycles = detection?.cycles.length || 0;
        $("ov-detail").textContent = !elements.length ? "Load a scenario or build your own in the simulator."
            : detection ? `${cycles} directed cycle${cycles === 1 ? "" : "s"} · Checked ${checkedAt}`
            : "Run detection to verify this configuration.";
        resources(m);
        processes(blocked);
        activity();
        renderGraph(elements, detection);
    };
}
