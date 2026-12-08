"""
Operating Systems Deadlock Detection Engine.

Implements the standard multi-instance deadlock detection algorithm
(Work / Finish matrix reduction) while preserving full backward
compatibility with DeadlockLab's original API contract and enriching
results with structured matrices, step-by-step iteration snapshots,
wait-for cycle detection, and Coffman condition diagnostics.
"""


def _extract_WaitFor_cycle(process_names, resource_names, allocation, request):
    """
    Find directed cycles in the bipartite Resource Allocation Graph
    (P -> R for request > 0, R -> P for allocation > 0).
    Returns a list of cycle node sequences, e.g. [['P1', 'R2', 'P2', 'R1', 'P1']].
    """
    adj = {}
    for p in process_names:
        p_node = f"P:{p}"
        adj[p_node] = []
        for r in resource_names:
            if request[p][r] > 0:
                adj[p_node].append(f"R:{r}")

    for r in resource_names:
        r_node = f"R:{r}"
        adj[r_node] = []
        for p in process_names:
            if allocation[p][r] > 0:
                adj[r_node].append(f"P:{p}")

    from collections import deque

    cycles = []
    seen_signatures = set()
    max_path_nodes = min((len(process_names) + len(resource_names)) * 2, 16)
    max_visits_per_start = 1500
    max_cycles = 12

    for start_p in process_names:
        start_node = f"P:{start_p}"
        queue = deque([(start_node, [start_node])])
        visits = 0
        while queue and visits < max_visits_per_start:
            curr, path = queue.popleft()
            visits += 1
            for nxt in adj.get(curr, []):
                if nxt == start_node and len(path) >= 4:
                    raw_labels = [n.split(":", 1)[1] for n in path]
                    # Canonicalize cycle signature to avoid rotational duplicates
                    min_idx = min(
                        range(0, len(raw_labels), 2),
                        key=lambda idx: raw_labels[idx]
                    )
                    canonical = tuple(raw_labels[min_idx:] + raw_labels[:min_idx])
                    if canonical not in seen_signatures:
                        seen_signatures.add(canonical)
                        cycles.append(list(canonical) + [canonical[0]])
                elif nxt not in path and len(path) < max_path_nodes:
                    queue.append((nxt, path + [nxt]))

    cycles.sort(key=len)
    return cycles[:max_cycles]


def detect_deadlock(processes, resources, requests, allocations):
    """
    Detect deadlocks using the standard OS deadlock detection algorithm.
    Also explains why unfinished processes cannot continue and returns
    structured matrices and step-by-step iterations for visualization.
    """

    process_names = [p["name"] for p in processes]
    resource_names = [r["name"] for r in resources]

    if len(set(process_names)) != len(process_names):
        raise ValueError("Duplicate process names were provided.")

    if len(set(resource_names)) != len(resource_names):
        raise ValueError("Duplicate resource names were provided.")

    total_resources = {}
    available = {}
    allocation = {}
    request = {}

    for resource in resources:
        name = resource["name"]
        total = int(resource.get("total", resource.get("instances", 1)))

        if total < 1:
            raise ValueError(f"Resource {name} must have at least one instance.")

        total_resources[name] = total
        available[name] = total

    for process in process_names:
        allocation[process] = {}
        request[process] = {}

        for resource in resource_names:
            allocation[process][resource] = 0
            request[process][resource] = 0

    for item in allocations:
        process = item["process"]
        resource = item["resource"]
        count = int(item.get("instances", 1))

        if count < 1:
            raise ValueError("Allocated instance count must be at least 1.")

        if process not in allocation or resource not in available:
            raise ValueError("An allocation refers to an unknown process or resource.")

        allocation[process][resource] += count
        available[resource] -= count

    for item in requests:
        process = item["process"]
        resource = item["resource"]
        count = int(item.get("instances", 1))

        if count < 1:
            raise ValueError("Requested instance count must be at least 1.")

        if process not in request or resource not in available:
            raise ValueError("A request refers to an unknown process or resource.")

        request[process][resource] += count

    for resource, count in available.items():
        if count < 0:
            raise ValueError(
                f"More instances of {resource} are allocated than exist."
            )

    initial_available = available.copy()
    work = available.copy()
    finish = {}
    initially_finished = []

    for process in process_names:
        has_allocation = any(
            allocation[process][resource] > 0
            for resource in resource_names
        )
        finish[process] = not has_allocation
        if finish[process]:
            initially_finished.append(process)

    initial_finish = finish.copy()
    steps = []
    iterations = []
    completion_order = list(initially_finished)

    steps.append(
        "Initial available resources: " +
        ", ".join(f"{r} = {initial_available[r]}" for r in resource_names)
        if resource_names else "There are no resources in the system."
    )

    init_explanation = (
        "Initialize Work = Available ("
        + (", ".join(f"{r}: {initial_available[r]}" for r in resource_names) if resource_names else "none")
        + "). Processes currently holding zero resources ("
        + (", ".join(initially_finished) if initially_finished else "none")
        + ") are marked Finish = True initially; processes holding resources start with Finish = False."
    )

    iterations.append({
        "step_index": 0,
        "pass_number": 0,
        "phase": "init",
        "title": "Initialize Work & Finish Vectors",
        "process": None,
        "can_finish": None,
        "comparisons": [],
        "released_resources": {},
        "work_before": initial_available.copy(),
        "work_after": work.copy(),
        "finish_state": finish.copy(),
        "summary": steps[0],
        "beginner_explanation": init_explanation
    })

    pass_number = 0
    while True:
        found = False
        pass_number += 1

        for process in process_names:
            if finish[process]:
                continue

            comparisons = [
                {
                    "resource": r,
                    "requested": request[process][r],
                    "work": work[r],
                    "satisfied": request[process][r] <= work[r]
                }
                for r in resource_names
            ]

            can_finish = all(item["satisfied"] for item in comparisons)
            work_before = work.copy()

            if can_finish:
                steps.append(
                    f"{process} can finish because all its outstanding "
                    "resource requests can be satisfied with the currently "
                    "available resources."
                )

                released = []
                released_dict = {}

                for resource in resource_names:
                    amount = allocation[process][resource]

                    if amount > 0:
                        work[resource] += amount
                        released.append(f"{amount} instance(s) of {resource}")
                        released_dict[resource] = amount

                finish[process] = True
                found = True
                completion_order.append(process)

                if released:
                    steps.append(
                        f"{process} finishes and releases " +
                        ", ".join(released) + "."
                    )
                else:
                    steps.append(
                        f"{process} finishes. It was not holding any resources."
                    )

                steps.append(
                    "Available resources are now: " +
                    ", ".join(f"{r} = {work[r]}" for r in resource_names)
                    if resource_names else "No resources are being used."
                )

                req_vec_str = "[" + ", ".join(str(request[process][r]) for r in resource_names) + "]"
                work_before_str = "[" + ", ".join(str(work_before[r]) for r in resource_names) + "]"
                work_after_str = "[" + ", ".join(str(work[r]) for r in resource_names) + "]"

                iterations.append({
                    "step_index": len(iterations),
                    "pass_number": pass_number,
                    "phase": "complete",
                    "title": f"{process} Satisfies Request <= Work and Completes",
                    "process": process,
                    "can_finish": True,
                    "comparisons": comparisons,
                    "released_resources": released_dict,
                    "work_before": work_before,
                    "work_after": work.copy(),
                    "finish_state": finish.copy(),
                    "summary": f"{process} completes and updates Work from {work_before_str} to {work_after_str}.",
                    "beginner_explanation": (
                        f"We check {process}: its remaining request vector {req_vec_str} is less than or equal to "
                        f"current Work {work_before_str} for every resource. The OS can grant {process}'s requests, "
                        f"allow {process} to finish execution, and reclaim its held resources, increasing Work to {work_after_str}."
                    )
                })
            else:
                deficit_items = [
                    f"{c['resource']} (needs {c['requested']}, Work has {c['work']})"
                    for c in comparisons if not c["satisfied"]
                ]
                iterations.append({
                    "step_index": len(iterations),
                    "pass_number": pass_number,
                    "phase": "defer",
                    "title": f"{process} Must Wait (Insufficient Work)",
                    "process": process,
                    "can_finish": False,
                    "comparisons": comparisons,
                    "released_resources": {},
                    "work_before": work_before,
                    "work_after": work.copy(),
                    "finish_state": finish.copy(),
                    "summary": f"{process} cannot finish yet due to deficit in {', '.join(deficit_items)}.",
                    "beginner_explanation": (
                        f"We inspect {process}, which currently has Finish[{process}] = False. "
                        f"It cannot proceed right now because {', '.join(deficit_items)}. "
                        f"We leave Finish[{process}] = False and continue scanning other processes."
                    )
                })

        if not found:
            break

    deadlocked = [
        process
        for process in process_names
        if not finish[process]
    ]

    completed_processes = [
        process
        for process in completion_order
        if finish.get(process, False)
    ]

    blocked_details = []

    for process in deadlocked:
        blocked_requests = []

        for resource in resource_names:
            needed = request[process][resource]
            currently_available = work[resource]

            if needed > currently_available:
                holders = [
                    other_process
                    for other_process in process_names
                    if allocation[other_process][resource] > 0
                ]

                blocked_requests.append({
                    "resource": resource,
                    "requested_instances": needed,
                    "available_instances": currently_available,
                    "held_by": holders
                })

        blocked_details.append({
            "process": process,
            "blocked_requests": blocked_requests,
            "holds": [
                {
                    "resource": resource,
                    "instances": allocation[process][resource]
                }
                for resource in resource_names
                if allocation[process][resource] > 0
            ]
        })

    cycles = _extract_WaitFor_cycle(process_names, resource_names, allocation, request)
    hold_and_wait_processes = [
        p for p in process_names
        if any(allocation[p][r] > 0 for r in resource_names)
        and any(request[p][r] > 0 for r in resource_names)
    ]

    coffman_conditions = {
        "mutual_exclusion": {
            "active": len(resource_names) > 0,
            "detail": (
                f"{len(resource_names)} non-shareable resource type(s) configured with finite instances."
                if resource_names else "No finite resources configured."
            )
        },
        "hold_and_wait": {
            "active": len(hold_and_wait_processes) > 0,
            "processes": hold_and_wait_processes,
            "detail": (
                f"Processes holding resources while requesting more: {', '.join(hold_and_wait_processes)}."
                if hold_and_wait_processes else "No process simultaneously holds and requests resources."
            )
        },
        "no_preemption": {
            "active": any(allocation[p][r] > 0 for p in process_names for r in resource_names),
            "detail": "Allocated resource instances are held exclusively until voluntary completion or explicit recovery."
        },
        "circular_wait": {
            "active": len(cycles) > 0,
            "cycles": [" → ".join(c) for c in cycles],
            "raw_cycles": cycles,
            "detail": (
                "Directed dependency cycle(s) detected: " + "; ".join(" → ".join(c) for c in cycles)
                if cycles else "No directed dependency cycles present in the Resource Allocation Graph."
            )
        }
    }

    if deadlocked:
        explanation = (
            "Deadlock detected because the remaining processes cannot "
            "complete their outstanding resource requests. The available "
            "resources are insufficient, and the blocked processes are "
            "holding resources that may be needed by one another."
        )

        if not any(
            detail["blocked_requests"] for detail in blocked_details
        ):
            explanation = (
                "The detection algorithm could not find a safe completion "
                "order for the remaining processes."
            )

        steps.append(
            "Detection stopped because no unfinished process can satisfy "
            "all its remaining requests with the available resources."
        )

        iterations.append({
            "step_index": len(iterations),
            "pass_number": pass_number,
            "phase": "conclusion",
            "title": f"Deadlock Confirmed ({len(deadlocked)} Blocked)",
            "process": None,
            "can_finish": False,
            "comparisons": [],
            "released_resources": {},
            "work_before": work.copy(),
            "work_after": work.copy(),
            "finish_state": finish.copy(),
            "summary": f"Deadlock detected involving: {', '.join(deadlocked)}.",
            "beginner_explanation": (
                f"A full pass completed without any remaining process being able to satisfy Request <= Work. "
                f"Because {', '.join(deadlocked)} still have Finish = False, they are deadlocked and cannot proceed without intervention."
            )
        })

        return {
            "deadlock": True,
            "status": "DEADLOCK DETECTED",
            "explanation": explanation,
            "deadlocked_processes": deadlocked,
            "completed_processes": completed_processes,
            "cannot_complete_processes": deadlocked,
            "process_names": process_names,
            "resource_names": resource_names,
            "total_resources": total_resources,
            "available": initial_available,
            "final_work": work,
            "allocation_matrix": allocation,
            "request_matrix": request,
            "initial_finish": initial_finish,
            "final_finish": finish,
            "blocked_details": blocked_details,
            "coffman_conditions": coffman_conditions,
            "cycles": cycles,
            "iterations": iterations,
            "steps": steps
        }

    steps.append(
        "All processes can finish. Therefore, no deadlock exists."
    )

    iterations.append({
        "step_index": len(iterations),
        "pass_number": pass_number,
        "phase": "conclusion",
        "title": "System Deadlock-Free (All Processes Complete)",
        "process": None,
        "can_finish": True,
        "comparisons": [],
        "released_resources": {},
        "work_before": work.copy(),
        "work_after": work.copy(),
        "finish_state": finish.copy(),
        "summary": "Every process reached Finish = True. No deadlock exists.",
        "beginner_explanation": (
            "Every process in the system was able to satisfy its requests and complete execution"
            + (f" in the order: {' → '.join(completed_processes)}." if completed_processes else ".")
            + (" Note: Even though a graph cycle existed, multiple resource instances allowed another process to release capacity and break the wait!" if cycles else "")
        )
    })

    return {
        "deadlock": False,
        "status": "NO DEADLOCK",
        "explanation": (
            "No deadlock was detected because the algorithm found a "
            "completion order for every process. Each process can finish "
            "and release its allocated resources."
        ),
        "deadlocked_processes": [],
        "completed_processes": completed_processes,
        "cannot_complete_processes": [],
        "process_names": process_names,
        "resource_names": resource_names,
        "total_resources": total_resources,
        "available": initial_available,
        "final_work": work,
        "allocation_matrix": allocation,
        "request_matrix": request,
        "initial_finish": initial_finish,
        "final_finish": finish,
        "blocked_details": [],
        "coffman_conditions": coffman_conditions,
        "cycles": cycles,
        "iterations": iterations,
        "steps": steps
    }
