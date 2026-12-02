import type { RenderMode } from './types';
import type { StyleClass } from './api/client';

const SETTINGS_KEY = 'plantpad.settings.v1';

export interface PlantPadSettings {
  renderMode: RenderMode;
  autosave: boolean;
  defaultExport: 'svg' | 'png' | 'pdf' | 'tex';
  sidebarVisible: boolean;
  splitPercent: number;
  globalStyleId?: string;
  globalStyleSource?: string;
  globalStyleClasses?: StyleClass[];
}

export const DEFAULT_SETTINGS: PlantPadSettings = {
  renderMode: 'live',
  autosave: true,
  defaultExport: 'svg',
  sidebarVisible: true,
  splitPercent: 50,
};

export function loadSettings(): PlantPadSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: PlantPadSettings): void {
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
