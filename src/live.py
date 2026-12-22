import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from experiment import CASES, DB, ROOT, Docker, load_window, run_one

PORT = 8000
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ORIGINS = {f"http://{h}" for h in HOSTS}
HOURS = load_window("2025-03-06 01:00", "2025-03-12 00:00")

state = {"status": "idle"}
button = threading.Event()
lock = threading.Lock()


def run(setup, crash):
    def on_tick(tick, gaps):
        state.setdefault("timeline", []).append(tick)
        state.update(gaps)
        state["status"] = "running"

    try:
        result = run_one(Docker(), DB, setup, crash, HOURS, on_tick=on_tick, button=button)
        state.update(result, status="done")
    except Exception as e:
        print("run failed:", e)
        state["status"] = "failed"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT / "docs"))

    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_HEAD(self):
        self.reply(405, {"error": "not allowed"})

    def do_GET(self):
        if self.headers.get("Host") not in HOSTS:
            return self.reply(403, {"error": "wrong host"})
        if self.path == "/api/state":
            return self.reply(200, state)
        super().do_GET()

    def do_POST(self):
        # other websites open in the same browser must not be able to press the buttons
        if self.headers.get("Host") not in HOSTS or self.headers.get("Origin") not in ORIGINS:
            return self.reply(403, {"error": "wrong origin"})
        if self.path == "/api/crash":
            button.set()
            return self.reply(200, {"ok": True})

        case = tuple(self.path.removeprefix("/api/start/").split("/"))
        if case not in CASES:
            return self.reply(404, {"error": "unknown setup"})
        with lock:
            if state["status"] in ("starting", "running"):
                return self.reply(409, {"error": "already running"})
            state.clear()
            state.update(status="starting", setup=case[0], crash=case[1])
            button.clear()
        threading.Thread(target=run, args=case, daemon=True).start()
        self.reply(200, {"ok": True})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"open http://127.0.0.1:{PORT}")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        Docker().stop()
