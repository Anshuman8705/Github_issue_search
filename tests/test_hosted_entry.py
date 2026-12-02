import os
import unittest
from unittest.mock import patch

from fastapi import Request

from app import index
from app.api.main import client_address


def request(**headers):
    return Request({"type": "http", "client": ("127.0.0.1", 4444),
                    "headers": [(key.replace("_", "-").encode(), value.encode())
                                for key, value in headers.items()]})


class HostedEntryTest(unittest.TestCase):
    @patch.object(index.psycopg, "connect")
    def test_refresh_requires_matching_secret_before_connecting(self, connect):
        with patch.dict(os.environ, {"CRON_SECRET": "test-only-secret"}):
            for headers in ({}, {"authorization": "Bearer wrong"}):
                self.assertEqual(index.scheduled_refresh(request(**headers)).status_code, 401)
        connect.assert_not_called()

    @patch.object(index.psycopg, "connect", side_effect=index.psycopg.OperationalError)
    def test_hosted_refresh_selects_neon_direct_connection(self, connect):
        headers = request(authorization="Bearer test-only-secret")
        with patch.dict(os.environ, {"CRON_SECRET": "test-only-secret", "VERCEL": "1",
                                    "DATABASE_URL": "pool", "POSTGRES_URL_NON_POOLING": "direct"},
                        clear=True):
            self.assertEqual(index.scheduled_refresh(headers).status_code, 503)
        connect.assert_called_once_with("direct", autocommit=True, connect_timeout=5)

    def test_client_uses_platform_address_only_on_vercel(self):
        scope = request(x_vercel_forwarded_for="203.0.113.10")
        with patch.dict(os.environ, {"VERCEL": "1"}):
            self.assertEqual(client_address(scope), "203.0.113.10")
            self.assertEqual(client_address(request(x_vercel_forwarded_for="invalid")), "127.0.0.1")
        with patch.dict(os.environ, {"VERCEL": "0"}):
            self.assertEqual(client_address(scope), "127.0.0.1")
