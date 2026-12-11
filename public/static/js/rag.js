/**
 * DeadlockLab — Advanced Cytoscape.js Resource Allocation Graph & Motion Engine.
 *
 * Enforces strict OS graph semantics across Dark and Light themes:
 *   - Process Node: Circle (ellipse)
 *   - Resource Node: Chamber Rectangle (round-rectangle)
 *   - Request Edge: Directed Process -> Resource (dashed)
 *   - Allocation Edge: Directed Resource -> Process (solid)
 *
 * Includes a 60 FPS SVG Motion Overlay Engine that animates progressive
 * line growth, traveling resource/request signal dots, retracting release
 * links, and blocked deadlock probes synchronized with live node positions.
 */
(function () {
    let mainCy = null;
    let studioCy = null;
    let selectionCallback = null;
    let lastTopologyKey = "";
    let knownEdgeIds = new Set();
    const hiddenEdgeIds = new Set();

    // Active SVG flow animations & arrival ripples
    const activeFlows = [];
    const activeRipples = [];
    let rafHandle = null;
    let suppressNextAutoEdgeAnim = false;

    function escapeXml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function buildResourcePips(available, total) {
        if (total <= 8) {
            const allocated = Math.max(0, total - available);
            return "●".repeat(allocated) + "○".repeat(available);
        }
        return `${available}/${total} free`;
    }

    function getPalette(isLight) {
        if (isLight) {
            return {
                canvasBg: "#DEE7EE",
                nodeText: "#22354A",
                procFill: "#D2E1EF",
                procBorder: "#315E88",
                resFill: "#D3E6E2",
                resBorder: "#246C60",
                waitBorder: "#64518C",
                deadFill: "#ECDDE4",
                deadBorder: "#933D52",
                reqEdge: "#64518C",
                allocEdge: "#246C60",
                deadReqEdge: "#933D52",
                deadAllocEdge: "#873449",
                edgeLabelText: "#354B62",
                edgeLabelBg: "#E8EEF3",
                selectedBorder: "#22354A"
            };
        }
        return {
            canvasBg: "#111A28",
            nodeText: "#EDF3FC",
            procFill: "#1D3050",
            procBorder: "#81AEFF",
            resFill: "#173530",
            resBorder: "#51CCAA",
            waitBorder: "#AF9BFA",
            deadFill: "#3C2635",
            deadBorder: "#F38291",
            reqEdge: "#AF9BFA",
            allocEdge: "#51CCAA",
            deadReqEdge: "#FF9DA8",
            deadAllocEdge: "#F38291",
            edgeLabelText: "#CED9E9",
            edgeLabelBg: "#111A28",
            selectedBorder: "#EDF3FC"
        };
    }

    function getCytoscapeStyles(showEdgeLabels, isLight) {
        const pal = getPalette(isLight);
        return [
            {
                selector: "node",
                style: {
                    "label": "data(label)",
                    "color": pal.nodeText,
                    "font-family": "JetBrains Mono, monospace",
                    "font-size": 11.5,
                    "font-weight": 600,
                    "text-valign": "center",
                    "text-halign": "center",
                    "text-wrap": "wrap",
                    "text-max-width": 96,
                    "line-height": 1.35,
                    "background-color": pal.procFill,
                    "border-width": 1.85,
                    "border-color": pal.procBorder,
                    "transition-property": "background-color, border-color, border-width",
                    "transition-duration": "240ms"
                }
            },
            {
                selector: "node.process",
                style: {
                    "shape": "ellipse",
                    "width": 64,
                    "height": 64,
                    "background-color": pal.procFill,
                    "border-color": pal.procBorder
                }
            },
            {
                selector: "node.process.waiting",
                style: {
                    "border-color": pal.waitBorder,
                    "border-width": 2.1
                }
            },
            {
                selector: "node.process.deadlocked",
                style: {
                    "background-color": pal.deadFill,
                    "border-color": pal.deadBorder,
                    "border-width": 2.6
                }
            },
            {
                selector: "node.resource",
                style: {
                    "shape": "round-rectangle",
                    "width": 94,
                    "height": 64,
                    "background-color": pal.resFill,
                    "border-color": pal.resBorder
                }
            },
            {
                selector: "node.resource.exhausted",
                style: {
                    "border-color": pal.waitBorder
                }
            },
            {
                selector: "node:selected",
                style: {
                    "border-color": pal.selectedBorder,
                    "border-width": 2.75,
                    "overlay-color": pal.procBorder,
                    "overlay-opacity": 0.1,
                    "overlay-padding": 5
                }
            },
            {
                selector: "edge",
                style: {
                    "width": 2.1,
                    "curve-style": "bezier",
                    "control-point-step-size": 44,
                    "target-arrow-shape": "triangle",
                    "arrow-scale": 1.15,
                    "label": showEdgeLabels ? "data(edgeLabel)" : "",
                    "font-family": "JetBrains Mono, monospace",
                    "font-size": 9.5,
                    "color": pal.edgeLabelText,
                    "text-background-color": pal.edgeLabelBg,
                    "text-background-opacity": 0.92,
                    "text-background-padding": "2px",
                    "text-background-shape": "roundrectangle",
                    "edge-distances": "node-position",
                    "transition-property": "opacity, line-color, width",
                    "transition-duration": "220ms"
                }
            },
            {
                selector: "edge.request",
                style: {
                    "line-style": "dashed",
                    "line-dash-pattern": [6, 4],
                    "line-color": pal.reqEdge,
                    "target-arrow-color": pal.reqEdge
                }
            },
            {
                selector: "edge.allocation",
                style: {
                    "line-style": "solid",
                    "line-color": pal.allocEdge,
                    "target-arrow-color": pal.allocEdge
                }
            },
            {
                selector: "edge.request.deadlock-edge",
                style: {
                    "line-style": "dashed",
                    "line-dash-pattern": [6, 4],
                    "line-color": pal.deadReqEdge,
                    "target-arrow-color": pal.deadReqEdge,
                    "width": 2.6
                }
            },
            {
                selector: "edge.allocation.deadlock-edge",
                style: {
                    "line-style": "solid",
                    "line-color": pal.deadAllocEdge,
                    "target-arrow-color": pal.deadAllocEdge,
                    "width": 2.6
                }
            },
            {
                selector: "edge.anim-hidden",
                style: {
                    "opacity": 0
                }
            },
            {
                selector: "edge.anim-ghost",
                style: {
                    "opacity": 0.18
                }
            },
            {
                selector: "edge:selected",
                style: {
                    "width": 3.2,
                    "overlay-color": pal.procBorder,
                    "overlay-opacity": 0.12
                }
            }
        ];
    }

    // =========================================================================
    // 60 FPS PROGRESSIVE LINE & TRAVELING DOT OVERLAY ENGINE
    // =========================================================================

    function applyHiddenEdgeClasses(cy) {
        if (!cy || !cy.edges) return;
        cy.edges().forEach(edge => {
            const id = edge.id();
            if (hiddenEdgeIds.has(id)) {
                edge.addClass("anim-hidden");
            } else {
                edge.removeClass("anim-hidden");
            }
        });
    }

    function setEdgeHidden(edgeId, hidden) {
        if (!edgeId) return;
        if (hidden) hiddenEdgeIds.add(edgeId);
        else hiddenEdgeIds.delete(edgeId);
        applyHiddenEdgeClasses(mainCy);
        applyHiddenEdgeClasses(studioCy);
    }

    function computeNodeRimGeometry(cy, sourceId, targetId) {
        if (!cy || !cy.getElementById) return null;
        const sNode = cy.getElementById(sourceId);
        const tNode = cy.getElementById(targetId);
        if (!sNode || !tNode || sNode.length === 0 || tNode.length === 0) return null;

        const sPos = sNode.renderedPosition();
        const tPos = tNode.renderedPosition();
        const dx = tPos.x - sPos.x;
        const dy = tPos.y - sPos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 4) return null;

        const ux = dx / dist;
        const uy = dy / dist;

        const sRadius = (sNode.renderedWidth ? sNode.renderedWidth() : 64) * 0.48;
        const tRadius = (tNode.renderedWidth ? tNode.renderedWidth() : 64) * 0.48;

        const x1 = sPos.x + ux * sRadius;
        const y1 = sPos.y + uy * sRadius;
        const x2 = tPos.x - ux * tRadius;
        const y2 = tPos.y - uy * tRadius;

        // Curve gently if opposing edge exists between the same pair of nodes
        let curved = false;
        if (cy.edges) {
            cy.edges().forEach(e => {
                if (e.source().id() === targetId && e.target().id() === sourceId && !e.hasClass("anim-hidden")) {
                    curved = true;
                }
            });
        }

        const nx = -uy * (curved ? 24 : 0);
        const ny = ux * (curved ? 24 : 0);
        const cx = (x1 + x2) / 2 + nx;
        const cyPt = (y1 + y2) / 2 + ny;

        return { x1, y1, x2, y2, cx, cyPt, curved, tCenter: tPos, tRadius };
    }

    function evalQuadBezier(geom, u) {
        const inv = 1 - u;
        const x = inv * inv * geom.x1 + 2 * inv * u * geom.cx + u * u * geom.x2;
        const y = inv * inv * geom.y1 + 2 * inv * u * geom.cyPt + u * u * geom.y2;
        const tx = 2 * inv * (geom.cx - geom.x1) + 2 * u * (geom.x2 - geom.cx);
        const ty = 2 * inv * (geom.cyPt - geom.y1) + 2 * u * (geom.y2 - geom.cyPt);
        const angleDeg = (Math.atan2(ty, tx) * 180) / Math.PI;
        return { x, y, angleDeg };
    }

    function buildPartialQuadPath(geom, uStart, uEnd) {
        const steps = 16;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
            const u = uStart + ((uEnd - uStart) * i) / steps;
            const p = evalQuadBezier(geom, u);
            pts.push(`${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
        }
        return pts.join(" ");
    }

    function renderOverlayForPair(cy, svgId, now, pal) {
        const svg = document.getElementById(svgId);
        if (!svg || !cy || !cy.container) return;
        const container = cy.container();
        if (!container || container.offsetParent === null || container.clientWidth === 0) {
            if (svg.innerHTML !== "") svg.innerHTML = "";
            return;
        }

        const fragments = [];

        // Draw active progressive lines & traveling signal dots
        activeFlows.forEach(flow => {
            if (now < flow.startTime) return;
            const rawT = Math.min(1, (now - flow.startTime) / Math.max(1, flow.duration));
            const u = easeInOutCubic(rawT);

            const geom = computeNodeRimGeometry(cy, flow.sourceId, flow.targetId);
            if (!geom) return;

            let color = pal.allocEdge;
            let dashed = false;
            if (flow.kind === "request") {
                color = pal.reqEdge;
                dashed = true;
            } else if (flow.kind === "blocked") {
                color = rawT > 0.72 ? pal.deadBorder : pal.reqEdge;
                dashed = true;
            } else if (flow.kind === "release") {
                color = pal.allocEdge;
                dashed = false;
            }

            // Line segment:
            // - For "release" (P -> R return): line retracts into R, so draw from tip(u) -> R(1.0)
            // - For "request" / "allocation" / "grant": line grows from source(0.0) -> tip(u)
            // - For "pulse" (signal riding an existing request edge): faint highlight from 0 -> u
            if (flow.mode === "retract") {
                const pathD = buildPartialQuadPath(geom, u, 1);
                fragments.push(
                    `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>`
                );
            } else if (flow.mode === "pulse") {
                const trailStart = Math.max(0, u - 0.35);
                const pathD = buildPartialQuadPath(geom, trailStart, u);
                fragments.push(
                    `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" opacity="0.9"/>`
                );
            } else {
                const pathD = buildPartialQuadPath(geom, 0, Math.max(0.02, u));
                const dashAttr = dashed ? `stroke-dasharray="6,4"` : "";
                fragments.push(
                    `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.5" ${dashAttr} stroke-linecap="round"/>`
                );
            }

            // Traveling glowing dot + directional arrow tip at B(u)
            const tip = evalQuadBezier(geom, u);
            fragments.push(
                `<circle cx="${tip.x.toFixed(1)}" cy="${tip.y.toFixed(1)}" r="10" fill="${color}" opacity="0.22"/>`,
                `<circle cx="${tip.x.toFixed(1)}" cy="${tip.y.toFixed(1)}" r="5" fill="${color}" stroke="${pal.canvasBg}" stroke-width="1.5"/>`,
                `<g transform="translate(${tip.x.toFixed(1)}, ${tip.y.toFixed(1)}) rotate(${tip.angleDeg.toFixed(1)})">
                    <polygon points="7,0 -2,-4 -2,4" fill="${color}"/>
                </g>`
            );

            // Optional floating micro-badge near traveling dot
            if (flow.badge) {
                fragments.push(
                    `<g transform="translate(${tip.x.toFixed(1)}, ${(tip.y - 16).toFixed(1)})">
                        <rect x="-26" y="-8" width="52" height="15" rx="4" fill="${pal.edgeLabelBg}" stroke="${color}" stroke-width="1" opacity="0.95"/>
                        <text x="0" y="2.5" fill="${pal.nodeText}" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600" text-anchor="middle">${escapeXml(flow.badge)}</text>
                    </g>`
                );
            }
        });

        // Draw arrival / blocked node ripples
        activeRipples.forEach(rip => {
            const p = Math.min(1, (now - rip.startTime) / rip.duration);
            if (!cy.getElementById) return;
            const n = cy.getElementById(rip.nodeId);
            if (!n || n.length === 0) return;
            const pos = n.renderedPosition();
            const baseR = (n.renderedWidth ? n.renderedWidth() : 64) * 0.5;
            const r = baseR + p * 18;
            const alpha = (1 - p) * 0.7;
            fragments.push(
                `<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${rip.color}" stroke-width="2.2" opacity="${alpha.toFixed(2)}"/>`
            );
        });

        svg.innerHTML = fragments.join("");
    }

    function stepAnimationLoop(now) {
        const isLight = typeof document !== "undefined" &&
            document.documentElement &&
            document.documentElement.dataset &&
            document.documentElement.dataset.theme === "light";
        const pal = getPalette(isLight);

        // Complete finished flows
        for (let i = activeFlows.length - 1; i >= 0; i--) {
            const f = activeFlows[i];
            if (now >= f.startTime + f.duration) {
                if (f.hideEdgeId) {
                    setEdgeHidden(f.hideEdgeId, false);
                }
                const ripColor = f.kind === "blocked"
                    ? pal.deadBorder
                    : (f.kind === "request" ? pal.reqEdge : pal.allocEdge);
                activeRipples.push({
                    nodeId: f.targetId,
                    color: ripColor,
                    startTime: now,
                    duration: f.kind === "blocked" ? 480 : 320
                });
                activeFlows.splice(i, 1);
                if (f.resolve) f.resolve();
            }
        }

        for (let i = activeRipples.length - 1; i >= 0; i--) {
            if (now >= activeRipples[i].startTime + activeRipples[i].duration) {
                activeRipples.splice(i, 1);
            }
        }

        renderOverlayForPair(mainCy, "rag-motion-svg", now, pal);
        renderOverlayForPair(studioCy, "studio-motion-svg", now, pal);

        if (activeFlows.length > 0 || activeRipples.length > 0) {
            rafHandle = requestAnimationFrame(stepAnimationLoop);
        } else {
            rafHandle = null;
        }
    }

    function ensureLoopRunning() {
        if (rafHandle === null && typeof requestAnimationFrame === "function") {
            rafHandle = requestAnimationFrame(stepAnimationLoop);
        }
    }

    /**
     * Animate a progressive edge / signal dot from sourceId to targetId.
     * Returns a Promise that resolves as soon as the dot arrives at targetId.
     */
    function animateFlow({
        sourceId,
        targetId,
        kind = "allocation",
        mode = "grow",
        duration = 1100,
        delay = 0,
        hideEdgeId = null,
        badge = ""
    }) {
        if (typeof performance === "undefined" || !mainCy) {
            return Promise.resolve();
        }
        if (hideEdgeId) {
            setEdgeHidden(hideEdgeId, true);
        }
        return new Promise(resolve => {
            const now = performance.now();
            activeFlows.push({
                sourceId,
                targetId,
                kind,
                mode,
                duration: Math.max(180, duration),
                startTime: now + Math.max(0, delay),
                hideEdgeId,
                badge,
                resolve
            });
            ensureLoopRunning();
        });
    }

    function clearAllAnimations() {
        while (activeFlows.length > 0) {
            const f = activeFlows.pop();
            if (f.hideEdgeId) hiddenEdgeIds.delete(f.hideEdgeId);
            if (f.resolve) f.resolve();
        }
        activeRipples.length = 0;
        hiddenEdgeIds.clear();
        applyHiddenEdgeClasses(mainCy);
        applyHiddenEdgeClasses(studioCy);
        const s1 = document.getElementById("rag-motion-svg");
        const s2 = document.getElementById("studio-motion-svg");
        if (s1) s1.innerHTML = "";
        if (s2) s2.innerHTML = "";
    }

    function suppressAutoEdgeAnimationOnce() {
        suppressNextAutoEdgeAnim = true;
    }

    // =========================================================================
    // CYTOSCAPE GRAPH BUILDER & SYNC
    // =========================================================================

    function buildElements(state) {
        const elements = [];
        const deadlockedSet = new Set(
            (state.lastDetection && state.lastDetection.deadlock)
                ? state.lastDetection.deadlocked_processes
                : []
        );

        const reqMap = new Map();
        state.requests.forEach(r => {
            const key = `${r.process}::${r.resource}`;
            reqMap.set(key, (reqMap.get(key) || 0) + 1);
        });

        const allocMap = new Map();
        state.allocations.forEach(a => {
            const key = `${a.process}::${a.resource}`;
            allocMap.set(key, (allocMap.get(key) || 0) + 1);
        });

        const contestedResources = new Set();
        if (state.lastDetection && state.lastDetection.blocked_details) {
            state.lastDetection.blocked_details.forEach(detail => {
                (detail.blocked_requests || []).forEach(br => {
                    contestedResources.add(br.resource);
                });
            });
        }

        state.processes.forEach(proc => {
            const hasReq = state.requests.some(r => r.process === proc.name);
            const classes = ["process"];
            if (deadlockedSet.has(proc.name)) {
                classes.push("deadlocked");
            } else if (hasReq) {
                classes.push("waiting");
            }
            elements.push({
                data: {
                    id: "p-" + proc.name,
                    entityType: "process",
                    entityName: proc.name,
                    label: proc.name
                },
                classes: classes.join(" ")
            });
        });

        state.resources.forEach(res => {
            const classes = ["resource"];
            if (res.available === 0) {
                classes.push("exhausted");
            }
            const pips = buildResourcePips(res.available, res.total);
            elements.push({
                data: {
                    id: "r-" + res.name,
                    entityType: "resource",
                    entityName: res.name,
                    available: res.available,
                    total: res.total,
                    label: `${res.name}\n${pips}\n${res.available}/${res.total}`
                },
                classes: classes.join(" ")
            });
        });

        // Request edges: STRICTLY Process -> Resource
        reqMap.forEach((count, key) => {
            const [procName, resName] = key.split("::");
            const edgeId = `req-${procName}-${resName}`;
            const isDeadlockEdge = deadlockedSet.has(procName) && contestedResources.has(resName);
            const cls = [isDeadlockEdge ? "request deadlock-edge" : "request"];
            if (hiddenEdgeIds.has(edgeId)) cls.push("anim-hidden");
            elements.push({
                data: {
                    id: edgeId,
                    entityType: "edge",
                    edgeKind: "request",
                    process: procName,
                    resource: resName,
                    instances: count,
                    source: "p-" + procName,
                    target: "r-" + resName,
                    edgeLabel: count > 1 ? `REQ ×${count}` : "REQ"
                },
                classes: cls.join(" ")
            });
        });

        // Allocation edges: STRICTLY Resource -> Process
        allocMap.forEach((count, key) => {
            const [procName, resName] = key.split("::");
            const edgeId = `alloc-${resName}-${procName}`;
            const isDeadlockEdge = deadlockedSet.has(procName) && contestedResources.has(resName);
            const cls = [isDeadlockEdge ? "allocation deadlock-edge" : "allocation"];
            if (hiddenEdgeIds.has(edgeId)) cls.push("anim-hidden");
            elements.push({
                data: {
                    id: edgeId,
                    entityType: "edge",
                    edgeKind: "allocation",
                    process: procName,
                    resource: resName,
                    instances: count,
                    source: "r-" + resName,
                    target: "p-" + procName,
                    edgeLabel: count > 1 ? `ALLOC ×${count}` : "ALLOC"
                },
                classes: cls.join(" ")
            });
        });

        return elements;
    }

    function computeLayoutConfig(layoutName, animate, nodeCount = 0) {
        const isLarge = nodeCount >= 20;
        const base = {
            name: layoutName || "cose",
            animate: Boolean(animate),
            animationDuration: animate ? 620 : 0,
            animationEasing: "ease-in-out-cubic",
            padding: isLarge ? 52 : 46,
            fit: true
        };
        if (base.name === "cose") {
            Object.assign(base, {
                nodeRepulsion: isLarge ? 22000 : 9500,
                idealEdgeLength: isLarge ? 180 : 145,
                edgeElasticity: 100,
                gravity: isLarge ? 0.22 : 0.4,
                randomize: false
            });
        } else if (base.name === "breadthfirst") {
            Object.assign(base, {
                directed: true,
                spacingFactor: isLarge ? 1.4 : 1.25
            });
        }
        return base;
    }

    function createInstance(containerId, onSelect) {
        const container = document.getElementById(containerId);
        if (!container || !window.cytoscape) return null;

        const isLight = typeof document !== "undefined" &&
            document.documentElement &&
            document.documentElement.dataset &&
            document.documentElement.dataset.theme === "light";
        const cy = window.cytoscape({
            container,
            elements: [],
            style: getCytoscapeStyles(true, isLight),
            userZoomingEnabled: true,
            userPanningEnabled: true,
            minZoom: 0.25,
            maxZoom: 2.6,
            wheelSensitivity: 0.22
        });

        if (onSelect) {
            cy.on("tap", "node, edge", evt => {
                onSelect(evt.target.data());
            });
            cy.on("tap", evt => {
                if (evt.target === cy) {
                    onSelect(null);
                }
            });
        }

        return cy;
    }

    function init(onSelect) {
        selectionCallback = onSelect;
        mainCy = createInstance("rag-graph", data => {
            if (selectionCallback) selectionCallback(data);
        });
        studioCy = createInstance("studio-rag-graph", null);
        for (const [cy, padding] of [[mainCy, 46], [studioCy, 40]]) {
            if (!cy) continue;
            const container = cy.container();
            new ResizeObserver(([entry]) => {
                if (!entry.contentRect.width || !entry.contentRect.height) return;
                cy.resize();
                if (cy.nodes().length) cy.fit(undefined, padding);
            }).observe(container);
        }


        if (mainCy) {
            mainCy.on("zoom", () => {
                const readout = document.getElementById("rag-zoom-readout");
                if (readout) {
                    readout.textContent = `${Math.round(mainCy.zoom() * 100)}%`;
                }
            });
        }
    }

    function syncInstance(cy, elements, settings, shouldRunLayout) {
        if (!cy) return;
        const isLight = settings.theme === "light";
        cy.style(getCytoscapeStyles(settings.edgeLabels, isLight));

        const prevPositions = {};
        cy.nodes().forEach(n => {
            prevPositions[n.id()] = Object.assign({}, n.position());
        });

        cy.elements().remove();
        cy.add(elements);

        let allHaveSavedPos = elements.filter(e => !e.data.source).length > 0;
        cy.nodes().forEach(n => {
            if (prevPositions[n.id()]) {
                n.position(prevPositions[n.id()]);
            } else {
                allHaveSavedPos = false;
            }
        });

        const container = cy.container();
        const isVisible = container && container.offsetParent !== null && container.clientWidth > 0;

        if (isVisible) {
            cy.resize();
            const nCount = cy.nodes().length;
            if (elements.length > 0 && (shouldRunLayout || !allHaveSavedPos)) {
                cy.layout(computeLayoutConfig(settings.graphLayout, settings.animateGraph, nCount)).run();
            } else if (elements.length > 0 && shouldRunLayout) {
                cy.fit(undefined, 46);
            }
        }
    }

    function render(state, forceLayout = false, reason = "update") {
        const elements = buildElements(state);
        const edgeElements = elements.filter(e => e.data.source);
        const currentEdgeIds = new Set(edgeElements.map(e => e.data.id));

        const nodeListKey = JSON.stringify({
            p: state.processes.map(x => x.name),
            r: state.resources.map(x => x.name),
            layout: state.settings.graphLayout
        });
        const nodeStructureChanged = forceLayout || nodeListKey !== lastTopologyKey;
        lastTopologyKey = nodeListKey;

        // Detect newly created edges for automatic smooth progressive drawing
        const newlyAddedEdges = edgeElements.filter(e => !knownEdgeIds.has(e.data.id));
        const shouldAutoAnimateNewEdges =
            state.settings.animateGraph &&
            !suppressNextAutoEdgeAnim &&
            newlyAddedEdges.length > 0 &&
            (reason === "topology" || reason === "scenario");
        suppressNextAutoEdgeAnim = false;

        const speedEl = document.getElementById("sim-speed-select");
        const baseStepMs = Number(speedEl && speedEl.value) || 1600;

        if (shouldAutoAnimateNewEdges) {
            newlyAddedEdges.forEach(e => {
                hiddenEdgeIds.add(e.data.id);
                if (!e.classes.includes("anim-hidden")) {
                    e.classes += " anim-hidden";
                }
            });
        }

        knownEdgeIds = currentEdgeIds;

        syncInstance(mainCy, elements, state.settings, nodeStructureChanged);
        syncInstance(studioCy, elements, state.settings, nodeStructureChanged);

        if (shouldAutoAnimateNewEdges) {
            const layoutWait = nodeStructureChanged ? 520 : 30;
            const drawDuration = Math.max(650, Math.round(baseStepMs * 0.68));
            const perEdgeStagger = Math.min(
                240,
                Math.round(drawDuration * 0.24),
                Math.max(22, Math.round(1350 / Math.max(1, newlyAddedEdges.length)))
            );
            newlyAddedEdges.forEach((edgeEl, idx) => {
                const isReq = edgeEl.data.edgeKind === "request";
                animateFlow({
                    sourceId: edgeEl.data.source,
                    targetId: edgeEl.data.target,
                    kind: isReq ? "request" : "allocation",
                    mode: "grow",
                    duration: drawDuration,
                    delay: layoutWait + idx * perEdgeStagger,
                    hideEdgeId: edgeEl.data.id,
                    badge: isReq ? "REQ" : "ALLOC"
                });
            });
        }

        const emptyOverlay = document.getElementById("rag-empty-overlay");
        if (emptyOverlay) {
            emptyOverlay.hidden = elements.length > 0;
        }
        const countsFooter = document.getElementById("rag-counts-footer");
        if (countsFooter) {
            const nodeCount = state.processes.length + state.resources.length;
            countsFooter.textContent = `${nodeCount} Nodes (${state.processes.length}P, ${state.resources.length}R) · ${edgeElements.length} Directed Edges`;
        }
        const cycleBanner = document.getElementById("rag-cycle-banner");
        if (cycleBanner) {
            const cycles = state.lastDetection?.coffman_conditions?.circular_wait?.cycles || [];
            if (cycles.length > 2) {
                cycleBanner.textContent = `Directed Cycle(s): ${cycles.slice(0, 2).join(" | ")} (+${cycles.length - 2} more)`;
                cycleBanner.title = cycles.join("\n");
            } else {
                cycleBanner.textContent = cycles.length > 0
                    ? `Directed Cycle(s): ${cycles.join(" | ")}`
                    : "Cycles: None detected";
                cycleBanner.title = "";
            }
            cycleBanner.style.color = cycles.length > 0 ? "var(--violet-text)" : "";
        }
    }

    function refreshVisibleCanvas(state, targetView) {
        requestAnimationFrame(() => {
            if (targetView === "rag" && mainCy) {
                mainCy.resize();
                if (mainCy.elements().length > 0) {
                    mainCy.layout(computeLayoutConfig(state.settings.graphLayout, false, mainCy.nodes().length)).run();
                }
                const readout = document.getElementById("rag-zoom-readout");
                if (readout) readout.textContent = `${Math.round(mainCy.zoom() * 100)}%`;
            }
            if (targetView === "studio" && studioCy) {
                studioCy.resize();
                if (studioCy.elements().length > 0) {
                    studioCy.layout(computeLayoutConfig(state.settings.graphLayout, false, studioCy.nodes().length)).run();
                }
            }
        });
    }

    function resizeCanvases() {
        requestAnimationFrame(() => {
            if (mainCy) {
                mainCy.resize();
                if (mainCy.elements().length > 0) mainCy.fit(undefined, 46);
                const readout = document.getElementById("rag-zoom-readout");
                if (readout) readout.textContent = `${Math.round(mainCy.zoom() * 100)}%`;
            }
            if (studioCy) {
                studioCy.resize();
                if (studioCy.elements().length > 0) studioCy.fit(undefined, 40);
            }
        });
    }

    function zoomBy(factor) {
        if (!mainCy) return;
        const nextZoom = Math.min(mainCy.maxZoom(), Math.max(mainCy.minZoom(), mainCy.zoom() * factor));
        mainCy.zoom({
            level: nextZoom,
            renderedPosition: { x: mainCy.width() / 2, y: mainCy.height() / 2 }
        });
    }

    function fitMain() {
        if (mainCy && mainCy.elements().length > 0) {
            mainCy.fit(undefined, 46);
        }
    }

    function fitStudio() {
        if (studioCy && studioCy.elements().length > 0) {
            studioCy.fit(undefined, 40);
        }
    }

    function relayoutMain(state) {
        if (mainCy && mainCy.elements().length > 0) {
            mainCy.layout(computeLayoutConfig(state.settings.graphLayout, state.settings.animateGraph, mainCy.nodes().length)).run();
        }
    }

    function getPngDataUrl() {
        const activeCy = (mainCy && mainCy.elements().length > 0) ? mainCy : studioCy;
        if (!activeCy || activeCy.elements().length === 0) return null;
        const isLight = typeof document !== "undefined" &&
            document.documentElement &&
            document.documentElement.dataset &&
            document.documentElement.dataset.theme === "light";
        return activeCy.png({ full: true, scale: 2, bg: getPalette(isLight).canvasBg });
    }

    function exportPNG() {
        const dataUrl = getPngDataUrl();
        if (!dataUrl) {
            throw new Error("Graph is empty — add processes or resources before exporting.");
        }
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `deadlocklab-rag-${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function generateSVGString(state) {
        const cy = (mainCy && mainCy.nodes().length > 0) ? mainCy : studioCy;
        if (!cy || cy.nodes().length === 0) {
            throw new Error("Graph is empty — add processes or resources before exporting SVG.");
        }

        const isLight = state.settings.theme === "light";
        const pal = getPalette(isLight);

        let bb = cy.elements().boundingBox();
        if (bb.w < 10 && bb.h < 10) {
            const nodes = cy.nodes();
            nodes.forEach((n, idx) => {
                const angle = (2 * Math.PI * idx) / Math.max(1, nodes.length);
                n.position({ x: 320 + 180 * Math.cos(angle), y: 240 + 160 * Math.sin(angle) });
            });
            bb = cy.elements().boundingBox();
        }

        const pad = 70;
        const minX = bb.x1 - pad;
        const minY = bb.y1 - pad;
        const width = Math.max(480, Math.ceil(bb.w + pad * 2));
        const height = Math.max(340, Math.ceil(bb.h + pad * 2));

        const parts = [];
        parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">`);
        parts.push(`<defs>
            <marker id="arrow-req" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="${pal.reqEdge}"/>
            </marker>
            <marker id="arrow-alloc" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="${pal.allocEdge}"/>
            </marker>
            <marker id="arrow-dead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="${pal.deadBorder}"/>
            </marker>
        </defs>`);
        parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${pal.canvasBg}"/>`);

        const pairSet = new Set();
        cy.edges().forEach(e => {
            pairSet.add(`${e.source().id()}->${e.target().id()}`);
        });

        cy.edges().forEach(edge => {
            const sPos = edge.source().position();
            const tPos = edge.target().position();
            const dx = tPos.x - sPos.x;
            const dy = tPos.y - sPos.y;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;

            const sRadius = edge.source().hasClass("resource") ? 46 : 34;
            const tRadius = edge.target().hasClass("resource") ? 48 : 36;
            const x1 = sPos.x + ux * sRadius;
            const y1 = sPos.y + uy * sRadius;
            const x2 = tPos.x - ux * tRadius;
            const y2 = tPos.y - uy * tRadius;

            const hasReverse = pairSet.has(`${edge.target().id()}->${edge.source().id()}`);
            const isReq = edge.hasClass("request");
            const isDead = edge.hasClass("deadlock-edge");
            const stroke = isDead ? pal.deadBorder : (isReq ? pal.reqEdge : pal.allocEdge);
            const dash = isReq ? `stroke-dasharray="6,4"` : "";
            const marker = isDead ? "url(#arrow-dead)" : (isReq ? "url(#arrow-req)" : "url(#arrow-alloc)");

            let midX = (x1 + x2) / 2;
            let midY = (y1 + y2) / 2;
            if (hasReverse) {
                const nx = -uy * 26;
                const ny = ux * 26;
                const cx = midX + nx;
                const cyPt = midY + ny;
                parts.push(`<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cyPt.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="2.1" ${dash} marker-end="${marker}"/>`);
                midX = (x1 + 2 * cx + x2) / 4;
                midY = (y1 + 2 * cyPt + y2) / 4;
            } else {
                parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="2.1" ${dash} marker-end="${marker}"/>`);
            }

            if (state.settings.edgeLabels) {
                const lbl = escapeXml(edge.data("edgeLabel") || "");
                parts.push(`<rect x="${(midX - 24).toFixed(1)}" y="${(midY - 9).toFixed(1)}" width="48" height="16" rx="3" fill="${pal.edgeLabelBg}" opacity="0.92"/>`);
                parts.push(`<text x="${midX.toFixed(1)}" y="${(midY + 3).toFixed(1)}" fill="${pal.edgeLabelText}" font-family="JetBrains Mono, monospace" font-size="9.5" text-anchor="middle">${lbl}</text>`);
            }
        });

        cy.nodes().forEach(node => {
            const pos = node.position();
            const isProc = node.hasClass("process");
            const isDead = node.hasClass("deadlocked");
            const lines = String(node.data("label") || "").split("\n");

            if (isProc) {
                const border = isDead ? pal.deadBorder : (node.hasClass("waiting") ? pal.waitBorder : pal.procBorder);
                const fill = isDead ? pal.deadFill : pal.procFill;
                parts.push(`<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="32" fill="${fill}" stroke="${border}" stroke-width="2"/>`);
            } else {
                const border = node.hasClass("exhausted") ? pal.waitBorder : pal.resBorder;
                parts.push(`<rect x="${(pos.x - 47).toFixed(1)}" y="${(pos.y - 32).toFixed(1)}" width="94" height="64" rx="6" fill="${pal.resFill}" stroke="${border}" stroke-width="2"/>`);
            }

            const startY = pos.y - ((lines.length - 1) * 7.5);
            lines.forEach((ln, i) => {
                parts.push(`<text x="${pos.x.toFixed(1)}" y="${(startY + i * 14 + 4).toFixed(1)}" fill="${pal.nodeText}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" text-anchor="middle">${escapeXml(ln)}</text>`);
            });
        });

        parts.push(`</svg>`);
        return parts.join("\n");
    }

    function exportSVG(state) {
        const svgContent = generateSVGString(state);
        const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `deadlocklab-rag-${Date.now()}.svg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    window.RAGVisualizer = {
        buildElements,
        getPalette,
        init,
        render,
        refreshVisibleCanvas,
        resizeCanvases,
        animateFlow,
        setEdgeHidden,
        clearAllAnimations,
        suppressAutoEdgeAnimationOnce,
        zoomBy,
        fitMain,
        fitStudio,
        relayoutMain,
        getPngDataUrl,
        exportPNG,
        exportSVG
    };
})();
