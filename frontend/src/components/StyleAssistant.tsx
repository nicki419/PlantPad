import { useMemo, useState } from 'react';
import { STYLE_PRESETS, type StylePreset } from '../editor/styleBlocks';
import { createCustomStyle, deleteCustomStyle, loadCustomStyles, type CustomStylePreset } from '../styleLibrary';

type StudioPreset = StylePreset & { custom?: boolean };

function customToPreset(style: CustomStylePreset): StudioPreset {
  return {
    id: style.id,
    name: style.name,
    description: style.description || 'Browser-local custom style.',
    block: style.source,
    custom: true,
  };
}

export function StyleAssistant({ onClose, onApply }: { onClose: () => void; onApply: (preset: StylePreset) => void }) {
  const [customStyles, setCustomStyles] = useState<CustomStylePreset[]>(() => loadCustomStyles());
  const presets = useMemo<StudioPreset[]>(() => [...STYLE_PRESETS, ...customStyles.map(customToPreset)], [customStyles]);
  const [selectedId, setSelectedId] = useState<string>(presets[0]?.id ?? '');
  const selected = presets.find(preset => preset.id === selectedId) ?? presets[0];
  const [customName, setCustomName] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customSource, setCustomSource] = useState("skinparam shadowing false\nskinparam backgroundColor #FFFFFF");
  const [message, setMessage] = useState('Custom styles are saved in this browser only.');

  const handleSaveCustom = () => {
    if (!customName.trim()) {
      setMessage('Name is required for a custom style.');
      return;
    }
    if (!customSource.trim()) {
      setMessage('Style source is required.');
      return;
    }
    const style = createCustomStyle({ name: customName, description: customDescription, source: customSource });
    const nextStyles = loadCustomStyles();
    setCustomStyles(nextStyles);
    setSelectedId(style.id);
    setCustomName('');
    setCustomDescription('');
    setMessage(`Saved browser-local style “${style.name}”.`);
  };

  const handleDeleteCustom = (preset: StudioPreset) => {
    if (!preset.custom) return;
    if (!window.confirm(`Delete custom style “${preset.name}”?`)) return;
    deleteCustomStyle(preset.id);
    const nextStyles = loadCustomStyles();
    setCustomStyles(nextStyles);
    setSelectedId(STYLE_PRESETS[0].id);
    setMessage(`Deleted custom style “${preset.name}”.`);
  };

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal style-studio" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Style Studio <span className="sub">preview, apply, and save browser-local PlantUML styles</span></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="style-studio-grid">
          <section className="style-list" aria-label="Style presets">
            {presets.map(preset => (
              <button key={preset.id} className={`style-card ${preset.id === selected?.id ? 'active' : ''}`} onClick={() => setSelectedId(preset.id)}>
                <span className="badge">{preset.custom ? 'Custom' : 'Preset'}</span>
                <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
              </button>
            ))}
          </section>

          <section className="style-preview" aria-label="Style preview">
            {selected ? (
              <>
                <div className="style-preview-head">
                  <div>
                    <strong>{selected.name}</strong>
                    <small>{selected.description}</small>
                  </div>
                  <div className="style-preview-actions">
                    {selected.custom && <button className="btn sm" onClick={() => handleDeleteCustom(selected)}>Delete</button>}
                    <button className="btn primary sm" onClick={() => onApply(selected)}>Apply style</button>
                  </div>
                </div>
                <pre className="style-code"><code>{selected.block}</code></pre>
              </>
            ) : <p>No style presets available.</p>}
          </section>

          <section className="style-custom" aria-label="Custom style editor">
            <div className="ttl small">Save custom snippet <span className="sub">localStorage only, not server-shared</span></div>
            <label className="field-label">Name<input value={customName} onChange={event => setCustomName(event.target.value)} placeholder="My Team Style" /></label>
            <label className="field-label">Description<input value={customDescription} onChange={event => setCustomDescription(event.target.value)} placeholder="Short note about when to use it" /></label>
            <label className="field-label">PlantUML style source<textarea value={customSource} onChange={event => setCustomSource(event.target.value)} rows={8} /></label>
            <div className="style-custom-footer">
              <small>{message}</small>
              <button className="btn sm" onClick={handleSaveCustom}>Save custom style</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
