import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ChatStore } from './store.js';
import { AgentService } from './agent.js';
import { PromptQueues } from './queue.js';
import { CONTINUE_PROMPT, LIMIT_WAIT_MS, isProviderLimit } from './limit-recovery.js';
import { recoveryCountdown } from '../src/LimitRecovery.js';
import { SessionManager } from '@earendil-works/pi-coding-agent';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};
type StubMessage = { role: string; content: string; errorMessage?: string; stopReason?: string };
function session(
  agents: AgentService,
  id: string,
  failures = 1,
  thrown = false,
  history?: StubMessage[],
) {
  (agents as unknown as { create: () => Promise<never> }).create = async () => {
    throw new Error('Test must not create a real provider session');
  };
  const calls: string[] = [],
    messages: StubMessage[] = history ?? [];
  const stub = {
    calls,
    messages,
    state: {},
    getContextUsage: () => undefined,
    dispose: () => {},
    abort: async () => {},
    extensionRunner: { emit: async () => {} },
    prompt: async (text: string) => {
      calls.push(text);
      messages.push({ role: 'user', content: text });
      if (calls.length <= failures) {
        if (thrown) throw new Error('429 rate_limit_error');
        messages.push({
          role: 'assistant',
          content: 'Partial response kept',
          errorMessage: 'You have reached your usage limit',
          stopReason: 'error',
        });
      } else messages.push({ role: 'assistant', content: 'Continued', stopReason: 'stop' });
    },
  };
  (agents as unknown as { sessions: Map<string, unknown> }).sessions.set(id, stub);
  (agents as unknown as { connectionRevisions: Map<string, number> }).connectionRevisions.set(
    id,
    agents.connections.read().revision,
  );
  return stub;
}

test('limit classification excludes context, local queue, billing and auth failures; countdown is bounded', () => {
  for (const text of [
    '429',
    'rate_limit_error',
    'usage limit reached',
    "You've hit your limit",
    'quota exhausted',
    'Too many requests',
  ])
    assert.equal(isProviderLimit(text), true, text);
  for (const text of [
    'context length limit',
    'insufficient_quota',
    'billing quota exceeded',
    'invalid token',
    'Queue limit reached (20 pending prompts).',
    'Tool rate limit',
    'Network disconnected',
    'approval rejected',
  ])
    assert.equal(isProviderLimit(text), false, text);
  assert.equal(recoveryCountdown(new Date(LIMIT_WAIT_MS).toISOString(), 0), '05:00:00');
  assert.equal(recoveryCountdown(new Date(0).toISOString(), 1000), '00:00:00');
  assert.equal(recoveryCountdown('invalid', 0), 'Unavailable');
});

test('five-hour recovery continues in existing context once, ahead of queued prompts, without replaying the original', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-')),
    store = new ChatStore(root),
    chat = store.create(root),
    agents = new AgentService(store);
  const stub = session(agents, chat.id);
  try {
    await agents.prompt(chat, 'Original task');
    agents.enqueue(chat, 'Next task');
    const pending = agents.snapshot(chat).limitRecovery!;
    assert.equal(Date.parse(pending.retryAt), Date.now() + LIMIT_WAIT_MS);
    assert.equal(pending.automatic, true);
    const other = store.create(root),
      independent = session(agents, other.id, 0);
    await agents.prompt(other, 'Independent conversation');
    assert.deepEqual(independent.calls, ['Independent conversation']);
    t.mock.timers.tick(LIMIT_WAIT_MS - 1);
    await flush();
    assert.deepEqual(stub.calls, ['Original task']);
    t.mock.timers.tick(1);
    await flush();
    assert.deepEqual(stub.calls, ['Original task', CONTINUE_PROMPT, 'Next task']);
    assert.equal(stub.messages[1].content, 'Partial response kept');
    assert.equal(agents.snapshot(chat).limitRecovery, undefined);
    assert.equal(agents.busy(chat.id), false);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(stub.calls.length, 3);
  } finally {
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('cancel, queue-policy disable and explicit pause prevent continuation; re-enable needs a separate decision', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-policy-')),
    store = new ChatStore(root),
    chat = store.create(root),
    agents = new AgentService(store);
  const stub = session(agents, chat.id, 10, true);
  try {
    await agents.prompt(chat, 'Original');
    agents.pauseQueue(chat, true);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(stub.calls.length, 1);
    agents.pauseQueue(chat, false);
    t.mock.timers.tick(0);
    await flush();
    assert.equal(stub.calls.length, 2);
    assert.ok(agents.snapshot(chat).limitRecovery);
    agents.setQueuesEnabled(false);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(stub.calls.length, 2);
    assert.equal(agents.snapshot(chat).limitRecovery?.automatic, false);
    agents.setQueuesEnabled(true);
    await flush();
    assert.equal(stub.calls.length, 2);
    agents.pauseQueue(chat, false);
    t.mock.timers.tick(0);
    await flush();
    assert.equal(stub.calls.length, 3);
    await agents.abort(chat.id);
    assert.equal(agents.snapshot(chat).limitRecovery, undefined);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(stub.calls.length, 3);
  } finally {
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('recovery persists across restart, is consumed before execution and rechecks shared Writer grants', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-restart-')),
    store = new ChatStore(root),
    chat = store.create(root, true);
  let agents = new AgentService(store);
  const originalSession = session(agents, chat.id);
  try {
    agents.sharedWriterAllowed = () => true;
    await agents.prompt(chat, 'Writer task', undefined, {
      actorId: 'writer',
      actorGrant: 'grant-v1',
    });
    const initial = agents.snapshot(chat).limitRecovery;
    // Simulate a crash after cooldown persistence but before inflight queue completion.
    agents.queues.add(chat.id, 'Must not replay');
    agents.queues.pause(chat.id, false);
    agents.queues.take(chat.id);
    agents.queues.pause(chat.id, true);
    await agents.shutdown();
    agents = new AgentService(new ChatStore(root));
    const stub = session(
      agents,
      chat.id,
      0,
      false,
      originalSession.messages.map((message) => ({ ...message })),
    );
    agents.sharedWriterAllowed = (_id, actor, grant) => actor === 'writer' && grant === 'grant-v1';
    assert.deepEqual(agents.snapshot(chat).limitRecovery, initial);
    assert.deepEqual(Object.keys(agents.snapshot(chat).limitRecovery!).sort(), [
      'automatic',
      'retryAt',
    ]);
    assert.equal(agents.queues.state(chat.id).items.length, 0);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.deepEqual(stub.calls, [CONTINUE_PROMPT]);
    await agents.prompt(chat, 'Next limited task'); // mock now succeeds; inject a new failure below.
    stub.prompt = async () => {
      throw new Error('rate_limit_error');
    };
    await agents.prompt(chat, 'Limited again', undefined, {
      actorId: 'writer',
      actorGrant: 'grant-v1',
    });
    agents.sharedWriterAllowed = () => false;
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(agents.snapshot(chat).limitRecovery, undefined);
    assert.match(agents.snapshot(chat).error!, /access changed/);
    assert.equal(agents.queues.state(chat.id).paused, true);
  } finally {
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('persisted recovery does not reinsert a failed inflight prompt and manual messages supersede timers', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-manual-')),
    store = new ChatStore(root),
    chat = store.create(root),
    agents = new AgentService(store);
  const stub = session(agents, chat.id);
  try {
    await agents.prompt(chat, 'Original');
    await agents.prompt(chat, 'User changed direction');
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.deepEqual(stub.calls, ['Original', 'User changed direction']);
    await agents.prompt(chat, '/rate_limit');
    assert.equal(agents.snapshot(chat).limitRecovery, undefined);
    const directory = join(root, 'fixture-queues');
    const queues = new PromptQueues(directory);
    writeFileSync(
      join(directory, 'fixture.json'),
      JSON.stringify({
        items: [],
        paused: false,
        inflight: { id: 'old', text: 'Do not replay' },
        recovery: {
          id: 'cooldown',
          retryAt: new Date().toISOString(),
          automatic: true,
          resumeQueue: true,
        },
      }),
    );
    assert.equal(queues.state('fixture').items.length, 0);
  } finally {
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('shared recovery rechecks access after asynchronous session loading and cancels before provider execution', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-revoke-')),
    store = new ChatStore(root),
    chat = store.create(root, true),
    agents = new AgentService(store);
  const stub = session(agents, chat.id);
  let allowed = true,
    release!: () => void;
  try {
    agents.sharedWriterAllowed = () => allowed;
    await agents.prompt(chat, 'Writer task', undefined, {
      actorId: 'writer',
      actorGrant: 'grant-v1',
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (agents as unknown as { session: () => Promise<unknown> }).session = async () => {
      await gate;
      return stub;
    };
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(agents.busy(chat.id), true);
    allowed = false;
    release();
    await flush();
    assert.deepEqual(stub.calls, ['Writer task']);
    assert.equal(agents.snapshot(chat).limitRecovery, undefined);
    assert.match(agents.snapshot(chat).error!, /Writer access changed/);
  } finally {
    release?.();
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('archiving pauses a recovery and restoring requires explicit re-enable, including across restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-archive-')),
    store = new ChatStore(root),
    chat = store.create(root);
  let agents = new AgentService(store);
  const original = session(agents, chat.id);
  try {
    await agents.prompt(chat, 'Original task');
    const due = agents.snapshot(chat).limitRecovery!.retryAt;
    agents.setArchived(chat, true);
    assert.equal(agents.snapshot(chat).limitRecovery?.automatic, false);
    assert.throws(() => agents.pauseQueue(chat, false), /Restore this archived chat/);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.deepEqual(original.calls, ['Original task']);
    // Older versions could persist an automatic timer on an archived record.
    agents.queues.recovery(chat.id, { ...agents.queues.state(chat.id).recovery!, automatic: true });
    await agents.shutdown();
    const restoredStore = new ChatStore(root);
    agents = new AgentService(restoredStore);
    const restored = restoredStore.get(chat.id)!,
      stub = session(
        agents,
        chat.id,
        0,
        false,
        original.messages.map((message) => ({ ...message })),
      );
    assert.equal(agents.snapshot(restored).limitRecovery?.retryAt, due);
    assert.equal(agents.snapshot(restored).limitRecovery?.automatic, false);
    agents.setArchived(restored, false);
    await flush();
    assert.deepEqual(stub.calls, []);
    agents.pauseQueue(restored, false);
    t.mock.timers.tick(0);
    await flush();
    assert.deepEqual(stub.calls, [CONTINUE_PROMPT]);
  } finally {
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

for (const mutation of [
  'changed-memory',
  'missing-memory',
  'legacy',
  'changed-file',
  'missing-file',
  'replaced-file',
  'unchanged-file',
] as const)
  test(`recovery checks ${mutation} history before invoking Pi`, async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
    const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-context-')),
      store = new ChatStore(root),
      chat = store.create(root),
      agents = new AgentService(store);
    const stub = session(agents, chat.id);
    let manager: SessionManager | undefined;
    try {
      if (mutation.endsWith('file')) {
        manager = SessionManager.create(root, join(root, 'history'));
        manager.appendMessage({ role: 'user', content: 'Original task', timestamp: Date.now() });
        manager.appendMessage({
          role: 'assistant',
          content: [{ type: 'text', text: 'Partial response' }],
          api: 'openai-responses',
          provider: 'openai',
          model: 'fixture',
          stopReason: 'error',
          errorMessage: 'usage limit',
          timestamp: Date.now(),
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
        });
        store.update(chat.id, { sessionFile: manager.getSessionFile()! });
      }
      await agents.prompt(chat, 'Original task');
      assert.equal(agents.snapshot(chat).limitRecovery?.automatic, true);
      if (mutation === 'changed-memory')
        stub.messages.push({ role: 'user', content: 'Another task' });
      if (mutation === 'missing-memory')
        (agents as unknown as { sessions: Map<string, unknown> }).sessions.delete(chat.id);
      if (mutation === 'legacy') {
        const recovery = agents.queues.state(chat.id).recovery!;
        agents.queues.recovery(chat.id, { ...recovery, checkpoint: undefined });
      }
      if (mutation === 'changed-file')
        manager!.appendMessage({
          role: 'user',
          content: 'Externally changed history',
          timestamp: Date.now(),
        });
      if (mutation === 'missing-file') rmSync(chat.sessionFile!);
      if (mutation === 'replaced-file')
        store.update(chat.id, { sessionFile: join(root, 'different.jsonl') });
      t.mock.timers.tick(LIMIT_WAIT_MS);
      await flush();
      assert.equal(agents.snapshot(chat).limitRecovery, undefined);
      if (mutation === 'unchanged-file') {
        assert.deepEqual(stub.calls, ['Original task', CONTINUE_PROMPT]);
        assert.equal(agents.snapshot(chat).error, undefined);
      } else {
        assert.deepEqual(stub.calls, ['Original task']);
        assert.match(
          agents.snapshot(chat).error!,
          /original conversation history is missing or changed/,
        );
        assert.equal(agents.queues.state(chat.id).paused, true);
      }
    } finally {
      await agents.shutdown();
      rmSync(root, { recursive: true, force: true });
    }
  });

test('history is checked again after asynchronous session loading', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-context-race-')),
    store = new ChatStore(root),
    chat = store.create(root),
    agents = new AgentService(store),
    stub = session(agents, chat.id);
  let release!: () => void;
  try {
    await agents.prompt(chat, 'Original task');
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (agents as unknown as { session: () => Promise<unknown> }).session = async () => {
      await gate;
      return stub;
    };
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.equal(agents.busy(chat.id), true);
    stub.messages.push({ role: 'user', content: 'Replaced branch during loading' });
    release();
    await flush();
    assert.deepEqual(stub.calls, ['Original task']);
    assert.match(agents.snapshot(chat).error!, /original conversation history/);
  } finally {
    release?.();
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

test('a limit reached by already-running archived work creates only a paused timer', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 1) });
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-limit-archive-race-')),
    store = new ChatStore(root),
    chat = store.create(root),
    agents = new AgentService(store),
    stub = session(agents, chat.id);
  let release!: () => void;
  try {
    const gate = new Promise<void>((resolve) => {
        release = resolve;
      }),
      originalPrompt = stub.prompt;
    stub.prompt = async (text) => {
      await gate;
      return originalPrompt(text);
    };
    const running = agents.prompt(chat, 'Original task');
    await flush();
    agents.setArchived(chat, true);
    release();
    await running;
    assert.equal(agents.snapshot(chat).limitRecovery?.automatic, false);
    t.mock.timers.tick(LIMIT_WAIT_MS);
    await flush();
    assert.deepEqual(stub.calls, ['Original task']);
  } finally {
    release?.();
    await agents.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});
