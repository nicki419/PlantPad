// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { exportDocument, saveBlob, type ExportFormatId, type ExportResult } from '../lib/documentExport';
import { DocumentDownloadControl } from './DocumentDownloadControl';

vi.mock('../lib/documentExport', async (importOriginal) => ({
  ...await importOriginal<typeof import('../lib/documentExport')>(),
  exportDocument: vi.fn(),
  saveBlob: vi.fn(),
}));

const source = '# Quarterly report';
const title = 'Quarterly report';
const filename = 'docs/report.md';
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(exportDocument).mockReset();
  vi.mocked(saveBlob).mockReset();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderControl(onSiblingClick = vi.fn()) {
  await act(async () => {
    root.render(<>
      <DocumentDownloadControl source={source} title={title} filename={filename} />
      <button type="button" className="sibling" onClick={onSiblingClick}>Keep editing</button>
    </>);
  });
  const group = container.querySelector<HTMLDivElement>('[role="group"]')!;
  return {
    group,
    select: group.querySelector('select')!,
    button: group.querySelector('button')!,
    sibling: container.querySelector<HTMLButtonElement>('.sibling')!,
  };
}

function exportResult(format: ExportFormatId): ExportResult {
  return { content: new Blob(['export bytes']), filename: `Quarterly-report.${format}`, format, mediaType: 'application/octet-stream' };
}

function deferExport() {
  let resolve!: (result: ExportResult) => void;
  const pending = new Promise<ExportResult>((finish) => { resolve = finish; });
  vi.mocked(exportDocument).mockReturnValueOnce(pending);
  return resolve;
}

it('renders a labelled group with a format select and download button', async () => {
  const { group, select, button } = await renderControl();
  const label = group.querySelector('label');

  expect(group.getAttribute('aria-label')).toBe('Download document');
  expect(label?.textContent).toBe('Format');
  expect(label?.control).toBe(select);
  expect(Array.from(select.options, ({ text, value }) => [text, value])).toEqual([
    ['PDF', 'pdf'], ['DOCX', 'docx'], ['ODP', 'odp'],
  ]);
  expect(select.value).toBe('pdf');
  expect(button.type).toBe('button');
  expect(button.textContent).toBe('Download');
});

it('disables only its controls while exporting, saves the blob, then returns to idle', async () => {
  const onSiblingClick = vi.fn();
  const resolve = deferExport();
  const { button, select, sibling } = await renderControl(onSiblingClick);

  await act(async () => { button.click(); });
  expect(exportDocument).toHaveBeenCalledExactlyOnceWith({ source, title, filename }, 'pdf');
  expect(button.disabled).toBe(true);
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(button.querySelector('.download-spinner[aria-hidden="true"]')).not.toBeNull();
  expect(button.textContent).toBe('Exporting PDF…');
  expect(select.disabled).toBe(true);
  expect(sibling.disabled).toBe(false);
  expect(saveBlob).not.toHaveBeenCalled();
  await act(async () => { sibling.click(); });
  expect(onSiblingClick).toHaveBeenCalledTimes(1);

  const result = exportResult('pdf');
  await act(async () => { resolve(result); });
  expect(saveBlob).toHaveBeenCalledExactlyOnceWith(result.content, result.filename);
  expect(button.textContent).toBe('Download');
  expect(button.getAttribute('aria-busy')).not.toBe('true');
  expect(button.disabled).toBe(false);
  expect(select.disabled).toBe(false);
});

it.each(['docx', 'odp'] as const)('exports and saves the selected %s format', async (format) => {
  const resolve = deferExport();
  const { button, select } = await renderControl();
  await act(async () => {
    select.value = format;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => { button.click(); });

  expect(exportDocument).toHaveBeenCalledExactlyOnceWith({ source, title, filename }, format);
  expect(button.textContent).toBe(`Exporting ${format.toUpperCase()}…`);
  await act(async () => { resolve(exportResult(format)); });
  expect(saveBlob).toHaveBeenCalledTimes(1);
  const [blob, savedFilename] = vi.mocked(saveBlob).mock.calls[0];
  expect(blob).toBeInstanceOf(Blob);
  expect(blob.size).toBeGreaterThan(0);
  expect(savedFilename).toBe(`Quarterly-report.${format}`);
});

it('shows a rejected export in an alert and clears it when retried', async () => {
  vi.mocked(exportDocument).mockRejectedValueOnce(new Error('File is too large'));
  const resolveRetry = deferExport();
  const { group, button, select } = await renderControl();
  await act(async () => { button.click(); });

  expect(group.querySelector('[role="alert"]')?.textContent).toBe('Export failed: File is too large');
  expect(button.disabled).toBe(false);
  expect(select.disabled).toBe(false);
  expect(saveBlob).not.toHaveBeenCalled();
  await act(async () => { button.click(); });
  expect(group.querySelector('[role="alert"]')).toBeNull();
  expect(button.disabled).toBe(true);

  const result = exportResult('pdf');
  await act(async () => { resolveRetry(result); });
  expect(exportDocument).toHaveBeenCalledTimes(2);
  expect(saveBlob).toHaveBeenCalledExactlyOnceWith(result.content, result.filename);
  expect(button.disabled).toBe(false);
});

it('handles a non-Error from saving the result', async () => {
  vi.mocked(exportDocument).mockResolvedValueOnce(exportResult('pdf'));
  vi.mocked(saveBlob).mockImplementationOnce(() => { throw 'Save failed'; });
  const { group, button } = await renderControl();
  await act(async () => { button.click(); });

  expect(group.querySelector('[role="alert"]')?.textContent).toBe('Export failed: unknown error');
  expect(button.disabled).toBe(false);
});

it('starts only one export when clicked twice before the pending render', async () => {
  const resolve = deferExport();
  const { button } = await renderControl();
  await act(async () => {
    button.click();
    button.click();
  });

  expect(exportDocument).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
  await act(async () => { resolve(exportResult('pdf')); });
  expect(saveBlob).toHaveBeenCalledTimes(1);
});
