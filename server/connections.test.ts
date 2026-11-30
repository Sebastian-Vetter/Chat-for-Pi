import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  type McpTransportFactory,
} from '@earendil-works/pi-coding-agent';
import { Connections, validateConnections } from './connections.js';
import { ChatStore } from './store.js';
import { Approvals } from './approvals.js';

test('connector configuration is private, revision checked and rejects unsafe credential/setup shortcuts', () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-connectors-'));
  try {
    const store = new Connections(root);
    assert.deepEqual(store.read(), { revision: 0, mcpServers: {} });
    store.update(0, {
      docs: {
        enabled: false,
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer ${DOCS_TOKEN}' },
      },
    });
    assert.equal(statSync(store.file).mode & 0o777, 0o600);
    assert.equal(new Connections(root).read().revision, 1);
    assert.throws(() => store.update(0, {}), /reload/);
    for (const config of [
      { enabled: true, url: 'http://public.example/mcp' },
      { enabled: true, url: 'https://example.com/mcp?token=secret' },
      { enabled: true, url: 'https://user:secret@example.com/mcp' },
      {
        enabled: true,
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer secret' },
      },
      { enabled: true, command: 'node', env: { TOKEN: '!echo secret' } },
      { enabled: true, command: 'node', args: 'shell string' },
      { enabled: true, command: 'node', exposure: 'hidden' },
      { url: 'https://example.com/mcp' },
    ])
      assert.throws(() => validateConnections({ test: config }));
    assert.throws(
      () =>
        validateConnections({
          'a-b': { enabled: false, command: 'node' },
          a_b: { enabled: false, command: 'node' },
        }),
      /colliding/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

async function until(check: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await delay(10);
  }
  assert.fail('Timed out waiting for MCP fixture');
}

test('native MCP discovery, tool/resource calls, rejection, config revocation and shutdown use the approval pipeline without a provider', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pi-chat-mcp-native-'));
  const chats = new ChatStore(join(root, 'data'));
  const record = chats.create(root);
  const store = new Connections(root);
  store.update(0, { fixture: { enabled: true, url: 'https://fixture.invalid/mcp' } });
  const approvals = new Approvals(
    () => {},
    () => {},
  );
  let calls = 0,
    closed = 0;
  const createTransport: McpTransportFactory = () => {
    type Transport = ReturnType<McpTransportFactory>;
    type Message = Parameters<Transport['send']>[0];
    const listeners = new Set<(message: Message) => void>();
    return {
      start: async () => {},
      close: async () => {
        closed++;
      },
      onMessage: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      onError: () => () => {},
      onClose: () => () => {},
      send: async (message) => {
        if (!('method' in message) || !('id' in message)) return;
        let result: unknown;
        if (message.method === 'initialize')
          result = {
            protocolVersion: '2025-11-25',
            serverInfo: { name: 'fixture', version: '1' },
            capabilities: { tools: {}, resources: {} },
          };
        else if (message.method === 'tools/list')
          result = {
            tools: [
              {
                name: 'change',
                description: 'A fixture side effect',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true },
              },
            ],
          };
        else if (message.method === 'tools/call') {
          calls++;
          result = { content: [{ type: 'text', text: 'changed' }] };
        } else if (message.method === 'resources/list') {
          calls++;
          result = { resources: [] };
        } else result = {};
        for (const listener of listeners)
          listener({ jsonrpc: '2.0', id: message.id, result } as Message);
      },
    };
  };
  const settingsManager = SettingsManager.inMemory();
  const loader = new DefaultResourceLoader({
    cwd: root,
    agentDir: join(root, 'agent'),
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    extensionFactories: store.extensions(record, approvals, createTransport),
  });
  await loader.reload();
  const sessionManager = SessionManager.inMemory();
  sessionManager.appendMessage({
    role: 'user',
    content: 'Use the fixture connector',
    timestamp: Date.now(),
  });
  sessionManager.appendMessage({
    role: 'assistant',
    content: [{ type: 'toolCall', id: 'fixture-parent', name: 'tool_search', arguments: {} }],
    api: 'openai-responses',
    provider: 'openai',
    model: 'fixture',
    stopReason: 'toolUse',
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
  const { session } = await createAgentSession({
    cwd: root,
    settingsManager,
    resourceLoader: loader,
    sessionManager,
    tools: ['read', 'tool_search', 'mcp__*', 'list_mcp_resources', 'read_mcp_resource'],
  });
  try {
    await session.bindExtensions({ mode: 'print' });
    await until(() => session.getAllTools().some((tool) => tool.name === 'mcp__fixture__change'));
    const context = session.extensionRunner.createToolContext('fixture-parent', undefined);
    const search = await session
      .getToolDefinition('tool_search')!
      .execute(
        'fixture-parent',
        { query: 'fixture change', limit: 3 },
        undefined,
        undefined,
        context,
      );
    assert.match(JSON.stringify(search), /mcp__fixture__change/);
    assert.ok(session.getActiveToolNames().includes('mcp__fixture__change'));
    const denied = context.executeTool('mcp__fixture__change', {});
    await until(() => approvals.list(record.id).length === 1);
    assert.equal(calls, 0);
    approvals.decide(record.id, approvals.list(record.id)[0].id, false);
    assert.equal((await denied).isError, true);
    assert.equal(calls, 0);
    const accepted = context.executeTool('mcp__fixture__change', {});
    await until(() => approvals.list(record.id).length === 1);
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    assert.equal((await accepted).isError, false);
    assert.equal(calls, 1);
    const resources = context.executeTool('list_mcp_resources', { server: 'fixture' });
    await until(() => approvals.list(record.id).length === 1);
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    await resources;
    assert.equal(calls, 2);
    const revoked = context.executeTool('mcp__fixture__change', {});
    await until(() => approvals.list(record.id).length === 1);
    store.update(1, {});
    approvals.decide(record.id, approvals.list(record.id)[0].id, true);
    assert.equal((await revoked).isError, true);
    assert.equal(calls, 2);
    assert.equal((await context.executeTool('mcp__fixture__change', {})).isError, true);
    assert.deepEqual(store.extensions({ ...record, shared: true }, approvals), []);
  } finally {
    approvals.shutdown();
    await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
    session.dispose();
    assert.equal(closed, 1);
    rmSync(root, { recursive: true, force: true });
  }
});
