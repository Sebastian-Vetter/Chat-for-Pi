import { useEffect, useState } from 'react';
import { api } from './api';
interface EndpointStatus {
  configured: boolean;
  enabled: boolean;
  origin: string | null;
  viaEndpoint?: boolean;
}
export default function ServerEndpoint() {
  const [status, setStatus] = useState<EndpointStatus>();
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void api<EndpointStatus>('/endpoint')
      .then((value) => {
        if (!cancelled) setStatus(value);
      })
      .catch(() => {
        if (!cancelled)
          setError('Endpoint status unavailable. Check that the backend is up to date.');
      });
    return () => {
      cancelled = true;
    };
  }, []);
  async function toggle(enabled: boolean) {
    const message = enabled
      ? 'Enable the server endpoint? Anyone with its installation token has full owner access to this server, files and Pi tools. Use HTTPS and never share the token with participants.'
      : 'Disable the server endpoint and sign out all endpoint browsers? Active responses keep running. Re-enable from the local server or administrator console.';
    if (!window.confirm(message)) return;
    setWorking(true);
    setError('');
    try {
      setStatus(
        await api<EndpointStatus>('/endpoint', {
          method: 'PATCH',
          body: JSON.stringify({ enabled }),
        }),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Endpoint update failed');
    } finally {
      setWorking(false);
    }
  }
  return (
    <section aria-label="Server endpoint" className="server-endpoint-settings">
      <div className="setting-row">
        <div>
          <strong>Server endpoint</strong>
          <small>
            Optional owner access over HTTPS. Pi, files and history stay on that server. Separate
            from LAN sharing; the installation token grants full owner permissions.
          </small>
        </div>
        <input
          type="checkbox"
          aria-label="Enable server endpoint"
          checked={status?.enabled ?? false}
          disabled={!status?.configured || working}
          onChange={(event) => void toggle(event.target.checked)}
        />
      </div>
      {status && (
        <p>
          {status.configured
            ? status.enabled
              ? 'Endpoint enabled · sign-in required'
              : 'Endpoint disabled · connections signed out'
            : 'Not installed on this server. Prepare the optional deployment with Docker Compose:'}
        </p>
      )}
      {status && !status.configured && (
        <p>
          <code style={{ overflowWrap: 'anywhere' }}>
            npm run endpoint:install -- --domain chat.example.com
          </code>
        </p>
      )}
      {status?.origin && (
        <p>
          <a href={status.origin} target="_blank" rel="noreferrer">
            Open server sign-in ↗
          </a>
        </p>
      )}
      {status?.viaEndpoint && status.enabled && (
        <form method="post" action="/endpoint/logout">
          <button className="secondary-button">Sign out of server</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
