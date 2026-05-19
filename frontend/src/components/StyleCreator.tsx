import { useMemo, useState } from 'react';
import {
  FONT_OPTIONS,
  defaultStyleModel, parseStyleSource, emitStyleSource,
  type StyleModel, type StyleProperties,
} from '../lib/styleProperties';
import { StylePreviewPane } from './StylePreviewPane';

interface Props {
  initialSource?: string;
  onSave: (name: string, source: string) => void;
  onCancel: () => void;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void; }) {
  return (
    <label className="sc-color-field">
      <input type="color" value={value} onChange={e => onChange(e.target.value)} />
      <span>{label}</span>
      <input
        className="sc-color-hex"
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        spellCheck={false}
      />
    </label>
  );
}

function NumField({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; }) {
  return (
    <label className="style-number-field">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; }) {
  return (
    <label className="style-select-field">
      <span>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value as T)}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void; }) {
  return (
    <label className="style-toggle-field">
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

type SectionKey = 'global' | 'sequence' | 'classdiagram' | 'activity' | 'component' | 'state' | 'usecase' | 'notes';
const SECTION_LABELS: Record<SectionKey, string> = {
  global: 'Global', sequence: 'Sequence', classdiagram: 'Class', activity: 'Activity',
  component: 'Component', state: 'State', usecase: 'Use Case', notes: 'Notes',
};

export function StyleCreator({ initialSource, onSave, onCancel }: Props) {
  // Single source of truth. Both Visual and Code modes read/write this. The
  // textarea buffer (rawText) is only the in-progress text while the user is
  // editing in Code mode — on switch back to Visual we parse it into `model`
  // (or surface a banner if parsing fails) so edits don't silently vanish.
  const [model, setModel] = useState<StyleModel>(() =>
    initialSource ? parseStyleSource(initialSource) : defaultStyleModel()
  );
  const [rawText, setRawText] = useState<string | null>(() =>
    initialSource ? emitStyleSource(parseStyleSource(initialSource)) : null
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState('sequence');
  const [section, setSection] = useState<SectionKey>('global');

  const rawMode = rawText !== null;
  const props = model.props;
  // The text we render / preview / save. In code mode we trust the buffer
  // (so the user's invalid in-progress edits survive a preview render); in
  // visual mode it's freshly emitted from the model.
  const styleSource = useMemo(
    () => (rawText !== null ? rawText : emitStyleSource(model)),
    [rawText, model],
  );

  function update<K extends keyof StyleProperties>(s: K, key: keyof StyleProperties[K], value: unknown) {
    setModel(m => ({ ...m, props: { ...m.props, [s]: { ...m.props[s], [key]: value } } }));
  }

  function switchToVisual() {
    if (rawText === null) return;
    // Re-parse the buffer so any Code-mode edits land in the model. If the
    // user typed something we can't parse at all, keep the prior model and
    // surface a banner — never blank their work.
    try {
      const next = parseStyleSource(rawText);
      setModel(next);
      setRawText(null);
      setParseError(null);
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'Could not parse — switching to Visual using the last good model.');
      setRawText(null);
    }
  }

  function switchToCode() {
    if (rawText !== null) return;
    setRawText(emitStyleSource(model));
    setParseError(null);
  }

  function handleSave() {
    if (!name.trim()) return;
    onSave(name.trim(), styleSource);
  }

  function handleReset() {
    const fresh = defaultStyleModel();
    setModel(fresh);
    if (rawText !== null) setRawText(emitStyleSource(fresh));
    setParseError(null);
  }

  const fontOptions = FONT_OPTIONS.map(f => ({ value: f, label: f }));
  const lineTypeOptions = [
    { value: '', label: 'Default' },
    { value: 'ortho', label: 'Orthogonal' },
    { value: 'polyline', label: 'Polyline' },
  ] as const;
  const packageStyleOptions = [
    { value: '', label: 'Default' },
    { value: 'rectangle', label: 'Rectangle' },
    { value: 'folder', label: 'Folder' },
    { value: 'frame', label: 'Frame' },
    { value: 'cloud', label: 'Cloud' },
    { value: 'node', label: 'Node' },
  ] as const;

  return (
    <div className="style-creator">
      <div className="style-creator-left">
        <div className="style-creator-mode-toggle">
          <button className={!rawMode ? 'active' : ''} onClick={switchToVisual}>Visual</button>
          <button className={rawMode ? 'active' : ''} onClick={switchToCode}>Code</button>
        </div>

        {parseError && (
          <div className="style-parse-error" role="alert" style={{
            margin: '0.4rem 0', padding: '0.5rem 0.75rem',
            background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: 6,
            color: '#991B1B', fontSize: 12,
          }}>
            {parseError}
          </div>
        )}

        {rawMode ? (
          <textarea
            className="style-raw-editor"
            value={rawText ?? ''}
            onChange={e => setRawText(e.target.value)}
            rows={20}
            spellCheck={false}
          />
        ) : (
          <>
            <div className="style-section-tabs">
              {(Object.keys(SECTION_LABELS) as SectionKey[]).map(s => (
                <button key={s} className={section === s ? 'active' : ''} onClick={() => setSection(s)}>
                  {SECTION_LABELS[s]}
                </button>
              ))}
            </div>

            <div className="style-section">
              {section === 'global' && (
                <>
                  <ColorField label="Background" value={props.global.backgroundColor} onChange={v => update('global', 'backgroundColor', v)} />
                  <ColorField label="Default font color" value={props.global.fontColor} onChange={v => update('global', 'fontColor', v)} />
                  <ColorField label="Default border color" value={props.global.defaultBorderColor} onChange={v => update('global', 'defaultBorderColor', v)} />
                  <ColorField label="Arrow color (fallback)" value={props.global.arrowColor} onChange={v => update('global', 'arrowColor', v)} />
                  <ColorField label="Arrow font color" value={props.global.arrowFontColor} onChange={v => update('global', 'arrowFontColor', v)} />
                  <ColorField label="Title font color" value={props.global.titleFontColor} onChange={v => update('global', 'titleFontColor', v)} />
                  <SelectField label="Font" value={props.global.fontName} options={fontOptions} onChange={v => update('global', 'fontName', v)} />
                  <NumField label="Default font size" value={props.global.fontSize} onChange={v => update('global', 'fontSize', v)} min={8} max={32} />
                  <NumField label="Title font size" value={props.global.titleFontSize} onChange={v => update('global', 'titleFontSize', v)} min={10} max={48} />
                  <NumField label="Arrow font size" value={props.global.arrowFontSize} onChange={v => update('global', 'arrowFontSize', v)} min={6} max={24} />
                  <NumField label="Arrow thickness" value={props.global.arrowThickness} onChange={v => update('global', 'arrowThickness', v)} min={0.5} max={6} step={0.5} />
                  <NumField label="Round corner" value={props.global.roundCorner} onChange={v => update('global', 'roundCorner', v)} min={0} max={32} />
                  <NumField label="Padding" value={props.global.padding} onChange={v => update('global', 'padding', v)} min={0} max={32} />
                  <NumField label="Node separation" value={props.global.nodesep} onChange={v => update('global', 'nodesep', v)} min={0} max={200} step={5} />
                  <NumField label="Rank separation" value={props.global.ranksep} onChange={v => update('global', 'ranksep', v)} min={0} max={200} step={5} />
                  <SelectField label="Line type" value={props.global.lineType} options={lineTypeOptions} onChange={v => update('global', 'lineType', v)} />
                  <Toggle label="Shadows" value={props.global.shadowing} onChange={v => update('global', 'shadowing', v)} />
                </>
              )}

              {section === 'sequence' && (
                <>
                  <ColorField label="Participant background" value={props.sequence.participantBg} onChange={v => update('sequence', 'participantBg', v)} />
                  <ColorField label="Participant border" value={props.sequence.participantBorder} onChange={v => update('sequence', 'participantBorder', v)} />
                  <ColorField label="Participant font color" value={props.sequence.participantFontColor} onChange={v => update('sequence', 'participantFontColor', v)} />
                  <ColorField label="Actor background" value={props.sequence.actorBg} onChange={v => update('sequence', 'actorBg', v)} />
                  <ColorField label="Actor border" value={props.sequence.actorBorder} onChange={v => update('sequence', 'actorBorder', v)} />
                  <ColorField label="Actor font color" value={props.sequence.actorFontColor} onChange={v => update('sequence', 'actorFontColor', v)} />
                  <ColorField label="Arrow color" value={props.sequence.arrowColor} onChange={v => update('sequence', 'arrowColor', v)} />
                  <ColorField label="Arrow font color" value={props.sequence.arrowFontColor} onChange={v => update('sequence', 'arrowFontColor', v)} />
                  <NumField label="Arrow font size" value={props.sequence.arrowFontSize} onChange={v => update('sequence', 'arrowFontSize', v)} min={8} max={24} />
                  <ColorField label="Lifeline border" value={props.sequence.lifelineBorder} onChange={v => update('sequence', 'lifelineBorder', v)} />
                  <ColorField label="Lifeline background" value={props.sequence.lifelineBackground} onChange={v => update('sequence', 'lifelineBackground', v)} />
                  <ColorField label="Group background" value={props.sequence.groupBg} onChange={v => update('sequence', 'groupBg', v)} />
                  <ColorField label="Group border" value={props.sequence.groupBorder} onChange={v => update('sequence', 'groupBorder', v)} />
                  <ColorField label="Group header font" value={props.sequence.groupHeaderFontColor} onChange={v => update('sequence', 'groupHeaderFontColor', v)} />
                  <ColorField label="Divider background" value={props.sequence.dividerBg} onChange={v => update('sequence', 'dividerBg', v)} />
                  <ColorField label="Divider border" value={props.sequence.dividerBorder} onChange={v => update('sequence', 'dividerBorder', v)} />
                  <ColorField label="Box background" value={props.sequence.boxBg} onChange={v => update('sequence', 'boxBg', v)} />
                  <ColorField label="Box border" value={props.sequence.boxBorder} onChange={v => update('sequence', 'boxBorder', v)} />
                </>
              )}

              {section === 'classdiagram' && (
                <>
                  <ColorField label="Class background" value={props.classdiagram.classBg} onChange={v => update('classdiagram', 'classBg', v)} />
                  <ColorField label="Class border" value={props.classdiagram.classBorder} onChange={v => update('classdiagram', 'classBorder', v)} />
                  <ColorField label="Class font" value={props.classdiagram.classFontColor} onChange={v => update('classdiagram', 'classFontColor', v)} />
                  <ColorField label="Class header background" value={props.classdiagram.classHeaderBg} onChange={v => update('classdiagram', 'classHeaderBg', v)} />
                  <NumField label="Attribute font size" value={props.classdiagram.classAttributeFontSize} onChange={v => update('classdiagram', 'classAttributeFontSize', v)} min={8} max={24} />
                  <ColorField label="Attribute font color" value={props.classdiagram.classAttributeFontColor} onChange={v => update('classdiagram', 'classAttributeFontColor', v)} />
                  <ColorField label="Interface background" value={props.classdiagram.interfaceBg} onChange={v => update('classdiagram', 'interfaceBg', v)} />
                  <ColorField label="Interface border" value={props.classdiagram.interfaceBorder} onChange={v => update('classdiagram', 'interfaceBorder', v)} />
                  <ColorField label="Abstract background" value={props.classdiagram.abstractBg} onChange={v => update('classdiagram', 'abstractBg', v)} />
                  <ColorField label="Abstract border" value={props.classdiagram.abstractBorder} onChange={v => update('classdiagram', 'abstractBorder', v)} />
                  <ColorField label="Enum background" value={props.classdiagram.enumBg} onChange={v => update('classdiagram', 'enumBg', v)} />
                  <ColorField label="Enum border" value={props.classdiagram.enumBorder} onChange={v => update('classdiagram', 'enumBorder', v)} />
                  <ColorField label="Arrow color" value={props.classdiagram.arrowColor} onChange={v => update('classdiagram', 'arrowColor', v)} />
                  <ColorField label="Arrow font color" value={props.classdiagram.arrowFontColor} onChange={v => update('classdiagram', 'arrowFontColor', v)} />
                  <ColorField label="Package background" value={props.classdiagram.packageBg} onChange={v => update('classdiagram', 'packageBg', v)} />
                  <ColorField label="Package border" value={props.classdiagram.packageBorder} onChange={v => update('classdiagram', 'packageBorder', v)} />
                  <ColorField label="Stereotype A (annotation)" value={props.classdiagram.stereotypeABg} onChange={v => update('classdiagram', 'stereotypeABg', v)} />
                  <ColorField label="Stereotype C (class)" value={props.classdiagram.stereotypeCBg} onChange={v => update('classdiagram', 'stereotypeCBg', v)} />
                  <ColorField label="Stereotype E (enum)" value={props.classdiagram.stereotypeEBg} onChange={v => update('classdiagram', 'stereotypeEBg', v)} />
                  <ColorField label="Stereotype I (interface)" value={props.classdiagram.stereotypeIBg} onChange={v => update('classdiagram', 'stereotypeIBg', v)} />
                </>
              )}

              {section === 'activity' && (
                <>
                  <ColorField label="Activity background" value={props.activity.bg} onChange={v => update('activity', 'bg', v)} />
                  <ColorField label="Activity border" value={props.activity.border} onChange={v => update('activity', 'border', v)} />
                  <ColorField label="Activity font color" value={props.activity.fontColor} onChange={v => update('activity', 'fontColor', v)} />
                  <ColorField label="Diamond background" value={props.activity.diamondBg} onChange={v => update('activity', 'diamondBg', v)} />
                  <ColorField label="Diamond border" value={props.activity.diamondBorder} onChange={v => update('activity', 'diamondBorder', v)} />
                  <ColorField label="Diamond font color" value={props.activity.diamondFontColor} onChange={v => update('activity', 'diamondFontColor', v)} />
                  <ColorField label="Start color" value={props.activity.startColor} onChange={v => update('activity', 'startColor', v)} />
                  <ColorField label="End color" value={props.activity.endColor} onChange={v => update('activity', 'endColor', v)} />
                  <ColorField label="Bar color" value={props.activity.barColor} onChange={v => update('activity', 'barColor', v)} />
                  <ColorField label="Arrow color" value={props.activity.arrowColor} onChange={v => update('activity', 'arrowColor', v)} />
                  <ColorField label="Arrow font color" value={props.activity.arrowFontColor} onChange={v => update('activity', 'arrowFontColor', v)} />
                </>
              )}

              {section === 'component' && (
                <>
                  <ColorField label="Component background" value={props.component.componentBg} onChange={v => update('component', 'componentBg', v)} />
                  <ColorField label="Component border" value={props.component.componentBorder} onChange={v => update('component', 'componentBorder', v)} />
                  <ColorField label="Component font color" value={props.component.componentFontColor} onChange={v => update('component', 'componentFontColor', v)} />
                  <ColorField label="Package background" value={props.component.packageBg} onChange={v => update('component', 'packageBg', v)} />
                  <ColorField label="Package border" value={props.component.packageBorder} onChange={v => update('component', 'packageBorder', v)} />
                  <SelectField label="Package style" value={props.component.packageStyle} options={packageStyleOptions} onChange={v => update('component', 'packageStyle', v)} />
                  <ColorField label="Interface background" value={props.component.interfaceBg} onChange={v => update('component', 'interfaceBg', v)} />
                  <ColorField label="Interface border" value={props.component.interfaceBorder} onChange={v => update('component', 'interfaceBorder', v)} />
                  <ColorField label="Database background" value={props.component.databaseBg} onChange={v => update('component', 'databaseBg', v)} />
                  <ColorField label="Database border" value={props.component.databaseBorder} onChange={v => update('component', 'databaseBorder', v)} />
                  <ColorField label="Cloud background" value={props.component.cloudBg} onChange={v => update('component', 'cloudBg', v)} />
                  <ColorField label="Cloud border" value={props.component.cloudBorder} onChange={v => update('component', 'cloudBorder', v)} />
                  <ColorField label="Node background" value={props.component.nodeBg} onChange={v => update('component', 'nodeBg', v)} />
                  <ColorField label="Node border" value={props.component.nodeBorder} onChange={v => update('component', 'nodeBorder', v)} />
                </>
              )}

              {section === 'state' && (
                <>
                  <ColorField label="State background" value={props.state.stateBg} onChange={v => update('state', 'stateBg', v)} />
                  <ColorField label="State border" value={props.state.stateBorder} onChange={v => update('state', 'stateBorder', v)} />
                  <ColorField label="State font color" value={props.state.stateFontColor} onChange={v => update('state', 'stateFontColor', v)} />
                  <ColorField label="Start color" value={props.state.startColor} onChange={v => update('state', 'startColor', v)} />
                  <ColorField label="End color" value={props.state.endColor} onChange={v => update('state', 'endColor', v)} />
                  <ColorField label="Arrow color" value={props.state.arrowColor} onChange={v => update('state', 'arrowColor', v)} />
                </>
              )}

              {section === 'usecase' && (
                <>
                  <ColorField label="Actor background" value={props.usecase.actorBg} onChange={v => update('usecase', 'actorBg', v)} />
                  <ColorField label="Actor border" value={props.usecase.actorBorder} onChange={v => update('usecase', 'actorBorder', v)} />
                  <ColorField label="Use case background" value={props.usecase.usecaseBg} onChange={v => update('usecase', 'usecaseBg', v)} />
                  <ColorField label="Use case border" value={props.usecase.usecaseBorder} onChange={v => update('usecase', 'usecaseBorder', v)} />
                  <ColorField label="Use case font" value={props.usecase.usecaseFontColor} onChange={v => update('usecase', 'usecaseFontColor', v)} />
                  <ColorField label="Arrow color" value={props.usecase.arrowColor} onChange={v => update('usecase', 'arrowColor', v)} />
                </>
              )}

              {section === 'notes' && (
                <>
                  <ColorField label="Note background" value={props.notes.bg} onChange={v => update('notes', 'bg', v)} />
                  <ColorField label="Note border" value={props.notes.border} onChange={v => update('notes', 'border', v)} />
                  <ColorField label="Note font color" value={props.notes.fontColor} onChange={v => update('notes', 'fontColor', v)} />
                  <NumField label="Note font size" value={props.notes.fontSize} onChange={v => update('notes', 'fontSize', v)} min={8} max={24} />
                </>
              )}
            </div>
          </>
        )}

        <div className="style-creator-footer">
          <label className="field-label">
            Style name
            <input value={name} onChange={e => setName(e.target.value)} placeholder="My Team Style" />
          </label>
          <div className="style-creator-actions">
            <button className="btn sm" onClick={handleReset} title="Reset to defaults">Reset</button>
            <button className="btn sm" onClick={onCancel}>Cancel</button>
            <button className="btn primary sm" onClick={handleSave} disabled={!name.trim()}>Save style</button>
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
