// Lint provider for the code editor. The PlantUML server returns a `line`
// number when rendering fails; we surface that as a red squiggle on the
// offending line + lintGutter marker.
//
// Wired via a module-level setRenderError(line, message) function the
// PreviewPane calls after each render. CodeMirror's linter() then asks our
// source for diagnostics; we look up the cached error and emit one diagnostic.

import { linter, type Diagnostic } from '@codemirror/lint';
import { StateField, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

interface RenderError {
  line: number | null;
  message: string | null;
}

// We use a StateEffect + StateField rather than a plain module-level let so
// CodeMirror can dispatch a re-lint when the error changes. Without a state
// change, the linter would cache its result and never refresh.
const setRenderErrorEffect = StateEffect.define<RenderError>();

const renderErrorField = StateField.define<RenderError>({
  create: () => ({ line: null, message: null }),
  update(prev, tr) {
    for (const e of tr.effects) {
      if (e.is(setRenderErrorEffect)) return e.value;
    }
    return prev;
  },
});

const plantumlLintSource = linter(view => {
  const err = view.state.field(renderErrorField, false);
  if (!err || err.line == null || !err.message) return [];
  const lineNumber = Math.max(1, Math.min(view.state.doc.lines, err.line));
  const line = view.state.doc.line(lineNumber);
  const diagnostic: Diagnostic = {
    from: line.from,
    to: line.to,
    severity: 'error',
    message: err.message,
    source: 'plantuml',
  };
  return [diagnostic];
}, { delay: 100 });

export const plantumlLinter = [renderErrorField, plantumlLintSource];

// Imperative setter. Stored on the most-recently-mounted EditorView via a
// weak ref so PreviewPane can call this without prop-drilling.
let activeView: EditorView | null = null;
export function registerLintEditor(view: EditorView | null) {
  activeView = view;
}

export function setRenderError(line: number | null, message: string | null) {
  if (!activeView) return;
  activeView.dispatch({ effects: setRenderErrorEffect.of({ line, message }) });
}
