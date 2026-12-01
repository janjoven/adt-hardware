from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_WEAK_SECRETS = {"", "dev-secret", "change-me", "change-me-to-a-long-random-string"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    database_url: str = "postgresql+asyncpg://irongrid:irongrid@localhost:5432/irongrid_pos"
    jwt_secret: str = "dev-secret"
    secrets_key: str = ""
    worker_poll_seconds: float = 5.0
    # Posting dates and due dates follow the store's local day.
    business_tz: str = "Asia/Manila"
    # Tests run each case on a fresh event loop, so pooled asyncpg connections can't be reused.
    db_nullpool: bool = False

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    @model_validator(mode="after")
    def _require_production_secrets(self) -> "Settings":
        """Refuse to start a production server on default or missing secrets."""
        if not self.is_production:
            return self
        problems = []
        if self.jwt_secret.strip() in _WEAK_SECRETS or len(self.jwt_secret.strip()) < 32:
            problems.append("JWT_SECRET must be a random string of at least 32 characters")
        if not self.secrets_key.strip():
            problems.append("SECRETS_KEY must be set (a Fernet key; see .env.example)")
        else:
            from cryptography.fernet import Fernet

            try:
                Fernet(self.secrets_key.strip().encode())
            except ValueError:
                problems.append("SECRETS_KEY is not a valid Fernet key")
        if problems:
            raise ValueError("APP_ENV=production but: " + "; ".join(problems))
        return self


settings = Settings()
