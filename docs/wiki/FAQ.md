# FAQ

## Is Koder safe to expose on the internet?

**No.** Koder is a local/trusted-use IDE: the runners execute workspace code on the host machine, and there is no authentication or sandboxing. Run it on your own machine for yourself. File operations are confined to the workspace folder (traversal, sibling-folder escapes and absolute paths are rejected), but anyone who can reach the UI can run code.

## Which languages can I run?

JavaScript (`.js`, via Node — always available), Python (`.py`, needs Python 3), C# (`.cs`, needs the .NET SDK) and Spark (`.spark`, built in). Check `GET /api/health` or the terminal message on load to see what's available on your machine.

## Python/C# says "runner unavailable" — why?

Koder probes for `python3`, `python` or `py` (Python) and `dotnet` (C#) on your PATH. Install Python 3 from python.org or the .NET SDK from dotnet.microsoft.com, restart Koder, and the runner lights up.

## Do my old Spark 1.x programs still work?

Yes. Spark 2.0 is backward compatible: `app`, `author`, `set x = "value"`, `print`, `show` and `//`/`#` comments behave as before. New code can add numbers, arithmetic, `if`/`else` and `repeat`. See the [Spark Language](Spark-Language) page.

## Why did my program get killed / truncated?

Runners have a 15-second timeout and a 256 KB output cap so infinite loops and output floods can't hang the IDE. Spark has its own step (50,000), repeat (10,000 per block) and output-line (1,000) caps with clear errors.

## Where do my files live? Where are settings stored?

Code lives in the `workspace/` folder next to `server.js` (override with `KODER_WORKSPACE`). Theme, font size, minimap, autosave and mode are stored in your browser's `localStorage`.

## Does Koder work offline?

The API and runners do. The editor UI loads Monaco, fonts and icons from CDNs, so first load needs internet.

## File size limits?

Files up to 1 MB can be opened/saved in the editor. Workspace search skips binary and >512 KB files and caps results at 100.

## How do I run the tests / CI?

`npm test` locally; GitHub Actions runs the suite on Node 20 and 22 for every push/PR. Pushing a `v*` tag publishes a release with a source zip.
