import { useMemo, useState } from 'react';
import {
  DIAGRAM_TEMPLATES,
  TEMPLATE_CATEGORY_LABELS,
  type DiagramTemplate,
  type TemplateCategory,
} from '../editor/templates';

type Filter = 'all' | TemplateCategory;

export function TemplateGallery({ onClose, onCreate }: { onClose: () => void; onCreate: (template: DiagramTemplate) => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  // Compute which category chips are worth showing based on what's actually
  // in the library — no point rendering an empty "DevOps" chip if no
  // template is tagged that way.
  const categoriesPresent = useMemo(() => {
    const set = new Set<TemplateCategory>();
    for (const t of DIAGRAM_TEMPLATES) if (t.category) set.add(t.category);
    return Array.from(set);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DIAGRAM_TEMPLATES.filter(t => {
      if (filter !== 'all' && t.category !== filter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
    });
  }, [filter, query]);

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal template-gallery-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Template gallery <span className="sub">create a real .puml file</span></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="template-gallery-filters">
          <button
            className={`template-chip${filter === 'all' ? ' active' : ''}`}
            onClick={() => setFilter('all')}
          >All <span className="template-chip-count">{DIAGRAM_TEMPLATES.length}</span></button>
          {categoriesPresent.map(cat => {
            const count = DIAGRAM_TEMPLATES.filter(t => t.category === cat).length;
            return (
              <button
                key={cat}
                className={`template-chip${filter === cat ? ' active' : ''}`}
                onClick={() => setFilter(cat)}
              >
                {TEMPLATE_CATEGORY_LABELS[cat]}
                <span className="template-chip-count">{count}</span>
              </button>
            );
          })}
          <input
            className="template-gallery-search"
            placeholder="Search templates…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>

        <div className="export-grid template-gallery-grid">
          {filtered.length === 0 ? (
            <div className="template-gallery-empty">
              No templates match {query ? `"${query}"` : 'this filter'}.
            </div>
          ) : (
            filtered.map(template => (
              <button key={template.id} className="export-fmt" onClick={() => onCreate(template)}>
                <span className="badge">PUML</span>
                <span><strong>{template.name}</strong><small>{template.description}</small></span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
