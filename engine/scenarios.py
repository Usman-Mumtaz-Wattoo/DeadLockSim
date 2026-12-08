"""
Curated Operating Systems Scenario Library for DeadlockLab.

Focused strictly on Deadlock Detection Simulator topologies:
single-instance deadlocks, sequential dependency chains, multi-process
contention, circular wait rings, resource shortages, and multi-instance cycles.
"""


SCENARIOS = [
    {
        "id": "simple-deadlock",
        "title": "Simple Two-Process Deadlock",
        "category": "Deadlock Detection",
        "difficulty": "Foundational",
        "tags": ["RAG", "Deadlock", "Single-Instance"],
        "purpose": (
            "Demonstrate the canonical mutual blocking state between two processes "
            "competing for two non-shareable single-instance locks."
        ),
        "expected_outcome": (
            "DEADLOCK DETECTED involving P1 and P2. P1 holds R1 while waiting for R2; "
            "P2 holds R2 while waiting for R1 (P1 → R2 → P2 → R1 → P1)."
        ),
        "processes": [{"name": "P1"}, {"name": "P2"}],
        "resources": [
            {"name": "R1", "total": 1},
            {"name": "R2", "total": 1}
        ],
        "allocations": [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"}
        ],
        "requests": [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R1"}
        ]
    },
    {
        "id": "no-deadlock-chain",
        "title": "No Deadlock — Sequential Dependency Chain",
        "category": "Deadlock Detection",
        "difficulty": "Foundational",
        "tags": ["RAG", "Safe Completion", "Acyclic"],
        "purpose": (
            "Show how active resource waiting does not imply deadlock when at least one "
            "process has all its requirements satisfied and can finish."
        ),
        "expected_outcome": (
            "NO DEADLOCK. P3 holds R3 with zero pending requests, finishes first, and "
            "triggers a domino release allowing P2 and then P1 to complete."
        ),
        "processes": [{"name": "P1"}, {"name": "P2"}, {"name": "P3"}],
        "resources": [
            {"name": "R1", "total": 1},
            {"name": "R2", "total": 1},
            {"name": "R3", "total": 1}
        ],
        "allocations": [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
            {"process": "P3", "resource": "R3"}
        ],
        "requests": [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R3"}
        ]
    },
    {
        "id": "competing-processes",
        "title": "Multiple Processes Competing for Resources",
        "category": "Contention Analysis",
        "difficulty": "Intermediate",
        "tags": ["Multi-Process", "Contention", "Cascade Release"],
        "purpose": (
            "Model an enterprise workload where 4 processes contend for Database Locks, "
            "I/O Channels, and Buffer Pools—illustrating how an unblocked worker (P4) "
            "can complete even while a subset (P1, P2, P3) contends."
        ),
        "expected_outcome": (
            "NO DEADLOCK. P4 completes and releases IO_Chan, enabling P3 to finish and "
            "release DB_Lock, which cascades to unblock P2 and P1."
        ),
        "processes": [
            {"name": "P1"},
            {"name": "P2"},
            {"name": "P3"},
            {"name": "P4"}
        ],
        "resources": [
            {"name": "DB_Lock", "total": 1},
            {"name": "IO_Chan", "total": 2},
            {"name": "Buf_Pool", "total": 2}
        ],
        "allocations": [
            {"process": "P1", "resource": "Buf_Pool"},
            {"process": "P2", "resource": "Buf_Pool"},
            {"process": "P2", "resource": "IO_Chan"},
            {"process": "P3", "resource": "DB_Lock"},
            {"process": "P4", "resource": "IO_Chan"}
        ],
        "requests": [
            {"process": "P1", "resource": "DB_Lock"},
            {"process": "P2", "resource": "DB_Lock"},
            {"process": "P3", "resource": "IO_Chan"}
        ]
    },
    {
        "id": "circular-wait-ring",
        "title": "Four-Node Circular Wait Ring",
        "category": "Deadlock Detection",
        "difficulty": "Intermediate",
        "tags": ["Circular Wait", "Coffman Conditions", "Recovery"],
        "purpose": (
            "Illustrate Coffman's 4th condition across a 4-process ring topology "
            "(P1 → R2 → P2 → R3 → P3 → R4 → P4 → R1 → P1) and demonstrate how "
            "terminating or preempting just 1 victim unblocks all remaining 3 processes."
        ),
        "expected_outcome": (
            "DEADLOCK DETECTED across P1, P2, P3, P4. Minimum processes to terminate: 1 "
            "(any single process in the ring breaks the cycle)."
        ),
        "processes": [
            {"name": "P1"},
            {"name": "P2"},
            {"name": "P3"},
            {"name": "P4"}
        ],
        "resources": [
            {"name": "R1", "total": 1},
            {"name": "R2", "total": 1},
            {"name": "R3", "total": 1},
            {"name": "R4", "total": 1}
        ],
        "allocations": [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
            {"process": "P3", "resource": "R3"},
            {"process": "P4", "resource": "R4"}
        ],
        "requests": [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R3"},
            {"process": "P3", "resource": "R4"},
            {"process": "P4", "resource": "R1"}
        ]
    },
    {
        "id": "resource-shortage",
        "title": "Multi-Instance Resource Shortage Deadlock",
        "category": "Multi-Instance",
        "difficulty": "Intermediate",
        "tags": ["Resource Exhaustion", "Multi-Instance", "Deadlock"],
        "purpose": (
            "Demonstrate deadlock in a multi-instance pool: 3 processes hold all 3 "
            "MemFrame instances and both DMA_Slot instances while awaiting additional locks."
        ),
        "expected_outcome": (
            "DEADLOCK DETECTED (P1, P2, P3). Available MemFrame = 0 and DMA_Slot = 0, "
            "leaving zero processes able to satisfy Request <= Work."
        ),
        "processes": [{"name": "P1"}, {"name": "P2"}, {"name": "P3"}],
        "resources": [
            {"name": "MemFrame", "total": 3},
            {"name": "DMA_Slot", "total": 2}
        ],
        "allocations": [
            {"process": "P1", "resource": "MemFrame"},
            {"process": "P2", "resource": "MemFrame"},
            {"process": "P3", "resource": "MemFrame"},
            {"process": "P1", "resource": "DMA_Slot"},
            {"process": "P2", "resource": "DMA_Slot"}
        ],
        "requests": [
            {"process": "P1", "resource": "MemFrame"},
            {"process": "P2", "resource": "MemFrame"},
            {"process": "P3", "resource": "DMA_Slot"}
        ]
    },
    {
        "id": "multi-instance-cycle-no-deadlock",
        "title": "Multiple-Instance Cycle WITHOUT Deadlock",
        "category": "Multi-Instance",
        "difficulty": "Advanced",
        "tags": ["Graph Theory", "Multi-Instance", "Cycle != Deadlock"],
        "purpose": (
            "Prove a critical Operating Systems theorem: in a multi-instance Resource "
            "Allocation Graph, a directed cycle is necessary but NOT sufficient for deadlock!"
        ),
        "expected_outcome": (
            "NO DEADLOCK despite cycle P1 → R1 → P2 → R2 → P1! Because R1 and R2 each have "
            "2 instances, P3 (holding R1) and P4 (holding R2) have zero pending requests, "
            "complete immediately, and release instances that dissolve the cycle."
        ),
        "processes": [
            {"name": "P1"},
            {"name": "P2"},
            {"name": "P3"},
            {"name": "P4"}
        ],
        "resources": [
            {"name": "R1", "total": 2},
            {"name": "R2", "total": 2}
        ],
        "allocations": [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R1"},
            {"process": "P3", "resource": "R1"},
            {"process": "P4", "resource": "R2"}
        ],
        "requests": [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"}
        ]
    },
    {
        "id": "partial-subsystem-deadlock",
        "title": "Isolated Deadlock with Unblocked Worker",
        "category": "Contention Analysis",
        "difficulty": "Intermediate",
        "tags": ["Partial Deadlock", "Detection", "Isolation"],
        "purpose": (
            "Show how the Deadlock Detection Algorithm distinguishes unblocked processes (P3, P4) "
            "that CAN complete from an isolated deadlocked pair (P1, P2)."
        ),
        "expected_outcome": (
            "DEADLOCK DETECTED on P1 and P2 only. P3 and P4 satisfy Request <= Work and "
            "finish cleanly, proving deadlock can affect a strict subset of processes."
        ),
        "processes": [
            {"name": "P1"},
            {"name": "P2"},
            {"name": "P3"},
            {"name": "P4"}
        ],
        "resources": [
            {"name": "Lock_A", "total": 1},
            {"name": "Lock_B", "total": 1},
            {"name": "Cache_Pool", "total": 2}
        ],
        "allocations": [
            {"process": "P1", "resource": "Lock_A"},
            {"process": "P2", "resource": "Lock_B"},
            {"process": "P3", "resource": "Cache_Pool"},
            {"process": "P4", "resource": "Cache_Pool"}
        ],
        "requests": [
            {"process": "P1", "resource": "Lock_B"},
            {"process": "P2", "resource": "Lock_A"}
        ]
    },
    {
        "id": "enterprise-19p-10r-safe-mesh",
        "title": "Enterprise 19-Process, 10-Resource Safe Mesh",
        "category": "Multi-Instance",
        "difficulty": "Advanced",
        "tags": ["19 Processes", "10 Resources", "Multi-Instance", "Safe Cascade"],
        "purpose": (
            "Stress-test multi-instance matrix reduction on a high-density 19-process, "
            "10-resource cluster (33 total instances, 97% initial utilization) containing "
            "multiple overlapping wait cycles that still resolve safely across 7 waves."
        ),
        "expected_outcome": (
            "NO DEADLOCK. Anchor workers P17, P18 (acquiring the single free R7 unit), and P19 "
            "complete first, triggering a 7-pass cascading release that dissolves all cycles and "
            "completes all 19 processes."
        ),
        "processes": [{"name": f"P{i}"} for i in range(1, 20)],
        "resources": [
            {"name": "R1", "total": 4},
            {"name": "R2", "total": 3},
            {"name": "R3", "total": 4},
            {"name": "R4", "total": 3},
            {"name": "R5", "total": 3},
            {"name": "R6", "total": 3},
            {"name": "R7", "total": 4},
            {"name": "R8", "total": 3},
            {"name": "R9", "total": 3},
            {"name": "R10", "total": 3}
        ],
        "allocations": [
            {"process": "P19", "resource": "R8", "instances": 1},
            {"process": "P19", "resource": "R10", "instances": 1},
            {"process": "P18", "resource": "R1", "instances": 1},
            {"process": "P18", "resource": "R4", "instances": 1},
            {"process": "P17", "resource": "R2", "instances": 1},
            {"process": "P17", "resource": "R6", "instances": 1},
            {"process": "P16", "resource": "R3", "instances": 1},
            {"process": "P16", "resource": "R9", "instances": 1},
            {"process": "P15", "resource": "R5", "instances": 1},
            {"process": "P15", "resource": "R7", "instances": 1},
            {"process": "P14", "resource": "R9", "instances": 1},
            {"process": "P14", "resource": "R10", "instances": 1},
            {"process": "P13", "resource": "R6", "instances": 1},
            {"process": "P13", "resource": "R1", "instances": 1},
            {"process": "P12", "resource": "R3", "instances": 1},
            {"process": "P11", "resource": "R5", "instances": 1},
            {"process": "P11", "resource": "R2", "instances": 1},
            {"process": "P10", "resource": "R3", "instances": 1},
            {"process": "P10", "resource": "R7", "instances": 1},
            {"process": "P9", "resource": "R6", "instances": 1},
            {"process": "P9", "resource": "R9", "instances": 1},
            {"process": "P8", "resource": "R1", "instances": 1},
            {"process": "P7", "resource": "R8", "instances": 1},
            {"process": "P6", "resource": "R4", "instances": 1},
            {"process": "P5", "resource": "R5", "instances": 1},
            {"process": "P5", "resource": "R8", "instances": 1},
            {"process": "P4", "resource": "R3", "instances": 1},
            {"process": "P4", "resource": "R4", "instances": 1},
            {"process": "P3", "resource": "R1", "instances": 1},
            {"process": "P3", "resource": "R7", "instances": 1},
            {"process": "P2", "resource": "R10", "instances": 1},
            {"process": "P1", "resource": "R2", "instances": 1}
        ],
        "requests": [
            {"process": "P18", "resource": "R7", "instances": 1},
            {"process": "P16", "resource": "R8", "instances": 1},
            {"process": "P16", "resource": "R2", "instances": 1},
            {"process": "P15", "resource": "R1", "instances": 1},
            {"process": "P15", "resource": "R10", "instances": 1},
            {"process": "P14", "resource": "R4", "instances": 1},
            {"process": "P14", "resource": "R6", "instances": 1},
            {"process": "P13", "resource": "R9", "instances": 1},
            {"process": "P12", "resource": "R5", "instances": 1},
            {"process": "P11", "resource": "R3", "instances": 1},
            {"process": "P10", "resource": "R5", "instances": 2},
            {"process": "P9", "resource": "R2", "instances": 2},
            {"process": "P8", "resource": "R1", "instances": 2},
            {"process": "P7", "resource": "R8", "instances": 1},
            {"process": "P7", "resource": "R9", "instances": 2},
            {"process": "P6", "resource": "R4", "instances": 1},
            {"process": "P6", "resource": "R8", "instances": 2},
            {"process": "P5", "resource": "R3", "instances": 3},
            {"process": "P5", "resource": "R7", "instances": 2},
            {"process": "P4", "resource": "R1", "instances": 3},
            {"process": "P4", "resource": "R6", "instances": 2},
            {"process": "P3", "resource": "R4", "instances": 2},
            {"process": "P3", "resource": "R9", "instances": 3},
            {"process": "P2", "resource": "R10", "instances": 2},
            {"process": "P2", "resource": "R5", "instances": 3},
            {"process": "P1", "resource": "R2", "instances": 2},
            {"process": "P1", "resource": "R7", "instances": 3}
        ]
    }
]


def list_scenarios():
    return SCENARIOS


def get_scenario_by_id(scenario_id):
    for scenario in SCENARIOS:
        if scenario["id"] == scenario_id:
            return scenario
    return None
