import logging
import secrets
from typing import Annotated

from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import FileResponse as StaticFileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import RequestResponseEndpoint

from . import archive as archives, export as exporter, renderer, workspace
from .admin import router as admin_router
from .auth import COOKIE_NAME, CSRF_COOKIE_NAME, CSRF_HEADER, get_current_user
from .auth import router as auth_router
from .config import settings
from .database import ensure_default_project, init_db
from .document_export_api import router as document_export_router
from .plantuml_versions import (
    admin_router as plantuml_admin_router,
    public_router as plantuml_public_router,
    resolve_plantuml_jar,
)
from .projects import require_project_access, router as projects_router
from .security import sanitize_download_filename
from .styles import router as styles_router
from .models import CreateFileRequest, CreateFolderRequest, DuplicateFileRequest, ExportRequest, FileContent, FileResponse, FileVersionsResponse, RenameFileRequest, RenderRequest, RenderResponse, RestoreVersionRequest, WorkspaceTree


def _configure_app_logging() -> None:
    logger = logging.getLogger('app')
    if logger.handlers:
        return

    # Uvicorn configures only its own loggers, so app INFO records need their own
    # handler to reach container logs. Disabling propagation avoids duplicate
    # records if a root handler is added later.
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter('%(levelname)s %(name)s: %(message)s'))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


_configure_app_logging()

# Keep /docs for the SPA documentation browser; expose the interactive API
# references under /api so they are not shadowed by the SPA fallback route.
app = FastAPI(
    title='PlantPad API',
    version=settings.app_version,
    docs_url='/api/docs',
    redoc_url='/api/redoc',
)
app.include_router(admin_router)
app.include_router(auth_router)
app.include_router(document_export_router)
app.include_router(plantuml_admin_router)
app.include_router(plantuml_public_router)
app.include_router(projects_router)
app.include_router(styles_router)

CSRF_EXEMPT_PATHS = frozenset({
    '/api/auth/login',
    '/api/auth/password-reset/request',
    '/api/auth/password-reset/complete',
    '/api/auth/accept-invite',
    '/api/auth/google/callback',
    '/api/auth/microsoft/callback',
})


@app.middleware('http')
async def require_csrf(request: Request, call_next: RequestResponseEndpoint) -> Response:
    path = request.url.path
    if (request.method in {'POST', 'PUT', 'PATCH', 'DELETE'} and path.startswith('/api/')
            and path not in CSRF_EXEMPT_PATHS and COOKIE_NAME in request.cookies
            and 'Authorization' not in request.headers):
        cookie = request.cookies.get(CSRF_COOKIE_NAME)
        header = request.headers.get(CSRF_HEADER)
        if not cookie or not header or not secrets.compare_digest(cookie.encode(), header.encode()):
            return JSONResponse({'detail': 'CSRF token missing or invalid'}, status_code=403)
    return await call_next(request)


@app.on_event('startup')
def on_startup():
    init_db()
    ensure_default_project()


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


@app.get('/api/files/download')
def download_file(path: str, project_id: int = Depends(_viewer)) -> StaticFileResponse:
    """Stream a single PlantUML source file as a download attachment.

    Uses the same viewer permission check as `GET /api/files`, and lets
    FileResponse supply Content-Length plus an RFC 5987-safe
    Content-Disposition with a sanitized basename.
    """
    file_path = workspace.downloadable_file(path, project_id)
    return StaticFileResponse(
        file_path,
        media_type='text/plain; charset=utf-8',
        filename=sanitize_download_filename(file_path.name),
    )


@app.put('/api/files', response_model=FileResponse)
def save_file(path: str, payload: FileContent, project_id: int = Depends(_editor)) -> FileResponse:
    saved_path = workspace.write_file(path, payload.content, project_id, overwrite=True)
    return FileResponse(path=saved_path)


@app.post('/api/files', response_model=FileResponse, status_code=201)
def create_file(payload: CreateFileRequest, project_id: int = Depends(_editor)) -> FileResponse:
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
    # Project context is optional: Style Studio previews etc. still require auth
    # but have no project, so only a supplied project contributes its jar default.
    if project is not None:
        require_project_access(project, current_user, 'viewer')
    resolution = resolve_plantuml_jar(project, payload.plantuml_version)
    response = renderer.render_svg(
        payload.source, payload.filename, payload.global_style, payload.classes, jar_path=resolution.path,
    )
    response.warnings = [*resolution.warnings, *response.warnings]
    response.plantuml_version = resolution.slug
    response.plantuml_version_source = resolution.source
    return response


@app.post('/api/export/{export_kind}')
def export_diagram(export_kind: str, payload: ExportRequest, _project_id: int = Depends(_viewer)) -> Response:
    resolution = resolve_plantuml_jar(_project_id, payload.plantuml_version)
    artifact = exporter.export_diagram(payload, export_kind, jar_path=resolution.path)
    headers = {'Content-Disposition': f'attachment; filename="{artifact.filename}"'}
    if resolution.slug is not None:
        headers['X-PlantUML-Version'] = resolution.slug
    return Response(
        content=artifact.content,
        media_type=artifact.media_type,
        headers=headers,
    )


@app.get('/api/download')
def download_archive(path: str | None = None, project: int = Depends(_viewer)) -> StreamingResponse:
    """Download a folder (``path``) or the whole project as a zip archive."""
    return archives.build_archive_response(project, path)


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
