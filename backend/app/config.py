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
    smtp_password: str | None = None
    smtp_from: str | None = None
    auth_enabled: bool = False

    @property
    def diagrams_dir(self) -> Path:
        return self.data_dir / 'users' / str(self.default_user_id) / 'diagrams'

    @property
    def versions_dir(self) -> Path:
        return self.data_dir / 'users' / str(self.default_user_id) / '.versions'


settings = Settings()
settings.auth_enabled = settings.jwt_secret is not None
