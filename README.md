# Orrery

Local-only, encrypted markdown notes, shown as a living galaxy, with a Claude bridge built to save tokens.
It has no dependencies (just Node.js), never makes a network request, and only listens on `127.0.0.1`.

## Start

Double-click `start.cmd`, or:

```powershell
node server.js
```

Then open http://127.0.0.1:47823. Vaults are stored in `%USERPROFILE%\OrreryVaults` (set `ORRERY_HOME` to change it).
Run `node test.js` for the self-test.

## Security model

| Layer | What it does |
|---|---|
| PIN unlock | A 6–12 digit PIN goes through scrypt (N=2¹⁸, ~256 MiB per guess), then is mixed with a per-PC secret protected by Windows DPAPI. Copied vault files can't be brute-forced on another machine or Windows account. Weak PINs (repeats, sequences) are refused |
| Lockout | After 3 wrong PINs the app makes you wait, doubling each time up to 1 hour. The lockout survives restarts |
| Envelope keys | A random 256-bit vault key is wrapped by the PIN key, so changing the PIN doesn't re-encrypt everything |
| Encryption | AES-256-GCM (authenticated) on every note, the index (titles, tags, links, digests), history snapshots and the activity log. Each blob is bound to its ID (AAD), so swapped or tampered files are rejected |
| On disk | Only `vault.json` is plaintext: salt, KDF settings, the wrapped key and the vault label you choose. File names are random IDs. `.device` holds the DPAPI-protected PC secret |
| In memory | Keys exist only while a vault is unlocked. Lock, auto-lock (idle timer) or quitting the server wipes them |
| Server | Bound to 127.0.0.1 only. Checks Host (DNS-rebinding), Origin and a custom header (CSRF). Uses a session token, a strict CSP with no inline scripts and no third-party code, and an unlock-attempt backoff |
| Rendering | Markdown is HTML-escaped first, so there's no raw HTML or script injection |
| Claude | Off by default for each vault. Read-only unless you allow writes. Claude can never delete. A snapshot is taken before every Claude edit. Every Claude action is shown in the encrypted activity log. Claude traffic never keeps a vault awake |

There is **no PIN recovery**. Vaults only open on this PC under this Windows account. Copying `OrreryVaults` protects against disk failure, but not a Windows reinstall: keep an export somewhere safe for that.

## Galaxy

- **Sun:** the vault topic.
- **Stars:** notes. Size grows with length, and colour comes from the first tag.
- **Planets:** each note's `##` sections. **Moons:** its `###` sub-sections.
- **Sub-systems:** a note with a parent orbits its parent's star (set the parent in the note bar, or drag a note onto another in the sidebar). Nesting can go any depth.
- **Threads of light:** `[[links]]` between notes.
- **Rings:** a pulsing ring means the note was edited in the last 24 hours, and a dashed gold ring means it's pinned.
- **Controls:** click to focus, click again to open. Clicking a planet opens that section. Scroll to zoom, drag to pan, and click the sun to see everything. Space pauses the orbits, and the sliders set speed and tilt.

## Notes features

Wikilinks with `[[` autocomplete (a missing link creates the note when clicked), renaming that rewrites links, backlinks and unlinked mentions, tags, full-text search (`tag:x`, `"exact phrase"`), split, edit and read modes, task checkboxes you can click, callouts (`> [!note]`), tables, daily notes, pins, trash with restore and permanent delete, encrypted version history with restore, a command palette (Ctrl+P), a quick switcher (Ctrl+O), drag-and-drop `.md` import, export, multiple vaults and a privacy shield that blurs the window when it loses focus.

Shortcuts: Ctrl+N new note, Ctrl+D daily note, Ctrl+G galaxy, Ctrl+E switch mode, Ctrl+L lock, Ctrl+, settings, Ctrl+\ right panel.

## Claude bridge (no API key)

1. Unlock a vault, open **Settings**, and turn on *Allow Claude to read*. Optionally turn on writes too.
2. Connect Claude Code once:

   ```powershell
   claude mcp add orrery --scope user -- node "<path-to-this-folder>\mcp.js"
   ```

   Or skip setup entirely: any Claude session with a shell can run `node cli.js overview`.

The bridge reads a per-run random token from `OrreryVaults\.bridge.json` and talks only to the local app.

### Why reading is cheap

Claude reads in tiers and only goes deeper when it has to:

1. `overview`: one line per note (id, title, tags, size, gist), nested by parent.
2. `pack <query>`: digests of the best matches in one call.
3. `read <note>` (digest): outline, key sentence for each section, links, backlinks and keywords. A tiny note comes back whole, because that's cheaper than its digest.
4. `read --level section --heading X`: just one part of a note.
5. `read --level full`: only when really needed.
6. `set_summary`: Claude stores its own dense summary, which replaces the auto digest until the note changes.

Each note's **Claude view** tab shows exactly what Claude sees and how many tokens it saves.
Write operations include `patch_section` (rewrite one section) and `append`, so Claude never has to resend a whole note.

## Build the desktop app

The repo holds source only; `dist/` and `app/bin/` are not committed.

1. Put the WebView2 SDK files in `app/bin/` (from the `Microsoft.Web.WebView2` NuGet package): `Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll` and `WebView2Loader.dll` (x64).
2. Compile the window host with the .NET Framework compiler, from `app/`:

   ```powershell
   csc -nologo -optimize -target:winexe -platform:x64 -win32icon:orrery.ico -out:bin/OrreryWindow.exe -r:bin/Microsoft.Web.WebView2.Core.dll -r:bin/Microsoft.Web.WebView2.WinForms.dll -r:System.Windows.Forms.dll -r:System.Drawing.dll OrreryWindow.cs
   ```

3. Build the app folder (`Orrery.exe` window host + `orrery-core.exe` engine, a Node single-executable app):

   ```powershell
   node build.js <outDir> <path-to-postject-cli>
   ```

Then register the engine with Claude: `claude mcp add --scope user orrery -- "<outDir>\orrery-core.exe" mcp`.
