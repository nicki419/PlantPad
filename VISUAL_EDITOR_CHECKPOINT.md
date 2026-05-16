# Visual Editor Overhaul — Checkpoints

Approach chosen (2026-05-16): **Option A** — PlantUML owns layout, visual editor controls structure. Hover-handle linking. Class diagrams first, then component, then sequence polish. Toggle from text editor (current location).

**Working directory on dev box:** `C:/Users/oki13/Desktop/Ai/Ubuntu Server/.claude/worktrees/charming-ride-724a92/plantpad-server-mirror/`

**Server live path:** `/opt/homelab/plantpad/` (rebuilt + restarted via `cd /opt/homelab && sudo docker compose build plantpad && sudo docker compose up -d plantpad`)

## Resume protocol (read this first if restarting)

1. Read this file from start to finish.
2. Find first checkpoint marked `[ ]`. That's the next one.
3. The "Files touched" list under each CP tells you where state lives.
4. After completing a CP: change `[ ]` → `[x]`, write a one-line outcome under "Result", push the changed files to server, rebuild, restart, verify.
5. **Each checkpoint is independently deployable** — if you stop after any `[x]` line, the app still works.

## Files that exist before this overhaul (baseline)

- `frontend/src/components/VisualEditor.tsx` — top-level switcher (sequence/class), holds palette + canvas + properties panel
- `frontend/src/components/visual/SequenceCanvas.tsx` — SVG participants, horizontal-drag-to-reorder
- `frontend/src/components/visual/ClassCanvas.tsx` — SVG classes with free 2D drag (x/y already in model), basic relationship lines, Delete/Backspace keybind
- `frontend/src/components/visual/ElementToolbox.tsx` — Add-button-per-kind sidebar (NOT yet HTML5-draggable)
- `frontend/src/components/visual/PropertiesPanel.tsx` — selected element editor
- `frontend/src/lib/visualModel.ts` — types (SequenceDiagram, ClassDiagram), `makeId`, `detectDiagramType`
- `frontend/src/lib/plantumlParser.ts` — source → model
- `frontend/src/lib/plantumlCodegen.ts` — model → source

---

## Checkpoint list

### Phase 1: ClassCanvas overhaul

- [x] **CP1 — Palette → canvas drag-and-drop for classes**
  Result: 2026-05-16 — `ElementToolbox.ClassToolbox` buttons get `draggable + dataTransfer('application/x-plantpad-class')`. ClassCanvas wraps in `div` with onDragOver/onDrop. Drop creates class at clientToSvg(clientX, clientY) - (w/2, h/2). Click-to-add preserved.

- [x] **CP2 — Hover-handle linking on ClassCanvas**
  Result: 2026-05-16 — Hover/select shows 4 connector dots (top/right/bottom/left). Mousedown on dot → rubber-band line follows cursor → mouseup over another class creates a relationship using `relType` (state in VisualEditor, surfaced as toolbox button group). Esc aborts. Diamond/triangle/open-arrow markers wired into SVG defs.

- [x] **CP3 — Properties panel: class members editor**
  Result: Already existed in PropertiesPanel.tsx lines 99-126. Visibility dropdown, name+type inputs, isMethod toggle, add/remove rows. Sufficient for now.

- [x] **CP4 — Properties panel: edge editor**
  Result: Already existed lines 130-154. Type dropdown + centerLabel input. Could add fromLabel/toLabel later but not blocking.

### Phase 2: Sequence canvas — hover-handle messages

- [x] **CP5 — Hover-handle message creation on SequenceCanvas**
  Result: 2026-05-16 — Single handle below each participant box. Drag → rubber-band → drop on another participant column = new `from -> to: message`. Esc cancels. Existing horizontal-drag-to-reorder still works.

- [x] **CP6 — Drag-from-palette for sequence participants**
  Result: 2026-05-16 — Palette buttons set `application/x-plantpad-participant`. Drop calculates insert column by x-coordinate.

### Phase 3: Component diagrams (new)

- [x] **CP7 — Component model + parser/codegen**
  Result: 2026-05-16 — Added `ComponentDiagram { elements, links }` with kinds component/interface/database/cloud/node/queue/actor/package. Codegen emits `[X]`, `database "X"`, `cloud "X" as alias`, `package "X" { ... }` (with nested children). Parser handles bracket form, `kind "name"`, package blocks, links (--/->/-->/..>/..., reversed `<--`/`<-`). detectDiagramType now returns 'component'.

- [x] **CP8 — ComponentCanvas + palette**
  Result: 2026-05-16 — New `ComponentCanvas.tsx` with free 2D drag, 4-side hover handles, drag-from-palette, kind+icon label per box, dashed border for `package` and rounded rect for `cloud`. ElementToolbox gained `ComponentToolbox` (8 kinds + 5 link-style selector). VisualEditor adds "Component" tab. PropertiesPanel handles component elements and links.

### Phase 4: Polish

- [x] **CP9 — Auto-layout / Tidy-up button**
  Result: 2026-05-16 — "⊞ Tidy" button in VisualEditor toolbar (visible only for class/component modes). Snaps all positioned nodes to a 4-column grid using kind-appropriate spacing.

- [ ] **CP10 — Marquee select + bulk delete + multi-drag**
  Files touched: `ClassCanvas.tsx`, `ComponentCanvas.tsx`.
  Result:

- [ ] **CP11 — CSS polish on Visual editor (hover states, palette styles, handle visuals)**
  Files touched: `app.css`.
  Result:

### Phase 5: Visual quality + text-editor optimizer

- [x] **CP12 — Edges clip to box borders + orthogonal routing + label backgrounds**
  Files touched: new `lib/edgeRouting.ts`, `ClassCanvas.tsx`, `ComponentCanvas.tsx`.
  Result: 2026-05-16 — Edges use `edgePath(fromBox, toBox, {orthogonal: true})`. Endpoint coordinates clipped to box border so arrowheads land outside the rectangle. When the two boxes overlap on x or y axis, the line bends at a midpoint waypoint (one right angle) instead of cutting through other nodes. Edge labels render in a small bg pill so they're readable over the line.

- [x] **CP13 — Format / optimize button for the text editor**
  Files touched: new `lib/plantumlFormatter.ts`, `Header.tsx`, `App.tsx`.
  Result: 2026-05-16 — `formatPlantUml(source)` collapses runs of blanks, gathers top-level skinparams together at the top of the diagram, dedupes them (last write wins), optionally sorts them alphabetically, drops `skinparam padding`, rewrites `skinparam handwritten true/false` to `!option handwritten true` / drops if false, reindents block bodies by `{ }` depth. File menu → "Format / optimize" (⇧⌘F).

---

## Design constants

- **Positions** (x, y on nodes) are **canvas-local UX state**. They are NOT serialized into PlantUML source — they exist only so the visual editor doesn't shuffle nodes on every keystroke. The PlantUML preview gets its own layout from Graphviz.
- **Linking** = mousedown on a connector handle → cursor draws a line → mouseup on a target node creates an edge using the **current relationship type** in a dropdown shown in the palette header.
- **Cancel** = Escape during a linking drag aborts. Right-click during drag aborts.
- **Selection** = single-select via click; Shift-click adds to selection; marquee (CP10) adds via rectangle.
- **Delete** = Delete or Backspace removes selection + cascading edges.
- **Round-trip** = visual changes flow through `onChange(generatePlantUML(model))`. Switching to text mode preserves the model; switching back re-parses if the source is dirty.
