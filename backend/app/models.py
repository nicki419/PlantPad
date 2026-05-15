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
    options: ExportOptions = ExportOptions()


class RenderResponse(BaseModel):
    ok: bool
    svg: str | None = None
    width: int | None = None
    height: int | None = None
    render_ms: int | None = None
    warnings: list[str] = []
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
