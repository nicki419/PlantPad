from pydantic import BaseModel, Field, field_validator


class FileContent(BaseModel):
    content: str = Field(max_length=1_048_576)


class CreateFileRequest(FileContent):
    path: str


class RenameFileRequest(BaseModel):
    old_path: str
    new_path: str


class CreateFolderRequest(BaseModel):
    path: str


class DuplicateFileRequest(BaseModel):
    source_path: str
    target_path: str


class RestoreVersionRequest(BaseModel):
    path: str
    version_id: str


class FileResponse(BaseModel):
    path: str
    content: str | None = None


class VersionInfo(BaseModel):
    id: str
    created_at: str
    size: int


class FileVersionsResponse(BaseModel):
    path: str
    versions: list[VersionInfo]


class TreeNode(BaseModel):
    type: str
    name: str
    path: str
    children: list['TreeNode'] | None = None


class WorkspaceTree(BaseModel):
    nodes: list[TreeNode]


class RenderRequest(BaseModel):
    source: str
    filename: str = 'diagram.puml'
    global_style: str | None = None


class ExportOptions(BaseModel):
    scale: float | None = None
    transparent: bool = False
    background: str | None = None
    margin: int | None = None
    include_preamble: bool = False

    @field_validator('scale')
    @classmethod
    def validate_scale(cls, value: float | None) -> float | None:
        if value is None:
            return value
        if value not in {1.0, 2.0, 4.0}:
            raise ValueError('scale must be one of 1, 2, or 4')
        return float(value)


class ExportRequest(BaseModel):
    source: str
    filename: str = 'diagram'
    global_style: str | None = None
    options: ExportOptions = ExportOptions()


class RenderResponse(BaseModel):
    ok: bool
    svg: str | None = None
    width: int | None = None
    height: int | None = None
    render_ms: int | None = None
    warnings: list[str] = []
    # Forgiveness-pass: stdlib_resolver auto-fixed N issues before render.
    # Frontend surfaces these as an "Auto-fixed N issues" hint so the user
    # knows the system worked around their source.
    auto_fixes: list[str] = []
    # Actionable diagnoses for render failures (and educational hints for
    # things we auto-fixed but want the user to learn). Each entry has
    # title / body / severity, plus optional line and fix.
    diagnostics: list[dict] = []
    error: str | None = None
    line: int | None = None
    details: str | None = None


class UserStorageStats(BaseModel):
    user_id: int
    email: str | None       # None if user_id has no DB record (orphaned data dir)
    display_name: str | None
    file_count: int
    total_bytes: int


class StorageOverview(BaseModel):
    users: list[UserStorageStats]
    total_bytes: int


class LoginRequest(BaseModel):
    email: str
    password: str

class ProfileUpdateRequest(BaseModel):
    display_name: str | None = None
    current_password: str | None = None
    new_password: str | None = None
    avatar_url: str | None = None


class PasswordResetRequest(BaseModel):
    email: str


class PasswordResetComplete(BaseModel):
    token: str
    new_password: str

class UserResponse(BaseModel):
    id: int
    email: str
    display_name: str | None
    role: str
    planty_enabled: bool = False
    has_password: bool = False
    has_google: bool = False
    avatar_url: str | None = None
    # Sprint 11 — visible to admin in user-management for plan/usage UI.
    plan: str = 'free'
    subscription_status: str | None = None
    plan_renews_at: str | None = None
    last_login: str | None = None
    created_at: str | None = None

class InviteRequest(BaseModel):
    email: str
    role: str = 'user'
    password: str | None = None  # If provided, user can log in immediately; otherwise email-only flow

class InviteResponse(BaseModel):
    id: int
    email: str
    role: str
    token: str
    accepted: bool

class AcceptInviteRequest(BaseModel):
    token: str
    password: str
    display_name: str | None = None

class StyleRecord(BaseModel):
    id: str
    name: str
    description: str | None
    source: str
    is_global: bool
    share_token: str | None
    created_at: str
    updated_at: str

class CreateStyleRequest(BaseModel):
    name: str
    source: str
    description: str | None = None

class UpdateStyleRequest(BaseModel):
    name: str | None = None
    source: str | None = None
    description: str | None = None
    is_global: bool | None = None
