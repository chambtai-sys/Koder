# Koder IDE 🚀

**Koder** is a web-based IDE for **JavaScript**, **Python**, **C#** and **Spark** — Koder's own micro-app language. It runs locally with Express + Monaco (the editor engine behind VS Code): no build step, just `npm install` and `npm start`.

## Koder 2.0 highlights

- ⚡ **Spark 2.0** — numbers, arithmetic, `if`/`else`, `repeat` loops, line-numbered errors (1.x programs still run)
- 🐍 **Python runner** with PY badges and highlighting
- ⌨️ **Command palette** (`Ctrl/Cmd+K`)
- 🎨 **Themes** — Dracula, Midnight, Light
- ⚙️ **Settings** — font size, minimap, autosave
- 🔎 **Workspace search** across all files
- 🔒 **Hardened backend** + real test suite + CI

## Pages

- [Getting Started](Getting-Started) — install, run, first program in each language
- [Spark Language](Spark-Language) — full Spark 2.0 reference
- [FAQ](FAQ) — runners, security, limits, troubleshooting

## Quick start

```bash
npm install
npm start
# open http://localhost:3000
```

> ⚠️ Koder executes workspace code on your machine. Local/trusted use only — never expose it to the internet.

Created by **Perseu**. MIT licensed.
