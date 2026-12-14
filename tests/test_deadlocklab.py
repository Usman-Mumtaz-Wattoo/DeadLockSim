"""
Comprehensive Unit, API & DOM Integrity Test Suite for DeadlockLab.

Covers:
1. Multi-instance Deadlock Detection Engine & Work/Finish iterations.
2. Multi-instance RAG cycle without deadlock theorem verification.
3. Recovery Engine (Minimum-victim termination, valid resource preemption, conservation invariants).
4. Curated Deadlock Detection Scenario Library validation.
5. Flask REST API endpoints & input validation error handling.
6. Frontend DOM ID bindings, 12-module architecture, sidebar toggle relocation, and zero-gold theme verification.
"""

import re
import unittest
from html.parser import HTMLParser

from app import app
from engine.detection import detect_deadlock
from engine.recovery import (
    find_recovery_options,
    find_preemption_options,
    simulate_recovery_action,
)
from engine.scenarios import list_scenarios


class TestDeadlockDetectionEngine(unittest.TestCase):
    def test_empty_system_has_no_deadlock(self):
        result = detect_deadlock([], [], [], [])
        self.assertFalse(result["deadlock"])
        self.assertEqual(result["status"], "NO DEADLOCK")
        self.assertEqual(result["deadlocked_processes"], [])

    def test_two_process_classic_deadlock(self):
        processes = [{"name": "P1"}, {"name": "P2"}]
        resources = [{"name": "R1", "total": 1}, {"name": "R2", "total": 1}]
        allocations = [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
        ]
        requests = [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R1"},
        ]

        res = detect_deadlock(processes, resources, requests, allocations)
        self.assertTrue(res["deadlock"])
        self.assertEqual(res["status"], "DEADLOCK DETECTED")
        self.assertEqual(set(res["deadlocked_processes"]), {"P1", "P2"})
        self.assertEqual(res["available"], {"R1": 0, "R2": 0})
        self.assertTrue(res["coffman_conditions"]["circular_wait"]["active"])
        self.assertGreaterEqual(len(res["iterations"]), 3)

    def test_sequential_dependency_chain_completes(self):
        processes = [{"name": "P1"}, {"name": "P2"}, {"name": "P3"}]
        resources = [
            {"name": "R1", "total": 1},
            {"name": "R2", "total": 1},
            {"name": "R3", "total": 1},
        ]
        allocations = [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
            {"process": "P3", "resource": "R3"},
        ]
        requests = [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R3"},
        ]

        res = detect_deadlock(processes, resources, requests, allocations)
        self.assertFalse(res["deadlock"])
        self.assertEqual(res["final_work"], {"R1": 1, "R2": 1, "R3": 1})
        self.assertEqual(set(res["completed_processes"]), {"P1", "P2", "P3"})

    def test_multi_instance_cycle_without_deadlock(self):
        """Cycle P1 -> R1 -> P2 -> R2 -> P1 exists, yet P3 & P4 release instances to resolve it."""
        processes = [{"name": "P1"}, {"name": "P2"}, {"name": "P3"}, {"name": "P4"}]
        resources = [{"name": "R1", "total": 2}, {"name": "R2", "total": 2}]
        allocations = [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R1"},
            {"process": "P3", "resource": "R1"},
            {"process": "P4", "resource": "R2"},
        ]
        requests = [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
        ]

        res = detect_deadlock(processes, resources, requests, allocations)
        self.assertTrue(res["coffman_conditions"]["circular_wait"]["active"])
        self.assertFalse(res["deadlock"])
        self.assertEqual(res["deadlocked_processes"], [])

    def test_multi_instance_shortage_deadlock(self):
        processes = [{"name": "P1"}, {"name": "P2"}]
        resources = [{"name": "Mem", "total": 3}]
        allocations = [
            {"process": "P1", "resource": "Mem", "instances": 2},
            {"process": "P2", "resource": "Mem", "instances": 1},
        ]
        requests = [
            {"process": "P1", "resource": "Mem", "instances": 1},
            {"process": "P2", "resource": "Mem", "instances": 2},
        ]

        res = detect_deadlock(processes, resources, requests, allocations)
        self.assertTrue(res["deadlock"])
        self.assertEqual(set(res["deadlocked_processes"]), {"P1", "P2"})

    def test_over_allocation_raises_value_error(self):
        with self.assertRaises(ValueError):
            detect_deadlock(
                [{"name": "P1"}, {"name": "P2"}],
                [{"name": "R1", "total": 1}],
                [],
                [
                    {"process": "P1", "resource": "R1"},
                    {"process": "P2", "resource": "R1"},
                ],
            )


class TestRecoveryEngine(unittest.TestCase):
    def setUp(self):
        self.processes = [{"name": "P1"}, {"name": "P2"}, {"name": "P3"}]
        self.resources = [
            {"name": "R1", "total": 1},
            {"name": "R2", "total": 1},
            {"name": "R3", "total": 1},
        ]
        self.allocations = [
            {"process": "P1", "resource": "R1"},
            {"process": "P2", "resource": "R2"},
            {"process": "P3", "resource": "R3"},
        ]
        self.requests = [
            {"process": "P1", "resource": "R2"},
            {"process": "P2", "resource": "R3"},
            {"process": "P3", "resource": "R1"},
        ]

    def test_minimum_termination_recovery(self):
        rec = find_recovery_options(
            self.processes, self.resources, self.requests, self.allocations
        )
        self.assertTrue(rec["possible"])
        self.assertEqual(rec["minimum_processes_to_terminate"], 1)
        self.assertEqual(len(rec["options"]), 3)

    def test_preemption_recovery_preserves_conservation(self):
        preempt_opts = find_preemption_options(
            self.processes, self.resources, self.requests, self.allocations
        )
        self.assertGreaterEqual(len(preempt_opts), 1)

        sim = simulate_recovery_action(
            self.processes,
            self.resources,
            self.requests,
            self.allocations,
            "preempt",
            {"preemptions": preempt_opts[0]["preemptions"], "rollback_to_request": True},
        )
        self.assertTrue(sim["resolved"])
        self.assertFalse(sim["after"]["analysis"]["deadlock"])
        self.assertEqual(len(sim["after"]["processes"]), 3)

        for res_obj in sim["after"]["resources"]:
            allocated_cnt = sum(
                1 for a in sim["after"]["allocations"] if a["resource"] == res_obj["name"]
            )
            self.assertEqual(res_obj["available"] + allocated_cnt, res_obj["total"])


class TestFlaskAPIRoutes(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_index_and_health_endpoints(self):
        home = self.client.get("/")
        self.assertEqual(home.status_code, 200)
        self.assertIn(b"DeadlockLab", home.data)
        self.assertIn(b"favicon.svg", home.data)

        with self.client.get("/favicon.ico") as fav_ico:
            self.assertEqual(fav_ico.status_code, 200)
            self.assertGreater(len(fav_ico.data), 50)

        with self.client.get("/static/favicon.svg") as fav_svg:
            self.assertEqual(fav_svg.status_code, 200)
            self.assertIn(b"<svg", fav_svg.data)

        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.get_json()["status"], "online")

    def test_detect_api_deadlock_and_validation(self):
        payload = {
            "processes": [{"name": "P1"}, {"name": "P2"}],
            "resources": [{"name": "R1", "total": 1}, {"name": "R2", "total": 1}],
            "allocations": [
                {"process": "P1", "resource": "R1"},
                {"process": "P2", "resource": "R2"},
            ],
            "requests": [
                {"process": "P1", "resource": "R2"},
                {"process": "P2", "resource": "R1"},
            ],
        }
        resp = self.client.post("/api/detect", json=payload)
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["deadlock"])
        self.assertTrue(data["recovery"]["possible"])

        bad = self.client.post("/api/detect", json={"processes": "not-a-list"})
        self.assertEqual(bad.status_code, 400)

    def test_scenarios_recovery_and_reports_endpoints(self):
        sc_resp = self.client.get("/api/scenarios")
        self.assertEqual(sc_resp.status_code, 200)
        scenarios = sc_resp.get_json()["scenarios"]
        self.assertGreaterEqual(len(scenarios), 7)

        single = self.client.get("/api/scenarios/simple-deadlock")
        self.assertEqual(single.status_code, 200)

        missing = self.client.get("/api/scenarios/does-not-exist")
        self.assertEqual(missing.status_code, 404)

        ring = next(s for s in scenarios if s["id"] == "circular-wait-ring")
        an_resp = self.client.post("/api/recovery/analyze", json=ring)
        self.assertEqual(an_resp.status_code, 200)
        self.assertTrue(an_resp.get_json()["detection"]["deadlock"])

        sim_resp = self.client.post(
            "/api/recovery/simulate",
            json={
                "processes": ring["processes"],
                "resources": ring["resources"],
                "allocations": ring["allocations"],
                "requests": ring["requests"],
                "action_type": "terminate",
                "payload": {"processes": ["P1"]},
            },
        )
        self.assertEqual(sim_resp.status_code, 200)
        self.assertTrue(sim_resp.get_json()["resolved"])

        rep_resp = self.client.post(
            "/api/reports/compile",
            json={
                "processes": ring["processes"],
                "resources": ring["resources"],
                "allocations": ring["allocations"],
                "requests": ring["requests"],
            },
        )
        self.assertEqual(rep_resp.status_code, 200)
        self.assertEqual(rep_resp.get_json()["metrics"]["process_count"], 4)

    def test_process_and_resource_crud_endpoints(self):
        p_resp = self.client.post("/api/processes", json={"name": "Worker_Test_1"})
        self.assertIn(p_resp.status_code, (200, 201))
        list_p = self.client.get("/api/processes")
        self.assertEqual(list_p.status_code, 200)
        self.assertTrue(any(p["name"] == "Worker_Test_1" for p in list_p.get_json()))

        del_p = self.client.delete("/api/processes/Worker_Test_1")
        self.assertEqual(del_p.status_code, 200)

        r_resp = self.client.post("/api/resources", json={"name": "Lock_Test_1", "instances": 3})
        self.assertIn(r_resp.status_code, (200, 201))
        list_r = self.client.get("/api/resources")
        self.assertEqual(list_r.status_code, 200)
        self.assertTrue(any(r["name"] == "Lock_Test_1" for r in list_r.get_json()))

    def test_all_curated_scenarios_are_valid(self):
        scenarios = list_scenarios()
        self.assertGreaterEqual(len(scenarios), 8)
        for sc in scenarios:
            det = detect_deadlock(
                sc["processes"], sc["resources"], sc["requests"], sc["allocations"]
            )
            self.assertIn("deadlock", det)
            self.assertIn("iterations", det)

        mesh = next((s for s in scenarios if s["id"] == "enterprise-19p-10r-safe-mesh"), None)
        self.assertIsNotNone(mesh)
        self.assertEqual(len(mesh["processes"]), 19)
        self.assertEqual(len(mesh["resources"]), 10)
        self.assertTrue(all(r["total"] > 1 for r in mesh["resources"]))
        mesh_det = detect_deadlock(
            mesh["processes"], mesh["resources"], mesh["requests"], mesh["allocations"]
        )
        self.assertFalse(mesh_det["deadlock"])
        self.assertEqual(mesh_det["status"], "NO DEADLOCK")
        self.assertEqual(len(mesh_det["completed_processes"]), 19)
        self.assertGreater(len(mesh_det["cycles"]), 0)


class TestFrontendDOMAndThemeIntegrity(unittest.TestCase):
    """Verify 12 modules, no Banker's page, relocated menu toggle, DOM IDs, and Sapphire Cyan theme."""

    def setUp(self):
        self.client = app.test_client()

    def test_static_assets_served_and_free_of_gold_hex(self):
        for asset in [
            "/static/css/style.css",
            "/static/js/state.js",
            "/static/js/rag.js",
            "/static/js/learning_data.js",
            "/static/js/app.js",
        ]:
            with self.client.get(asset) as resp:
                self.assertEqual(resp.status_code, 200, f"Asset {asset} failed")
                text = resp.data.decode("utf-8")
                self.assertNotIn("#C5A46D", text.upper(), f"Gold color found in {asset}")
                self.assertNotIn("#D1B37E", text.upper(), f"Gold hover color found in {asset}")

    def test_modules_sidebar_toggle_and_dom_ids(self):
        class LayoutParser(HTMLParser):
            def __init__(self):
                super().__init__()
                self.ids = set()
                self.modules = set()
                self.in_sidebar_header = False
                self.sidebar_header_depth = 0
                self.toggle_in_sidebar_header = False

            def handle_starttag(self, tag, attrs):
                attr_dict = dict(attrs)
                el_id = attr_dict.get("id", "")
                cls_list = attr_dict.get("class", "").split()
                if el_id:
                    self.ids.add(el_id)
                if tag == "div" and "sidebar-header" in cls_list:
                    self.in_sidebar_header = True
                    self.sidebar_header_depth = 1
                elif self.in_sidebar_header:
                    self.sidebar_header_depth += 1

                if self.in_sidebar_header and el_id == "sidebar-toggle-btn":
                    self.toggle_in_sidebar_header = True

                if (
                    tag == "section"
                    and "module-view" in cls_list
                    and "data-module" in attr_dict
                ):
                    self.modules.add(attr_dict["data-module"])

            def handle_endtag(self, tag):
                if self.in_sidebar_header:
                    self.sidebar_header_depth -= 1
                    if self.sidebar_header_depth <= 0:
                        self.in_sidebar_header = False

        html = self.client.get("/").data.decode("utf-8")
        parser = LayoutParser()
        parser.feed(html)

        expected_modules = {
            "overview",
            "rag",
            "processes",
            "resources",
            "studio",
            "analysis",
            "recovery",
            "events",
            "scenarios",
            "learning",
            "reports",
            "settings",
        }
        self.assertEqual(parser.modules, expected_modules)
        self.assertNotIn("banker", parser.modules)
        self.assertNotIn("view-banker", parser.ids)

        # Verify cross button & old topbar menu button are gone, and 3-lines toggle is in sidebar-header
        self.assertNotIn("sidebar-close-btn", parser.ids)
        self.assertNotIn("mobile-menu-btn", parser.ids)
        self.assertIn("sidebar-toggle-btn", parser.ids)
        self.assertTrue(parser.toggle_in_sidebar_header)

        # Verify Dark/Light theme switcher button and CSS light palette exist
        self.assertIn("theme-toggle-btn", parser.ids)
        self.assertIn("setting-color-theme", parser.ids)
        self.assertIn("rag-motion-svg", parser.ids)
        self.assertIn("studio-motion-svg", parser.ids)
        self.assertIn("rag-sim-play-btn", parser.ids)
        self.assertIn("rag-canvas-panel", parser.ids)
        self.assertIn("rag-fit-btn", parser.ids)
        self.assertIn("rag-fullscreen-btn", parser.ids)
        with self.client.get("/static/css/style.css") as css_resp:
            css_text = css_resp.data.decode("utf-8")
            self.assertIn('[data-theme="light"]', css_text)
            self.assertIn(".rag-motion-svg", css_text)
            self.assertIn(".rag-canvas-panel.is-fullscreen", css_text)
            self.assertIn(".matrix-table td.matrix-cell.is-nonzero", css_text)
            self.assertIn(".matrix-table td.matrix-cell.is-zero", css_text)

        js_combined = ""
        for path in [
            "public/static/js/state.js",
            "public/static/js/rag.js",
            "public/static/js/learning_data.js",
            "public/static/js/app.js",
        ]:
            with open(path, encoding="utf-8") as fh:
                js_combined += "\n" + fh.read()

        dynamic_ids = set(re.findall(r'id="([a-zA-Z0-9_-]+)"', js_combined))
        known_ids = parser.ids | dynamic_ids
        referenced_ids = set(
            re.findall(r'\$\("([a-zA-Z0-9_-]+)"\)', js_combined)
        ) | set(
            re.findall(r'getElementById\("([a-zA-Z0-9_-]+)"\)', js_combined)
        )
        missing = referenced_ids - known_ids
        self.assertEqual(missing, set(), f"JS references missing DOM IDs: {missing}")


if __name__ == "__main__":
    unittest.main()
