import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches, openSearchPanel, searchPanelOpen } from '@codemirror/search';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { plantumlLanguage, plantumlHighlighting } from '../editor/plantumlLanguage';
import { findPanel } from '../editor/findPanel';

interface EditorPaneProps {
  source: string;
  path: string;
  dirty: boolean;
  onChange: (source: string) => void;
  onSave: () => void;
  maximized: boolean;
  onMaximize: () => void;
}

export interface EditorPaneHandle {
  insertAtCursor: (text: string) => void;
  /** Open the in-editor find panel, or re-focus/select its query input if already open. */
  openFind: () => boolean;
}

const themeCompartment = new Compartment();

function findInput(view: EditorView): HTMLInputElement | null {
  // The custom FindWidget (editor/findPanel.ts) renders .cm-find-input; the
  // stock CodeMirror panel renders .cm-search input. Support both.
  return view.dom.querySelector<HTMLInputElement>('.cm-find-input, .cm-search input[name="search"], .cm-search input.cm-textfield');
}

function plantPadTheme() {
  return EditorView.theme({
    '&': { height: '100%', backgroundColor: 'var(--editor-bg)', color: 'var(--text)', fontSize: '12px', fontFamily: 'var(--font-mono)' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
    '.cm-content': { padding: '14px 0' },
    '.cm-line': { padding: '0 16px' },
    '.cm-gutters': { backgroundColor: 'var(--editor-gutter-bg)', color: 'var(--editor-gutter-fg)', borderRight: '1px solid var(--border)' },
    '.cm-activeLine': { backgroundColor: 'var(--editor-active-line-bg)' },
    '.cm-activeLineGutter': { backgroundColor: 'var(--editor-active-gutter-bg)', color: 'var(--editor-active-gutter-fg)' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--editor-selection-bg)' },
  });
}

export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(
  ({ source, path, dirty, onChange, onSave, maximized, onMaximize }, ref) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;

    // Find panel bookkeeping: whether it is currently shown, and which element
    // (outside the editor) had focus when it was opened, so Escape/close can
    // hand focus back.
    const findOpenRef = useRef(false);
    const findReturnFocusRef = useRef<HTMLElement | null>(null);

    useImperativeHandle(ref, () => ({
      insertAtCursor: (text: string) => {
        const view = viewRef.current;
        if (!view) return;
        const { from } = view.state.selection.main;
        view.dispatch({ changes: { from, insert: text } });
        view.focus();
      },
      openFind: () => {
        const view = viewRef.current;
        if (!view) return false;
        const active = document.activeElement;
        // Only restore focus that came from outside the editor: when the editor
        // itself had focus, CodeMirror already returns it on close.
        findReturnFocusRef.current =
          active instanceof HTMLElement && active !== document.body && !view.dom.contains(active) ? active : null;
        openSearchPanel(view);
        // `openSearchPanel` focuses the query input only when it is not already
        // focused; always re-select so a second Ctrl+F replaces the query.
        const input = findInput(view);
        if (input) {
          input.focus();
          input.select();
        }
        return true;
      },
    }), []);

    const saveKeymap = useMemo(() => keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { onSaveRef.current(); return true; } }]), []);

    useEffect(() => {
      if (!hostRef.current) return;
      const view = new EditorView({
        parent: hostRef.current,
        state: EditorState.create({
          doc: source,
          extensions: [lineNumbers(), foldGutter(), history(), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(), findPanel(), bracketMatching(), indentOnInput(), plantumlLanguage, plantumlHighlighting, themeCompartment.of(plantPadTheme()), keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]), saveKeymap, EditorView.updateListener.of(update => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
            const open = searchPanelOpen(update.state);
            if (open === findOpenRef.current) return;
            findOpenRef.current = open;
            if (open) return;
            const target = findReturnFocusRef.current;
            findReturnFocusRef.current = null;
            // CodeMirror has already moved focus back to the editor by the time
            // the panel is gone; hand it back to wherever the user was.
            if (target?.isConnected) target.focus({ preventScroll: true });
          })],
        }),
      });
      viewRef.current = view;
      return () => { view.destroy(); viewRef.current = null; };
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
          <span className="pane-path">
            <strong>{path.split('/').slice(0, -1).join(' / ') || 'workspace'}</strong> / {path.split('/').pop() || '—'}{dirty && <span className="accent"> ●</span>}
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn sm icon" title={maximized ? 'Restore split' : 'Maximize editor'} onClick={onMaximize}>⤢</button>
        </div>
        <div className="code-editor" ref={hostRef} />
      </section>
    );
  }
);
EditorPane.displayName = 'EditorPane';
