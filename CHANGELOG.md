# Changelog

All notable changes to Koder are documented here.

## [2.0.0] — 2026-12-19

Major upgrade of the 1.2a IDE, same stack (Express + Monaco), same identity.

### Added
- **Spark 2.0 interpreter** (`lib/spark.js`, exportable and unit-tested):
  numbers, arithmetic expressions (`+ - * / %`, parentheses, unary minus),
  string concatenation with `+`, comparisons (`== != < <= > >=`),
  `and`/`or`/`not`, booleans, `if`/`else`/`end` blocks, `repeat`/`end`
  loops, line-numbered errors, and step/iteration/output caps.
  Fully backward compatible with Spark 1.x programs.
- **Python runner** for `.py` files with `python3`/`python`/`py`
  detection and an honest error when Python is not installed, plus PY
  file badges, highlighting and a `workspace/main.py` sample.
- **Command palette** (`Ctrl/Cmd+K` or `Ctrl+Shift+P`) with real commands:
  open file, save, run, format, new file/folder, toggle terminal, themes,
  modes, workspace search, minimap/autosave toggles.
- **Themes**: Dracula (dark), Midnight and Light, persisted in localStorage.
- **Settings panel**: font size, minimap toggle, autosave toggle —
  persisted and applied live to Monaco.
- **Workspace search**: `GET /api/search` plus a sidebar search panel that
  opens results at the matching line (capped, skips binary/ignored files).
- **Health endpoint**: `GET /api/health` with version and runner availability.
- **Test suite**: `npm test` runs real `node:test` tests for Spark,
  path security, search, the HTTP API and the JS/Python/Spark runners.
- **CI** (Node 20 + 22) and a **release workflow** that zips the source
  onto `v*` tag releases.
- Wiki drafts in `docs/wiki/` and real screenshots in `docs/screenshots/`.
- Spark editor upgrades: 2.0 keywords, completion snippets and a
  document formatter for `.spark` files.

### Changed
- Version badge and branding updated to **v2.0**; Welcome screen gained a
  Python Quick Start card and a Spark 2.0 guide.
- `counter_app.spark` sample upgraded to demonstrate Spark 2.0 while
  keeping the original counter app.
- Runner responses now include the runner name and truncation/timeout
  flags alongside stdout, stderr, exit code and duration.
- Editor models are kept per tab (switching tabs no longer recreates them).

### Security
- Path guard rewritten: sibling-prefix escapes (`../workspace-evil/…`)
  and absolute paths are rejected, not just `..` traversal.
- JSON body and file size limits (1 MB).
- Runners spawn with argument arrays and no shell, a 15 s timeout and a
  256 KB output cap.

## [1.2a] — package 1.2.0

- Welcome / Advanced multi-mode view with Quick Start cards, shortcuts
  reference and an interactive Spark guide.
- Spark language integration: custom Monaco highlighting/completions and
  the native micro-app interpreter (`app`, `author`, `set`, `print`, `show`).
- Multi-tab editor with unsaved indicator, format document action.
- Workspace explorer with CRUD, JS/C#/SP icon badges, ignored build folders.
- JavaScript and C# runners with 15 s timeout and terminal stats.
- Path-traversal guard confining file operations to `workspace/`.

## [1.1]

- Workspace explorer improvements and runner/terminal polish on the way
  to the 1.2a multi-mode release.

## [1.0]

- First Koder: Express + Monaco web IDE with workspace file management
  and JavaScript/C# execution in the browser.

---

*History note: Koder 1.x was built by Perseu with **Jules**, Google Labs'
coding agent (`google-labs-jules[bot]` contributor), which went read-only
in late 2026 ahead of its shutdown on 2026-12-31. Koder 2.0 continues
their work with PawOps 🐾.*
