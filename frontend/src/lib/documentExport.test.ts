// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { documentTitle, exportDocument, exportFilename, sanitizeFilenameStem, saveBlob } from './documentExport';

const formats = [
  ['pdf', 'application/pdf'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['odp', 'application/vnd.oasis.opendocument.presentation'],
] as const;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('documentTitle', () => {
  it('strips inline marks while keeping their text and removes closing heading markers', () => {
    expect(documentTitle('## **Quarterly** *Report* [Q4](https://example.test) `2026` ###')).toBe('Quarterly Report Q4 2026');
  });

  it('ignores headings inside both fence styles, including shorter or different closing markers', () => {
    const source = '````md\n# Hidden\n```\n# Still hidden\n````\n~~~text\n# Also hidden\n```\n# Still inside\n~~~~\n# Visible';
    expect(documentTitle(source, 'docs/notes.md')).toBe('Visible');
  });

  it('falls back to the filename basename without an extension, then to document', () => {
    expect(documentTitle('#not a heading', 'docs\\notes.final.markdown')).toBe('notes.final');
    expect(documentTitle('Heading\n======', null)).toBe('document');
  });
});

describe('exportFilename', () => {
  it.each(formats)('sanitizes a title while keeping Danish letters for %s', (format) => {
    expect(exportFilename({
      source: '# Ignored heading', filename: 'ignored.md', title: ' .. "Årsrapport / Ærø\\Økonomi!"--- ',
    }, format)).toBe(`Årsrapport-Ærø-Økonomi.${format}`);
  });

  it('prefers a filename to the first heading and keeps numeric title suffixes', () => {
    expect(exportFilename({ source: '# Ignored', title: '  ', filename: 'docs/notes.md' }, 'pdf')).toBe('docs-notes.pdf');
    expect(exportFilename({ source: '', title: 'Report 2026.1' }, 'docx')).toBe('Report-2026.1.docx');
  });

  it('derives the stem from the first ATX heading, then falls back to document', () => {
    expect(exportFilename('# **First** heading\n## Second', 'odp')).toBe('First-heading.odp');
    expect(exportFilename('Body text', 'pdf')).toBe('document.pdf');
    expect(sanitizeFilenameStem(' . / " -- ')).toBe('document');
  });

  it('caps the stem by Unicode characters and trims the new trailing dot', () => {
    expect(sanitizeFilenameStem(`${'𐐀'.repeat(121)}.md`)).toBe('𐐀'.repeat(120));
    expect(sanitizeFilenameStem(`${'a'.repeat(119)}.doc body`)).toBe('a'.repeat(119));
  });

  it('rejects unknown formats with a clear error', () => {
    expect(() => exportFilename('', 'txt' as 'pdf')).toThrow('Unsupported export format: txt');
  });
});

describe('exportDocument', () => {
  it.each(formats)('POSTs the document with the requested %s format and returns the blob', async (format, mediaType) => {
    const source = '# Quarterly report';
    const input = format === 'pdf' ? source : { source, title: 'Quarterly report', filename: 'docs/report.md' };
    const name = format === 'docx' ? 'server-report.docx' : `Quarterly-report.${format}`;
    const headers: Record<string, string> = {};
    if (format !== 'odp') headers['Content-Type'] = `${mediaType}; charset=utf-8`;
    if (format === 'docx') headers['Content-Disposition'] = 'attachment; filename="server%2Dreport.docx"';
    const fetch = vi.fn().mockResolvedValue(new Response('exported bytes', { headers }));
    vi.stubGlobal('fetch', fetch);

    const result = await exportDocument(input, format);

    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/documents/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: '*/*' },
      body: JSON.stringify({
        source, format, title: format === 'pdf' ? null : 'Quarterly report',
        filename: format === 'pdf' ? null : 'docs/report.md',
      }),
    });
    expect(await result.content.text()).toBe('exported bytes');
    expect(result).toMatchObject({ filename: name, mediaType: format === 'odp' ? 'text/plain' : mediaType, format });
  });

  it('uses the registry media type when the response has no Content-Type', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1]))));
    expect((await exportDocument('', 'odp')).mediaType).toBe(formats[2][1]);
  });

  it('prefers the decoded UTF-8 extended filename over the ASCII fallback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('exported bytes', {
      headers: { 'Content-Disposition': `attachment; filename="Arsrapport.pdf"; filename*=UTF-8''%C3%85rsrapport%20%C3%B8.pdf` },
    })));
    expect((await exportDocument('', 'pdf')).filename).toBe('Årsrapport ø.pdf');
  });

  it('does not throw on a malformed percent escape in a plain filename', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('exported bytes', {
      headers: { 'Content-Disposition': 'attachment; filename="100%.pdf"' },
    })));
    expect((await exportDocument('', 'pdf')).filename).toBe('100%.pdf');
  });

  it.each([
    { detail: 'Too many pages' },
    { detail: { details: 'Too many pages' } },
    { detail: { error: 'Too many pages' } },
  ])('propagates the error message from %j', async (payload) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 413 })));
    await expect(exportDocument('', 'pdf')).rejects.toThrow('Too many pages');
  });

  it.each([
    ['Service Unavailable', 'Service Unavailable'],
    ['', 'Export failed (503)'],
  ])('falls back to HTTP status information for a non-JSON error', async (statusText, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('unavailable', { status: 503, statusText })));
    await expect(exportDocument('', 'odp')).rejects.toThrow(message);
  });

  it('rejects an empty blob', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('')));
    await expect(exportDocument('', 'docx')).rejects.toThrow(/empty/i);
  });
});

describe('saveBlob', () => {
  it.each([false, true])('removes its anchor and delays revocation (click throws: %s)', (clickThrows) => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn().mockReturnValue('blob:document-export');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(document.body.contains(this)).toBe(true);
      expect(this.download).toBe('document.pdf');
      expect(this.href).toBe('blob:document-export');
      expect(this.rel).toBe('noopener');
      expect(this.hidden).toBe(true);
      if (clickThrows) throw new Error('Click failed');
    });
    const blob = new Blob(['exported bytes']);

    if (clickThrows) expect(() => saveBlob(blob, 'document.pdf')).toThrow('Click failed');
    else saveBlob(blob, 'document.pdf');

    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(blob);
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download="document.pdf"]')).toBeNull();
    vi.advanceTimersByTime(999);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:document-export');
  });
});
