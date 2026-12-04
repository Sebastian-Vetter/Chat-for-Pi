import { useEffect, useState } from 'react';
import { api, type LimitRecovery as Recovery } from './api';

export function recoveryCountdown(retryAt: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(retryAt) - now) / 1000));
  if (!Number.isFinite(seconds)) return 'Unavailable';
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}
export default function LimitRecovery({
  recovery,
  chatId,
  queuesEnabled = true,
}: {
  recovery?: Recovery;
  chatId?: string;
  queuesEnabled?: boolean;
}) {
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    setError('');
    if (!recovery) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recovery?.retryAt]);
  if (!recovery) return null;
  async function act(cancel: boolean) {
    if (!chatId || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(cancel ? `/chats/${chatId}/stop` : `/chats/${chatId}/queue`, {
        method: cancel ? 'POST' : 'PATCH',
        body: JSON.stringify(cancel ? {} : { paused: recovery!.automatic }),
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Recovery control failed');
    } finally {
      setBusy(false);
    }
  }
  const date = new Date(recovery.retryAt);
  return (
    <section className="limit-recovery" aria-label="Usage limit recovery">
      <div>
        <strong>
          {recovery.automatic
            ? 'Usage limit · automatic continuation scheduled'
            : 'Usage limit · automatic continuation paused'}
        </strong>
        <span className="limit-countdown" aria-live="off" aria-label="Estimated limit countdown">
          {recoveryCountdown(recovery.retryAt, now)}
        </span>
      </div>
      <p>
        Estimated retry: {Number.isFinite(date.getTime()) ? date.toLocaleString() : 'unavailable'}{' '}
        (5-hour wait, not a confirmed provider reset). Continue in the same conversation context,
        not by resending the original prompt.
      </p>
      {chatId ? (
        <div className="limit-recovery-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy || (!recovery.automatic && !queuesEnabled)}
            onClick={() => void act(false)}
          >
            {recovery.automatic ? 'Pause automatic continuation' : 'Enable automatic continuation'}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void act(true)}
          >
            Cancel continuation
          </button>
        </div>
      ) : (
        <p>The host manages automatic continuation.</p>
      )}
      {chatId && !queuesEnabled && (
        <p>
          Prompt queues are disabled. Re-enable them in Settings, then explicitly enable
          continuation here.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
