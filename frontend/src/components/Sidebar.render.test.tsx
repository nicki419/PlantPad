import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Sidebar } from './Sidebar';
import type { FileNode } from '../types';

const tree: FileNode[] = [
  {
    type: 'folder',
    name: 'flows',
    path: 'flows',
    open: true,
    children: [{ type: 'file', name: 'checkout.puml', path: 'flows/checkout.puml' }],
  },
];

const noop = () => {};

const markup = renderToStaticMarkup(
  <Sidebar
    tree={tree}
    activePath=""
    searchQuery=""
    onSearchQueryChange={noop}
    onPick={noop}
    onNewFile={noop}
    onNewFolder={noop}
    onRename={noop}
    onDuplicate={noop}
    onDelete={noop}
    onDeleteFolder={noop}
    onDownload={noop}
    downloadingKey={null}
    onMoveFile={noop}
    onOpenProjects={noop}
  />,
);

describe('Sidebar', () => {
  it('renders no project dropdown', () => {
    expect(markup).not.toContain('project-chip');
    expect(markup).not.toContain('aria-haspopup');
    expect(markup).not.toContain('Select a project');
  });

  it('links back to the projects overview', () => {
    expect(markup).toContain('← All projects');
    expect(markup).toContain('href="/projects"');
  });

  it('still renders the file tree', () => {
    expect(markup).toContain('checkout.puml');
  });

  it('renders a bin icon on file and folder delete actions', () => {
    expect((markup.match(/title="Delete"/g) ?? []).length).toBe(2);
    expect((markup.match(/d="M3 6h18"/g) ?? []).length).toBe(2);
    expect(markup).not.toContain('d="M18 6L6 18"');
  });
});
