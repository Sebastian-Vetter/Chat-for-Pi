import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createMcpExtension,
  createToolSearchExtension,
  type ExtensionFactory,
  type McpServerConfig,
  type McpTransportFactory,
} from '@earendil-works/pi-coding-agent';
import type { ChatRecord } from './store.js';
import type { Approvals } from './approvals.js';

export interface ConnectionsState {
  revision: number;
  mcpServers: Record<string, McpServerConfig>;
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function validateConnections(value: unknown): Record<string, McpServerConfig> {
  if (!object(value) || Object.keys(value).length > 20 || JSON.stringify(value).length > 40000)
    throw new Error('Choose up to 20 MCP servers (40 KB maximum)');
  const result: Record<string, McpServerConfig> = Object.create(null);
  const names = new Set<string>();
  for (const [name, config] of Object.entries(value)) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/.test(name) ||
      names.has(name.replaceAll('-', '_')) ||
      !object(config)
    )
      throw new Error('Invalid or colliding MCP server name');
    names.add(name.replaceAll('-', '_'));
    const allowed = ['url', 'command', 'args', 'env', 'headers', 'enabled', 'description'];
    if (
      Object.keys(config).some((key) => !allowed.includes(key)) ||
      typeof config.enabled !== 'boolean'
    )
      throw new Error(
        'Each server needs enabled: true/false; only url, command, args, env, headers and description are supported',
      );
    if (
      config.description !== undefined &&
      (typeof config.description !== 'string' || config.description.length > 300)
    )
      throw new Error('Description must be up to 300 characters');
    if (config.url !== undefined) {
      if (
        typeof config.url !== 'string' ||
        config.url.length > 2000 ||
        config.command !== undefined ||
        config.args !== undefined ||
        config.env !== undefined
      )
        throw new Error('Choose HTTP or stdio, not both');
      const url = new URL(config.url);
      if (
        (url.protocol !== 'https:' &&
          !(
            url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
          )) ||
        url.username ||
        url.password ||
        url.hash ||
        url.search
      )
        throw new Error(
          'Use HTTPS (HTTP only on loopback), without credentials, query or fragment',
        );
    } else if (
      typeof config.command !== 'string' ||
      !config.command ||
      config.command.length > 1000 ||
      /[\n\r\0]/.test(config.command) ||
      config.headers !== undefined ||
      (config.args !== undefined &&
        (!Array.isArray(config.args) ||
          config.args.length > 100 ||
          config.args.some(
            (arg) => typeof arg !== 'string' || arg.length > 2000 || /[\0\r\n]/.test(arg),
          )))
    )
      throw new Error('Stdio needs one executable and a bounded args array, not a shell command');
    for (const key of ['headers', 'env']) {
      if (
        config[key] !== undefined &&
        (!object(config[key]) ||
          Object.keys(config[key]).length > 30 ||
          Object.entries(config[key]).some(
            ([name, value]) =>
              !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name) ||
              typeof value !== 'string' ||
              !/^(?:Bearer )?\$\{[a-zA-Z_][a-zA-Z0-9_]*\}$/.test(value),
          ))
      )
        throw new Error(
          'Use environment references such as ${TOKEN} or Bearer ${TOKEN}, never literal secrets or !commands',
        );
    }
    result[name] = {
      ...structuredClone(config),
      exposure: 'deferred',
      timeout: 30,
    } as McpServerConfig;
  }
  return result;
}
export class Connections {
  private state: ConnectionsState = { revision: 0, mcpServers: {} };
  readonly file: string;
  constructor(directory: string) {
    this.file = join(directory, 'connections.json');
    if (existsSync(this.file)) {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'));
      if (!Number.isSafeInteger(saved.revision) || saved.revision < 0)
        throw new Error('Invalid connections settings');
      this.state = { revision: saved.revision, mcpServers: validateConnections(saved.mcpServers) };
    }
  }
  read(): ConnectionsState {
    const state = structuredClone(this.state);
    for (const config of Object.values(state.mcpServers)) {
      delete config.exposure;
      delete config.timeout;
    }
    return state;
  }
  update(revision: unknown, servers: unknown) {
    if (revision !== this.state.revision)
      throw new Error('Connections changed; reload before saving');
    const next = { revision: this.state.revision + 1, mcpServers: validateConnections(servers) };
    const persisted = structuredClone(next);
    for (const config of Object.values(persisted.mcpServers)) {
      delete config.exposure;
      delete config.timeout;
    }
    writeFileSync(this.file + '.tmp', JSON.stringify(persisted, null, 2), { mode: 0o600 });
    renameSync(this.file + '.tmp', this.file);
    this.state = next;
    return this.read();
  }
  extensions(
    record: ChatRecord,
    approvals: Approvals,
    createTransport?: McpTransportFactory,
  ): ExtensionFactory[] {
    if (record.shared) return [];
    const state = this.state;
    return [
      createToolSearchExtension(),
      createMcpExtension({
        loadConfig: () => ({
          servers: Object.entries(state.mcpServers).map(([name, config]) => ({
            name,
            config: structuredClone(config),
            source: this.file,
            scope: 'global',
          })),
          errors: [],
          autoEnableCodemode: false,
        }),
        logPath: join(this.file, '..', 'mcp.log'),
        createTransport,
        openUrl: () => {
          throw new Error(
            'Interactive MCP OAuth is not available in the web host; use environment credentials',
          );
        },
        updateConfig: () => {
          throw new Error('Manage connections in web Settings');
        },
      }),
      (pi) => {
        pi.on('tool_call', async (event, ctx) => {
          if (
            !event.toolName.startsWith('mcp__') &&
            !['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'].includes(
              event.toolName,
            )
          )
            return;
          try {
            if (this.state.revision !== state.revision)
              throw new Error('Connections changed; start a new prompt before using them');
            const input = structuredClone(event.input);
            await approvals.guard(
              { ...record, approvalMode: true },
              event.toolName,
              input,
              ctx.signal,
            );
            if (this.state.revision !== state.revision || record.shared || ctx.signal?.aborted)
              throw new Error('Connection access changed or execution cancelled');
            for (const key of Object.keys(event.input))
              delete (event.input as Record<string, unknown>)[key];
            Object.assign(event.input, input);
          } catch (error) {
            return { block: true, reason: (error as Error).message, terminate: true };
          }
        });
      },
    ];
  }
}
