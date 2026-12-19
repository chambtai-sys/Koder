# Getting Started

## Prerequisites

| Requirement | Needed for |
|---|---|
| Node.js 18+ | Running Koder itself + the JavaScript runner |
| Python 3 on PATH | The `.py` runner (optional) |
| .NET SDK 8+ on PATH | The `.cs` runner (optional) |

Spark needs nothing extra — its interpreter is built in.

## Install and run

```bash
git clone https://github.com/chambtai-sys/Koder.git
cd Koder
npm install
npm start
```

Open <http://localhost:3000>. On load, the terminal reports which runners are available on your machine (same data as `GET /api/health`).

Options: `PORT=4000 npm start` changes the port; `KODER_WORKSPACE=/path/to/code npm start` opens a different workspace folder.

## Your first programs

The bundled `workspace/` contains one sample per language. Open one from the explorer or the Welcome Quick Start cards, then press **Run Code** or `Ctrl+Enter`:

- `index.js` — JavaScript via Node
- `main.py` — Python 3 (new in 2.0)
- `program.cs` — C# via the .NET SDK (`workspace/KoderWorkspace.csproj`)
- `counter_app.spark` — Spark 2.0 micro app with arithmetic, a condition and a loop

## Everyday workflow

- **Command palette** — `Ctrl/Cmd+K` (or `Ctrl+Shift+P`) to open files and run commands by typing.
- **Tabs** — open several files; a dot marks unsaved changes. `Ctrl/Cmd+S` saves.
- **Search** — the Search tab in the sidebar searches the whole workspace; click a result to jump to the line.
- **Themes & settings** — gear icon: Dracula/Midnight/Light, font size, minimap, autosave. Saved in your browser.
- **Modes** — Welcome shows the guide; Advanced focuses the editor and expands the terminal.
- **Format** — `Alt+Shift+F` formats the current file (Spark included).

## Tests

```bash
npm test
```

Runs the `node:test` suite: Spark 2.0, path security, workspace search, the HTTP API and the runners.
