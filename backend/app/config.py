from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix='PLANTPAD_')

    app_version: str = '0.1.0'
    data_dir: Path = Path('/data')
    default_user_id: int = 1
    max_render_seconds: int = 20
    max_source_bytes: int = 1_048_576
    java_binary: str = 'java'
    plantuml_jar_path: str = '/opt/plantuml/plantuml.jar'
    static_dir: Path = Path('/app/static')
    jwt_secret: str | None = None
    admin_email: str | None = None
    admin_password: str | None = None
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_pass: str | None = None
    smtp_starttls: bool = False
    smtp_from: str = 'noreply@localhost'
    app_url: str = 'http://localhost:3000'
    google_client_id: str | None = None
    google_client_secret: str | None = None
    # AI providers for Planty
    gemini_api_key: str | None = None
    groq_api_key: str | None = None
    ollama_base: str = 'http://192.168.1.172:11434'
    auth_enabled: bool = False
    # ── Sprint 11 — Stripe + plan tiers ───────────────────────────────────
    # Billing is OFF by default. Setting PLANTPAD_STRIPE_SECRET_KEY flips it
    # on: the /api/billing endpoints accept traffic, the webhook verifies
    # signatures, and plan-limit middleware starts enforcing billing.PLAN_LIMITS.
    # Self-hosters who never set the key see no billing UI and no limits.
    stripe_secret_key: str | None = None
    stripe_webhook_secret: str | None = None
    stripe_price_id_pro: str | None = None
    stripe_price_id_team: str | None = None

    @property
    def billing_enabled(self) -> bool:
        # Requires a Pro price ID — without one, Checkout has nothing to bill.
        return bool(self.stripe_secret_key and self.stripe_price_id_pro)

    @property
    def diagrams_dir(self) -> Path:
        return self.data_dir / 'users' / str(self.default_user_id) / 'diagrams'

    @property
    def versions_dir(self) -> Path:
        return self.data_dir / 'users' / str(self.default_user_id) / '.versions'

    def projects_diagrams_dir(self, project_id: int) -> Path:
        return self.data_dir / 'projects' / str(project_id) / 'diagrams'

    def projects_versions_dir(self, project_id: int) -> Path:
        return self.data_dir / 'projects' / str(project_id) / '.versions'


settings = Settings()
settings.auth_enabled = settings.jwt_secret is not None
