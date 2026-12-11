import { useMemo, useState } from 'react';
import type { ServerStyle, StyleClass, StyleDeclaration } from '../api/client';
import { makeId } from '../lib/ids';
import {
  STYLE_CLASS_PROPERTIES, STYLE_CLASS_SCOPES, classDefinitionWarnings,
  newStyleClass, normaliseStyleClassName, validateStyleClasses,
} from '../lib/styleClassEditor';
import {
  DEFAULT_PROPERTIES, FONT_OPTIONS, generateStyleSheet,
  type StyleProperties,
} from '../lib/styleProperties';
import { StylePreviewPane } from './StylePreviewPane';

interface Props {
  initialSource?: string;
  initialStyle?: Pick<ServerStyle, 'name' | 'description' | 'source' | 'classes'>;
  saving: boolean;
  saveError: string;
  onSave: (name: string, source: string, description: string, classes: StyleClass[]) => void;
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

type DeclarationDraft = StyleDeclaration & { id: string; custom: boolean };
type ClassDraft = Omit<StyleClass, 'declarations'> & { id: string; declarations: DeclarationDraft[] };

function declarationDraft(declaration: StyleDeclaration): DeclarationDraft {
  return { ...declaration, id: makeId(), custom: !STYLE_CLASS_PROPERTIES.some(p => p === declaration.property) };
}

function classDraft(styleClass: StyleClass): ClassDraft {
  return { ...styleClass, id: makeId(), declarations: styleClass.declarations.map(declarationDraft) };
}

const STARTER_DECLARATION: StyleDeclaration = { property: 'BackgroundColor', value: '#FDE68A' };

function ClassesEditor({ drafts, onChange, errors, warnings }: {
  drafts: ClassDraft[];
  onChange: (drafts: ClassDraft[]) => void;
  errors: string[];
  warnings: string[];
}) {
  function updateClass(draft: ClassDraft, updates: Partial<ClassDraft>) {
    onChange(drafts.map(c => c.id === draft.id ? { ...c, ...updates } : c));
  }

  function updateRow(draft: ClassDraft, row: DeclarationDraft, updates: Partial<DeclarationDraft>) {
    updateClass(draft, { declarations: draft.declarations.map(d => d.id === row.id ? { ...d, ...updates } : d) });
  }

  function addClass() {
    const names = new Set(drafts.map(c => normaliseStyleClassName(c.name)));
    let n = 1;
    while (names.has(`class-${n}`)) n++;
    const next = newStyleClass(`class-${n}`);
    next.declarations = [STARTER_DECLARATION];
    onChange([...drafts, classDraft(next)]);
  }

  return (
    <div className="sc-classes-editor">
      {!!errors.length && <ul className="sc-class-errors">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      {!!warnings.length && <p className="sc-class-warnings">Warnings: {warnings.join('; ')}</p>}
      {drafts.map((draft, index) => (
        <section className="sc-class-card" key={draft.id} aria-label={`Class ${index + 1}`}>
          <div className="sc-class-heading">
            <label className="field-label">Class name
              <input value={draft.name} onChange={e => updateClass(draft, { name: e.target.value })}
                onBlur={() => updateClass(draft, { name: normaliseStyleClassName(draft.name) })} spellCheck={false} />
            </label>
            <button type="button" className="btn sm danger" onClick={() => onChange(drafts.filter(c => c.id !== draft.id))}>Delete class</button>
          </div>
          <label className="field-label">Description (optional)
            <input value={draft.description ?? ''} onChange={e => updateClass(draft, { description: e.target.value || undefined })} />
          </label>
          {draft.declarations.map((row, i) => (
            <div className="sc-declaration-row" key={row.id}>
              <div className="sc-declaration-property">
                <select aria-label={`Declaration ${i + 1} property`} value={row.custom ? '' : row.property} onChange={e => {
                  const property = e.target.value;
                  updateRow(draft, row, { property, custom: !property });
                }}>
                  {STYLE_CLASS_PROPERTIES.map(property => <option key={property}>{property}</option>)}
                  <option value="">Other…</option>
                </select>
                {row.custom && <input aria-label={`Declaration ${i + 1} custom property`} value={row.property} placeholder="Property"
                  onChange={e => updateRow(draft, row, { property: e.target.value })} spellCheck={false} />}
              </div>
              <input aria-label={`Declaration ${i + 1} value`} value={row.value} onChange={e => updateRow(draft, row, { value: e.target.value })} placeholder="Value" />
              <button type="button" className="btn sm danger" aria-label={`Delete declaration ${i + 1}`}
                onClick={() => updateClass(draft, { declarations: draft.declarations.filter(d => d.id !== row.id) })}>×</button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => updateClass(draft, {
            declarations: [...draft.declarations, declarationDraft({ property: 'LineColor', value: '' })],
          })}>+ Add declaration</button>
          <fieldset className="sc-class-scopes">
            <legend>Scopes (none = all)</legend>
            {STYLE_CLASS_SCOPES.map(({ value, label }) => {
              const scopes = draft.scopes ?? [];
              const checked = scopes.some(scope => scope.toLowerCase() === value.toLowerCase());
              return <label key={value} className="inline-check">
                <input type="checkbox" checked={checked} onChange={e => updateClass(draft, {
                  scopes: e.target.checked ? [...scopes, value] : scopes.filter(scope => scope.toLowerCase() !== value.toLowerCase()),
                })} />
                {label}
              </label>;
            })}
          </fieldset>
        </section>
      ))}
      <button type="button" className="btn sm" onClick={addClass}>+ Add class</button>
    </div>
  );
}

export function StyleCreator({ initialSource, initialStyle, saving, saveError, onSave, onCancel }: Props) {
  const [props, setProps] = useState<StyleProperties>(DEFAULT_PROPERTIES);
  const [name, setName] = useState(initialStyle?.name ?? '');
  const [description, setDescription] = useState(initialStyle?.description ?? '');
  const [drafts, setDrafts] = useState(() => (initialStyle?.classes ?? []).map(classDraft));
  const [classesOpen, setClassesOpen] = useState(false);
  const startingSource = initialStyle?.source ?? initialSource;
  // A class-only style starts in Code mode with an intentionally empty source.
  const [rawMode, setRawMode] = useState(startingSource !== undefined);
  const [rawSource, setRawSource] = useState(startingSource ?? '');
  const [selectedTemplate, setSelectedTemplate] = useState('sequence');
  const [section, setSection] = useState<SectionKey>('global');

  const styleSource = rawMode ? rawSource : generateStyleSheet(props);
  const classes = useMemo<StyleClass[]>(() => drafts.map(({ name, description, scopes, declarations }) => ({
    name: normaliseStyleClassName(name), description, scopes, declarations: declarations.map(({ property, value }) => ({ property, value })),
  })), [drafts]);
  const errors = validateStyleClasses(classes);
  const warnings = classDefinitionWarnings(classes);

  function update<K extends keyof StyleProperties>(s: K, key: keyof StyleProperties[K], value: unknown) {
    setProps(p => ({ ...p, [s]: { ...p[s], [key]: value } }));
  }

  function handleSave() {
    if (!name.trim() || errors.length || saving) return;
    onSave(name.trim(), styleSource, description.trim(), classes);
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
      <div className="style-creator-left" inert={saving}>
        <div className="style-creator-mode-toggle">
          {/* Visual generates a fresh sheet; it cannot round-trip arbitrary saved source. */}
          {!initialStyle && (
            <button className={!classesOpen && !rawMode ? 'active' : ''} onClick={() => { setClassesOpen(false); setRawMode(false); }}>Visual</button>
          )}
          <button className={classesOpen ? 'active' : ''} onClick={() => setClassesOpen(true)}>Classes</button>
          <button className={!classesOpen && rawMode ? 'active' : ''} onClick={() => {
            setClassesOpen(false);
            if (!rawMode) { setRawMode(true); setRawSource(styleSource); }
          }}>Code</button>
        </div>

        {classesOpen ? (
          <ClassesEditor drafts={drafts} onChange={setDrafts} errors={errors} warnings={warnings} />
        ) : rawMode ? (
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
          <label className="field-label">
            Description (optional)
            <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Short note for the library" />
          </label>
          {saveError && <small className="error" role="alert">{saveError}</small>}
          <div className="style-creator-actions">
            {!initialStyle && <button className="btn sm" onClick={() => setProps(DEFAULT_PROPERTIES)} title="Reset to defaults">Reset</button>}
            <button className="btn sm" onClick={onCancel} disabled={saving}>Cancel</button>
            <button className="btn primary sm" onClick={handleSave} disabled={!name.trim() || !!errors.length || saving}>
              {saving ? 'Saving…' : initialStyle ? 'Save changes' : 'Save style'}
            </button>
          </div>
        </div>
      </div>

      <StylePreviewPane
        styleSource={styleSource}
        classes={classes}
        selectedTemplate={selectedTemplate}
        onSelectTemplate={setSelectedTemplate}
      />
    </div>
  );
}
