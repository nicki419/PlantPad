import type { Extension, SelectionRange } from '@codemirror/state';
import { EditorState } from '@codemirror/state';
import type { Panel, ViewUpdate } from '@codemirror/view';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  search,
  setSearchQuery,
} from '@codemirror/search';

/** Upper bound for the "x of y" counter so huge documents stay responsive. */
const MAX_MATCHES = 5000;

interface MatchStats {
  total: number;
  current: number;
  capped: boolean;
  queried: boolean;
}

/**
 * Count search matches and work out which one the cursor is on (or the next
 * one it would jump to), mirroring the wrap-around behaviour of findNext.
 */
function countMatches(state: EditorState): MatchStats {
  const query = getSearchQuery(state);
  if (!query.valid || !query.search) return { total: 0, current: 0, capped: false, queried: query.search.length > 0 };
  const sel = state.selection.main;
  let total = 0;
  let containing = 0;
  let nextFromCursor = 0;
  try {
    const cursor = query.getCursor(state, 0, state.doc.length);
    for (let iter = cursor.next(); !iter.done; iter = cursor.next()) {
      const { from, to } = iter.value;
      total += 1;
      if (from <= sel.from && sel.from <= to) containing = total;
      if (!nextFromCursor && from >= sel.from) nextFromCursor = total;
      if (total >= MAX_MATCHES) break;
    }
  } catch {
    return { total: 0, current: 0, capped: false, queried: true };
  }
  return { total, current: containing || nextFromCursor || (total ? 1 : 0), capped: total >= MAX_MATCHES, queried: true };
}

function button(name: string, label: string, glyph: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.name = name;
  node.className = 'cm-find-btn';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.textContent = glyph;
  node.addEventListener('click', onClick);
  return node;
}

/**
 * A custom @codemirror/search panel: a readable find widget with an input, a
 * live "x of y" match counter, previous/next buttons and a close button.
 */
class FindWidget implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;

  private readonly view: EditorView;
  private readonly input: HTMLInputElement;
  private readonly counter: HTMLElement;
  private readonly caseBox: HTMLInputElement;
  private readonly wordBox: HTMLInputElement;
  private readonly reBox: HTMLInputElement;
  private query: SearchQuery;

  constructor(view: EditorView) {
    this.view = view;
    this.query = getSearchQuery(view.state);

    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.className = 'cm-find-input';
    this.input.placeholder = 'Find in document';
    this.input.setAttribute('aria-label', 'Find in document');
    this.input.setAttribute('autocomplete', 'off');
    this.input.setAttribute('spellcheck', 'false');
    this.input.setAttribute('main-field', 'true');
    this.input.value = this.query.search;
    this.input.addEventListener('input', () => this.commit());

    this.counter = document.createElement('span');
    this.counter.className = 'cm-find-count';
    this.counter.setAttribute('role', 'status');
    this.counter.setAttribute('aria-live', 'polite');

    const prev = button('prev', 'Previous match (Shift+Enter)', '\u2191', () => { findPrevious(this.view); });
    const next = button('next', 'Next match (Enter)', '\u2193', () => { findNext(this.view); });
    const close = button('close', 'Close find (Escape)', '\u00d7', () => { closeSearchPanel(this.view); });
    close.classList.add('cm-find-close');

    const group = document.createElement('div');
    group.className = 'cm-find-buttons';
    group.append(prev, next, close);

    const main = document.createElement('div');
    main.className = 'cm-find-main';
    main.append(this.input, this.counter, group);

    const caseToggle = this.checkbox('case', 'Match case');
    const wordToggle = this.checkbox('word', 'Whole word');
    const reToggle = this.checkbox('re', 'Regex');
    this.caseBox = caseToggle.box;
    this.wordBox = wordToggle.box;
    this.reBox = reToggle.box;

    const options = document.createElement('div');
    options.className = 'cm-find-options';
    options.append(caseToggle.label, wordToggle.label, reToggle.label);

    this.dom = document.createElement('div');
    this.dom.className = 'cm-find-widget';
    this.dom.setAttribute('role', 'search');
    this.dom.setAttribute('aria-label', 'Find in document');
    this.dom.append(main, options);

    this.dom.addEventListener('keydown', event => {
      if (runScopeHandlers(this.view, event, 'search-panel')) {
        event.preventDefault();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (event.shiftKey) findPrevious(this.view);
        else findNext(this.view);
      }
    });

    this.syncControls();
    this.refreshCounter(view.state);
  }

  mount() {
    this.input.focus({ preventScroll: true });
    this.input.select();
    // The panel sits in the editor's layout flow, so opening it shrinks the
    // viewport. Make sure the current match is not clipped at the bottom edge.
    requestAnimationFrame(() => {
      if (!this.view.dom.isConnected) return;
      this.view.dispatch({
        effects: EditorView.scrollIntoView(this.view.state.selection.main, { y: 'nearest', yMargin: 48 }),
      });
    });
  }

  update(update: ViewUpdate) {
    const query = getSearchQuery(update.state);
    if (!query.eq(this.query)) {
      this.query = query;
      this.syncControls();
    }
    if (update.docChanged || update.selectionSet || !query.eq(getSearchQuery(update.startState))) {
      this.refreshCounter(update.state);
    }
  }

  private checkbox(name: string, text: string): { box: HTMLInputElement; label: HTMLLabelElement } {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.name = name;
    box.addEventListener('change', () => this.commit());
    const label = document.createElement('label');
    label.append(box, document.createTextNode(text));
    return { box, label };
  }

  private commit() {
    const next = new SearchQuery({
      search: this.input.value,
      caseSensitive: this.caseBox.checked,
      wholeWord: this.wordBox.checked,
      regexp: this.reBox.checked,
      replace: '',
    });
    if (next.eq(this.query)) return;
    this.query = next;
    this.view.dispatch({ effects: setSearchQuery.of(next) });
  }

  private syncControls() {
    if (this.input.value !== this.query.search) this.input.value = this.query.search;
    this.caseBox.checked = this.query.caseSensitive;
    this.wordBox.checked = this.query.wholeWord;
    this.reBox.checked = this.query.regexp;
  }

  private refreshCounter(state: EditorState) {
    const { total, current, capped, queried } = countMatches(state);
    this.counter.textContent = !queried
      ? '0 of 0'
      : total === 0
        ? 'No results'
        : `${current} of ${capped ? `${MAX_MATCHES}+` : total}`;
    this.counter.classList.toggle('is-empty', queried && total === 0);
  }
}

/**
 * Extension that swaps CodeMirror's tiny default search panel for the
 * PlantPad find widget, and centres matches instead of hiding them under it.
 */
export function findPanel(): Extension {
  return search({
    top: true,
    createPanel: view => new FindWidget(view),
    scrollToMatch: (range: SelectionRange) => EditorView.scrollIntoView(range, { y: 'center' }),
  });
}
