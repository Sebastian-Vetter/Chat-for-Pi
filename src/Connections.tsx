import { useEffect, useState } from 'react';
import { api } from './api';

interface State {
  revision: number;
  mcpServers: Record<string, { enabled?: boolean; url?: string; command?: string }>;
  sessions?: { chatId: string; tools: string[] }[];
}
const example = {
  docs: {
    url: 'https://example.com/mcp',
    enabled: false,
    headers: { Authorization: 'Bearer ${DOCS_TOKEN}' },
    description: 'Search product documentation',
  },
};
export default function Connections() {
  const [state, setState] = useState<State>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    try {
      const value = await api<State>('/connections');
      setState(value);
      setDraft(JSON.stringify(value.mcpServers, null, 2));
      setError('');
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let cancelled = false;
    void api<State>('/connections')
      .then((value) => {
        if (!cancelled) {
          setState(value);
          setDraft(JSON.stringify(value.mcpServers, null, 2));
        }
      })
      .catch((error) => {
        if (!cancelled) setError(String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <details className="connections-settings">
      <summary>Connections · MCP servers</summary>
      <p>
        Owner-managed connectors for private conversations. Every MCP tool/resource call asks for
        approval. Shared conversations do not load these connectors; trusted Pi tools still run with
        host permissions.
      </p>
      {state && (
        <ul>
          {Object.entries(state.mcpServers).map(([name, config]) => (
            <li key={name}>
              <strong>{name}</strong> <span>{config.enabled ? 'Configured' : 'Disabled'}</span>
            </li>
          ))}
        </ul>
      )}
      {state && !Object.keys(state.mcpServers).length && <p>No connectors configured.</p>}
      {!!state?.sessions?.length && (
        <p>
          {state.sessions.reduce((count, session) => count + session.tools.length, 0)} tool
          registrations across loaded private sessions. This is not a connection health check.
        </p>
      )}
      <label htmlFor="mcp-config">Server configuration (JSON)</label>
      <textarea
        id="mcp-config"
        aria-label="MCP server configuration"
        value={draft}
        disabled={!state || busy}
        onChange={(event) => setDraft(event.target.value)}
        spellCheck={false}
      />
      <p>
        HTTP: url. Local stdio: command and args array. Each server needs enabled: true/false. Use
        environment references in headers/env, never literal secrets, credentials in URLs/args, or
        !commands. Stdio servers execute trusted code with the server account's permissions. OAuth
        sign-in and MCP Apps are not available here.
      </p>
      <div className="shared-actions">
        <button
          className="secondary-button"
          disabled={busy || !state}
          onClick={() => {
            if (
              !draft.trim() ||
              draft.trim() === '{}' ||
              window.confirm('Replace this unsaved draft with a disabled example?')
            )
              setDraft(JSON.stringify(example, null, 2));
          }}
        >
          Example
        </button>
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => {
            if (
              !state ||
              draft === JSON.stringify(state.mcpServers, null, 2) ||
              window.confirm('Discard unsaved connection changes and reload?')
            )
              void load();
          }}
        >
          Reload
        </button>
        <button
          className="secondary-button"
          disabled={busy || !state || draft === JSON.stringify(state.mcpServers, null, 2)}
          onClick={async () => {
            if (!state) return;
            try {
              const mcpServers: unknown = JSON.parse(draft);
              if (
                !window.confirm(
                  'Save these trusted MCP servers? Enabled servers connect on the next private prompt and may execute local programs or contact external services. Running work is not interrupted; further calls on old connections are blocked.',
                )
              )
                return;
              setBusy(true);
              const next = await api<State>('/connections', {
                method: 'PATCH',
                body: JSON.stringify({ revision: state.revision, mcpServers }),
              });
              setState(next);
              setDraft(JSON.stringify(next.mcpServers, null, 2));
              setError('');
              setNotice(
                'Saved. Connections load on the next private prompt. Every call requires approval.',
              );
            } catch (error) {
              setError(String(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          Save connections
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
