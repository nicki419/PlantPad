/**
 * Helpers for the app-wide Ctrl/Cmd+F capture.
 *
 * The browser's native find bar can only be suppressed from a `keydown` listener
 * that runs before the event reaches the page (capture phase on `window`): once
 * the event lands on an `<input>` or a CodeMirror contentDOM the browser has
 * already decided to show its own find UI.
 */

/**
 * Elements whose focused widget is drawn by the browser itself (native pickers,
 * media controls, plugin surfaces). Hijacking Ctrl+F from those regions would
 * fight the OS/browser UI, so the shortcut is left alone there.
 * `data-native-find` is the escape hatch for any future surface that needs the
 * same treatment.
 */
const NATIVE_FIND_OWNERS =
  'select, input[type="file"], video[controls], audio[controls], object, embed, [data-native-find]';

/** True when the event target belongs to a browser-rendered control. */
export function isNativeFindTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NATIVE_FIND_OWNERS) !== null;
}

/**
 * True for Ctrl+F / Cmd+F with no Alt/Shift modifiers.
 *
 * Matches on both `key` and physical `code` so non-Latin layouts (where the F
 * key does not produce "f") still open the in-app find overlay instead of the
 * browser one.
 */
export function isFindShortcut(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return false;
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === 'f' || e.code === 'KeyF';
}
