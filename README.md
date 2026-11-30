# Chat for Pi

A local, ChatGPT-style web workspace for the real Pi coding agent. Built with React, TypeScript, Vite, Express, and the Pi SDK.

Website: **[aptcode.de](https://aptcode.de)**

## How to install Pi

Already using Pi on this computer? Keep your existing installation and provider configuration; you do not need to reinstall it.

### 1. Install the Pi CLI

Pi requires **Node.js 22.19 or newer**. If Node.js is already installed, install the CLI with npm:

```sh
node --version
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
pi --version
```

Alternatively, the official installer can install Node.js if needed. On macOS or Linux:

```sh
curl -fsSL https://pi.dev/install.sh | sh
```

On Windows, use PowerShell:

```powershell
irm https://pi.dev/install.ps1 | iex
```

These installer commands download and execute a script. Review it first if you prefer, or use the npm installation above. See **[Pi's official documentation](https://pi.dev)** for installation and updates.

### 2. Connect your AI provider

Start Pi from a project directory:

```sh
cd /path/to/your/project
pi
```

Inside Pi, run **`/login`** and follow the prompts to connect a supported subscription or API key. Use **`/model`** to choose a model, then send a short message to check the connection. Provider usage may incur charges.

### 3. Start Chat

Follow the Run section below from this repository. Chat uses the Pi configuration and saved credentials for the same operating-system user; no API key needs to be pasted into the web interface. Restart Chat after changing provider credentials if the model list does not update.

## Install as a Pi package / download a release

Published versions are distributed through **[GitHub Releases](https://github.com/Sebastian-Vetter/Chat-for-Pi/releases)**, not the npm registry. The release workflow creates the downloads when a maintainer pushes a matching stable version tag. Until that happens, local commits and prepared artifacts are **not published releases**.

### Pi-managed installation (macOS)

Choose a published version on the release page and use its version-pinned installation command. For a release tagged `vX.Y.Z`, replace `X.Y.Z` below with that published version:

```sh
pi install git:github.com/Sebastian-Vetter/Chat-for-Pi@vX.Y.Z
```

In Pi:

```text
/reload
/chat-server install
/chat-server start
/chat-server open
```

`install` asks before copying trusted application code, running `npm ci --include=dev` (including dependency install scripts), and building it. Requires Node.js 22.19+, npm, and internet access. It never starts or stops a server automatically. Pi package code is trusted local code with your user permissions, not a sandbox.

Application code is installed into `~/.local/share/pi-chat/app`; sessions and queues live separately in `~/.local/share/pi-chat/data`. Pi may move or replace its cached package without changing these stable service/data paths. Updating stages and builds a new app before switching; failed preparation leaves the old app untouched. The old app directory is retained as `previous-app-<id>` for manual rollback or cleanup. Do not replace it while the server is running.

If you previously used `npm run pi:install`, run `npm run pi:uninstall` from that checkout before installing the package, then `/reload`, to avoid duplicate `/chat-server` commands. An existing checkout's `.data` is **not automatically migrated**. Keep it backed up and use the old checkout to access those chats until you deliberately migrate the full data directory with both servers stopped. Never edit original Pi CLI session files.

### Download without Git

Each release provides:

- `pi-chat-extension-X.Y.Z.tgz`: self-contained Pi package source (no bundled host SDK and no install-on-load hooks).
- `pi-chat-app-X.Y.Z.tar.gz`: standalone app source plus built frontend.
- `SHA256SUMS`: SHA-256 checksums for both downloads.

Download your chosen assets and `SHA256SUMS` from the same release page. Verify the relevant checksum before extracting, e.g. `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux (download both archives for a complete check). Checksums detect corruption; they are not a separate publisher signature.

For the Pi package, extract `pi-chat-extension-X.Y.Z.tgz` into a dedicated directory and run `pi install ./package` from that directory, then `/reload` and `/chat-server install`. Retain the extracted package directory: local Pi package sources are referenced in place, not copied by Pi.

For the standalone app on macOS/Linux/Windows, extract `pi-chat-app-X.Y.Z.tar.gz`, then:

```sh
cd app
npm ci --include=dev
npm run build
npm start
```

The build tools and SDK are intentionally installed via `--include=dev` in the independent application, while the Pi extension itself uses only Node built-ins and host-provided peer types. Open http://127.0.0.1:3001. The managed background service still requires macOS; Linux/Windows can run the standalone server in the foreground. You can set `CHAT_DATA_DIR` to a stable absolute directory outside the extracted app to preserve data across download replacements.

### Update notices and installing updates

The web app automatically checks public GitHub stable releases when opened and hourly while a tab remains open. A banner such as **“Version 1.0.6 available”** opens release notes, downloads, and update instructions. You can also open **Settings → Updates & releases → Check for updates**, or run `/chat-server updates` in Pi to check the installed package version.

Checks send only a fixed request for public release metadata to GitHub, never conversations, workspace paths, provider credentials, or GitHub tokens. Requests have a five-second timeout, are coalesced and cached for one hour (five minutes on failure); manual checks are limited to once per minute. Offline/rate-limit errors do not interrupt chats. Prereleases and draft releases are not offered, and a newer local build is never told to downgrade. Remote release-note images are not loaded. Set `CHAT_UPDATE_CHECK=0` in the server environment to disable checks. For the managed macOS service, set it before `/chat-server start` or `npm run server:start`; it is the only update-related environment flag persisted in the launch agent, and changing it requires an explicit restart.

**Updates never install or restart automatically.** For a Pi-managed installation:

1. Finish active web runs and configured tests.
2. Install the new version tag shown in the notice using `pi install git:github.com/Sebastian-Vetter/Chat-for-Pi@vX.Y.Z`, then `/reload` in Pi. Version-pinned tags do not advance via `pi update --extensions` alone.
3. Explicitly confirm `/chat-server stop` if it is running.
4. Run `/chat-server install` and confirm the trusted installation/build.
5. Run `/chat-server start`, `/chat-server open`, and reload the browser.

For an existing Git checkout, keep using the pull/build/restart instructions below to preserve its data path; do not switch installation methods just to update.

## Build and publish releases (maintainers)

```sh
# Add notes under Unreleased first.
npm run release -- patch
npm test
npm run package:build
npm run package:verify
```

`package:build` writes only allowlisted application files, a dependency-free bundled Pi extension, both archives, checksums, and release notes under ignored `.release/`. It does not publish anything. `package:verify` verifies archive contents/checksums, loads the extension without this checkout's node_modules, and installs/builds/starts the standalone app in temporary storage without real-provider calls.

Commit the synchronized version/changelog first. **Only when publication is intended**, tag that commit as `vX.Y.Z` matching `package.json`, push the commit and tag to GitHub, and let `.github/workflows/release.yml` test, build, verify, and publish the GitHub Release and assets using the repository's built-in Actions token. No npm account or npm publishing token is required. The Actions workflow must be enabled and allowed to write repository contents. Do not overwrite an existing release tag; publish a new patch instead.

## Run

Use Node.js 22.19 or newer. For a fresh checkout:

```sh
git clone --branch dev https://github.com/Sebastian-Vetter/Chat-for-Pi.git
cd Chat-for-Pi
npm install
npm run dev
```

To update an existing checkout, run from its repository directory:

```sh
git switch dev
git pull --ff-only origin dev
npm install
```

Keep any local changes safe before switching branches or pulling. `--ff-only` refuses divergent history instead of creating an unexpected merge. After updating, restart your development server, or run `npm run build` before starting the production server. If you use the background service, run `npm run server:restart` to rebuild and reload it; this interrupts active runs.

Open **http://127.0.0.1:5173**. The API runs on port 3001. Both servers bind only to loopback.

For a production build served by a single local process:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:3001**. Do not run the development API and production server simultaneously on the same port.

## Background server and Pi terminal command (macOS)

Install the command into your personal Pi extensions directory:

```sh
npm run pi:install
```

Then run **`/reload`** inside Pi. The following commands become available in any Pi workspace:

```text
/chat-server start
/chat-server status
/chat-server open
/chat-server logs
/chat-server restart
/chat-server stop
```

`start` builds the web app and registers a user-level **launchd** service. Open **http://127.0.0.1:3001**. The service, AI runs, local tests, and prompt queues are owned by the backend, not the terminal or browser tab. Closing Pi or Terminal does not stop them. The service also starts at your next macOS login. Logging out, restarting the Mac, sleep, or stopping the service can interrupt active work; this is not a remote always-on host.

**Stop an existing `npm run dev` / `npm start` API before starting the service.** The command refuses occupied ports and never kills an unrelated process. `stop` unloads only this project's service and removes automatic login startup; it preserves conversation data. Pi terminal conversations themselves are not transferred into the background process.

Equivalent shell commands are `npm run server:start`, `server:status`, `server:open`, `server:logs`, `server:restart`, and `server:stop`. After code updates, use `server:restart` to rebuild and reload the background app. `npm run pi:uninstall` removes only the terminal command; stop the service separately if desired. Reinstall the command after moving this checkout.

Logs are stored under `~/Library/Logs/Pi Chat/`. The command displays the exact directory. The launch agent is stored under `~/Library/LaunchAgents/de.aptcode.pi-chat.<project-id>.plist`. If macOS denies access to a project inside Documents, review the service's error log and grant the Node executable appropriate access in System Settings; no permissions are granted automatically. The service uses saved Pi credentials for your user. Provider API keys and terminal session variables are **not** copied into the launch agent; environment-only provider credentials must be configured in Pi's saved authentication instead.

## Pi connection

The backend uses `@earendil-works/pi-coding-agent` directly, including your existing Pi provider credentials and default model settings. It does not copy credentials into the repository or send them to the browser. If no models are available, configure a provider using the Pi CLI first, then restart the app. Provider calls use your account and may incur charges.

Terminal-only extensions, skills, prompt templates, themes, and MCP integrations are intentionally disabled in this first web host. Standard Pi tools and workspace context discovery are available. The app does not execute the Pi CLI as a subprocess.

## Web commands and research subagents

Type `/help` or choose **Web commands** in the command palette (⌘/Ctrl K) to see supported commands. The composer has no dedicated commands button.

- `/subagent` or `/subagent on` enables AI research delegation for this conversation. Then send a normal prompt such as “Use subagents to investigate the API and frontend independently, then summarize the risks.” Pi decides when to call the research tool; enabling it alone does not make a provider request.
- `/subagent off` disables future delegation; `/subagent status` reports the setting. The setting survives reloads.
- Children use the parent's current model and credentials, an independent context, and only `read`, `grep`, `find`, and `ls`. They cannot edit files, run a shell, or recursively delegate. The parent supplies the research question and receives the findings. Up to three children may run per conversation, each with a three-minute timeout. Provider calls can cost extra. Read-only tools are not a filesystem sandbox.
- The **Research subagents** panel shows task/progress, status, duration, and final findings or errors. Only observable activity and output are shown, never private reasoning. Stop cancels the parent and its active children. Activity survives reloads; unfinished work is marked interrupted after a server restart.
- `/compact [instructions]`, `/model [provider/model-id]`, and `/thinking off|minimal|low|medium|high|xhigh` control the SDK session. Model capabilities may clamp the thinking level.
- `/stop`, `/new`, `/settings`, `/resume`, and `/diff` invoke their web equivalents. Session import creates an independent copy, not a mutation of terminal history.

**This is not complete terminal command parity.** Interactive login/logout, package management, terminal extensions, themes, session trees, export, shell shortcuts, and other TUI-only commands still require Pi in a terminal. Unsupported slash commands are rejected, not sent to a model or executed as shell commands. Arbitrary terminal extensions remain disabled for compatibility and safety.

## Included

- Persistent conversations with their own Pi session and working directory
- Live assistant text, tool output, busy indicators, and stop controls
- Search, rename, delete, and reopen conversations
- Archive sessions without deleting history; open Session archive in the sidebar to browse or restore them. Archiving does not stop active runs or queues. The sidebar's Hide/Show session list toggle remembers your preference in this browser.
- Model picker using providers available in your Pi configuration
- Markdown, fenced code, tables, and copy-message controls
- Responsive dark interface and mobile sidebar. The browser remembers sidebar open/closed, the Chats/Shared tab, and the selected local or joined shared conversation across reloads and browser restarts. Settings remain saved: display/audio preferences per browser/site address, queue policy per installation. Missing conversations fall back safely; reopening never sends a prompt or automatically enables LAN sharing.
- Workspace directory picker (enter an absolute path or `~/...`)
- Existing Pi session browser, safe web copies, and independently running conversations
- Sequential prompt queues with remove, pause, resume, and an installation-wide enable/disable setting (enabled by default)
- Clickable local Git change list and unified/full-context diff viewer
- Configured local test commands, live logs, stop controls, and run history
- Coding activity timeline and observable Thinking & activity progress panel
- AGENTS.md instructions in the left sidebar, including inherited context files
- Estimated context-window meter and saved last-run estimates
- Browser-local finish sounds: original EV-inspired tones or custom audio (up to 1 MB)
- Accessible animations and Reduce Motion support
- Small version label at the bottom-left, Settings, and Mac shortcut reference
- Jump to the latest reply with an unread hint while reading older messages
- Persistent pinned chats, custom folders, and project/folder grouping
- Visible task checklists, discreet icon-only Markdown exports, and a searchable command palette
- Enter to send/queue, ⇧↵ for a newline, ⌘K for the command palette, ⌘⇧N for a new chat, ⌘, for Settings, ⌘⇧E for workspace tools (Ctrl equivalents on other platforms)

Choose a workspace using the folder button **before sending a new conversation**. Existing conversations retain their original directory. The default is this project's parent directory (`coding`). A workspace path is validated when the conversation is created.

## Conversations, queues, and existing Pi sessions

Use **Browse existing Pi sessions** in the left sidebar to search saved CLI sessions across workspaces in Pi's configured default session storage. Sessions stored in a custom CLI `--session-dir` are not automatically discovered. Preview is read-only. **Continue as web conversation** forks an independent copy with its own session ID, keeping the original terminal history untouched. The original working directory must still exist to continue it.

Start a new conversation while another runs to work in parallel; sidebar spinners and the running-session count show background activity. Each conversation has a separate Pi session and prompt queue. They share your filesystem permissions, so choose separate workspaces or Git worktrees when concurrent edits could conflict.

With **Enable prompt queues** on (the default), enter more prompts while Pi works and press **Queue** or Enter. Pending prompts run sequentially in that conversation. Remove individual items or pause/resume the queue. **Stop** pauses the queue as well as aborting the current response. Provider failures also pause it. After a backend restart, saved pending/in-flight prompts are recovered **paused** for review; retrying interrupted work may repeat changes already made before the interruption.

## Navigation, plans, and export

Scrolling upward pauses automatic following and reveals **Jump to latest** above the composer. A **New reply** hint appears when assistant text arrives while paused. Click the button or scroll back to the bottom to resume following. Opening another chat always starts at the latest content.

Open a conversation's compact **…** menu for Pin/Unpin, Move to folder, Rename, Archive/Restore and Delete. The reserved menu-button space keeps titles and row heights stable on hover. The button appears on hover or keyboard focus on desktop and stays visible on touch/small screens; menu actions have text labels, arrow/Home/End navigation, Escape to return focus and outside-click dismissal. The menu uses the browser's native Popover API to stay above the scrollable list. Use **Pin** to keep a conversation above recent chats. **Move to folder** assigns a custom folder name; an empty name removes it. **Group sessions** switches between Recent, By project (working-directory path), and By folder. Pins and folders are stored with the chat; grouping preferences stay in this browser. Archived chats retain their organization.

**Task plan bar** is hidden by default; turn on **Show task plan bar** in Settings to see it. **Prompt queues** are enabled by default. Disabling queues also hides their summary and controls. When both are hidden, the entire status row disappears. Hiding the plan does not delete its steps or disable Pi's plan tool.

When visible, **plan and queue** share one compact status row above the conversation: task completion, queued-prompt count, and a paused indicator when relevant. Both start closed, including after reload or switching chats. Click either summary to open its details in a bounded, scrollable panel over the transcript; only one is shown at a time, and opening it does not shrink the conversation. New live updates change the counts without opening the panel. Switch freely without losing an unsent task-step draft. Escape, the close icon, clicking outside, or moving keyboard focus elsewhere closes details; Escape/the close icon returns focus to the summary. Existing execution-approval proposals remain separate and visible when required.

**Task plan** shows explicit pending/running/done steps, not private model reasoning. Add pending steps even while Pi is working. Drag a pending step by its grip onto another pending step, or use its up/down buttons on a keyboard or phone. Only pending slots are reordered: running and completed steps stay at their exact positions. Status changes and removal still require idle work. Draft text is preserved when reordering.

Plan edits are persisted and protected by a revision check. If Pi or another browser changes the plan during an edit or drag, review the refreshed plan and try again; stale edits are never retried automatically. Pi's `update_plan` tool reads the current steps and revision before replacing the checklist, preventing stale model updates from overwriting your additions or ordering. Unfinished steps are not automatically marked done when a run stops. **The plan remains a checklist, not an execution queue:** adding or moving a step does not start a model prompt or enqueue a new task.

The small **download icon** exports the visible conversation as Markdown, including fenced tool output. Use the **Export** checkboxes below assistant answers and the selected-response export icon to download only those answers. Both icons have tooltips and accessible labels, without visible button text. No hidden thinking or credentials are added to exports; visible messages and tool output can themselves contain sensitive information.

The toolbar intentionally omits Templates, Usage limits, and the Require approvals switch. Saved browser templates are no longer read or expanded; existing local storage and conversation data are not deleted. No subscription-limit checks are initiated by the interface.

Press **⌘/Ctrl K** for the command palette; there is no visible Search button. Search chats (including archived chats), projects from conversation workspaces, available models, and actions. Use arrow keys and Enter to choose; Escape closes it. Choosing a model selects it for the next submitted prompt, not an already-running response. New chat is now **⌘/Ctrl Shift N**.

## Existing approval-protected conversations

The approval-mode switch has been removed from the interface. Existing conversations with approval mode enabled retain their backend protection rather than silently authorizing previously gated actions. Their proposals still appear before `write`, `edit`, `bash`, `powershell`, or configured test execution. New conversations keep the default mode disabled. The local metadata API remains available for explicit idle-time mode changes; the interface does not change the mode automatically. Read-only tools and research children remain available.

The approval panel shows the workspace and complete action arguments: replacement content/edits for file changes, or the exact shell/test invocation. **Approve once** authorizes only that pending action; **Reject**, Stop, expiry (10 minutes), and server shutdown fail closed. Requests cannot be approved from another chat or replayed. Pending approvals are not restored after a restart. Denied agent actions return a terminating error result and pause the prompt queue; already-approved concurrent actions are not rolled back. Decisions are recorded in Activity with a bounded argument preview. Approval mode cannot be changed during an active agent/test run.

This is **not a sandbox or a transaction**. Approved shell commands and test scripts can execute arbitrary trusted local code, including lifecycle hooks, and access files beyond the workspace. Other local processes can change files/configuration while you review a proposal. Read-only tools can still read sensitive files. With the mode disabled (the default, preserving existing behavior), Pi can change files and run commands without these additional approvals. Do not expose this single-user app to other users or the network.

## Workspace tools

Click **Tools** in the header (⌘⇧E on Mac):

- **Changes:** shows all staged, unstaged, and untracked repository changes relative to HEAD, not just AI edits. Click a file to open its unified diff; enable Full file context for surrounding file contents. Git operations are read-only. Binary files are not rendered; new-file previews are limited to 1 MB and Git diff output to 2 MB.
- **Tests:** discovers non-watch package.json scripts named test/check/lint/typecheck/build (including colon variants), Cargo tests, Go tests, and configured pytest tests. Click Run explicitly. Commands execute on this Mac, not on GitHub Actions or GitLab CI. One local test run per workspace is allowed at a time. Logs retain their latest 64 KB.
- **Activity:** shows coding runs, finalized assistant responses, tool calls, and local test results, including durations and expandable arguments/output. The latest 300 events per conversation are retained. Earlier conversations are not backfilled. Thinking & activity shows **observable progress**, not private chain-of-thought.

The AGENTS.md section in the left sidebar uses Pi's own context discovery, including global, parent, and workspace instructions and Pi's fallback filenames. For active Pi sessions, the viewer shows the instructions actually loaded by that session; later edits on disk may differ until it reloads. Inactive sessions show discovery from disk. The context meter is an SDK estimate, not a billing token counter; a saved estimate is marked as such after restart.

## AI display tools and MCP connections

Pi can use **`show_content`** to create persistent Markdown/table/code cards and **`show_file`** to show existing workspace files directly in chat. Click **Open preview** for a quiet, keyboard-accessible popup. Markdown/text, PNG/JPEG/GIF/WebP images and supported PDF files preview locally; DOCX cards offer explicit local Markdown conversion; other formats (including legacy Word/SVG/HTML) remain download-only. No automatic popups, scripts or external Markdown image loads. File cards reference workspace-relative paths plus a content hash: changed files cannot replace that version on first load. Reopening may use the already-loaded preview; ask Pi for a new card to see updates. Revocation blocks new reads, but cannot recall content already received. Files are read only on demand, up to 8 MiB; text previews are limited to 200 KB. Cards survive session reload through Pi's persisted tool results. Markdown and UTF-8 text now have the editor described below. Word import/export, browser Print / Save as PDF and read-only PDF file-card viewing are available below. Image generation is not included or planned.

Private conversations and owned/joined shared projects use the same cards. Shared reads use the existing scoped membership gateway; publishing a file card in a shared conversation requires an explicit owner approval. Existing shared Reader/Writer file permissions remain enforced. Workspace confinement applies to the display/file APIs, **not** to trusted Pi shell/tools.

### Usage-limit countdown and continuation

When a prompt ends with a recognized provider rate/usage-limit error, the app schedules a **five-hour wait** and shows a countdown above the composer. This is a fixed estimate from the final error, **not** a confirmed provider reset or an account-wide usage reading. Context-window overflow, billing/auth failures and local queue/tool limits do not trigger this workflow; some provider-specific wording may not be recognized. Pi's existing short retries may occur before the final failure starts this timer.

At expiry, the running server makes one continuation attempt in the **same conversation/session context and selected model**, ahead of later queued prompts. It does not resubmit the original prompt or mechanically replay tool calls. The continuation asks Pi to review existing messages, tool results and workspace state, resume unfinished work and avoid repeating completed actions. This is best-effort semantic continuation, not a saved execution instruction pointer: uncertain next steps may require clarification, and normal tool/connector approvals still apply. If the provider again reports a recognized limit, another five-hour wait is scheduled. A different failure pauses the queue without a new timer. Other conversations remain independent.

Use **Pause automatic continuation**, **Enable automatic continuation** or **Cancel continuation** in the banner; Stop also cancels it. Archiving pauses the timer without changing its due time. Restoring the chat does not silently re-enable it; explicitly enable continuation afterward. Manually enabling a paused queue is also refused until the chat is restored. Archiving does not stop already accepted work; this pause applies to delayed recovery. Disabling prompt queues pauses automatic continuation, and re-enabling queues does not silently restart it: explicitly enable the banner afterward. Sending a new prompt manually supersedes the pending continuation; queued prompts remain behind the interrupted task. After successful recovery, only a queue that was previously active resumes automatically. The countdown stays at zero if execution is due, not as confirmation that allowance returned.

The due time and minimal recovery metadata are stored locally with the conversation queue, so browser reloads and graceful server restarts do not reset the clock. Recovery also records a local history fingerprint and session-file identity (not extra transcript text); both are checked before starting and again after session loading. If the history is missing, replaced or changed, continuation is cancelled and the queue stays paused rather than starting in an empty/unrelated context. If no history is available when the limit occurs, automatic recovery starts paused. Older saved timers without a fingerprint also fail closed; review the conversation and continue manually. The server must be running to execute; after downtime it attempts an overdue scheduled continuation on startup. A continuation is consumed durably before invoking Pi, so a crash after acceptance does not automatically replay it; check the history and workspace before continuing manually in that case. Shared Writer continuations recheck their original grant before starting and again after session loading; revocation cancels them. Joined participants can see the countdown, but only the host controls it. Pending approvals block scheduled execution; no timer grants approval automatically.

### Workspace file manager

For a selected conversation, expand **Files** in the left sidebar, directly below **AGENTS.md**. This browses the actual conversation workspace, not a second attachment store. Prompt attachments are saved under **Files → uploads → <batch>** when you send them; earlier uploads already in that workspace appear there too. No migration or duplicate copies are needed. New conversations get this panel after their workspace-backed chat is created.

Browse folders, open/download files, edit supported Markdown/text, preview supported PDFs or explicitly convert DOCX to Markdown with the existing document tools. New-file and upload controls write into the currently browsed folder; uploads are create-only. Delete requires confirmation and the current content hash, and runs in the same mutation queue as document writes. Traversal and symbolic links are rejected; folders are limited to 1,000 entries and reads/uploads to 8 MiB. This scoped API is not an OS sandbox for trusted agent tools. Shared file management retains Reader/Writer/Owner permissions; Readers can view/download but not mutate files.

Successful uploads, saves and deletes in the current tab refresh the matching file list immediately; an open list also polls every three seconds for external changes. Attachment selection/drop alone still writes nothing. Removing an unsent chip or deleting conversation history does not remove an already-uploaded workspace file.

### Attach files to a prompt

Drop individual files onto the message composer, or click the **paperclip / Attach files to prompt** and choose files. Add a regular prompt, then click **Send** (or Enter). Dropping/selecting only stages removable attachment chips in browser-tab memory: it does not upload, create a conversation or call a provider. Up to **5 files per prompt**, **8 MiB each**, are supported; folders are not accepted. Drafts are separated by conversation and survive switching chats in the same tab, not reloads. A browser close/reload warning is requested while attachments remain. Retained attachments are bounded to 10 conversations / 64 MiB per tab.

Send explicitly creates new copies under `uploads/<unique-batch>/<unique-prefix>-<filename>` in the currently selected workspace, without overwriting existing files, then sends your prompt with the workspace-relative paths. New chats are created in the selected workspace before upload. This is **file-tool context, not a native provider attachment API**: Pi must use its file/tools to read the files; supported formats depend on those tools. Contents may reach the configured model when tools read them. Do not attach credentials or other sensitive material you do not want Pi/provider to access. Server endpoints upload into the server's workspace, not a mirrored laptop folder. Shared Writers/Owners use the same flow through scoped file APIs; Readers cannot upload or send prompts. Normal tool/file-publication approvals still apply.

Uploads finish sequentially before the prompt is submitted. If a later upload or prompt fails, the draft and attachment status stay available; already-confirmed uploads are not repeated when you manually send again. Ambiguous upload results block another attempt: check the workspace, remove that chip, and reattach explicitly if needed. No automatic upload or prompt retry, overwrite or rollback occurs. Removing a chip does not delete an uploaded copy. After acceptance, the attachment chips clear while text typed during submission is retained. Slash commands with attachments are rejected in regular chats; use a normal prompt instead.

### Upload files without a prompt

Click **Upload file** (the upload-arrow icon) beside the regular chat composer. Choose one file (up to **8 MiB**), review or edit its workspace-relative destination, then click **Upload to workspace**. Selection alone does not write anything. Upload is create-only: existing destinations, traversal and symlinks are rejected; choose another path instead of overwriting. Arbitrary bytes are preserved, including binary/empty files, and writes serialize through Pi's per-file mutation queue. This is a workspace upload, not an automatic prompt attachment: no prompt is sent, and file content is not automatically sent to a provider. Trusted workspace tools can read the file later, so do not upload credentials or other sensitive material you do not want those tools to access.

After upload, **Open preview** uses the existing text/image/PDF viewers and explicit DOCX-to-Markdown conversion. The shortcut is temporary browser UI, not a persisted conversation artifact; the file itself stays in the workspace. Mention the workspace-relative path in a later prompt, or ask Pi to show it as a file card. The composer draft is preserved. For a new conversation, first choose a workspace; opening Upload creates an empty conversation without a provider request, even if you later cancel file selection. Through the authenticated server endpoint, uploads go to the server's workspace, not a mirrored laptop folder. There are no automatic side-effect retries; after an ambiguous connection failure, check the destination before retrying.

Shared projects also retain **Shared → Files → Upload**, with their existing scoped Writer/Owner permissions; Readers cannot upload. Uploading does not automatically publish a file card in shared conversation history or bypass file-publication approvals. Workspace confinement here is not an OS sandbox for trusted agent shell/tools.

### Markdown and text documents

Open a text file card or a file in shared **Files**, then switch between **Write** and **Preview**. Markdown has a compact **Format** menu for bold, italic, headings, lists, links, code and tables; undo/redo and Ctrl/⌘-B/I/Z are available in the text area. **Save file** (Ctrl/⌘-S) writes only after an explicit action. Content cards can be edited and saved to a **new workspace-relative file path** without overwriting an existing file. Editable documents must be UTF-8 without NUL bytes, up to 200 KB. Existing CRLF line endings and UTF-8 BOMs are preserved; binary and larger files are not editable here.

Unsaved drafts are kept only in this browser tab's memory (at most 10 drafts and one million combined text/base characters), not in local storage or on the server. Closing asks before leaving unsaved text; reopening offers **Restore draft**. Reloading/closing the tab warns while retained drafts exist, but proceeding loses them. Use **Download draft** for a durable copy. Drafts are not automatically sent to Pi or an external service.

An open existing file is checked for changes every five seconds while the page is visible, or with **Check for changes**. External changes never replace your text automatically: saving is blocked, and **Compare with current file** shows both versions. Download/copy your draft, use **Load current file** with confirmation, and merge manually. Loading will not replace text typed while that request was in flight; saving preserves typing made after the submitted snapshot. Saves check the original hash and use Pi's per-file mutation queue to avoid overwriting queued SDK writes. There is no force-overwrite button or automatic retry. Trusted shell commands and other local programs are not isolated by this queue.

Shared Readers can view/download; Writers can edit/save within their project. Revocation removes editing controls without replacing the local text, and queued remote saves recheck the writer grant immediately before writing. Human editor saves are explicit user actions; AI file tools retain their existing approval policy. Editing does not rewrite the historical card's hash: after a reload, ask Pi for a fresh card if the original version has changed. This is a Markdown/text editor, not a Word layout editor or PDF editor.

### Word export

Click **Export Word (.docx)** below the document editor to download a Word document from the current text, including unsaved edits. Conversion runs locally in your browser after you click; it does not upload the document, write workspace files, change the file/card hash, or mark the draft saved. Typing during conversion stays in the editor; the download uses the text captured at click time. Shared Readers may export text they have already received, without gaining write access. The conversion code is loaded from this app only on first use, not from a third-party conversion service.

Markdown exports preserve common headings, emphasis/strikethrough, code, ordered/bullet/task lists, blockquote indentation and GFM tables. Plain-text files stay literal. Link labels/addresses are ordinary text, with no external hyperlink relationships; images become alt-text placeholders without being fetched or embedded. Raw HTML is omitted, while HTML inside code blocks remains escaped literal text. Footnotes are simple labeled paragraphs, not native Word reference objects. Generated documents contain no macros, embedded objects or external image/template relationships. This is a content conversion, **not** layout-perfect Word round-tripping, and existing `.docx` files can be explicitly imported as Markdown as described below.

Export requires valid UTF-8/XML text up to 200 KB and rejects unsupported control characters or excessive complexity without losing the editor text. Limits include 10,000 Markdown nodes / 32 nesting levels, 5,000 paragraphs, 20,000 text runs, 2,000 cells per table / 30 columns, and an 8 MiB output cap. Filenames are sanitized and only use the document's leaf name, not its workspace path. Generated OOXML contents and browser downloads are tested; appearance in individual Word/LibreOffice versions still needs manual checking. Word import and read-only PDF viewing are described below.

### Word import

Ask Pi to show a workspace **`.docx` file card**, or open a `.docx` file under **Shared → Files**, then click **Convert Word to Markdown**. Conversion runs locally in a disposable browser worker, only after that click. Review the result in Preview or Write; **Save as file** explicitly creates a new Markdown file using the existing scoped file API. The suggested path replaces `.docx` with `.md`, but an existing destination is rejected rather than overwritten. Later explicit saves edit only the new copy, with the normal hash/conflict checks. The original Word bytes, file-card hash and **Download file** remain unchanged. No uploads, provider calls, external conversion services or automatic writes are involved. This phase imports existing workspace file cards and Shared Files, not local picker uploads or native Word layout editing. In Shared Files, the bottom **Download** and **Delete file** actions still target the original Word file, not its Markdown copy; deletion is disabled while the copy has unsaved edits.

The converter supports body paragraphs, common headings, direct bold/italic/strikethrough, basic lists and tables. The first table row becomes the Markdown header; numbering restarts and custom styles may differ. Images/equations/objects become placeholders rather than embedded media. Hyperlink targets and relationship resources are ignored; visible URL text can still auto-link in the existing safe Markdown renderer and opens only when clicked. Existing field results are static text; insertions are included while deletions and directly hidden runs are omitted. Headers/footers, footnotes, comments, advanced layout, merged/nested tables and style-inherited visibility are not faithfully preserved. Review before saving. Word export can create a new DOCX from the Markdown, but this is **not** layout-perfect or signed-document round-tripping, and digital signatures are not verified.

Readers may convert, view, download and export received content without gaining edit/save access; Writers retain the same scoped save permissions and execution-time revocation checks as the text editor. Converted copies and edited drafts remain browser-tab memory until explicitly saved or downloaded; reload can lose them. Reopening a loaded card may reuse its in-memory conversion, while retained edited drafts use the existing recovery flow.

Import accepts UTF-8 OOXML parts in non-macro DOCX archives, up to 8 MiB / 512 ZIP entries. ZIP metadata, selected-part expanded sizes and checksums are checked before conversion; only the document, styles, numbering and package metadata are decompressed. XML parts are capped at 1 MB each / 2.5 MB total, with 20,000 elements / 32 levels per part, 5,000 paragraphs, 2,000 table cells / 30 columns and 200 KB of resulting Markdown. DTD/entity declarations, processing instructions, unsafe/duplicate archive names, encrypted/multi-volume archives and known VBA/ActiveX/embedded-object parts are rejected. No XML relationships, media, scripts or external entities are loaded. Closing cancels the worker; a 15-second timeout stops stalled conversion, without a main-thread fallback or endpoint CSP relaxation. Legacy `.doc`, `.docm` and templates remain download-only. These checks are not an OS sandbox or a guarantee of full real-world Word compatibility; desktop Word/LibreOffice appearance still needs manual verification.

### Print / Save as PDF

Click **Print / Save as PDF** beside Word export to print the current Markdown/text snapshot, including unsaved edits. Choose **Save as PDF** in your browser/OS print dialog if it offers that destination. This is a native print workflow, **not** direct PDF generation, PDF viewing or arbitrary PDF editing. The app cannot determine whether you saved, printed or cancelled, and never confirms that a PDF file was created.

The print view contains only the text captured when clicked, with local print styles, common Markdown formatting, wrapped code and repeating table headers. Plain-text documents remain literal. Later typing stays in the editor; workspace files, draft save state and historical card hashes are unchanged. Shared Readers may print text they have already received. Existing safe Markdown rendering escapes raw HTML and replaces external images with text; no remote images/fonts are fetched. Links may remain clickable in the resulting PDF, depending on the browser.

A temporary offscreen frame is sandboxed without script permission and has a restrictive no-resource CSP. No popup permissions, document upload, conversion service or endpoint CSP relaxation is required. The frame is removed after printing, on initialization failure/cancellation, or after a bounded retention fallback. At most one print preview is retained per app page; close its dialog before starting another. Limits are 200 KB of text, 10,000 Markdown nodes / 32 levels, or 5,000 plain-text lines. Unsupported/blocked printing reports an error and keeps your text. Automated tests inspect the print request and document, not the native OS dialog or actual PDF output; final pagination, printer settings and mobile browser support need manual checking.

### Read-only PDF previews

Open a **`.pdf` file card** or a PDF under **Shared → Files** to render one page at a time locally, with **Previous page**, **Next page**, a page-number field and a selectable **Page text** alternative. Readers can view and download received PDFs without gaining write access. Original downloads remain byte-for-byte unchanged; no document upload, workspace write or provider call is involved. PDF viewing is separate from printing Markdown/text and does not provide PDF editing, annotations, OCR or direct PDF generation.

The lazy-loaded PDF.js renderer and worker, standard fonts, character maps and their licenses are bundled with the app, not loaded from a CDN. PDF scripts, link actions, forms, XFA and attachments are not activated; only canvas graphics and escaped text are displayed. Auxiliary data requests are limited to an exact allowlist of bundled same-origin fonts/maps. No endpoint CSP changes or native browser PDF embeds are required. Closing cancels rendering/text streams and terminates the dedicated worker; page graphics are released when navigation completes.

Previews require a modern browser with module workers, a PDF header at the start of the file, the existing 8 MiB file limit and at most 500 pages. Each canvas is capped at two million pixels / 4,096 pixels per side, embedded images above four million pixels are omitted, and the text stream stops at 20,000 characters per page. Loading/rendering have 15-second timeout guards; this is not an OS sandbox or a hard total-memory guarantee for parsing complex files. Encrypted, malformed, timed-out or unsupported PDFs remain downloadable. Fonts, advanced color/image formats and omitted interactive features may differ from a desktop PDF application. Scanned pages need external OCR for text; screen-reader text order follows PDF extraction, not a guaranteed semantic document structure. Desktop/mobile browser fixtures and the authenticated endpoint are tested; arbitrary real-world PDF fidelity and assistive-technology behavior still need manual checking.

### AI document-edit proposals

Ask Pi to **propose document changes for review** rather than applying them directly. The `propose_document_edit` tool captures a small UTF-8 text file and a complete replacement in a persistent **Edit proposal** card; it never writes the file. Pi first reads the document and obtains the current SHA-256 from `show_file`. Proposals require that hash, reject stale source versions and are limited to 20,000 combined before/after characters. Existing BOM/CRLF conventions are preserved. Shared publication requires a fresh owner approval because the card includes the captured source text.

Click **Review changes** to compare the captured file with the proposed replacement. A bounded line comparison highlights the changed block between common leading/trailing lines; it is not a semantic or minimal multi-hunk diff. **Keep file unchanged** closes without writing. **Apply proposal** is an explicit human action: it rereads the source, checks the captured content/hash, then saves with the existing hash-checked mutation queue. Changes between the check and write are rejected. Readers can review, but only the owner or a current shared Writer can apply. Permission changes during the check and while waiting to write fail closed. No automatic merging, retries or force overwrite.

Applying does not discard open editor drafts or rewrite the historical proposal. Draft editors detect the external file change on their next check. An applied proposal is disabled in the current view; after a reload, stale hashes still prevent reapplying an old replacement. If a request fails after the server accepted it, check the actual file before trying again. Ordinary AI `write`/`edit`/shell tools retain their existing permissions and approval policy: this optional proposal workflow does **not** globally require review for every AI edit.

### MCP connections

Under **Settings → Connections · MCP servers**, configure explicitly trusted servers as JSON:

```json
{
  "docs": {
    "url": "https://example.com/mcp",
    "enabled": false,
    "description": "Search product documentation",
    "headers": { "Authorization": "Bearer ${DOCS_TOKEN}" }
  },
  "local-tools": {
    "command": "node",
    "args": ["/absolute/path/to/installed-mcp-server.mjs"],
    "enabled": false
  }
}
```

Replace the example address/path with a real trusted server and explicitly set `enabled: true`, then confirm Save. Both streamable HTTP and stdio use Pi's native MCP extension. The AI discovers tools through native `tool_search`, plus native resource tools. **Every MCP tool/resource call requires one-shot approval**, regardless of server-provided read-only hints or the conversation's ordinary approval mode. MCP connections are loaded only in private conversations, not shared conversations. This is not credential isolation from trusted shared Pi shell/tools, which still run with the host account's permissions.

Configuration is kept privately in the application's data directory (`connections.json`), separate from CLI/project `mcp.json`; those files and arbitrary TUI extensions are not automatically loaded. Saving does not contact/install servers. Enabled connectors initialize on the next private prompt. Local stdio programs then run with the server account's permissions and may act at startup: review them first; this is not a sandbox. Use one executable and an args array, not shell setup commands. Arguments must not contain credentials. HTTP requires HTTPS except loopback, without URL credentials/query/fragment; `headers`/`env` accept environment references, not literal secrets or `!commands`. Provision those variables in the backend service environment. No connector is enabled by default.

Configuration saves check revisions and preserve invalid/stale drafts. Changes close idle session connections; accepted running work is not interrupted, but further old-configuration calls (including ones waiting for approval) fail closed. Running sessions are cleaned up when settled and recreated on the next prompt. Stdio/HTTP connections are also closed on conversation deletion and backend shutdown. Tool-registration counts are **not** health checks; unavailable/auth-required servers may offer no tools. Inspect private backend/MCP logs if needed. Interactive OAuth sign-in, MCP Apps, provider-specific connector wizards and unrestricted HTML previews are not included. No real external account/provider is contacted by the automated connector tests.

## Optional server endpoint

Pi, projects and history can run on a dedicated server behind an authenticated HTTPS owner endpoint. This is an opt-in deployment, **not a relay/sync for laptop data** and not an Internet exposure of the LAN gateway. The installation token grants full owner access, not Reader/Writer permission.

```sh
# On the target server, in this repository (Docker Engine + Compose v2 required):
npm ci --include=dev
npm run endpoint:install -- --domain chat.example.com
# Follow the printed command to start the separate deployment explicitly.
```

Preparation creates private token/config files outside Git and never starts or restarts services. Caddy handles HTTPS; only 80/443 are published. The app/gateway remain loopback-only inside their container namespace. Data, projects and Pi credentials use persistent named volumes. In **Settings → Server endpoint**, enable/disable access and open the sign-in page. Disabling signs out endpoint browsers and closes streams without stopping accepted work; the setting persists across restarts. Normal local installations remain off/unconfigured.

See **[deploy/README.md](deploy/README.md)** for installation, DNS/firewall requirements, provider credentials, activation recovery, native reverse proxy configuration, updates, token rotation and backups. Never share the installation token with participants or expose private API/development ports. Docker/ACME setup must be checked on your actual server; automated tests exercise the gateway and browser flows without paid provider calls.

## Workspace agent rules

Copy [`AGENTS.md.example`](AGENTS.md.example) to **`AGENTS.md`** in a workspace to apply the standard Chat for Pi workflow. Merge with existing instructions instead of overwriting them. The public example is included in both release packages; private/local `AGENTS.md` files remain excluded. Instructions are discovered for that workspace, not automatically installed globally. Already-loaded agent sessions may need a fresh session to load changed files.

The rules require short, unit-test-sized task-bar steps, revision-safe plan updates, verified completion, and continued work on the approved task without unnecessary continuation questions. Enable **Settings → Show task plan bar** if you want its progress visible. For growing investigations, the agent suggests a bounded session split and prepares a handoff with the next prompt. It may send that prompt only through an available, authorized session/queue tool; **the current app has no agent tool for creating and auto-submitting a new conversation**. The file does not add that capability, bypass approvals, authorize paid testing, or start background sessions. Without such a tool, the agent must say the prompt was not sent and continue useful work in the current session while context permits.

## Settings and sounds

Open the Settings icon or press ⌘,. **Enable prompt queues** defaults to on and is saved server-side for this installation, across chats, browser tabs, and restarts. Turning it off blocks new enqueues and queue resumes in the backend, hides queue controls, and pauses existing pending prompts without deleting them or stopping the current response. While off, you can draft during a run but must wait for the response to finish before sending; idle prompts send directly even if older saved prompts remain paused. Turning queues back on does not automatically execute saved work: open each queue and select **Resume queue** explicitly. Policy changes are broadcast to other tabs with revision checks so older updates cannot override newer policy.

**Show task plan bar** defaults to off and is saved in this browser along with display/audio preferences. It changes visibility only and preserves the saved plan and any unsent step draft. Existing preferences without this field also default to hidden.

Enable Finish sound, choose EV arrival / EV success / Soft chime, adjust volume, or select a custom audio file up to 1 MB. These are original synthesized sounds, **not Tesla recordings**. Audio preferences and custom files stay in browser-local storage and are never uploaded. Finish sounds cover all app conversations in the current browser tab, not just the selected chat. Keep a tab open and click Preview sound if browser autoplay rules block audio; multiple open tabs may each play a notification. Private browsing or clearing browser storage removes these preferences.

## LAN Live Share

Each installation has a persistent UUID and signing key. Choose a display name on first startup (also required once after upgrading an existing installation); edit it under the small **Local network** ring at the top right. Names and UUIDs identify installations, not permission to access a session.

- **Chats · Shared** separates private conversations from dedicated shared projects. Create a shared session with a new directory or an existing **completely empty directory, including hidden entries**. The owner hosts the project and all uploaded/Pi-created files there; this does not replicate the whole project to each participant. Shared sessions stay marked shared even when sharing is off. Existing private project folders cannot be exposed through this creation flow.
- In the ring dialog, explicitly enable LAN sharing and select a private IPv4 network interface. This opens a **separate authenticated HTTPS gateway on TCP 45479**, not the private application API. LAN networking starts disabled after each server restart. OpenSSL must be available to create the local TLS certificate. Allow the port in your firewall only on trusted local networks; never forward it through a router or public proxy.
- Discovery uses signed UDP multicast advertisements on **239.255.67.89:45478**, TTL 1. Your display name and up to 20 enabled session titles are announced on that interface. Advertisements are informational, labeled unverified, and never grant access. Some Wi-Fi/VPN/firewall configurations block multicast: invitations still work when the HTTPS gateway is reachable. Only literal RFC1918 private IPv4 addresses are accepted for ordinary network interfaces; IPv6/public-internet sharing is not supported.
- The **Local network** popup groups connection controls, your installation/projects, discovered hosts and their project branches in a responsive topology tree. It shows devices with no shared projects, pending/approved requests and hosts needing an update without implying verified identities. Invitations and identity editing are secondary, expandable sections. The tree only represents announcing Pi installations, not a scan of all network devices; opening it never enables networking or grants access.
- **Request access directly from discovery:** click **Request access** beside an advertised session. The owner sees a quiet pending-request count on the network ring, opens it and **accepts as Reader/Writer or rejects**. Reader is the default. Names are unverified: check the requester's installation UUID through a trusted channel before approving, especially writers. Discovery now signs the HTTPS endpoint and certificate with the installation key; requests/status polling use pinned TLS and signed, replay-checked installation proofs. The small unauthenticated request surface cannot read chats/files or manage roles. Both installations need the updated backend; older advertisements remain invitation-only.
- Under **Shared → Manage shared session → Participants**, **Revoked** blocks a person but keeps their entry. Choosing Reader or Writer again lets their existing joined view automatically renew its credentials over pinned TLS and reconnect—no invitation or new owner approval. Only read-only snapshots recover/retry; prompts and file changes are never automatically replayed. The trash icon **removes the person** after confirmation, invalidating their credentials, old invitation links, typing presence and queued writer authorization. They disappear from the participant list and may explicitly request access again, requiring a new owner decision. Past messages/files stay and already accepted work is not stopped. Restoration never revives old queued authorization grants.
- Accepted installation identities are remembered in the owner's private sharing state. Existing joined sessions reconnect normally, and rediscovery/rejoining after a restart can renew credentials **without another owner decision** while sharing remains enabled. Renewing credentials preserves queued writer authorization. Sharing off or explicit access revocation invalidates that permission; turning only the global network gateway off does not. Rejected requests do not repeatedly create owner notifications. Pending owner requests persist across restart; if the requester's backend restarts before joining, send the request again to recover its pending/approved status. Requests are bounded to 25 pending and 100 retained records per project. Known owner keys cannot silently change; discovery remains informational, not identity verification.
- Alternatively, enable sharing for the project under its access icon, then copy a **reader** or **writer** invitation. Send links through a trusted channel; possession grants the indicated role. Links contain the owner-signed TLS pin and a secret in the URL fragment, not an HTTP query. Open a link in the recipient's local Chat for Pi or paste it into its ring dialog. Links target the default local UI port 3001; with custom UI ports, paste instead. Installation signatures and pinned TLS authenticate subsequent requests; a previously joined owner cannot silently change its installation key.
- A small **“Name is typing…”** line above the input shows other owners/writers composing a message. Readers can see it too, but do not broadcast typing. Only ephemeral status is sent, never draft text; it clears on inactivity, blur, sending or leaving and expires after six seconds if a connection disappears. The existing polling cadence can add a short delay.
- **Readers** can follow the conversation and browse/download shared files. **Writers** can additionally upload/create/edit/delete files and send attributed prompts. Prompts run immediately when idle or join the same sequential queue while busy. When queues are disabled, busy submissions are rejected without clearing the draft. Owner-only settings, approvals, private chats and arbitrary filesystem endpoints are never exposed through the gateway. Existing execution-approval protection remains effective.
- Only the **owner** can change roles, remove members, issue invitations or turn sharing off. Issuing a new invitation replaces the older link of that role. Role changes invalidate outstanding invitation links and stale queued writer authorizations. Sharing off invalidates all links/member credentials, but retains the shared session, files and history. It does not stop an already accepted response or recall downloaded data. Previously removed participants need the owner's explicit role restoration and a new invitation. Disabling the global LAN gateway merely pauses network access; it does not revoke invitations.
- Expand **Files** in the left sidebar for the selected shared project. Transfers are limited to **8 MiB per file**, edits/deletes use content-hash conflict detection, and paths reject traversal and symbolic links. Remote conversation snapshots currently show the latest **100 messages**, up to **20,000 characters per message**, with an explicit limitation notice; complete history/export remains with the owner. Remote Markdown images do not automatically load external resources. Live conversation/file updates are polled every 2–3 seconds. A project supports up to 50 participant records, including revoked identities.

**Trust writers as local code authors.** Shared-file API confinement is not a sandbox for Pi: writer prompts can cause agent tools to access other files or run commands with the owner's machine permissions. Creation requires explicit acknowledgement. The project folder must never contain credentials or data you do not intend all readers to access. Normal localhost APIs stay loopback-only with their existing host/origin checks. Do not expose either listener to the internet.

Identity (`identity.json`), sharing state (`shared.json`) and TLS keys live in the application's private data directory, not the shared project. Back them up with the rest of the app data, keep them private and do not copy an installation identity to a second concurrently running installation. Certificate expiry or a changed LAN address may require fresh invitations.

## Data and safety

App-managed chat metadata, Pi JSONL sessions, activity, prompt queues, and installation-wide queue policy (`settings.json`) are saved in **`.data/`**, which is ignored by Git. They survive browser reloads and server restarts. To back up conversations, stop the app and copy `.data/`.

Deleting a chat removes its app-managed session history, not the files the agent created or changed in its workspace. Files are not automatically reverted when you delete a conversation or stop a response.

**This is a trusted, single-user local application, not a sandbox.** Pi can run shell commands and edit files with your user permissions, including outside the working directory. Existing approval-enabled conversations retain the protection described above; the interface no longer exposes a mode switch. Approval mode is disabled by default and does not provide filesystem or process isolation. Review changes and do not expose the private app server through a tunnel, public reverse proxy, or network interface. Use only the separate, opt-in LAN gateway for shared sessions. Loopback binding, host/origin validation, JSON-only mutations, and no cross-origin API access help protect the local service; they are not multi-user authentication.

Keep only one backend process per data directory. Transcripts and tool output can contain sensitive information. This version does not support inline message attachments, interactive session-tree navigation, or hosted CI integrations. Remote participants are supported only in dedicated LAN shared sessions, never private chats. Test commands and package scripts are executable code: run them only in trusted workspaces.

## Checks

```sh
npm run check     # formatting and strict TypeScript / unused-code checks
npm run format    # apply the project's formatting rules
npm test          # metadata, API, SSE, and transcript regression tests
npm run build     # typecheck and production frontend build
npx playwright install chromium
npm run test:e2e  # isolated desktop/mobile browser tests (ports 5174/13002)
```

Formatting is defined in `.prettierrc.json` and enforced by the release workflow. Keep UI components focused on presentation and put reusable process/release logic in the corresponding script modules. Browser checks run with two workers to keep resource usage predictable.

To use an existing Chrome installation instead of Playwright's Chromium on macOS:

```sh
CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run test:e2e
```

An opt-in real-provider test sends a short prompt and reopens the conversation. It may incur API costs:

```sh
PI_CHAT_LIVE=1 npm run test:e2e
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CHAT_DATA_DIR` | `.data` | Backend storage directory |
| `CHAT_WORKSPACE` | `..` | Initial working directory for new conversations |
| `PORT` | `3001` | Backend/production HTTP port |
| `CHROME_PATH` | unset | Optional browser executable for tests |
| `CHAT_UPDATE_CHECK` | enabled | Set `0` to disable public release checks |
| `CHAT_USAGE_CHECK` | enabled on explicit request | Set `0` to disable subscription-usage metadata checks |

Paths are resolved relative to the directory where the server starts. `CHAT_API_PORT` selects Vite's proxy target (default 3001), and `CHAT_WEB_PORT` selects its web port and the API's allowed development origin (default 5173). Browser tests use ports 5174/13002 and `.data/e2e/`, separately from your running app. The managed service uses fixed port 3001, this checkout's `.data/`, and this checkout's parent workspace.

## Versions and changelog

Versions started at **1.0.0**. The current version comes from `package.json` and is included in the frontend build, displayed at the bottom-left of the sidebar and in Settings. The UI therefore shows the newly built version after a browser refresh without requiring a backend restart just to update the label.

**Every shipped change gets a version bump and a matching [CHANGELOG.md](CHANGELOG.md) entry.** Use patch bumps by default, and choose minor/major bumps intentionally for feature/breaking releases. Add release notes under Unreleased before preparing each version:

```sh
npm run release -- patch   # Increment the current patch version
npm run format             # Normalize the updated JSON and source files
# Or: minor, major, or an explicit higher stable version such as 1.1.0
```

This updates package.json, package-lock.json, and the changelog together. It does not commit, tag, or push anything automatically. Review and commit the release as a small packet on `dev`.

## Layout

- `src/App.tsx` — application state, live events, and conversation orchestration
- `src/MessageView.tsx`, `Welcome.tsx`, `WorkspaceDialog.tsx`, `SessionList.tsx` — focused conversation UI components
- `src/styles.css` — responsive interface
- `server/index.ts` — local API, validation, SSE, production static hosting
- `server/agent.ts` — Pi lifecycle, session restoration, transcript projection
- `server/store.ts` — atomic chat metadata writes
- `server/git.ts`, `pipelines.ts`, `activity.ts` — read-only diffs, local tests, and event history
- `server/pi-sessions.ts`, `queue.ts` — Pi session discovery/import and durable prompt queues
- `src/Inspector.tsx`, `Instructions.tsx` — workspace panels and instruction viewer
- `src/Preferences.tsx`, `SessionStatus.tsx`, `ThinkingPanel.tsx` — sounds, context, queues, and progress
- `extensions/chat-server.ts`, `scripts/service.ts` — terminal command and macOS service lifecycle
- `scripts/process.ts` — bounded, shell-free process execution
- `scripts/release-info.ts` — shared repository, version validation, artifact names, and install commands
- `scripts/updates.ts` — bounded GitHub metadata fetching, validation, caching, and rate limits
- `scripts/package.ts`, `verify-package.ts` — release archives and clean-install verification
- `scripts/release.ts`, `CHANGELOG.md` — version/release preparation and release notes
- `server/*.test.ts`, `scripts/*.test.ts`, `extensions/*.test.ts`, `tests/` — unit/API and browser checks

Work is recorded as small commits. The initial implementation commits are on `main`; the current working branch is `dev`. The repository currently has an `origin` remote at `https://github.com/Sebastian-Vetter/Chat-for-Pi.git`. The version-tagged GitHub Actions workflow publishes release downloads; no hosted web-app deployment is configured.
