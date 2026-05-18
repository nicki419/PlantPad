import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { lintGutter, lintKeymap } from '@codemirror/lint';
import { plantumlLanguage, plantumlHighlighting, plantumlFolding } from '../editor/plantumlLanguage';
import { plantumlAutocomplete } from '../editor/plantumlCompletions';
import { plantumlHover } from '../editor/plantumlHover';
import { plantumlLinter, registerLintEditor } from '../editor/plantumlLint';

interface EditorPaneProps {
  source: string;
  path: string;
  dirty: boolean;
  onChange: (source: string) => void;
  onSave: () => void;
  maximized: boolean;
  onMaximize: () => void;
}

const themeCompartment = new Compartment();

function plantPadTheme() {
  return EditorView.theme({
    '&': { height: '100%', backgroundColor: 'var(--editor-bg)', color: 'var(--text)', fontSize: '12px', fontFamily: 'var(--font-mono)' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
    '.cm-content': { padding: '14px 0' },
    '.cm-line': { padding: '0 16px' },
    '.cm-gutters': { backgroundColor: '#f5f1e8', color: 'var(--text-3)', borderRight: '1px solid var(--border)' },
    '.cm-activeLine': { backgroundColor: 'rgba(194, 65, 12, 0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(194, 65, 12, 0.08)', color: 'var(--accent)' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'rgba(194, 65, 12, 0.18)' },
  });
}

export const EditorPane = forwardRef<{ insertAtCursor: (text: string) => void }, EditorPaneProps>(
  ({ source, path, dirty, onChange, onSave, maximized, onMaximize }, ref) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;

    useImperativeHandle(ref, () => ({
      insertAtCursor: (text: string) => {
        const view = viewRef.current;
        if (!view) return;
        const { from } = view.state.selection.main;
        view.dispatch({ changes: { from, insert: text } });
        view.focus();
      },
    }), []);

    const saveKeymap = useMemo(() => keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { onSaveRef.current(); return true; } }]), []);

    // Per-file EditorState cache. CodeMirror's history is part of the state,
    // so swapping the entire state on tab switch gives each tab its own
    // independent undo/redo stack — Ctrl+Z in one file never reaches into
    // another file's edits. Cleared when EditorPane unmounts.
    const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
    const currentPathRef = useRef<string>('');

    // Build a fresh state for a given doc. Factored so we can call it both
    // on initial mount and when opening a tab we haven't seen before. The
    // extensions list is the single source of truth for what features are
    // wired into the editor.
    const buildState = useMemo(() => (doc: string) => EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        foldGutter(),
        lintGutter(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlightSelectionMatches(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        plantumlLanguage,
        plantumlHighlighting,
        plantumlFolding,
        plantumlAutocomplete,
        plantumlHover,
        plantumlLinter,
        themeCompartment.of(plantPadTheme()),
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        saveKeymap,
        EditorView.updateListener.of(update => { if (update.docChanged) onChangeRef.current(update.state.doc.toString()); }),
      ],
    }), [saveKeymap]);

    useEffect(() => {
      if (!hostRef.current) return;
      const view = new EditorView({ parent: hostRef.current, state: buildState(source) });
      viewRef.current = view;
      currentPathRef.current = path;
      registerLintEditor(view);
      return () => {
        if (viewRef.current === view) registerLintEditor(null);
        view.destroy();
        viewRef.current = null;
        stateCacheRef.current.clear();
        currentPathRef.current = '';
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Path change → swap to that file's own state (preserving its history).
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const prev = currentPathRef.current;
      if (prev === path) return;
      // Stash the outgoing file's full state — doc + selection + history
      // stack — so coming back to it later restores everything.
      if (prev) stateCacheRef.current.set(prev, view.state);
      const cached = stateCacheRef.current.get(path);
      view.setState(cached ?? buildState(source));
      currentPathRef.current = path;
      // setState replaces the whole state including any lint diagnostics,
      // so re-register so PreviewPane can dispatch into the new state.
      registerLintEditor(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path]);

    // Source change for the *same* file (eg. autosave roundtrip, history
    // restore, programmatic edit from a sibling pane). Keep the existing
    // dispatch so these *are* in the undo stack — undoing an externally-
    // applied restore is desirable.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (currentPathRef.current !== path) return;
      const current = view.state.doc.toString();
      if (current === source) return;
      view.dispatch({ changes: { from: 0, to: current.length, insert: source } });
    }, [source, path]);

    return (
      <section className={`editor-pane${maximized ? ' maximized' : ''}`}>
        <div className="pane-toolbar">
          <strong>{path.split('/').slice(0, -1).join(' / ') || 'workspace'}</strong> / {path.split('/').pop() || '—'}{dirty && <span className="accent"> ●</span>}
          <span style={{ flex: 1 }} />
          <button className="btn sm icon" title={maximized ? 'Restore split' : 'Maximize editor'} onClick={onMaximize}>⤢</button>
        </div>
        <div className="code-editor" ref={hostRef} />
      </section>
    );
  }
);
EditorPane.displayName = 'EditorPane';
