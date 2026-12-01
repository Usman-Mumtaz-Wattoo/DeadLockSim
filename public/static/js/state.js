/**
 * DeadlockLab — Centralized State, Undo/Redo History, Validation & API Client.
 * Maintains strict resource conservation invariants across all mutations.
 */
(function () {
    const STORAGE_KEY = "deadlocklab_v2_workspace";
    const CUSTOM_SCENARIOS_KEY = "deadlocklab_v2_custom_scenarios";
    const SETTINGS_KEY = "deadlocklab_v2_settings";
    const MAX_HISTORY = 60;

    function clone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    const defaultSettings = {
        theme: "dark",
        graphLayout: "cose",
        animateGraph: true,
        edgeLabels: true,
        autoDetect: true,
        confirmReset: true,
        persistState: true,
        sidebarCollapsed: false
    };

    function loadSettings() {
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (raw) {
                return Object.assign({}, defaultSettings, JSON.parse(raw));
            }
        } catch (_) {
            // ignore storage errors
        }
        return Object.assign({}, defaultSettings);
    }

    const state = {
        processes: [],       // [{ name: 'P1' }]
        resources: [],       // [{ name: 'R1', total: 1, available: 1 }]
        allocations: [],     // unit edges [{ process: 'P1', resource: 'R1' }]
        requests: [],        // unit edges [{ process: 'P1', resource: 'R2' }]
        events: [],          // chronological audit log (newest first)
        recoveryLogs: [],    // executed recovery actions
        lastDetection: null, // latest backend /api/detect response

        curatedScenarios: [],
        customScenarios: [],
        settings: loadSettings(),

        // Undo / Redo snapshot stack
        history: [],
        historyIndex: -1
    };

    const listeners = new Set();

    function subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    function notify(reason = "update") {
        persistWorkspace();
        listeners.forEach(fn => {
            try {
                fn(state, reason);
            } catch (err) {
                console.error("Subscriber error:", err);
            }
        });
    }

    function recomputeAvailable() {
        const heldMap = {};
        state.allocations.forEach(a => {
            heldMap[a.resource] = (heldMap[a.resource] || 0) + 1;
        });
        state.resources.forEach(r => {
            const held = heldMap[r.name] || 0;
            r.available = Math.max(0, r.total - held);
        });
    }

    function captureSnapshot(label = "State Snapshot") {
        return {
            label,
            timestamp: new Date().toISOString(),
            processes: clone(state.processes),
            resources: clone(state.resources),
            allocations: clone(state.allocations),
            requests: clone(state.requests)
        };
    }

    function pushHistory(label = "Mutation") {
        const snap = captureSnapshot(label);
        if (state.historyIndex < state.history.length - 1) {
            state.history = state.history.slice(0, state.historyIndex + 1);
        }
        state.history.push(snap);
        if (state.history.length > MAX_HISTORY) {
            state.history.shift();
        }
        state.historyIndex = state.history.length - 1;
    }

    function applySnapshot(snap) {
        state.processes = clone(snap.processes);
        state.resources = clone(snap.resources);
        state.allocations = clone(snap.allocations);
        state.requests = clone(snap.requests);
        recomputeAvailable();
    }

    function canUndo() {
        return state.historyIndex > 0;
    }

    function canRedo() {
        return state.historyIndex >= 0 && state.historyIndex < state.history.length - 1;
    }

    function undo() {
        if (!canUndo()) return false;
        state.historyIndex -= 1;
        const snap = state.history[state.historyIndex];
        applySnapshot(snap);
        logEvent("system", `Undo applied — reverted to "${snap.label}".`, { historyIndex: state.historyIndex + 1 });
        notify("history");
        return true;
    }

    function redo() {
        if (!canRedo()) return false;
        state.historyIndex += 1;
        const snap = state.history[state.historyIndex];
        applySnapshot(snap);
        logEvent("system", `Redo applied — restored "${snap.label}".`, { historyIndex: state.historyIndex + 1 });
        notify("history");
        return true;
    }

    function logEvent(category, message, details = null) {
        const entry = {
            id: "EVT-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 5).toUpperCase(),
            category,
            message,
            timestamp: new Date().toISOString(),
            details: details ? clone(details) : null
        };
        state.events.unshift(entry);
        if (state.events.length > 500) {
            state.events.length = 500;
        }
        persistWorkspace();
        return entry;
    }

    // =========================================================================
    // VALIDATED TOPOLOGY MUTATIONS
    // =========================================================================

    function addProcess(rawName) {
        const name = String(rawName || "").trim();
        if (!name) {
            throw new Error("Process identifier cannot be empty.");
        }
        if (name.length > 24) {
            throw new Error("Process identifier must be 24 characters or fewer.");
        }
        if (state.processes.some(p => p.name.toLowerCase() === name.toLowerCase())) {
            throw new Error(`Process "${name}" already exists.`);
        }

        state.processes.push({ name });
        pushHistory(`Create Process ${name}`);
        logEvent("process", `Created process ${name}.`, { process: name, totalProcesses: state.processes.length });
        notify("topology");
        return name;
    }

    function nextProcessName() {
        let idx = state.processes.length + 1;
        while (state.processes.some(p => p.name.toLowerCase() === `p${idx}`)) {
            idx += 1;
        }
        return `P${idx}`;
    }

    function removeProcess(name) {
        const idx = state.processes.findIndex(p => p.name === name);
        if (idx === -1) {
            throw new Error(`Process "${name}" not found.`);
        }
        const heldCount = state.allocations.filter(a => a.process === name).length;
        const reqCount = state.requests.filter(r => r.process === name).length;

        state.processes.splice(idx, 1);
        state.allocations = state.allocations.filter(a => a.process !== name);
        state.requests = state.requests.filter(r => r.process !== name);
        recomputeAvailable();

        pushHistory(`Remove Process ${name}`);
        logEvent("process", `Removed process ${name} (reclaimed ${heldCount} held instance(s), cleared ${reqCount} request(s)).`, {
            process: name,
            reclaimedAllocations: heldCount,
            clearedRequests: reqCount
        });
        notify("topology");
    }

    function addResource(rawName, rawTotal) {
        const name = String(rawName || "").trim();
        const total = Number(rawTotal);

        if (!name) {
            throw new Error("Resource identifier cannot be empty.");
        }
        if (name.length > 24) {
            throw new Error("Resource identifier must be 24 characters or fewer.");
        }
        if (!Number.isInteger(total) || total < 1 || total > 100) {
            throw new Error("Resource instances must be a whole number between 1 and 100.");
        }
        if (state.resources.some(r => r.name.toLowerCase() === name.toLowerCase())) {
            throw new Error(`Resource "${name}" already exists.`);
        }

        state.resources.push({ name, total, available: total });
        pushHistory(`Create Resource ${name} (${total})`);
        logEvent("resource", `Created resource ${name} with ${total} total instance(s).`, {
            resource: name,
            totalInstances: total
        });
        notify("topology");
        return name;
    }

    function nextResourceName() {
        let idx = state.resources.length + 1;
        while (state.resources.some(r => r.name.toLowerCase() === `r${idx}`)) {
            idx += 1;
        }
        return `R${idx}`;
    }

    function updateResource(oldName, newRawName, newRawTotal) {
        const resource = state.resources.find(r => r.name === oldName);
        if (!resource) {
            throw new Error(`Resource "${oldName}" not found.`);
        }
        const newName = String(newRawName || "").trim();
        const newTotal = Number(newRawTotal);

        if (!newName) {
            throw new Error("Resource identifier cannot be empty.");
        }
        if (!Number.isInteger(newTotal) || newTotal < 1 || newTotal > 100) {
            throw new Error("Total instances must be an integer between 1 and 100.");
        }

        const duplicate = state.resources.some(
            r => r.name !== oldName && r.name.toLowerCase() === newName.toLowerCase()
        );
        if (duplicate) {
            throw new Error(`A resource named "${newName}" already exists.`);
        }

        const allocatedCount = state.allocations.filter(a => a.resource === oldName).length;
        if (newTotal < allocatedCount) {
            throw new Error(
                `Cannot reduce ${oldName} capacity to ${newTotal}: ${allocatedCount} instance(s) are currently allocated.`
            );
        }

        resource.name = newName;
        resource.total = newTotal;
        if (oldName !== newName) {
            state.allocations.forEach(a => {
                if (a.resource === oldName) a.resource = newName;
            });
            state.requests.forEach(r => {
                if (r.resource === oldName) r.resource = newName;
            });
        }
        recomputeAvailable();

        pushHistory(`Configure Resource ${newName}`);
        logEvent("resource", `Updated resource ${oldName} → ${newName} (total: ${newTotal}, available: ${resource.available}).`, {
            previousName: oldName,
            newName,
            total: newTotal,
            allocated: allocatedCount,
            available: resource.available
        });
        notify("topology");
    }

    function removeResource(name) {
        const idx = state.resources.findIndex(r => r.name === name);
        if (idx === -1) {
            throw new Error(`Resource "${name}" not found.`);
        }
        state.resources.splice(idx, 1);
        state.allocations = state.allocations.filter(a => a.resource !== name);
        state.requests = state.requests.filter(r => r.resource !== name);
        recomputeAvailable();

        pushHistory(`Remove Resource ${name}`);
        logEvent("resource", `Removed resource ${name} and detached associated relationships.`, { resource: name });
        notify("topology");
    }

    function allocateResource(processName, resourceName, rawCount = 1) {
        const count = Number(rawCount);
        const proc = state.processes.find(p => p.name === processName);
        const res = state.resources.find(r => r.name === resourceName);

        if (!proc || !res) {
            throw new Error("Select a valid process and resource.");
        }
        if (!Number.isInteger(count) || count < 1) {
            throw new Error("Instance count must be a positive integer.");
        }
        recomputeAvailable();
        if (res.available < count) {
            throw new Error(
                `Insufficient available capacity on ${resourceName}: requested ${count}, only ${res.available} available.`
            );
        }

        for (let i = 0; i < count; i++) {
            state.allocations.push({ process: processName, resource: resourceName });
            const reqIdx = state.requests.findIndex(
                r => r.process === processName && r.resource === resourceName
            );
            if (reqIdx !== -1) {
                state.requests.splice(reqIdx, 1);
            }
        }
        recomputeAvailable();

        pushHistory(`Allocate ${count}× ${resourceName} → ${processName}`);
        logEvent("allocation", `Allocated ${count} instance(s) of ${resourceName} to ${processName}.`, {
            process: processName,
            resource: resourceName,
            instances: count,
            remainingAvailable: res.available
        });
        notify("topology");
    }

    function requestResource(processName, resourceName, rawCount = 1) {
        const count = Number(rawCount);
        const proc = state.processes.find(p => p.name === processName);
        const res = state.resources.find(r => r.name === resourceName);

        if (!proc || !res) {
            throw new Error("Select a valid process and resource.");
        }
        if (!Number.isInteger(count) || count < 1) {
            throw new Error("Requested instance count must be at least 1.");
        }

        const currentlyHeld = state.allocations.filter(
            a => a.process === processName && a.resource === resourceName
        ).length;
        const currentlyRequested = state.requests.filter(
            r => r.process === processName && r.resource === resourceName
        ).length;

        if (currentlyHeld + currentlyRequested + count > res.total) {
            throw new Error(
                `Invalid request: ${processName} already holds ${currentlyHeld} and requests ${currentlyRequested} of ${resourceName} (total system capacity is ${res.total}).`
            );
        }

        for (let i = 0; i < count; i++) {
            state.requests.push({ process: processName, resource: resourceName });
        }

        pushHistory(`Request ${processName} → ${count}× ${resourceName}`);
        logEvent("request", `${processName} submitted request for ${count} instance(s) of ${resourceName}.`, {
            process: processName,
            resource: resourceName,
            instances: count
        });
        notify("topology");
    }

    function releaseResource(processName, resourceName, rawCount = 1) {
        const count = Number(rawCount);
        if (!Number.isInteger(count) || count < 1) {
            throw new Error("Release count must be at least 1.");
        }
        const held = state.allocations.filter(
            a => a.process === processName && a.resource === resourceName
        ).length;

        if (held < count) {
            throw new Error(`${processName} only holds ${held} instance(s) of ${resourceName}.`);
        }

        let removed = 0;
        state.allocations = state.allocations.filter(a => {
            if (a.process === processName && a.resource === resourceName && removed < count) {
                removed += 1;
                return false;
            }
            return true;
        });
        recomputeAvailable();

        pushHistory(`Release ${count}× ${resourceName} from ${processName}`);
        logEvent("release", `${processName} released ${count} instance(s) of ${resourceName}.`, {
            process: processName,
            resource: resourceName,
            instances: count
        });
        notify("topology");
    }

    function cancelRequest(processName, resourceName, rawCount = 1) {
        const count = Number(rawCount);
        const pending = state.requests.filter(
            r => r.process === processName && r.resource === resourceName
        ).length;
        const toRemove = Math.min(count, pending);
        if (toRemove < 1) return;

        let removed = 0;
        state.requests = state.requests.filter(r => {
            if (r.process === processName && r.resource === resourceName && removed < toRemove) {
                removed += 1;
                return false;
            }
            return true;
        });

        pushHistory(`Cancel Request ${processName} → ${resourceName}`);
        logEvent("request", `Cancelled ${toRemove} pending request(s) from ${processName} for ${resourceName}.`, {
            process: processName,
            resource: resourceName,
            cancelled: toRemove
        });
        notify("topology");
    }

    function loadScenarioPayload(scenario) {
        const procs = (scenario.processes || []).map(p => ({ name: p.name }));
        const res = (scenario.resources || []).map(r => ({
            name: r.name,
            total: Number(r.total ?? r.instances ?? 1),
            available: Number(r.total ?? r.instances ?? 1)
        }));

        const expandedAllocs = [];
        (scenario.allocations || []).forEach(a => {
            const cnt = Number(a.instances ?? 1);
            for (let i = 0; i < cnt; i++) {
                expandedAllocs.push({ process: a.process, resource: a.resource });
            }
        });

        const expandedReqs = [];
        (scenario.requests || []).forEach(r => {
            const cnt = Number(r.instances ?? 1);
            for (let i = 0; i < cnt; i++) {
                expandedReqs.push({ process: r.process, resource: r.resource });
            }
        });

        state.processes = procs;
        state.resources = res;
        state.allocations = expandedAllocs;
        state.requests = expandedReqs;
        recomputeAvailable();

        pushHistory(`Load Scenario: ${scenario.title || scenario.name || "Preset"}`);
        logEvent("system", `Loaded scenario "${scenario.title || scenario.name}".`, {
            scenarioId: scenario.id || "custom",
            processes: procs.length,
            resources: res.length,
            allocations: expandedAllocs.length,
            requests: expandedReqs.length
        });
        notify("scenario");
    }

    function applyRecoveryState(afterPayload, actionSummary, consequences) {
        state.processes = clone(afterPayload.processes);
        state.resources = clone(afterPayload.resources);
        state.allocations = clone(afterPayload.allocations);
        state.requests = clone(afterPayload.requests);
        recomputeAvailable();

        const recEntry = {
            id: "REC-" + Date.now().toString(36).toUpperCase(),
            timestamp: new Date().toISOString(),
            summary: actionSummary,
            consequences,
            resolved: !afterPayload.analysis.deadlock,
            remainingProcesses: state.processes.map(p => p.name)
        };
        state.recoveryLogs.unshift(recEntry);

        pushHistory(`Recovery: ${actionSummary}`);
        logEvent("recovery", `Executed recovery: ${actionSummary}.`, recEntry);
        notify("topology");
    }

    function resetWorkspace() {
        state.processes = [];
        state.resources = [];
        state.allocations = [];
        state.requests = [];
        state.lastDetection = null;
        pushHistory("Reset Simulation");
        logEvent("system", "Simulation workspace reset to empty state.");
        notify("reset");
    }

    function peekNextSimulationStep() {
        recomputeAvailable();

        for (const proc of state.processes) {
            const pReqs = state.requests.filter(r => r.process === proc.name);
            if (pReqs.length > 0) {
                const reqByRes = {};
                pReqs.forEach(r => {
                    reqByRes[r.resource] = (reqByRes[r.resource] || 0) + 1;
                });
                const canSatisfyAll = Object.entries(reqByRes).every(([rName, needed]) => {
                    const resObj = state.resources.find(x => x.name === rName);
                    return resObj && resObj.available >= needed;
                });
                if (canSatisfyAll) {
                    return {
                        type: "grant_request",
                        process: proc.name,
                        resource: pReqs[0].resource
                    };
                }
            }
        }

        for (const proc of state.processes) {
            const pReqs = state.requests.filter(r => r.process === proc.name);
            const pAllocs = state.allocations.filter(a => a.process === proc.name);
            if (pReqs.length === 0 && pAllocs.length > 0) {
                const countByRes = {};
                pAllocs.forEach(a => {
                    countByRes[a.resource] = (countByRes[a.resource] || 0) + 1;
                });
                return {
                    type: "complete_process",
                    process: proc.name,
                    resources: Object.entries(countByRes).map(([resource, count]) => ({
                        resource,
                        count
                    }))
                };
            }
        }

        if (state.requests.length > 0) {
            const seen = new Set();
            const blockedRequests = [];
            state.requests.forEach(r => {
                const key = `${r.process}::${r.resource}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    blockedRequests.push({ process: r.process, resource: r.resource });
                }
            });
            return {
                type: "deadlock_blocked",
                blockedRequests
            };
        }

        return { type: "idle" };
    }

    function completeProcessRelease(processName) {
        const pAllocs = state.allocations.filter(a => a.process === processName);
        if (pAllocs.length === 0) {
            return { released: {}, message: `${processName} held no resources.` };
        }
        const countByRes = {};
        pAllocs.forEach(a => {
            countByRes[a.resource] = (countByRes[a.resource] || 0) + 1;
        });
        state.allocations = state.allocations.filter(a => a.process !== processName);
        recomputeAvailable();
        const desc = Object.entries(countByRes).map(([r, c]) => `${c}× ${r}`).join(", ");
        pushHistory(`${processName} Completed & Released Resources`);
        logEvent("release", `${processName} finished execution and released ${desc}.`, {
            process: processName,
            released: countByRes
        });
        notify("topology");
        return {
            released: countByRes,
            message: `${processName} completed execution and released ${desc} to Available.`
        };
    }

    function stepSimulationForward() {
        const next = peekNextSimulationStep();
        if (next.type === "grant_request") {
            allocateResource(next.process, next.resource, 1);
            return {
                progressed: true,
                message: `Granted pending request: allocated 1× ${next.resource} to ${next.process}.`
            };
        }
        if (next.type === "complete_process") {
            const res = completeProcessRelease(next.process);
            return {
                progressed: true,
                message: res.message
            };
        }
        if (next.type === "deadlock_blocked") {
            return {
                progressed: false,
                haltedByDeadlock: true,
                message: "Simulation halted: all remaining requests are blocked (Deadlock / Contention Stall)."
            };
        }
        return {
            progressed: false,
            haltedByDeadlock: false,
            message: "All processes are idle with zero pending requests or held locks."
        };
    }

    // =========================================================================
    // PERSISTENCE & CUSTOM SCENARIOS
    // =========================================================================

    function persistWorkspace() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
            localStorage.setItem(CUSTOM_SCENARIOS_KEY, JSON.stringify(state.customScenarios));
            if (state.settings.persistState) {
                const payload = {
                    processes: state.processes,
                    resources: state.resources,
                    allocations: state.allocations,
                    requests: state.requests,
                    events: state.events.slice(0, 120),
                    recoveryLogs: state.recoveryLogs.slice(0, 50)
                };
                localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
            }
        } catch (_) {
            // ignore quota errors
        }
    }

    function hydrateWorkspace() {
        try {
            const rawCustom = localStorage.getItem(CUSTOM_SCENARIOS_KEY);
            if (rawCustom) {
                state.customScenarios = JSON.parse(rawCustom) || [];
            }
            if (state.settings.persistState) {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed.processes) && Array.isArray(parsed.resources)) {
                        state.processes = parsed.processes;
                        state.resources = parsed.resources;
                        state.allocations = parsed.allocations || [];
                        state.requests = parsed.requests || [];
                        state.events = parsed.events || [];
                        state.recoveryLogs = parsed.recoveryLogs || [];
                        recomputeAvailable();
                    }
                }
            }
        } catch (_) {
            // fallback cleanly
        }
        pushHistory("Initial Workspace State");
    }

    function saveCustomScenario(title, purpose, expectedOutcome) {
        const scenario = {
            id: "custom-" + Date.now().toString(36),
            title: String(title || "Custom Scenario").trim(),
            category: "Custom",
            difficulty: "Custom",
            tags: ["User Saved"],
            purpose: String(purpose || "User-authored simulation state.").trim(),
            expected_outcome: String(expectedOutcome || "Evaluate in Deadlock Analysis.").trim(),
            processes: clone(state.processes),
            resources: state.resources.map(r => ({ name: r.name, total: r.total })),
            allocations: clone(state.allocations),
            requests: clone(state.requests)
        };
        state.customScenarios.unshift(scenario);
        persistWorkspace();
        logEvent("system", `Saved custom scenario "${scenario.title}".`, { id: scenario.id });
        notify("scenarios");
        return scenario;
    }

    function deleteCustomScenario(id) {
        state.customScenarios = state.customScenarios.filter(s => s.id !== id);
        persistWorkspace();
        notify("scenarios");
    }

    // =========================================================================
    // PYTHON BACKEND API CLIENT
    // =========================================================================

    function getDetectionRequestPayload() {
        return {
            processes: state.processes.map(p => ({ name: p.name })),
            resources: state.resources.map(r => ({ name: r.name, total: r.total })),
            requests: state.requests.map(r => ({ process: r.process, resource: r.resource })),
            allocations: state.allocations.map(a => ({ process: a.process, resource: a.resource }))
        };
    }

    async function apiPost(url, body) {
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || `Request failed (${res.status})`);
        }
        return data;
    }

    async function runDetection(options = { log: true }) {
        const payload = getDetectionRequestPayload();
        const result = await apiPost("/api/detect", payload);
        state.lastDetection = result;

        if (options.log) {
            logEvent(
                result.deadlock ? "deadlock" : "detection",
                result.deadlock
                    ? `Deadlock detected involving: ${result.deadlocked_processes.join(", ")}.`
                    : "Deadlock detection completed: NO DEADLOCK.",
                {
                    deadlock: result.deadlock,
                    deadlockedProcesses: result.deadlocked_processes,
                    available: result.available,
                    finalWork: result.final_work
                }
            );
        }
        notify("detection");
        return result;
    }

    window.DeadlockStore = {
        state,
        clone,
        subscribe,
        notify,
        canUndo,
        canRedo,
        undo,
        redo,
        logEvent,
        addProcess,
        nextProcessName,
        removeProcess,
        addResource,
        nextResourceName,
        updateResource,
        removeResource,
        allocateResource,
        requestResource,
        releaseResource,
        cancelRequest,
        loadScenarioPayload,
        applyRecoveryState,
        resetWorkspace,
        peekNextSimulationStep,
        completeProcessRelease,
        stepSimulationForward,
        hydrateWorkspace,
        persistWorkspace,
        saveCustomScenario,
        deleteCustomScenario,
        getDetectionRequestPayload,
        apiPost,
        runDetection
    };
})();
