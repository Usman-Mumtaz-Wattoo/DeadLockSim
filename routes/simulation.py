"""
Simulation, Deadlock Recovery, Scenarios & Reporting API Routes.
Preserves original `/api/processes` and `/api/resources` contracts while
powering DeadlockLab's detection, recovery, scenario, and reporting features.
"""

from flask import Blueprint, request, jsonify

from engine.detection import detect_deadlock
from engine.recovery import find_recovery_options, simulate_recovery_action
from engine.scenarios import list_scenarios, get_scenario_by_id

simulation_bp = Blueprint("simulation", __name__)

processes = []
resources = []


@simulation_bp.route("/api/processes", methods=["GET"])
def get_processes():
    return jsonify(processes)


@simulation_bp.route("/api/processes", methods=["POST"])
def add_process():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()

    if not name:
        return jsonify({"error": "Process name is required"}), 400

    if any(p["name"].lower() == name.lower() for p in processes):
        return jsonify({"error": f"Process '{name}' already exists"}), 400

    pid = f"P{len(processes) + 1}"

    process = {
        "id": pid,
        "name": name
    }

    processes.append(process)
    return jsonify(process), 201


@simulation_bp.route("/api/processes/<name>", methods=["DELETE"])
def delete_process(name):
    idx = next(
        (i for i, p in enumerate(processes) if p["name"] == name),
        None
    )
    if idx is None:
        return jsonify({"error": f"Process '{name}' not found"}), 404
    removed = processes.pop(idx)
    return jsonify({"removed": removed})


@simulation_bp.route("/api/resources", methods=["GET"])
def get_resources():
    return jsonify(resources)


@simulation_bp.route("/api/resources", methods=["POST"])
def add_resource():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()

    try:
        instances = int(data.get("instances", data.get("total", 1)))
    except (ValueError, TypeError):
        return jsonify({"error": "Instances must be a whole number"}), 400

    if not name:
        return jsonify({"error": "Resource name is required"}), 400

    if instances < 1 or instances > 1000:
        return jsonify({"error": "Instances must be between 1 and 1000"}), 400

    if any(r["name"].lower() == name.lower() for r in resources):
        return jsonify({"error": f"Resource '{name}' already exists"}), 400

    rid = f"R{len(resources) + 1}"

    resource = {
        "id": rid,
        "name": name,
        "instances": instances,
        "total": instances
    }

    resources.append(resource)
    return jsonify(resource), 201


@simulation_bp.route("/api/scenarios", methods=["GET"])
def get_scenarios():
    return jsonify({
        "count": len(list_scenarios()),
        "scenarios": list_scenarios()
    })


@simulation_bp.route("/api/scenarios/<scenario_id>", methods=["GET"])
def get_single_scenario(scenario_id):
    scenario = get_scenario_by_id(scenario_id)
    if not scenario:
        return jsonify({"error": f"Scenario '{scenario_id}' not found."}), 404
    return jsonify(scenario)


@simulation_bp.route("/api/recovery/analyze", methods=["POST"])
def recovery_analyze():
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid request data."}), 400

        procs = data.get("processes", [])
        res = data.get("resources", [])
        reqs = data.get("requests", [])
        allocs = data.get("allocations", [])

        detection = detect_deadlock(procs, res, reqs, allocs)
        recovery = find_recovery_options(procs, res, reqs, allocs)

        return jsonify({
            "detection": detection,
            "recovery": recovery
        })

    except (ValueError, KeyError, TypeError) as err:
        return jsonify({"error": str(err)}), 400
    except Exception:
        return jsonify({"error": "Internal recovery analysis error."}), 500


@simulation_bp.route("/api/recovery/simulate", methods=["POST"])
def recovery_simulate():
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid request data."}), 400

        procs = data.get("processes", [])
        res = data.get("resources", [])
        reqs = data.get("requests", [])
        allocs = data.get("allocations", [])
        action_type = data.get("action_type", "")
        payload = data.get("payload", {})

        sim_result = simulate_recovery_action(
            procs, res, reqs, allocs, action_type, payload
        )
        return jsonify(sim_result)

    except (ValueError, KeyError, TypeError) as err:
        return jsonify({"error": str(err)}), 400
    except Exception:
        return jsonify({"error": "Internal recovery simulation error."}), 500


@simulation_bp.route("/api/reports/compile", methods=["POST"])
def compile_report():
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"error": "Invalid report request payload."}), 400

        procs = data.get("processes", [])
        res = data.get("resources", [])
        reqs = data.get("requests", [])
        allocs = data.get("allocations", [])

        detection = detect_deadlock(procs, res, reqs, allocs)
        recovery = find_recovery_options(procs, res, reqs, allocs) if detection["deadlock"] else {
            "possible": False,
            "minimum_processes_to_terminate": 0,
            "options": [],
            "preemption_options": [],
            "message": "No recovery is needed because no deadlock exists."
        }

        total_instances = sum(detection["total_resources"].values())
        available_instances = sum(detection["available"].values())
        allocated_instances = total_instances - available_instances
        requested_instances = sum(
            sum(row.values()) for row in detection["request_matrix"].values()
        )
        utilization_pct = round(
            (allocated_instances / total_instances) * 100, 1
        ) if total_instances > 0 else 0.0

        resource_telemetry = []
        for r_name in detection["resource_names"]:
            tot = detection["total_resources"][r_name]
            av = detection["available"][r_name]
            al = tot - av
            req_sum = sum(
                detection["request_matrix"][p][r_name]
                for p in detection["process_names"]
            )
            resource_telemetry.append({
                "name": r_name,
                "total": tot,
                "allocated": al,
                "available": av,
                "requested": req_sum,
                "utilization_pct": round((al / tot) * 100, 1) if tot > 0 else 0.0
            })

        process_telemetry = []
        deadlocked_set = set(detection["deadlocked_processes"])
        for p_name in detection["process_names"]:
            held = sum(detection["allocation_matrix"][p_name].values())
            req_cnt = sum(detection["request_matrix"][p_name].values())
            if p_name in deadlocked_set:
                state = "DEADLOCKED"
            elif req_cnt > 0:
                state = "WAITING"
            elif held > 0:
                state = "ACTIVE"
            else:
                state = "IDLE"
            process_telemetry.append({
                "name": p_name,
                "held_instances": held,
                "requested_instances": req_cnt,
                "state": state
            })

        return jsonify({
            "metrics": {
                "process_count": len(procs),
                "resource_types": len(res),
                "total_instances": total_instances,
                "allocated_instances": allocated_instances,
                "available_instances": available_instances,
                "requested_instances": requested_instances,
                "utilization_pct": utilization_pct,
                "system_state": (
                    "DEADLOCKED" if detection["deadlock"]
                    else ("IDLE" if len(procs) == 0 and len(res) == 0
                          else ("CONTENTION" if requested_instances > 0 else "NOMINAL"))
                )
            },
            "resource_telemetry": resource_telemetry,
            "process_telemetry": process_telemetry,
            "detection": detection,
            "recovery": recovery
        })

    except (ValueError, KeyError, TypeError) as err:
        return jsonify({"error": str(err)}), 400
    except Exception:
        return jsonify({"error": "Failed to compile system report."}), 500
