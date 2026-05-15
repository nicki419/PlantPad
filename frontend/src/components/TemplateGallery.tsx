import { DIAGRAM_TEMPLATES, type DiagramTemplate } from '../editor/templates';

export function TemplateGallery({ onClose, onCreate }: { onClose: () => void; onCreate: (template: DiagramTemplate) => void }) {
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Template gallery <span className="sub">create a real .puml file</span></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="export-grid">
          {DIAGRAM_TEMPLATES.map(template => (
            <button key={template.id} className="export-fmt" onClick={() => onCreate(template)}>
              <span className="badge">PUML</span>
              <span><strong>{template.name}</strong><small>{template.description}</small></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
