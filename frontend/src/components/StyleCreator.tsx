import { useState } from 'react';
import {
  DEFAULT_PROPERTIES, FONT_OPTIONS, generateSkinparams,
  type StyleProperties,
} from '../lib/styleProperties';
import { StylePreviewPane } from './StylePreviewPane';

interface Props {
  initialSource?: string;
  onSave: (name: string, source: string) => void;
  onCancel: () => void;
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="sc-color-field">
      <input type="color" value={value} onChange={e => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

export function StyleCreator({ initialSource, onSave, onCancel }: Props) {
  const [props, setProps] = useState<StyleProperties>(DEFAULT_PROPERTIES);
  const [name, setName] = useState('');
  const [rawMode, setRawMode] = useState(false);
  const [rawSource, setRawSource] = useState(initialSource ?? '');
  const [selectedTemplate, setSelectedTemplate] = useState('sequence');
  const [activeSection, setActiveSection] = useState<'global' | 'sequence' | 'class' | 'notes'>('global');

  const styleSource = rawMode ? rawSource : generateSkinparams(props);

  function update<K extends keyof StyleProperties>(
    section: K,
    key: keyof StyleProperties[K],
    value: unknown
  ) {
    setProps(p => ({ ...p, [section]: { ...p[section], [key]: value } }));
  }

  function handleSave() {
    if (!name.trim()) return;
    onSave(name.trim(), styleSource);
  }

  return (
    <div className="style-creator">
      <div className="style-creator-left">
        <div className="style-creator-mode-toggle">
          <button className={!rawMode ? 'active' : ''} onClick={() => setRawMode(false)}>Visual</button>
          <button
            className={rawMode ? 'active' : ''}
            onClick={() => { setRawMode(true); setRawSource(styleSource); }}
          >
            Code
          </button>
        </div>

        {rawMode ? (
          <textarea
            className="style-raw-editor"
            value={rawSource}
            onChange={e => setRawSource(e.target.value)}
            rows={20}
            spellCheck={false}
          />
        ) : (
          <>
            <div className="style-section-tabs">
              {(['global', 'sequence', 'class', 'notes'] as const).map(s => (
                <button
                  key={s}
                  className={activeSection === s ? 'active' : ''}
                  onClick={() => setActiveSection(s)}
                >
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>

            {activeSection === 'global' && (
              <div className="style-section">
                <ColorField label="Background" value={props.global.backgroundColor} onChange={v => update('global', 'backgroundColor', v)} />
                <ColorField label="Arrow color" value={props.global.arrowColor} onChange={v => update('global', 'arrowColor', v)} />
                <label className="style-select-field">
                  Font
                  <select value={props.global.fontName} onChange={e => update('global', 'fontName', e.target.value)}>
                    {FONT_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                </label>
                <label className="style-number-field">
                  Font size
                  <input
                    type="number"
                    min={8}
                    max={24}
                    value={props.global.fontSize}
                    onChange={e => update('global', 'fontSize', Number(e.target.value))}
                  />
                </label>
                <label className="style-number-field">
                  Arrow thickness
                  <input
                    type="number"
                    min={1}
                    max={5}
                    step={0.5}
                    value={props.global.arrowThickness}
                    onChange={e => update('global', 'arrowThickness', Number(e.target.value))}
                  />
                </label>
                <label className="style-toggle-field">
                  <input
                    type="checkbox"
                    checked={props.global.shadowing}
                    onChange={e => update('global', 'shadowing', e.target.checked)}
                  />
                  Shadows
                </label>
                <label className="style-select-field">
                  Line type
                  <select
                    value={props.global.lineType}
                    onChange={e => update('global', 'lineType', e.target.value as StyleProperties['global']['lineType'])}
                  >
                    <option value="">Default</option>
                    <option value="ortho">Orthogonal</option>
                    <option value="polyline">Polyline</option>
                  </select>
                </label>
              </div>
            )}

            {activeSection === 'sequence' && (
              <div className="style-section">
                <ColorField label="Participant background" value={props.sequence.participantBg} onChange={v => update('sequence', 'participantBg', v)} />
                <ColorField label="Participant border" value={props.sequence.participantBorder} onChange={v => update('sequence', 'participantBorder', v)} />
                <ColorField label="Actor background" value={props.sequence.actorBg} onChange={v => update('sequence', 'actorBg', v)} />
                <ColorField label="Arrow color" value={props.sequence.arrowColor} onChange={v => update('sequence', 'arrowColor', v)} />
                <ColorField label="Lifeline border" value={props.sequence.lifelineBorder} onChange={v => update('sequence', 'lifelineBorder', v)} />
                <ColorField label="Divider background" value={props.sequence.dividerBg} onChange={v => update('sequence', 'dividerBg', v)} />
              </div>
            )}

            {activeSection === 'class' && (
              <div className="style-section">
                <ColorField label="Class background" value={props.classdiagram.classBg} onChange={v => update('classdiagram', 'classBg', v)} />
                <ColorField label="Class border" value={props.classdiagram.classBorder} onChange={v => update('classdiagram', 'classBorder', v)} />
                <ColorField label="Class header" value={props.classdiagram.classHeaderBg} onChange={v => update('classdiagram', 'classHeaderBg', v)} />
                <ColorField label="Interface background" value={props.classdiagram.interfaceBg} onChange={v => update('classdiagram', 'interfaceBg', v)} />
                <ColorField label="Abstract class background" value={props.classdiagram.abstractBg} onChange={v => update('classdiagram', 'abstractBg', v)} />
              </div>
            )}

            {activeSection === 'notes' && (
              <div className="style-section">
                <ColorField label="Note background" value={props.notes.noteBg} onChange={v => update('notes', 'noteBg', v)} />
                <ColorField label="Note border" value={props.notes.noteBorder} onChange={v => update('notes', 'noteBorder', v)} />
              </div>
            )}
          </>
        )}

        <div className="style-creator-footer">
          <label className="field-label">
            Style name
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="My Team Style"
            />
          </label>
          <div className="style-creator-actions">
            <button className="btn sm" onClick={onCancel}>Cancel</button>
            <button className="btn primary sm" onClick={handleSave} disabled={!name.trim()}>
              Save style
            </button>
          </div>
        </div>
      </div>

      <StylePreviewPane
        styleSource={styleSource}
        selectedTemplate={selectedTemplate}
        onSelectTemplate={setSelectedTemplate}
      />
    </div>
  );
}
