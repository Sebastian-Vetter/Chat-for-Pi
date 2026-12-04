import type { DisplayArtifact } from './artifact-types';

export interface Chat {
  shared?: boolean;
  archived?: boolean;
  pinned?: boolean;
  folder?: string;
  approvalMode?: boolean;
  plan?: { text: string; status: 'pending' | 'running' | 'done' }[];
  planRevision?: number;
  subagentsEnabled?: boolean;
  id: string;
  title: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
}
export interface Message {
  role: string;
  text: string;
  toolName?: string;
  isError?: boolean;
  artifact?: DisplayArtifact;
}
export interface ActivityEvent {
  id: string;
  type: 'agent' | 'tool' | 'test';
  label: string;
  status: 'running' | 'passed' | 'failed' | 'stopped' | 'interrupted';
  timestamp: string;
  durationMs?: number;
  detail?: string;
}
export interface QueuedPrompt {
  id: string;
  text: string;
  model?: string;
  timestamp: string;
}
export interface LimitRecovery {
  retryAt: string;
  automatic: boolean;
}
export interface Snapshot {
  chat: Chat;
  approvals?: { id: string; tool: string; input: unknown; cwd: string; createdAt: string }[];
  queue?: QueuedPrompt[];
  queuePaused?: boolean;
  limitRecovery?: LimitRecovery;
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null };
  contextStale?: boolean;
  events?: ActivityEvent[];
  messages: Message[];
  busy: boolean;
  tool?: string;
  error?: string;
  model?: string;
}
export interface QueueSettings {
  queuesEnabled: boolean;
  revision: number;
}
export interface Config {
  version: string;
  defaultCwd: string;
  usageProviders?: string[];
  models: { key: string; name: string; provider: string }[];
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body;
}
