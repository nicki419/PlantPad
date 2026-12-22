import { useMemo, useState } from 'react';
import type { PlantPadSettings } from '../settings';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_DOC_SLUG, DOCS, getDoc } from '../lib/docs';
import { OVERVIEW_PATH, docsPath, navigate } from '../lib/router';
import { SettingsModal } from './SettingsModal';
import { ProfileModal } from './ProfileModal';
import { MarkdownViewer } from './MarkdownViewer';
import { OverviewHeader } from './projects/OverviewHeader';

interface Props {
  slug: string | null;
  settings: PlantPadSettings;
  darkMode: boolean;
  onToggleDark: () => void;
  onSettingsChange: (settings: PlantPadSettings) => void;
}

/** Full-page built-in documentation browser backed by `src/content/docs/*.md`. */
export function DocsPage({ slug, settings, darkMode, onToggleDark, onSettingsChange }: Props) {
  const { user } = useAuth();
  const [showSettings, setShowSettings] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  const activeSlug = slug ?? DEFAULT_DOC_SLUG;
  const doc = getDoc(activeSlug);
  // `DOCS` entries are module-level constants, so this stays stable across
  // re-renders and the viewer does not reload the same document.
  const loadDocument = useMemo(() => doc?.load, [doc]);
  const documentPath = `docs/${activeSlug}.md`;

  function follow(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(path);
  }

  return (
    <div className="projects-shell docs-shell">
      <OverviewHeader
        user={user}
        darkMode={darkMode}
        onToggleDark={onToggleDark}
        onOpenProfile={() => setShowProfile(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenProjects={() => navigate(OVERVIEW_PATH)}
        subtitle="docs"
      />
      <div className="docs-layout">
        <nav className="docs-nav" aria-label="Documentation">
          <a
            className="docs-nav-back"
            href={OVERVIEW_PATH}
            onClick={event => follow(event, OVERVIEW_PATH)}
          >
            ← All projects
          </a>
          <ul className="docs-nav-list">
            {DOCS.map(entry => {
              const active = entry.slug === activeSlug;
              const path = docsPath(entry.slug);
              return (
                <li key={entry.slug}>
                  <a
                    className={`docs-nav-link${active ? ' active' : ''}`}
                    href={path}
                    aria-current={active ? 'page' : undefined}
                    onClick={event => follow(event, path)}
                  >
                    {entry.title}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="docs-content">
          <MarkdownViewer path={documentPath} loadDocument={loadDocument} />
        </div>
      </div>
      {showSettings && (
        <SettingsModal settings={settings} onClose={() => setShowSettings(false)} onChange={onSettingsChange} />
      )}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
    </div>
  );
}
