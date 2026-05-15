from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.responses import FileResponse as StaticFileResponse
from fastapi.staticfiles import StaticFiles

from . import export as exporter, renderer, workspace
from .admin import router as admin_router
from .auth import router as auth_router
from .config import settings
from .database import init_db
from .styles import router as styles_router
from .models import CreateFileRequest, CreateFolderRequest, DuplicateFileRequest, ExportRequest, FileContent, FileResponse, FileVersionsResponse, RenameFileRequest, RenderRequest, RenderResponse, RestoreVersionRequest, WorkspaceTree

app = FastAPI(title='PlantPad API', version=settings.app_version)
app.include_router(admin_router)
app.include_router(auth_router)
app.include_router(styles_router)

@app.on_event('startup')
def on_startup():
    init_db()
    from .auth import create_admin_user_if_needed
    create_admin_user_if_needed()


@app.get('/api/health')
def health() -> dict[str, str]:
    return {
        'ok': 'true',
        'version': settings.app_version,
        'data_dir': str(settings.data_dir),
    }


@app.get('/api/workspace/tree', response_model=WorkspaceTree)
def workspace_tree() -> WorkspaceTree:
    return WorkspaceTree(nodes=workspace.list_tree())


@app.get('/api/files', response_model=FileResponse)
def open_file(path: str) -> FileResponse:
    return FileResponse(path=path, content=workspace.read_file(path))


@app.put('/api/files', response_model=FileResponse)
def save_file(path: str, payload: FileContent) -> FileResponse:
    saved_path = workspace.write_file(path, payload.content, overwrite=True)
    return FileResponse(path=saved_path)


@app.post('/api/files', response_model=FileResponse, status_code=201)
def create_file(payload: CreateFileRequest) -> FileResponse:
    saved_path = workspace.write_file(payload.path, payload.content, overwrite=False)
    return FileResponse(path=saved_path)


@app.post('/api/folders', response_model=FileResponse, status_code=201)
def create_folder(payload: CreateFolderRequest) -> FileResponse:
    folder_path = workspace.create_folder(payload.path)
    return FileResponse(path=folder_path)



@app.delete('/api/folders', response_model=FileResponse)
def delete_folder_endpoint(path: str) -> FileResponse:
    deleted_path = workspace.delete_folder(path)
    return FileResponse(path=deleted_path)
@app.post('/api/files/duplicate', response_model=FileResponse, status_code=201)
def duplicate_file(payload: DuplicateFileRequest) -> FileResponse:
    duplicated_path = workspace.duplicate_file(payload.source_path, payload.target_path)
    return FileResponse(path=duplicated_path)


@app.delete('/api/files', response_model=FileResponse)
def delete_file(path: str) -> FileResponse:
    deleted_path = workspace.delete_file(path)
    return FileResponse(path=deleted_path)


@app.get('/api/files/versions', response_model=FileVersionsResponse)
def list_file_versions(path: str) -> FileVersionsResponse:
    return FileVersionsResponse(path=path, versions=workspace.list_versions(path))


@app.post('/api/files/restore', response_model=FileResponse)
def restore_file_version(payload: RestoreVersionRequest) -> FileResponse:
    restored_path, content = workspace.restore_version(payload.path, payload.version_id)
    return FileResponse(path=restored_path, content=content)


@app.post('/api/render/svg', response_model=RenderResponse)
def render_svg(payload: RenderRequest) -> RenderResponse:
    return renderer.render_svg(payload.source, payload.filename, payload.global_style)


@app.post('/api/export/{export_kind}')
def export_diagram(export_kind: str, payload: ExportRequest) -> Response:
    artifact = exporter.export_diagram(payload, export_kind)
    return Response(
        content=artifact.content,
        media_type=artifact.media_type,
        headers={'Content-Disposition': f'attachment; filename="{artifact.filename}"'},
    )


@app.post('/api/files/rename', response_model=FileResponse)
def rename_file(payload: RenameFileRequest) -> FileResponse:
    renamed_path = workspace.rename_file(payload.old_path, payload.new_path)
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
