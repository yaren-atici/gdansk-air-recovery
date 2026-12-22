import http.client
import threading
from http.server import ThreadingHTTPServer

import pytest

import live

HERE = "127.0.0.1:8000"


@pytest.fixture(scope="module")
def ask():
    server = ThreadingHTTPServer(("127.0.0.1", 0), live.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def send(method, path, host=HERE, origin=None):
        c = http.client.HTTPConnection("127.0.0.1", server.server_port)
        c.request(method, path, headers={"Host": host, **({"Origin": origin} if origin else {})})
        return c.getresponse()

    yield send
    server.shutdown()


@pytest.mark.parametrize("origin", [None, "null", "http://evil.example", "http://127.0.0.1:9999"])
def test_other_websites_can_not_crash_spark(ask, origin):
    assert ask("POST", "/api/crash", origin=origin).status == 403
    assert ask("POST", "/api/start/latest/stream", origin=origin).status == 403
    assert not live.button.is_set()
    assert live.state == {"status": "idle"}


def test_wrong_host_is_refused(ask):
    assert ask("GET", "/api/state", host="evil.example").status == 403


def test_page_can_not_be_put_in_a_frame(ask):
    assert ask("GET", "/").getheader("Content-Security-Policy") == "frame-ancestors 'none'"


@pytest.mark.parametrize("path", ["/../src/live.py", "/%2e%2e/src/live.py", "/..%2f..%2fdocker-compose.yml"])
def test_files_outside_docs_are_not_served(ask, path):
    assert ask("GET", path).status == 404


def test_unknown_setup_is_refused(ask):
    assert ask("POST", "/api/start/latest/rm", origin=f"http://{HERE}").status == 404
