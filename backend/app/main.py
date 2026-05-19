from typing import Annotated

from fastapi import Depends, FastAPI, Response
from fastapi.responses import FileResponse as StaticFileResponse
from fastapi.staticfiles import StaticFiles

from . import export as exporter, renderer, workspace
from .auth import get_current_user
from .admin import router as admin_router
from .auth import router as auth_router
from .billing import router as billing_router
from .config import settings
from .database import ensure_default_project, init_db
from .planty import router as planty_router
from .privacy import router as privacy_router
from .collab import router as collab_router
from .errlog import router as errlog_router, error_logging_middleware
from .projects import require_project_access, router as projects_router
from .stdlib import router as stdlib_router, warm_cache as warm_stdlib_cache
from .styles import router as styles_router
from .models import CreateFileRequest, CreateFolderRequest, DuplicateFileRequest, ExportRequest, FileContent, FileResponse, FileVersionsResponse, RenameFileRequest, RenderRequest, RenderResponse, RestoreVersionRequest, WorkspaceTree

app = FastAPI(title='PlantPad API', version=settings.app_version)
app.include_router(admin_router)
app.include_router(auth_router)
app.include_router(projects_router)
app.include_router(styles_router)
app.include_router(stdlib_router)
app.include_router(billing_router)
app.include_router(privacy_router)
app.include_router(collab_router)
app.include_router(errlog_router)
app.include_router(planty_router)
# Logs uncaught backend exceptions to the error_log table and returns
# a 500 carrying the short error_code so users can quote it to admin.
app.middleware('http')(error_logging_middleware)

@app.on_event('startup')
def on_startup():
    init_db()
    from .auth import create_admin_user_if_needed
    create_admin_user_if_needed()
    ensure_default_project()
    # Off the request path — first /api/stdlib hit otherwise pays ~1s for
    # the java cold start.
    warm_stdlib_cache()


@app.get('/api/health')
def health() -> dict[str, str]:
    return {
        'ok': 'true',
        'version': settings.app_version,
        'data_dir': str(settings.data_dir),
    }


def _viewer(project: int, current_user: Annotated[dict, Depends(get_current_user)]) -> int:
    require_project_access(project, current_user, 'viewer')
    return project


def _editor(project: int, current_user: Annotated[dict, Depends(get_current_user)]) -> int:
    require_project_access(project, current_user, 'editor')
    return project


@app.get('/api/workspace/tree', response_model=WorkspaceTree)
def workspace_tree(project_id: int = Depends(_viewer)) -> WorkspaceTree:
    return WorkspaceTree(nodes=workspace.list_tree(project_id))


@app.get('/api/files', response_model=FileResponse)
def open_file(path: str, project_id: int = Depends(_viewer)) -> FileResponse:
    return FileResponse(path=path, content=workspace.read_file(path, project_id))


@app.put('/api/files', response_model=FileResponse)
def save_file(path: str, payload: FileContent, project_id: int = Depends(_editor)) -> FileResponse:
    saved_path = workspace.write_file(path, payload.content, project_id, overwrite=True)
    return FileResponse(path=saved_path)


@app.post('/api/files', response_model=FileResponse, status_code=201)
def create_file(
    payload: CreateFileRequest,
    current_user: Annotated[dict, Depends(get_current_user)],
    project_id: int = Depends(_editor),
) -> FileResponse:
    # Plan-limit gate. Counts `*.puml` / `*.iuml` / `*.plantuml` only —
    # other artefacts don't count toward the file cap. No-op on self-hosted.
    from . import billing
    limits = billing.get_limits(current_user)
    cap = limits.get('max_files_per_project')
    if cap is not None:
        from .config import settings as _settings
        diagrams_dir = _settings.projects_diagrams_dir(project_id)
        if diagrams_dir.exists():
            n = sum(1 for p in diagrams_dir.rglob('*.puml') if p.is_file())
            billing.enforce_file_limit(current_user, project_id, n)
    saved_path = workspace.write_file(payload.path, payload.content, project_id, overwrite=False)
    return FileResponse(path=saved_path)


@app.post('/api/folders', response_model=FileResponse, status_code=201)
def create_folder(payload: CreateFolderRequest, project_id: int = Depends(_editor)) -> FileResponse:
    folder_path = workspace.create_folder(payload.path, project_id)
    return FileResponse(path=folder_path)



@app.delete('/api/folders', response_model=FileResponse)
def delete_folder_endpoint(path: str, project_id: int = Depends(_editor)) -> FileResponse:
    deleted_path = workspace.delete_folder(path, project_id)
    return FileResponse(path=deleted_path)
@app.post('/api/files/duplicate', response_model=FileResponse, status_code=201)
def duplicate_file(payload: DuplicateFileRequest, project_id: int = Depends(_editor)) -> FileResponse:
    duplicated_path = workspace.duplicate_file(payload.source_path, payload.target_path, project_id)
    return FileResponse(path=duplicated_path)


@app.delete('/api/files', response_model=FileResponse)
def delete_file(path: str, project_id: int = Depends(_editor)) -> FileResponse:
    deleted_path = workspace.delete_file(path, project_id)
    return FileResponse(path=deleted_path)


@app.get('/api/files/versions', response_model=FileVersionsResponse)
def list_file_versions(path: str, project_id: int = Depends(_viewer)) -> FileVersionsResponse:
    return FileVersionsResponse(path=path, versions=workspace.list_versions(path, project_id))


@app.get('/api/files/version-content', response_model=FileResponse)
def read_file_version(path: str, version_id: str, project_id: int = Depends(_viewer)) -> FileResponse:
    """Non-destructive read of a single saved version. Used by the diff UI
    to compare against the live file without overwriting it."""
    content = workspace.read_version(path, version_id, project_id)
    return FileResponse(path=path, content=content)


@app.post('/api/files/restore', response_model=FileResponse)
def restore_file_version(payload: RestoreVersionRequest, project_id: int = Depends(_editor)) -> FileResponse:
    restored_path, content = workspace.restore_version(payload.path, payload.version_id, project_id)
    return FileResponse(path=restored_path, content=content)


@app.post('/api/render/svg', response_model=RenderResponse)
def render_svg(
    payload: RenderRequest,
    current_user: Annotated[dict, Depends(get_current_user)],
    project: int | None = None,
) -> RenderResponse:
    # Project context is optional — render is pure compute over the request body.
    # Style Studio previews etc. don't have a project, but still require auth.
    if project is not None:
        require_project_access(project, current_user, 'viewer')
    return renderer.render_svg(payload.source, payload.filename, payload.global_style)


@app.post('/api/export/{export_kind}')
def export_diagram(export_kind: str, payload: ExportRequest, _project_id: int = Depends(_viewer)) -> Response:
    artifact = exporter.export_diagram(payload, export_kind)
    return Response(
        content=artifact.content,
        media_type=artifact.media_type,
        headers={'Content-Disposition': f'attachment; filename="{artifact.filename}"'},
    )


@app.post('/api/files/rename', response_model=FileResponse)
def rename_file(payload: RenameFileRequest, project_id: int = Depends(_editor)) -> FileResponse:
    renamed_path = workspace.rename_file(payload.old_path, payload.new_path, project_id)
    return FileResponse(path=renamed_path)


if settings.static_dir.exists():
    app.mount('/assets', StaticFiles(directory=settings.static_dir / 'assets'), name='assets')


@app.get('/')
def spa_index() -> StaticFileResponse:
    return StaticFileResponse(settings.static_dir / 'index.html')


@app.get('/{path:path}')
def spa_fallback(path: str) -> StaticFileResponse:
    candidate = (settings.static_dir / path).resolve(strict=False)
    static_root = settings.static_dir.resolve(strict=False)
    if candidate.exists() and candidate.is_file() and (candidate == static_root or static_root in candidate.parents):
        return StaticFileResponse(candidate)
    return StaticFileResponse(settings.static_dir / 'index.html')
