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
    plantuml_jar_dir: Path = Path('/opt/plantuml/jars')
    plantuml_probe_timeout_seconds: float = 20.0
    plantuml_sha256_verify_on_register: bool = True
    plantuml_auto_register_jars: bool = True
    static_dir: Path = Path('/app/static')
    jwt_secret: str | None = None
    session_ttl_seconds: int = 14400
    # Ceiling for a per-mint MCP token lifetime (366 days); see create_mcp_token().
    mcp_token_max_ttl_seconds: int = 366 * 24 * 3600
    session_cookie_secure: bool | None = None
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
    microsoft_client_id: str | None = None
    microsoft_client_secret: str | None = None
    microsoft_tenant: str = 'common'
    microsoft_allowed_tenants: str | None = None
    signal_api_url: str | None = None
    signal_account: str | None = None
    signal_recipients: str | None = None
    signal_alert_window_seconds: int = 300
    signal_timeout_seconds: float = 5.0
    environment: str = 'unknown'
    auth_enabled: bool = False

    @property
    def secure_session_cookies(self) -> bool:
        if self.session_cookie_secure is not None:
            return self.session_cookie_secure
        return self.app_url.startswith('https://')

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
