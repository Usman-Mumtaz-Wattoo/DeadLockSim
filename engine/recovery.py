"""
Operating Systems Deadlock Recovery Engine.

Supports:
1. Minimum-process termination analysis (preserving original API contract).
2. Individual process termination cost/impact ranking.
3. Valid resource preemption with state rollback (releasing held instances back
   to Available and converting them to pending re-acquisition requests, never
   violating resource conservation invariants).
4. Non-destructive before-and-after recovery simulation.
"""

from copy import deepcopy
from itertools import combinations

from engine.detection import detect_deadlock


def _normalize_items(items):
    """Expand multi-instance items into canonical {process, resource} unit edges."""
    unit_list = []
    for item in items:
        count = int(item.get("instances", 1))
        for _ in range(count):
            unit_list.append({
                "process": item["process"],
                "resource": item["resource"]
            })
    return unit_list


def _aggregate_by_resource(items, process_set):
    released = {}
    for item in items:
        if item["process"] in process_set:
            res = item["resource"]
            cnt = int(item.get("instances", 1))
            released[res] = released.get(res, 0) + cnt
    return released


def find_preemption_options(processes, resources, requests, allocations):
    """
    Identify valid resource preemption strategies that resolve a deadlock
    without terminating processes. Preempting a held resource from a process
    releases the instance back to Available and queues a re-request for that
    process (modeling state checkpoint rollback).
    """
    current_result = detect_deadlock(processes, resources, requests, allocations)
    if not current_result["deadlock"]:
        return []

    unit_allocs = _normalize_items(allocations)
    unit_reqs = _normalize_items(requests)
    deadlocked_set = set(current_result["deadlocked_processes"])

    # Group allocations held by deadlocked processes (or any holder of contested resources)
    holder_pairs = []
    seen_pairs = set()
    for alloc in unit_allocs:
        pair = (alloc["process"], alloc["resource"])
        if pair not in seen_pairs and alloc["process"] in deadlocked_set:
            seen_pairs.add(pair)
            held_count = sum(
                1 for a in unit_allocs
                if a["process"] == alloc["process"] and a["resource"] == alloc["resource"]
            )
            holder_pairs.append({
                "process": alloc["process"],
                "resource": alloc["resource"],
                "max_preempt": held_count
            })

    options = []

    # First check single-process resource preemptions (1..k instances of one resource, or all held by 1 victim)
    for candidate in holder_pairs:
        victim = candidate["process"]
        res_name = candidate["resource"]

        for preempt_count in range(1, candidate["max_preempt"] + 1):
            removed = 0
            next_allocs = []
            for a in unit_allocs:
                if a["process"] == victim and a["resource"] == res_name and removed < preempt_count:
                    removed += 1
                else:
                    next_allocs.append(dict(a))

            next_reqs = [dict(r) for r in unit_reqs]
            for _ in range(preempt_count):
                next_reqs.append({"process": victim, "resource": res_name})

            sim_result = detect_deadlock(processes, resources, next_reqs, next_allocs)

            # Verify no deadlock AND rolled-back victim's requests are satisfiable by final_work
            req_totals = {}
            for r in next_reqs:
                if r["process"] == victim:
                    req_totals[r["resource"]] = req_totals.get(r["resource"], 0) + 1

            victim_can_complete = all(
                req_totals.get(r["name"], 0) <= sim_result["final_work"].get(r["name"], 0)
                for r in resources
            )

            if not sim_result["deadlock"] and victim_can_complete:
                options.append({
                    "type": "preemption",
                    "victim_process": victim,
                    "resource": res_name,
                    "instances": preempt_count,
                    "preemptions": [
                        {"process": victim, "resource": res_name, "instances": preempt_count}
                    ],
                    "explanation": (
                        f"Preempt {preempt_count} instance(s) of {res_name} from {victim} and roll {victim} "
                        f"back to re-request {res_name}. This frees {res_name} so waiting processes can complete "
                        f"and subsequently return all resources needed by {victim}."
                    ),
                    "consequences": (
                        f"Requires {res_name} to be a preemptable/checkpointable resource (e.g., memory pages, "
                        f"CPU context, or transactional lock). {victim} loses partial progress on {res_name} "
                        f"and must re-acquire it, but avoids full process termination."
                    )
                })
                break

    # If single-resource preemption isn't enough (e.g. victim holds 2 resources needed by different waiters),
    # test full resource rollback of a single deadlocked process.
    if not options:
        for victim in current_result["deadlocked_processes"]:
            victim_allocs = [a for a in unit_allocs if a["process"] == victim]
            if len(victim_allocs) <= 1:
                continue

            next_allocs = [dict(a) for a in unit_allocs if a["process"] != victim]
            next_reqs = [dict(r) for r in unit_reqs] + [dict(a) for a in victim_allocs]

            sim_result = detect_deadlock(processes, resources, next_reqs, next_allocs)
            req_totals = {}
            for r in next_reqs:
                if r["process"] == victim:
                    req_totals[r["resource"]] = req_totals.get(r["resource"], 0) + 1

            victim_can_complete = all(
                req_totals.get(r["name"], 0) <= sim_result["final_work"].get(r["name"], 0)
                for r in resources
            )

            if not sim_result["deadlock"] and victim_can_complete:
                grouped = {}
                for a in victim_allocs:
                    grouped[a["resource"]] = grouped.get(a["resource"], 0) + 1
                preempt_list = [
                    {"process": victim, "resource": r_name, "instances": cnt}
                    for r_name, cnt in grouped.items()
                ]
                res_desc = ", ".join(f"{cnt}× {r_name}" for r_name, cnt in grouped.items())
                options.append({
                    "type": "preemption",
                    "victim_process": victim,
                    "resource": ", ".join(grouped.keys()),
                    "instances": len(victim_allocs),
                    "preemptions": preempt_list,
                    "explanation": (
                        f"Rollback {victim} and preempt all held resources ({res_desc}), converting them "
                        f"into pending requests so blocked peers finish first."
                    ),
                    "consequences": (
                        f"{victim} is rolled back to a safe checkpoint prior to resource acquisition. "
                        f"Repeated selection of {victim} could cause starvation without aging counters."
                    )
                })

    return options


def find_recovery_options(processes, resources, requests, allocations):
    """
    Find the smallest number of processes that must be terminated
    to resolve the current deadlock, plus valid resource preemption options.

    This function only simulates recovery.
    It never modifies the original simulation data.
    """

    current_result = detect_deadlock(
        processes,
        resources,
        requests,
        allocations
    )

    if not current_result["deadlock"]:
        return {
            "possible": False,
            "minimum_processes_to_terminate": 0,
            "options": [],
            "preemption_options": [],
            "message": "No recovery is needed because no deadlock exists."
        }

    process_names = [p["name"] for p in processes]
    preemption_options = find_preemption_options(
        processes, resources, requests, allocations
    )

    # Try terminating one process, then two, then three, etc.
    for count in range(1, len(process_names) + 1):

        successful_options = []

        for group in combinations(process_names, count):

            terminated = set(group)

            # Create temporary simulation data.
            remaining_processes = [
                p for p in processes
                if p["name"] not in terminated
            ]

            remaining_requests = [
                r for r in requests
                if r["process"] not in terminated
            ]

            remaining_allocations = [
                a for a in allocations
                if a["process"] not in terminated
            ]

            # Run the original detection algorithm again.
            result = detect_deadlock(
                remaining_processes,
                resources,
                remaining_requests,
                remaining_allocations
            )

            if not result["deadlock"]:

                released = _aggregate_by_resource(allocations, terminated)
                discarded_requests = _aggregate_by_resource(requests, terminated)

                successful_options.append({
                    "type": "termination",
                    "processes": list(group),
                    "released_resources": released,
                    "discarded_requests": discarded_requests,
                    "remaining_processes": [
                        p["name"] for p in remaining_processes
                    ],
                    "completion_order": result.get("completed_processes", []),
                    "impact_score": sum(released.values()) + len(group) * 2,
                    "explanation": (
                        "Terminating " + ", ".join(group) +
                        " releases its allocated resources and allows "
                        "all remaining processes to finish."
                    ),
                    "consequences": (
                        f"Aborts {', '.join(group)} immediately. All uncommitted computation in "
                        f"{', '.join(group)} is discarded and the process(es) must be restarted later; "
                        f"reclaimed resources ({', '.join(f'{v}× {k}' for k, v in released.items()) or 'none'}) "
                        f"are returned cleanly to the OS pool."
                    )
                })

        # Stop at the first successful termination count.
        if successful_options:
            successful_options.sort(key=lambda opt: opt["impact_score"])
            return {
                "possible": True,
                "minimum_processes_to_terminate": count,
                "options": successful_options,
                "preemption_options": preemption_options,
                "message": (
                    f"The deadlock can be resolved by terminating "
                    f"{count} process(es)"
                    + (f" or via {len(preemption_options)} resource preemption strategy(ies)." if preemption_options else ".")
                )
            }

    return {
        "possible": bool(preemption_options),
        "minimum_processes_to_terminate": None,
        "options": [],
        "preemption_options": preemption_options,
        "message": "No termination recovery option was found."
    }


def simulate_recovery_action(processes, resources, requests, allocations, action_type, payload):
    """
    Simulate a specific recovery action ('terminate' or 'preempt') and return
    full before-and-after state payloads, detection analyses, and consequence notes
    without mutating caller inputs.
    """
    before_procs = deepcopy(processes)
    before_res = deepcopy(resources)
    before_reqs = _normalize_items(requests)
    before_allocs = _normalize_items(allocations)

    before_analysis = detect_deadlock(before_procs, before_res, before_reqs, before_allocs)

    process_names = {p["name"] for p in before_procs}
    resource_names = {r["name"] for r in before_res}

    after_procs = deepcopy(before_procs)
    after_res = deepcopy(before_res)
    after_reqs = deepcopy(before_reqs)
    after_allocs = deepcopy(before_allocs)

    if action_type == "terminate":
        targets = payload.get("processes", [])
        if not targets or not isinstance(targets, list):
            raise ValueError("Specify at least one process to terminate.")
        unknown = [p for p in targets if p not in process_names]
        if unknown:
            raise ValueError(f"Unknown process(es): {', '.join(unknown)}")

        target_set = set(targets)
        released = _aggregate_by_resource(after_allocs, target_set)
        after_procs = [p for p in after_procs if p["name"] not in target_set]
        after_reqs = [r for r in after_reqs if r["process"] not in target_set]
        after_allocs = [a for a in after_allocs if a["process"] not in target_set]

        action_summary = f"Terminate process(es): {', '.join(targets)}"
        consequences = (
            f"Process(es) {', '.join(targets)} are aborted and removed from the active process table. "
            f"Held instances ({', '.join(f'{c}× {r}' for r, c in released.items()) or 'none'}) return to Available."
        )

    elif action_type == "preempt":
        preemptions = payload.get("preemptions", [])
        if not preemptions or not isinstance(preemptions, list):
            raise ValueError("Specify at least one preemption item.")

        released = {}
        desc_parts = []

        for item in preemptions:
            proc = item.get("process")
            res = item.get("resource")
            cnt = int(item.get("instances", 1))
            if proc not in process_names or res not in resource_names:
                raise ValueError("Preemption refers to an unknown process or resource.")
            if cnt < 1:
                raise ValueError("Preemption instance count must be at least 1.")

            currently_held = sum(
                1 for a in after_allocs if a["process"] == proc and a["resource"] == res
            )
            if cnt > currently_held:
                raise ValueError(
                    f"Cannot preempt {cnt} instance(s) of {res} from {proc}; it only holds {currently_held}."
                )

            removed = 0
            updated_allocs = []
            for a in after_allocs:
                if a["process"] == proc and a["resource"] == res and removed < cnt:
                    removed += 1
                else:
                    updated_allocs.append(a)
            after_allocs = updated_allocs

            # Roll back: preempted process still requires the resource to finish its job
            if payload.get("rollback_to_request", True):
                for _ in range(cnt):
                    after_reqs.append({"process": proc, "resource": res})

            released[res] = released.get(res, 0) + cnt
            desc_parts.append(f"{cnt}× {res} from {proc}")

        action_summary = f"Preempt {', '.join(desc_parts)}"
        consequences = (
            f"Preempted {', '.join(desc_parts)} and converted into pending re-acquisition request(s). "
            f"Resource conservation holds strictly; victim process(es) retain existence and resume once resources free up."
        )
    else:
        raise ValueError("Invalid recovery action_type. Expected 'terminate' or 'preempt'.")

    # Update available counts on after_res for convenience in frontend state replacement
    alloc_counts_after = {}
    for a in after_allocs:
        alloc_counts_after[a["resource"]] = alloc_counts_after.get(a["resource"], 0) + 1

    for r in after_res:
        total = int(r.get("total", r.get("instances", 1)))
        r["total"] = total
        r["available"] = total - alloc_counts_after.get(r["name"], 0)

    after_analysis = detect_deadlock(after_procs, after_res, after_reqs, after_allocs)

    return {
        "action_type": action_type,
        "action_summary": action_summary,
        "released_resources": released,
        "consequences": consequences,
        "resolved": not after_analysis["deadlock"],
        "before": {
            "processes": before_procs,
            "resources": before_res,
            "requests": before_reqs,
            "allocations": before_allocs,
            "analysis": before_analysis
        },
        "after": {
            "processes": after_procs,
            "resources": after_res,
            "requests": after_reqs,
            "allocations": after_allocs,
            "analysis": after_analysis
        }
    }
