import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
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
import { createCollabSession, readPeers, type CollabSession, type PeerState } from '../lib/collab';
import type { AuthUser } from '../api/client';
import { PresenceIndicator } from './PresenceIndicator';

interface EditorPaneProps {
  source: string;
  path: string;
  dirty: boolean;
  onChange: (source: string) => void;
  onSave: () => void;
  maximized: boolean;
  onMaximize: () => void;
  /** When both projectId + user are present and `collabEnabled` is true,
   *  the editor binds to a per-file Y.Doc via y-codemirror.next so two
   *  signed-in members of the same project can co-edit live. Falls back
   *  to plain CodeMirror history when any of these are missing. */
  projectId?: number;
  user?: AuthUser | null;
  collabEnabled?: boolean;
  /** True when the current viewer should not be able to edit (eg. their
   *  project role is 'viewer'). Locks CodeMirror, disables save shortcut,
   *  and shows a banner. The backend already 403s their writes — this is
   *  a UX layer so they don't waste keystrokes. */
  readOnly?: boolean;
}

const themeCompartment = new Compartment();
const readOnlyCompartment = new Compartment();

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
  ({ source, path, dirty, onChange, onSave, maximized, onMaximize, projectId, user, collabEnabled, readOnly }, ref) => {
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
        if (readOnlyRef.current) return;
        const { from } = view.state.selection.main;
        // When collab is on, write through Y.Text so peers see the change.
        // Otherwise a direct dispatch is fine.
        const session = canCollabRef.current ? sessionCacheRef.current.get(currentPathRef.current) : null;
        if (session) {
          session.ydoc.transact(() => { session.ytext.insert(from, text); });
        } else {
          view.dispatch({ changes: { from, insert: text } });
        }
        view.focus();
      },
    }), []);

    const saveKeymap = useMemo(() => keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { if (!readOnlyRef.current) onSaveRef.current(); return true; } },
    ]), []);
    const readOnlyRef = useRef(!!readOnly);
    readOnlyRef.current = !!readOnly;

    // Per-file caches. EditorState cache gives us per-tab undo history;
    // collab-session cache keeps the Y.Doc + WebSocket alive across tab
    // switches so peer edits made while a tab was inactive still merge in
    // when the user comes back.
    const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
    const sessionCacheRef = useRef<Map<string, CollabSession>>(new Map());
    const currentPathRef = useRef<string>('');
    const [peers, setPeers] = useState<PeerState[]>([]);

    const canCollab = !!(collabEnabled && projectId && user);
    // The useImperativeHandle / drop handlers close over the *initial*
    // values of these flags, so stash them in refs the handlers read
    // fresh on every call.
    const canCollabRef = useRef(canCollab);
    canCollabRef.current = canCollab;

    /** Build (or return existing) collab session for a path. Returns null
     *  when collab is disabled — caller uses plain CM history in that case. */
    function ensureSession(p: string, content: string): CollabSession | null {
      if (!canCollab) return null;
      const cached = sessionCacheRef.current.get(p);
      if (cached) return cached;
      const session = createCollabSession({
        projectId: projectId!,
        path: p,
        initialContent: content,
        user: { id: user!.id, email: user!.email, display_name: user!.display_name },
      });
      sessionCacheRef.current.set(p, session);
      return session;
    }

    /** Common extension list. When a collab session is supplied, its
     *  extension replaces plain history() — y-codemirror.next ships its
     *  own undo manager scoped to local edits so peer edits aren't in our
     *  undo stack. */
    const buildExtensions = useMemo(() => (sessionExt: Extension | null) => ([
      lineNumbers(),
      foldGutter(),
      lintGutter(),
      sessionExt ?? history(),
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
      readOnlyCompartment.of(EditorState.readOnly.of(!!readOnly)),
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
    ]), [saveKeymap]);

    function buildState(doc: string, session: CollabSession | null): EditorState {
      // When a collab session is active, the Y.Text is authoritative — seed
      // the EditorState with its current toString() so we don't double-insert.
      const text = session ? session.ytext.toString() : doc;
      return EditorState.create({
        doc: text,
        extensions: buildExtensions(session?.extension ?? null),
      });
    }

    /** Mirror the active session's awareness into React state so the
     *  PresenceIndicator re-renders on join/leave/cursor-move. */
    function wirePresence(session: CollabSession | null) {
      if (!session) { setPeers([]); return () => {}; }
      const update = () => setPeers(readPeers(session.provider));
      update();
      session.provider.awareness.on('change', update);
      const onStatus = () => setPeers(readPeers(session.provider));
      session.provider.on('status', onStatus);
      return () => {
        session.provider.awareness.off('change', update);
        session.provider.off('status', onStatus);
      };
    }

    // Mount once: create the editor with the initial session if eligible.
    useEffect(() => {
      if (!hostRef.current) return;
      const session = ensureSession(path, source);
      const view = new EditorView({ parent: hostRef.current, state: buildState(source, session) });
      viewRef.current = view;
      currentPathRef.current = path;
      registerLintEditor(view);
      const unsub = wirePresence(session);
      return () => {
        unsub();
        if (viewRef.current === view) registerLintEditor(null);
        view.destroy();
        viewRef.current = null;
        stateCacheRef.current.clear();
        // Destroy *all* sessions on unmount — closes WebSockets cleanly so
        // peers see us drop out of awareness immediately rather than after
        // a 30s heartbeat timeout.
        sessionCacheRef.current.forEach(s => s.destroy());
        sessionCacheRef.current.clear();
        currentPathRef.current = '';
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Path change → swap to that file's own state. With collab on, we also
    // swap the active session (the prior file's provider stays alive in
    // the background so peer edits keep merging while we're away).
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const prev = currentPathRef.current;
      if (prev === path) return;
      if (prev) stateCacheRef.current.set(prev, view.state);
      const session = ensureSession(path, source);
      const cached = stateCacheRef.current.get(path);
      view.setState(cached ?? buildState(source, session));
      currentPathRef.current = path;
      registerLintEditor(view);
      // Rewire presence to the new session's awareness.
      wirePresence(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path]);

    // Toggle CodeMirror's read-only mode when the prop flips. We use a
    // compartment so we can swap config without rebuilding the editor.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(!!readOnly)),
      });
    }, [readOnly]);

    // Source change for the *same* file (eg. autosave roundtrip, version
    // restore). When collab is on, route the change through the Y.Text
    // instead of dispatch() so peers see it as a Y update.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (currentPathRef.current !== path) return;
      const current = view.state.doc.toString();
      if (current === source) return;
      const session = canCollab ? sessionCacheRef.current.get(path) : null;
      if (session) {
        session.ydoc.transact(() => {
          session.ytext.delete(0, session.ytext.length);
          session.ytext.insert(0, source);
        });
      } else {
        view.dispatch({ changes: { from: 0, to: current.length, insert: source } });
      }
    }, [source, path, canCollab]);

    const otherPeerCount = peers.filter(p => !p.self).length;

    /** Accept a snippet dropped from the cheatsheet panel. Resolves the
     *  doc position from the drop coordinates and inserts the text there.
     *  Routes through Y.Text when collab is on so peers see the insert. */
    function handleEditorDrop(e: React.DragEvent<HTMLDivElement>) {
      const view = viewRef.current;
      if (!view || readOnlyRef.current) return;
      const text = e.dataTransfer.getData('text/plain');
      const isOurs = !!e.dataTransfer.getData('application/x-plantpad-snippet');
      // CodeMirror has its own handler for plain-text drops; only override
      // when it's specifically a snippet from our panel, so file-URL drops
      // and selection drag-moves still work as before.
      if (!text || !isOurs) return;
      e.preventDefault();
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length;
      const session = canCollabRef.current ? sessionCacheRef.current.get(currentPathRef.current) : null;
      if (session) {
        session.ydoc.transact(() => { session.ytext.insert(pos, text); });
      } else {
        view.dispatch({
          changes: { from: pos, insert: text },
          selection: { anchor: pos + text.length },
        });
      }
      view.focus();
    }

    return (
      <section className={`editor-pane${maximized ? ' maximized' : ''}${readOnly ? ' read-only' : ''}`}>
        <div className="pane-toolbar">
          <strong>{path.split('/').slice(0, -1).join(' / ') || 'workspace'}</strong> / {path.split('/').pop() || '—'}{dirty && <span className="accent"> ●</span>}
          {readOnly && <span className="readonly-badge" title="You have viewer access — edits are disabled">read-only</span>}
          <span style={{ flex: 1 }} />
          {canCollab && otherPeerCount > 0 && <PresenceIndicator peers={peers} />}
          <button className="btn sm icon" title={maximized ? 'Restore split' : 'Maximize editor'} onClick={onMaximize}>⤢</button>
        </div>
        <div
          className="code-editor"
          ref={hostRef}
          onDragOver={e => {
            // Allow drops only when we have something to write into and
            // the source is one of our snippets. Setting dropEffect is
            // what unlocks the drop cursor in most browsers.
            if (readOnlyRef.current) return;
            if (e.dataTransfer.types.includes('application/x-plantpad-snippet')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={handleEditorDrop}
        />
      </section>
    );
  }
);
EditorPane.displayName = 'EditorPane';
