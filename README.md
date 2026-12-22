# Koder IDE 🚀

```text
██╗  ██╗ ██████╗ ██████╗ ███████╗██████╗
██║  ██║██╔═══██╗██╔══██╗██╔════╝██╔══██╗
███████║██║   ██║██║  ██║█████╗  ██████╔╝
██╔══██║██║   ██║██║  ██║██╔══╝  ██╔══██╗
██║  ██║╚██████╔╝██████╔╝███████╗██║  ██║
╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝╚═╝  ╚═╝ [v2.0]
```

**Koder** is a web-based IDE for **JavaScript**, **Python**, **C#** and **Spark** — Koder's own micro-app language. Write, format, search and run code in your browser with the Monaco editor (the engine behind VS Code), a workspace explorer, multi-tab editing and an integrated output terminal.

![Koder 2.0 welcome screen](docs/screenshots/welcome.png)

## Trailer

[![Watch the trailer](docs/trailer-poster.jpg)](docs/trailer.mp4)

*Click the poster to watch — 29 seconds — rescue #1, an IDE in your browser. Peace, Jules.*

## ✨ What's new in 2.0 (vs 1.2a)

- **⚡ Spark 2.0** — the interpreter is now a real, tested module (`lib/spark.js`): numbers, arithmetic (`+ - * / %`, parentheses), string concatenation, comparisons, `if`/`else`/`end`, `repeat`/`end` loops, line-numbered errors and step/iteration caps. Every Spark 1.x program still runs unchanged.
- **🐍 Python runner** — `.py` files run via `python3`/`python`/`py` detection, with an honest error when Python is missing. Python files get a **PY** badge and full syntax highlighting.
- **⌨️ Command palette** — `Ctrl/Cmd+K` (or `Ctrl+Shift+P`): open any file, save, run, format, new file/folder, toggle terminal, switch theme/mode, search workspace, toggle minimap/autosave.
- **🎨 Themes** — Dracula (dark), Midnight and Light, persisted across sessions.
- **⚙️ Settings panel** — font size, minimap toggle and autosave, persisted in `localStorage` and applied live to Monaco.
- **🔎 Workspace search** — search text across all workspace files from the sidebar; click a result to open the file at the matching line.
- **🔒 Hardened backend** — path guard now rejects sibling-prefix escapes (`../workspace-evil/…`) and absolute paths; 1 MB JSON/file limits; runners spawn without a shell, with a 15 s timeout, 256 KB output cap, exit code + duration + runner name in every response.
- **🩺 Health endpoint** — `GET /api/health` reports version and which runners are available on your machine.
- **🧪 Real tests** — `npm test` runs a `node:test` suite covering Spark 2.0, path security, search, the API and the runners. CI runs it on Node 20 and 22.

![Editing a Spark 2.0 file](docs/screenshots/editor-spark.png)

## Features

- **Workspace explorer** — recursive file tree with flat icon badges (**JS**, **PY**, **C#**, **SP**), create/rename/delete files and folders, collapsible folders, `node_modules`/`bin`/`obj` hidden.
- **Monaco editor** — syntax highlighting, multi-tab with unsaved-dot indicator, format document (including a Spark formatter), Spark completions/snippets.
- **Welcome / Advanced modes** — guided landing screen with Quick Start cards and the Spark 2.0 guide, or a focused editor with an expanded terminal.
- **Direct runners** — JavaScript (Node), Python 3, C# (.NET SDK) and Spark run from the IDE; output, stderr, exit code and duration land in the terminal panel. 15-second timeout stops runaway processes.
- **Shortcuts** — `Ctrl/Cmd+K` palette · `Ctrl/Cmd+S` save · `Ctrl/Cmd+Enter` run · `Alt+Shift+F` format · `Ctrl+F` find in file.

![Command palette](docs/screenshots/command-palette.png)

## ⚡ Spark 2.0 guide

Spark models micro-app dashboards: metadata, state, logs and rendered widgets.

```spark
app "User Engagement Counter"
author "Perseu"

set counter_value = 40 + 2
set active_users = 1024

print "Active users: " + active_users

if counter_value >= 42
  print "Counter goal reached!"
else
  print "Counter still warming up..."
end

set ticks = 0
repeat 3
  set ticks = ticks + 1
  print "Sync tick " + ticks
end

show counter_value
show ticks
```

| Syntax | Meaning |
|---|---|
| `app "Name"` / `author "Name"` | Micro-app metadata |
| `set x = <expression>` | Declare/update a variable (number, string or boolean) |
| `print <expression>` | Append a log line (`+` concatenates strings) |
| `show x` | Render a variable as a widget |
| `if <cond>` … `else` … `end` | Conditional block (`else` optional) |
| `repeat <n>` … `end` | Loop block (capped at 10,000 iterations) |
| `// comment` or `# comment` | Comments |
| `+ - * / %`, `( )`, `== != < <= > >=`, `and or not` | Operators |

Errors are line-numbered (`Spark error on line 4: Undefined variable "x"`), and step/output caps keep loops from hanging the IDE. Full reference: [docs/wiki/Spark-Language.md](docs/wiki/Spark-Language.md).

## 🚀 Getting started

Prerequisites:

- [Node.js](https://nodejs.org/) 18+ (required)
- Python 3 on PATH (optional, for the `.py` runner)
- [.NET SDK](https://dotnet.microsoft.com/) 8+ (optional, for the `.cs` runner)

```bash
npm install
npm start
# open http://localhost:3000
```

Run the tests:

```bash
npm test
```

Environment: `PORT` changes the port; `KODER_WORKSPACE` points the IDE at a different workspace folder.

## 🏗️ Architecture

```text
Koder 2.0
├── server.js          Express app factory + REST API (files, search, run, health)
├── lib/
│   ├── spark.js       Spark 2.0 interpreter (parser + capped executor)
│   ├── runners.js     JS / Python / C# / Spark runners (spawn, no shell)
│   └── workspace.js   securePath guard, file tree, workspace search
├── public/            Single-page frontend (Monaco via CDN, no build step)
├── workspace/         Your code lives here (samples included)
└── test/              node:test suite (Spark, workspace, API, runners)
```

API: `GET /api/health` · `GET /api/files` · `GET|POST|DELETE /api/file` · `POST /api/file/create` · `POST /api/file/rename` · `GET /api/search?q=…` · `POST /api/run`.

## ⚠️ Honest limits

- **Local/trusted use only.** The runners execute workspace code on the host machine — that's the point of an IDE, but it means you must never expose Koder to the internet or to untrusted users. There is no authentication or sandboxing.
- C# runs need the .NET SDK and use `workspace/KoderWorkspace.csproj`; Python runs need Python 3. `/api/health` (and the terminal on load) tells you what's available.
- Monaco, fonts and icons load from CDNs, so the editor UI needs internet access; the API and runners work offline.
- Files are capped at 1 MB in the editor; runner output is capped at 256 KB and 15 seconds.

## 📝 License

MIT — see [LICENSE](LICENSE).

Created with ❤️ by **Perseu** (2026).

## 🙏 Credits

Koder began in 2026 with **Jules**, Google Labs' coding agent (`google-labs-jules[bot]` is a contributor on this repo) — Jules built the original IDE with Perseu through v1.2a. With Jules going read-only and shutting down at the end of 2026, **PawOps** 🐾 continued the project as Koder 2.0, keeping its stack, identity and Spark language alive. Thanks for the foundation, Jules.
