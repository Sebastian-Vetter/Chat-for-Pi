# Changelog

All notable changes to Chat for Pi are recorded here. Versions follow [Semantic Versioning](https://semver.org/). New work goes under **Unreleased** before the next release.

## [Unreleased]

## [1.13.1] - 2026-11-30

### Changed

- Place the sidebar Files manager directly below AGENTS.md and make it available for ordinary workspace conversations as well as shared projects. Prompt uploads are browsable in their existing `uploads/` folders; no files are moved or duplicated and draft/drop-only attachments remain unsaved until Send.
- Reuse the existing scoped file browser, text editor, PDF viewer, Word conversion and download controls for private workspaces. Add rooted private directory listing and confirmed hash-checked deletion serialized with SDK file mutations; retain create-only uploads, size/count bounds, traversal/symlink rejection and shared membership permissions.
- Refresh the matching file list immediately after successful tab-local upload/save/delete operations, while keeping bounded polling for external changes. Keep file storage in the conversation workspace independent of conversation-history deletion.

### Tests

- Verify desktop/mobile placement and prompt-upload browsing below AGENTS.md, exact uploaded contents, private file editing/deletion and immediate list refresh with polling clocks paused. Cover rooted listing, missing/stale delete hashes, queued mutation conflicts and unchanged shared Reader/Writer document workflows without provider calls.

## [1.13.0] - 2026-11-30

### Added

- Stage up to five files (8 MiB each) by dropping them on the composer or using the paperclip file picker, then send a regular prompt with their workspace-relative paths. Selection/drop alone does not upload, create a chat or call a provider. Expose removable chips and reviewable destination paths with keyboard access and bounded, scrollable touch layouts.
- Upload sequential, create-only copies to unique `uploads/` paths before submitting the prompt in existing/new private chats and owned/joined shared Writer chats. Reuse scoped membership/file APIs and ordinary prompt queues/approvals; Readers cannot upload or submit prompts. This is file-tool context, not a native provider attachment API; format support depends on Pi's tools.
- Retain per-conversation attachments in bounded browser-tab memory (10 conversations / 64 MiB total) with close/reload warnings. Preserve drafts and confirmed upload status after partial failures; manually resending does not repeat confirmed writes. Ambiguous uploads block retries until explicit inspection/removal/reattachment. Removing a chip does not delete a workspace copy, and accepted prompts clear only their own attachments while retaining newer typing.

### Changed

- Keep standalone destination-confirmed workspace uploads available under a separate upload-arrow button. Reject slash commands with attachments in regular chats; keep existing no-attachment commands unchanged.
- Remove image generation from the planned scope; no image-provider integration or generation calls are included.

### Tests

- Verify filename/path and size/count bounds, conversation isolation and draft migration, desktop/mobile drag/drop and file selection, exact uploaded bytes and prompt paths, first-prompt uploads in new chats, failed prompts without duplicate uploads, ambiguous-network fail-closed behavior, newer text retention and shared Writer/Reader/revocation handling without provider calls.

## [1.12.2] - 2026-11-30

### Changed

- Replace the five-icon hover toolbar in chat rows with one compact three-dot menu in a permanently reserved column. Keep row heights and title widths unchanged on hover/open, retain a quiet desktop appearance and provide always-visible 44 px touch/small-screen targets.
- Show labeled Pin/Unpin, Move to folder, Rename, Archive/Restore and separated Delete actions in a native top-layer popover, without clipping inside the scrollable sidebar. Keep the menu within viewport bounds and reposition on resize/scroll; preserve existing action handlers and confirmations.

### Accessibility and tests

- Support Enter/Space and arrow-key opening, Arrow/Home/End menu navigation, Escape focus return, Tab dismissal and native outside-click/single-popover behavior. Focus navigation does not scroll or shift chat rows; menu overflow scrolls locally. Respect existing Reduce Motion preferences without adding animations.
- Measure row/title geometry before hover, while open and after closing on desktop/mobile, with long titles and real touch input. Test keyboard controls, viewport bounds, rename/delete confirmation and existing pin/folder/archive/restore workflows.

## [1.12.1] - 2026-11-30

### Fixed

- Bind delayed usage-limit continuation to the original conversation history fingerprint and session-file identity. Recheck before consuming the timer and after asynchronous session loading; missing, changed or replaced history cancels continuation and leaves the queue paused. A failure without usable history starts recovery paused; older saved timers lacking a checkpoint fail closed instead of starting in an empty context.
- Pause recovery when a conversation is archived, including archived waits restored at startup and limits reached by already-running archived work. Retain the original due time, require an explicit enable after restoring the chat and reject queue resume while archived.

### Tests

- Verify archive/restore across restart, unchanged persisted SDK history, missing/changed in-memory or file-backed history, replaced session paths, legacy timers and history changes during asynchronous loading. Use generated local session fixtures, stub provider execution and simulated clocks. Recovery fingerprints and session paths remain private metadata, not transcript copies or shared snapshot fields.

## [1.12.0] - 2026-11-30

### Added

- Persistent five-hour automatic continuation after recognized provider rate/usage-limit failures, with an estimated countdown, due time, pause/enable and cancel controls above the composer. Show shared participants a read-only countdown; hosts manage recovery.
- Continue using the same conversation context/model rather than replaying the original prompt, ahead of later queued prompts. Ask Pi to inspect prior tool results/workspace state and avoid repeating completed actions. Preserve normal approvals, independent conversations and original shared Writer grant attribution.

### Safety

- Treat five hours as an estimate, not a confirmed allowance reset or exact execution checkpoint. Exclude context overflow, billing/auth and local queue/tool limit errors. Retry a new five-hour window only after another recognized provider limit.
- Persist minimal recovery metadata; consume it before invoking Pi to avoid crash-driven duplicate continuation. Do not recover the already-failed inflight prompt into the queue when a cooldown exists. Stop/cancel and manual replacement prompts supersede timers; disabling queues pauses recovery and re-enabling requires a separate explicit decision.
- Recheck shared Writer grants both when the timer expires and after asynchronous session loading; pending approvals block scheduled execution. Expose no grant credentials in snapshots. Preserve scheduled waits across graceful restart, without changing service lifecycle.

### Tests

- Verify detection/countdown bounds, five-hour timing, same-context continuation without original-prompt replay, queue ordering/independence, repeated limits, pause/cancel and queue-policy behavior, restart persistence/consume semantics, shared grant revocation and public metadata filtering. Cover desktop/mobile countdown/reload/controls and joined Reader visibility. Recovery tests use stub sessions and simulated clocks; actual provider reset timing remains unverified.

## [1.11.0] - 2026-11-30

### Added

- Compact paperclip upload control in regular chat composers. Explicitly select one file up to 8 MiB, review its workspace-relative destination and confirm creation; preserve prompt drafts and offer existing text/image/PDF previews and Word import afterward. Starting from a new conversation creates an empty chat in the selected workspace without a provider request.
- Upload arbitrary binary/empty files through a separate create-only operation, preserving existing text-write validation. Temporary preview shortcuts are not persisted tool artifacts; files remain in the workspace. Existing scoped Shared Files uploads are unchanged.

### Security

- Require canonical bounded base64 and null create-only hashes, with existing canonical-root/symlink checks and Pi per-file mutation queue serialization. Reject overwrites and do not replay uploads automatically. No prompt submission, provider upload, automatic execution or file-card publication. Keep the 12 MiB JSON/proxy allowance scoped to file routes and retain host/origin, authentication and CSP protections.

### Tests

- Verify arbitrary-byte/empty/max-size uploads, invalid data and paths, symlink/overwrite rejection and concurrent SDK file creation. Cover desktop/mobile destination confirmation, unchanged existing files/drafts, DOCX preview conversion, oversized client rejection, empty uploads/new chats without provider prompts and multi-megabyte authenticated-endpoint uploads. No live-provider calls.

## [1.10.1] - 2026-11-30

### Added

- Reuse the local PDF viewer and explicit Word-to-Markdown import under Shared → Files, with the same page/text controls, bounded workers and scoped Reader/Writer permissions as file cards. Refresh the file listing when a converted Markdown copy is saved.

### Fixed

- Keep shared PDF/Word-family files out of the plain-text editor, including invalid PDFs, legacy Word files and macro/template formats. Preserve original-file downloads/deletion independently from imported Markdown copy saves, and block deletion while imported edits are dirty. Role revocation retains loaded text while removing save/delete controls.

### Tests

- Cover Reader and Writer document workflows at desktop/mobile sizes, PDF page navigation/text, explicit Word conversion, no automatic writes, new-copy save targets, unchanged original downloads, dirty-delete protection, role revocation and unsupported-file fallbacks. No provider calls or physical LAN tests.

## [1.10.0] - 2026-11-30

### Added

- Explicit local DOCX file-card import into reviewable Markdown, with body headings, direct emphasis, basic lists/tables and placeholders for unsupported media. Reuse the text editor, volatile drafts, exports and explicit Save as flow to create an independent file; preserve original Word downloads and card hashes. Show the saved Markdown copy path.
- Allow Readers to convert/view/download received Word content without gaining write access. Keep legacy `.doc`, macro-enabled documents and templates outside the import workflow. Image generation remains planned.

### Security

- Parse archives/XML only in a disposable, timed worker, without uploads, provider calls, relationship/media fetches, native Word execution or main-thread fallback. Preflight bounded ZIP directories/selected expanded sizes, verify local metadata/checksums and reject unsafe/duplicate names, encryption, known active/embedded parts, DTD/entity declarations and XML processing instructions.
- Bound source/part/total XML sizes, element count/depth, paragraphs, table cells/columns and Markdown output. Initial saves require a new path and existing server-side permissions/hash checks; cancellation and errors leave originals untouched. Preserve endpoint CSP. Content conversion is not an OS sandbox, signature verification or layout-perfect Word round-tripping.

### Tests

- Verify stored/deflated and strict-namespace OOXML, generated Word export reimport, formatting, literal HTML/media handling, ignored external relationships, unchanged input, malformed/forged archives and XML/complexity limits. Cover explicit desktop/mobile conversion, existing-destination rejection, new-file review/save/reopen, unchanged original downloads, unsupported/legacy files, Reader access, worker close/timeout/recovery and authenticated endpoint CSP compatibility. General real-world DOCX fidelity and desktop Word/LibreOffice appearance remain manually unverified.

## [1.9.0] - 2026-11-30

### Added

- Read-only PDF file-card previews with local canvas rendering, page navigation and a selectable, bounded text alternative. Preserve original downloads and existing scoped/hash-checked reads; Readers can view without receiving edit permission. Word import and image generation remain planned.
- Lazy-load a locally bundled PDF.js renderer and dedicated worker with bundled standard fonts, character maps and licenses. No document uploads, provider calls, workspace writes, native PDF embeds or endpoint CSP relaxation.

### Security

- Do not activate PDF scripts, link actions, forms, XFA or attachments. Allow auxiliary fetches only for exact bundled same-origin fonts/maps, without redirects or Wasm. Limit source files to 8 MiB / 500 pages, canvas area/side, image pixels and streamed text; cancel streams/rendering and terminate workers on close or timeout. Keep invalid PDF extensions out of the text editor. These guards are not an OS sandbox or a hard parser memory guarantee.

### Tests

- Verify signature/dimension/text bounds and text-stream cancellation, desktop/mobile page rendering and navigation, unchanged downloads/source files, inactive script/link fixtures, stale hashes, malformed/over-limit fallbacks, reopen cleanup, Reader access, stalled-worker timeout/recovery and authenticated endpoint CSP compatibility. General real-world PDF fidelity and assistive-technology behavior remain manually unverified.

## [1.8.0] - 2026-11-30

### Added

- Explicit Print / Save as PDF alongside Word export for current Markdown/text, including unsaved drafts and Reader-accessible received documents. Capture text at click time without workspace writes, uploads, draft replacement or changes to saved/card state. Use the browser/OS print dialog; do not claim that a PDF was saved.
- Local print formatting for headings, tables and wrapped code, with a lazy-loaded renderer and bounded temporary-frame lifecycle. Retain the existing Word export behavior in a shared compact export row.

### Security

- Use the safe Markdown renderer or escaped plain text in a script-disabled sandbox, with a no-resource child CSP and no remote images/fonts. Preserve endpoint CSP, host/origin checks and existing permissions. Bound text/Markdown complexity, reject concurrent retained previews and clean up after print events, initialization errors/cancellation and a retention fallback.

### Tests

- Verify safe print markup, literal text, escaped titles, size/complexity limits, desktop/mobile click-time snapshots, retained typing, error recovery/frame cleanup, Reader access and production endpoint CSP compatibility. Browser tests intercept native print requests; actual OS dialogs, PDF saves, pagination and printers remain manually unverified. Word import, PDF viewing and image generation are still planned.

## [1.7.0] - 2026-11-30

### Added

- Explicit local Word (.docx) export from the current Markdown/text editor, including unsaved drafts and Reader-accessible received documents. Capture text at click time, keep subsequent typing intact and leave workspace files, card hashes and draft save state unchanged. Lazy-load conversion code on demand.
- Convert common Markdown headings, emphasis, code, lists, quotes and GFM tables into declarative OOXML; preserve plain text literally. Use image placeholders, omit raw HTML, keep links as plain text, and sanitize download filenames. Word import and layout-perfect round-tripping remain outside this release.

### Security

- Generate downloads in the browser without document uploads, automatic file writes, macro/object parts, embedded remote images or external relationships. Enforce UTF-8/XML validity, source/output size, AST depth/node, paragraph/run and table bounds; retain drafts on conversion failure. Keep the authenticated endpoint CSP unchanged.

### Tests

- Inspect generated ZIP/OOXML for formatting, literal text, safe content, numbering, metadata, absence of active/external parts and input/complexity limits. Cover desktop/mobile click-time snapshots, typing during module loading, errors without draft loss, shared Reader export, no writes/remote fetches and production downloads through the authenticated endpoint CSP. No live providers or desktop Word application tests.

## [1.6.0] - 2026-11-30

### Added

- Native `propose_document_edit` tool creates persistent, version-bound Markdown/text edit proposals without writing files. `show_file` now returns its SHA-256 to Pi for proposal creation. Preserve BOM/CRLF, reject unchanged/stale proposals, and bound combined captured/replacement text to 20,000 characters.
- Compact desktop/mobile review dialogs show complete before/after text with a bounded changed-block highlight. Apply only on an explicit human action; reread/compare the captured source before the existing hash-checked queued save. Keep files unchanged on dismissal and retain open editor drafts.

### Security

- Require fresh owner approval before publishing captured source in shared proposals. Readers remain review-only; permission changes during checks and queued writes fail closed. Validate artifact/tool-kind associations and exclude failed tool results from proposal rendering. Ordinary AI file/shell approval policy is unchanged; proposal review is optional, not a sandbox or a universal write gate.

### Tests

- Cover provider-free proposal persistence, version checks, unchanged/invalid/binary/escaping input, BOM/CRLF, shared approval/rejection/cancellation and source changes while awaiting approval. Add desktop/mobile tests for review-only dismissal, explicit single apply, stale versions, write-time races and role revocation during an in-flight source check.

## [1.5.0] - 2026-11-30

### Added

- Quiet Markdown/UTF-8 text editing in chat artifact popups and shared Files, with Write/Preview, compact formatting, undo/redo, keyboard shortcuts, explicit hash-checked saves and save-as for content cards. Preserve CRLF line endings and UTF-8 BOMs; keep editing limited to 200 KB without executing HTML or loading external Markdown images.
- Bounded browser-tab-only draft recovery, reload/close warnings, draft downloads and side-by-side comparison when a file changes externally. Never automatically replace unsaved text, including typing during an in-flight save or reload. Word/PDF conversion, AI edit proposals and image generation remain planned.

### Security

- Serialize document saves with the native Pi per-file mutation queue, retain canonical-root/symlink and stale-hash checks, and recheck remote writer grants after waiting. Readers remain read-only; role changes preserve local drafts without granting write access. Private document writes require bounded canonical base64 UTF-8 and an explicit current hash (or null for a new file).

### Tests

- Cover text validation, path confinement, stale writes behind SDK mutations, queued writer revocation, bounded drafts and Markdown formatting. Add desktop/mobile browser coverage for editing, save-as, recovery, conflict comparison, downloads, Reader/Writer changes and typing during delayed save/reload responses. Retain safe preview fallback for content containing NUL bytes.

## [1.4.0] - 2026-11-30

### Added

- AI `show_content` and `show_file` tools create persistent, compact chat artifacts with explicit popup previews. Render formatted Markdown/tables, plain code, workspace text and raster images; other files remain download-only. Reuse scoped file reads and hash checks across private and shared conversations, without automatically opening dialogs or loading external Markdown images.
- A quiet, expandable Settings Connections section configures owner-managed native Pi MCP servers over stdio or streamable HTTP, with deferred tool discovery and resource tools. Configuration is private, revision-checked, disabled by default and separate from CLI/project configuration. Document environment-based credentials, deployment requirements and the boundaries of the initial feature.

### Security

- MCP tool/resource calls always require one-shot approval, including tools claiming read-only hints. Shared conversations cannot use owner connectors. Configuration changes invalidate pending/future old-configuration calls, close idle connections and clean up running-session connections after settlement without replaying side effects. Close native extension resources on conversation deletion and shutdown.
- Validate persisted display metadata, workspace-relative file paths, bounded content, hashes and raster-image signatures; never execute file HTML/SVG or raw Markdown HTML. File publication to shared readers requires owner approval. Permit local blob image previews in the authenticated endpoint CSP while retaining existing script/Host/Origin restrictions.

### Tests

- Cover artifact persistence, malformed/escaping paths, shared disclosure approval, private connector settings, credential/config rejection and native MCP discovery/calls/resources/revocation/cleanup with a provider-free protocol fixture. Add desktop/mobile browser tests for preview safety, images, downloads, stale files and confirmed connection settings. Rich Word/PDF editing, AI image generation, interactive MCP OAuth and MCP Apps remain outside this release.

## [1.3.0] - 2026-11-29

### Added

- Optional owner-only server endpoint: host Pi, project files and conversations on a dedicated server and load them through an authenticated web application. Settings shows installation status, explicit confirmed enable/disable, sign-in and remote sign-out. The existing local API and LAN sharing remain separate and loopback/private-network restricted.
- `npm run endpoint:install -- --domain chat.example.com` prepares private configuration and a random installation token outside Git without starting/restarting anything. Ship Docker/Compose/Caddy deployment files, persistent data/project/credential volumes, an unprivileged read-only application image, and native reverse-proxy/backup/rotation instructions. This is server hosting, not laptop replication or a LAN relay.

### Security

- Require HTTPS except loopback tests, exact public Host/Origin, owner token sign-in, constant-time token checks, Secure/HttpOnly/SameSite cookie sessions, expiry and streaming sign-out. Fixed loopback proxy authority preserves original API checks and strips client credentials/forwarded headers. Bound request bodies, connections, sessions and per-client failed sign-ins; add CSP/frame/MIME/referrer protections and reject upgrades/CONNECT.
- Disabling persists across restarts and invalidates sessions/streams without stopping accepted model work. Installation tokens grant full owner/tool access, never participant roles; documentation explicitly requires a trusted dedicated server/account and keeps private local files out of the Docker build context.

### Tests

- Add real HTTP authentication/CSRF/header-isolation/expiry/stream/disable tests, private installer/token preservation coverage, and desktop/mobile production-frontend sign-in/server-data/sign-out plus confirmed activation/error tests. E2E now builds production assets first so the hardened gateway is tested against the shipped frontend, not development inline scripts. No real-provider calls; target-server Docker/DNS/ACME deployment remains an operator verification step.

## [1.2.9] - 2026-11-29

### Changed

- Redesign the Local network popup with a quiet topology tree: this device, owned projects, discovered hosts and their shared-project branches. Separate LAN connection controls from access decisions; show pending/approved states, empty hosts, paused networking and host-update requirements clearly. Invitations and identity editing move into expandable secondary sections while invitation deep links still open their form directly.
- Add responsive tree connectors, restrained status badges, bounded long names and mobile controls with native keyboard-accessible lists/buttons. Discovery stays explicitly unverified and opt-in, not a network scan or an authenticated-connection map.

### Fixed

- Display the actual active LAN interface instead of defaulting to the first interface. Avoid showing a missing-interface warning before network state loads, and clear recovered network-loading errors without hiding operation errors.

### Tests

- Desktop/mobile topology coverage verifies device/project grouping, empty hosts, update-required and pending/approved states, actual interface selection, offline/no-interface controls, explicit enable only, keyboard invitation expansion, deep-link behavior, short viewports and horizontal bounds. Existing access-request and owner-decision regressions remain covered.

## [1.2.8] - 2026-11-29

### Added

- Ship an opt-in `AGENTS.md.example` workspace template: short, unit-test-sized task-bar steps, revision-safe updates, autonomous completion of approved work, bounded investigation, verified outcomes and concise handoffs. Document that automatic new-session creation/submission needs an available authorized tool and is not enabled by instructions alone.
- Include the public example in standalone/extension packages and managed installations while keeping private local `AGENTS.md` excluded. Tests verify opt-in instruction discovery, installation of the example and exclusion of local rules.

## [1.2.7] - 2026-11-27

### Fixed

- Restore access after changing a revoked participant back to Reader or Writer. Joined views renew invalid credentials using signed installation status proofs and pinned TLS, without an invitation or another owner decision. Concurrent snapshot recovery is coalesced; only read-only snapshots retry, never prompts, file mutations or typing. Revoked/deleted participants and sharing-off sessions remain denied without automatically creating access requests.

### Added

- Owners can remove people from the participant list with a confirmed trash action. Removal deletes their membership/pending request, revokes old credentials and invitation links, clears typing presence, and invalidates queued writer grants. People may explicitly request access again; past messages and files remain, and already accepted work is not stopped.

### Tests

- Added pinned-TLS regressions for revoke/restore to Writer and Reader, concurrent recovery, no automatic prompt retry, stale queue grants, persisted deletion, old-token/link rejection and explicit re-request/readmission. Desktop/mobile tests cover role restoration, cancelled/confirmed removal and the updated participant layout.

## [1.2.6] - 2026-11-26

### Fixed

- Remember sidebar open/closed, the Chats/Shared sidebar tab, and the last selected local or joined shared conversation across reloads and browser restarts. Preserve existing browser settings and installation-wide queue policy; migrate older saved owned-shared selections without overriding an explicitly chosen tab.
- Validate saved navigation, tolerate damaged/unavailable browser storage, and safely clear deleted or removed selections. Wait for joined-session membership before restoring remote content, keep navigation usable during reconnection, and never overwrite a user's new selection with a late restore response.

### Tests

- Added desktop/mobile reload regressions for sidebar states, local/joined conversation selection, independent sidebar tabs, sound/plan/queue settings, removed conversations, delayed/cancelled shared restoration and legacy owned-shared migration. Unit coverage verifies storage validation, blocked/quota-limited storage and preservation of existing settings.

## [1.2.5] - 2026-11-26

### Added

- LAN discovery entries now offer Request access without an invitation. Owners receive a quiet network-ring badge and can accept as reader/writer or reject each request. Requesters see pending/declined/approved status and can open an approved shared session.
- Accepted installation identities persist across restarts and can renew connection credentials without repeated owner approval while sharing stays enabled. Credential renewal preserves queued writer authorization; sharing off and explicit revocation still invalidate access. Pending owner requests persist, repeated requests are idempotent, and rejected requests do not create repeated notifications.

### Security

- Discovery signs the advertised HTTPS endpoint/certificate, binds it to the sender's private LAN address, and remains explicitly unverified for human identity. A separate bounded access-request endpoint accepts only signed request/status operations, never conversation/file operations or owner decisions. Approvals bind to the requester's installation key; existing owner-key pinning, replay protection, private API isolation and request limits remain enforced.

### Tests

- Added real pinned-TLS discovery/request/approval/reconnect tests, persisted grants, stale decision/replay/tampering rejection, reader permissions, denied/off/revoked access, request limits and known-owner key mismatch coverage. Desktop/mobile tests exercise invitation-free requests, status polling, owner role selection/rejection, the unobtrusive badge and opening an approved conversation without provider calls.

## [1.2.4] - 2026-11-26

### Added

- Shared chats show a quiet, accessible “Name is typing…” indicator directly above the input. Owners and writers announce typing; readers can observe it. Multiple participants are summarized and your own name is hidden.
- Typing metadata contains no draft text and is never persisted or sent to a model. Per-tab leases renew while typing, stop on idle/blur/send/navigation, expire after six seconds on disconnect, and are cleared on role changes or sharing off. Backend permissions prevent reader announcements and names come from authenticated installation identities.

### Tests

- Added lease-expiry, renewal, multiple-tab isolation, validation, revocation, reader-denial and real TLS presence tests. Desktop/mobile owner/writer/reader regressions verify positioning, names, self-filtering, idle/blur cleanup, draft preservation and metadata-only requests.

## [1.2.3] - 2026-11-26

### Fixed

- Shared participant conversations now reuse the private chat's padded, centered transcript and bounded composer instead of rendering messages directly against the panel edge. Reader notices, owner metadata and connection errors also keep consistent gutters.
- Unified the writer composer with the normal chat styling and icon send control, with bounded auto-growing drafts. Integrated the mobile sidebar button into the shared header, kept roles visible on narrow screens, and contained long titles, owner names and code blocks without horizontal page overflow.

### Tests

- Added reader/writer desktop/mobile layout regressions with long titles, owner names, code lines, multiline drafts, short viewports and offline errors. Verified message/footer gutters, maximum widths, header alignment, transcript/composer separation and screenshots without provider calls.

## [1.2.2] - 2026-11-26

### Changed

- Moved the icon-only conversation export controls from the top toolbar to the bottom-right edge of the conversation, after the composer. The compact footer stays clear of message input and respects safe-area insets; selected-response export remains alongside whole-chat export.

### Tests

- Desktop/mobile layout coverage verifies export controls remain at the bottom-right edge without overlapping the composer at normal and short viewport heights. Existing Markdown download and keyboard tests continue to cover full and selected exports.

## [1.2.1] - 2026-11-26

### Fixed

- Prevent duplicate task-plan and prompt-queue bars after switching between shared and private conversations. WorkDock and the approval panel now use distinct React sibling keys, so old work controls are removed reliably on conversation changes.

### Tests

- Added desktop/mobile regressions that repeatedly switch between shared and private sessions, verify exactly one work bar/details panel with the selected conversation's plan and queue, and reject duplicate-key console warnings. Queues remain paused throughout; no provider calls.

## [1.2.0] - 2026-11-26

### Added

- Opt-in LAN Live Share with persistent installation UUID/signing keys and required, editable display names. Dedicated shared sessions use a new or verified-empty owner-hosted project folder and remain permanently distinguishable from private chats.
- Separate, role-scoped HTTPS gateway with owner-signed certificate-pinned invitations, signed installation requests, replay protection, revocation and bounded requests; private APIs remain loopback-only. Quiet network-ring discovery, Chats/Shared sidebar tabs, owner access controls and reader/writer views.
- Shared sidebar files with read/download, writer upload/create/edit/delete, 8 MiB limits, content-hash conflict checks and traversal/symlink rejection. Explicit writer-trust consent documents that agent tools are not sandboxed.
- Attributed writer prompts obey existing sequential queues and installation-wide queue policy. Queued writer authorization is rechecked, including permission-generation changes, before execution. Sharing off revokes invitations and remote credentials without stopping already accepted work.

### Security and limitations

- Discovery broadcasts names/session titles only after explicit LAN enablement and never authenticates access. Owner management, private chats, approval decisions and general filesystem APIs are not exposed remotely. Remote Markdown images do not automatically fetch external resources.
- Initial LAN support uses private IPv4 and OpenSSL-generated TLS certificates; networking stays off after restart. Remote snapshots are explicitly bounded to the latest 100 messages and 20,000 characters per message, with full history retained by the owner. Live updates use polling; no automatic project replication or internet sharing.

### Tests

- Added identity persistence, empty/hidden-folder checks, reader/writer enforcement, signature/replay rejection, queued-role revocation, sharing-off invalidation, confined file edits and real pinned-TLS gateway tests without providers. Desktop/mobile browser coverage exercises onboarding, permanent shared identity, project files, opt-in networking and revoked participant controls.

## [1.1.5] - 2026-11-26

### Added

- Settings now includes Enable prompt queues (on by default), enforced server-wide and persisted across restarts. Disabling blocks enqueue/resume/drain, pauses and preserves pending prompts, and lets the current response finish. Re-enabling requires an explicit per-chat resume before saved prompts run. Live policy updates synchronize browser tabs with revision checks.
- Added Show task plan bar in browser preferences, off by default including for existing preferences. Hiding the bar preserves saved steps, the agent's plan tool, and unsent step drafts; disabling both summaries hides the entire work row.

### Changed

- Removed the visible Search button; the command palette remains accessible through Command/Ctrl K. With queues disabled, the composer retains drafts during active runs and sends directly while idle instead of enqueuing behind saved prompts.

### Tests

- Added persisted-policy, active-run, enqueue/resume gating, API validation/origin, and desktop/mobile settings regressions. Browser tests verify defaults, visibility persistence, failed saves, draft protection, direct sends, and stale cross-tab policy events without provider calls.

## [1.1.4] - 2026-11-26

### Changed

- Removed the Commands / button below the composer for a quieter interface. The command reference remains accessible through `/help` and the searchable command palette; command behavior is unchanged.

### Tests

- Verified the removed button stays absent and that the command reference opens from the keyboard-driven palette and `/help`.

## [1.1.3] - 2026-11-26

### Changed

- Replaced competing task-plan and prompt-queue blocks with one quiet status row showing plan progress, queue count, and paused state. Details start closed and open only on request in a shared, scrollable overlay: one view at a time without shrinking the transcript or composer. Live updates never auto-open it.
- Switching views preserves unsent task-step drafts. Escape, the close icon, outside clicks, and moving focus elsewhere dismiss details; explicit dismissal restores summary-button focus. Plan editing, queue execution/controls, and existing approval gates remain unchanged.

### Tests

- Desktop/mobile regressions cover long plans and queues together, unchanged transcript bounds, bounded internal scrolling, draft preservation, live updates, keyboard/modal interactions, dismissal, reload defaults, and short mobile viewports. Existing reordering and approval tests exercise the new panel without provider calls.

## [1.1.2] - 2026-11-26

### Changed

- Simplified the conversation toolbar: removed Templates, Usage limits, and Require approvals controls, along with template/usage command-palette entries and dialogs. Template shortcuts are no longer expanded, and the interface makes no subscription-limit requests. Existing browser storage and conversation data are preserved.
- Chat and selected-response exports use small, subdued icons at the edge of the toolbar, without visible button text. Tooltips, accessible labels, keyboard activation, and touch-sized hit targets remain available.
- Existing approval-enabled conversations retain their backend protections and pending approval proposals; removing the switch does not silently authorize gated execution.

### Tests

- Updated desktop/mobile interface and palette regressions for removed controls and legacy templates, verified no usage checks, and retained real approval-gating and Markdown download coverage, including keyboard activation of icon-only exports.

## [1.1.1] - 2026-11-26

### Added

- Drag-and-drop grips and accessible up/down buttons reorder pending task-plan steps, including while Pi or configured tests are active. Running and completed steps keep their exact positions. Pending steps can also be added during active work; status changes/removal remain idle-only, and the plan does not start or enqueue prompts.
- Persisted plan revisions protect browser edits and model updates from overwriting newer changes. Stale operations fail with a review/retry message, live changes cancel an in-progress drag, and Pi must reread the current revision before replacing an existing plan. Reordering preserves unsent step text and keyboard focus.

### Tests

- Added plan operation, revision persistence, and stale-model-update tests plus API validation/origin checks. Desktop/mobile browser tests cover real pending work, native dragging, keyboard/button movement, fixed running/done positions, draft preservation, reloads, concurrent tabs, and mid-drag updates without provider calls.

## [1.1.0] - 2026-11-26

### Added

- A jump-to-latest button with a new-reply hint while reading older messages; clicking it resumes automatic following without interrupting manual scrolling.
- Persistent pinned conversations, custom folders, and browser-persisted grouping by recency, workspace project, or folder. Sidebar actions no longer cover conversation titles.
- Public pending/running/done task checklists, editable while idle and readable/updatable by Pi through an explicit `update_plan` tool. No private reasoning channels are used.
- Markdown downloads for complete visible conversations or selected assistant responses, with safely fenced tool output and no hidden-thinking export.
- Editable browser-local prompt templates, built-in review/debug/test shortcuts, and a searchable keyboard-accessible command palette for chats, projects, models, templates, and actions. Cmd/Ctrl K opens the palette; Cmd/Ctrl Shift N starts a new chat.
- Opt-in per-conversation execution approvals that gate the actual write/edit/bash/PowerShell implementations and configured-test process spawning. Full proposals require a one-shot, chat-scoped decision; cancellation, expiry, shutdown, audit failures, and replayed decisions fail closed. Denied agent actions pause the prompt queue. This remains trusted local execution, not a sandbox or rollback system.
- Explicit subscription-usage checks for OpenAI Codex/ChatGPT and Anthropic/Claude OAuth accounts: provider-reported 5-hour/weekly percentages and reset times, with honest unavailable/unsupported states. Checks use fixed endpoints, server-only credentials, bounded responses, deadlines, coalescing, a one-minute cache, and a `CHAT_USAGE_CHECK=0` opt-out. No inference prompts are sent.

### Tests

- Added approval tests covering real SDK overrides, writes/edits, denied shells, configured tests, cancellation, timeouts, audit failures, cross-chat decisions, replay protection, and persistent plans. Added quota metadata/parser/privacy tests and Markdown/template regression tests.
- Added desktop/mobile workflow, download, quota, command-palette, and jump-button coverage without live-provider calls. Browser tests disable real usage checks and use unique chat fixtures.

## [1.0.7] - 2026-11-26

### Fixed

- Conversations now open at the latest content and keep following streamed replies, activity-only runs, delayed image/font layout changes, and viewport resizing. Layout-generated scroll events no longer accidentally disable automatic following.
- Scrolling upward with the wheel, touch, keyboard, or scrollbar pauses automatic following so older messages remain readable. Returning to the bottom resumes following; opening another conversation or sending a message returns to the latest content.

### Tests

- Added desktop/mobile browser regression coverage for initial opening, reloads, conversation switching, streaming, delayed images, resizing, upward-scroll intent, and resuming automatic following. Tests use simulated conversation events without live-provider calls.

## [1.0.6] - 2026-11-25

### Changed

- Applied consistent, readable formatting across TypeScript, React, CSS, tests, and configuration. Added reusable formatter/typecheck commands, unused-code checks, and release-workflow quality checks.
- Split message rendering, welcome prompts, workspace selection, and session-list presentation out of the main app while preserving sidebar state and existing interactions. Removed repeated stop-request and derived-state logic.
- Consolidated release URLs, stable-version validation, artifact names, and Pi install commands into one shared module. Separated bounded process execution from macOS service management.
- Restructured update checking into bounded response reading, metadata validation, cache policy, and fetch/error handling; replaced untyped external metadata with explicit unknown-value validation.
- Replaced the distribution extension's long conditional dispatcher with focused command handlers, and split packaging into named preparation, archive, checksum, and release-note steps. Existing confirmations, data isolation, and opt-out behavior are preserved.

### Fixed

- Ordinary prompts such as `constructor` and `toString` no longer collide with inherited object properties in the web command dispatcher. Regression coverage intercepts submissions without making provider calls.

### Tests

- Added regression coverage for shared release metadata and shell-free process execution. Included formatter configuration in standalone application packages and documented the development quality workflow.

## [1.0.5] - 2026-11-25

### Added

- Installable Pi package manifest and a dependency-free distribution extension with confirmed `/chat-server install` and `/chat-server updates` commands. Managed application/data paths are independent of Pi's package cache; updates stage and build before switching, preserve sessions, and retain rollback code without automatically stopping services.
- Release packaging with Pi-package and standalone-app downloads, SHA-256 checksums, release notes, and an isolated clean-install verification command. A version-tagged GitHub Actions workflow tests and publishes GitHub Release assets; npm registry publication is not required.
- Automatic hourly public stable-release checks, an available-version banner, release notes/downloads and explicit update instructions under Settings → Updates & releases. Checks have timeouts, caching, rate limiting, offline/error states, and an opt-out; no prompts, workspace paths, or credentials are sent.
- Regression tests for update metadata validation, cache/rate limits, installer data preservation and failures, API safety, and desktop/mobile update notices. Tests disable real online release checks and live-provider calls remain opt-in. Browser workers are capped at two for reliable release verification, and archive fixtures use unique titles and wait for the rendered app.

## [1.0.4] - 2026-11-25

### Added

- Persistent session archive with sidebar browsing and restore controls, preserving conversation history, workspace files, and active runs.
- Hide/Show session list control with a browser-persisted preference, replacing the “Your conversations” heading.
- Archive API validation, persistence checks, and desktop/mobile archive/restore and list-visibility regression tests.

## [1.0.3] - 2026-11-25

### Documentation

- Added the repository's exact clone URL, explicit `dev` branch checkout, and fast-forward-only pull instructions, with dependency installation and restart guidance.

## [1.0.2] - 2026-11-25

### Added

- Opt-in `/subagent` research delegation using independent read-only Pi sessions, inherited model selection, bounded concurrency and runtime, parent cancellation, and persistent task/progress/result cards.
- Discoverable web command menu with subagent activation, compaction, model and thinking controls, and web shortcuts for settings, session import, workspace tools, new chats, and stop. Unsupported terminal commands are explicitly rejected; TUI-only integrations remain disabled.
- Offline regression coverage for delegation lifecycle, command activation, and browser command discovery. Browser tests now wait for API health before starting, avoiding frontend/API startup races.

## [1.0.1] - 2026-11-25

### Changed

- Established a version bump and changelog entry for every shipped change. UI labels and browser tests now use the package version directly, keeping refreshed frontend releases independent of a running backend’s cached version.
- Pinned the prompt queue below the chat header so it stays visible while the transcript scrolls. Hide/Show collapses it to a compact count/status bar, with the preference remembered in this browser and no change to queue execution.
- Moved Thinking & activity into the conversation transcript, including when a run has not produced its first message yet.
- Replaced the visible “Pi is working” status line with a left-to-right light flowing along the composer’s bottom border. Reduce Motion uses a static highlight; screen readers retain a working-status announcement.

### Fixed

- Finish sounds now default to enabled and play automatically after an AI response finishes. Explicitly disabled settings remain respected.
- Blocked browser audio now shows a notice with an Audio settings action instead of silently dropping the completion chime.

## [1.0.0] - 2026-11-25

### Added

- Local ChatGPT-style interface backed by the Pi SDK, with persistent conversations, streaming responses, Markdown, and tool output.
- Multiple independently running conversations with sidebar status indicators and per-conversation drafts.
- Existing Pi session browser with read-only previews and safe continuation into independent web sessions.
- Durable, sequential prompt queues with remove, pause, and resume controls. Stop pauses the queue; saved queues require confirmation after a server restart.
- Workspace tools: clickable Git change list, unified diff window, optional full-file context, and new-file previews.
- Configured local test discovery, explicit run/stop controls, streamed output, and persistent run results.
- Activity timeline for coding runs, assistant responses, tool calls, and local tests.
- Conversation-specific AGENTS.md sidebar with global/parent/workspace scopes and a read-only Markdown/source viewer.
- Estimated context-window meter, saved last-run context estimates, and Mac shortcut reference.
- Browser settings for finish sounds: original EV-inspired arrival/success tones, soft chime, volume, and optional custom audio.
- macOS Pi `/chat-server` command and user-level launchd service, independent of the terminal window.
- Accessible entrance animations and hover transitions, respecting Reduce Motion.
- Version display in the bottom-left sidebar, semantic release preparation command, and this changelog.
- Pi installation guide and [aptcode.de](https://aptcode.de) link.
- Unit/API and desktop/mobile browser regression tests, including an opt-in real-provider smoke test.

### Security and limitations

- Loopback-only server, host/origin validation, JSON-only mutations, read-only Git endpoints, and server-validated test task IDs.
- Web sessions use trusted local user permissions, not a sandbox. Terminal extensions are disabled in SDK sessions; the terminal command only manages the background service.
- Local pipelines are local test commands, not hosted GitHub Actions or GitLab CI jobs. Diffs describe all repository changes, not exclusively AI-authored edits.
- Finish sounds need an open browser tab and may require a user gesture. They are original synthesized sounds, not Tesla recordings.
