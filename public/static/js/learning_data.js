/**
 * DeadlockLab — Operating Systems Learning Center Curriculum & Interactive Labs.
 * Focused on Deadlock Detection, RAG Graph Theory, Coffman Conditions, Prevention & Recovery.
 */
(function () {
    const CHAPTERS = [
        {
            id: "deadlock-definition",
            number: "01",
            title: "Deadlock Definition",
            scenarioId: "simple-deadlock",
            scenarioLabel: "Load Simple Deadlock in Studio",
            content: `
                <h2>What is an Operating System Deadlock?</h2>
                <p>In multiprogramming operating systems, processes compete for a finite pool of exclusive hardware and software resources—such as mutex locks, database row latches, DMA channels, memory frames, and I/O devices. A <strong>deadlock</strong> is a permanent blocking condition in which a set of processes <span class="inline-code">S = {P₁, P₂, …, Pₖ}</span> is stalled indefinitely because every process in <span class="inline-code">S</span> awaits an event (specifically, the release of a resource) that can only be triggered by another blocked process within the same set <span class="inline-code">S</span>.</p>

                <h3>The Lifecycle of Resource Usage</h3>
                <p>Under normal kernel operation, a process utilizes a resource in three strict phases:</p>
                <ol>
                    <li><strong>Request:</strong> The process invokes a system call (e.g., <span class="inline-code">pthread_mutex_lock</span> or <span class="inline-code">open</span>). If the resource is unavailable, the process enters a blocked wait queue.</li>
                    <li><strong>Use:</strong> Once granted, the process operates on the resource exclusively or within its instance quota.</li>
                    <li><strong>Release:</strong> The process voluntarily relinquishes the resource, waking queued waiters.</li>
                </ol>

                <h3>Deadlock vs. Starvation vs. Livelock</h3>
                <ul>
                    <li><strong>Deadlock:</strong> Zero forward progress; waiting processes are asleep/blocked on a closed dependency cycle that can never self-resolve.</li>
                    <li><strong>Starvation (Indefinite Blocking):</strong> Other processes ARE making progress and releasing resources, but unfair scheduling repeatedly bypasses a waiting process.</li>
                    <li><strong>Livelock:</strong> Processes remain runnable on the CPU and continuously alter state in response to one another without completing useful work.</li>
                </ul>
            `
        },
        {
            id: "coffman-conditions",
            number: "02",
            title: "Four Necessary Conditions",
            scenarioId: "circular-wait-ring",
            scenarioLabel: "Load 4-Process Circular Wait Ring",
            interactiveCoffman: true,
            content: `
                <h2>Coffman's Four Necessary Conditions (1971)</h2>
                <p>E. G. Coffman Jr. proved that a deadlock can arise <strong>if and only if all four</strong> of the following conditions hold simultaneously in the system:</p>
                <ul>
                    <li><strong>1. Mutual Exclusion:</strong> At least one resource must be held in a non-shareable mode; only a bounded number of processes can hold its instances at any instant.</li>
                    <li><strong>2. Hold and Wait:</strong> A process must currently hold at least one allocated resource while simultaneously waiting to acquire additional resources held by other processes.</li>
                    <li><strong>3. No Preemption:</strong> Resources cannot be forcibly revoked by the kernel; a resource can only be released voluntarily by the process holding it after completing its task.</li>
                    <li><strong>4. Circular Wait:</strong> There exists a closed chain <span class="inline-code">{P₀, P₁, …, Pₙ}</span> such that <span class="inline-code">P₀</span> waits for a resource held by <span class="inline-code">P₁</span>, …, and <span class="inline-code">Pₙ</span> waits for a resource held by <span class="inline-code">P₀</span>.</li>
                </ul>
                <p>Toggle any condition in the interactive lab below to observe why breaking even <em>one</em> condition mathematically prevents deadlock:</p>
            `
        },
        {
            id: "resource-allocation-graph",
            number: "03",
            title: "Resource Allocation Graph",
            scenarioId: "multi-instance-cycle-no-deadlock",
            scenarioLabel: "Load Multi-Instance Cycle (No Deadlock)",
            content: `
                <h2>Resource Allocation Graph (RAG) Semantics</h2>
                <p>A <strong>Resource Allocation Graph</strong> is a directed bipartite graph <span class="inline-code">G = (V, E)</span> where vertices <span class="inline-code">V</span> partition into active <strong>Processes</strong> (drawn as circles) and <strong>Resource Types</strong> (drawn as rectangular chambers containing instance dots).</p>

                <h3>Strict Edge Semantics</h3>
                <ul>
                    <li><strong>Request Edge (<span class="inline-code">Pᵢ → Rⱼ</span>):</strong> Directed from Process <span class="inline-code">Pᵢ</span> to Resource <span class="inline-code">Rⱼ</span>. Signifies <span class="inline-code">Pᵢ</span> has requested an instance of <span class="inline-code">Rⱼ</span> and is currently waiting.</li>
                    <li><strong>Allocation / Assignment Edge (<span class="inline-code">Rⱼ → Pᵢ</span>):</strong> Directed from Resource <span class="inline-code">Rⱼ</span> to Process <span class="inline-code">Pᵢ</span>. Signifies an instance of <span class="inline-code">Rⱼ</span> is currently allocated to <span class="inline-code">Pᵢ</span>.</li>
                </ul>

                <h3>Fundamental RAG Cycle Theorems</h3>
                <ul>
                    <li><strong>Theorem 1 (Acyclic Graph):</strong> If a Resource Allocation Graph contains <em>no directed cycles</em>, then no process in the system is deadlocked.</li>
                    <li><strong>Theorem 2 (Single-Instance Resources):</strong> If every resource type has <em>exactly 1 instance</em>, a directed cycle is both <strong>necessary and sufficient</strong> for deadlock.</li>
                    <li><strong>Theorem 3 (Multiple-Instance Resources):</strong> If resource types contain <em>multiple instances</em>, a directed cycle is <strong>necessary but NOT sufficient</strong> for deadlock! An unblocked process outside the cycle may hold an extra instance of a cycle resource and release it upon completion, dissolving the wait.</li>
                </ul>
            `
        },
        {
            id: "deadlock-detection",
            number: "04",
            title: "Deadlock Detection Algorithm",
            scenarioId: "resource-shortage",
            scenarioLabel: "Inspect Multi-Instance Detection Scenario",
            openModule: "analysis",
            content: `
                <h2>Multi-Instance Deadlock Detection Algorithm</h2>
                <p>When an OS permits unrestricted resource requests without static constraints, it periodically executes a <strong>Deadlock Detection Algorithm</strong> using four structures across <span class="inline-code">n</span> processes and <span class="inline-code">m</span> resource types:</p>
                <ul>
                    <li><span class="inline-code">Available[m]</span>: Vector of currently free instances of each resource type.</li>
                    <li><span class="inline-code">Allocation[n][m]</span>: Matrix of instances currently held by each process.</li>
                    <li><span class="inline-code">Request[n][m]</span>: Matrix of additional instances currently awaited by each process.</li>
                    <li><span class="inline-code">Work[m]</span> &amp; <span class="inline-code">Finish[n]</span>: Working capacity vector and Boolean completion tracker.</li>
                </ul>

                <h3>Step-by-Step Reduction Procedure</h3>
                <ol>
                    <li>Initialize <span class="inline-code">Work = Available</span>. For each process <span class="inline-code">i</span>: if <span class="inline-code">Allocation[i] == 0</span>, set <span class="inline-code">Finish[i] = True</span>; otherwise set <span class="inline-code">Finish[i] = False</span>.</li>
                    <li>Find an index <span class="inline-code">i</span> such that <span class="inline-code">Finish[i] == False</span> AND <span class="inline-code">Request[i] &lt;= Work</span> (element-wise across all <span class="inline-code">m</span> resources).</li>
                    <li>If found, optimistically assume <span class="inline-code">Pᵢ</span> acquires its requested resources, finishes execution, and returns its held locks: <span class="inline-code">Work = Work + Allocation[i]</span>, <span class="inline-code">Finish[i] = True</span>. Repeat Step 2.</li>
                    <li>When no further <span class="inline-code">Pᵢ</span> satisfies <span class="inline-code">Request[i] &lt;= Work</span>, any process with <span class="inline-code">Finish[i] == False</span> is <strong>deadlocked</strong>. Time complexity: <span class="inline-code">O(m · n²)</span>.</li>
                </ol>
            `
        },
        {
            id: "partial-deadlocks",
            number: "05",
            title: "Partial vs. System-Wide Deadlock",
            scenarioId: "partial-subsystem-deadlock",
            scenarioLabel: "Inspect Isolated Subsystem Deadlock",
            openModule: "analysis",
            content: `
                <h2>Subsystem Isolation in Deadlock Detection</h2>
                <p>A common misconception is that a deadlock freezes every process in the operating system. In reality, deadlocks frequently isolate to the specific subset of processes competing for a closed cycle of locks, while independent worker threads continue executing normally.</p>

                <h3>Why Work/Finish Matrix Reduction Excels</h3>
                <p>During detection, processes holding unrelated resources (such as <span class="inline-code">Cache_Pool</span>) satisfy <span class="inline-code">Request[i] &lt;= Work</span>, transition to <span class="inline-code">Finish[i] = True</span>, and return their resources to <span class="inline-code">Work</span>. Only processes trapped in an unresolvable wait remain <span class="inline-code">Finish[i] = False</span> at termination, allowing surgical recovery without disturbing healthy processes.</p>
            `
        },
        {
            id: "deadlock-prevention",
            number: "06",
            title: "Deadlock Prevention",
            scenarioId: "no-deadlock-chain",
            scenarioLabel: "Load Ordered Acyclic Topology",
            content: `
                <h2>Deadlock Prevention Strategies</h2>
                <p><strong>Deadlock Prevention</strong> structurally constrains how processes request resources so that at least one of Coffman's four necessary conditions can <em>never</em> occur:</p>

                <h3>1. Eliminating Mutual Exclusion</h3>
                <p>Use lock-free / read-only data structures or spooling daemons where practical. However, many resources (mutexes, physical hardware) are intrinsically non-shareable.</p>

                <h3>2. Eliminating Hold and Wait</h3>
                <p>Require a process to request all required resources atomically before execution starts, or release all currently held locks before requesting new ones.</p>

                <h3>3. Allowing Preemption</h3>
                <p>If a process holding locks requests another lock that cannot be immediately granted (e.g., <span class="inline-code">pthread_mutex_trylock</span>), it backs off and releases its held locks.</p>

                <h3>4. Eliminating Circular Wait (Total Lock Ordering)</h3>
                <p>The dominant technique in production kernels (such as Linux <span class="inline-code">lockdep</span>): assign a strict global numeric rank <span class="inline-code">F(Rⱼ)</span> to every lock type and require every thread to acquire locks strictly in increasing order <span class="inline-code">F(Rₐ) &lt; F(Rᵦ)</span>. By induction, a directed cycle becomes mathematically impossible!</p>
            `
        },
        {
            id: "recovery-techniques",
            number: "07",
            title: "Recovery Techniques",
            scenarioId: "circular-wait-ring",
            scenarioLabel: "Test Recovery on 4-Process Deadlock",
            openModule: "recovery",
            content: `
                <h2>Deadlock Recovery Engineering</h2>
                <p>Once the Detection Engine confirms a deadlock, an operating system or database engine must break at least one link in the dependency subgraph via two primary mechanisms:</p>

                <h3>1. Process / Transaction Termination</h3>
                <ul>
                    <li><strong>Abort All Deadlocked Processes:</strong> Immediately reclaims all locks, but wastes substantial completed computation.</li>
                    <li><strong>Minimum-Victim Termination (Implemented in DeadlockLab):</strong> Combinatorially identifies the smallest victim subset whose termination frees enough resources for all remaining processes to finish.</li>
                    <li><strong>Victim Selection Metrics:</strong> Process priority, elapsed CPU runtime, number of held locks, remaining work, and interactive vs. batch classification.</li>
                </ul>

                <h3>2. Resource Preemption &amp; Checkpoint Rollback</h3>
                <ul>
                    <li><strong>Preemption:</strong> Temporarily reclaim resource instances from a selected holder and allocate them to blocked processes.</li>
                    <li><strong>Safe Rollback:</strong> Roll the preempted process back to a consistent checkpoint prior to lock acquisition (modeled in DeadlockLab by returning held instances to <span class="inline-code">Available</span> and queuing re-acquisition requests).</li>
                    <li><strong>Starvation Prevention:</strong> Include rollback count in victim cost calculation so the same process is not repeatedly victimized.</li>
                </ul>
            `
        }
    ];

    window.LearningCurriculum = {
        CHAPTERS
    };
})();
