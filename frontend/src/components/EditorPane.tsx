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

    useEffect(() => {
      if (!hostRef.current) return;
      const view = new EditorView({
        parent: hostRef.current,
        state: EditorState.create({
          doc: source,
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
        }),
      });
      viewRef.current = view;
      registerLintEditor(view);
      return () => {
        if (viewRef.current === view) registerLintEditor(null);
        view.destroy();
        viewRef.current = null;
      };
    }, []);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (current === source) return;
      view.dispatch({ changes: { from: 0, to: current.length, insert: source } });
    }, [source]);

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
