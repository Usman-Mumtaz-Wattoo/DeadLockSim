/**
 * DeadlockLab — Master Application Controller (12 Deadlock Detection Simulator Modules).
 */
document.addEventListener("DOMContentLoaded", () => {
    const Store = window.DeadlockStore;
    const RAG = window.RAGVisualizer;
    const Curriculum = window.LearningCurriculum;
    const { state } = Store;

    const $ = id => document.getElementById(id);
    const esc = str => String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const MODULE_META = {
        overview:  { group: "Command & Telemetry", title: "Executive Overview" },
        rag:       { group: "Command & Telemetry", title: "RAG Visualizer" },
        processes: { group: "System Topology", title: "Process Manager" },
        resources: { group: "System Topology", title: "Resource Manager" },
        studio:    { group: "System Topology", title: "Simulation Studio" },
        analysis:  { group: "Algorithmic Labs", title: "Deadlock Analysis" },
        recovery:  { group: "Algorithmic Labs", title: "Recovery Center" },
        events:    { group: "Operations & Knowledge", title: "Event History" },
        scenarios: { group: "Operations & Knowledge", title: "Scenario Library" },
        learning:  { group: "Operations & Knowledge", title: "Learning Center" },
        reports:   { group: "Operations & Knowledge", title: "Reports & Analytics" },
        settings:  { group: "System", title: "Platform Settings" }
    };

    const HASH_ALIASES = {
        graph: "rag",
        relationships: "studio",
        detection: "analysis",
        activity: "events"
    };

    let activeModule = "overview";
    let selectedRagEntity = null;
    let detectDebounceTimer = null;

    // Stepper state
    let daStepIndex = 0;
    let daAutoTimer = null;

    // Simulation Studio playback timer
    let simTimer = null;

    // Filters
    let eventCategoryFilter = "all";
    let eventSearchQuery = "";
    const expandedEvents = new Set();
    let scenarioCategoryFilter = "all";
    let activeLearningChapter = "deadlock-definition";
    const coffmanToggles = {
        mutual_exclusion: true,
        hold_and_wait: true,
        no_preemption: true,
        circular_wait: true
    };

    // Cached recovery simulation preview
    let lastRecoverySim = null;

    // =========================================================================
    // TOASTS & MODALS
    // =========================================================================

    function showToast(message, type = "info") {
        const stack = $("toast-stack");
        if (!stack) return;
        const item = document.createElement("div");
        item.className = `toast ${type}`;
        item.textContent = message;
        stack.appendChild(item);
        setTimeout(() => {
            item.style.opacity = "0";
            setTimeout(() => item.remove(), 200);
        }, 3600);
    }

    function openModal({ title, bodyHtml, confirmLabel = "Confirm", danger = false, onConfirm }) {
        const backdrop = $("modal-backdrop");
        $("modal-title").textContent = title;
        $("modal-body").innerHTML = bodyHtml;

        const footer = $("modal-footer");
        footer.innerHTML = "";

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn btn-secondary btn-sm";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", closeModal);

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = danger ? "btn btn-danger-outline btn-sm" : "btn btn-gold btn-sm";
        okBtn.textContent = confirmLabel;
        okBtn.addEventListener("click", () => {
            const shouldClose = onConfirm ? onConfirm() !== false : true;
            if (shouldClose) closeModal();
        });

        footer.append(cancelBtn, okBtn);
        backdrop.hidden = false;
        refreshIcons();
    }

    function closeModal() {
        $("modal-backdrop").hidden = true;
    }

    $("modal-close-btn").addEventListener("click", closeModal);
    $("modal-backdrop").addEventListener("click", e => {
        if (e.target === $("modal-backdrop")) closeModal();
    });

    function refreshIcons() {
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    // =========================================================================
    // THEME SWITCHER (DARK / LIGHT) & SIDEBAR TOGGLE
    // =========================================================================

    function applyTheme(themeName, options = { notifyGraph: true }) {
        const normalized = themeName === "light" ? "light" : "dark";
        document.documentElement.dataset.theme = normalized;
        state.settings.theme = normalized;

        const isLight = normalized === "light";
        $("theme-icon-sun").hidden = isLight;
        $("theme-icon-moon").hidden = !isLight;
        $("theme-toggle-label").textContent = isLight ? "Dark" : "Light";
        $("setting-color-theme").value = normalized;

        Store.persistWorkspace();
        if (options.notifyGraph) {
            renderOverview(computeMetrics());
            RAG.render(state, false);
        }
    }

    $("theme-toggle-btn").addEventListener("click", () => {
        const nextTheme = state.settings.theme === "light" ? "dark" : "light";
        applyTheme(nextTheme);
        showToast(`Switched to ${nextTheme === "light" ? "Light" : "Dark"} theme.`);
    });

    function applySidebarCollapsedState(collapsed) {
        const shell = $("app-shell");
        shell.classList.toggle("sidebar-collapsed", Boolean(collapsed));
        state.settings.sidebarCollapsed = Boolean(collapsed);
        Store.persistWorkspace();
        setTimeout(() => {
            RAG.resizeCanvases();
        }, 200);
    }

    $("sidebar-toggle-btn").addEventListener("click", () => {
        const isCollapsed = $("app-shell").classList.contains("sidebar-collapsed");
        applySidebarCollapsedState(!isCollapsed);
    });

    $("sidebar-backdrop").addEventListener("click", () => {
        applySidebarCollapsedState(true);
    });

    function resolveModuleFromHash(hashStr) {
        const raw = String(hashStr || "").replace(/^#/, "").trim().toLowerCase();
        if (!raw) return "overview";
        if (HASH_ALIASES[raw]) return HASH_ALIASES[raw];
        return MODULE_META[raw] ? raw : "overview";
    }

    function navigateTo(moduleId, updateHash = true) {
        const resolved = MODULE_META[moduleId] ? moduleId : "overview";
        activeModule = resolved;

        document.querySelectorAll(".module-view").forEach(sec => {
            sec.classList.toggle("active", sec.dataset.module === resolved);
        });

        document.querySelectorAll(".nav-item[data-nav]").forEach(link => {
            link.classList.toggle("active", link.dataset.nav === resolved);
        });

        const meta = MODULE_META[resolved];
        $("breadcrumb-group").textContent = meta.group;
        $("breadcrumb-current").textContent = meta.title;

        if (updateHash && window.location.hash !== `#${resolved}`) {
            history.replaceState(null, "", `#${resolved}`);
        }

        // On mobile/tablet overlay, auto-collapse back to rail after selecting a page
        if (window.innerWidth <= 980 && !$("app-shell").classList.contains("sidebar-collapsed")) {
            applySidebarCollapsedState(true);
        }

        RAG.refreshVisibleCanvas(state, resolved);

        if (resolved === "reports") {
            renderReportsModule();
        }
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    window.addEventListener("hashchange", () => {
        navigateTo(resolveModuleFromHash(window.location.hash), false);
    });

    document.querySelectorAll("[data-nav]").forEach(el => {
        el.addEventListener("click", e => {
            e.preventDefault();
            navigateTo(el.dataset.nav);
        });
    });

    document.body.addEventListener("click", e => {
        const gotoBtn = e.target.closest("[data-goto]");
        if (gotoBtn) {
            e.preventDefault();
            navigateTo(gotoBtn.dataset.goto);
            return;
        }
        const loadBtn = e.target.closest("[data-load-scenario]");
        if (loadBtn) {
            e.preventDefault();
            const scId = loadBtn.dataset.loadScenario;
            const targetMod = loadBtn.dataset.openModule || "rag";
            const found = [...state.curatedScenarios, ...state.customScenarios].find(s => s.id === scId);
            if (found) {
                Store.loadScenarioPayload(found);
                showToast(`Loaded scenario "${found.title}"`, "success");
                navigateTo(targetMod);
            }
        }
    });

    // Global Topbar Controls
    $("global-undo-btn").addEventListener("click", () => {
        if (Store.undo()) showToast("Reverted to previous simulation state.");
    });
    $("global-redo-btn").addEventListener("click", () => {
        if (Store.redo()) showToast("Restored next simulation state.");
    });
    document.addEventListener("keydown", e => {
        const tag = (e.target && e.target.tagName) || "";
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
            if (Store.canUndo()) {
                e.preventDefault();
                Store.undo();
                showToast("Undo applied.");
            }
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
            if (Store.canRedo()) {
                e.preventDefault();
                Store.redo();
                showToast("Redo applied.");
            }
        }
    });

    $("topbar-scenarios-btn").addEventListener("click", () => navigateTo("scenarios"));
    $("global-state-pill").addEventListener("click", () => {
        navigateTo(state.lastDetection?.deadlock ? "recovery" : "analysis");
    });
    $("topbar-detect-btn").addEventListener("click", async () => {
        try {
            const res = await Store.runDetection({ log: true });
            daStepIndex = Math.max(0, (res.iterations?.length || 1) - 1);
            showToast(res.deadlock ? `Deadlock detected (${res.deadlocked_processes.join(", ")})` : "No deadlock detected.", res.deadlock ? "error" : "success");
            navigateTo("analysis");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // =========================================================================
    // GLOBAL CHROME & TELEMETRY SYNC
    // =========================================================================

    function computeMetrics() {
        const totalProcesses = state.processes.length;
        const totalResourceTypes = state.resources.length;
        const totalInstances = state.resources.reduce((s, r) => s + r.total, 0);
        const allocatedInstances = state.allocations.length;
        const availableInstances = Math.max(0, totalInstances - allocatedInstances);
        const pendingRequests = state.requests.length;
        const utilization = totalInstances > 0 ? ((allocatedInstances / totalInstances) * 100) : 0;

        const deadlockedSet = new Set(state.lastDetection?.deadlock ? state.lastDetection.deadlocked_processes : []);
        const waitingProcs = state.processes.filter(p => state.requests.some(r => r.process === p.name)).length;
        const activeProcs = state.processes.filter(p => state.allocations.some(a => a.process === p.name)).length;

        let systemState = "IDLE";
        if (deadlockedSet.size > 0) {
            systemState = "DEADLOCKED";
        } else if (totalProcesses === 0 && totalResourceTypes === 0) {
            systemState = "IDLE";
        } else if (pendingRequests > 0) {
            systemState = "CONTENTION";
        } else {
            systemState = "NOMINAL";
        }

        return {
            totalProcesses,
            totalResourceTypes,
            totalInstances,
            allocatedInstances,
            availableInstances,
            pendingRequests,
            utilization,
            deadlockedSet,
            waitingProcs,
            activeProcs,
            systemState
        };
    }

    function renderChrome(metrics) {
        $("nav-badge-processes").textContent = metrics.totalProcesses;
        $("nav-badge-resources").textContent = metrics.totalResourceTypes;
        $("nav-badge-edges").textContent = state.allocations.length + state.requests.length;
        $("nav-badge-events").textContent = state.events.length;
        $("nav-dot-deadlock").hidden = metrics.deadlockedSet.size === 0;

        $("global-undo-btn").disabled = !Store.canUndo();
        $("global-redo-btn").disabled = !Store.canRedo();

        const pill = $("global-state-pill");
        const label = $("global-state-label");
        pill.className = "status-pill";
        if (metrics.systemState === "DEADLOCKED") {
            pill.classList.add("state-deadlock");
            label.textContent = `DEADLOCK (${metrics.deadlockedSet.size})`;
        } else if (metrics.systemState === "CONTENTION") {
            pill.classList.add("state-contention");
            label.textContent = `CONTENTION (${metrics.pendingRequests} REQ)`;
        } else if (metrics.systemState === "NOMINAL") {
            pill.classList.add("state-nominal");
            label.textContent = "SYSTEM NOMINAL";
        } else {
            pill.classList.add("state-idle");
            label.textContent = "SYSTEM IDLE";
        }
    }

    // =========================================================================
    // MODULE 1: EXECUTIVE OVERVIEW
    // =========================================================================

    const renderOverview = createOverview({ state, RAG, $, esc });

    // =========================================================================
    // MODULE 2: RAG VISUALIZER & ENTITY INSPECTOR
    // =========================================================================

    function renderRagInspector() {
        const body = $("rag-inspector-body");
        if (!body) return;

        if (!selectedRagEntity) {
            const cycles = state.lastDetection?.coffman_conditions?.circular_wait?.cycles || [];
            body.innerHTML = `
                <div class="empty-placeholder" style="text-align:left;">
                    <strong style="color:var(--ivory);display:block;margin-bottom:6px;">No Graph Element Selected</strong>
                    Click any <strong>Process circle</strong>, <strong>Resource chamber</strong>, or <strong>directed edge</strong> on the canvas to inspect live telemetry and execute quick actions.
                </div>
                <div>
                    <div class="inspector-section-title">Graph Summary</div>
                    <div class="inspector-kv"><span>Processes (Circles)</span><span class="mono">${state.processes.length}</span></div>
                    <div class="inspector-kv"><span>Resources (Chambers)</span><span class="mono">${state.resources.length}</span></div>
                    <div class="inspector-kv"><span>Allocation Edges (R → P)</span><span class="mono">${state.allocations.length}</span></div>
                    <div class="inspector-kv"><span>Request Edges (P → R)</span><span class="mono">${state.requests.length}</span></div>
                    <div class="inspector-kv"><span>Detected Cycles</span><span class="mono">${cycles.length}</span></div>
                </div>
            `;
            return;
        }

        if (selectedRagEntity.entityType === "process") {
            const pName = selectedRagEntity.entityName;
            const exists = state.processes.some(p => p.name === pName);
            if (!exists) {
                selectedRagEntity = null;
                renderRagInspector();
                return;
            }
            const held = state.allocations.filter(a => a.process === pName);
            const reqs = state.requests.filter(r => r.process === pName);
            const isDead = state.lastDetection?.deadlocked_processes?.includes(pName);

            body.innerHTML = `
                <div>
                    <span class="badge ${isDead ? "badge-crimson" : (reqs.length ? "badge-gold" : "badge-sage")}">
                        ${isDead ? "DEADLOCKED PROCESS" : (reqs.length ? "WAITING PROCESS" : "PROCESS ENTITY")}
                    </span>
                    <h3 class="mono" style="font-size:18px;margin-top:8px;">${esc(pName)}</h3>
                </div>
                <div>
                    <div class="inspector-kv"><span>Held Instances</span><span class="mono">${held.length}</span></div>
                    <div class="inspector-kv"><span>Pending Requests</span><span class="mono">${reqs.length}</span></div>
                </div>
                <div>
                    <div class="inspector-section-title">Held Resources (R → ${esc(pName)})</div>
                    ${held.length ? `<div class="pill-list">${held.map(h => `<span class="mini-pill">${esc(h.resource)} <button type="button" data-quick-release="${esc(pName)}::${esc(h.resource)}" title="Release 1 instance">×</button></span>`).join("")}</div>` : `<span style="font-size:12px;color:var(--text-subtle);">None</span>`}
                </div>
                <div>
                    <div class="inspector-section-title">Pending Requests (${esc(pName)} → R)</div>
                    ${reqs.length ? `<div class="pill-list">${reqs.map(r => `<span class="mini-pill">${esc(r.resource)} <button type="button" data-quick-cancel="${esc(pName)}::${esc(r.resource)}" title="Cancel 1 request">×</button></span>`).join("")}</div>` : `<span style="font-size:12px;color:var(--text-subtle);">None</span>`}
                </div>
                <div style="margin-top:auto;padding-top:12px;">
                    <button type="button" class="btn btn-danger-outline btn-sm btn-block" data-quick-kill="${esc(pName)}">Terminate / Remove ${esc(pName)}</button>
                </div>
            `;
            return;
        }

        if (selectedRagEntity.entityType === "resource") {
            const rName = selectedRagEntity.entityName;
            const res = state.resources.find(r => r.name === rName);
            if (!res) {
                selectedRagEntity = null;
                renderRagInspector();
                return;
            }
            const holders = state.allocations.filter(a => a.resource === rName).map(a => a.process);
            const waiters = state.requests.filter(r => r.resource === rName).map(r => r.process);
            const allocCount = res.total - res.available;

            body.innerHTML = `
                <div>
                    <span class="badge ${res.available === 0 ? "badge-gold" : "badge-sage"}">
                        ${res.total > 1 ? "MULTI-INSTANCE POOL" : "EXCLUSIVE MUTEX"}
                    </span>
                    <h3 class="mono" style="font-size:18px;margin-top:8px;">${esc(rName)}</h3>
                </div>
                <div>
                    <div class="inspector-kv"><span>Total Capacity</span><span class="mono">${res.total}</span></div>
                    <div class="inspector-kv"><span>Allocated</span><span class="mono">${allocCount}</span></div>
                    <div class="inspector-kv"><span>Available</span><span class="mono">${res.available}</span></div>
                </div>
                <div>
                    <div class="inspector-section-title">Current Holders</div>
                    <div style="font-size:12px;" class="mono">${holders.length ? esc(holders.join(", ")) : "None"}</div>
                </div>
                <div>
                    <div class="inspector-section-title">Waiting Processes</div>
                    <div style="font-size:12px;" class="mono">${waiters.length ? esc(waiters.join(", ")) : "None"}</div>
                </div>
                <div style="margin-top:auto;padding-top:12px;">
                    <button type="button" class="btn btn-secondary btn-sm btn-block" data-edit-resource="${esc(rName)}">Reconfigure ${esc(rName)}</button>
                </div>
            `;
            return;
        }

        if (selectedRagEntity.entityType === "edge") {
            const isReq = selectedRagEntity.edgeKind === "request";
            const pName = selectedRagEntity.process;
            const rName = selectedRagEntity.resource;
            const cnt = selectedRagEntity.instances || 1;
            body.innerHTML = `
                <div>
                    <span class="badge ${isReq ? "badge-gold" : "badge-sage"}">
                        ${isReq ? "REQUEST EDGE (P → R)" : "ALLOCATION EDGE (R → P)"}
                    </span>
                    <h3 class="mono" style="font-size:16px;margin-top:8px;">
                        ${isReq ? `${esc(pName)} → ${esc(rName)}` : `${esc(rName)} → ${esc(pName)}`}
                    </h3>
                </div>
                <div>
                    <div class="inspector-kv"><span>Edge Semantics</span><span>${isReq ? "Process awaits Resource" : "Resource held by Process"}</span></div>
                    <div class="inspector-kv"><span>Instance Multiplicity</span><span class="mono">${cnt}</span></div>
                </div>
                <div style="margin-top:auto;padding-top:12px;display:flex;flex-direction:column;gap:8px;">
                    ${isReq
                        ? `<button type="button" class="btn btn-gold btn-sm btn-block" data-quick-grant="${esc(pName)}::${esc(rName)}">Allocate 1 Instance Now</button>
                           <button type="button" class="btn btn-danger-outline btn-sm btn-block" data-quick-cancel="${esc(pName)}::${esc(rName)}">Cancel 1 Request</button>`
                        : `<button type="button" class="btn btn-secondary btn-sm btn-block" data-quick-release="${esc(pName)}::${esc(rName)}">Release 1 Instance</button>`
                    }
                </div>
            `;
        }
    }

    async function performAnimatedRelease(p, r, count = 1) {
        const held = state.allocations.filter(a => a.process === p && a.resource === r).length;
        if (held < count) {
            throw new Error(`${p} only holds ${held} instance(s) of ${r}.`);
        }
        if (state.settings.animateGraph) {
            const stepMs = Number($("sim-speed-select")?.value) || 1600;
            const hideId = held === count ? `alloc-${r}-${p}` : null;
            await RAG.animateFlow({
                sourceId: `p-${p}`,
                targetId: `r-${r}`,
                kind: "release",
                mode: "retract",
                duration: Math.max(550, Math.round(stepMs * 0.58)),
                hideEdgeId: hideId,
                badge: "RELEASE"
            });
        }
        Store.releaseResource(p, r, count);
    }

    document.body.addEventListener("click", e => {
        const relBtn = e.target.closest("[data-quick-release]");
        if (relBtn) {
            const [p, r] = relBtn.dataset.quickRelease.split("::");
            performAnimatedRelease(p, r, 1)
                .then(() => showToast(`Released 1× ${r} from ${p}.`, "success"))
                .catch(err => showToast(err.message, "error"));
            return;
        }
        const cancelBtn = e.target.closest("[data-quick-cancel]");
        if (cancelBtn) {
            const [p, r] = cancelBtn.dataset.quickCancel.split("::");
            Store.cancelRequest(p, r, 1);
            showToast(`Cancelled request ${p} → ${r}.`);
            return;
        }
        const grantBtn = e.target.closest("[data-quick-grant]");
        if (grantBtn) {
            const [p, r] = grantBtn.dataset.quickGrant.split("::");
            try {
                Store.allocateResource(p, r, 1);
                showToast(`Allocated 1× ${r} to ${p}.`, "success");
            } catch (err) {
                showToast(err.message, "error");
            }
            return;
        }
        const killBtn = e.target.closest("[data-quick-kill]");
        if (killBtn) {
            const p = killBtn.dataset.quickKill;
            try {
                Store.removeProcess(p);
                selectedRagEntity = null;
                showToast(`Removed process ${p}.`);
            } catch (err) {
                showToast(err.message, "error");
            }
            return;
        }
        const editResBtn = e.target.closest("[data-edit-resource]");
        if (editResBtn) {
            openResourceEditModal(editResBtn.dataset.editResource);
        }
    });

    $("rag-layout-select").addEventListener("change", e => {
        state.settings.graphLayout = e.target.value;
        $("setting-graph-layout").value = e.target.value;
        Store.persistWorkspace();
        RAG.render(state, true);
        Store.logEvent("system", `RAG layout changed to ${e.target.value}.`);
    });
    $("rag-zoom-in-btn").addEventListener("click", () => RAG.zoomBy(1.22));
    $("rag-zoom-out-btn").addEventListener("click", () => RAG.zoomBy(0.82));
    $("rag-fit-btn").addEventListener("click", () => RAG.fitMain());

    // Full Screen toggle for RAG Chart + Chart Options Toolbar
    const ragCanvasPanel = $("rag-canvas-panel");
    const ragFullscreenBtn = $("rag-fullscreen-btn");

    function isRagPanelFullscreen() {
        if (!ragCanvasPanel) return false;
        const nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        return nativeFsEl === ragCanvasPanel || ragCanvasPanel.classList.contains("is-fullscreen");
    }

    function syncRagFullscreenUI() {
        if (!ragCanvasPanel || !ragFullscreenBtn) return;
        const active = isRagPanelFullscreen();
        ragFullscreenBtn.classList.toggle("active", active);
        ragFullscreenBtn.setAttribute("aria-pressed", active ? "true" : "false");
        ragFullscreenBtn.title = active ? "Exit Full Screen (Esc)" : "Full Screen Chart";
        const enterIcon = ragFullscreenBtn.querySelector(".fs-icon-enter");
        const exitIcon = ragFullscreenBtn.querySelector(".fs-icon-exit");
        if (enterIcon) enterIcon.hidden = active;
        if (exitIcon) exitIcon.hidden = !active;
        document.body.classList.toggle("rag-fs-lock", ragCanvasPanel.classList.contains("is-fullscreen"));

        RAG.resizeCanvases();
        setTimeout(() => RAG.resizeCanvases(), 120);
    }

    async function toggleRagFullscreen() {
        if (!ragCanvasPanel) return;
        const nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement;

        if (isRagPanelFullscreen()) {
            ragCanvasPanel.classList.remove("is-fullscreen");
            if (nativeFsEl === ragCanvasPanel) {
                try {
                    if (document.exitFullscreen) await document.exitFullscreen();
                    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
                } catch (_) {
                    // Fallback class already cleared
                }
            }
            syncRagFullscreenUI();
            return;
        }

        // Try native browser Fullscreen API first; seamlessly fall back to viewport overlay
        const reqFs = ragCanvasPanel.requestFullscreen || ragCanvasPanel.webkitRequestFullscreen;
        if (reqFs) {
            try {
                await reqFs.call(ragCanvasPanel);
                syncRagFullscreenUI();
                return;
            } catch (_) {
                // Fall back to CSS fixed fullscreen mode below
            }
        }
        ragCanvasPanel.classList.add("is-fullscreen");
        syncRagFullscreenUI();
    }

    if (ragFullscreenBtn) {
        ragFullscreenBtn.addEventListener("click", toggleRagFullscreen);
    }
    document.addEventListener("fullscreenchange", syncRagFullscreenUI);
    document.addEventListener("webkitfullscreenchange", syncRagFullscreenUI);
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && ragCanvasPanel && ragCanvasPanel.classList.contains("is-fullscreen")) {
            ragCanvasPanel.classList.remove("is-fullscreen");
            syncRagFullscreenUI();
        }
    });

    $("rag-relayout-btn").addEventListener("click", () => RAG.relayoutMain(state));
    $("rag-export-png-btn").addEventListener("click", () => {
        try {
            RAG.exportPNG();
            showToast("Exported high-resolution PNG.", "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });
    $("rag-export-svg-btn").addEventListener("click", () => {
        try {
            RAG.exportSVG(state);
            showToast("Exported scalable vector SVG.", "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // =========================================================================
    // MODULE 3: PROCESS MANAGER
    // =========================================================================

    $("pm-create-form").addEventListener("submit", e => {
        e.preventDefault();
        try {
            const created = Store.addProcess($("pm-process-name").value);
            $("pm-create-form").reset();
            showToast(`Created process ${created}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    $("quick-add-process-btn").addEventListener("click", () => {
        try {
            const name = Store.addProcess(Store.nextProcessName());
            showToast(`Registered ${name}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    function renderProcessManager(metrics) {
        $("pm-table-count").textContent = `${state.processes.length} process${state.processes.length === 1 ? "" : "es"}`;
        const wrap = $("pm-table-container");
        if (state.processes.length === 0) {
            wrap.innerHTML = `<div class="empty-placeholder">No processes in active table. Use the form on the left or click "Quick Add Next (P#)".</div>`;
            return;
        }

        const rows = state.processes.map(p => {
            const held = state.allocations.filter(a => a.process === p.name);
            const reqs = state.requests.filter(r => r.process === p.name);
            const isDead = metrics.deadlockedSet.has(p.name);
            const statusBadge = isDead
                ? `<span class="badge badge-crimson">DEADLOCKED</span>`
                : (reqs.length > 0
                    ? `<span class="badge badge-gold">WAITING</span>`
                    : (held.length > 0 ? `<span class="badge badge-sage">ACTIVE</span>` : `<span class="badge">IDLE</span>`));

            const heldPills = held.length
                ? `<div class="pill-list">${held.map(h => `<span class="mini-pill">${esc(h.resource)} <button type="button" data-quick-release="${esc(p.name)}::${esc(h.resource)}" title="Release">×</button></span>`).join("")}</div>`
                : `<span style="color:var(--text-subtle);">—</span>`;

            const reqPills = reqs.length
                ? `<div class="pill-list">${reqs.map(r => `<span class="mini-pill">${esc(r.resource)} <button type="button" data-quick-cancel="${esc(p.name)}::${esc(r.resource)}" title="Cancel">×</button></span>`).join("")}</div>`
                : `<span style="color:var(--text-subtle);">—</span>`;

            return `
                <tr>
                    <td class="mono" style="font-weight:600;color:var(--ivory);">${esc(p.name)}</td>
                    <td>${statusBadge}</td>
                    <td>${heldPills}</td>
                    <td>${reqPills}</td>
                    <td class="mono">${held.length}</td>
                    <td class="mono">${reqs.length}</td>
                    <td style="text-align:right;">
                        <button type="button" class="btn btn-danger-outline btn-xs" data-quick-kill="${esc(p.name)}">Remove</button>
                    </td>
                </tr>
            `;
        }).join("");

        wrap.innerHTML = `
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Process</th>
                        <th>State</th>
                        <th>Held Resources</th>
                        <th>Pending Requests</th>
                        <th>Held #</th>
                        <th>Req #</th>
                        <th style="text-align:right;">Actions</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        `;
    }

    // =========================================================================
    // MODULE 4: RESOURCE MANAGER
    // =========================================================================

    $("rm-create-form").addEventListener("submit", e => {
        e.preventDefault();
        try {
            const name = Store.addResource($("rm-resource-name").value, $("rm-resource-instances").value);
            $("rm-create-form").reset();
            $("rm-resource-instances").value = "1";
            showToast(`Created resource ${name}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    $("quick-add-resource-btn").addEventListener("click", () => {
        try {
            const name = Store.addResource(Store.nextResourceName(), 1);
            showToast(`Created single-instance resource ${name}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    function openResourceEditModal(resName) {
        const res = state.resources.find(r => r.name === resName);
        if (!res) return;
        const allocated = res.total - res.available;
        openModal({
            title: `Configure Resource ${res.name}`,
            confirmLabel: "Save Changes",
            bodyHtml: `
                <div class="stacked-form">
                    <div class="form-field">
                        <label for="modal-res-name">Resource Identifier</label>
                        <input type="text" id="modal-res-name" value="${esc(res.name)}" maxlength="24">
                    </div>
                    <div class="form-field">
                        <label for="modal-res-total">Total Instances (Minimum ${Math.max(1, allocated)} currently required)</label>
                        <input type="number" id="modal-res-total" min="${Math.max(1, allocated)}" max="100" value="${res.total}">
                    </div>
                </div>
            `,
            onConfirm: () => {
                try {
                    Store.updateResource(
                        res.name,
                        $("modal-res-name").value,
                        $("modal-res-total").value
                    );
                    showToast("Resource configuration updated.", "success");
                    return true;
                } catch (err) {
                    showToast(err.message, "error");
                    return false;
                }
            }
        });
    }

    function renderResourceManager() {
        $("rm-table-count").textContent = `${state.resources.length} resource${state.resources.length === 1 ? "" : "s"}`;
        const wrap = $("rm-table-container");
        if (state.resources.length === 0) {
            wrap.innerHTML = `<div class="empty-placeholder">No resource types configured yet. Create single-instance locks or multi-instance resource pools on the left.</div>`;
            return;
        }

        const rows = state.resources.map(r => {
            const alloc = r.total - r.available;
            const reqCnt = state.requests.filter(q => q.resource === r.name).length;
            const util = r.total > 0 ? Math.round((alloc / r.total) * 100) : 0;
            return `
                <tr>
                    <td class="mono" style="font-weight:600;color:var(--ivory);">${esc(r.name)}</td>
                    <td><span class="badge">${r.total > 1 ? "Multi-Instance" : "Exclusive"}</span></td>
                    <td class="mono">
                        <div style="display:inline-flex;align-items:center;gap:6px;">
                            <button type="button" class="icon-btn" style="width:22px;height:22px;" data-step-res="${esc(r.name)}::-1" ${r.total <= Math.max(1, alloc) ? "disabled" : ""}>−</button>
                            <span>${r.total}</span>
                            <button type="button" class="icon-btn" style="width:22px;height:22px;" data-step-res="${esc(r.name)}::1">+</button>
                        </div>
                    </td>
                    <td class="mono">${alloc}</td>
                    <td class="mono" style="color:${r.available === 0 ? "var(--violet-text)" : "var(--sage-text)"};">${r.available}</td>
                    <td class="mono">${reqCnt}</td>
                    <td class="mono">${util}%</td>
                    <td style="text-align:right;white-space:nowrap;">
                        <button type="button" class="btn btn-secondary btn-xs" data-edit-resource="${esc(r.name)}">Edit</button>
                        <button type="button" class="btn btn-danger-outline btn-xs" data-del-resource="${esc(r.name)}">Delete</button>
                    </td>
                </tr>
            `;
        }).join("");

        wrap.innerHTML = `
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Resource</th>
                        <th>Type</th>
                        <th>Total</th>
                        <th>Allocated</th>
                        <th>Available</th>
                        <th>Waiting</th>
                        <th>Util %</th>
                        <th style="text-align:right;">Actions</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        `;
    }

    $("rm-table-container").addEventListener("click", e => {
        const stepBtn = e.target.closest("[data-step-res]");
        if (stepBtn) {
            const [rName, deltaStr] = stepBtn.dataset.stepRes.split("::");
            const res = state.resources.find(x => x.name === rName);
            if (res) {
                try {
                    Store.updateResource(rName, rName, res.total + Number(deltaStr));
                } catch (err) {
                    showToast(err.message, "error");
                }
            }
            return;
        }
        const delBtn = e.target.closest("[data-del-resource]");
        if (delBtn) {
            const rName = delBtn.dataset.delResource;
            try {
                Store.removeResource(rName);
                showToast(`Removed resource ${rName}.`);
            } catch (err) {
                showToast(err.message, "error");
            }
        }
    });

    // =========================================================================
    // MODULE 5: DEADLOCK ANALYSIS (MATRICES & STEPPER)
    // =========================================================================

    function stopDaAutoPlay() {
        if (daAutoTimer) {
            clearInterval(daAutoTimer);
            daAutoTimer = null;
            $("da-step-play").innerHTML = `<i data-lucide="play"></i><span>Auto-play</span>`;
            refreshIcons();
        }
    }

    $("analysis-run-btn").addEventListener("click", async () => {
        stopDaAutoPlay();
        try {
            const res = await Store.runDetection({ log: true });
            daStepIndex = 0;
            renderDeadlockAnalysis();
            showToast(res.deadlock ? "Deadlock confirmed — step through trace below." : "No deadlock — inspect step trace below.", res.deadlock ? "error" : "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    $("da-step-first").addEventListener("click", () => {
        stopDaAutoPlay();
        daStepIndex = 0;
        renderDeadlockAnalysis();
    });
    $("da-step-prev").addEventListener("click", () => {
        stopDaAutoPlay();
        daStepIndex = Math.max(0, daStepIndex - 1);
        renderDeadlockAnalysis();
    });
    $("da-step-next").addEventListener("click", () => {
        stopDaAutoPlay();
        const maxIdx = Math.max(0, (state.lastDetection?.iterations?.length || 1) - 1);
        daStepIndex = Math.min(maxIdx, daStepIndex + 1);
        renderDeadlockAnalysis();
    });
    $("da-step-last").addEventListener("click", () => {
        stopDaAutoPlay();
        daStepIndex = Math.max(0, (state.lastDetection?.iterations?.length || 1) - 1);
        renderDeadlockAnalysis();
    });
    $("da-step-play").addEventListener("click", () => {
        if (daAutoTimer) {
            stopDaAutoPlay();
            return;
        }
        const iters = state.lastDetection?.iterations || [];
        if (iters.length <= 1) return;
        if (daStepIndex >= iters.length - 1) daStepIndex = 0;
        $("da-step-play").innerHTML = `<i data-lucide="pause"></i><span>Pause</span>`;
        refreshIcons();
        renderDeadlockAnalysis();
        daAutoTimer = setInterval(() => {
            const maxIdx = (state.lastDetection?.iterations?.length || 1) - 1;
            if (daStepIndex < maxIdx) {
                daStepIndex += 1;
                renderDeadlockAnalysis();
            } else {
                stopDaAutoPlay();
            }
        }, 1250);
    });

    const resourceChartSelect = $("da-chart-resource");
    resourceChartSelect.addEventListener("change", () => renderDetectionWorkChart(state.lastDetection));

    function renderDetectionWorkChart(detection) {
        const canvas = $("da-work-chart");
        const resources = detection?.resource_names || [];
        const iterations = detection?.iterations || [];
        const { options, value: previousResource } = resourceChartSelect;
        if (options.length !== resources.length || resources.some((name, i) => options[i].value !== name)) {
            resourceChartSelect.replaceChildren(...resources.map(name => new Option(name, name)));
            if (resources.includes(previousResource)) resourceChartSelect.value = previousResource;
        }
        resourceChartSelect.parentElement.hidden = !resources.length || !iterations.length;
        if (!resources.length || !iterations.length) {
            canvas.innerHTML = '<p class="empty-placeholder">Add resources and run detection to chart their availability.</p>';
            return;
        }

        const resource = resourceChartSelect.value;
        const values = iterations.map(step => step.work_after[resource]);
        const max = values.reduce((highest, value) => Math.max(highest, value), 0);
        const tickSize = Math.max(1, Math.ceil(max / 3));
        const x = index => 46 + index * 448 / Math.max(1, values.length - 1);
        const y = units => 143 - 122 * units / (tickSize * 3);
        const selected = Math.min(daStepIndex, values.length - 1);
        const trace = values.map((units, index) =>
            index ? `H ${x(index)} V ${y(units)}` : `M ${x(index)} ${y(units)}`).join(" ");
        const grid = [0, 1, 2, 3].map(tick => {
            const units = tick * tickSize;
            return `<line x1="46" x2="494" y1="${y(units)}" y2="${y(units)}"/>
                <text x="37" y="${y(units)}" text-anchor="end" dominant-baseline="middle">${units}</text>`;
        }).join("");
        const last = values.length - 1;
        const ticks = new Set([0, Math.floor(last / 2), last]);
        const labels = [...ticks].map(i =>
            `<text x="${x(i)}" y="167" text-anchor="${i === 0 ? "start" : i === last ? "end" : "middle"}">${i + 1}</text>`).join("");
        canvas.innerHTML = `
            <div class="da-chart-readout"><strong>${values[selected]}</strong><span>available at step ${selected + 1}</span></div>
            <svg class="da-work-svg" viewBox="0 0 512 180" role="img" aria-labelledby="da-work-chart-description">
                <title id="da-work-chart-description">${esc(resource)} availability starts at ${values[0]},
                    ends at ${values[last]}, and is ${values[selected]} at step ${selected + 1}.</title>
                <g class="da-chart-gridlines">${grid}${labels}</g>
                ${last ? `<path class="da-chart-area" d="${trace} V 143 H 46 Z"/>` : ""}
                <path class="da-chart-trace" d="${trace}"/>
                <line class="da-chart-cursor" x1="${x(selected)}" x2="${x(selected)}" y1="14" y2="143"/>
                <circle class="da-chart-point" cx="${x(selected)}" cy="${y(values[selected])}" r="5"/>
            </svg>
            <div class="da-chart-caption"><span>Y · Resource instances</span><span>X · Detection step</span></div>`;
    }

    function renderDetectionOutcomes(detection) {
        const container = $("da-outcomes-chart");
        const total = detection?.process_names?.length || 0;
        if (!total) {
            container.innerHTML = '<p class="empty-placeholder">Add processes and run detection to see their outcomes.</p>';
            return;
        }
        const blocked = detection.deadlocked_processes.length;
        const percent = blocked * 100 / total;
        container.innerHTML = `
            <div class="da-outcomes">
                <div class="da-outcomes-ring">
                    <svg viewBox="0 0 120 120" aria-hidden="true">
                        <circle class="da-ring-base" cx="60" cy="60" r="50"/>
                        ${blocked ? `<circle class="da-ring-blocked" cx="60" cy="60" r="50" pathLength="100"
                            stroke-dasharray="${percent} 100" transform="rotate(-90 60 60)"/>` : ""}
                    </svg>
                    <div><strong>${total}</strong><span>Processes</span></div>
                </div>
                <dl class="da-chart-legend">
                    <div><dt>Can complete</dt><dd>${total - blocked}</dd></div>
                    <div><dt>Deadlocked</dt><dd>${blocked}</dd></div>
                </dl>
            </div>`;
    }

    function renderDetectionStepper(iterations) {
        const step = iterations[daStepIndex];
        const total = iterations.length;
        const position = step ? daStepIndex + 1 : 0;
        $("da-step-counter").textContent = `Step ${position} / ${total}`;
        const progress = $("da-step-progress");
        progress.max = Math.max(1, total);
        progress.value = position;
        $("da-step-first").disabled = $("da-step-prev").disabled = position <= 1;
        $("da-step-last").disabled = $("da-step-next").disabled = position >= total;
        $("da-step-play").disabled = total < 2;

        const stage = $("da-stepper-stage");
        if (!step) {
            stage.innerHTML = '<p class="empty-placeholder">Run detection to generate a step-by-step trace.</p>';
            return;
        }
        const phases = {
            init: "Initialization", complete: "Process can finish",
            defer: "Waiting for resources", conclusion: "Final result"
        };
        const titles = {
            init: "Set the starting state",
            complete: `${step.process} can finish`,
            defer: `${step.process} must wait`
        };
        const title = titles[step.phase] || step.title;
        const work = Object.entries(step.work_after);
        const ready = Object.values(step.finish_state).filter(Boolean).length;
        const remaining = Object.keys(step.finish_state).length - ready;
        const workMarkup = work.map(([name, after]) => {
            const before = step.work_before[name];
            return `<div><dt>${esc(name)}</dt><dd>${before !== after ? `<span>${before} → </span>` : ""}${after}</dd></div>`;
        }).join("");
        const comparisons = (step.comparisons || []).map(c => `
            <li class="${c.satisfied ? "da-check-pass" : "da-check-fail"}">
                <strong>${esc(c.resource)}</strong>
                <span>${c.requested} requested · ${c.work} available</span>
                <b>${c.satisfied ? "Enough" : "Short"}</b>
            </li>`).join("");
        stage.innerHTML = `
            <div class="da-step-heading">
                <span class="da-step-phase">${esc(phases[step.phase] || step.phase)}${step.pass_number ? ` · Pass ${step.pass_number}` : ""}</span>
                <h3>${esc(title)}</h3>
                ${step.phase === "init" ? "<p>Start with the free resource instances. Mark processes that hold nothing as finished for the detection check.</p>" : ""}
            </div>
            <div class="da-step-summary">
                <section>
                    <h4>Work <span>Available resource instances</span></h4>
                    ${workMarkup ? `<dl class="da-step-work">${workMarkup}</dl>` : "<p>No resources in this trace.</p>"}
                </section>
                <section>
                    <h4>Finish <span>Processes in this step</span></h4>
                    <dl class="da-step-finish"><div><dt>Marked finished</dt><dd>${ready}</dd></div>
                    <div><dt>Still unresolved</dt><dd>${remaining}</dd></div></dl>
                </section>
            </div>
            ${comparisons ? `<ul class="da-step-checks" aria-label="Resource request checks">${comparisons}</ul>` : ""}
            <details class="da-step-notes"><summary>Read the algorithm’s explanation</summary><p>${esc(step.beginner_explanation)}</p></details>`;
    }

    function renderDeadlockAnalysis() {
        const det = state.lastDetection;
        const banner = $("analysis-verdict-banner");
        renderDetectionOutcomes(det);

        if (!det) {
            renderDetectionWorkChart(null);
            banner.className = "verdict-banner";
            banner.innerHTML = `<div><div class="verdict-title">AWAITING DETECTION PASS</div><div class="verdict-desc">Click "Execute Detection Pass" to compute formal Work/Finish matrix reduction on the Python backend.</div></div>`;
            renderDetectionStepper([]);
            $("da-vectors-box").innerHTML = "";
            $("da-finish-box").innerHTML = "";
            $("da-allocation-matrix").innerHTML = "";
            $("da-request-matrix").innerHTML = "";
            $("da-coffman-box").innerHTML = "";
            $("da-completion-breakdown").innerHTML = "";
            return;
        }

        const iters = det.iterations || [];
        if (daStepIndex >= iters.length) {
            daStepIndex = Math.max(0, iters.length - 1);
        }
        const activeStep = iters[daStepIndex] || null;
        renderDetectionWorkChart(det);

        banner.className = `verdict-banner ${det.deadlock ? "deadlock" : "safe"}`;
        banner.innerHTML = `
            <div>
                <div class="verdict-title">${esc(det.status)}</div>
                <div class="verdict-desc">${esc(det.explanation)}</div>
            </div>
            ${det.deadlock ? `<button type="button" class="btn btn-gold btn-sm" data-goto="recovery">Open Recovery Center</button>` : `<span class="badge badge-sage">DEADLOCK-FREE</span>`}
        `;

        renderDetectionStepper(iters);

        const rNames = det.resource_names || [];
        const pNames = det.process_names || [];
        const stepWork = activeStep?.work_after || det.available || {};
        const stepFinish = activeStep?.finish_state || det.final_finish || {};
        const highlightedProcess = activeStep?.process || null;
        const deadSet = new Set(det.deadlocked_processes || []);

        const renderMatrixCell = rawVal => {
            const num = Number(rawVal ?? 0);
            const cls = num > 0
                ? (num > 1 ? "matrix-cell is-nonzero is-multi" : "matrix-cell is-nonzero")
                : "matrix-cell is-zero";
            return `<td class="${cls}">${num}</td>`;
        };

        if (rNames.length === 0) {
            $("da-vectors-box").innerHTML = `<div class="empty-placeholder">Zero resources configured.</div>`;
        } else {
            $("da-vectors-box").innerHTML = `
                <table class="matrix-table">
                    <thead>
                        <tr><th>Vector</th>${rNames.map(r => `<th>${esc(r)}</th>`).join("")}</tr>
                    </thead>
                    <tbody>
                        <tr><td class="row-label">Total (E)</td>${rNames.map(r => renderMatrixCell(det.total_resources[r])).join("")}</tr>
                        <tr><td class="row-label">Initial Available (A)</td>${rNames.map(r => renderMatrixCell(det.available[r])).join("")}</tr>
                        <tr class="active-step-row"><td class="row-label">Work (Step ${daStepIndex + 1})</td>${rNames.map(r => renderMatrixCell(stepWork[r])).join("")}</tr>
                        <tr><td class="row-label">Final Work</td>${rNames.map(r => renderMatrixCell(det.final_work[r])).join("")}</tr>
                    </tbody>
                </table>
            `;
        }

        if (pNames.length === 0) {
            $("da-finish-box").innerHTML = `<div class="empty-placeholder">Zero processes configured.</div>`;
        } else {
            $("da-finish-box").innerHTML = `
                <table class="matrix-table">
                    <thead>
                        <tr><th>Process</th><th>Initial Finish</th><th>Step ${daStepIndex + 1} Finish</th><th>Final Verdict</th></tr>
                    </thead>
                    <tbody>
                        ${pNames.map(p => `
                            <tr class="${p === highlightedProcess ? "active-step-row" : ""} ${deadSet.has(p) ? "deadlocked-row" : ""}">
                                <td class="row-label">${esc(p)}</td>
                                <td>${det.initial_finish[p] ? "True" : "False"}</td>
                                <td><span class="badge ${stepFinish[p] ? "badge-sage" : "badge-gold"}">${stepFinish[p] ? "True" : "False"}</span></td>
                                <td><span class="badge ${det.final_finish[p] ? "badge-sage" : "badge-crimson"}">${det.final_finish[p] ? "CAN COMPLETE" : "DEADLOCKED"}</span></td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        }

        const buildMatrixHtml = matrixObj => {
            if (!pNames.length || !rNames.length) {
                return `<div class="empty-placeholder">Add both processes and resources to populate matrix cells.</div>`;
            }
            return `
                <table class="matrix-table">
                    <thead>
                        <tr><th>Process</th>${rNames.map(r => `<th>${esc(r)}</th>`).join("")}</tr>
                    </thead>
                    <tbody>
                        ${pNames.map(p => `
                            <tr class="${p === highlightedProcess ? "active-step-row" : ""} ${deadSet.has(p) ? "deadlocked-row" : ""}">
                                <td class="row-label">${esc(p)}</td>
                                ${rNames.map(r => renderMatrixCell(matrixObj[p]?.[r] ?? 0)).join("")}
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        };
        $("da-allocation-matrix").innerHTML = buildMatrixHtml(det.allocation_matrix || {});
        $("da-request-matrix").innerHTML = buildMatrixHtml(det.request_matrix || {});

        const coff = det.coffman_conditions;
        if (coff) {
            const items = [
                ["1. Mutual Exclusion", coff.mutual_exclusion],
                ["2. Hold and Wait", coff.hold_and_wait],
                ["3. No Preemption", coff.no_preemption],
                ["4. Circular Wait", coff.circular_wait]
            ];
            $("da-coffman-box").innerHTML = `<div class="coffman-grid">${items.map(([title, item]) => `
                <div class="coffman-row">
                    <div>
                        <h4>${esc(title)}</h4>
                        <p>${esc(item.detail)}</p>
                    </div>
                    <span class="badge ${item.active ? "badge-gold" : "badge-sage"}">${item.active ? "PRESENT" : "ABSENT"}</span>
                </div>
            `).join("")}</div>`;
        }

        const canComp = det.completed_processes || [];
        const blocked = det.blocked_details || [];
        $("da-completion-breakdown").innerHTML = `
            <div style="margin-bottom:14px;">
                <div class="inspector-section-title">Processes That Can Complete (${canComp.length})</div>
                <div class="mono" style="font-size:12.5px;color:var(--sage-text);">
                    ${canComp.length ? esc(canComp.join(" → ")) : "None"}
                </div>
            </div>
            <div>
                <div class="inspector-section-title">Processes That Cannot Complete (${blocked.length})</div>
                ${blocked.length === 0
                    ? `<div style="font-size:12.5px;color:var(--text-muted);">Zero blocked processes — every process satisfies its resource requirements.</div>`
                    : blocked.map(b => `
                        <div class="recovery-card">
                            <div class="recovery-card-head">
                                <h4 class="mono" style="color:var(--crimson-text);">${esc(b.process)}</h4>
                                <span class="badge badge-crimson">BLOCKED</span>
                            </div>
                            <p>Holding: ${b.holds.length ? esc(b.holds.map(h => `${h.instances}× ${h.resource}`).join(", ")) : "None"}</p>
                            ${b.blocked_requests.map(br => `
                                <p style="color:var(--ivory-soft);margin-bottom:2px;">
                                    • Awaits <strong>${br.requested_instances}× ${esc(br.resource)}</strong> (${br.available_instances} available; held by ${esc(br.held_by.join(", ") || "none")})
                                </p>
                            `).join("")}
                        </div>
                    `).join("")
                }
            </div>
        `;
    }

    // =========================================================================
    // MODULE 6: SIMULATION STUDIO & CHOREOGRAPHED GRAPH ANIMATION
    // =========================================================================

    let simLoopActive = false;
    let simStepInFlight = false;
    let simLoopToken = 0;

    function syncPlayButtonsUI(running) {
        $("sim-play-pause-btn").innerHTML = running
            ? `<i data-lucide="pause"></i><span id="sim-play-label">Pause Simulation</span>`
            : `<i data-lucide="play"></i><span id="sim-play-label">Start Simulation</span>`;
        $("rag-sim-play-btn").innerHTML = running
            ? `<i data-lucide="pause"></i><span id="rag-sim-play-label">Pause</span>`
            : `<i data-lucide="play"></i><span id="rag-sim-play-label">Simulate</span>`;
        refreshIcons();
    }

    function updateSimNarration(text) {
        $("studio-sim-narration").textContent = text;
    }

    function stopSimulationPlayback() {
        simLoopActive = false;
        simLoopToken += 1;
        if (simTimer) {
            clearTimeout(simTimer);
            simTimer = null;
        }
        RAG.clearAllAnimations();
        syncPlayButtonsUI(false);
    }

    function waitMs(ms) {
        return new Promise(resolve => {
            simTimer = setTimeout(resolve, ms);
        });
    }

    async function executeOneStudioStep(tokenCheck = null) {
        if (simStepInFlight) return { progressed: false };
        simStepInFlight = true;

        try {
            const stepMs = Number($("sim-speed-select").value) || 1600;
            const animate = Boolean(state.settings.animateGraph);
            const plan = Store.peekNextSimulationStep();

            if (plan.type === "grant_request") {
                const { process: proc, resource: res } = plan;
                const reqCountForPair = state.requests.filter(
                    q => q.process === proc && q.resource === res
                ).length;

                if (animate) {
                    updateSimNarration(`${proc} is signaling request for ${res}...`);
                    await RAG.animateFlow({
                        sourceId: `p-${proc}`,
                        targetId: `r-${res}`,
                        kind: "request",
                        mode: "pulse",
                        duration: Math.round(stepMs * 0.36),
                        badge: "REQ"
                    });
                    if (tokenCheck !== null && tokenCheck !== simLoopToken) return { progressed: false };

                    updateSimNarration(`${res} granted — moving resource link to ${proc}...`);
                    if (reqCountForPair <= 1) {
                        RAG.setEdgeHidden(`req-${proc}-${res}`, true);
                    }
                    await RAG.animateFlow({
                        sourceId: `r-${res}`,
                        targetId: `p-${proc}`,
                        kind: "allocation",
                        mode: "grow",
                        duration: Math.round(stepMs * 0.64),
                        badge: "GRANT"
                    });
                    RAG.setEdgeHidden(`req-${proc}-${res}`, false);
                    if (tokenCheck !== null && tokenCheck !== simLoopToken) return { progressed: false };

                    RAG.suppressAutoEdgeAnimationOnce();
                }

                Store.allocateResource(proc, res, 1);
                const msg = `Allocated 1× ${res} → ${proc}.`;
                updateSimNarration(msg);
                return { progressed: true, message: msg };
            }

            if (plan.type === "complete_process") {
                const { process: proc, resources: heldList } = plan;
                const desc = heldList.map(h => `${h.count}× ${h.resource}`).join(", ");

                if (animate) {
                    updateSimNarration(`${proc} completed execution — returning ${desc} to pool...`);
                    await Promise.all(
                        heldList.map((item, idx) =>
                            RAG.animateFlow({
                                sourceId: `p-${proc}`,
                                targetId: `r-${item.resource}`,
                                kind: "release",
                                mode: "retract",
                                duration: Math.round(stepMs * 0.78),
                                delay: idx * 120,
                                hideEdgeId: `alloc-${item.resource}-${proc}`,
                                badge: "RETURN"
                            })
                        )
                    );
                    if (tokenCheck !== null && tokenCheck !== simLoopToken) return { progressed: false };
                }

                const res = Store.completeProcessRelease(proc);
                updateSimNarration(res.message);
                return { progressed: true, message: res.message };
            }

            if (plan.type === "deadlock_blocked") {
                if (animate) {
                    const probes = plan.blockedRequests.slice(0, 6);
                    for (const item of probes) {
                        if (tokenCheck !== null && tokenCheck !== simLoopToken) return { progressed: false };
                        updateSimNarration(`${item.process} requesting ${item.resource} — BLOCKED (0 free)...`);
                        await RAG.animateFlow({
                            sourceId: `p-${item.process}`,
                            targetId: `r-${item.resource}`,
                            kind: "blocked",
                            mode: "pulse",
                            duration: Math.round(stepMs * 0.62),
                            badge: "BLOCKED"
                        });
                    }
                }
                await Store.runDetection({ log: true }).catch(() => {});
                const msg = "Simulation halted: Deadlock / circular wait blocks all remaining requests.";
                updateSimNarration(msg);
                showToast(msg, "error");
                return { progressed: false, haltedByDeadlock: true, message: msg };
            }

            const idleMsg = "Simulation complete — all processes are idle with zero pending requests.";
            updateSimNarration(idleMsg);
            showToast(idleMsg, "info");
            return { progressed: false, haltedByDeadlock: false, message: idleMsg };
        } finally {
            simStepInFlight = false;
        }
    }

    async function toggleSimulationPlayback() {
        if (simLoopActive) {
            stopSimulationPlayback();
            updateSimNarration("Simulation paused.");
            return;
        }

        simLoopActive = true;
        const myToken = ++simLoopToken;
        syncPlayButtonsUI(true);

        while (simLoopActive && myToken === simLoopToken) {
            const outcome = await executeOneStudioStep(myToken);
            if (!simLoopActive || myToken !== simLoopToken) break;
            if (!outcome.progressed) {
                stopSimulationPlayback();
                break;
            }
            const pauseBetweenSteps = Math.max(180, Math.round((Number($("sim-speed-select").value) || 1600) * 0.2));
            await waitMs(pauseBetweenSteps);
        }
    }

    $("sim-play-pause-btn").addEventListener("click", toggleSimulationPlayback);
    $("rag-sim-play-btn").addEventListener("click", toggleSimulationPlayback);

    $("sim-speed-select").addEventListener("change", e => {
        $("rag-speed-select").value = e.target.value;
    });
    $("rag-speed-select").addEventListener("change", e => {
        $("sim-speed-select").value = e.target.value;
    });

    $("sim-step-fwd-btn").addEventListener("click", () => {
        if (simLoopActive) stopSimulationPlayback();
        executeOneStudioStep(null);
    });

    $("sim-step-back-btn").addEventListener("click", () => {
        stopSimulationPlayback();
        if (Store.undo()) {
            updateSimNarration("Stepped backward to previous state snapshot.");
        } else {
            showToast("Already at earliest recorded state.");
        }
    });

    $("sim-reset-btn").addEventListener("click", () => {
        stopSimulationPlayback();
        triggerWorkspaceReset();
    });

    $("studio-fit-graph-btn").addEventListener("click", () => RAG.fitStudio());

    $("studio-proc-form").addEventListener("submit", e => {
        e.preventDefault();
        try {
            const name = Store.addProcess($("studio-proc-name").value);
            $("studio-proc-form").reset();
            showToast(`Added process ${name}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    $("studio-res-form").addEventListener("submit", e => {
        e.preventDefault();
        try {
            const name = Store.addResource($("studio-res-name").value, $("studio-res-total").value);
            $("studio-res-form").reset();
            $("studio-res-total").value = "1";
            showToast(`Added resource ${name}.`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    $("studio-op-form").addEventListener("submit", e => {
        e.preventDefault();
        const p = $("studio-op-process").value;
        const r = $("studio-op-resource").value;
        const op = $("studio-op-type").value;
        const cnt = Number($("studio-op-instances").value);
        try {
            if (op === "allocate") {
                Store.allocateResource(p, r, cnt);
                showToast(`Allocated ${cnt}× ${r} → ${p}.`, "success");
            } else if (op === "request") {
                Store.requestResource(p, r, cnt);
                showToast(`Submitted request ${p} → ${cnt}× ${r}.`, "info");
            } else if (op === "release") {
                performAnimatedRelease(p, r, cnt)
                    .then(() => showToast(`Released ${cnt}× ${r} from ${p}.`, "success"))
                    .catch(err => showToast(err.message, "error"));
            }
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    function promptSaveScenarioModal() {
        openModal({
            title: "Save Scenario to Library",
            confirmLabel: "Save Scenario",
            bodyHtml: `
                <div class="stacked-form">
                    <div class="form-field">
                        <label for="save-sc-title">Scenario Title</label>
                        <input type="text" id="save-sc-title" placeholder="e.g., Database Pool Contention" required>
                    </div>
                    <div class="form-field">
                        <label for="save-sc-purpose">Purpose / Description</label>
                        <input type="text" id="save-sc-purpose" placeholder="What OS behavior does this scenario model?">
                    </div>
                    <div class="form-field">
                        <label for="save-sc-expected">Expected Outcome</label>
                        <input type="text" id="save-sc-expected" placeholder="e.g., Deadlock on R1/R2 or Safe Completion">
                    </div>
                </div>
            `,
            onConfirm: () => {
                const title = $("save-sc-title").value.trim();
                if (!title) {
                    showToast("Scenario title is required.", "error");
                    return false;
                }
                Store.saveCustomScenario(
                    title,
                    $("save-sc-purpose").value,
                    $("save-sc-expected").value
                );
                showToast(`Saved "${title}" to Scenario Library.`, "success");
                return true;
            }
        });
    }

    $("studio-save-scenario-btn").addEventListener("click", promptSaveScenarioModal);
    $("scenarios-save-current-btn").addEventListener("click", promptSaveScenarioModal);

    $("studio-export-json-btn").addEventListener("click", () => {
        const snapshot = {
            title: "DeadlockLab Exported Scenario",
            exportedAt: new Date().toISOString(),
            processes: state.processes,
            resources: state.resources.map(r => ({ name: r.name, total: r.total })),
            allocations: state.allocations,
            requests: state.requests
        };
        downloadBlob(JSON.stringify(snapshot, null, 2), `deadlocklab-scenario-${Date.now()}.json`, "application/json");
        showToast("Exported workspace JSON.", "success");
    });

    $("studio-import-json-input").addEventListener("change", e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(String(reader.result));
                if (!Array.isArray(parsed.processes) || !Array.isArray(parsed.resources)) {
                    throw new Error("Invalid scenario JSON structure.");
                }
                Store.loadScenarioPayload(parsed);
                showToast("Imported scenario JSON into workspace.", "success");
            } catch (err) {
                showToast("Import failed: " + err.message, "error");
            } finally {
                e.target.value = "";
            }
        };
        reader.readAsText(file);
    });

    function renderSimulationStudio() {
        $("studio-history-readout").textContent = `State ${Math.max(1, state.historyIndex + 1)} / ${Math.max(1, state.history.length)}`;
        $("sim-step-back-btn").disabled = !Store.canUndo();

        const pills = [];
        state.processes.forEach(p => {
            pills.push(`<span class="mini-pill"><span style="color:var(--accent)">●</span> ${esc(p.name)} <button type="button" data-quick-kill="${esc(p.name)}" title="Remove ${esc(p.name)}">×</button></span>`);
        });
        state.resources.forEach(r => {
            pills.push(`<span class="mini-pill"><span style="color:var(--sage)">■</span> ${esc(r.name)} (${r.available}/${r.total}) <button type="button" data-edit-resource="${esc(r.name)}" title="Edit">⚙</button></span>`);
        });
        $("studio-entity-pills").innerHTML = pills.length ? pills.join("") : `<span style="font-size:12px;color:var(--text-subtle);">No entities yet.</span>`;

        const pSel = $("studio-op-process");
        const rSel = $("studio-op-resource");
        const prevP = pSel.value;
        const prevR = rSel.value;
        pSel.innerHTML = state.processes.length
            ? state.processes.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("")
            : `<option value="">No processes</option>`;
        rSel.innerHTML = state.resources.length
            ? state.resources.map(r => `<option value="${esc(r.name)}">${esc(r.name)} (${r.available}/${r.total} free)</option>`).join("")
            : `<option value="">No resources</option>`;
        if (state.processes.some(p => p.name === prevP)) pSel.value = prevP;
        if (state.resources.some(r => r.name === prevR)) rSel.value = prevR;

        const totalEdges = state.allocations.length + state.requests.length;
        $("studio-rel-count").textContent = `${totalEdges} unit edge${totalEdges === 1 ? "" : "s"}`;

        const ledgerEl = $("studio-relationships-list");
        if (totalEdges === 0) {
            ledgerEl.innerHTML = `<div class="empty-placeholder">No allocations or requests active.</div>`;
        } else {
            const allocGrouped = new Map();
            state.allocations.forEach(a => {
                const k = `${a.process}::${a.resource}`;
                allocGrouped.set(k, (allocGrouped.get(k) || 0) + 1);
            });
            const reqGrouped = new Map();
            state.requests.forEach(r => {
                const k = `${r.process}::${r.resource}`;
                reqGrouped.set(k, (reqGrouped.get(k) || 0) + 1);
            });
            const items = [];
            allocGrouped.forEach((cnt, key) => {
                const [p, r] = key.split("::");
                items.push(`
                    <div class="ledger-item">
                        <span class="mono"><span class="badge badge-sage">ALLOC</span> ${esc(r)} → ${esc(p)} ${cnt > 1 ? `×${cnt}` : ""}</span>
                        <button type="button" class="btn btn-secondary btn-xs" data-quick-release="${esc(p)}::${esc(r)}">Release 1</button>
                    </div>
                `);
            });
            reqGrouped.forEach((cnt, key) => {
                const [p, r] = key.split("::");
                items.push(`
                    <div class="ledger-item">
                        <span class="mono"><span class="badge badge-gold">REQ</span> ${esc(p)} → ${esc(r)} ${cnt > 1 ? `×${cnt}` : ""}</span>
                        <div class="form-row-btns">
                            <button type="button" class="btn btn-gold btn-xs" data-quick-grant="${esc(p)}::${esc(r)}">Grant 1</button>
                            <button type="button" class="btn btn-danger-outline btn-xs" data-quick-cancel="${esc(p)}::${esc(r)}">Cancel</button>
                        </div>
                    </div>
                `);
            });
            ledgerEl.innerHTML = items.join("");
        }
    }

    // =========================================================================
    // MODULE 7: EVENT MONITOR
    // =========================================================================

    $("events-search-input").addEventListener("input", e => {
        eventSearchQuery = e.target.value.trim().toLowerCase();
        renderEventMonitor();
    });

    $("events-filter-pills").addEventListener("click", e => {
        const pill = e.target.closest("[data-filter]");
        if (!pill) return;
        eventCategoryFilter = pill.dataset.filter;
        document.querySelectorAll("#events-filter-pills .filter-pill").forEach(p => {
            p.classList.toggle("active", p === pill);
        });
        renderEventMonitor();
    });

    $("events-export-json-btn").addEventListener("click", () => {
        downloadBlob(JSON.stringify(state.events, null, 2), `deadlocklab-events-${Date.now()}.json`, "application/json");
        showToast("Exported event audit log.", "success");
    });

    $("events-clear-btn").addEventListener("click", () => {
        if (state.events.length === 0) {
            showToast("Event history is already empty.");
            return;
        }
        openModal({
            title: "Clear Event Audit Log",
            confirmLabel: "Clear Events",
            danger: true,
            bodyHtml: `<p>Remove all ${state.events.length} recorded event entries from this session?</p>`,
            onConfirm: () => {
                state.events = [];
                expandedEvents.clear();
                Store.notify("events");
                showToast("Cleared event history.");
                return true;
            }
        });
    });

    function renderEventMonitor() {
        const list = $("events-monitor-list");
        const filtered = state.events.filter(ev => {
            if (eventCategoryFilter !== "all") {
                if (eventCategoryFilter === "detection" && !(ev.category === "detection" || ev.category === "deadlock")) {
                    return false;
                } else if (eventCategoryFilter !== "detection" && ev.category !== eventCategoryFilter) {
                    return false;
                }
            }
            if (eventSearchQuery) {
                const hay = `${ev.id} ${ev.category} ${ev.message} ${JSON.stringify(ev.details || "")}`.toLowerCase();
                if (!hay.includes(eventSearchQuery)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            list.innerHTML = `<div class="empty-placeholder">No matching system events found.</div>`;
            return;
        }

        list.innerHTML = filtered.map(ev => {
            const dt = new Date(ev.timestamp);
            const ts = dt.toLocaleTimeString([], { hour12: false }) + "." + String(dt.getMilliseconds()).padStart(3, "0");
            const isOpen = expandedEvents.has(ev.id);
            return `
                <div class="event-row" data-event-id="${esc(ev.id)}">
                    <div class="event-row-main">
                        <div class="event-row-left">
                            <span class="event-dot ${esc(ev.category)}"></span>
                            <span class="badge mono">${esc(ev.category.toUpperCase())}</span>
                            <span class="event-msg">${esc(ev.message)}</span>
                        </div>
                        <span class="event-ts">${esc(ts)}</span>
                    </div>
                    ${isOpen && ev.details ? `<div class="event-details-drawer">${esc(JSON.stringify(ev.details, null, 2))}</div>` : ""}
                </div>
            `;
        }).join("");
    }

    $("events-monitor-list").addEventListener("click", e => {
        const row = e.target.closest("[data-event-id]");
        if (!row) return;
        const id = row.dataset.eventId;
        if (expandedEvents.has(id)) expandedEvents.delete(id);
        else expandedEvents.add(id);
        renderEventMonitor();
    });

    // =========================================================================
    // MODULE 8: RECOVERY CENTER
    // =========================================================================

    $("recovery-refresh-btn").addEventListener("click", async () => {
        lastRecoverySim = null;
        try {
            await Store.runDetection({ log: false });
            renderRecoveryCenter();
            showToast("Refreshed recovery analysis.");
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    async function simulateRecovery(actionType, payload) {
        try {
            const reqBody = Object.assign(Store.getDetectionRequestPayload(), {
                action_type: actionType,
                payload
            });
            lastRecoverySim = await Store.apiPost("/api/recovery/simulate", reqBody);
            renderRecoveryCenter();
            $("recovery-comparison-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
        } catch (err) {
            showToast(err.message, "error");
        }
    }

    async function executeLiveRecovery(actionType, payload) {
        try {
            const reqBody = Object.assign(Store.getDetectionRequestPayload(), {
                action_type: actionType,
                payload
            });
            const sim = await Store.apiPost("/api/recovery/simulate", reqBody);
            Store.applyRecoveryState(sim.after, sim.action_summary, sim.consequences);
            lastRecoverySim = sim;
            showToast(`Recovery executed: ${sim.action_summary}`, "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    }

    function renderRecoveryCenter() {
        const det = state.lastDetection;
        const rec = det?.recovery;
        const banner = $("recovery-status-banner");

        if (!det || !det.deadlock) {
            banner.className = "verdict-banner safe";
            banner.innerHTML = `
                <div>
                    <div class="verdict-title">NO ACTIVE DEADLOCK REQUIRING INTERVENTION</div>
                    <div class="verdict-desc">All processes in the current simulation state can complete without forced termination or resource preemption. Load a deadlocked scenario to test recovery workflows.</div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-load-scenario="circular-wait-ring" data-open-module="recovery">Load 4-Process Deadlock</button>
            `;
            $("recovery-termination-list").innerHTML = `<div class="empty-placeholder">System healthy — no termination victims required.</div>`;
            $("recovery-preemption-list").innerHTML = `<div class="empty-placeholder">System healthy — no resource preemption required.</div>`;
        } else {
            banner.className = "verdict-banner deadlock";
            banner.innerHTML = `
                <div>
                    <div class="verdict-title">ACTIVE DEADLOCK: ${esc(det.deadlocked_processes.join(", "))}</div>
                    <div class="verdict-desc">${esc(rec?.message || det.explanation)}</div>
                </div>
                <span class="badge badge-crimson">MIN VICTIMS: ${rec?.minimum_processes_to_terminate ?? "—"}</span>
            `;

            const termOpts = rec?.options || [];
            $("recovery-termination-list").innerHTML = termOpts.length
                ? termOpts.map((opt, idx) => {
                    const relDesc = Object.entries(opt.released_resources || {}).map(([r, c]) => `${c}× ${r}`).join(", ") || "None";
                    const pJson = esc(JSON.stringify(opt.processes));
                    return `
                        <div class="recovery-card">
                            <div class="recovery-card-head">
                                <h4>Option ${idx + 1}: Terminate <span class="mono">${esc(opt.processes.join(", "))}</span></h4>
                                <span class="badge badge-crimson">ABORT ${opt.processes.length}P</span>
                            </div>
                            <p>${esc(opt.explanation)}</p>
                            <p class="mono" style="font-size:11px;">Reclaims: ${esc(relDesc)} · Remaining: ${esc(opt.remaining_processes.join(", ") || "None")}</p>
                            <p style="font-size:11.5px;color:var(--ivory-soft);"><strong>Consequence:</strong> ${esc(opt.consequences || "Discards uncommitted progress of terminated process(es).")}</p>
                            <div class="form-row-btns">
                                <button type="button" class="btn btn-secondary btn-xs" data-sim-term="${pJson}">Simulate Before/After</button>
                                <button type="button" class="btn btn-gold btn-xs" data-exec-term="${pJson}">Execute Termination</button>
                            </div>
                        </div>
                    `;
                }).join("")
                : `<div class="empty-placeholder">No process termination option available.</div>`;

            const preemptOpts = rec?.preemption_options || [];
            $("recovery-preemption-list").innerHTML = preemptOpts.length
                ? preemptOpts.map((opt, idx) => {
                    const pJson = esc(JSON.stringify(opt.preemptions));
                    return `
                        <div class="recovery-card">
                            <div class="recovery-card-head">
                                <h4>Rollback ${idx + 1}: Preempt <span class="mono">${opt.instances}× ${esc(opt.resource)}</span> from <span class="mono">${esc(opt.victim_process)}</span></h4>
                                <span class="badge badge-gold">ZERO PROCESSES KILLED</span>
                            </div>
                            <p>${esc(opt.explanation)}</p>
                            <p style="font-size:11.5px;color:var(--ivory-soft);"><strong>Consequence:</strong> ${esc(opt.consequences)}</p>
                            <div class="form-row-btns">
                                <button type="button" class="btn btn-secondary btn-xs" data-sim-preempt="${pJson}">Simulate Before/After</button>
                                <button type="button" class="btn btn-gold btn-xs" data-exec-preempt="${pJson}">Execute Preemption</button>
                            </div>
                        </div>
                    `;
                }).join("")
                : `<div class="empty-placeholder">Single-victim rollback insufficient for this topology; use Process Termination on the left.</div>`;
        }

        const cmpBody = $("recovery-comparison-body");
        if (!lastRecoverySim) {
            cmpBody.innerHTML = `<div class="empty-placeholder">Click "Simulate Before/After" on any recovery candidate above to inspect exact state deltas before applying.</div>`;
        } else {
            const b = lastRecoverySim.before;
            const a = lastRecoverySim.after;
            const fmtAvail = obj => Object.entries(obj || {}).map(([k, v]) => `${k}: ${v}`).join(" · ") || "None";
            cmpBody.innerHTML = `
                <div class="step-explanation-box" style="margin-bottom:14px;">
                    <strong>Simulated Action:</strong> ${esc(lastRecoverySim.action_summary)}<br>
                    <strong>Engineering Consequence:</strong> ${esc(lastRecoverySim.consequences)}
                </div>
                <div class="comparison-split">
                    <div class="comparison-col">
                        <div class="inspector-section-title">BEFORE RECOVERY</div>
                        <div class="inspector-kv"><span>Status</span><span class="badge badge-crimson">${esc(b.analysis.status)}</span></div>
                        <div class="inspector-kv"><span>Active Processes</span><span class="mono">${b.processes.length} (${esc(b.processes.map(x => x.name).join(", "))})</span></div>
                        <div class="inspector-kv"><span>Available Pool</span><span class="mono">${esc(fmtAvail(b.analysis.available))}</span></div>
                        <div class="inspector-kv"><span>Blocked Set</span><span class="mono">${esc(b.analysis.deadlocked_processes.join(", ") || "None")}</span></div>
                    </div>
                    <div class="comparison-col" style="border-color:${lastRecoverySim.resolved ? "var(--sage-border)" : "var(--accent-border)"};">
                        <div class="inspector-section-title">AFTER RECOVERY</div>
                        <div class="inspector-kv"><span>Status</span><span class="badge ${lastRecoverySim.resolved ? "badge-sage" : "badge-crimson"}">${esc(a.analysis.status)}</span></div>
                        <div class="inspector-kv"><span>Active Processes</span><span class="mono">${a.processes.length} (${esc(a.processes.map(x => x.name).join(", ") || "None")})</span></div>
                        <div class="inspector-kv"><span>Available Pool</span><span class="mono">${esc(fmtAvail(a.analysis.available))}</span></div>
                        <div class="inspector-kv"><span>Completion Order</span><span class="mono" style="color:var(--sage-text);">${esc((a.analysis.completed_processes || []).join(" → ") || "None")}</span></div>
                    </div>
                </div>
            `;
        }

        const logEl = $("recovery-log-list");
        if (state.recoveryLogs.length === 0) {
            logEl.innerHTML = `<div class="empty-placeholder">No recovery interventions executed in this session yet.</div>`;
        } else {
            logEl.innerHTML = `
                <table class="data-table">
                    <thead><tr><th>Time</th><th>Action Executed</th><th>Outcome</th><th>Consequences</th></tr></thead>
                    <tbody>
                        ${state.recoveryLogs.map(r => `
                            <tr>
                                <td class="mono">${esc(new Date(r.timestamp).toLocaleTimeString([], { hour12: false }))}</td>
                                <td style="color:var(--ivory);font-weight:500;">${esc(r.summary)}</td>
                                <td><span class="badge ${r.resolved ? "badge-sage" : "badge-gold"}">${r.resolved ? "RESOLVED" : "PARTIAL"}</span></td>
                                <td style="color:var(--text-muted);">${esc(r.consequences)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        }
    }

    $("view-recovery").addEventListener("click", e => {
        const simTerm = e.target.closest("[data-sim-term]");
        if (simTerm) {
            simulateRecovery("terminate", { processes: JSON.parse(simTerm.dataset.simTerm) });
            return;
        }
        const execTerm = e.target.closest("[data-exec-term]");
        if (execTerm) {
            executeLiveRecovery("terminate", { processes: JSON.parse(execTerm.dataset.execTerm) });
            return;
        }
        const simPre = e.target.closest("[data-sim-preempt]");
        if (simPre) {
            simulateRecovery("preempt", { preemptions: JSON.parse(simPre.dataset.simPreempt), rollback_to_request: true });
            return;
        }
        const execPre = e.target.closest("[data-exec-preempt]");
        if (execPre) {
            executeLiveRecovery("preempt", { preemptions: JSON.parse(execPre.dataset.execPreempt), rollback_to_request: true });
        }
    });

    // =========================================================================
    // MODULE 9: SCENARIO LIBRARY
    // =========================================================================

    $("scenario-category-tabs").addEventListener("click", e => {
        const btn = e.target.closest("[data-cat]");
        if (!btn) return;
        scenarioCategoryFilter = btn.dataset.cat;
        document.querySelectorAll("#scenario-category-tabs .filter-pill").forEach(p => {
            p.classList.toggle("active", p === btn);
        });
        renderScenarioLibrary();
    });

    function renderScenarioLibrary() {
        const all = [...state.curatedScenarios, ...state.customScenarios];
        const filtered = scenarioCategoryFilter === "all"
            ? all
            : all.filter(s => s.category === scenarioCategoryFilter);

        const grid = $("scenarios-grid");
        if (filtered.length === 0) {
            grid.innerHTML = `<div class="empty-placeholder" style="grid-column:1/-1;">No scenarios in this category yet. Click "Save Current Workspace" to save custom configurations.</div>`;
            return;
        }

        grid.innerHTML = filtered.map(sc => {
            const pCount = (sc.processes || []).length;
            const rCount = (sc.resources || []).length;
            const isCustom = sc.category === "Custom";
            return `
                <article class="scenario-card">
                    <div>
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                            <span class="badge badge-gold">${esc(sc.category)}</span>
                            <span class="mono" style="font-size:11px;color:var(--text-subtle);">${pCount}P · ${rCount}R</span>
                        </div>
                        <h3>${esc(sc.title)}</h3>
                        <div class="scenario-section-label">Purpose</div>
                        <p class="scenario-text">${esc(sc.purpose)}</p>
                        <div class="scenario-section-label">Expected Outcome</div>
                        <p class="scenario-text" style="color:var(--ivory-soft);">${esc(sc.expected_outcome)}</p>
                    </div>
                    <div class="form-row-btns">
                        <button type="button" class="btn btn-gold btn-sm" data-load-scenario="${esc(sc.id)}" data-open-module="rag">
                            Load into Simulator
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" data-load-scenario="${esc(sc.id)}" data-open-module="analysis">
                            Analyze Matrices
                        </button>
                        ${isCustom ? `<button type="button" class="btn btn-danger-outline btn-xs" data-del-custom-sc="${esc(sc.id)}">Delete</button>` : ""}
                    </div>
                </article>
            `;
        }).join("");
    }

    $("scenarios-grid").addEventListener("click", e => {
        const del = e.target.closest("[data-del-custom-sc]");
        if (del) {
            Store.deleteCustomScenario(del.dataset.delCustomSc);
            showToast("Deleted custom scenario.");
        }
    });

    // =========================================================================
    // MODULE 10: LEARNING CENTER
    // =========================================================================

    function renderLearningCenter() {
        const chapters = Curriculum.CHAPTERS;
        const toc = $("learning-toc");
        toc.innerHTML = chapters.map(ch => `
            <button type="button" class="toc-btn ${ch.id === activeLearningChapter ? "active" : ""}" data-chapter="${esc(ch.id)}">
                <span class="toc-num">${esc(ch.number)}</span>
                <span>${esc(ch.title)}</span>
            </button>
        `).join("");

        const active = chapters.find(c => c.id === activeLearningChapter) || chapters[0];
        let interactiveWidget = "";
        if (active.interactiveCoffman) {
            const allFour = Object.values(coffmanToggles).every(Boolean);
            const brokenNames = Object.entries(coffmanToggles)
                .filter(([, v]) => !v)
                .map(([k]) => k.replace(/_/g, " "));
            interactiveWidget = `
                <div class="interactive-demo-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                        <strong style="color:var(--ivory);">Interactive Necessary Conditions Simulator</strong>
                        <span class="badge ${allFour ? "badge-crimson" : "badge-sage"}">
                            ${allFour ? "DEADLOCK POSSIBLE (ALL 4 HOLD)" : "DEADLOCK MATHEMATICALLY IMPOSSIBLE"}
                        </span>
                    </div>
                    <div class="coffman-grid">
                        ${[
                            ["mutual_exclusion", "Mutual Exclusion", "Disable by making resource read-only or spool-virtualized."],
                            ["hold_and_wait", "Hold and Wait", "Disable via atomic all-or-nothing pre-claiming."],
                            ["no_preemption", "No Preemption", "Disable via lock rollback / preemptable state virtualization."],
                            ["circular_wait", "Circular Wait", "Disable via strict global lock ordering F(Ri) < F(Rj)."]
                        ].map(([key, label, hint]) => `
                            <div class="coffman-row">
                                <div>
                                    <h4>${label}</h4>
                                    <p>${hint}</p>
                                </div>
                                <label class="switch">
                                    <input type="checkbox" data-coffman-toggle="${key}" ${coffmanToggles[key] ? "checked" : ""}>
                                    <span class="switch-slider"></span>
                                </label>
                            </div>
                        `).join("")}
                    </div>
                    <p style="margin-top:12px;margin-bottom:0;font-size:12.5px;color:var(--accent);">
                        ${allFour
                            ? "All 4 conditions are active: a circular dependency chain will cause permanent deadlock."
                            : `Negated condition(s): ${brokenNames.join(", ")}. Because Coffman's conditions are jointly necessary, deadlock cannot occur!`
                        }
                    </p>
                </div>
            `;
        }

        $("learning-article").innerHTML = `
            <div class="eyebrow">CHAPTER ${esc(active.number)}</div>
            ${active.content}
            ${interactiveWidget}
            <div style="margin-top:22px;padding-top:16px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <button type="button" class="btn btn-gold btn-sm" data-load-scenario="${esc(active.scenarioId)}" data-open-module="${esc(active.openModule || "rag")}">
                    ${esc(active.scenarioLabel)}
                </button>
                <span style="font-size:12px;color:var(--text-subtle);">Loads real scenario directly into simulator engine</span>
            </div>
        `;
    }

    $("learning-toc").addEventListener("click", e => {
        const btn = e.target.closest("[data-chapter]");
        if (!btn) return;
        activeLearningChapter = btn.dataset.chapter;
        renderLearningCenter();
    });

    $("learning-article").addEventListener("change", e => {
        const chk = e.target.closest("[data-coffman-toggle]");
        if (!chk) return;
        coffmanToggles[chk.dataset.coffmanToggle] = chk.checked;
        renderLearningCenter();
    });

    // =========================================================================
    // MODULE 11: REPORTS & ANALYTICS + EXPORTS
    // =========================================================================

    function downloadBlob(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    function buildMatricesCSV() {
        const det = state.lastDetection;
        const lines = [];
        lines.push(`# DeadlockLab System Matrix Export,${new Date().toISOString()}`);
        lines.push(`# Deadlock Status,${det ? det.status : "UNANALYZED"}`);
        lines.push("");

        const rNames = state.resources.map(r => r.name);
        const pNames = state.processes.map(p => p.name);

        lines.push(["Vector", ...rNames].join(","));
        lines.push(["Total", ...state.resources.map(r => r.total)].join(","));
        lines.push(["Available", ...state.resources.map(r => r.available)].join(","));
        if (det) {
            lines.push(["Final_Work", ...rNames.map(r => det.final_work?.[r] ?? 0)].join(","));
        }
        lines.push("");

        lines.push(["Allocation_Matrix", ...rNames].join(","));
        pNames.forEach(p => {
            const row = rNames.map(r => state.allocations.filter(a => a.process === p && a.resource === r).length);
            lines.push([p, ...row].join(","));
        });
        lines.push("");

        lines.push(["Request_Matrix", ...rNames].join(","));
        pNames.forEach(p => {
            const row = rNames.map(r => state.requests.filter(q => q.process === p && q.resource === r).length);
            lines.push([p, ...row].join(","));
        });
        return lines.join("\n");
    }

    async function fetchCompiledReport() {
        return Store.apiPost("/api/reports/compile", Store.getDetectionRequestPayload());
    }

    async function renderReportsModule() {
        const box = $("reports-live-preview");
        try {
            const rep = await fetchCompiledReport();
            const m = rep.metrics;
            const det = rep.detection;

            const rNames = det.resource_names || [];
            const pNames = det.process_names || [];
            const deadSet = new Set(det.deadlocked_processes || []);
            const fmtCell = rawVal => {
                const n = Number(rawVal ?? 0);
                const cls = n > 0 ? (n > 1 ? "matrix-cell is-nonzero is-multi" : "matrix-cell is-nonzero") : "matrix-cell is-zero";
                return `<td class="${cls}">${n}</td>`;
            };
            const buildReportMatrix = matrixObj => (!pNames.length || !rNames.length)
                ? `<div class="empty-placeholder">No matrix entities configured.</div>`
                : `<div class="matrix-scroll"><table class="matrix-table">
                    <thead><tr><th>Process</th>${rNames.map(r => `<th>${esc(r)}</th>`).join("")}</tr></thead>
                    <tbody>${pNames.map(p => `<tr class="${deadSet.has(p) ? "deadlocked-row" : ""}"><td class="row-label">${esc(p)}</td>${rNames.map(r => fmtCell(matrixObj[p]?.[r] ?? 0)).join("")}</tr>`).join("")}</tbody>
                </table></div>`;

            box.innerHTML = `
                <div class="panel-header">
                    <div>
                        <h2 class="panel-title">Live Compiled System &amp; Deadlock Analysis Report</h2>
                        <p class="panel-subtitle">Generated dynamically from Python analytical engine at ${esc(new Date().toLocaleString())}</p>
                    </div>
                    <span class="badge ${det.deadlock ? "badge-crimson" : "badge-sage"}">${esc(det.status)}</span>
                </div>

                <div class="grid-three-col" style="margin-bottom:16px;">
                    <div class="comparison-col">
                        <div class="inspector-section-title">Topology Inventory</div>
                        <div class="inspector-kv"><span>Processes</span><span class="mono">${m.process_count}</span></div>
                        <div class="inspector-kv"><span>Resource Types</span><span class="mono">${m.resource_types}</span></div>
                        <div class="inspector-kv"><span>Total Capacity</span><span class="mono">${m.total_instances}</span></div>
                    </div>
                    <div class="comparison-col">
                        <div class="inspector-section-title">Utilization Telemetry</div>
                        <div class="inspector-kv"><span>Allocated</span><span class="mono">${m.allocated_instances}</span></div>
                        <div class="inspector-kv"><span>Available</span><span class="mono">${m.available_instances}</span></div>
                        <div class="inspector-kv"><span>Utilization</span><span class="mono">${m.utilization_pct}%</span></div>
                    </div>
                    <div class="comparison-col">
                        <div class="inspector-section-title">Audit Summary</div>
                        <div class="inspector-kv"><span>System Posture</span><span class="mono">${esc(m.system_state)}</span></div>
                        <div class="inspector-kv"><span>Session Events</span><span class="mono">${state.events.length}</span></div>
                        <div class="inspector-kv"><span>Recoveries Run</span><span class="mono">${state.recoveryLogs.length}</span></div>
                    </div>
                </div>

                ${pNames.length && rNames.length ? `
                <div class="grid-two-col" style="margin-bottom:16px;">
                    <div>
                        <div class="inspector-section-title">Allocation Matrix (C) — Held (R → P)</div>
                        ${buildReportMatrix(det.allocation_matrix || {})}
                    </div>
                    <div>
                        <div class="inspector-section-title">Request Matrix (R) — Awaited (P → R)</div>
                        ${buildReportMatrix(det.request_matrix || {})}
                    </div>
                </div>` : ""}

                <div class="inspector-section-title">Detection Algorithm Trace</div>
                <ol style="padding-left:20px;font-size:12.5px;color:var(--ivory-soft);line-height:1.65;">
                    ${(det.steps || []).map(st => `<li>${esc(st)}</li>`).join("")}
                </ol>
            `;
            refreshIcons();
        } catch (err) {
            box.innerHTML = `<div class="empty-placeholder">Unable to compile report: ${esc(err.message)}</div>`;
        }
    }

    async function generatePrintablePDFReport() {
        try {
            const rep = await fetchCompiledReport();
            const m = rep.metrics;
            const det = rep.detection;
            const pngUrl = RAG.getPngDataUrl();
            const rNames = det.resource_names || [];
            const pNames = det.process_names || [];

            const printRoot = $("print-report-root");
            printRoot.innerHTML = `
                <div class="print-header">
                    <div>
                        <h1 style="font-size:18pt;margin:0;">DeadlockLab — Operating Systems Deadlock Detection Report</h1>
                        <div style="font-size:9.5pt;color:#4B5563;">Generated: ${esc(new Date().toLocaleString())}</div>
                    </div>
                    <div style="font-weight:700;font-size:12pt;">${esc(det.status)}</div>
                </div>

                <div class="print-section">
                    <h2>1. Executive System Summary</h2>
                    <table class="print-table">
                        <thead><tr><th>Processes</th><th>Resource Types</th><th>Total Instances</th><th>Allocated</th><th>Available</th><th>Pending Requests</th><th>Utilization</th></tr></thead>
                        <tbody><tr><td>${m.process_count}</td><td>${m.resource_types}</td><td>${m.total_instances}</td><td>${m.allocated_instances}</td><td>${m.available_instances}</td><td>${m.requested_instances}</td><td>${m.utilization_pct}%</td></tr></tbody>
                    </table>
                </div>

                ${pngUrl ? `
                <div class="print-section">
                    <h2>2. Resource Allocation Graph Snapshot</h2>
                    <img src="${pngUrl}" alt="Resource Allocation Graph" style="max-width:100%;max-height:300px;border:1px solid #D1D5DB;border-radius:4px;">
                </div>` : ""}

                ${pNames.length && rNames.length ? `
                <div class="print-section">
                    <h2>3. Allocation &amp; Request Matrices</h2>
                    <table class="print-table">
                        <thead><tr><th>Process</th>${rNames.map(r => `<th>Alloc ${esc(r)}</th>`).join("")}${rNames.map(r => `<th>Req ${esc(r)}</th>`).join("")}<th>Final Finish</th></tr></thead>
                        <tbody>
                            ${pNames.map(p => `
                                <tr>
                                    <td><strong>${esc(p)}</strong></td>
                                    ${rNames.map(r => {
                                        const v = Number(det.allocation_matrix[p][r] ?? 0);
                                        return `<td class="matrix-cell ${v > 0 ? "is-nonzero" : "is-zero"}">${v}</td>`;
                                    }).join("")}
                                    ${rNames.map(r => {
                                        const v = Number(det.request_matrix[p][r] ?? 0);
                                        return `<td class="matrix-cell ${v > 0 ? "is-nonzero" : "is-zero"}">${v}</td>`;
                                    }).join("")}
                                    <td>${det.final_finish[p] ? "Complete" : "Deadlocked"}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>` : ""}

                <div class="print-section">
                    <h2>4. Formal Detection Step Trace</h2>
                    <p>${esc(det.explanation)}</p>
                    <ol style="padding-left:18px;margin-top:6px;">
                        ${(det.steps || []).map(s => `<li>${esc(s)}</li>`).join("")}
                    </ol>
                </div>

                ${state.recoveryLogs.length ? `
                <div class="print-section">
                    <h2>5. Recovery Interventions Log</h2>
                    <table class="print-table">
                        <thead><tr><th>Timestamp</th><th>Action</th><th>Consequences</th></tr></thead>
                        <tbody>${state.recoveryLogs.map(r => `<tr><td>${esc(r.timestamp)}</td><td>${esc(r.summary)}</td><td>${esc(r.consequences)}</td></tr>`).join("")}</tbody>
                    </table>
                </div>` : ""}
            `;
            window.print();
        } catch (err) {
            showToast("Report generation failed: " + err.message, "error");
        }
    }

    const handleCsvExport = () => {
        downloadBlob(buildMatricesCSV(), `deadlocklab-matrices-${Date.now()}.csv`, "text/csv;charset=utf-8");
        showToast("Downloaded matrices CSV.", "success");
    };
    const handleJsonReportExport = async () => {
        try {
            const rep = await fetchCompiledReport();
            rep.session_events = state.events;
            rep.recovery_logs = state.recoveryLogs;
            downloadBlob(JSON.stringify(rep, null, 2), `deadlocklab-report-${Date.now()}.json`, "application/json");
            showToast("Downloaded full analytical report JSON.", "success");
        } catch (err) {
            showToast(err.message, "error");
        }
    };

    $("report-export-csv-btn").addEventListener("click", handleCsvExport);
    $("card-csv-btn").addEventListener("click", handleCsvExport);
    $("report-export-json-btn").addEventListener("click", handleJsonReportExport);
    $("card-json-btn").addEventListener("click", handleJsonReportExport);
    $("report-print-pdf-btn").addEventListener("click", generatePrintablePDFReport);
    $("card-pdf-btn").addEventListener("click", generatePrintablePDFReport);
    $("card-png-btn").addEventListener("click", () => $("rag-export-png-btn").click());
    $("card-svg-btn").addEventListener("click", () => $("rag-export-svg-btn").click());

    // =========================================================================
    // MODULE 12: SETTINGS
    // =========================================================================

    function triggerWorkspaceReset() {
        if (state.settings.confirmReset) {
            openModal({
                title: "Reset Simulation Workspace",
                confirmLabel: "Reset Simulation",
                danger: true,
                bodyHtml: `<p>Remove all active processes, resources, allocations, and pending requests? (You can still Undo this action using <span class="inline-code">Ctrl+Z</span>.)</p>`,
                onConfirm: () => {
                    Store.resetWorkspace();
                    selectedRagEntity = null;
                    lastRecoverySim = null;
                    showToast("Simulation workspace reset.");
                    return true;
                }
            });
        } else {
            Store.resetWorkspace();
            selectedRagEntity = null;
            lastRecoverySim = null;
            showToast("Simulation workspace reset.");
        }
    }

    function syncSettingsControls() {
        applyTheme(state.settings.theme || "dark", { notifyGraph: false });
        $("setting-graph-layout").value = state.settings.graphLayout;
        $("rag-layout-select").value = state.settings.graphLayout;
        $("setting-animate-graph").checked = state.settings.animateGraph;
        $("setting-edge-labels").checked = state.settings.edgeLabels;
        $("setting-auto-detect").checked = state.settings.autoDetect;
        $("setting-confirm-reset").checked = state.settings.confirmReset;
        $("setting-persist-state").checked = state.settings.persistState;

        // Initialize sidebar collapsed state
        const startCollapsed = window.innerWidth <= 980 ? true : Boolean(state.settings.sidebarCollapsed);
        $("app-shell").classList.toggle("sidebar-collapsed", startCollapsed);
    }

    $("setting-color-theme").addEventListener("change", e => {
        applyTheme(e.target.value);
        showToast(`Switched to ${e.target.value === "light" ? "Light" : "Dark"} theme.`);
    });

    $("setting-graph-layout").addEventListener("change", e => {
        state.settings.graphLayout = e.target.value;
        $("rag-layout-select").value = e.target.value;
        Store.persistWorkspace();
        RAG.render(state, true);
        showToast(`Default graph layout set to ${e.target.value}.`);
    });
    $("setting-animate-graph").addEventListener("change", e => {
        state.settings.animateGraph = e.target.checked;
        Store.persistWorkspace();
    });
    $("setting-edge-labels").addEventListener("change", e => {
        state.settings.edgeLabels = e.target.checked;
        Store.persistWorkspace();
        RAG.render(state, false);
    });
    $("setting-auto-detect").addEventListener("change", e => {
        state.settings.autoDetect = e.target.checked;
        Store.persistWorkspace();
    });
    $("setting-confirm-reset").addEventListener("change", e => {
        state.settings.confirmReset = e.target.checked;
        Store.persistWorkspace();
    });
    $("setting-persist-state").addEventListener("change", e => {
        state.settings.persistState = e.target.checked;
        if (!e.target.checked) {
            localStorage.removeItem("deadlocklab_v2_workspace");
        } else {
            Store.persistWorkspace();
        }
    });
    $("setting-reset-workspace-btn").addEventListener("click", triggerWorkspaceReset);

    // =========================================================================
    // REACTIVE SUBSCRIPTION & BOOTSTRAP
    // =========================================================================

    function renderAllModules(reason = "update") {
        const metrics = computeMetrics();
        renderChrome(metrics);
        renderOverview(metrics);
        RAG.render(state, false, reason);
        renderRagInspector();
        renderProcessManager(metrics);
        renderResourceManager();
        renderDeadlockAnalysis();
        renderSimulationStudio();
        renderEventMonitor();
        renderRecoveryCenter();
        renderScenarioLibrary();
        if (activeModule === "reports") {
            renderReportsModule();
        }
        refreshIcons();
    }

    Store.subscribe((_, reason) => {
        if (
            state.settings.autoDetect &&
            (reason === "topology" || reason === "scenario" || reason === "history")
        ) {
            clearTimeout(detectDebounceTimer);
            detectDebounceTimer = setTimeout(() => {
                Store.runDetection({ log: false }).catch(() => {});
            }, 90);
        }
        renderAllModules(reason);
    });

    async function bootstrap() {
        Store.hydrateWorkspace();
        syncSettingsControls();

        RAG.init(entityData => {
            selectedRagEntity = entityData;
            renderRagInspector();
        });

        renderLearningCenter();
        renderAllModules();

        try {
            const healthRes = await fetch("/api/health");
            if (healthRes.ok) {
                const h = await healthRes.json();
                $("sidebar-engine-led").className = "status-led online";
                $("sidebar-engine-status").textContent = "PYTHON ENGINE ONLINE";
                $("sidebar-engine-meta").textContent = `${h.application} · v${h.version}`;
            } else {
                throw new Error("Health check failed");
            }
        } catch (_) {
            $("sidebar-engine-led").className = "status-led offline";
            $("sidebar-engine-status").textContent = "ENGINE DISCONNECTED";
            $("sidebar-engine-meta").textContent = "Check Flask server";
        }

        try {
            const scRes = await fetch("/api/scenarios");
            if (scRes.ok) {
                const scData = await scRes.json();
                state.curatedScenarios = scData.scenarios || [];
                renderScenarioLibrary();
            }
        } catch (_) {
            // ignore offline scenario fetch error
        }

        Store.runDetection({ log: false }).catch(() => {});
        navigateTo(resolveModuleFromHash(window.location.hash), false);
    }

    bootstrap();
});
