"""
Unit tests for TrellisClient configuration and initialization.
"""

import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from trellis import TrellisClient


class TestTrellisClient(unittest.TestCase):
    def test_client_initialization(self):
        client = TrellisClient("127.0.0.1", 9090)
        self.assertEqual(client.host, "127.0.0.1")
        self.assertEqual(client.port, 9090)
        self.assertEqual(client.base_url, "http://127.0.0.1:9090")

    def test_get_health_accepts_ipv6_literal_with_or_without_brackets(self):
        for host in ("::1", "[::1]", "2001:db8::10", "[2001:db8::10]"):
            with self.subTest(host=host), patch("urllib.request.urlopen") as open_url:
                response = open_url.return_value.__enter__.return_value
                response.read.return_value = b'{"status":"ok"}'
                client = TrellisClient(host, 9090)
                self.assertEqual(client.get_health(), {"status": "ok"})
                self.assertEqual(client.host, host)
                req = open_url.call_args.args[0]
                url = urlsplit(req.full_url)
                self.assertEqual(url.hostname, host.strip("[]"))
                self.assertEqual(url.port, 9090)
                self.assertEqual(url.path, "/health")


    def test_all_http_methods_use_the_client_timeout(self):
        with patch("urllib.request.urlopen") as open_url:
            response = open_url.return_value.__enter__.return_value
            client = TrellisClient(timeout=0.25)
            for call, result in ((client.get_health, b'{}'),
                                 (client.get_sessions, b'[]'),
                                 (lambda: client.eval("=1"), b'{"result":1}')):
                response.read.return_value = result
                call()
                self.assertEqual(open_url.call_args.kwargs.get("timeout"), 0.25)

    def test_requires_a_positive_finite_timeout_and_has_a_bounded_default(self):
        for timeout in (0, -1, float("nan"), float("inf")):
            with self.subTest(timeout=timeout), self.assertRaisesRegex(ValueError, "finite and positive"):
                TrellisClient(timeout=timeout)
        with patch("urllib.request.urlopen") as open_url:
            open_url.return_value.__enter__.return_value.read.return_value = b'{}'
            TrellisClient().get_health()
            self.assertEqual(open_url.call_args.kwargs.get("timeout"), 10.0)

    def test_evaluation_requires_result_field_but_accepts_json_null(self):
        client = TrellisClient()
        for payload in (b'{}', b'[]', b'{"status":"ok"}'):
            with self.subTest(payload=payload), patch("urllib.request.urlopen") as open_url:
                response = open_url.return_value.__enter__.return_value
                response.read.return_value = payload
                with self.assertRaisesRegex(RuntimeError, "missing a result field"):
                    client.eval("=A1")
        with patch("urllib.request.urlopen") as open_url:
            response = open_url.return_value.__enter__.return_value
            response.read.return_value = b'{"result":null}'
            self.assertIsNone(client.eval("=A1"))
            response.read.return_value = b'{"error":"sheet not found"}'
            with self.assertRaisesRegex(RuntimeError, "sheet not found"):
                client.eval("=A1")


if __name__ == "__main__":
    unittest.main()
