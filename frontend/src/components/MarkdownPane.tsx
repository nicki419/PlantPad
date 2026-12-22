import { documentTitle } from '../lib/documentExport';
import { DocumentDownloadControl } from './DocumentDownloadControl';
import { MarkdownViewer } from './MarkdownViewer';

interface MarkdownPaneProps {
  source: string;
  path: string;
  maximized: boolean;
  onMaximize: () => void;
}

/** Workspace preview pane for Markdown files. Mirrors PreviewPane's shell. */
export function MarkdownPane({ source, path, maximized, onMaximize }: MarkdownPaneProps) {
  return (
    <section className={`preview-pane markdown-pane${maximized ? ' maximized' : ''}`}>
      <div className="preview-toolbar">
        <span className="status-pill"><span className="dot" /> Markdown preview</span>
        <span className="preview-meta markdown-pane-path" title={path}>{path}</span>
        <span className="spacer" />
        <DocumentDownloadControl source={source} title={documentTitle(source, path)} filename={path} />
        <button
          className="btn sm icon"
          title={maximized ? 'Restore split' : 'Maximize preview'}
          onClick={onMaximize}
        >
          ⤢
        </button>
      </div>
      <MarkdownViewer source={source} />
    </section>
  );
}
