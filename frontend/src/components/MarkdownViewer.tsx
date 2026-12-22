import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { openFile } from '../api/client';
import { classifyMarkdownSource, MARKDOWN_MAX_CHARS } from '../lib/markdown';

export interface MarkdownViewerProps {
  source?: string | null;
  path?: string;
  loadDocument?: (path: string) => Promise<string>;
  projectId?: number;
  className?: string;
}

const markdownComponents: Components = {
  a: ({ node: _node, href, ...props }) => {
    const external = /^(https?:|\/\/)/i.test(href ?? '');
    return (
      <a
        {...props}
        href={href || undefined}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
      />
    );
  },
  code: ({ className, children }) => <code className={className}>{children}</code>,
  img: ({ src, alt, title }) => (
    <img src={src || undefined} alt={alt} title={title} loading="lazy" referrerPolicy="no-referrer" />
  ),
};

function Fallback({ children }: { children: ReactNode }) {
  return <p className="markdown-viewer-fallback" role="status">{children}</p>;
}

type BoundaryProps = { source: string; children: ReactNode };
type BoundaryState = { source: string; failed: boolean };

class MarkdownErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state = { source: this.props.source, failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps({ source }: BoundaryProps, state: BoundaryState) {
    return state.source === source ? null : { source, failed: false };
  }

  render() {
    return this.state.failed ? <Fallback>Could not preview this document.</Fallback> : this.props.children;
  }
}

function MarkdownBody({ source }: { source?: string | null }) {
  const state = classifyMarkdownSource(source);
  if (state.kind === 'empty') return <Fallback>Nothing to preview.</Fallback>;
  if (state.kind === 'too-large') {
    return (
      <Fallback>
        Document is too large to preview ({state.chars.toLocaleString('en-US')} characters; limit {MARKDOWN_MAX_CHARS.toLocaleString('en-US')}).
      </Fallback>
    );
  }

  // Raw HTML is not interpreted because no rehype-raw plugin is registered;
  // skipHtml drops it rather than showing it escaped. The default URL transform
  // blanks unsafe schemes, including javascript: and data: URLs.
  return (
    <MarkdownErrorBoundary source={state.content}>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} urlTransform={defaultUrlTransform} components={markdownComponents}>
        {state.content}
      </ReactMarkdown>
    </MarkdownErrorBoundary>
  );
}

type PathProps = Pick<MarkdownViewerProps, 'loadDocument' | 'projectId'> & { path: string };
type DocumentRequest = () => Promise<string>;
type LoadResult = { request: DocumentRequest; source: string | null };

function MarkdownPathBody({ path, loadDocument, projectId }: PathProps) {
  const request = useMemo(() => {
    if (loadDocument) return () => loadDocument(path);
    if (projectId !== undefined) return () => openFile(path, projectId);
    return null;
  }, [path, loadDocument, projectId]);
  const [result, setResult] = useState<LoadResult>();

  useEffect(() => {
    if (!request) return;
    let ignore = false;

    async function load(run: DocumentRequest) {
      let source: string | null;
      try {
        source = await run();
      } catch {
        source = null;
      }
      if (!ignore) setResult({ request: run, source });
    }

    void load(request);
    return () => { ignore = true; };
  }, [request]);

  if (!request) return <Fallback>Could not load “{path}”.</Fallback>;
  if (result?.request !== request) return <Fallback>Loading document…</Fallback>;
  if (result.source === null) return <Fallback>Could not load “{path}”.</Fallback>;
  return <MarkdownBody source={result.source} />;
}

/** Preview Markdown from a source string or a workspace file path. */
export function MarkdownViewer({ source, path, loadDocument, projectId, className }: MarkdownViewerProps) {
  return (
    <div className={`markdown-viewer ${className ?? ''}`.trimEnd()}>
      {typeof source !== 'string' && path ? (
        <MarkdownPathBody path={path} loadDocument={loadDocument} projectId={projectId} />
      ) : (
        <MarkdownBody source={source} />
      )}
    </div>
  );
}
