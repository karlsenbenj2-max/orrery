# Orrery

<a href="docs/orrery-ad.mp4"><img src="docs/orrery-preview.webp" alt="Orrery: encrypted notes as a living 3D galaxy, with a Claude bridge" width="100%"></a>

<p align="center"><a href="docs/orrery-ad.mp4">▶ Watch the full video (28 s, HD)</a></p>

Local-only, encrypted markdown notes, shown as a living galaxy, with a Claude bridge built to save tokens.
It has no dependencies (just Node.js), only listens on `127.0.0.1`, and never sends your notes anywhere itself. Claude features are opt-in per vault and go through your own Claude tools.

## Quick start

**Needs:** Windows 10 or 11 (vault keys are protected with Windows DPAPI). To run from source you also need [Node.js](https://nodejs.org) (tested on Node 24). There are no npm packages to install.

### Option A: download the app

1. Download `Orrery-windows-x64.zip` from the [latest release](../../releases/latest) and unzip it anywhere, for example `Downloads\Orrery`.
2. Run `Orrery.exe`, create a vault and pick a PIN.
3. Connect Claude Code (one time):

   ```powershell
   claude mcp add orrery --scope user -- "C:\path\to\Orrery\orrery-core.exe" mcp
   ```

The exe files are not code-signed, so Windows SmartScreen or your antivirus may warn about them. If you'd rather not trust a binary, use option B: it runs the same code straight from source.

### Option B: run from source

```powershell
git clone https://github.com/karlsenbenj2-max/orrery.git
cd orrery
node server.js
```

It opens http://127.0.0.1:47823 in your browser. Create a vault and pick a PIN. Then connect Claude Code (one time, from the `orrery` folder):

```powershell
claude mcp add orrery --scope user -- node "$PWD\mcp.js"
```

Run `node test.js` for the self-test.

### Let Claude in

1. In Orrery, unlock a vault, open **Settings** (Ctrl+,) and turn on *Allow Claude to read* (it's off for new vaults). Turn on writes and automatic summaries too if you want them. Each asks you to confirm.
2. Start a new Claude Code session and ask it something like "list my Orrery vaults".
3. **Claude desktop app (Chat tab):** add this to `claude_desktop_config.json` (Settings › Developer › Edit Config), then restart the app:

   ```json
   { "mcpServers": { "orrery": { "command": "C:\\path\\to\\Orrery\\orrery-core.exe", "args": ["mcp"] } } }
   ```

   From source, use `"command": "node", "args": ["C:\\path\\to\\orrery\\mcp.js"]`.

If Orrery isn't running when Claude calls it, the MCP server opens it and asks you to unlock a vault. Claude never sees your PIN.

### Where things live

Vaults are stored in `%USERPROFILE%\OrreryVaults` (set `ORRERY_HOME` to change it; `ORRERY_PORT` changes the port). Every new vault includes a read-only guide note that explains the app to you and gives Claude a detailed playbook for planning and reviews, and a core note for the vault topic.

## Terms of use

The first time Orrery runs, it shows its [Terms of Use](TERMS.md). Nobody can create or open a vault until they have scrolled through them, confirmed their age and agreed. In short: Orrery is free and comes with no warranty or liability; you are responsible for your hardware, your data and backups, and everything AI tools do through the Claude bridge; and note content an AI tool reads is sent to its provider (such as Anthropic) under your own agreement with them. Turning on Claude access, Claude writes, automatic summaries or a decrypted export each asks for confirmation first.

## Security model

| Layer | What it does |
|---|---|
| PIN unlock | A 6–12 digit PIN goes through scrypt (N=2¹⁸, ~256 MiB per guess), then is mixed with a per-PC secret protected by Windows DPAPI. Copied vault files can't be brute-forced on another machine or Windows account. Weak PINs (repeats, sequences) are refused |
| Sessions | A session key only works for the vault it unlocked with the PIN, ends when that vault locks, and expires when idle. An open vault still checks the PIN on every unlock request |
| Lockout | After 3 wrong PINs the app makes you wait, doubling each time up to 1 hour. It also covers changing the PIN, only one PIN check runs at a time (so parallel guesses still count), and it survives restarts |
| Envelope keys | A random 256-bit vault key is wrapped by the PIN key, so changing the PIN doesn't re-encrypt everything |
| Encryption | AES-256-GCM (authenticated) on every note, the index (titles, tags, links, digests), history snapshots and the activity log. Each blob is bound to its ID (AAD), so swapped or tampered files are rejected |
| On disk | Only `vault.json` is plaintext: salt, KDF settings, the wrapped key and the vault label you choose. File names are random IDs. `.device` holds the DPAPI-protected PC secret |
| In memory | Keys exist only while a vault is unlocked. Lock, auto-lock (idle timer) or quitting the server wipes them |
| Server | Bound to 127.0.0.1 only. Checks Host (DNS-rebinding), Origin and a custom header (CSRF). Uses a session token, a strict CSP with no inline scripts and no third-party code, and an unlock-attempt backoff |
| Rendering | Markdown is HTML-escaped first, so there's no raw HTML or script injection |
| Claude | Off for new vaults, and turning it on asks for consent. Vaults not shared with AI are invisible to it. Read-only unless you allow writes. Claude can't trash or delete notes (it can rewrite them). A snapshot is taken before Claude changes a note's text. Note text sent to AI is fenced as data, not instructions. Every Claude action is shown in the encrypted activity log. Claude traffic never keeps a vault awake |

There is **no PIN recovery**. Vaults only open on this PC under this Windows account. Copying `OrreryVaults` protects against disk failure, but not a Windows reinstall: keep an export somewhere safe for that.

## Galaxy

Orrery is built for planning, keeping track and looking back: a vault holds one subject, with a plan at its centre and everything else orbiting it.

- **The black hole is the core.** It is the vault's topic, ray-traced, and it has its own **core note** (click the black hole): what the vault is for, the goal, where things stand and next steps. Renaming the core note renames the topic, and it can't be deleted.
- **Stars:** notes. **＋ Star** (Ctrl+N) makes one. Size grows with length, and colour comes from the first tag. Every star glows, however far out you zoom, and stars are small next to the hole.
- **Planets:** sub-notes. Open a note and press **＋ Planet** under its title: the new note orbits it as a smaller, softer star. Planets can have planets. Move a note with the menu by its title, or drag it onto another note in the sidebar. Headings are just for structure and don't create planets.
- **Click a star** and its note opens in a glass panel on the right while the galaxy keeps turning (⇱ for a full page, ✕ to close).
- **Sky:** a real 3D sky around the galaxy, not a wallpaper: thousands of stars and glowing stars, the Milky Way with its dark dust lane, nebulae and distant galaxies, all fixed in space as you orbit. The black hole bends the light behind it from every angle.
- **Threads of light:** `[[links]]` between notes.
- **Rings:** a pulsing ring means the note was edited in the last 24 hours, and a dashed gold ring means it's pinned.
- **Controls:** drag to orbit, scroll to zoom, F to fit everything, Space to pause, C for a cinematic camera, T for top-down.

## Notes features

Wikilinks with `[[` autocomplete (a missing link creates the note when clicked), renaming that rewrites links, backlinks and unlinked mentions, tags, full-text search (`tag:x`, `"exact phrase"`), split, edit and read modes, task checkboxes you can click, callouts (`> [!note]`), tables, daily notes, pins, trash with restore and permanent delete, encrypted version history with restore, a command palette (Ctrl+P), a quick switcher (Ctrl+O), drag-and-drop `.md` import, export, multiple vaults and a privacy shield that blurs the window when it loses focus.

**Images.** Paste (Ctrl+V) or drop a PNG, JPEG, GIF or WebP onto a note. It is encrypted inside the vault like everything else and shown inline; Claude can look at it with `orrery_image` (or `node cli.js image <note>`).

**Deleting a vault.** Right-click a vault on the lock screen › Delete vault. It needs the vault PIN, the vault name typed out and a final confirmation, then removes the vault folder for good.

**Tasks.** Every `- [ ]` checkbox in every note is collected in one Tasks view (Ctrl+Shift+T), grouped into Overdue, Today, Next 7 days, Later and No due date, and you can tick them from there. Give a task a due date with `@2026-12-20`, or type `@today`, `@tomorrow` or `@friday` and it turns into the date. The quick-add box puts new tasks in today's daily note, and unfinished tasks from your last daily note move into today's automatically. The Tasks button shows how many are due today or overdue.

**Templates.** Ctrl+Shift+N starts a note from a template: meeting notes, journal entry, to-do list, project, weekly review, book or article, or recipe. Tag any note `#template` to add your own; `{{title}}`, `{{date}}`, `{{date:long}}`, `{{time}}` and `{{weekday}}` are filled in.

**Writing.** Focus mode (Ctrl+Shift+F) hides everything but the page. Print or save a note as PDF from the command palette. The quick switcher (Ctrl+O) lists your most recently edited notes first, and the status bar shows reading time.

Close the sidebar with the ‹ arrow at its top (Ctrl+Shift+\\); the › tab on the left edge brings it back.

Shortcuts: Ctrl+N new star (note), Ctrl+Shift+N from template, Ctrl+D daily note, Ctrl+Shift+T tasks, Ctrl+G galaxy, Ctrl+E switch mode, Ctrl+Shift+F focus mode, Ctrl+L lock, Ctrl+, settings, Ctrl+\ right panel. In the editor: Ctrl+Enter tick or add a checkbox, Ctrl+K link, Ctrl+B bold, Ctrl+I italic, Ctrl+Shift+H highlight, Ctrl+; today's date, Alt+↑/↓ move a line.

**Power.** While Orrery isn't the active window, the galaxy drops to 15 frames a second to save battery and GPU (Settings › Save power in the background).

## Claude bridge (no API key)

Claude connects through MCP or the CLI (`node cli.js overview`), so no API key is needed. Claude can also see your to-do list (`orrery_tasks`, or `node cli.js tasks`) and writes due dates the way the Tasks view reads them. The bridge reads a per-run random token from `OrreryVaults\.bridge.json` and talks only to the local app. With *Auto-summaries* on (Settings), Orrery uses your own Claude Code login (`claude -p`, Haiku) to write short note summaries in the background.

### Why reading is cheap

Claude reads in tiers and only goes deeper when it has to:

1. `overview`: a map of the vault in about 1,500 tokens, however big it gets: the core note, the top tags, then one line per note (id, title, tags, size, gist). In a big vault, each star's planets fold into "⊕N planets", and `under=<note>` opens one system.
2. `pack <query>`: digests of the best matches in one call, within a token budget.
3. `read <note>` (digest): summary, outline, links, the note's planets with their gists, and its images with captions. A tiny note comes back whole, because that's cheaper than its digest.
4. `read --level section --heading X`: just one part of a note.
5. `read --level full`: only when really needed. Long notes come in pages, with the offset for the next one.
6. `set_summary`: Claude stores its own dense summary, which replaces the auto digest until the note changes. `set_summary att:ID` stores a one-line image caption.

Every reading tool takes `max_tokens`. Claude edits with `edit`: it replaces one exact snippet, one section, or appends, so it never resends a whole note. Images reach Claude as ~768 px previews (about 400 tokens instead of about 1,600) unless it asks for `size=full`. Orrery's connection instructions carry the essentials, so Claude doesn't need to read the guide note first.

Each note's **Claude view** tab shows exactly what Claude sees. **Settings › Claude token use** shows how many tokens Orrery's answers have sent Claude, by tool.

## Build the desktop app

The repo holds source only; `dist/` and `app/bin/` are not committed.

The icon is a render of the galaxy's own ray-traced black hole, saved as PNGs in `app/icon/`. If you change them, run `node app/make-icon.js` to rebuild `app/orrery.ico`, `public/logo.svg` and `public/icon.svg`.

1. Put the WebView2 SDK files in `app/bin/` (from the `Microsoft.Web.WebView2` NuGet package): `Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll` and `WebView2Loader.dll` (x64).
2. Compile the window host with the .NET Framework compiler, from `app/`:

   ```powershell
   csc -nologo -optimize -target:winexe -platform:x64 -win32icon:orrery.ico -out:bin/OrreryWindow.exe -r:bin/Microsoft.Web.WebView2.Core.dll -r:bin/Microsoft.Web.WebView2.WinForms.dll -r:System.Windows.Forms.dll -r:System.Drawing.dll OrreryWindow.cs
   ```

   and the small tool the build uses to give `orrery-core.exe` Orrery's icon instead of Node's:

   ```powershell
   csc -nologo -optimize -platform:x64 -out:bin/SetIcon.exe SetIcon.cs
   ```

3. Build the app folder (`Orrery.exe` window host + `orrery-core.exe` engine, a Node single-executable app):

   ```powershell
   node build.js <outDir> <path-to-postject-cli>
   ```

Then register the engine with Claude: `claude mcp add --scope user orrery -- "<outDir>\orrery-core.exe" mcp`.
