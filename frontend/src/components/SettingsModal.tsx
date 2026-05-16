import type { PlantPadSettings } from '../settings';

export function SettingsModal({ settings, onClose, onChange }: { settings: PlantPadSettings; onClose: () => void; onChange: (settings: PlantPadSettings) => void }) {
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Settings <span className="sub">stored in this browser</span></div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="settings-grid">
          <label className="setting-row">
            <span>Render mode</span>
            <select value={settings.renderMode} onChange={event => onChange({ ...settings, renderMode: event.target.value as PlantPadSettings['renderMode'] })}>
              <option value="live">Live</option>
              <option value="manual">Manual</option>
            </select>
          </label>
          <label className="setting-row">
            <span>Autosave drafts</span>
            <input type="checkbox" checked={settings.autosave} onChange={event => onChange({ ...settings, autosave: event.target.checked })} />
          </label>
          <label className="setting-row">
            <span>Default export</span>
            <select value={settings.defaultExport} onChange={event => onChange({ ...settings, defaultExport: event.target.value as PlantPadSettings['defaultExport'] })}>
              <option value="svg">SVG</option>
              <option value="png">PNG</option>
              <option value="pdf">PDF</option>
              <option value="tex">PGF/TikZ (.tex)</option>
            </select>
          </label>
          <label className="setting-row">
            <span>Planty AI placement</span>
            <select value={settings.plantyMode} onChange={event => onChange({ ...settings, plantyMode: event.target.value as PlantPadSettings['plantyMode'] })}>
              <option value="sidebar">Docked sidebar</option>
              <option value="floating">Floating panel</option>
            </select>
          </label>
        </div>
        <div className="modal-foot"><button className="btn solid" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
