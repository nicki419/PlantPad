# PlantPad Documentation

PlantPad is a browser-based workspace for writing and previewing
[PlantUML](https://plantuml.com/) diagrams alongside Markdown notes.

> Everything lives in your projects on the server: create a project, add
> `.puml` or `.md` files, and the workspace keeps your edits in sync.

## Getting started

1. Sign in and create a project from the **Projects** page.
2. Use the sidebar to create a new file or folder.
3. Open a `.puml` file to edit its source and see the rendered diagram.
4. Open a `.md` or `.markdown` file to edit it and see a rendered Markdown preview.

## Workspace layout

The workspace is split into a source editor on the left and a preview on the
right. Drag the divider to resize the panes, or maximize either pane.

| Pane | Shows | Works with |
| --- | --- | --- |
| Editor | Plain-text source with syntax highlighting | `.puml`, `.md`, `.markdown` |
| Preview | Rendered PlantUML SVG | `.puml` |
| Markdown preview | Rendered Markdown and GFM | `.md`, `.markdown` |

Use the **⤢** button in a pane's toolbar to maximize it, and press it again to
restore the split view.

## Editing diagrams

A minimal diagram looks like this:

```plantuml
@startuml hello
Alice -> Bob: Hello from PlantPad
@enduml
```

- Live mode re-renders automatically as you type.
- Manual mode waits until you press **Render** in the preview toolbar.
- **Format / optimize** (`Shift+Ctrl/Cmd+F`) cleans up spacing and styling.
- **Export** (`Ctrl/Cmd+E`) opens Export Studio for SVG, PNG, and other formats.

## Writing Markdown

Markdown files use CommonMark plus GitHub-flavored Markdown extensions such as
tables, task lists, and strikethrough. Inline code like `isMarkdownPath` is
styled distinctly from fenced code blocks:

```ts
const preview = isMarkdownPath('notes/design.md');
```

Raw HTML is ignored, and unsafe link schemes are stripped before rendering.
Autosave writes changes to the server shortly after you stop typing; use
`Ctrl/Cmd+S` to save immediately.

## Navigation and settings

- **Projects** takes you back to the project list.
- **Docs** opens this built-in documentation.
- The account menu holds **Account…** and **Settings…**.
- Toggle dark mode from the moon button in the header.
- Templates and the Style Assistant are available from the workspace header.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open the command palette |
| `Ctrl/Cmd+S` | Save the current file |
| `Ctrl/Cmd+B` | Toggle the sidebar |
| `Ctrl/Cmd+E` | Open Export Studio |
| `Ctrl/Cmd+F` | Find in the editor |

For language details beyond PlantPad, see the
[PlantUML Language Guide](https://plantuml.com/guide).
