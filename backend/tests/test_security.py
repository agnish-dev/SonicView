import asyncio
import base64
import os
import stat
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import main
import security
from fastapi import HTTPException
from fastapi.testclient import TestClient


class BackendSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(main.app)

    def test_healthz_and_security_headers(self):
        resp = self.client.get("/healthz")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"status": "ok"})
        self.assertEqual(resp.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(resp.headers.get("x-frame-options"), "DENY")
        self.assertEqual(resp.headers.get("referrer-policy"), "no-referrer")
        self.assertTrue(bool(resp.headers.get("x-request-id")))

    def test_cors_allowlist_blocks_untrusted_origin(self):
        ok = self.client.get("/healthz", headers={"Origin": "https://sonic-view-gray.vercel.app"})
        self.assertEqual(ok.headers.get("access-control-allow-origin"), "https://sonic-view-gray.vercel.app")
        bad = self.client.get("/healthz", headers={"Origin": "https://evil.example"})
        self.assertIsNone(bad.headers.get("access-control-allow-origin"))

    def test_query_length_validation(self):
        long_q = "a" * 121
        resp = self.client.get(f"/api/search?q={long_q}")
        self.assertEqual(resp.status_code, 400)
        resp2 = self.client.get(f"/api/suggest?q={'b' * 101}")
        self.assertEqual(resp2.status_code, 400)

    def test_ssrf_guard_blocks_dangerous_urls(self):
        blocked = [
            "http://rr1.googlevideo.com/videoplayback",
            "https://127.0.0.1/secret",
            "https://10.0.0.1/internal",
            "https://169.254.169.254/latest/meta-data/",
            "https://evil.example/audio.mp3",
            "https://googlevideo.com.evil.example/audio.mp3",
            "file:///etc/passwd",
        ]
        for url in blocked:
            with self.subTest(url=url):
                with self.assertRaises(HTTPException) as ctx:
                    asyncio.run(main._validate_proxy_url(url))
                self.assertIn(ctx.exception.status_code, (400, 403))

    def test_rate_limiter_enforces_limit(self):
        limiter = security.SlidingWindowRateLimiter(max_clients=10)
        self.assertEqual(limiter.allow("ip:1", 2, 60.0), (True, 0))
        self.assertEqual(limiter.allow("ip:1", 2, 60.0), (True, 0))
        allowed, retry_after = limiter.allow("ip:1", 2, 60.0)
        self.assertFalse(allowed)
        self.assertGreaterEqual(retry_after, 1)

    def test_safe_internal_error_masks_exception_details(self):
        secret_msg = "SUPER_SECRET_DB_PASSWORD_123"
        with self.assertRaises(HTTPException) as ctx:
            security.raise_safe_internal_error("unit_test", RuntimeError(secret_msg), request_id="abc123")
        self.assertEqual(ctx.exception.status_code, 500)
        self.assertNotIn(secret_msg, str(ctx.exception.detail))
        self.assertIn("abc123", str(ctx.exception.detail))

    def test_cookies_tempfile_created_outside_cwd(self):
        b64 = base64.b64encode(b"# Netscape HTTP Cookie File\n").decode("ascii")
        path = security.load_cookies_tempfile(b64)
        self.assertIsNotNone(path)
        try:
            self.assertTrue(os.path.exists(path))
            self.assertNotEqual(os.path.dirname(os.path.abspath(path)), os.path.abspath(os.getcwd()))
            if os.name != "nt":
                mode = stat.S_IMODE(os.stat(path).st_mode)
                self.assertEqual(mode, 0o600)
        finally:
            security.cleanup_tempfile(path)
            self.assertFalse(os.path.exists(path))

    def test_xff_spoof_cannot_bypass_client_ip_resolution(self):
        class _Client:
            host = "198.51.100.7"
        class _Req:
            def __init__(self, xff):
                self.headers = {"x-forwarded-for": xff}
                self.client = _Client()

        prev = os.environ.get("TRUST_PROXY_HOPS")
        try:
            os.environ["TRUST_PROXY_HOPS"] = "0"
            self.assertEqual(security.client_ip_from_request(_Req("1.2.3.4")), "198.51.100.7")
            self.assertEqual(security.client_ip_from_request(_Req("9.9.9.9")), "198.51.100.7")

            os.environ["TRUST_PROXY_HOPS"] = "1"
            self.assertEqual(security.client_ip_from_request(_Req("1.2.3.4, 203.0.113.5")), "203.0.113.5")
            self.assertEqual(security.client_ip_from_request(_Req("9.9.9.9, 203.0.113.5")), "203.0.113.5")
        finally:
            if prev is None:
                os.environ.pop("TRUST_PROXY_HOPS", None)
            else:
                os.environ["TRUST_PROXY_HOPS"] = prev

    def test_endpoint_bounds_and_request_id_sanitization(self):
        self.assertEqual(self.client.get("/api/playlist?id=PL123&limit=999999").status_code, 400)
        self.assertEqual(self.client.get("/api/playlist?id=PL123&limit=0").status_code, 400)
        self.assertEqual(self.client.get("/api/stream?video_id=bad;drop").status_code, 400)
        self.assertEqual(self.client.get("/api/stream?video_id=dQw4w9WgXcQ&quality=ultra").status_code, 400)
        self.assertEqual(self.client.get(f"/api/regional-top?language={'x' * 50}").status_code, 400)

        self.assertEqual(security.sanitize_request_id("req-123.ok_1"), "req-123.ok_1")
        bad_id = security.sanitize_request_id("bad\nid\r\ninject")
        self.assertNotIn("\n", bad_id)
        self.assertNotIn("\r", bad_id)

    def test_no_raw_print_calls_remain_in_backend_main(self):
        main_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "main.py"))
        with open(main_path, encoding="utf-8") as fh:
            hits = [i + 1 for i, line in enumerate(fh) if "print(" in line]
        self.assertEqual(hits, [])


if __name__ == "__main__":
    unittest.main()
