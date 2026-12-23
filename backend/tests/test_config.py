import os
import unittest
from unittest.mock import patch

from app.core.config import Settings


class SettingsTests(unittest.TestCase):
    def test_cors_origins_are_loaded_from_environment_as_csv(self) -> None:
        with patch.dict(
            os.environ,
            {
                "DATABASE_URL": "postgresql+asyncpg://user:pass@localhost/db",
                "JWT_SECRET_KEY": "x" * 32,
                "CORS_ORIGINS": "https://app.example.com, https://admin.example.com",
            },
            clear=True,
        ):
            settings = Settings(_env_file=None)

        self.assertEqual(
            settings.allowed_origins,
            ["https://app.example.com", "https://admin.example.com"],
        )

    def test_cors_origins_default_to_local_development_hosts(self) -> None:
        settings = Settings(
            database_url="postgresql+asyncpg://user:pass@localhost/db",
            jwt_secret_key="x" * 32,
            _env_file=None,
        )

        self.assertEqual(
            settings.allowed_origins,
            [
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                "http://172.20.128.1:3000",
            ],
        )
