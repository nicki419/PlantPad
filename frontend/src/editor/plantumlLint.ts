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

/**
 * Try to map a PlantUML error back to the user's actual source line.
 *
 * PlantUML reports line numbers from the *expanded* source — i.e. after every
 * `!include` has been pulled in — so "Error on line 186" can land on a line
 * that doesn't exist in the user's 40-line file. The most common case is a
 * failed stdlib include: PlantUML emits "cannot include <azure/.../X.puml>"
 * and our backend forwards that string, but the line number is meaningless.
 *
 * Strategy:
 *  1. If the message names an include target (`cannot include <X>` or
 *     `cannot include "X"`), search the source for a matching `!include`
 *     directive and point the diagnostic there instead.
 *  2. Otherwise, clamp the reported line into the doc's range so the marker
 *     never falls off-screen.
 */
function resolveErrorLine(doc: string, reportedLine: number, message: string): number {
  const includeMatch = message.match(/cannot include\s+[<"]([^>"]+)[>"]/i);
  if (includeMatch) {
    const target = includeMatch[1].trim();
    const lines = doc.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!/^\s*!include(_many|sub|url)?\b/i.test(line)) continue;
      // Match either `<target>` or `"target"` or the bare path.
      if (line.includes(`<${target}>`) || line.includes(`"${target}"`) || line.includes(target)) {
        return i + 1;
      }
    }
  }
  // Fall back: clamp into source range.
  const docLines = Math.max(1, doc.split('\n').length);
  return Math.max(1, Math.min(docLines, reportedLine));
}

const plantumlLintSource = linter(view => {
  const err = view.state.field(renderErrorField, false);
  if (!err || !err.message) return [];
  const docStr = view.state.doc.toString();
  const reported = err.line ?? 1;
  const lineNumber = resolveErrorLine(docStr, reported, err.message);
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
