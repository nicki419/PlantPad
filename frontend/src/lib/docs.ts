/** Built-in documentation pages bundled from `src/content/docs/*.md`. */

export interface DocEntry {
  slug: string;
  title: string;
  load: () => Promise<string>;
}

export const DEFAULT_DOC_SLUG = 'index';

const docModules = import.meta.glob<string>('../content/docs/*.md', {
  query: '?raw',
  import: 'default',
});

function slugFromModulePath(path: string): string {
  const filename = path.slice(path.lastIndexOf('/') + 1);
  return filename.replace(/\.md$/i, '').toLowerCase();
}

function titleFromSlug(slug: string): string {
  if (slug === DEFAULT_DOC_SLUG) return 'Overview';
  const words = slug.split(/[-_]+/).filter(Boolean);
  if (words.length === 0) return slug;
  return words
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Sorted list of bundled docs, with the overview (`index`) first. */
export const DOCS: DocEntry[] = Object.entries(docModules)
  .map(([modulePath, load]): DocEntry => {
    const slug = slugFromModulePath(modulePath);
    return { slug, title: titleFromSlug(slug), load };
  })
  .sort((a, b) => {
    if (a.slug === DEFAULT_DOC_SLUG) return -1;
    if (b.slug === DEFAULT_DOC_SLUG) return 1;
    return a.slug.localeCompare(b.slug);
  });

/** Look up a bundled doc by its slug. */
export function getDoc(slug: string | null | undefined): DocEntry | undefined {
  if (!slug) return undefined;
  const normalized = slug.toLowerCase();
  return DOCS.find(doc => doc.slug === normalized);
}
