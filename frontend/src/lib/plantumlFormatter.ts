// PlantUML source formatter — tidies whitespace, normalises skinparams,
// drops deprecated directives, and collapses runs of blank lines.
//
// This is intentionally lossless w.r.t. diagram semantics: same logical content,
// just nicer to read. We do NOT reorder graph nodes/edges (would lose intent).

import { styleRegions } from './plantumlStyleRegions';

// No keys are currently safe to drop here. Retain the formatter option/stat for compatibility.
const DEPRECATED_DROP = new Set<string>();

const HANDWRITTEN_RE = /^(\s*)skinparam\s+handwritten\s+(true|false)\s*$/i;
const SKINPARAM_RE = /^(\s*)skinparam\s+([\w]+)\s+(.+?)\s*$/i;
const DIRECTIVE_RE = /^(\s*)(!define|!include|!option|!unquoted|!pragma|!startsub|!endsub|!ifdef|!endif|!else|!ifndef)\b/i;
const START_RE = /^@start\w+/i;
const END_RE = /^@end\w+/i;
const BLOCK_OPEN_RE = /^.+\{\s*$/;
const BLOCK_CLOSE_RE = /^\}\s*$/;

interface ParsedLine {
  kind: 'start' | 'end' | 'skinparam' | 'directive' | 'block-open' | 'block-close' | 'comment' | 'blank' | 'content' | 'style';
  raw: string;
  trimmed: string;
  // For skinparams, store key/value separately so we can normalise + dedupe.
  skinKey?: string;
  skinValue?: string;
}

function classify(line: string): ParsedLine {
  const trimmed = line.trim();
  if (!trimmed) return { kind: 'blank', raw: line, trimmed };
  if (trimmed.startsWith("'")) return { kind: 'comment', raw: line, trimmed };
  if (START_RE.test(trimmed)) return { kind: 'start', raw: line, trimmed };
  if (END_RE.test(trimmed)) return { kind: 'end', raw: line, trimmed };
  const sp = trimmed.match(SKINPARAM_RE);
  if (sp) {
    return { kind: 'skinparam', raw: line, trimmed, skinKey: sp[2], skinValue: sp[3] };
  }
  if (DIRECTIVE_RE.test(trimmed)) return { kind: 'directive', raw: line, trimmed };
  if (BLOCK_CLOSE_RE.test(trimmed)) return { kind: 'block-close', raw: line, trimmed };
  if (BLOCK_OPEN_RE.test(trimmed)) return { kind: 'block-open', raw: line, trimmed };
  return { kind: 'content', raw: line, trimmed };
}

export interface FormatOptions {
  /** Indent string used inside `{ }` blocks. Defaults to two spaces. */
  indent?: string;
  /** Sort skinparams alphabetically (default true). */
  sortSkinparams?: boolean;
  /** Drop deprecated skinparams (default true). */
  dropDeprecated?: boolean;
  /** Replace `skinparam handwritten true|false` with `!option handwritten ...` (default true). */
  rewriteHandwritten?: boolean;
  /** Collapse 2+ blank lines into 1. */
  collapseBlankLines?: boolean;
}

interface FormatStats {
  originalLines: number;
  outputLines: number;
  duplicateSkinparamsRemoved: number;
  deprecatedRemoved: number;
  handwrittenRewritten: number;
  blankLinesCollapsed: number;
}

export function formatPlantUml(source: string, opts: FormatOptions = {}): { source: string; stats: FormatStats } {
  const options: Required<FormatOptions> = {
    indent: opts.indent ?? '  ',
    sortSkinparams: opts.sortSkinparams ?? true,
    dropDeprecated: opts.dropDeprecated ?? true,
    rewriteHandwritten: opts.rewriteHandwritten ?? true,
    collapseBlankLines: opts.collapseBlankLines ?? true,
  };

  const stats: FormatStats = {
    originalLines: 0,
    outputLines: 0,
    duplicateSkinparamsRemoved: 0,
    deprecatedRemoved: 0,
    handwrittenRewritten: 0,
    blankLinesCollapsed: 0,
  };

  const rawLines = source.split('\n');
  stats.originalLines = rawLines.length;
  const regions = styleRegions(rawLines);
  let styleEnd = -1;
  const lines = rawLines.map((raw, index): ParsedLine => {
    if (index > styleEnd) styleEnd = regions.get(index) ?? -1;
    if (index <= styleEnd) return { kind: 'style', raw, trimmed: raw };
    // Keep the existing LF normalization outside opaque regions.
    return classify(index < rawLines.length - 1 ? raw.replace(/\r$/, '') : raw);
  });

  // 1. Drop deprecated + rewrite handwritten.
  const filtered: ParsedLine[] = [];
  for (const line of lines) {
    if (line.kind === 'style') {
      filtered.push(line);
      continue;
    }
    if (line.kind === 'skinparam' && line.skinKey) {
      const key = line.skinKey.toLowerCase();
      if (options.dropDeprecated && DEPRECATED_DROP.has(key)) {
        stats.deprecatedRemoved++;
        continue;
      }
    }
    if (options.rewriteHandwritten) {
      const hw = line.trimmed.match(HANDWRITTEN_RE);
      if (hw) {
        stats.handwrittenRewritten++;
        if (hw[2].toLowerCase() === 'true') {
          filtered.push(classify('!option handwritten true'));
        }
        // false: silently drop — it's the default
        continue;
      }
    }
    filtered.push(line);
  }

  // 2. Find the @startuml...@enduml region so we don't touch anything outside it.
  let startIdx = filtered.findIndex(l => l.kind === 'start');
  let endIdx = filtered.findIndex(l => l.kind === 'end');
  if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) {
    // No clean block — still do minimal cleanup (blank line collapsing).
    return { source: collapseBlanks(filtered, options, stats).map(l => l.raw).join('\n'), stats };
  }

  const before = filtered.slice(0, startIdx);
  const startLine = filtered[startIdx];
  const body = filtered.slice(startIdx + 1, endIdx);
  const endLine = filtered[endIdx];
  const after = filtered.slice(endIdx + 1);

  // 3. Within the body, gather all top-level skinparams together at the top
  //    (preserving their relative order outside of dedup + optional sort).
  const topSkinparams: ParsedLine[] = [];
  const bodyRemaining: ParsedLine[] = [];
  let depth = 0;
  for (const line of body) {
    if (line.kind === 'block-open') {
      bodyRemaining.push(line);
      depth++;
      continue;
    }
    if (line.kind === 'block-close') {
      depth = Math.max(0, depth - 1);
      bodyRemaining.push(line);
      continue;
    }
    if (depth === 0 && line.kind === 'skinparam') {
      topSkinparams.push(line);
    } else {
      bodyRemaining.push(line);
    }
  }

  // Deduplicate skinparams — last write wins.
  const skinMap = new Map<string, ParsedLine>();
  for (const sp of topSkinparams) {
    const key = (sp.skinKey ?? '').toLowerCase();
    if (skinMap.has(key)) stats.duplicateSkinparamsRemoved++;
    skinMap.set(key, sp);
  }
  let sortedSkinparams = Array.from(skinMap.values());
  if (options.sortSkinparams) {
    sortedSkinparams.sort((a, b) => (a.skinKey ?? '').toLowerCase().localeCompare((b.skinKey ?? '').toLowerCase()));
  }

  // 4. Reindent body (after skinparams stripped) by counting brace depth.
  depth = 0;
  const reindented: ParsedLine[] = [];
  for (const line of bodyRemaining) {
    if (line.kind === 'block-close') depth = Math.max(0, depth - 1);
    const indented = line.kind === 'blank' || line.kind === 'style'
      ? line
      : { ...line, raw: options.indent.repeat(depth) + line.trimmed };
    reindented.push(indented);
    if (line.kind === 'block-open') depth++;
  }

  // 5. Collapse runs of blank lines (in body).
  const final: ParsedLine[] = [];
  let lastBlank = false;
  let separated = false;

  // Push @startuml
  final.push({ ...startLine, raw: startLine.trimmed });

  // Skinparams block
  for (const sp of sortedSkinparams) {
    final.push({ ...sp, raw: `${sp.trimmed}` });
  }
  if (sortedSkinparams.length > 0) {
    final.push(classify(''));
    separated = true;
  }

  for (const line of reindented) {
    if (line.kind === 'blank') {
      if (lastBlank && options.collapseBlankLines) {
        stats.blankLinesCollapsed++;
        continue;
      }
      lastBlank = true;
      final.push(line);
      continue;
    }
    lastBlank = false;
    separated = false;
    final.push(line);
  }
  // Trim trailing blank lines before @enduml
  while (final.length > 0 && final[final.length - 1].kind === 'blank') final.pop();
  final.push({ ...endLine, raw: endLine.trimmed });

  const out = [...before, ...final, ...after].map(l => l.raw).join('\n');
  stats.outputLines = out.split('\n').length;
  void separated;
  return { source: out, stats };
}

function collapseBlanks(lines: ParsedLine[], options: Required<FormatOptions>, stats: FormatStats): ParsedLine[] {
  const out: ParsedLine[] = [];
  let lastBlank = false;
  for (const line of lines) {
    if (line.kind === 'blank') {
      if (lastBlank && options.collapseBlankLines) {
        stats.blankLinesCollapsed++;
        continue;
      }
      lastBlank = true;
    } else lastBlank = false;
    out.push(line);
  }
  return out;
}
