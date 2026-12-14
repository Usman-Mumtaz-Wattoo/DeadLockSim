import os

from flask import Flask, render_template, jsonify, request, send_from_directory

from engine.detection import detect_deadlock
from engine.recovery import find_recovery_options
from routes.simulation import simulation_bp


app = Flask(
    __name__,
    static_folder="public/static",
    static_url_path="/static"
)
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

app.register_blueprint(simulation_bp)


@app.after_request
def add_no_cache_headers(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/favicon.ico")
def favicon():
    return send_from_directory(
        app.static_folder,
        "favicon.ico",
        mimetype="image/vnd.microsoft.icon"
    )


@app.route("/api/health")
def health():
    return jsonify({
        "status": "online",
        "application": "DeadlockLab",
        "version": "2.0.0",
        "edition": "Enterprise OS Simulation & Analysis Suite"
    })


@app.route("/api/detect", methods=["POST"])
def detect():
    try:
        data = request.get_json(silent=True)

        if not isinstance(data, dict):
            return jsonify({"error": "Invalid request data."}), 400

        processes = data.get("processes", [])
        resources = data.get("resources", [])
        requests_list = data.get("requests", [])
        allocations = data.get("allocations", [])

        if not all(isinstance(value, list) for value in [
            processes, resources, requests_list, allocations
        ]):
            return jsonify({"error": "Simulation data must contain lists."}), 400

        result = detect_deadlock(
            processes,
            resources,
            requests_list,
            allocations
        )

        if result["deadlock"]:
            result["recovery"] = find_recovery_options(
                processes,
                resources,
                requests_list,
                allocations
            )
        else:
            result["recovery"] = {
                "possible": False,
                "minimum_processes_to_terminate": 0,
                "options": [],
                "preemption_options": [],
                "message": "No recovery is needed because no deadlock exists."
            }

        return jsonify(result)

    except (ValueError, KeyError, TypeError) as error:
        return jsonify({"error": str(error)}), 400

    except Exception:
        app.logger.exception("Deadlock detection failed.")
        return jsonify({"error": "An internal detection error occurred."}), 500


if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    app.run(host=host, port=port, debug=os.environ.get("FLASK_DEBUG", "").lower() in {"1", "true", "yes"})
