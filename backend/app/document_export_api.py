import logging
import re
import unicodedata
from os.path import splitext
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from .auth import get_current_user
from .document_export import (
    DocumentExportError,
    ExportNotImplementedError,
    ExportTooLargeError,
    InvalidDocumentError,
    UnsupportedFormatError,
    exportDocument,
)


logger = logging.getLogger(__name__)
router = APIRouter(tags=['document-export'])


class DocumentExportRequest(BaseModel):
    source: str
    format: str
    title: str | None = None
    filename: str | None = None


def content_disposition(filename: str) -> str:
    stem, extension = splitext(filename)
    # The export registry always supplies a safe ASCII extension. Keep it as-is.
    if extension and not re.fullmatch(r'\.[A-Za-z0-9]+', extension):
        stem, extension = filename, ''
    ascii_stem = unicodedata.normalize('NFKD', stem).encode('ascii', 'ignore').decode('ascii')
    fallback = re.sub(r'[^A-Za-z0-9_.-]+', '-', ascii_stem).strip('.-') or 'document'
    disposition = f'attachment; filename="{fallback}{extension}"'
    if not filename.isascii():
        disposition += f"; filename*=UTF-8''{quote(filename, safe='')}"
    return disposition


@router.post('/api/documents/export')
def export_document(payload: DocumentExportRequest, _current_user: Annotated[dict, Depends(get_current_user)]) -> Response:
    try:
        result = exportDocument(
            {'source': payload.source, 'title': payload.title, 'filename': payload.filename},
            payload.format,
        )
        return Response(
            content=result.content,
            media_type=result.media_type,
            headers={'Content-Disposition': content_disposition(result.filename)},
        )
    except ExportNotImplementedError as exc:
        raise HTTPException(status_code=501, detail=str(exc)) from exc
    except ExportTooLargeError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except (UnsupportedFormatError, InvalidDocumentError, DocumentExportError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception('Document export failed')
        raise HTTPException(status_code=500, detail='Document export failed') from exc
