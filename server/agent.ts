import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  SessionManager,
  type AgentSession,
} from '@earendil-works/pi-coding-agent';
import { existsSync, mkdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import {
  CONTINUE_PROMPT,
  LIMIT_WAIT_MS,
  isProviderLimit,
  publicRecovery,
  type LimitRecovery,
  type RecoveryCheckpoint,
} from './limit-recovery.js';
import { join } from 'node:path';
import type { ChatRecord, ChatStore } from './store.js';
import { conversationInstructions } from './instructions.js';
import { ActivityLog } from './activity.js';
import { PromptQueues } from './queue.js';
import { AppSettings } from './settings.js';
import { Subagents } from './subagents.js';
import { Approvals } from './approvals.js';
import { approvedTools, planTool } from './work-tools.js';
import { displayTools } from './display-tools.js';
import { Connections } from './connections.js';
import { displayArtifact, type DisplayArtifact } from '../src/artifact-types.js';

export interface DisplayMessage {
  role: string;
  text: string;
  toolName?: string;
  isError?: boolean;
  artifact?: DisplayArtifact;
}
export function displayMessages(
  messages: readonly unknown[],
  streamingMessage?: unknown,
): DisplayMessage[] {
  return [...messages, ...(streamingMessage ? [streamingMessage] : [])].flatMap((raw) => {
    const message = raw as {
      role: string;
      content?: string | { type: string; text?: string }[];
      toolName?: string;
      isError?: boolean;
      errorMessage?: string;
      details?: { artifact?: unknown };
    };
    if (!['user', 'assistant', 'toolResult'].includes(message.role)) return [];
    const artifact = displayArtifact(message.details?.artifact);
    const artifactTool =
      artifact?.kind === 'document-edit'
        ? 'propose_document_edit'
        : artifact?.kind === 'file'
          ? 'show_file'
          : 'show_content';
    const text =
      typeof message.content === 'string'
        ? message.content
        : (message.content ?? [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text ?? '')
            .join('\n');
    return text || message.role === 'toolResult' || message.errorMessage
      ? [
          {
            role: message.role,
            text: text || message.errorMessage || '',
            toolName: message.toolName,
            isError: message.isError || !!message.errorMessage,
            ...(!message.isError &&
            !message.errorMessage &&
            artifact &&
            message.role === 'toolResult' &&
            message.toolName === artifactTool
              ? { artifact }
              : {}),
          },
        ]
      : [];
  });
}
export class AgentService {
  readonly runtime = ModelRuntime.create();
  private sessions = new Map<string, AgentSession>();
  private loading = new Map<string, Promise<AgentSession>>();
  private running = new Set<string>();
  private listeners = new Map<string, Set<(event: unknown) => void>>();
  private errors = new Map<string, string>();
  private tools = new Map<string, string>();
  private globalListeners = new Set<(summary: unknown) => void>();
  private summaries = new Map<string, string>();
  private closing = false;
  private recoveryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private cancelledRuns = new Set<string>();
  private connectionRevisions = new Map<string, number>();
  readonly connections: Connections;
  readonly queues: PromptQueues;
  readonly settings: AppSettings;
  sharedWriterAllowed?: (id: string, actorId: string, grant?: string) => boolean;
  private subagents: Subagents;
  readonly approvals: Approvals;
  constructor(
    private store: ChatStore,
    readonly activity = new ActivityLog(join(store.directory, 'activity')),
  ) {
    this.connections = new Connections(store.directory);
    this.queues = new PromptQueues(join(store.directory, 'queues'));
    this.settings = new AppSettings(join(store.directory, 'settings.json'));
    this.approvals = new Approvals(
      (record) => this.publish(record),
      (record, request, approved) => {
        const id = this.activity.start(
          record.id,
          'agent',
          `Approval · ${request.tool}`,
          `${approved ? 'Approved once' : 'Rejected / expired / cancelled'}\n${JSON.stringify(request.input, null, 2).slice(0, 10000)}`,
        );
        this.activity.update(record.id, id, { status: approved ? 'passed' : 'stopped' });
        if (!approved && request.tool !== 'configured_test') {
          this.queues.pause(record.id, true);
          this.errors.set(
            record.id,
            'An action was rejected, cancelled, or expired. Review the proposal before continuing.',
          );
        }
      },
    );
    this.subagents = new Subagents(this.runtime, activity, (record) => this.publish(record));
    for (const record of this.store.list()) this.armRecovery(record);
  }
  private recoveryCheckpoint(record: ChatRecord): RecoveryCheckpoint | undefined {
    try {
      const messages = record.sessionFile
        ? existsSync(record.sessionFile)
          ? SessionManager.open(record.sessionFile).buildSessionContext().messages
          : undefined
        : this.sessions.get(record.id)?.messages;
      if (!messages?.some((message) => message.role === 'user')) return;
      const hash = createHash('sha256');
      for (const message of messages) hash.update(JSON.stringify(message)).update('\n');
      return {
        historyHash: hash.digest('hex'),
        ...(record.sessionFile ? { sessionFile: record.sessionFile } : {}),
      };
    } catch {
      return;
    }
  }
  private checkpointMatches(record: ChatRecord, expected?: RecoveryCheckpoint) {
    if (!expected) return false;
    const current = this.recoveryCheckpoint(record);
    return (
      !!current &&
      current.historyHash === expected.historyHash &&
      current.sessionFile === expected.sessionFile
    );
  }
  setArchived(record: ChatRecord, archived: boolean) {
    this.store.update(record.id, { archived });
    if (archived && this.queues.state(record.id).recovery) this.pauseQueue(record, true);
    else this.publish(record);
    return record;
  }
  private clearRecovery(id: string) {
    clearTimeout(this.recoveryTimers.get(id));
    this.recoveryTimers.delete(id);
    if (this.queues.state(id).recovery) this.queues.recovery(id);
  }
  private armRecovery(record: ChatRecord) {
    clearTimeout(this.recoveryTimers.get(record.id));
    this.recoveryTimers.delete(record.id);
    const recovery = this.queues.state(record.id).recovery;
    if (!recovery) return;
    if (record.archived && recovery.automatic) {
      this.queues.recovery(record.id, { ...recovery, automatic: false });
      return;
    }
    if (this.closing || !recovery.automatic || !this.settings.read().queuesEnabled) return;
    const delay = Math.max(0, Date.parse(recovery.retryAt) - Date.now());
    if (!Number.isFinite(delay)) {
      this.clearRecovery(record.id);
      return;
    }
    const timer = setTimeout(
      () => {
        this.recoveryTimers.delete(record.id);
        void this.recover(record, recovery.id).catch((error) => {
          this.errors.set(
            record.id,
            `Automatic continuation failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          const pending = this.queues.state(record.id).recovery;
          if (pending) this.queues.recovery(record.id, { ...pending, automatic: false });
          this.publish(record);
        });
      },
      Math.min(delay, 2147483647),
    );
    timer.unref();
    this.recoveryTimers.set(record.id, timer);
  }
  private async recover(record: ChatRecord, id: string) {
    const recovery = this.queues.state(record.id).recovery;
    if (
      !recovery ||
      recovery.id !== id ||
      !recovery.automatic ||
      this.closing ||
      !this.store.get(record.id) ||
      !this.settings.read().queuesEnabled
    )
      return;
    if (record.archived) {
      this.pauseQueue(record, true);
      return;
    }
    if (Date.parse(recovery.retryAt) > Date.now()) {
      this.armRecovery(record);
      return;
    }
    if (this.busy(record.id)) {
      this.queues.recovery(record.id, { ...recovery, automatic: false });
      this.publish(record);
      return;
    }
    if (
      (recovery.actorId &&
        !this.sharedWriterAllowed?.(record.id, recovery.actorId, recovery.actorGrant)) ||
      this.approvals.list(record.id).length
    ) {
      this.clearRecovery(record.id);
      this.queues.pause(record.id, true);
      this.errors.set(
        record.id,
        'Automatic continuation cancelled: access changed or an approval is pending.',
      );
      this.publish(record);
      return;
    }
    if (!this.checkpointMatches(record, recovery.checkpoint)) {
      this.clearRecovery(record.id);
      this.queues.pause(record.id, true);
      this.errors.set(
        record.id,
        'Automatic continuation cancelled: original conversation history is missing or changed. Review the conversation before continuing manually.',
      );
      this.publish(record);
      return;
    }
    // Consume durably before invoking Pi: a crash never replays an accepted continuation.
    this.clearRecovery(record.id);
    this.queues.pause(record.id, !recovery.resumeQueue);
    await this.prompt(
      record,
      CONTINUE_PROMPT,
      recovery.model,
      recovery.actorId ? { actorId: recovery.actorId, actorGrant: recovery.actorGrant } : undefined,
      recovery.checkpoint,
    );
  }
  private waitForLimit(
    record: ChatRecord,
    error: string,
    model: string | undefined,
    actor: { actorId: string; actorGrant?: string } | undefined,
    resumeQueue: boolean,
  ) {
    if (
      !isProviderLimit(error) ||
      this.cancelledRuns.has(record.id) ||
      this.approvals.list(record.id).length ||
      this.closing
    )
      return;
    const checkpoint = this.recoveryCheckpoint(record);
    if (!checkpoint)
      this.errors.set(
        record.id,
        'Automatic continuation paused: original conversation history is unavailable. Review the conversation before continuing manually.',
      );
    const recovery: LimitRecovery = {
      id: randomUUID(),
      retryAt: new Date(Date.now() + LIMIT_WAIT_MS).toISOString(),
      automatic: this.settings.read().queuesEnabled && !record.archived && !!checkpoint,
      checkpoint,
      resumeQueue,
      model,
      ...actor,
    };
    this.queues.pause(record.id, true);
    this.queues.recovery(record.id, recovery);
    this.armRecovery(record);
  }
  summariesList() {
    return this.store.list().map((chat) => ({
      id: chat.id,
      title: chat.title,
      busy: this.busy(chat.id),
      error: this.errors.get(chat.id),
    }));
  }
  subscribeAll(fn: (summary: unknown) => void) {
    this.globalListeners.add(fn);
    return () => {
      this.globalListeners.delete(fn);
    };
  }
  setQueuesEnabled(enabled: boolean) {
    if (this.settings.read().queuesEnabled === enabled) return this.settings.read();
    // Disable first so even a failed pause/save cannot launch another queued prompt.
    if (!enabled) this.settings.update(false);
    for (const record of this.store.list()) {
      const recovery = this.queues.state(record.id).recovery;
      if (!this.queues.state(record.id).items.length && !recovery) continue;
      if (recovery) {
        this.queues.recovery(record.id, { ...recovery, automatic: false });
        clearTimeout(this.recoveryTimers.get(record.id));
        this.recoveryTimers.delete(record.id);
      }
      this.queues.pause(record.id, true);
      this.publish(record);
    }
    // Re-enabling never resumes saved prompts without a separate per-chat decision.
    if (enabled) this.settings.update(true);
    return this.settings.read();
  }
  enqueue(record: ChatRecord, text: string, model?: string, actorId?: string, actorGrant?: string) {
    if (!this.settings.read().queuesEnabled)
      throw new Error('Prompt queues are disabled. Enable them in Settings first.');
    if (this.closing) throw new Error('Server is shutting down');
    this.queues.add(record.id, text, model, actorId, actorGrant);
    this.publish(record);
    this.drain(record);
  }
  pauseQueue(record: ChatRecord, paused: boolean) {
    if (!paused && record.archived)
      throw new Error('Restore this archived chat before resuming work');
    if (!paused && !this.settings.read().queuesEnabled)
      throw new Error('Prompt queues are disabled. Enable them in Settings first.');
    const recovery = this.queues.state(record.id).recovery;
    if (recovery) {
      this.queues.recovery(record.id, { ...recovery, automatic: !paused });
      this.armRecovery(record);
    }
    this.queues.pause(record.id, recovery ? true : paused);
    this.publish(record);
    if (!paused && !recovery) this.drain(record);
  }
  private drain(record: ChatRecord) {
    if (
      this.closing ||
      !this.settings.read().queuesEnabled ||
      this.busy(record.id) ||
      this.queues.state(record.id).recovery ||
      !this.store.get(record.id)
    )
      return;
    const next = this.queues.take(record.id);
    if (!next) return;
    if (next.actorId && !this.sharedWriterAllowed?.(record.id, next.actorId, next.actorGrant)) {
      this.queues.complete(record.id);
      this.publish(record);
      this.drain(record);
      return;
    }
    void this.prompt(
      record,
      next.text,
      next.model,
      next.actorId ? { actorId: next.actorId, actorGrant: next.actorGrant } : undefined,
    )
      .finally(() => {
        this.queues.complete(record.id);
        this.publish(record);
        this.drain(record);
      })
      .catch((error) => console.error('Queued prompt failed:', error));
  }
  busy(id: string) {
    return this.running.has(id);
  }
  instructions(record: ChatRecord) {
    return conversationInstructions(
      record.cwd,
      this.sessions.get(record.id)?.resourceLoader.getAgentsFiles().agentsFiles,
    );
  }
  snapshot(record: ChatRecord) {
    const session = this.sessions.get(record.id);
    const messages =
      session?.messages ??
      (record.sessionFile && existsSync(record.sessionFile)
        ? SessionManager.open(record.sessionFile).buildSessionContext().messages
        : []);
    return {
      chat: record,
      contextUsage: session?.getContextUsage() ?? record.contextUsage,
      contextStale: !session,
      approvals: this.approvals.list(record.id),
      queue: this.queues.state(record.id).items,
      queuePaused: this.queues.state(record.id).paused,
      limitRecovery: publicRecovery(this.queues.state(record.id).recovery),
      events: this.activity.list(record.id),
      messages: displayMessages(messages, session?.state.streamingMessage),
      busy: this.busy(record.id),
      tool: this.tools.get(record.id),
      error: this.errors.get(record.id),
      model: session?.model ? `${session.model.provider}/${session.model.id}` : record.modelName,
    };
  }
  subscribe(id: string, fn: (event: unknown) => void) {
    const group = this.listeners.get(id) ?? new Set();
    group.add(fn);
    this.listeners.set(id, group);
    return () => {
      group.delete(fn);
      if (!group.size) this.listeners.delete(id);
    };
  }
  publish(record: ChatRecord) {
    const snapshot = this.snapshot(record);
    this.listeners.get(record.id)?.forEach((fn) => fn(snapshot));
    const summary = {
      id: record.id,
      title: record.title,
      busy: this.busy(record.id),
      error: this.errors.get(record.id),
    };
    const serialized = JSON.stringify(summary);
    if (this.summaries.get(record.id) !== serialized) {
      this.summaries.set(record.id, serialized);
      this.globalListeners.forEach((fn) => fn(summary));
    }
  }
  private async session(record: ChatRecord): Promise<AgentSession> {
    const cached = this.sessions.get(record.id);
    if (
      cached &&
      (record.shared ||
        this.connectionRevisions.get(record.id) === this.connections.read().revision)
    )
      return cached;
    if (cached) await this.dispose(record.id, false);
    const pending = this.loading.get(record.id);
    if (pending) return pending;
    const promise = this.create(record);
    this.loading.set(record.id, promise);
    try {
      return await promise;
    } finally {
      this.loading.delete(record.id);
    }
  }
  private async create(record: ChatRecord) {
    const sessionDir = join(this.store.directory, 'sessions', record.id);
    mkdirSync(sessionDir, { recursive: true, mode: 0o700 });
    const sessionManager =
      record.sessionFile && existsSync(record.sessionFile)
        ? SessionManager.open(record.sessionFile)
        : SessionManager.create(record.cwd, sessionDir);
    const connectionRevision = this.connections.read().revision;
    // Only the explicitly supplied headless MCP factories are loaded; never discovered TUI extensions.
    const resourceLoader = new DefaultResourceLoader({
      cwd: record.cwd,
      agentDir: getAgentDir(),
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      extensionFactories: this.connections.extensions(record, this.approvals),
    });
    await resourceLoader.reload();
    const { session } = await createAgentSession({
      cwd: record.cwd,
      sessionManager,
      resourceLoader,
      modelRuntime: await this.runtime,
      tools: [
        'read',
        'grep',
        'find',
        'ls',
        'bash',
        'powershell',
        'edit',
        'write',
        'update_plan',
        'show_file',
        'show_content',
        'propose_document_edit',
        'tool_search',
        'mcp__*',
        'list_mcp_resources',
        'list_mcp_resource_templates',
        'read_mcp_resource',
      ],
      customTools: [
        ...approvedTools(record, this.approvals),
        ...displayTools(record, this.approvals),
        planTool(record, this.store, () => this.publish(record)),
        this.subagents.tool(record, () => this.sessions.get(record.id)),
      ],
    });
    session.setActiveToolsByName(
      session
        .getActiveToolNames()
        .filter((name) => name !== 'subagent')
        .concat(record.subagentsEnabled ? ['subagent'] : []),
    );
    this.sessions.set(record.id, session);
    this.connectionRevisions.set(record.id, connectionRevision);
    try {
      await session.bindExtensions({ mode: 'print' });
    } catch (error) {
      await this.dispose(record.id, false);
      throw error;
    }
    if (session.sessionFile) this.store.update(record.id, { sessionFile: session.sessionFile });
    session.subscribe((event) => {
      if (event.type === 'tool_execution_start') {
        this.tools.set(record.id, event.toolName);
        const args = event.args as Record<string, unknown>;
        this.activity.start(
          record.id,
          'tool',
          event.toolName,
          JSON.stringify(args, null, 2),
          `${session.sessionId}:${event.toolCallId}`,
        );
      }
      if (event.type === 'tool_execution_end') {
        this.tools.delete(record.id);
        this.activity.update(record.id, `${session.sessionId}:${event.toolCallId}`, {
          status: event.isError ? 'failed' : 'passed',
          durationMs: event.durationMs,
        });
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        const id = this.activity.start(
          record.id,
          'agent',
          'Assistant response',
          displayMessages([event.message])
            .map((m) => m.text)
            .join('\n'),
        );
        this.activity.update(record.id, id, {
          status:
            event.message.stopReason === 'aborted'
              ? 'stopped'
              : event.message.errorMessage
                ? 'failed'
                : 'passed',
        });
      }
      this.publish(record);
    });
    return session;
  }
  async prompt(
    record: ChatRecord,
    text: string,
    modelKey?: string,
    actor?: { actorId: string; actorGrant?: string },
    checkpoint?: RecoveryCheckpoint,
  ) {
    if (this.closing) throw new Error('The server is shutting down');
    if (this.busy(record.id)) throw new Error('This chat is already running');
    this.clearRecovery(record.id);
    this.cancelledRuns.delete(record.id);
    const resumeQueue = !this.queues.state(record.id).paused;
    let recoveryModel = modelKey;
    const runId = this.activity.start(record.id, 'agent', 'Pi coding run', text);
    this.running.add(record.id);
    this.errors.delete(record.id);
    this.publish(record);
    try {
      const session = await this.session(record);
      if (modelKey) {
        const runtime = await this.runtime;
        const model = (await runtime.getAvailable()).find(
          (m) => `${m.provider}/${m.id}` === modelKey,
        );
        if (!model) throw new Error('Model is not available. Check your Pi credentials.');
        await session.setModel(model);
      }
      recoveryModel = session.model ? `${session.model.provider}/${session.model.id}` : modelKey;
      if (actor && !this.sharedWriterAllowed?.(record.id, actor.actorId, actor.actorGrant))
        throw new Error('Writer access changed before continuation');
      if (this.cancelledRuns.has(record.id)) throw new Error('Execution cancelled');
      if (checkpoint && (record.archived || !this.checkpointMatches(record, checkpoint)))
        throw new Error(
          'Automatic continuation cancelled: original conversation history is missing or changed, or the chat was archived',
        );
      if (record.title === 'New chat')
        this.store.update(record.id, { title: text.replace(/\s+/g, ' ').slice(0, 70) });
      if (text.startsWith('/')) await this.command(record, session, text);
      else await session.prompt(text);
      const last = text.startsWith('/')
        ? undefined
        : session.messages.findLast((message) => message.role === 'assistant');
      this.activity.update(record.id, runId, {
        status: this.errors.has(record.id)
          ? 'stopped'
          : last?.role === 'assistant' && last.stopReason === 'aborted'
            ? 'stopped'
            : last?.role === 'assistant' && last.errorMessage
              ? 'failed'
              : 'passed',
      });
      if (last?.role === 'assistant' && (last.stopReason === 'aborted' || last.errorMessage)) {
        this.queues.pause(record.id, true);
        if (last.stopReason !== 'aborted' && last.errorMessage && !this.errors.has(record.id))
          this.waitForLimit(record, last.errorMessage, recoveryModel, actor, resumeQueue);
      }
    } catch (error) {
      this.activity.update(record.id, runId, { status: 'failed' });
      this.queues.pause(record.id, true);
      const message = error instanceof Error ? error.message : String(error);
      this.errors.set(record.id, message);
      if (!text.startsWith('/'))
        this.waitForLimit(record, message, recoveryModel, actor, resumeQueue);
    } finally {
      this.running.delete(record.id);
      this.tools.delete(record.id);
      const session = this.sessions.get(record.id);
      this.store.update(record.id, {
        contextUsage: session?.getContextUsage(),
        modelName: session?.model
          ? `${session.model.provider}/${session.model.id}`
          : record.modelName,
      });
      if (
        !record.shared &&
        this.connectionRevisions.has(record.id) &&
        this.connectionRevisions.get(record.id) !== this.connections.read().revision
      )
        await this.dispose(record.id, false);
      this.publish(record);
      queueMicrotask(() => this.drain(record));
    }
  }
  private async command(record: ChatRecord, session: AgentSession, text: string) {
    const [command, ...parts] = text.split(/\s+/);
    const args = parts.join(' ');
    let result: string;
    if (command === '/subagent') {
      if (args && !['on', 'off', 'status'].includes(args))
        throw new Error(
          'Usage: /subagent [on|off|status]. Enable, then describe your research task.',
        );
      if (args !== 'status') this.store.update(record.id, { subagentsEnabled: args !== 'off' });
      session.setActiveToolsByName(
        session
          .getActiveToolNames()
          .filter((name) => name !== 'subagent')
          .concat(record.subagentsEnabled ? ['subagent'] : []),
      );
      result = `Research subagents ${record.subagentsEnabled ? 'enabled' : 'disabled'}. ${record.subagentsEnabled ? 'Pi can now delegate focused research via the subagent tool. Children use the current model with read-only tools and additional provider usage.' : ''}`;
    } else if (command === '/compact') {
      await session.compact(args || undefined);
      result = 'Conversation compacted.';
    } else if (command === '/model') {
      const runtime = await this.runtime;
      const models = await runtime.getAvailable();
      if (args) {
        const model = models.find((m) => `${m.provider}/${m.id}` === args);
        if (!model) throw new Error('Use /model provider/model-id from the model picker.');
        await session.setModel(model);
      }
      result = `Model: ${session.model ? `${session.model.provider}/${session.model.id}` : 'none'}`;
    } else if (command === '/thinking') {
      if (!['off', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(args))
        throw new Error('Usage: /thinking off|minimal|low|medium|high|xhigh');
      session.setThinkingLevel(args as Parameters<AgentSession['setThinkingLevel']>[0]);
      result = `Thinking level: ${session.thinkingLevel}`;
    } else
      throw new Error(
        `Unsupported web command: ${command}. Open Commands for supported commands and terminal alternatives.`,
      );
    const id = this.activity.start(record.id, 'agent', command, result);
    this.activity.update(record.id, id, { status: 'passed' });
  }
  async abort(id: string) {
    this.cancelledRuns.add(id);
    this.clearRecovery(id);
    this.approvals.cancel(id);
    this.queues.pause(id, true);
    const pending = this.loading.get(id);
    if (pending) await pending;
    await this.sessions.get(id)?.abort();
    const record = this.store.get(id);
    if (record) this.publish(record);
  }
  connectionTools() {
    return [...this.sessions.entries()]
      .filter(([id]) => !this.store.get(id)?.shared)
      .map(([id, session]) => ({
        chatId: id,
        tools: session
          .getAllTools()
          .filter((tool) => tool.name.startsWith('mcp__'))
          .map((tool) => tool.name),
      }));
  }
  async refreshConnections() {
    await Promise.all(
      [...this.sessions.keys()]
        .filter((id) => !this.busy(id) && !this.store.get(id)?.shared)
        .map((id) => this.dispose(id, false)),
    );
  }
  async dispose(id: string, clearError = true) {
    if (clearError) this.clearRecovery(id);
    this.approvals.cancel(id);
    const session = this.sessions.get(id);
    this.sessions.delete(id);
    this.connectionRevisions.delete(id);
    if (clearError) this.errors.delete(id);
    if (session) {
      try {
        await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
      } finally {
        session.dispose();
      }
    }
  }
  async shutdown() {
    this.closing = true;
    for (const timer of this.recoveryTimers.values()) clearTimeout(timer);
    this.recoveryTimers.clear();
    this.approvals.shutdown();
    await Promise.allSettled([...this.loading.values()]);
    await Promise.allSettled([...this.sessions.values()].map((s) => s.abort()));
    await Promise.allSettled([...this.sessions.keys()].map((id) => this.dispose(id, false)));
  }
}
