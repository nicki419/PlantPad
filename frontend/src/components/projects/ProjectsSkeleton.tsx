/** Placeholder cards shown while the project list loads (no full-page spinner). */
export function ProjectsSkeleton({ view }: { view: 'grid' | 'list' }) {
  const items = Array.from({ length: 6 }, (_, i) => i);
  if (view === 'list') {
    return (
      <div className="projects-list skeleton" aria-hidden="true">
        {items.map(i => <div key={i} className="project-skeleton-row" />)}
      </div>
    );
  }
  return (
    <div className="projects-grid skeleton" aria-hidden="true">
      {items.map(i => (
        <div key={i} className="project-skeleton-card">
          <span className="skeleton-bar w70" />
          <span className="skeleton-bar w45" />
          <span className="skeleton-bar w30" />
        </div>
      ))}
    </div>
  );
}
