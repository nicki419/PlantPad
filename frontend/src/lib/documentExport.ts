export type ExportFormatId = 'pdf' | 'docx' | 'odp';

export const EXPORT_FORMATS: readonly {
  id: ExportFormatId;
  label: string;
  extension: string;
  mediaType: string;
}[] = [
  { id: 'pdf', label: 'PDF', extension: '.pdf', mediaType: 'application/pdf' },
  {
    id: 'docx', label: 'DOCX', extension: '.docx',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  { id: 'odp', label: 'ODP', extension: '.odp', mediaType: 'application/vnd.oasis.opendocument.presentation' },
];

export interface ExportDocumentInput {
  source: string;
  title?: string | null;
  filename?: string | null;
}

export interface ExportResult {
  content: Blob;
  filename: string;
  mediaType: string;
  format: ExportFormatId;
}

const DEFAULT_STEM = 'document';
const TRAILING_EXTENSION = /\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]{0,6}$/;

function formatSpec(format: ExportFormatId) {
  const spec = EXPORT_FORMATS.find(({ id }) => id === format);
  if (!spec) throw new Error(`Unsupported export format: ${format}`);
  return spec;
}

function plainHeadingText(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/<(https?:\/\/[^>]+)>/g, '$1')
    .replace(/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*)?\s*\/?>/g, '')
    .replace(/(\*{1,3}|~~)(?=\S)(.*?\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}])(_{1,3})(?=\S)(.*?\S)\2(?![\p{L}\p{N}])/gu, '$1$3')
    .replace(/(`+)(.+?)\1(?!`)/g, '$2')
    .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstHeading(source: string): string | undefined {
  let fence: string | undefined;
  for (const line of source.split(/\r\n?|\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      continue;
    }
    if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      fence = marker[1];
      continue;
    }
    const heading = /^ {0,3}#{1,6}[ \t]+(.*)$/.exec(line);
    if (heading) {
      const title = plainHeadingText(heading[1].replace(/(?:^|[ \t]+)#+[ \t]*$/, ''));
      if (title) return title;
    }
  }
  return undefined;
}

export function documentTitle(source: string, filename?: string | null): string {
  const basename = filename?.trim().split(/[\\/]/).pop() ?? '';
  const extensionIndex = basename.lastIndexOf('.');
  const stem = extensionIndex > 0 ? basename.slice(0, extensionIndex) : basename;
  return firstHeading(source) ?? (stem || DEFAULT_STEM);
}

export function sanitizeFilenameStem(name: string | null | undefined): string {
  const stem = (name ?? '').trim()
    .replace(TRAILING_EXTENSION, '')
    .replace(/[\\/]/g, '-')
    .replace(/[^\p{L}\p{N}_.-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return [...stem].slice(0, 120).join('').replace(/[.-]+$/, '') || DEFAULT_STEM;
}

export function exportFilename(doc: ExportDocumentInput | string, format: ExportFormatId): string {
  const { extension } = formatSpec(format);
  const input = typeof doc === 'string' ? { source: doc } : doc;
  const stem = sanitizeFilenameStem(input.title?.trim() || input.filename?.trim() || firstHeading(input.source));
  return `${stem}${extension}`;
}

export function saveBlob(blob: Blob, filename: string): void {
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Give the browser time to start the download before revoking its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function errorDetail(payload: unknown): string | undefined {
  const detail = (payload as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') {
    const { details, error } = detail as { details?: unknown; error?: unknown };
    if (typeof details === 'string' && details) return details;
    if (typeof error === 'string') return error;
  }
  return undefined;
}

function dispositionFilename(header: string | null): string | undefined {
  if (!header) return undefined;
  const extended = /(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;\s]+)/i.exec(header)?.[1];
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i.exec(header);
  const fallback = (plain?.[1] ?? plain?.[2])?.trim();
  if (extended) {
    try { return decodeURIComponent(extended); } catch { /* Try the plain filename instead. */ }
  }
  if (fallback) {
    try { return decodeURIComponent(fallback); } catch { return fallback; }
  }
  return undefined;
}

export async function exportDocument(doc: ExportDocumentInput | string, format: ExportFormatId): Promise<ExportResult> {
  const spec = formatSpec(format);
  const input = typeof doc === 'string' ? { source: doc } : doc;
  const { source, title, filename } = input;
  const response = await fetch('/api/documents/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: '*/*' },
    body: JSON.stringify({ source, format, title: title ?? null, filename: filename ?? null }),
  });
  if (!response.ok) {
    const detail = errorDetail(await response.json().catch(() => undefined));
    throw new Error(detail || response.statusText || `Export failed (${response.status})`);
  }
  const content = await response.blob();
  if (content.size === 0) throw new Error('The server returned an empty export');
  return {
    content,
    filename: dispositionFilename(response.headers.get('Content-Disposition')) ?? exportFilename(input, format),
    mediaType: response.headers.get('Content-Type')?.split(';', 1)[0].trim() || spec.mediaType,
    format,
  };
}
