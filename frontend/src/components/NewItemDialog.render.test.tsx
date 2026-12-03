import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NewItemDialog } from './NewItemDialog';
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

const folderMarkup = renderToStaticMarkup(
  <NewItemDialog mode="folder" tree={tree} onConfirm={noop} onCancel={noop} />,
);

const fileMarkup = renderToStaticMarkup(
  <NewItemDialog mode="file" tree={tree} onConfirm={noop} onCancel={noop} />,
);

describe('NewItemDialog', () => {
  it('renders the new folder form', () => {
    expect(folderMarkup).toContain('New folder');
    expect(folderMarkup).toContain('Create folder');
    expect(folderMarkup).toContain('flows');
  });

  it('renders the new diagram form', () => {
    expect(fileMarkup).toContain('New diagram');
    expect(fileMarkup).toContain('Create diagram');
  });

  it('does not render the "Will create" preview line', () => {
    for (const markup of [folderMarkup, fileMarkup]) {
      expect(markup).not.toContain('Will create');
      expect(markup).not.toContain('new-item-preview');
    }
  });
});
