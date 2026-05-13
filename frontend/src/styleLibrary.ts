export interface CustomStylePreset {
  id: string;
  name: string;
  description: string;
  source: string;
}

const CUSTOM_STYLES_KEY = 'plantpad:custom-styles';

type NewCustomStyle = Omit<CustomStylePreset, 'id'> & { id?: string };

export function loadCustomStyles(): CustomStylePreset[] {
  try {
    const raw = getStorage()?.getItem(CUSTOM_STYLES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCustomStylePreset);
  } catch {
    return [];
  }
}

export function saveCustomStyles(styles: CustomStylePreset[]): void {
  getStorage()?.setItem(CUSTOM_STYLES_KEY, JSON.stringify(styles.filter(isCustomStylePreset)));
}

export function createCustomStyle(style: NewCustomStyle): CustomStylePreset {
  const nextStyle: CustomStylePreset = {
    id: style.id?.trim() || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: style.name.trim(),
    description: style.description.trim(),
    source: style.source.trim(),
  };
  const styles = loadCustomStyles().filter(existing => existing.id !== nextStyle.id);
  saveCustomStyles([...styles, nextStyle]);
  return nextStyle;
}

export function deleteCustomStyle(id: string): void {
  saveCustomStyles(loadCustomStyles().filter(style => style.id !== id));
}

function getStorage(): Storage | undefined {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return globalThis.localStorage;
}

function isCustomStylePreset(value: unknown): value is CustomStylePreset {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.description === 'string'
    && typeof candidate.source === 'string'
    && candidate.id.trim().length > 0
    && candidate.name.trim().length > 0
    && candidate.source.trim().length > 0;
}
