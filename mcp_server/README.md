# PlantPad MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that exposes
PlantPad projects, files and PlantUML rendering to MCP clients (Claude Desktop,
Claude Code, Cursor, custom agents) over **stdio**.

It reuses PlantPad's own backend for everything that touches data — the same
SQLite schema, the same workspace/path guards, the same Java + PlantUML render
pipeline — so files created through MCP show up in the web app immediately and
renders match the editor preview pixel for pixel.

> **Status: partially implemented.** The project tools (`list_projects`,
> `create_project`, `delete_project`) and the file/folder tools (`list_files`,
> `read_file`, `create_file`, `rename_file`, `delete_file`, `create_folder`,
> `delete_folder`) are live and covered by tests. `render_plantuml` is still
> declared without a handler: calling it returns a structured
> `not_implemented` error. The tool surface, transport, config and error
> contract below are stable and are what the remaining implementation work
> plugs into.

---

## Layout

```
mcp_server/
├── plantpad_mcp/
│   ├── __main__.py     python -m plantpad_mcp
│   ├── config.py       PLANTPAD_MCP_* env parsing + backend env bridge
│   ├── context.py      ToolContext passed to every handler
│   ├── errors.py       error codes, ToolError, MCP error result
│   ├── plantpad.py     bridge to backend/app (settings, storage, renderer)
│   ├── registry.py     ToolSpec/ToolRegistry: schemas, validation, dispatch
│   ├── schemas.py      pydantic input/output models for every tool
│   ├── server.py       MCP Server assembly + stdio runner + CLI
│   └── tools/
│       ├── projects.py list_projects, create_project, delete_project
│       ├── files.py    list_files, read_file, create_file, rename_file,
│       │               delete_file, create_folder, delete_folder
│       └── render.py   render_plantuml
├── tests/              unit, CLI, bridge and end-to-end stdio tests
└── pyproject.toml
```

## Requirements

- Python 3.11+ (the repository and CI use 3.13)
- Java + the PlantUML jar for rendering (`PLANTPAD_PLANTUML_JAR_PATH`,
  default `/opt/plantuml/plantuml.jar`) — only needed once `render_plantuml`
  is implemented
- The backend's Python dependencies, because handlers import `backend/app`

## Install

```bash
python -m venv mcp_server/.venv
mcp_server/.venv/bin/pip install -r backend/requirements.txt -r mcp_server/requirements.txt

# Optional but recommended: make the package importable from any directory and
# install the `plantpad-mcp` console script.
mcp_server/.venv/bin/pip install -e mcp_server
```

The MCP SDK is pinned to `>=1.2,<2`: 2.x requires `starlette >= 1.10`, which
conflicts with the `starlette` version FastAPI 0.115 pins in `backend/`.

## Run

```bash
# From the repository root, with the package installed (`pip install -e`):
mcp_server/.venv/bin/python -m plantpad_mcp --storage-root ./data

# Without installing, the module has to be on PYTHONPATH:
PYTHONPATH=mcp_server mcp_server/.venv/bin/python -m plantpad_mcp --storage-root ./data
```

The server speaks MCP on **stdout** and logs to **stderr**; running it by hand
just waits for a client on stdin. Useful diagnostics:

```bash
mcp_server/.venv/bin/python -m plantpad_mcp --check       # effective config + tool count
mcp_server/.venv/bin/python -m plantpad_mcp --list-tools  # full JSON tool catalogue
```

Only the `stdio` transport is supported today; `--transport http` is rejected
explicitly rather than silently ignored.

## Connect a client

### Claude Desktop / Claude Code / generic MCP client

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or
`%APPDATA%\Claude\claude_desktop_config.json` (Windows) — Linux clients
generally use the same shape:

```json
{
  "mcpServers": {
    "plantpad": {
      "command": "/path/to/PlantPad/mcp_server/.venv/bin/python",
      "args": [
        "-m", "plantpad_mcp",
        "--storage-root", "/path/to/PlantPad/data"
      ],
      "env": {
        "PLANTPAD_MCP_LOG_LEVEL": "INFO",
        "PLANTPAD_PLANTUML_JAR_PATH": "/opt/plantuml/plantuml.jar"
      }
    }
  }
}
```

If you did **not** `pip install -e mcp_server`, point the client at the package
directory instead of relying on `cwd` (desktop clients do not set it):

```json
{
  "mcpServers": {
    "plantpad": {
      "command": "/path/to/PlantPad/mcp_server/.venv/bin/python",
      "args": ["-m", "plantpad_mcp", "--storage-root", "/path/to/PlantPad/data"],
      "env": { "PYTHONPATH": "/path/to/PlantPad/mcp_server" }
    }
  }
}
```

After installing the console script, `"command"` can be
`/path/to/PlantPad/mcp_server/.venv/bin/plantpad-mcp` with `args` starting at
`--storage-root`.

**Point the server at the storage root the web app writes to.** If PlantPad
runs in Docker, that is the host directory mounted at `/data` (see
`docker-compose.yml`); pointing the server at a different folder gives it an
empty workspace.

## Configuration

`PLANTPAD_MCP_*` variables win over the plain `PLANTPAD_*` ones; the latter are
only used as fallbacks. Everything can also be overridden per launch with the
CLI flags shown.

| Variable | Default | Meaning |
|---|---|---|
| `PLANTPAD_MCP_STORAGE_ROOT` | `PLANTPAD_DATA_DIR`, else `<repo>/data` | PlantPad data directory (contains `auth.db` and `projects/`). |
| `PLANTPAD_MCP_RENDER_OUTPUT_DIR` | `<storage root>/renders` | Where rendered images are written when no `output_path` is given. |
| `PLANTPAD_MCP_LOG_LEVEL` | `INFO` | `DEBUG`/`INFO`/`WARNING`/`ERROR`/`CRITICAL`, on stderr. |
| `PLANTPAD_MCP_RENDER_TIMEOUT_SECONDS` | `30` | Default render timeout; also exported to the renderer. |
| `PLANTPAD_MCP_MAX_SOURCE_BYTES` | `1048576` | Largest accepted PlantUML source. |
| `PLANTPAD_MCP_USER_ID` | `1` | PlantPad user the server acts as (project ownership/ACL checks). |
| `PLANTPAD_MCP_USER_EMAIL` | unset | Optional e-mail recorded for that user in results. |
| `PLANTPAD_MCP_BACKEND_DIR` | `<repo>/backend` | Where `app/` (the reused backend) lives. |
| `PLANTPAD_PLANTUML_JAR_PATH` | `/opt/plantuml/plantuml.jar` | PlantUML jar used for rendering. |
| `PLANTPAD_JAVA_BINARY` | `java` | Java executable. |

CLI flags: `--storage-root`, `--render-output-dir`, `--log-level`,
`--transport stdio`, `--check`, `--list-tools`.

Config errors (bad level, non-numeric timeout, missing backend) print a
message naming the offending variable to **stderr** and exit `2` — never a
traceback and never anything on stdout, so a client sees a clean failure.

## Tools

Every tool result is an envelope:

```json
{ "ok": true,  "tool": "list_projects", "data": { ... } }
{ "ok": false, "tool": "list_projects",
  "error": { "code": "not_found", "message": "...", "details": { ... }, "retryable": false } }
```

Failures set `isError: true` and carry the same JSON in both `content[0].text`
and `structuredContent`, so both text-only and structured clients work.

| Tool | Arguments | `data` on success |
|---|---|---|
| `list_projects` | `include_archived?: bool = false` | `projects[]`: `id`, `name`, `path`, `created_at`, `updated_at`, `file_count`, `archived_at` |
| `create_project` | `name: string` (1–120 chars) | `id`, `name`, `path`, `created_at` |
| `delete_project` | `project_id: int`, `confirm: bool` (must be `true`) | `id`, `name`, `deleted` |
| `list_files` | `project_id: int`, `path?: string`, `recursive?: bool = true` | `project_id`, `path`, `nodes[]` (`type`, `name`, `path`, `size`, `modified`, `children`), `file_count`, `folder_count` |
| `read_file` | `project_id: int`, `path: string` | `path`, `type`, `size`, `modified`, `content` |
| `create_file` | `project_id: int`, `path: string`, `content?: string = ""`, `create_parents?: bool = false`, `overwrite?: bool = false` | `path`, `type`, `size`, `modified`, `created` |
| `rename_file` | `project_id: int`, `path: string`, `new_path: string`, `create_parents?: bool = false` | `path`, `previous_path`, `type`, `size`, `modified` |
| `delete_file` | `project_id: int`, `path: string` | `path`, `type`, `deleted`, `size`, `modified` |
| `create_folder` | `project_id: int`, `path: string`, `create_parents?: bool = false` | `path`, `type`, `created`, `size`, `modified` |
| `delete_folder` | `project_id: int`, `path: string`, `recursive?: bool = false` | `path`, `type`, `deleted`, `removed_entries`, `size`, `modified` |
| `render_plantuml` | `source?: string` XOR `path?: string`, `project_id?: int`, `format?: "svg" \| "png" = "svg"`, `output_path?: string`, `timeout_seconds?: number` | `format`, `mime_type`, `width`, `height`, `byte_size`, `render_ms`, `content_base64`, `output_path`, `warnings[]` |

Notes:

- Project tools reuse `backend/app/projects.py`: MCP-created projects are the
  same rows in `auth.db` and the same `projects/<id>/diagrams` directories the
  web app serves, so they appear in the sidebar immediately.
- `list_projects` is read-only. It does **not** run the web app's first-visit
  bootstrap that creates a `My Diagrams` project; projects only appear when
  something creates them.
- `create_project` trims the name and rejects empty names, `/` or `\` separators
  and control characters with `validation_failed`; names are unique per user
  case-insensitively, and a clash returns `conflict` with
  `details.existing_project_id`.
- `delete_project` needs `confirm: true`; without it the call fails with
  `validation_failed` and nothing is touched. Deletion removes the database row
  and the whole `projects/<id>/` directory.
- The server acts as `PLANTPAD_MCP_USER_ID` (default `1`). Creating a project
  fails with `config_error` when that user is not in the database — point the
  server at an existing PlantPad data directory, or let the web app initialise
  it once with `PLANTPAD_ADMIN_EMAIL` set.
- All paths are project-relative POSIX paths. Absolute paths, `..`, hidden
  `.folder` components and disallowed extensions are rejected (the reused
  `backend/app/security.py` guard), which also resolves symlinks and refuses any
  that lead outside the project, so a client cannot escape the project or write
  outside PlantPad's data directory.
- File tools reuse `backend/app/workspace.py`, so `list_files` sees (and
  `create_file` writes into) exactly the tree the app's sidebar shows. `list_files`
  reports `size`/`modified` per entry, hides hidden entries and file types the
  editor does not open, and nests children when `recursive` (the default).
- Read-only calls (`list_files`, `read_file`) need viewer access; every mutating
  call needs editor/owner, using the same project ACL as the HTTP API
  (`forbidden` otherwise, `not_found` for projects the user cannot see).
- `create_folder` and `rename_file` honour `create_parents` just like
  `create_file`: a missing parent is `not_found`, and a component that is
  already a file is `conflict`. Creating an existing path is `conflict`.
- `delete_folder` refuses a non-empty folder with `validation_failed` unless
  `recursive: true`; `removed_entries` reports how many files and folders went
  with it. Missing paths (or a folder where a file is expected and vice versa)
  are structured `not_found` errors, never a crash.
- Overwriting a file (`overwrite: true`) snapshots the previous content through
  `workspace.write_file`, so the app's version-history endpoint keeps working
  for MCP edits.
- `delete_project` and `delete_folder` are destructive and annotated as such;
  `delete_project` additionally requires `confirm: true`.
- `render_plantuml` takes exactly one of `source` / `path` (enforced by the
  schema) and returns the image inline as base64 unless `output_path` is given.
  Invalid diagrams fail with `plantuml_syntax_error` and `details.line` when
  PlantUML reports a line.
- `create_file` only creates parent folders with `create_parents: true` and
  only replaces existing files with `overwrite: true`.

### Error codes

`not_implemented`, `invalid_arguments`, `unknown_tool`, `not_found`,
`conflict`, `forbidden`, `validation_failed`, `render_failed`,
`plantuml_syntax_error`, `timeout`, `config_error`, `internal_error`.

Every code has a one-line description in `plantpad_mcp/errors.py`; the same
list is embedded in each tool's `outputSchema`.

## Adding or implementing a tool

A tool group is one module under `plantpad_mcp/tools/`. Registration is
declarative — the entrypoint never changes. The real `read_file` in
`tools/files.py` has this shape:

```python
# plantpad_mcp/tools/files.py
from ..registry import ToolSpec

def register(registry: ToolRegistry) -> None:
    registry.register(
        ToolSpec(
            name="read_file",
            title="Read file",
            description="Return the source of a project file ...",
            input_model=ReadFileInput,       # pydantic model in schemas.py
            output_model=ReadFileOutput,
            handler=_read_file,              # sync or async
            implemented=True,
            read_only=True,
            idempotent=True,
        )
    )

def _read_file(ctx: ToolContext, args: ReadFileInput) -> ReadFileOutput:
    workspace = plantpad.import_backend("workspace", ctx.config)
    return ReadFileOutput(path=args.path, content=workspace.read_file(args.path, args.project_id))
```

The registry derives `inputSchema`/`outputSchema` from the pydantic models,
validates arguments before the handler runs, wraps the return value in the
success envelope, and maps errors:

| Handler does | Client sees |
|---|---|
| returns a dict or pydantic model | `{"ok": true, "data": ...}` |
| raises `ToolError` / `NotImplementedToolError` | that error code |
| raises a FastAPI `HTTPException` (via reused backend code) | mapped code (`404 → not_found`, `409 → conflict`, …) |
| raises anything else | `internal_error` (details in the server log) |

Start the implementation of a stub by adding the handler function, setting
`handler=...` on its `ToolSpec` and flipping `implemented=True`. Until then the
registry returns `not_implemented` without calling anything.

## Tests

```bash
mcp_server/.venv/bin/python -m pytest mcp_server
```

The suite covers config parsing and validation, schema/annotation generation,
argument validation, the error contract, the CLI, the `backend/app` bridge, the
project tools against a real temporary SQLite database (create → list → delete →
list, duplicate names, the `confirm` gate, archived projects), the file/folder
tools (nesting, file-in-folder creation, `create_parents`/`overwrite`, version
snapshots, traversal and symlink escapes, recursive vs non-recursive folder
delete, missing-path errors, ACLs), and real end-to-end sessions: they spawn
`python -m plantpad_mcp` over stdio, perform `initialize` and `tools/list`, drive
the project and file round-trips over the protocol, and assert the remaining
unimplemented tool returns a structured `not_implemented` error. All tests run
against temporary storage roots (`tmp_path`), never the real `data/` directory.
