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


if __name__ == "__main__":
    unittest.main()
