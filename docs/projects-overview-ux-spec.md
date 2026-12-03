# Projects overview & global navigation — UX spec

Status: ready for implementation · Scope: frontend (`frontend/src`) + one small backend addition
Target: PlantPad v0.2.x · Branch: `wt/t_dad477ae`

---

## 1. Problem audit (measured, not estimated)

The current global project control is `ProjectSwitcher` (`frontend/src/components/ProjectSwitcher.tsx`),
rendered at the top of the 260 px sidebar (`Sidebar.tsx` → `.sidebar`). Opening it shows a 220 px
popover (`.project-panel`, insets 10 px) whose rows are:

```
[name button flex:1] [role badge] [✎] [👥] [✕]
```

Measured in Chromium against the real `app.css` (row width 218 px, 13 px Inter):

| Row type | Name width | Badge | Action buttons | Visible name |
|---|---|---|---|---|
| Project you **own** (every project you create) | **65 px** | 43 px | 70 px | **~9 chars**, then `…` |
| Project shared with you (editor/viewer) | 139–143 px | ~43 px | — | ~21 chars |

So the name gets **30 % of its own row**, and "Architecture Diagrams" renders as "Archie…".
Root causes, in order of impact:

1. **Three per-project actions live inside the navigation list.** Rename, manage-members and delete
   are rendered inline on every owned row — 70 px of icon buttons plus 18 px of gaps, i.e. 40 % of
   the row, permanently. They are management actions shown at a moment when the user wants navigation.
2. **The role badge is always rendered**, including `owner`, which is redundant for your own projects
   and is the only badge most users ever see.
3. **The panel is clamped to the sidebar width.** `.project-panel` is `left:10px; right:10px` inside a
   260 px sidebar, so the popover can never be wider than 220 px — there is no room to trade.
4. **Management and creation are mixed into navigation.** `+ New project`, the inline rename input and
   the create form all live in the same surface, which is why it accumulated buttons in the first place.
5. **No place to stand.** `/` always opens the editor with `projects[0]` (list is `ORDER BY id`, so the
   *oldest* project), there is no projects home, and project state exists only in React memory — no
   deep link, no back/forward, no way to see all projects at once.

Conclusion: the fix is not "make the popover wider". The popover should stop being a management
surface, and projects need a real home page. That is also the Overleaf model: a dashboard that lists
projects with a per-row `More` menu, and an in-editor project name that only navigates.

---

## 2. Target model

```
/  ──redirect──▶  /projects            Projects overview  (landing page)
                        │
                        │ open card / row
                        ▼
                  /projects/:id        Project workspace  (editor, unchanged internals)
                        │
                        │ "← All projects" / switcher / browser back
                        └──────────────▶  /projects
```

Principles:

- **Overview is the landing page.** No project is auto-selected on load.
- **Names are the primary content.** A project name is never rendered next to more than one icon in a
  list; long names get a whole row/card to wrap or truncate at ≥40 characters.
- **Navigation and management are separate surfaces.** The global switcher only switches. Create /
  rename / delete / archive / members live on the overview page and in project settings.
- **Everything is addressable.** `/projects` and `/projects/:id` survive refresh and deep links.

---

## 3. Routes

No router dependency is needed: `backend/app/main.py` already serves `index.html` for any unknown path
(`spa_fallback`), so client routes work on refresh. Use the History API directly.

| Path | View | Behaviour |
|---|---|---|
| `/` | redirect → `/projects` | `history.replaceState` on mount, render overview immediately (no flash, no server redirect) |
| `/projects` | **Projects overview** (new) | landing page after sign-in |
| `/projects/:id` | **Workspace** (existing `App` editor body) | deep-linkable; unknown/forbidden id → overview + inline error |
| `/accept-invite?token=` | unchanged | checked **before** the auth guard, as today |
| `/reset-password?token=` | unchanged | same |
| anything else | overview | replace URL with `/projects` |

Rules:

- Route parsing is a pure function (`parseRoute(pathname)` → `{kind:'overview'|'workspace'|'login'|…, id?}`),
  unit-testable, no dependency.
- Auth guard order stays: invite → reset → auth loading → login (with `returnTo` = current path) →
  route render. On successful login, `replaceState` to `returnTo` (fall back to `/projects`).
- `popstate` re-renders from the URL; project switching = `pushState('/projects/'+id)`, never `replace`,
  so Back returns to where the user was.
- On `/projects/:id` where the id is not in the user's project list: render the overview with an error
  banner "Project not found or you no longer have access" and replace the URL with `/projects`.
- Open cards/rows must be real `<a href="/projects/:id">` elements (modifier-click / middle-click /
  right-click → open in new tab must work), with an `onClick` that calls `preventDefault()` + `navigate()`
  for plain left clicks.

---

## 4. Projects overview page

### 4.1 Layout

```
┌────────────────────────────────────────────────────────────────────────────┐
│ [P] PlantPad                                          [☾] [Nick ▾] [⚙]    │  slim header, 46 px
├────────────────────────────────────────────────────────────────────────────┤
│  Projects · 12                                    [ + New project ]        │  page head
│  [ 🔍 Search projects…           ]  [All ▾] [Last edited ▾]     [▦] [☰]    │  toolbar, sticky
│                                                                            │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐          │
│  │ Architecture     │  │ Onboarding Flow  │  │ Marketing Site   │          │  grid: cards
│  │ Diagrams         │  │ editor · shared  │  │                  │          │  min 260 px
│  │ 8 files · 2 h    │  │ 4 files · 2 d    │  │ 12 files · 3 d ⋮ │          │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘          │
│                                                                            │
│  ▸ 48 px page padding, max-width 1200 px, content centred                  │
└────────────────────────────────────────────────────────────────────────────┘
```

- Header: brand + dark-mode toggle + avatar menu + settings only. **No File / Edit / Help menus** —
  they are workspace-scoped. (`Templates` and `Style` belong to the workspace.)
- Page head: `Projects` (22 px/700) + muted count; primary `+ New project` on the right.
- Toolbar: search (240–320 px), filter select, sort select, segmented grid/list toggle (persisted in
  `localStorage: plantpad_projects_view`, default grid).
- Body scrolls; the toolbar sticks to the top of the scroll container. Page padding 32–48 px,
  max-width 1200 px.
- Responsive: grid = `repeat(auto-fill, minmax(260px, 1fr))`, gap 16 px. One column below 640 px.
  List view is a table; below 880 px list collapses to cards (same data, same menu).

### 4.2 Cards

Single clickable `<a>` covering the card, plus a kebab button pinned bottom-right.

- Name: 15 px/600, 2-line clamp (`-webkit-line-clamp:2`), full title in `title=` attribute.
- Meta line: `n files · edited 2 h ago` (muted, 12 px).
- Role chip (**only when `role !== 'owner'`**): `shared · editor` / `shared · viewer`.
- Kebab `⋮` opens a menu anchored bottom-right: `Open`, `Rename`, `Manage members` (owner only),
  `Archive`, `Delete` (danger, last). The menu must `stopPropagation()` so it never opens the project;
  it is the *only* place a project mutates from this page.
- Hover: border → accent, subtle shadow. Focus ring on the whole card (keyboard: Tab to card, Enter opens,
  `Shift+F10`/`ContextMenu` key opens the kebab menu).

### 4.3 List rows

Columns: `Name` (flex, 15 px/600, single line + ellipsis), `Role` (chip, owner hidden), `Files`,
`Last edited`, `⋮`. Row height 52 px, hover tint, whole row is the link (name is the anchor, row
`onClick` delegates for pointer convenience).

### 4.4 Search, filter, sort

- Search: client-side, case-insensitive substring on name; 150 ms debounce is unnecessary at this size —
  filter on input. Shows `Search projects…` placeholder; `Esc` clears.
- Filter (`All ▾`): **All** (default), **Yours** (`role === 'owner'`), **Shared with you**
  (`role !== 'owner'`), **Archived** (only when archive ships — see §7).
- Sort (`Last edited ▾` default): Last edited, Name (A–Z), Date created. Owner/role chips are not sortable.
- Filter/sort/search are reflected **only in component state in v1** (bookmarkable query params are a
  follow-up); the view toggle persists.
- Count line always reflects the filtered set (`12 projects` → `3 of 12 projects` while filtering).

### 4.5 States

| State | Trigger | Rendering |
|---|---|---|
| **Loading** | `projects` not yet fetched | 6 skeleton cards (shimmer blocks, correct card dimensions — no layout jump, no full-page spinner) |
| **Ready** | ≥1 project | grid/list as above |
| **Empty** | fetch ok, 0 projects (defensive: backend auto-creates "My Diagrams", so realistically only after deleting the last project) | centred block: diagram glyph, `No projects yet`, one sentence, primary `+ Create a project` |
| **No results** | projects exist, filter/search yields 0 | centred block: `No projects match “xyz”`, `Clear search` link; keep toolbar interactive |
| **Error** | list request failed | page-level banner above the toolbar: `Couldn't load your projects.` + `Retry`; if a previous list exists, keep showing it greyed/behind the banner rather than blanking the page |
| **Error on action** | create/rename/delete fails | inline dialog error text (reuse `Dialog`), never `alert()` |

Skeletons, empty and no-results blocks all preserve the toolbar so the page never appears "broken but
unclickable".

### 4.6 Many projects

- 200 projects must stay usable: search + filter are the primary tools, list/grid scrolls with the
  toolbar sticky.
- No pagination in v1. If the count exceeds 100, render the first 100 and append a `Show all N projects`
  button at the bottom of the grid (cheap guard against a single-page DOM blowup).
- The switcher panel (§5) caps its visible list at 8 rows + scroll, and shows its own filter input as
  soon as the user has >8 projects.

### 4.7 Create flow

1. `+ New project` (page head, and footer of the switcher) opens `CreateProjectDialog` — the existing
   `Dialog` component in input mode: title `New project`, placeholder `Project name`, primary `Create`,
   autofocus, `Enter` submits, `Esc` cancels, empty/whitespace disables the button.
2. On success: navigate to `/projects/:id` immediately (matches today's create→switch behaviour) and
   show the workspace with an empty file tree (existing `No files yet.` plus the sidebar `+ File` action).
3. On failure: keep the dialog open, show the backend message inline.
4. Optional polish: prefill `Untitled project` selected-on-focus, so Enter alone creates a named project.

---

## 5. Global project switcher (workspace only)

> **Removed:** the workspace project switcher (chip, panel and its create dialog) was removed on request; the sidebar now shows only the `← All projects` link.

`ProjectSwitcher.tsx` is rewritten to be **navigation only**.

```
┌ sidebar 260 px ──────────┐
│ ← All projects           │   12 px link, muted → accent on hover
│ ┌──────────────────────┐ │
│ │ PlantPad Marketing…▾ │ │   chip, full 236 px, ellipsis, tooltip = full name
│ └──────────────────────┘ │
│ ┌ panel 340 px ────────┐ │
│ │ 🔍 Filter projects…  │ │   only when projects > 8
│ │ ✓ Architecture Diag. │ │   current: accent text + ✓, no badge
│ │   Onboarding Flow    │ │   row = name only (single line, ellipsis at panel width)
│ │   Marketing Site     │ │   shared projects: muted “editor” suffix, no pill
│ │   Style Experiments  │ │
│ │ ──────────────────── │ │
│ │ + New project        │ │
│ │ All projects  →      │ │
│ └──────────────────────┘ │
└──────────────────────────┘
```

Rules — each one maps to a root cause in §1:

- **Row = name only.** No rename/delete/members buttons, no role pill in the panel. Shared projects get a
  muted `editor`/`viewer` suffix inside the same text run, not a chip. (Kills cause 1 and 2.)
- **Panel width 340 px**, `position:absolute; left:10px; width:340px`, overlapping the editor — no longer
  clamped to the sidebar. (Kills cause 3.)
- **Chip** shows the active project name; `title` attribute carries the full name.
- Selecting a row → `navigate('/projects/'+id)` and close. Selecting the active row just closes.
- Rows are `<a>`; `Enter`/`Space`/`↑`/`↓` supported, `Esc` closes and returns focus to the chip.
- Footer has exactly two items: `+ New project` (opens the same create dialog and navigates into it) and
  `All projects →` (`/projects`). (Kills cause 4.)
- No `alert()`/`confirm()` anywhere in this component; failures surface in the dialog.
- Empty list (should not happen, but reachable if the active project was deleted in another tab):
  `No projects yet` + `Create a project` + `All projects →`.

Removed from this component: `.project-actions`, `.project-role-badge`, inline rename input, the create
form, and the `MemberModal` mount. `MemberModal` moves to the overview page (and to project settings).

---

## 6. Project settings (actions while inside a project)

Per-project management is reachable without leaving the workspace, but not from the switcher list:

- Add a `Project` item to the **Edit** menu → opens a small **Project settings** dialog:
  name (owner only, editable), role/members summary, `Manage members…` (owner only, mounts `MemberModal`),
  `Archive`, `Delete` (danger, confirm).
- Rationale: discoverable for the owner, invisible clutter for everyone else, and it mirrors the overview
  card menu so there is exactly one mental model of "where project actions live".
- Deleting the project you are currently in → `navigate('/projects')` with a toast/status message.
  Renaming from here updates the chip and the overview list without a reload.

---

## 7. Backend deltas (small, required for the full spec)

Current `ProjectOut` is `{id, name, owner_id, role}` and `projects` has `created_at` only. Awarding:

| Field / endpoint | Why | Size |
|---|---|---|
| `ProjectOut.created_at` | "Date created" sort + card meta fallback | expose existing column (1 line/query) |
| `ProjectOut.file_count` | card meta `n files` | one `os.walk`/`len()` over the project dir; compute for the page of projects returned |
| `ProjectOut.updated_at` | "+ last edited" sort and card meta | column + bump on file save (`workspace.py`); fallback: max mtime of project dir if column absent |
| `PATCH /api/projects/{id}/archive` `{archived:bool}` | Archive/Restore | `archived_at TEXT NULL` column + include in `list_projects` filter (`?include_archived=`) |

Degradation rules while these are missing: hide `Files`/`Last edited` meta (show `Created` instead if
`created_at` exists, otherwise nothing), hide `Archive` from menus, keep the `Last edited` sort option
disabled. The overview must be shippable with only the existing endpoint.

Out of scope for this change: tags/labels, project duplication, trash/restore-30-days, per-project
favourites, share links, pagination cursors, multi-select bulk actions. (Overleaf has these; this spec
deliberately keeps the first version to create / open / rename / delete / archive / members.)

---

## 8. Component inventory

New files under `frontend/src/`:

| Component | Path | Responsibility |
|---|---|---|
| `parseRoute` / `navigate` / `useRoute` | `lib/router.ts` | pure path parser + History API helpers + `popstate` hook |
| `ProjectsOverviewPage` | `components/projects/ProjectsOverviewPage.tsx` | layout, toolbar, states, filtering/sorting, dialogs |
| `ProjectGrid` / `ProjectList` | `components/projects/ProjectGrid.tsx`, `ProjectList.tsx` | presentational collections |
| `ProjectCard` | `components/projects/ProjectCard.tsx` | anchor card, name clamp, meta, kebab trigger |
| `ProjectRow` | `components/projects/ProjectRow.tsx` | table row variant |
| `ProjectCardMenu` | `components/projects/ProjectCardMenu.tsx` | anchored menu: Open / Rename / Members / Archive / Delete; permission-aware |
| `CreateProjectDialog` | `components/projects/CreateProjectDialog.tsx` | thin wrapper over `Dialog` (input mode) |
| `RenameProjectDialog` | reusable inside overview + settings | same wrapper, prefilled name |
| `OverviewHeader` | `components/projects/OverviewHeader.tsx` | slim header (brand, dark mode, avatar, settings) |
| `EmptyState` | `components/projects/EmptyState.tsx` | shared empty / no-results / error block |
| `ProjectsSkeleton` | `components/projects/ProjectsSkeleton.tsx` | 6-card shimmer |

Modified:

| File | Change |
|---|---|
| `App.tsx` | route-aware shell: parse route; render overview vs workspace; drop the auto-select of `projects[0]`; add `projectsStatus`/`projectsError`; fetch list once; `navigate()` on open/switch/delete |
| `components/ProjectSwitcher.tsx` | rewritten per §5 (navigation only) |
| `components/Sidebar.tsx` | add `← All projects` row; switcher props shrink to `{activeProject, projects, onOpenProjects}` |
| `components/Header.tsx` | add `Project → Project settings…` item to the Edit menu (owner-gated) |
| `styles/app.css` | new `.projects-page*`, `.project-card*`, `.projects-toolbar*`, `.project-switcher-panel`; **delete** `.project-actions`, `.project-role-badge`, `.project-panel`, `.project-item`, `.project-new-form` once unused |
| `types.ts` | `Project` gains optional `created_at?`, `updated_at?`, `file_count?`, `archived_at?` |
| `api/client.ts` | `projectsApi.archive(id, archived)`; list accepts `{includeArchived?: boolean}` |
| `components/Icon.tsx` | add `more` (⋮), `archive`, `trash`, `grid`, `list`, `check`, `arrowLeft` paths — `Icon` returns `null` for unknown names, so a missing key renders an empty button, not an error |

Reused as-is: `Dialog` (input + confirm + danger), `MemberModal`, `Avatar`, `.admin-page` shell pattern
for full-page layout, `AuthContext`, `loadSettings/saveSettings` for the view toggle. Note `Icon` has only
13 glyphs today (`fileText, folder, search, plus, x, download, settings, moon, command, fit, edit, copy`),
so every new icon must be added to `ICON_PATHS` explicitly.

State ownership: `projects` stays in `App` (single source of truth for both views) — pass to the overview
page as props, or lift to a `useProjects()` hook if `App` exceeds ~800 lines (it is at 795 today, so a hook
is the better call: `hooks/useProjects.ts` returning `{projects, status, error, refresh, create, rename, remove, archive}`).

---

## 9. Wireframe notes (list view, and switcher in context)

```
LIST VIEW
┌────────────────────────────────────────────────────────────────────────────┐
│ Name                         Role          Files   Last edited        ⋮     │  header row, 12 px caps
├────────────────────────────────────────────────────────────────────────────┤
│ Architecture Diagrams         [shared·editor]  8    2 hours ago        ⋮     │
│ Onboarding Flow                                 4    2 days ago         ⋮     │
│ Marketing Site                                 12    3 days ago         ⋮     │
└────────────────────────────────────────────────────────────────────────────┘
```

```
SWITCHER IN CONTEXT (workspace)
┌─────────────── 260 ───────────────┐┌──────────── editor ────────────────┐
│ ← All projects                    ││ File  Edit  Templates  Style …      │
│ ┌───────────────────────────────┐ ││                                     │
│ │ PlantPad Marketing Site     ▾ │ ││                                     │
│ └───────────────────────────────┘ ││                                     │
│ ┌──── 340 px panel ─────────────┐ ││                                     │
│ │ 🔍 Filter projects…           │ ││                                     │
│ │ ✓ Architecture Diagrams       │ ││  panel overlays the editor,         │
│ │   Onboarding Flow   editor    │ ││  never squeezes it                  │
│ │   Marketing Site              │ ││                                     │
│ │ ───────────────────────────── │ ││                                     │
│ │ + New project                 │ ││                                     │
│ │ All projects               →  │ ││                                     │
│ └───────────────────────────────┘ ││                                     │
│ [+ File] [+ Folder]               ││                                     │
│ [🔍 Find in project…]             ││                                     │
└───────────────────────────────────┘└─────────────────────────────────────┘
```

---

## 10. Acceptance criteria

Numbered so the follow-up cards can cite them.

**Navigation**
1. `/` renders the projects overview (after a `replaceState` to `/projects`); no project is opened
   automatically on load.
2. `/projects/:id` loads the workspace directly, including after a hard refresh, with the correct
   project's file tree and the switcher chip showing that project's name.
3. Unknown / forbidden `:id` → overview with an error banner, URL replaced by `/projects`.
4. `/accept-invite` and `/reset-password` continue to work before auth and are unaffected by routing.
5. Browser Back from a project returns to the overview; Back again returns to the previous page (no
   history pollution from opening a project twice).
6. Sign-in from a deep link returns the user to that deep link.
7. Cmd/Ctrl-click or middle-click on a project card opens `/projects/:id` in a new tab.

**Readability**
8. In the overview grid, a 40-character project name is fully readable without truncation at ≥1200 px
   viewport; in list view it is single-line with ellipsis and a `title` tooltip.
9. Switcher rows contain **at most one** non-name element (the muted role suffix) and **zero** action
   buttons; at 260 px sidebar width a 28-character name is fully visible before ellipsis.
10. The switcher panel is ≥320 px wide and overlays, rather than clips against, the sidebar.

**Actions**
11. Create project is available from exactly two entry points — overview page head and switcher footer —
    both open the same dialog and land in the new project.
12. Rename, manage members, archive and delete are reachable from the project's card/row menu and from
    Edit → Project settings; none of them are present in the switcher.
13. Non-owner roles see Rename / Members / Delete / Archive hidden; the backend 403 is still handled
    gracefully if a request slips through.
14. Delete asks for confirmation naming the project, and deleting the open project navigates to the
    overview without a full page reload.
15. No `alert()`/`confirm()`/`prompt()` remain in project management paths.

**States & scale**
16. Loading shows skeleton cards with the toolbar present; error shows a retry banner without blanking an
    existing list; empty and no-results states are distinct and both offer a next action.
17. With 120 projects: search narrows within one keystroke, the count updates, the toolbar stays visible
    while scrolling, and the switcher lists/search works without horizontal clipping.
18. All project actions require ≤2 clicks from the overview and ≤3 from inside a workspace.

---

## 11. Open questions (non-blocking, defaults chosen)

| Question | Default taken |
|---|---|
| Does "archive" need to exist in v1? | Yes if the `archived_at` delta in §7 lands; otherwise the menu item stays hidden. Non-destructive either way. |
| Grid or list as the default view? | Grid (more name room, Overleaf-like). Toggle persists per browser. |
| Should the overview paginate? | No; search/filter + `Show all` guard at 100. |
| Keep the sidebar at 260 px? | Yes — the switcher panel now escapes that constraint, so the workspace layout is untouched. |
| Move File/Edit menus to the overview? | No — they stay workspace-scoped; the overview only exposes account/settings/dark-mode. |
