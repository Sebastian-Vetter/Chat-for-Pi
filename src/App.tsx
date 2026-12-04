import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  ChevronDown,
  Code2,
  Folder,
  LoaderCircle,
  Menu,
  PanelLeftClose,
  Plus,
  Settings,
  Sparkles,
  Square,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { api, type Chat, type Config, type Snapshot, type QueueSettings } from './api';
import MessageView from './MessageView';
import WorkspaceDialog from './WorkspaceDialog';
import Welcome from './Welcome';
import SessionList, { useSessionList } from './SessionList';
import { useConversationScroll } from './useConversationScroll';
import InstructionFiles from './Instructions';
import Inspector from './Inspector';
import SettingsDialog, { readPreferences, playFinishSound, unlockSound } from './Preferences';
import PiSessionBrowser from './PiSessions';
import { ContextMeter } from './SessionStatus';
import ThinkingPanel from './ThinkingPanel';
import Commands from './Commands';
import Subagents from './Subagents';
import Updates from './Updates';
import './commands.css';
import { version as appVersion } from '../package.json';
import CommandPalette, { type PaletteAction } from './CommandPalette';
import TaskPanel from './TaskPanel';
import WorkDock from './WorkDock';
import { TypingIndicator, useSharedTyping } from './SharedTyping';
import ConversationActions from './ConversationActions';
import FileUpload from './FileUpload';
import PromptAttachments, {
  AttachFilesButton,
  useFileDrop,
  usePromptFiles,
} from './PromptAttachments';
import {
  clearPromptFiles,
  movePromptFiles,
  promptWithFiles,
  uploadPromptFiles,
} from './prompt-files';
import LimitRecovery from './LimitRecovery';
import './productivity.css';
import {
  useShared,
  IdentitySetup,
  NetworkRing,
  SharedSidebar,
  RemoteSharedView,
  SharedFiles,
} from './Shared';
import './shared.css';

import { loadNavigation, saveNavigation } from './navigation';

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
export default function App() {
  const [config, setConfig] = useState<Config>();
  const [chats, setChats] = useState<Chat[]>([]);
  const [initialNavigation] = useState(() => loadNavigation(window.innerWidth > 760));
  const [active, setActive] = useState<string | null>(initialNavigation.active);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const sharing = useShared();
  const accessRequests = sharing.listing.owned.flatMap((share) =>
    (share.requests ?? []).map((request) => ({
      ...request,
      sessionId: share.id,
      sessionTitle: share.title,
    })),
  );
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'shared'>(initialNavigation.tab);
  const [remote, setRemote] = useState<string | null>(initialNavigation.remote);
  const restoringRemote = useRef(initialNavigation.remote);
  const [remoteRole, setRemoteRole] = useState<'reader' | 'writer'>();
  function refreshShared() {
    void sharing.refresh().catch((error) => setError(errorText(error)));
  }
  function selectRemote(id: string) {
    restoringRemote.current = null;
    setRemote(id || null);
    setRemoteRole(undefined);
    setSidebarTab('shared');
    if (window.innerWidth <= 760) setSidebar(false);
  }
  const [draft, setDraft] = useState('');
  const sessionList = useSessionList();
  const [model, setModel] = useState('');
  const [cwd, setCwd] = useState('');
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selectedResponses, setSelectedResponses] = useState<number[]>([]);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [piSessionsOpen, setPiSessionsOpen] = useState(false);
  const [preferences, setPreferences] = useState(readPreferences);
  const [queueSettings, setQueueSettings] = useState<QueueSettings>();
  const queuesEnabled = queueSettings?.queuesEnabled ?? true;
  function acceptQueueSettings(next: QueueSettings) {
    setQueueSettings((current) => (current && current.revision > next.revision ? current : next));
  }
  const [soundNotice, setSoundNotice] = useState('');
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const [runningChats, setRunningChats] = useState<Record<string, boolean>>({});
  const runningRef = useRef<Record<string, boolean>>({});
  const drafts = useRef<Record<string, string>>({});
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const [sidebar, setSidebar] = useState(initialNavigation.sidebarOpen);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const attachmentContext = active ?? 'new';
  const contextRef = useRef(attachmentContext);
  contextRef.current = attachmentContext;
  const attachments = usePromptFiles(attachmentContext);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(!!active);
  const fileDrop = useFileDrop(attachmentContext, sending || loading, setError);
  const responseIndex =
    snapshot?.messages.findLastIndex((message) => message.role === 'assistant') ?? -1;
  const responseVersion =
    responseIndex < 0 ? undefined : `${responseIndex}:${snapshot?.messages[responseIndex].text}`;
  const { viewportRef, contentRef, scrollToLatest, paused, hasNewReply } = useConversationScroll(
    remote ? null : active,
    responseVersion,
  );
  const textarea = useRef<HTMLTextAreaElement>(null);
  const submitting = useRef(false);
  const busy = !!snapshot?.busy || sending;
  useEffect(() => {
    saveNavigation({ active, remote, sidebarOpen: sidebar, tab: sidebarTab });
  }, [active, remote, sidebar, sidebarTab]);
  useEffect(() => {
    const id = restoringRemote.current;
    if (!id || !sharing.loaded) return;
    restoringRemote.current = null;
    if (remote === id && !sharing.listing.joined.some((share) => share.id === id)) {
      setRemote(null);
      setActive(null);
    }
  }, [sharing.loaded, sharing.listing.joined, remote]);
  const waitingForSharedRestore =
    !!remote &&
    restoringRemote.current === remote &&
    (!sharing.loaded || !sharing.listing.joined.some((share) => share.id === remote));
  async function refreshChats() {
    const list = await api<Chat[]>('/chats');
    setChats(list);
    return list;
  }
  useEffect(() => {
    let cancelled = false;
    Promise.all([api<Config>('/config'), api<Chat[]>('/chats'), api<QueueSettings>('/settings')])
      .then(([settings, list, queuePolicy]) => {
        if (cancelled) return;
        setConfig(settings);
        acceptQueueSettings(queuePolicy);
        setCwd(settings.defaultCwd);
        setChats(list);
        setActive((current) => (current && list.some((c) => c.id === current) ? current : null));
        if (
          !initialNavigation.hasSavedTab &&
          !initialNavigation.remote &&
          list.some((chat) => chat.id === initialNavigation.active && chat.shared)
        )
          setSidebarTab('shared');
      })
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    const source = new EventSource('/api/events');
    source.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.settings) acceptQueueSettings(data.settings);
      if (data.type === 'settings') return;
      if (data.type === 'initial') {
        const states: Record<string, boolean> = {};
        data.chats.forEach((chat: { id: string; busy: boolean }) => {
          states[chat.id] = chat.busy;
        });
        runningRef.current = states;
        setRunningChats(states);
        return;
      }
      const chat = data.chat as { id: string; busy: boolean; error?: string };
      const wasRunning = runningRef.current[chat.id];
      runningRef.current = { ...runningRef.current, [chat.id]: chat.busy };
      setRunningChats(runningRef.current);
      if (wasRunning && !chat.busy && !chat.error && preferencesRef.current.finishSound)
        void playFinishSound(preferencesRef.current).catch(() =>
          setSoundNotice(
            'Your response is finished, but the browser could not play the chime. Open audio settings and click Preview sound to allow playback.',
          ),
        );
    };
    window.addEventListener('pointerdown', unlockSound, { once: true });
    window.addEventListener('keydown', unlockSound, { once: true });
    return () => {
      source.close();
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || document.querySelector('dialog[open]')) return;
      if (event.key === ',') {
        event.preventDefault();
        setSettingsOpen(true);
      }
      if (event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        setInspectorOpen((value) => !value);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    setSnapshot(undefined);
    setSelectedResponses([]);
    setConnected(false);
    setLoading(!!active);
    if (!active) return;
    const source = new EventSource(`/api/chats/${active}/events`);
    source.onopen = () => setConnected(true);
    source.onmessage = (event) => {
      const next: Snapshot = JSON.parse(event.data);
      setSnapshot(next);
      setLoading(false);
      setChats((current) =>
        [next.chat, ...current.filter((c) => c.id !== next.chat.id)].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        ),
      );
    };
    source.onerror = () => {
      setConnected(false);
    };
    return () => source.close();
  }, [active]);
  useEffect(() => {
    if (textarea.current) {
      textarea.current.style.height = 'auto';
      textarea.current.style.height = `${Math.min(textarea.current.scrollHeight, 180)}px`;
    }
  }, [draft]);
  function selectChat(id: string | null) {
    restoringRemote.current = null;
    setRemote(null);
    setRemoteRole(undefined);
    setSidebarTab(chats.find((chat) => chat.id === id)?.shared ? 'shared' : 'chats');
    scrollToLatest();
    drafts.current[active ?? 'new'] = draft;
    setActive(id);
    setDraft(drafts.current[id ?? 'new'] ?? '');
    setModel('');
  }
  function newChat() {
    selectChat(null);
    setDraft('');
    setError('');
    setLoading(false);
    if (window.innerWidth <= 760) setSidebar(false);
    textarea.current?.focus();
  }
  function stopResponse() {
    if (!active) return;
    void api(`/chats/${active}/stop`, { method: 'POST', body: '{}' }).catch((error) =>
      setError(errorText(error)),
    );
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!draft.trim() || submitting.current) return;
    ownedTyping.stop();
    const command = draft.trim();
    if (attachments.length && command.startsWith('/')) {
      setError('Use a regular prompt with attached files, not a slash command');
      return;
    }
    const localCommands: Record<string, () => void> = {
      '/help': () => setCommandsOpen(true),
      '/new': newChat,
      '/settings': () => setSettingsOpen(true),
      '/resume': () => setPiSessionsOpen(true),
      '/diff': () => setInspectorOpen(true),
      '/stop': stopResponse,
    };
    if (Object.hasOwn(localCommands, command)) {
      setDraft('');
      localCommands[command]();
      return;
    }
    if (!config || loading || (!!active && !connected)) return;
    if (!queuesEnabled && snapshot?.busy) {
      setError(
        'Prompt queues are disabled. Wait for the current response to finish; your draft is kept.',
      );
      return;
    }
    submitting.current = true;
    setSending(true);
    setError('');
    scrollToLatest();
    const text = draft;
    const files = [...attachments];
    let fileContext = attachmentContext;
    try {
      let id = active;
      if (!id) {
        const chat = await api<Chat>('/chats', { method: 'POST', body: JSON.stringify({ cwd }) });
        id = chat.id;
        movePromptFiles(fileContext, id);
        fileContext = id;
        setChats((current) => [chat, ...current]);
        if (contextRef.current === attachmentContext) setActive(id);
      }
      const submittedText = promptWithFiles(text, files);
      await uploadPromptFiles(fileContext, files, {
        id,
        remote: false,
        shared: active ? currentChat?.shared : false,
      });
      await api(`/chats/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          text: submittedText,
          enqueue: queuesEnabled && (!!snapshot?.busy || !!snapshot?.queue?.length),
          ...(model ? { model } : {}),
        }),
      });
      clearPromptFiles(
        fileContext,
        files.map((file) => file.id),
      );
      if (contextRef.current === fileContext)
        setDraft((current) => (current === text ? '' : current));
      else if (drafts.current[fileContext] === text) drafts.current[fileContext] = '';
      await refreshChats();
    } catch (e) {
      setError(errorText(e));
    } finally {
      submitting.current = false;
      setSending(false);
      textarea.current?.focus();
    }
  }
  async function rename(chat: Chat) {
    const title = window.prompt('Rename chat', chat.title);
    if (!title?.trim()) return;
    try {
      await api(`/chats/${chat.id}`, { method: 'PATCH', body: JSON.stringify({ title }) });
      await refreshChats();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function updateChat(chat: Chat, values: Partial<Chat>) {
    try {
      await api(`/chats/${chat.id}`, { method: 'PATCH', body: JSON.stringify(values) });
      await refreshChats();
    } catch (error) {
      setError(errorText(error));
    }
  }

  async function archive(chat: Chat) {
    try {
      await api(`/chats/${chat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !chat.archived }),
      });
      if (!chat.archived && active === chat.id) newChat();
      await refreshChats();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function remove(chat: Chat) {
    if (
      !window.confirm(
        `Delete “${chat.title}”? This removes its local conversation history, not workspace files.`,
      )
    )
      return;
    try {
      await api(`/chats/${chat.id}`, { method: 'DELETE', body: '{}' });
      clearPromptFiles(chat.id);
      if (active === chat.id) newChat();
      await refreshChats();
    } catch (e) {
      setError(errorText(e));
    }
  }
  const currentChat = chats.find((chat) => chat.id === active);
  const typingEnabled =
    !remote &&
    !!currentChat?.shared &&
    !!sharing.listing.owned.find((share) => share.id === active)?.enabled;
  const ownedTyping = useSharedTyping(typingEnabled ? active : null, false, typingEnabled);
  const messages = snapshot?.messages ?? [];
  const selectedModel = model || snapshot?.model || '';
  const runningCount = Object.values(runningChats).filter(Boolean).length;
  const latestCommand = snapshot?.events?.findLast(
    (event) => event.label.startsWith('/') && event.status === 'passed',
  );
  const paletteActions: PaletteAction[] = [
    { id: 'new', kind: 'Action', label: 'New chat', run: newChat },
    {
      id: 'workspace',
      kind: 'Action',
      label: 'Choose workspace',
      run: () => setWorkspaceOpen(true),
    },
    { id: 'settings', kind: 'Action', label: 'Settings', run: () => setSettingsOpen(true) },
    { id: 'tools', kind: 'Action', label: 'Workspace tools', run: () => setInspectorOpen(true) },
    { id: 'commands', kind: 'Action', label: 'Web commands', run: () => setCommandsOpen(true) },
    ...chats.map((chat) => ({
      id: `chat-${chat.id}`,
      kind: chat.shared ? 'Shared · Owner' : chat.archived ? 'Archived chat' : 'Chat',
      label: chat.title,
      detail: chat.cwd,
      run: () => {
        selectChat(chat.id);
        if (window.innerWidth <= 760) setSidebar(false);
      },
    })),
    ...sharing.listing.joined.map((joined) => ({
      id: `shared-${joined.id}`,
      kind: 'Shared · Joined',
      label: joined.title,
      run: () => selectRemote(joined.id),
    })),
    ...Array.from(new Set(chats.filter((chat) => !chat.shared).map((chat) => chat.cwd))).map(
      (path) => ({
        id: `project-${path}`,
        kind: 'Project',
        label: path.split('/').filter(Boolean).at(-1) ?? path,
        detail: path,
        run: () => {
          newChat();
          setCwd(path);
        },
      }),
    ),
    ...(config?.models ?? []).map((item) => ({
      id: `model-${item.key}`,
      kind: 'Model',
      label: item.name,
      detail: item.key,
      run: () => setModel(item.key),
    })),
  ];
  return (
    <div className="app-shell">
      {sidebar && (
        <>
          <button
            className="sidebar-scrim"
            aria-label="Close sidebar"
            onClick={() => setSidebar(false)}
          />
          <aside className="sidebar">
            <div className="brand-row">
              <a
                className="brand"
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  newChat();
                }}
              >
                <span className="brand-mark">π</span>Chat<span className="brand-badge">for Pi</span>
              </a>
              <button
                className="icon-button"
                aria-label="Close sidebar"
                onClick={() => setSidebar(false)}
              >
                <PanelLeftClose size={18} />
              </button>
            </div>
            <div className="sidebar-tabs" role="tablist" aria-label="Conversation types">
              <button
                role="tab"
                aria-selected={sidebarTab === 'chats'}
                onClick={() => {
                  restoringRemote.current = null;
                  setSidebarTab('chats');
                  setRemote(null);
                }}
              >
                Chats
              </button>
              <button
                role="tab"
                aria-selected={sidebarTab === 'shared'}
                onClick={() => setSidebarTab('shared')}
              >
                Shared
              </button>
            </div>
            {sidebarTab === 'chats' ? (
              <>
                <button className="new-chat" onClick={newChat}>
                  <Plus size={18} />
                  New chat<span>{mac ? '⌘ ⇧ N' : 'Ctrl Shift N'}</span>
                </button>
                <button className="browse-pi" onClick={() => setPiSessionsOpen(true)}>
                  <Terminal size={14} />
                  Browse existing Pi sessions
                </button>
                <SessionList
                  chats={chats.filter((chat) => !chat.shared)}
                  active={active}
                  running={runningChats}
                  view={sessionList}
                  select={(id) => {
                    selectChat(id);
                    setError('');
                    if (window.innerWidth <= 760) setSidebar(false);
                  }}
                  archive={archive}
                  rename={rename}
                  remove={remove}
                  pin={(chat) => void updateChat(chat, { pinned: !chat.pinned })}
                  folder={(chat) => {
                    const folder = window.prompt(
                      'Folder name (empty to remove)',
                      chat.folder ?? '',
                    );
                    if (folder !== null) void updateChat(chat, { folder });
                  }}
                />
              </>
            ) : (
              <SharedSidebar
                listing={sharing.listing}
                active={active}
                remote={remote}
                select={(id) => {
                  selectChat(id);
                  setSidebarTab('shared');
                  if (window.innerWidth <= 760) setSidebar(false);
                }}
                selectRemote={selectRemote}
                created={(chat) => {
                  setChats((current) => [chat, ...current]);
                  selectChat(chat.id);
                  setSidebarTab('shared');
                  refreshShared();
                }}
                changed={refreshShared}
              />
            )}
            {!remote && <InstructionFiles chatId={active} />}
            {remote && remoteRole ? (
              <SharedFiles
                key={`remote:${remote}`}
                target={{ id: remote, remote: true }}
                writable={remoteRole === 'writer'}
              />
            ) : !remote && currentChat ? (
              <SharedFiles
                key={currentChat.id}
                target={{ id: currentChat.id, remote: false, shared: !!currentChat.shared }}
                writable
              />
            ) : null}
            <div className="sidebar-footer">
              <span className="local-dot" />
              <div>
                <strong>Your local workspace</strong>
                <small>
                  {runningCount ? `${runningCount} sessions running` : 'Powered by Pi coding agent'}
                </small>
                <button
                  className="version-label"
                  title="Version and settings"
                  onClick={() => setSettingsOpen(true)}
                >
                  v{appVersion}
                </button>
              </div>
              <button
                className="icon-button sidebar-settings"
                aria-label="Open settings"
                title={mac ? 'Settings (⌘ ,)' : 'Settings (Ctrl ,)'}
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={16} />
              </button>
            </div>
          </aside>
        </>
      )}
      <main className="main-panel">
        {waitingForSharedRestore ? (
          <>
            <header className="topbar">
              <div className="topbar-left">
                {!sidebar && (
                  <button
                    className="icon-button"
                    aria-label="Open sidebar"
                    onClick={() => setSidebar(true)}
                  >
                    <Menu size={20} />
                  </button>
                )}
                <span className="page-title">Shared session</span>
              </div>
            </header>
            <div className="welcome" role="status">
              {sharing.error
                ? 'Shared sessions are unavailable. Waiting to reconnect; you can choose another chat in the sidebar.'
                : 'Restoring shared session…'}
            </div>
          </>
        ) : remote ? (
          <>
            <RemoteSharedView
              key={remote}
              id={remote}
              changed={refreshShared}
              roleChanged={setRemoteRole}
              identityId={sharing.listing.owner.id}
              sidebarControl={
                !sidebar && (
                  <button
                    className="icon-button"
                    aria-label="Open sidebar"
                    onClick={() => setSidebar(true)}
                  >
                    <Menu size={20} />
                  </button>
                )
              }
              networkControl={
                <NetworkRing
                  identity={sharing.listing.owner}
                  projects={sharing.listing.owned}
                  requests={accessRequests}
                  changed={refreshShared}
                  joined={selectRemote}
                />
              }
            />
          </>
        ) : (
          <>
            <header className={`topbar ${currentChat?.shared ? 'shared-session-topbar' : ''}`}>
              <div className="topbar-left">
                {!sidebar && (
                  <button
                    className="icon-button"
                    aria-label="Open sidebar"
                    onClick={() => setSidebar(true)}
                  >
                    <Menu size={20} />
                  </button>
                )}
                <span className="page-title">{currentChat?.title ?? 'New conversation'}</span>
                {currentChat?.shared ? (
                  <span className="subtle-pill" title="Permanently shared session">
                    <Users size={13} />
                    Shared · Owner
                  </span>
                ) : (
                  <span className="subtle-pill">Pi agent</span>
                )}
              </div>
              <button
                className="workspace-button"
                onClick={() => setWorkspaceOpen(true)}
                title={currentChat?.cwd ?? cwd}
              >
                <Folder size={14} />
                <span>
                  {(currentChat?.cwd ?? cwd).split('/').filter(Boolean).at(-1) || 'Workspace'}
                </span>
                <ChevronDown size={13} />
              </button>
              <NetworkRing
                identity={sharing.listing.owner}
                projects={sharing.listing.owned}
                requests={accessRequests}
                changed={refreshShared}
                joined={selectRemote}
              />
              <button
                className={`workspace-tools-button ${inspectorOpen ? 'selected' : ''}`}
                aria-label="Toggle workspace tools"
                aria-expanded={inspectorOpen}
                onClick={() => setInspectorOpen(!inspectorOpen)}
              >
                <Code2 size={16} />
                <span>Tools</span>
              </button>
            </header>
            <Updates
              open={updatesOpen}
              show={() => setUpdatesOpen(true)}
              close={() => setUpdatesOpen(false)}
            />
            <WorkDock
              key={`work-dock:${active ?? 'new'}`}
              snapshot={snapshot}
              showPlan={preferences.showTaskPlan}
              queuesEnabled={queuesEnabled}
              onError={setError}
            />
            <TaskPanel
              key={`task-panel:${active ?? 'new'}`}
              snapshot={snapshot}
              onError={setError}
            />
            <div
              className="conversation-scroll"
              ref={viewportRef}
              role="region"
              aria-label="Conversation"
              tabIndex={0}
            >
              <div className="conversation-content" ref={contentRef}>
                {!messages.length && !loading && !busy ? (
                  <Welcome
                    cwd={currentChat?.cwd ?? cwd}
                    choosePrompt={(text) => {
                      setDraft(text);
                      textarea.current?.focus();
                    }}
                    openWorkspace={() => setWorkspaceOpen(true)}
                  />
                ) : (
                  <section className="transcript" aria-label="Chat messages">
                    {loading && (
                      <div className="status-line">
                        <LoaderCircle size={16} className="spin" />
                        Loading conversation…
                      </div>
                    )}
                    {messages.map((message, index) => (
                      <MessageView
                        key={index}
                        message={message}
                        fileTarget={
                          active
                            ? { id: active, remote: false, shared: snapshot?.chat.shared }
                            : undefined
                        }
                        selected={selectedResponses.includes(index)}
                        toggleSelected={() =>
                          setSelectedResponses((current) =>
                            current.includes(index)
                              ? current.filter((value) => value !== index)
                              : [...current, index],
                          )
                        }
                      />
                    ))}
                    <ThinkingPanel snapshot={snapshot} />
                  </section>
                )}
                {latestCommand && (
                  <div className="web-command-result" role="status" key={latestCommand.id}>
                    <strong>{latestCommand.label}</strong>
                    <p>{latestCommand.detail}</p>
                  </div>
                )}
                <Subagents snapshot={snapshot} />
              </div>
            </div>
            {paused && (
              <div className="latest-message-bar">
                <button className="secondary-button" onClick={scrollToLatest}>
                  {hasNewReply ? 'New reply · ' : ''}Jump to latest ↓
                </button>
              </div>
            )}
            <div className="composer-area">
              <LimitRecovery
                recovery={snapshot?.limitRecovery}
                chatId={active ?? undefined}
                queuesEnabled={queuesEnabled}
              />
              {(error || snapshot?.error) && (
                <div className="error-banner" role="alert">
                  {error || snapshot?.error}
                  <button
                    className="icon-button"
                    aria-label="Dismiss error"
                    onClick={() => {
                      setError('');
                      setSnapshot((s) => (s ? { ...s, error: undefined } : s));
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              {active && !connected && (
                <div className="connection-notice" role="status">
                  Connecting to your session… If the server stopped, restart it with npm run dev.
                </div>
              )}
              {soundNotice && (
                <div className="sound-notice" role="status">
                  <span>{soundNotice}</span>
                  <button onClick={() => setSettingsOpen(true)}>Audio settings</button>
                  <button
                    className="icon-button"
                    aria-label="Dismiss audio notice"
                    onClick={() => setSoundNotice('')}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
              {typingEnabled && (
                <TypingIndicator people={ownedTyping.people} self={sharing.listing.owner.id} />
              )}
              <form
                className={`composer ${busy ? 'composer-working' : ''} ${fileDrop.dragging ? 'composer-file-drop' : ''}`}
                {...fileDrop.handlers}
                aria-label="Message composer"
                aria-busy={busy}
                onSubmit={(e) => void send(e)}
              >
                <span className="sr-only" role="status">
                  {busy ? 'Pi is working.' : ''}
                </span>
                <PromptAttachments contextKey={attachmentContext} disabled={sending} />
                {fileDrop.dragging && (
                  <p className="file-drop-hint">Drop files to attach · upload only when you send</p>
                )}
                <textarea
                  ref={textarea}
                  aria-label="Message Pi"
                  placeholder={
                    snapshot?.busy
                      ? queuesEnabled
                        ? 'Write your next prompt — it will be queued…'
                        : 'Pi is working — draft your next message…'
                      : 'Ask Pi anything, or describe what you want to build…'
                  }
                  rows={2}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    ownedTyping.changed(e.target.value);
                  }}
                  onBlur={ownedTyping.stop}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <div className="composer-toolbar">
                  <div className="model-picker">
                    <Sparkles size={14} />
                    <select
                      aria-label="Model"
                      value={selectedModel}
                      disabled={busy || !config}
                      onChange={(e) => setModel(e.target.value)}
                    >
                      <option value="">Pi default model</option>
                      {config?.models.map((m) => (
                        <option value={m.key} key={m.key}>
                          {m.name} · {m.provider}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={12} />
                  </div>
                  <div className="composer-right">
                    <AttachFilesButton
                      contextKey={attachmentContext}
                      disabled={loading || sending}
                      error={setError}
                    />
                    {!currentChat?.shared && (
                      <FileUpload
                        disabled={loading || sending || (!!active && !connected)}
                        prepare={async () => {
                          if (currentChat)
                            return {
                              target: { id: currentChat.id, remote: false },
                              workspace: currentChat.cwd,
                            };
                          if (active)
                            throw new Error('Wait for the conversation to load before uploading');
                          const chat = await api<Chat>('/chats', {
                            method: 'POST',
                            body: JSON.stringify({ cwd }),
                          });
                          movePromptFiles(attachmentContext, chat.id);
                          setChats((current) => [chat, ...current]);
                          setActive(chat.id);
                          return { target: { id: chat.id, remote: false }, workspace: chat.cwd };
                        }}
                      />
                    )}
                    <span className="enter-hint">
                      {snapshot?.busy
                        ? queuesEnabled
                          ? '↵ to queue'
                          : 'Wait for the current reply'
                        : '↵ to send'}{' '}
                      · ⇧ ↵ newline
                    </span>
                    {queuesEnabled && busy && !!draft.trim() && (
                      <button
                        type="submit"
                        className="queue-send"
                        aria-label="Queue prompt"
                        disabled={sending || !connected}
                      >
                        Queue <Plus size={13} />
                      </button>
                    )}
                    {busy ? (
                      <button
                        type="button"
                        className="send-button stop-button"
                        aria-label="Stop response"
                        onClick={stopResponse}
                      >
                        <Square size={16} fill="currentColor" />
                      </button>
                    ) : (
                      <button
                        className="send-button"
                        type="submit"
                        aria-label="Send message"
                        disabled={!draft.trim() || !config || loading || (!!active && !connected)}
                      >
                        <ArrowUp size={20} />
                      </button>
                    )}
                  </div>
                </div>
              </form>
              <div className="composer-bottom">
                <ContextMeter snapshot={snapshot} />
                <p className="composer-disclaimer">
                  Pi can edit files and run commands. Review important changes.
                </p>
              </div>
            </div>
            <ConversationActions
              chat={currentChat}
              messages={messages}
              selectedResponses={selectedResponses}
            />
          </>
        )}
      </main>
      {sharing.loaded && !sharing.listing.owner.name && (
        <IdentitySetup identity={sharing.listing.owner} saved={refreshShared} />
      )}
      {inspectorOpen && (
        <Inspector
          chatId={active}
          events={snapshot?.events ?? []}
          close={() => setInspectorOpen(false)}
        />
      )}
      {paletteOpen && (
        <CommandPalette actions={paletteActions} close={() => setPaletteOpen(false)} />
      )}
      {commandsOpen && (
        <Commands
          close={() => setCommandsOpen(false)}
          choose={(command) => {
            setDraft(command);
            setCommandsOpen(false);
            textarea.current?.focus();
          }}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          value={preferences}
          queueSettings={queueSettings}
          saveQueueSettings={acceptQueueSettings}
          version={appVersion}
          updates={() => {
            setSettingsOpen(false);
            setUpdatesOpen(true);
          }}
          save={(next) => {
            setPreferences(next);
            setSoundNotice('');
          }}
          close={() => setSettingsOpen(false)}
        />
      )}
      {piSessionsOpen && (
        <PiSessionBrowser
          close={() => setPiSessionsOpen(false)}
          imported={(chat) => {
            setChats((current) => [chat, ...current]);
            selectChat(chat.id);
            setPiSessionsOpen(false);
            if (window.innerWidth <= 760) setSidebar(false);
          }}
        />
      )}
      {workspaceOpen && (
        <WorkspaceDialog
          value={currentChat?.cwd ?? cwd}
          locked={!!active}
          close={() => setWorkspaceOpen(false)}
          save={(value) => {
            setCwd(value);
            setWorkspaceOpen(false);
          }}
        />
      )}
      <KeyboardShortcut action={() => setPaletteOpen(true)} newChat={newChat} />
    </div>
  );
}
function KeyboardShortcut({ action, newChat }: { action: () => void; newChat: () => void }) {
  useEffect(() => {
    function handler(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'n' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault();
        newChat();
        return;
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault();
        action();
      }
    }
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [action, newChat]);
  return null;
}
