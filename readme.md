# Git SCM (Termux) (Beta)
> **Note:** This plugin is currently in **Beta**. Please report any bugs or issues.

> **Tip:** Restrict the bridge to your projects folder with `node ~/gitbridge.js --allow ~/projects` (or your actual projects path), then restart it.


A full Source Control panel for [Acode](https://acode.foundation) that runs the **real `git` inside Termux** through a tiny local helper (`gitbridge.js`). Stage, commit, diff, branch, merge, resolve conflicts, stash, tag, blame and push, all from your phone, with a layout inspired by VS Code.

> **Version 3.5.1** · Bridge **v7** · License MIT · Made by Krar

---

## Screenshots

**Source Control panel**

![Source Control panel](https://raw.githubusercontent.com/krarmk598-cloud/acode-git-scm-termux/HEAD/screenshots/source-control.jpg)

**Diff view with syntax colours**

![Diff view with syntax colours](https://raw.githubusercontent.com/krarmk598-cloud/acode-git-scm-termux/HEAD/screenshots/diff.jpg)

**Repository menu**

![Repository menu](https://raw.githubusercontent.com/krarmk598-cloud/acode-git-scm-termux/HEAD/screenshots/menu.jpg)

## Contents
1. [How it works](#how-it-works)
2. [Requirements](#requirements)
3. [Quick start](#quick-start)
4. [Keeping the bridge running](#keeping-the-bridge-running)
5. [Using the plugin](#using-the-plugin)
6. [Commands (command palette)](#commands-command-palette) (Termux commands are under [All Termux commands](#all-termux-commands))
7. [Settings](#settings)
8. [Files in this package](#files-in-this-package)
9. [Specifications](#specifications)
10. [Security model](#security-model)
11. [gitbridge.js reference](#gitbridgejs-reference)
12. [Changelog](#changelog)
13. [Known limitations](#known-limitations)
14. [Troubleshooting](#troubleshooting)
15. [Credits and license](#credits-and-license)
16. [Appendix: full source of gitbridge.js](#appendix-full-source-of-gitbridgejs-v7)

---

## How it works

```
Acode (this plugin)  --HTTP + token-->  gitbridge.js (Node, in Termux)  --execFile-->  git
   127.0.0.1:8765 only                   checks token, folder and command             real repository
```

Acode itself cannot run programs, so the plugin sends each git command to `gitbridge.js`, a small Node script that you start in Termux. The bridge checks the request, runs `git` (no shell) in your project folder, and sends the output back. Nothing leaves your phone except what git itself sends to your remotes.

## Requirements

| What | Needed |
|---|---|
| Acode | A version with plugin support (minVersionCode 290). Tested on **Acode 1.13.10** (CodeMirror editor, canvas renderer). |
| Bridge | `gitbridge.js` **v7**. This plugin refuses older bridges, because they have security holes. |
| Termux | With `git` and `nodejs` installed (`pkg install git nodejs`). **Git 2.38 or newer**, Node 16 or newer. |
| Storage | The project folder must be inside Termux home (`~`), `/storage/emulated/0` or `/sdcard`. Run `termux-setup-storage` once if you work on shared storage. |
| Network | Only for push, pull, fetch and clone. |

## Quick start

Do this once. Every command goes into **Termux**, one block at a time.

### Step 1: install the plugin
In Acode open **Plugins** and install the plugin zip.

### Step 2: prepare Termux
```bash
pkg update -y && pkg install -y git nodejs
```
If your projects are on shared storage (`/sdcard`), also run this and tap **Allow**:
```bash
termux-setup-storage
```

### Step 3: create the file `gitbridge.js`
The plugin needs this one extra file. Pick **one** way.

**Easiest: let the plugin save it.** In Acode use **Add folder** and pick your Termux home. Open **Source Control** and tap **Save gitbridge.js to a folder** (also in **Settings…**). Then run the `node` command it shows you. Nothing to copy by hand.

**Or one setup command.** Tap **Copy setup command**, paste into Termux and press Enter. It creates the file, checks it is complete, and starts it. If it prints `FAILED`, the paste was cut off: use the save button instead.

**Way A: one paste from this page.** Go to the [appendix](#appendix-full-source-of-gitbridgejs-v7) at the end of this page, copy the **whole** block (from `cat >` down to the last line `GITBRIDGE_EOF`), paste it into Termux and press Enter. The file is created in your home folder.

**Way B: with the editor.**
```bash
nano ~/gitbridge.js
```
Paste only the code (not the first and last lines of the block), then press `Ctrl+O`, `Enter`, `Ctrl+X`.

### Step 4: check the file (recommended)
```bash
sha256sum ~/gitbridge.js
```
The result must be:
```
9e39b7732f69b0719485753991938e1265b22f0dddc762b346f90532ff367c60
```
If it is different, the copy is incomplete or was changed. Delete it (`rm ~/gitbridge.js`) and copy again.

### Step 5: allow only your project folders (recommended)
```bash
mkdir -p ~/projects
node ~/gitbridge.js --allow ~/projects
```
Run the `--allow` line once for every folder you work in, for example `node ~/gitbridge.js --allow /sdcard/MyProjects`. If you skip this step the bridge can reach your whole home folder and shared storage.

### Step 6: start the bridge
```bash
node ~/gitbridge.js
```
You will see `Token: ...`. Keep Termux open.

### Step 7: connect Acode
1. Open **Source Control** in Acode's sidebar.
2. Tap **Set token** (or the repository menu, **Settings…**, **Bridge token…**) and paste the token. You can show it again with `cat ~/.minigit-token`.
3. **Settings…**, **Test bridge connection**. It should say *connected and verified*.

### Step 8: open a project
Use **Add folder** in Acode and pick your project. If it is not a git repo yet, tap **Initialize Repository** or **Clone repository…**. The first commit asks for your name and email.

## Every day

```bash
node ~/gitbridge.js
```
That is all. The token and your allowed folders are remembered.

## All Termux commands

| What you want | Command |
|---|---|
| Start the bridge | `node ~/gitbridge.js` |
| Start it in the background | `nohup node ~/gitbridge.js > ~/.gitbridge.log 2>&1 &` |
| Stop a background bridge | `pkill -f gitbridge.js` |
| Keep Android from sleeping it | `termux-wake-lock` |
| Show the token | `cat ~/.minigit-token` |
| Make a new token | `node ~/gitbridge.js --new-token` |
| Allow a folder | `node ~/gitbridge.js --allow <folder>` |
| Show allowed folders | `node ~/gitbridge.js --roots` |
| Remove the folder limit | `node ~/gitbridge.js --unrestrict` |
| Use another port | `MINIGIT_PORT=9000 node ~/gitbridge.js` |
| Read the security log | `tail -n 30 ~/.minigit-audit.log` |
| Check the bridge file | `sha256sum ~/gitbridge.js` |

## Keeping the bridge running

The bridge must be running while you use the plugin.

- Keep the Termux session open (Termux's notification, "Acquire wakelock", stops Android from putting it to sleep), or run `termux-wake-lock` first.
- Run it in the background and keep a log:
  ```
  nohup node gitbridge.js > ~/.gitbridge.log 2>&1 &
  ```
- The token is saved in `~/.minigit-token` (private to you), so it is the same every time. Make a new one with `node gitbridge.js --new-token`, then paste it in the plugin again.
- Different port: `MINIGIT_PORT=9000 node gitbridge.js`, then set the same number in **Settings, Bridge port…**.
- Stop it with `Ctrl+C`, or `pkill -f gitbridge.js` if it runs in the background.

## Using the plugin

### The panel

At the top is the repository row (name, branch, sync and a menu), then the commit box, then three groups:

- **Merge Changes**: files with conflicts.
- **Staged Changes**: what the next commit will contain.
- **Changes**: modified, deleted and new files.

The **Repositories** section lets you switch between several repos. Group headers have buttons for stage all, unstage all and discard all, and a count badge.

### Files (rows)

| Action | How |
|---|---|
| See what changed | Tap the row. Conflicted files open the **resolver** instead. |
| Stage / unstage | The `+` / `-` button on the row, or **swipe right**. |
| Discard changes | The undo button on the row, or **swipe left** (asks first). |
| More | **Long-press** the row: open changes, open file, stage, unstage, discard, resolve, take current/incoming version, add to `.gitignore`, blame, file history. |

Stage and unstage move the row at once; git confirms a moment later (and corrects the list if the command failed).

When a list has more than 150 changes it switches to a **folder tree** (collapsible folders, stage a whole folder at once). Change this in the repository menu: **Show changes as a list / folder tree**.

### Committing

Write a message and tap **Commit** (a message is required, except for an amend or a merge). The button shows how many files are staged. The arrow next to it gives **Commit**, **Commit & Push** and **Commit (Amend)**. If nothing is staged you are asked "Stage all changes and commit?". During a merge the button becomes **Commit merge**.

### The diff viewer

- Unified or side-by-side (**Split**), with **Wrap**.
- Word-level change highlights and syntax colours.
- **Per-hunk buttons**: **Stage / Discard** on working changes, **Unstage** on staged changes. Only the chosen hunk is applied.
- Stage or unstage the whole file with the button in the header, or open the file in the editor.

### Conflict resolver

Tap a conflicted file. Each conflict shows **Current** and **Incoming** side by side, with a few lines of context, and three buttons: **Accept current**, **Accept incoming**, **Accept both**. **All current** / **All incoming** resolve the whole file. When no markers are left, **Stage file** marks it resolved. Deleted-by-one-side conflicts offer **Keep the file** or **Delete the file**. Binary files can take a whole version. If the file is open in a tab, you are asked to close it first so the editor cannot overwrite the result.

### History, commits and the graph

- **View history** shows the commit **graph** (coloured lanes for branches and merges). Switch between **This branch** and **All branches**.
- **Search** the history by message, or type `author:name` to search by author. A filtered list is shown as a plain list.
- Tap a commit for details and its changed files. Actions: copy hash, checkout (detached), create branch here, **create tag here**, cherry-pick, revert, reset (soft, mixed, hard).
- File history is on the file's long-press menu.

### Branches, merge, pull and push

The **Branch…** menu: checkout, create, create from, rename, delete, **merge** into the current branch, and **Abort merge/rebase** while one is in progress. **Pull** asks how to combine diverged branches (merge, rebase or fast-forward only). **Push** offers to **publish** a new branch. **Sync** pulls and then pushes. When local changes are in the way of a checkout, merge or pull, the plugin offers to stash them, run the operation and re-apply them (or keep the stash).

### Stash, remotes and tags

- **Stash…**: stash (with or without untracked files, with a message), pop, apply, drop, view.
- **Remotes…**: add, rename, change URL, copy URL, fetch, push here, remove.
- **Tags…**: list, create (lightweight, or annotated if you add a message), push, delete, delete on the remote.

### Recovery tools

- **Undo last commit…** keeps the changes staged (soft reset).
- **Reflog (recover lost commits)** lists every place HEAD has been. Tap an entry to open that commit, then check it out, create a branch from it, or reset to it. This works even after a hard reset.

### Blame and .gitignore

- **Blame** (file long-press menu, or the command **Git: Blame current file**): author, age and commit per line with syntax colours. Tap a line to open its commit.
- **Add to .gitignore…** on untracked files: pick the exact path, the file name, the extension or the folder.

### Clone, init and credentials

**Clone repository…** and **Initialize Repository** are on the panel when a folder is not a repo yet. **Clone repository…** is also in the repository menu and the command palette. For HTTPS remotes the plugin asks for username and token/password when git needs them and keeps them **in memory only** for the session; they are never written to disk. SSH remotes use your Termux SSH keys (`BatchMode`, so no password prompts).

### Editor change markers (experimental)

Optional bar next to the line numbers: green = added, blue = changed, red triangle = lines removed. Off by default. Turn on in **Settings** or with **Git: Toggle editor change markers**. If your Acode build does not support it, the plugin turns it off by itself.

### File tree badges

Letters and colours on files in Acode's file tree (modified, added, deleted, untracked, ignored). Turn them off in Settings.

### Auto-refresh

While the panel is on screen it refreshes every 15 seconds and on save. It redraws only when something actually changed. Turn off in Settings.

## Commands (command palette)

| Command | What it does |
|---|---|
| Git: Open source control | Opens the panel |
| Git: Refresh | Re-reads the status |
| Git: Commit | Commits the staged changes |
| Git: Pull / Push / Fetch | Network operations |
| Git: Checkout to… | Switch or create a branch |
| Git: View history | Commit graph and search |
| Git: Stash… | Stash menu |
| Git: Remotes… | Remote menu |
| Git: Clone repository… | Clone into a folder |
| Git: Show output | The raw log of git commands run |
| Git: Blame current file | Blame for the file in the editor |
| Git: Tags… | Tag manager |
| Git: Reflog (recover lost commits) | Reflog browser |
| Git: Undo last commit… | Soft reset of HEAD |
| Git: Toggle editor change markers | Turns the gutter markers on or off |

## Settings

Open the repository menu (the three dots next to the branch) and choose **Settings…**. The same menu has **Show Git output** (the raw log of every git command run) and **Clone repository…**.

| Item | Meaning |
|---|---|
| Bridge token… | Paste the token printed by `gitbridge.js` |
| Bridge port… | Port of the bridge (default 8765) |
| Test bridge connection | Checks that the bridge answers, **proves it knows your token**, and shows its version and mode |
| Allowed folders… | Shows which folders the bridge may work in, its version and the start of its file hash |
| Copy setup command | Copies the command that creates, checks and starts `gitbridge.js` in Termux |
| Save gitbridge.js to a folder… | Writes the file into an open folder, no copying needed |
| Security log… | Everything the bridge did, newest first. Refused commands and wrong tokens are in red |
| File-tree status badges | Letters and colours in the file tree |
| Auto-refresh | Refresh every 15 s while the panel is open |
| Editor change markers | Experimental gutter bars |
| Swipe on rows | Right = stage/unstage, left = discard |

Repository menu extras: **Show changes as a list / folder tree**, **Set name and email…**.

## Files in this package

| File | Purpose |
|---|---|
| `plugin.json` | Plugin manifest (id `com.krar.gitscm`, version, icon, readme, files) |
| `main.js` | The plugin (UI, git logic, diff and syntax colouring) |
| `icon.png` | Plugin icon |
| `assets/source_control.svg` | Sidebar icon |
| `readme.md` | This document |
| `LICENSE` | MIT license |
| `NOTICE` | Credits for code and icons that inspired or are used here |
| `gitbridge.js` | Not a separate download: it is built into the plugin (**Save gitbridge.js** or **Copy setup command**). Source is in the repository |

Files the bridge creates on your phone (all mode 600): `~/.minigit-token` (the token), `~/.minigit-roots` (folders you allowed, only if you use `--allow`) and `~/.minigit-audit.log` (the security log, rotated at 1 MB). A temporary credentials helper exists while a push or pull runs and is deleted when the bridge stops.

## Specifications

| | |
|---|---|
| Plugin id / version | `com.krar.gitscm` / 3.5.1 |
| Bridge protocol | v7. The plugin will not send anything to an older bridge: it cannot prove who it is |
| Bridge | Node 16+, one file, no dependencies, 127.0.0.1 only, default port 8765 |
| Request limits | 2 MB request body, 20 MB git output, timeouts 30 s (local), 120 s (network), 300 s (clone) |
| Concurrency | 8 git processes at once, 64 queued, then HTTP 503 "busy" |
| Git commands used | status, diff, log, show, branch, switch, checkout, add, restore, reset, commit, push, pull, fetch, stash, remote, merge, tag, config, clone, init, rm, clean, for-each-ref, blame, revert, cherry-pick, rev-parse, apply |
| Syntax colours | js, ts, jsx, tsx, py, html, xml, svg, vue, css, scss, json, sh, go, rs, java, kt, c, cpp |
| List sizes | First 120 rows in list view (then "Show more"), tree view above 150 changes, history 40 commits per page, blame 400 lines per page, diff 700 rows per page |
| Diff views | Unified and side by side, word-level marks, per-hunk actions |
| Themes | Follows the Acode theme (dark and light) |
| Performance (indicative) | Measured in desktop Chromium on a repo with 3,000 tracked files, 500 untracked and 15,000 ignored files, 520 changes: a refresh runs 3 git processes and takes about 50 ms; tapping stage updates the list in about 10 ms; a quiet 15 s refresh redraws nothing; the tree view uses about 85% fewer page elements than the list. Phones are slower. |

## Security model

**Goal:** your projects stay on your phone, and nothing but you can use the bridge. The protections, in the order a request meets them:

1. **Local only.** The bridge listens on `127.0.0.1`. The `Host` header is checked.
2. **The bridge proves who it is.** Before the plugin sends the token or any credentials, the program on the port must answer a fresh random challenge with an HMAC that only a bridge knowing the token (and this port) can make. If another app grabbed the port while your bridge was off, it fails the check and receives **nothing**: no token, no commands, no passwords. A relay to the real bridge on another port fails too, because the proof is tied to the port. The plugin also refuses bridges older than v7, so a fake cannot pretend to be an old one.
3. **Token on every request** (128-bit random, stored in `~/.minigit-token` with mode 600, compared in constant time). Wrong tokens are **logged, slowed down more and more, and reported in Termux** after 5 tries in a minute. A correct token is never slowed.
4. **Only the folders you allow.** With `node gitbridge.js --allow <folder>` the bridge works only inside those folders (a typo in the list allows nothing, never everything). Hidden folders directly in your home folder (such as `~/.config` and `~/.termux`) are always refused. Without it: your home folder and shared storage. Either way **secret folders are never reachable**: `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.kube`, `~/.config/gh`, `~/.git-credentials`, `~/.netrc` and the bridge's own token, roots and log files.
5. **A fixed list of git commands and options**, started without a shell (see the reference). `diff --no-index` only reads files inside the repository; `apply` only takes a patch on standard input, and git itself refuses paths outside the repo and inside `.git`.
6. **Network commands must name a configured remote.** `push`, `pull` and `fetch` refuse a URL or a path, so a stolen token cannot send your repository to a server of the attacker's choice with a single command. (Adding a remote with `remote add` is still possible and is written to the log with its host.)
7. **Limits.** 2 MB request body, 20 MB output, timeouts, at most 8 git processes at once.
8. **Everything is logged** in `~/.minigit-audit.log`: time, command name, folder and exit code. Never arguments, commit messages, file contents or passwords; for `remote add` and `clone` only the host. View it in **Settings, Security log…**.
9. **Repository text is never HTML.** File names, branch names, commit messages and git output are shown as plain text everywhere, including dialogs.
10. **HTTPS credentials** stay in memory for the session and reach git through a temporary helper script that prints them only when git asks.
11. **Check your copy of the bridge.** The bridge prints its own SHA-256 when it starts. Compare it with the value in this readme (or run `sha256sum gitbridge.js`).

**What no plugin can fix:** whoever has the token can run these git commands in your allowed folders, so keep it private and keep the allowed folders small. Other Acode plugins run inside the same app and can read what a plugin stores, so install only plugins you trust. If you think the token leaked: `node gitbridge.js --new-token`, then paste the new one.

`safe.directory=*` can be set on purpose (files on shared storage belong to another Android user and git would refuse them).

Found a security problem? Please report it privately to the author before posting it publicly.

## gitbridge.js reference

### Start options

```
node gitbridge.js               start (prints the token)
node gitbridge.js --new-token   make a fresh token, then start
node gitbridge.js --allow <dir>  allow a folder (repeat for more); the bridge then works only inside them
node gitbridge.js --roots        show the allowed folders
node gitbridge.js --unrestrict   back to home + shared storage
MINIGIT_PORT=9000 node gitbridge.js          use another port
MINIGIT_ROOTS=~/a:~/b node gitbridge.js      allowed folders for this run (also adds to --allow)
```

### HTTP API

| Request | Token | Answer |
|---|---|---|
| `GET /health` | no | `{ "ok": true, "version": 7 }` |
| `GET /identity?nonce=<hex>` | no | `{ "proof": hex }` = HMAC-SHA-256 of `minigit-bridge-v1:<port>:<nonce>` keyed with the token |
| `GET /info` | yes | `{ version, home, restricted, roots, sha256 }` |
| `GET /audit?n=100` | yes | `{ lines: [ … ] }`, newest first (max 500) |
| `POST /run` | yes | see below |

`POST /run` with header `X-Token: <token>` and JSON body:

```json
{
  "cwd": "/data/data/com.termux/files/home/project",
  "args": ["status", "--porcelain=v1", "-b"],
  "auths": [{ "host": "github.com", "username": "me", "password": "token" }],
  "input": "patch text (only for apply)"
}
```

Answer: `{ "code": 0, "stdout": "...", "stderr": "..." }` where `code` is git's exit code. Errors come as `{ "error": "..." }` with status 400 (rejected by the rules), 401 (bad token, delayed after repeated failures), 403 (bad host), 404, 500 (git missing) or 503 (busy).

### Allowed commands and options

Each command has its own allow list in `gitbridge.js` (`POLICY`). An option must match exactly: shortened names (`--upload-pac`), attached values (`-F<file>`) and anything not listed are refused.

### Extra rules

- `clone` and `remote add` / `set-url`: only `https://`, `http://`, `ssh://`, `git://` and `user@host:path` addresses. No local paths or `file://`.
- `push`, `pull`, `fetch`: the remote must be the **name** of a configured remote.
- `diff` and `apply` work only in the top folder of a repository; `diff --no-index` only compares `/dev/null` with one file inside it.
- `clean`: only `-f` / `-fd`, with explicit paths after `--`.
- `config`: writes only `user.name`, `user.email`, `pull.rebase`, `init.defaultbranch`, `safe.directory`.
- No `..`, no pathspec magic or wildcards, no `rev:path`. Every path must be inside an allowed folder and outside secret folders.
- Git does not work directly in your Termux home folder (or above it), because it holds secrets. Use a project folder.
- HTTPS credentials are given only to the exact host git asks for, and only over `https`.

## Changelog

### 3.5.1 (needs bridge v7)

- Security: repositories hidden inside a normal folder are refused (`safe.bareRepository=explicit`).
- Security: hidden folders directly in the home folder cannot be used as a working folder or clone target.
- Security: `..` is refused in the working folder and clone target.
- Security: `--` is refused for `config`, `push`, `pull` and `fetch`, and `.git` folders cannot be a clone target or working folder.
- The bridge now needs **Git 2.38 or newer** and checks it at start.

### 3.5.0 (needs bridge v6)
- Security: per-command allow list for git options; option values can no longer read files.
- Security: exact host matching for HTTPS credentials (https only).
- Security: local addresses are refused for clone and remotes; git cannot work directly in the home folder.
- Older bridges are refused. Open screens are closed when the plugin is disabled.

### 3.4.2
- Fixed: saving, opening and editing files in a Termux folder failed with `SecurityException ... is not a descendant` (save gitbridge.js, conflict resolver, Add to .gitignore, Open file).

### 3.4.1
- **Save gitbridge.js to a folder**: the plugin writes the file itself (no copy and paste) and checks that it is complete.
- **Copy setup command** is now much shorter and refuses to start an incomplete file (SHA-256 check).

### 3.4.0
- **Copy setup command** button (on the welcome screen and in Settings): one paste into Termux creates `gitbridge.js` and starts it. No extra download needed.

### 3.3.0 (needs bridge v5)
- **Bridge identity check:** the plugin sends nothing (no token, no passwords) until the bridge proves it knows the token; fakes, relays and old bridges are refused.
- **Allowed folders:** `node gitbridge.js --allow <folder>`; secret folders such as `~/.ssh` are always blocked; a clear screen and the exact command when a folder is not allowed.
- **Security log** (Settings) and `~/.minigit-audit.log`; wrong tokens are logged, slowed down and reported in Termux.
- `push`, `pull` and `fetch` must name a configured remote, not a URL or path.
- The bridge prints its SHA-256; `gitbridge.js.sha256` is published with it.
- Fixed: a request body of `null` could stop the bridge.
- New sidebar icon: bold version of the new logo, drawn larger.

### 3.2.0
- **Speed:** stage/unstage update the list instantly; rows are reused; the 15 s refresh redraws only when something changed; icons are parsed once; folder **tree view** for big change lists (automatic above 150 changes).
- **Swipe** a row: right = stage/unstage, left = discard.
- **Bottom-sheet menus** with a filter box for long lists.
- **History graph** with coloured lanes for branches and merges.
- **Syntax colours** in blame and in the conflict resolver.
- **Security:** folder names and dialog text can no longer become HTML; bridge `diff --no-index` limited to the repo, `/health` hides the home path without a token, at most 8 parallel git processes, token file kept at mode 600.
- LICENSE file added; new icon; complete readme.

### 3.1.0
- Experimental **editor change markers** (green added, blue changed, red removed) using Acode's CodeMirror.
- Command: Git: Toggle editor change markers.

### 3.0.0 (needs bridge v4)
- **Conflict resolver** (accept current / incoming / both, per conflict or per file).
- **Hunk staging**: stage, unstage or discard a single hunk.
- One-tap row buttons, staged count on the Commit button.
- **Undo last commit** and **Reflog**.
- **Tags**: create, push, delete.
- **Blame**, history **search** (`author:name`), **Add to .gitignore**.
- Auto-refresh every 15 s; cleaner look; better light-theme contrast.

### 2.x
- First complete version: repository list, Merge / Staged / Changes groups, diff viewer with word marks and syntax colours, commit, amend, push, pull, fetch, branches, merge, stash, history and commit details, file history, remotes, clone, init and file-tree status badges.

## Known limitations

- **Swipe left** may also try to close Acode's sidebar on some builds. If it bothers you, turn off **Swipe on rows**.
- The **conflict resolver** and **Add to .gitignore** write files through Acode's file API. If that fails you get a message with the reason.
- **Editor change markers** are experimental.
- Submodules, interactive rebase and partial staging by single lines are not supported.
- The bridge has to be started by you in Termux (Android does not allow plugins to start it).

## Troubleshooting

| Problem | What to do |
|---|---|
| "The Git bridge is not running" | In Termux run `node gitbridge.js`. Check the port in Settings. |
| "Your gitbridge.js is too old" | Replace `gitbridge.js` with the v7 file and restart it. |
| "did not prove that it knows your token" | The token is wrong (copy it again from Termux) or another app is using the port. Nothing was sent. Stop the other app or change the port on both sides. |
| "is not in the bridge's allowed folders" | Run the command shown in the panel (`node gitbridge.js --allow "<folder>"`), restart the bridge, tap Try again. |
| "Bad token" | Copy the token again from Termux (`cat ~/.minigit-token`) and paste it in **Bridge token…**. |
| "git is not installed" | `pkg install git` |
| The bridge says Git is too old | `pkg upgrade git` (2.38 or newer is needed), then start the bridge again. |
| "Folder not allowed" | Without `--allow`: the project must be under `~`, `/storage/emulated/0` or `/sdcard` and not in a secret folder. With `--allow`: add it as above. |
| "dubious ownership" | Choose to trust the folder when asked, or run `git config --global --add safe.directory '*'`. |
| "Author identity unknown" | Use **Set name and email…** in the repository menu. |
| Push or pull asks for credentials | Enter your username and a personal access token (not your password). They are kept for this session only. |
| The panel says the bridge is outdated | Replace `gitbridge.js` with the one from this version and restart it. |
| Conflict resolver cannot save | Close the file's tab in the editor and try again. |
| Slow on a huge repo | Use the folder tree view and keep build folders in `.gitignore`. |

## Credits and license

Source code: https://github.com/krarmk598-cloud/acode-git-scm-termux

MIT License, Copyright (c) 2026 Krar. See `LICENSE`.

The layout and feature set were inspired by the Acode Git plugin by Diki Djatar (MIT), which is itself derived from the Visual Studio Code Git extension (MIT, Microsoft). Icons are VS Code codicons ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Microsoft). Syntax colours follow the VS Code Dark+ and Light+ palettes.

---

## Appendix: full source of gitbridge.js (v7)

Copy the **whole** block and paste it into Termux, then press Enter. It writes the file `~/gitbridge.js`. Start it with `node ~/gitbridge.js`.

SHA-256 of the created file: `804052da63752b48d20d306aa4061b2180619c31b6f42600defb60f47d9092b6`

````bash
cat > ~/gitbridge.js << 'GITBRIDGE_EOF'
#!/usr/bin/env node
/*
 * Git bridge v7 — runs in Termux, zero dependencies.
 *   node gitbridge.js                 start (prints the token)
 *   node gitbridge.js --new-token     create a fresh token, then start
 *   node gitbridge.js --allow <dir>   only work inside the folders you allow (can be repeated)
 *   node gitbridge.js --roots         show which folders are allowed
 *   node gitbridge.js --unrestrict    go back to: home + shared storage
 *
 * Listens on 127.0.0.1 only. Every request needs the X-Token header, except:
 *   /health    reveals the version only
 *   /identity  proves to the plugin that this really is your bridge (it knows the token, and the proof is tied to this port)
 *              without revealing the token
 * Git is started with execFile (no shell), from an allow-listed folder. Each sub-command has its own
 * list of allowed options; everything else is refused. Every command is written to ~/.minigit-audit.log.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile, execFileSync } = require("child_process");

const VERSION = 7;
const PORT = parseInt(process.env.MINIGIT_PORT || "8765", 10);
const HOME = os.homedir();
const TOKEN_FILE = path.join(HOME, ".minigit-token");
const MAX_BODY = 2 * 1024 * 1024;

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
// A folder holding HEAD, config, objects and refs is a repository to git, and its config can run commands.
// Refuse such repositories unless they are named explicitly (which the bridge never does). Needs Git 2.38+.
const SAFE_GIT = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.bareRepository", GIT_CONFIG_VALUE_0: "explicit" };
const ROOTS_FILE = path.join(HOME, ".minigit-roots");
const AUDIT_FILE = path.join(HOME, ".minigit-audit.log");
const expandHome = (p) => (p === "~" ? HOME : p.startsWith("~/") ? path.join(HOME, p.slice(2)) : p);
const readRootsFile = () => { try { return fs.readFileSync(ROOTS_FILE, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")); } catch { return []; } };
const ROOTS_CONFIGURED = [...(process.env.MINIGIT_ROOTS || "").split(":").map((x) => x.trim()).filter(Boolean), ...readRootsFile()].map(expandHome);
// If you list folders, ONLY those are allowed (a typo means "nothing", never "everything").
const RESTRICTED = ROOTS_CONFIGURED.length > 0;
const ALLOWED_ROOTS = [...new Set((RESTRICTED ? ROOTS_CONFIGURED.filter((p) => path.isAbsolute(p) && fs.existsSync(p)) : [HOME, "/storage/emulated/0", "/sdcard"]).map(real))];
// Secrets that live in the home folder are never reachable, even when the whole home folder is allowed.
const SENSITIVE = [".ssh", ".gnupg", ".aws", ".kube", ".config/gh", ".git-credentials", ".netrc",
  ".minigit-token", ".minigit-roots", ".minigit-audit.log", ".minigit-audit.log.1"].map((n) => real(path.join(HOME, n)));

(function cli() {
  const a = process.argv.slice(2);
  const i = a.indexOf("--allow");
  if (i >= 0) {
    if (!a[i + 1]) { console.error("Usage: node gitbridge.js --allow <folder>"); process.exit(1); }
    const dir = real(path.resolve(expandHome(a[i + 1])));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { console.error("Not a folder: " + dir); process.exit(1); }
    const cur = readRootsFile();
    if (!cur.includes(dir)) fs.writeFileSync(ROOTS_FILE, cur.concat(dir).join("\n") + "\n", { mode: 0o600 });
    console.log((cur.includes(dir) ? "Already allowed: " : "Allowed: ") + dir);
    console.log("The bridge now works only inside the folders in " + ROOTS_FILE + ". Restart it.");
    process.exit(0);
  }
  if (a.includes("--roots")) {
    console.log(RESTRICTED ? "Restricted. Allowed folders:" : "Not restricted. Allowed: your home folder and shared storage.");
    (RESTRICTED ? ALLOWED_ROOTS : []).forEach((r) => console.log("  " + r));
    if (!RESTRICTED) console.log("Tip: node gitbridge.js --allow ~/projects   (then only that folder is reachable)");
    process.exit(0);
  }
  if (a.includes("--unrestrict")) { try { fs.unlinkSync(ROOTS_FILE); } catch {} console.log("Back to home + shared storage (MINIGIT_ROOTS, if set, still applies)."); process.exit(0); }
})();

/* ---------- command policy ---------- */
// Allow list, per command. An option must match EXACTLY: git also accepts shortened long names
// (--upload-pac) and attached short values (-F<file>), so anything not spelled out here is refused.
//   f: flags without a value   v: options whose value is the NEXT argument   p: "--name=value" prefixes
const opt = (f = "", v = "", p = "") => ({ f: f.split(" ").filter(Boolean), v: v.split(" ").filter(Boolean), p: p.split(" ").filter(Boolean) });
const POLICY = {
  "rev-parse": opt("-q --verify --show-toplevel"),
  status: opt("--porcelain=v1 -z -b -uall --ignored=matching"),
  diff: opt("--no-ext-diff --cached --no-index -U0 --no-color"),
  log: opt("--topo-order --all -i -F --follow -g -1", "-n", "--format= --skip= --grep= --author="),
  show: opt("-s --name-status -M -m --first-parent --no-ext-diff", "", "--format="),
  branch: opt("-d -D -m"),
  switch: opt("--track --detach", "-c"),
  checkout: opt("--ours --theirs"),
  add: opt("-A"),
  restore: opt("--staged"),
  reset: opt("--soft --mixed --hard"),
  commit: opt("--amend --no-edit", "-m"),
  push: opt("-u --delete"),
  pull: opt("--no-rebase --rebase --ff-only"),
  fetch: opt("--all --prune"),
  stash: opt("-u -p", "-m", "--format="),
  remote: opt("-v"),
  merge: opt("--no-edit --abort"),
  tag: opt("-l -a -d --sort=-creatordate", "-m", "--format="),
  config: opt("--global --local --get --get-all --list -l --unset --add --show-origin --null -z --get-regexp"),
  clone: opt(),
  init: opt(),
  rm: opt("--cached -r -q"),
  clean: opt("-f -fd"),
  "for-each-ref": opt("", "", "--format="),
  blame: opt("--line-porcelain"),
  revert: opt("--no-edit --abort"),
  "cherry-pick": opt("--abort"),
  apply: opt("--cached -R --reverse --whitespace=nowarn --recount --unidiff-zero --check -"),
};
const NETWORK = new Set(["push", "pull", "fetch", "clone"]);
const SLOW = new Set(["clone"]);
// Allowed to write with `git config`.
const CONFIG_WRITE_KEYS = new Set(["user.name", "user.email", "pull.rebase", "init.defaultbranch", "safe.directory"]);

function fail(msg) { const e = new Error(msg); e.policy = true; throw e; }

const within = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
// Real path, also for files that do not exist yet: resolve the nearest existing parent.
function realDeep(p) {
  try { return fs.realpathSync(p); } catch { const d = path.dirname(p); return d === p ? p : path.join(realDeep(d), path.basename(p)); }
}
// Hidden folders directly in the home folder (~/.config, ~/.termux, ...) hold settings that can run commands.
const hiddenInHome = (r) => {
  const first = path.relative(real(HOME), r).split(path.sep)[0];
  return first.startsWith(".") && first !== "..";
};
// ".." after a symlink means one thing to path.resolve and another to the system, so it is never accepted.
const hasDotDot = (p) => p.split("/").includes("..");
// Nothing may be cloned into, or run from inside, a ".git" folder: whatever lands there is git's own configuration.
const inDotGit = (p) => realDeep(p).split(path.sep).some((s) => s.toLowerCase() === ".git");
const allowedReal = (r) => !hiddenInHome(r) && !SENSITIVE.some((s) => within(r, s)) && ALLOWED_ROOTS.some((root) => within(r, root));
const inRoots = (p) => allowedReal(realDeep(p));

// A file or ref argument. A final symlink is not followed (git treats it as a link), every parent is.
function checkPathArg(arg, cwd) {
  if (arg.startsWith(":")) fail("Pathspec magic is not allowed: " + arg);
  if (arg.split("/").includes("..")) fail("\"..\" is not allowed in paths: " + arg);
  const abs = path.resolve(cwd, arg);
  const r = path.join(realDeep(path.dirname(abs)), path.basename(abs));
  if (!allowedReal(r)) fail("Path outside allowed folders: " + arg);
  return r;
}

// Only network addresses. A local path or file:// would read repositories outside the allowed folders.
function checkUrl(u) {
  const url = /^(https?|ssh|git):\/\/[^-\/]/i.test(u);
  const scp = /^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9.-]*:(?!:|\/\/)/.test(u);
  if (!url && !scp) fail("Only https, ssh and git addresses are allowed: " + u);
}

/** Splits the arguments by the command's allow list. */
function parseArgs(cmd, rest) {
  const rule = POLICY[cmd];
  const out = { flags: [], pos: [], paths: [], dashdash: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--") { out.dashdash = true; out.paths = rest.slice(i + 1); break; }
    if (!a.startsWith("-") || (a === "-" && cmd === "apply")) { if (a === "-") out.flags.push(a); else out.pos.push(a); continue; }
    if (rule.v.includes(a)) {
      if (++i >= rest.length) fail("Missing value for " + a);
      if (a === "-n" && !/^[0-9]+$/.test(rest[i])) fail("-n needs a number");
      out.flags.push(a);
    } else if (rule.f.includes(a) || rule.p.some((p) => a.startsWith(p))) out.flags.push(a);
    else fail("Option not allowed for " + cmd + ": " + a);
  }
  return out;
}

function validate(args, cwd) {
  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === "string" && !a.includes("\0")))
    fail("Bad arguments");
  const cmd = args[0];
  if (!Object.prototype.hasOwnProperty.call(POLICY, cmd)) fail("Command not allowed: " + cmd);
  const parsed = parseArgs(cmd, args.slice(1));
  const { flags, pos, paths } = parsed;
  // After "--", git still reads config values and push/pull/fetch addresses, which would skip the checks below.
  if (parsed.dashdash && ["config", "push", "pull", "fetch"].includes(cmd)) fail(cmd + ": \"--\" is not allowed");

  // A repository in (or above) the Termux home folder would expose ~/.ssh and the token through `add -A`.
  const here = realDeep(cwd);
  if (!["rev-parse", "clone", "config"].includes(cmd) && SENSITIVE.some((s) => within(s, here)))
    fail("Git cannot work directly in a folder that holds secrets (such as your home folder). Use a project folder.");

  if (cmd === "config") { validateConfig(args.slice(1)); return parsed; }
  if (cmd === "clone") {
    if (pos.length !== 2 || paths.length) fail("clone: an address and a folder name are required");
    checkUrl(pos[0]);
    if (hasDotDot(pos[1])) fail("\"..\" is not allowed in the clone folder: " + pos[1]);
    if (inDotGit(path.resolve(cwd, pos[1]))) fail("Cloning into a \".git\" folder is not allowed: " + pos[1]);
    if (!inRoots(path.resolve(cwd, pos[1]))) fail("Path outside allowed folders: " + pos[1]);
    return parsed;
  }
  if (cmd === "init") { if (pos.length || paths.length) fail("init: no arguments allowed"); return parsed; }
  if (cmd === "remote") {
    const sub = pos[0];
    if (![undefined, "add", "remove", "rm", "rename", "set-url", "get-url", "show", "prune"].includes(sub)) fail("remote: sub-command not allowed");
    if (paths.length) fail("remote: \"--\" is not allowed");
    if (sub === "add" || sub === "set-url") {
      if (pos.length !== 3) fail("remote: a name and an address are required");
      checkUrl(pos[2]);
    }
    return parsed;
  }
  if (cmd === "stash" && !["push", "pop", "apply", "drop", "list", "show"].includes(pos[0])) fail("stash: sub-command not allowed");

  // No "rev:path" (reads any committed file) and no refspecs with ":".
  for (const a of pos) { if (a.includes(":")) fail("Argument not allowed: " + a); checkPathArg(a, cwd); }

  if (cmd === "diff") {
    // Outside a repository, or with outside paths, git silently compares arbitrary files.
    if (!fs.existsSync(path.join(cwd, ".git"))) fail("diff: only in the top folder of a repository");
    if (pos.some((a) => a !== "HEAD")) fail("diff: file names must come after \"--\"");
    const noIndex = flags.includes("--no-index");
    if (noIndex && (paths.length !== 2 || paths[0] !== "/dev/null")) fail("diff --no-index: only /dev/null and one file");
    for (const p of noIndex ? paths.slice(1) : paths) {
      if (!within(checkPathArg(p, cwd), here)) fail("diff: files must be inside the repository folder");
      let st; try { st = fs.lstatSync(path.resolve(cwd, p)); } catch {}
      if (noIndex && (!st || st.isDirectory() || p.split("/").includes(".git"))) fail("diff --no-index: one normal file is required");
    }
    return parsed;
  }
  paths.forEach((p) => checkPathArg(p, cwd));

  if (cmd === "apply") {
    if (!flags.includes("-") || pos.length || paths.length) fail("apply: the patch must be sent as input");
    if (!fs.existsSync(path.join(cwd, ".git"))) fail("apply: only in the top folder of a repository");
  }
  if (cmd === "clean" && (!flags.length || !paths.length || pos.length)) fail("clean: only -f / -fd with explicit paths after \"--\"");
  return parsed;
}

function validateConfig(rest) {
  const flags = rest.filter((a) => a.startsWith("-"));
  const vals = rest.filter((a) => !a.startsWith("-"));
  const writing = flags.includes("--unset") || flags.includes("--add");
  const reading = flags.some((f) => ["--get", "--get-all", "--list", "-l", "--get-regexp"].includes(f)) || vals.length < 2;
  if (reading && !writing) return;
  const key = (vals[0] || "").toLowerCase();
  if (!CONFIG_WRITE_KEYS.has(key)) fail("config: key not allowed: " + vals[0]);
  if (key === "safe.directory" && !inRoots(vals[1] || "/")) fail("config: safe.directory outside allowed folders");
}

/* ---------- token ---------- */
function loadToken(forceNew) {
  if (!forceNew) {
    try { const t = fs.readFileSync(TOKEN_FILE, "utf8").trim(); if (t.length >= 16) { try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {} return t; } } catch {}
  }
  const t = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(TOKEN_FILE, t + "\n", { mode: 0o600 });
  try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {}
  return t;
}
const TOKEN = loadToken(process.argv.includes("--new-token"));
const SELF_SHA = (() => { try { return crypto.createHash("sha256").update(fs.readFileSync(__filename)).digest("hex"); } catch { return "unknown"; } })();

/* ---------- audit log + wrong-token handling ---------- */
function audit(ev) {
  try {
    let st; try { st = fs.statSync(AUDIT_FILE); } catch {}
    if (st && st.size > 1024 * 1024) { try { fs.renameSync(AUDIT_FILE, AUDIT_FILE + ".1"); } catch {} }
    fs.appendFileSync(AUDIT_FILE, JSON.stringify({ t: new Date().toISOString(), ...ev }) + "\n", { mode: 0o600 });
  } catch {}
}
function readAudit(n) {
  try {
    return fs.readFileSync(AUDIT_FILE, "utf8").trim().split("\n").slice(-n)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}
const fails = [];
// Wrong tokens are logged and slowed down (a right token is never delayed), and you are told in Termux.
function badToken(res, what) {
  const now = Date.now();
  fails.push(now);
  while (fails.length && now - fails[0] > 60000) fails.shift();
  const n = fails.length;
  audit({ ev: "badtoken", what, n });
  if (n === 5 || (n > 5 && n % 10 === 0)) console.warn(`! ${n} wrong-token attempts in the last minute. Another app on this phone may be probing the bridge.`);
  setTimeout(() => send(res, 401, { error: "Bad token" }), n >= 3 ? Math.min(5000, (n - 2) * 1000) : 0);
}
const hostOf = (u) => { try { return new URL(u).host.replace(/^.*@/, ""); } catch { const m = /^[^@\s]+@([^:/]+)[:/]/.exec(u || ""); return m ? m[1] : ""; } };
function detail(args) {
  const pos = args.slice(1).filter((x) => !x.startsWith("-"));
  if (args[0] === "remote") return { sub: pos[0] || "list", ...(["add", "set-url"].includes(pos[0]) ? { host: hostOf(pos[2]) } : {}) };
  if (args[0] === "clone") return { host: hostOf(pos[0]) };
  if (args[0] === "config" && pos.length > 1) return { key: pos[0] };
  return {};
}

/* ---------- network commands may only name a configured remote (never a URL or a path) ---------- */
const REMOTE_CMDS = new Set(["push", "pull", "fetch"]);
function remoteNames(cwd) {
  return new Promise((resolve) => execFile("git", ["remote"], { cwd, timeout: 5000, env: { ...process.env, ...SAFE_GIT, GIT_OPTIONAL_LOCKS: "0" } },
    (err, out) => resolve(err ? [] : out.split("\n").map((x) => x.trim()).filter(Boolean))));
}
function tokenOk(given) {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- HTTPS credentials (askpass) ---------- */
let askpassDir = null;
function askpassPath() {
  if (askpassPath.file) return askpassPath.file;
  askpassDir = fs.mkdtempSync(path.join(os.tmpdir(), "minigit-"));
  const file = path.join(askpassDir, "askpass.js");
  fs.writeFileSync(file, `#!${process.execPath}
const prompt = process.argv[2] || "";
let auths = [];
try { auths = JSON.parse(process.env.MINIGIT_AUTHS || "[]"); } catch {}
// Compare the exact host of the https address git asks about ("github.com.evil.example" is not "github.com").
const m = /'(https:[^']+)'/.exec(prompt);
let host = "";
try { if (m) host = new URL(m[1]).host; } catch {}
const a = host && auths.find((x) => String(x.host).toLowerCase() === host);
if (a) process.stdout.write(/username/i.test(prompt) ? a.username : a.password);
`, { mode: 0o700 });
  askpassPath.file = file;
  return file;
}
process.on("exit", () => { try { if (askpassDir) fs.rmSync(askpassDir, { recursive: true, force: true }); } catch {} });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));

/* ---------- http ---------- */
function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Token",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function hostOk(req) {
  const h = String(req.headers.host || "").replace(/:\d+$/, "");
  return h === "127.0.0.1" || h === "localhost";
}

// At most MAX_PARALLEL git processes at once; a short queue behind them, then "busy".
const MAX_PARALLEL = 8, MAX_QUEUE = 64;
let running = 0;
const waiting = [];
function acquire() {
  if (running < MAX_PARALLEL) { running++; return Promise.resolve(); }
  if (waiting.length >= MAX_QUEUE) return Promise.reject(new Error("busy"));
  return new Promise((resolve) => waiting.push(resolve));
}
function release() { const next = waiting.shift(); if (next) next(); else running--; }

async function runGit(data, res) {
  if (!data || typeof data !== "object") return send(res, 400, { error: "Bad request" });
  const { cwd, args } = data;
  const input = data.input;
  try {
    if (typeof cwd !== "string" || !path.isAbsolute(cwd)) fail("cwd must be an absolute path");
    if (hasDotDot(cwd)) fail("\"..\" is not allowed in the working folder");
    if (!fs.existsSync(cwd) || !inRoots(cwd)) {
      fail("Folder not allowed: " + cwd + (RESTRICTED ? `\nAllow it in Termux with: node gitbridge.js --allow "${cwd}" (then restart the bridge)` : "\nOnly your home folder and shared storage are allowed, and never folders that hold secrets."));
    }
    if (inDotGit(cwd)) fail("Git cannot work inside a \".git\" folder");
    const parsed = validate(args, cwd);
    // stdin is only used by `apply`, and then it is required.
    if (args[0] === "apply") {
      if (typeof input !== "string" || !input.length || input.length > MAX_BODY) fail("apply: missing or oversized patch");
    } else if (input !== undefined) {
      fail("input is not allowed for " + args[0]);
    }
    if (REMOTE_CMDS.has(args[0])) {
      const first = parsed.pos[0];
      if (first !== undefined) {
        const names = await remoteNames(cwd);
        if (!names.includes(first)) fail(`${args[0]}: use the name of a configured remote (${names.join(", ") || "none yet"}), not a URL or a path: ${first}`);
      }
    }
  } catch (e) {
    audit({ ev: "denied", cmd: Array.isArray(args) ? String(args[0]).slice(0, 20) : "?", cwd: typeof cwd === "string" ? cwd.slice(0, 200) : "?", why: String(e.message).split("\n")[0].slice(0, 200) });
    return send(res, 400, { error: e.message });
  }

  const cmd = args[0];
  const env = {
    ...process.env,
    ...SAFE_GIT,
    GIT_PAGER: "cat", PAGER: "cat", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0",
    GIT_EDITOR: "true", GIT_MERGE_AUTOEDIT: "no",
    GIT_ALLOW_PROTOCOL: "http:https:ssh:git:file",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    LC_ALL: "C.UTF-8",
  };
  // File names are taken literally (no wildcards). `stash` takes no paths here and needs git's own pathspecs.
  if (cmd !== "stash") env.GIT_LITERAL_PATHSPECS = "1";
  if (NETWORK.has(cmd) && Array.isArray(data.auths) && data.auths.length) {
    const auths = data.auths
      .filter((a) => a && typeof a.host === "string" && typeof a.username === "string" && typeof a.password === "string")
      .slice(0, 5);
    env.GIT_ASKPASS = askpassPath();
    env.MINIGIT_AUTHS = JSON.stringify(auths);
  }

  acquire().then(() => start(), () => send(res, 503, { error: "The bridge is busy. Try again in a moment." }));

  function start() {
  const child = execFile("git", args, {
    cwd,
    env,
    timeout: SLOW.has(cmd) ? 300000 : NETWORK.has(cmd) ? 120000 : 30000,
    maxBuffer: 20 * 1024 * 1024,
  }, (err, stdout, stderr) => {
    release();
    if (err && err.code === "ENOENT") return send(res, 500, { error: "git is not installed. Run: pkg install git" });
    const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
    audit({ ev: "run", cmd, cwd, code, ...detail(args) });
    const extra = err && typeof err.code !== "number" ? (err.killed ? "Timed out" : err.message) : "";
    send(res, 200, { code, stdout: stdout || "", stderr: (stderr || "") + (extra && !stderr ? extra : "") });
  });
  if (child.stdin) {
    child.stdin.on("error", () => {});
    child.stdin.end(typeof input === "string" ? input : undefined);
  }
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (!hostOk(req)) return send(res, 403, { error: "Bad host" });
  let u;
  try { u = new URL(req.url, "http://127.0.0.1"); } catch { return send(res, 400, { error: "Bad URL" }); }

  if (req.method === "GET" && u.pathname === "/health") return send(res, 200, { ok: true, version: VERSION });

  // The plugin sends a random nonce; only a bridge that knows the token can answer with the matching proof.
  if (req.method === "GET" && u.pathname === "/identity") {
    const nonce = u.searchParams.get("nonce") || "";
    if (!/^[0-9a-f]{16,64}$/i.test(nonce)) return send(res, 400, { error: "Bad nonce" });
    return send(res, 200, { proof: crypto.createHmac("sha256", TOKEN).update("minigit-bridge-v1:" + PORT + ":" + nonce).digest("hex") });
  }

  if (req.method === "GET" && u.pathname === "/info") {
    if (!tokenOk(req.headers["x-token"])) return badToken(res, "info");
    return send(res, 200, { version: VERSION, home: HOME, restricted: RESTRICTED, roots: ALLOWED_ROOTS, sha256: SELF_SHA });
  }
  if (req.method === "GET" && u.pathname === "/audit") {
    if (!tokenOk(req.headers["x-token"])) return badToken(res, "audit");
    const n = Math.max(1, Math.min(500, parseInt(u.searchParams.get("n") || "100", 10) || 100));
    return send(res, 200, { lines: readAudit(n) });
  }

  if (req.method !== "POST" || u.pathname !== "/run") return send(res, 404, { error: "Not found" });
  if (!tokenOk(req.headers["x-token"])) return badToken(res, "run");

  let body = "";
  let tooBig = false;
  req.on("data", (c) => {
    body += c;
    if (body.length > MAX_BODY) { tooBig = true; req.destroy(); }
  });
  req.on("end", () => {
    if (tooBig) return;
    let data;
    try { data = JSON.parse(body); } catch { return send(res, 400, { error: "Invalid JSON" }); }
    runGit(data, res);
  });
});

// safe.bareRepository is silently ignored by older git, so the bridge does not start with it.
(function checkGit() {
  let m = null;
  try { m = /(\d+)\.(\d+)/.exec(execFileSync("git", ["--version"], { encoding: "utf8" })); } catch {}
  if (m && (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 38))) return;
  console.error((m ? "Git " + m[0] + " is too old" : "git was not found") + ". The bridge needs Git 2.38 or newer. Run: pkg install git && pkg upgrade git");
  process.exit(1);
})();

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Git bridge v${VERSION} listening on 127.0.0.1:${PORT}`);
  console.log("Token: " + TOKEN);
  console.log(`(saved in ${TOKEN_FILE}; use --new-token to replace it)`);
  console.log("File SHA-256: " + SELF_SHA);
  console.log(RESTRICTED ? "Allowed folders:\n  " + (ALLOWED_ROOTS.join("\n  ") || "(none: check your --allow folders)") : "Allowed: home + shared storage. Tip: node gitbridge.js --allow ~/projects");
  audit({ ev: "start", v: VERSION, restricted: RESTRICTED });
});
GITBRIDGE_EOF
````
