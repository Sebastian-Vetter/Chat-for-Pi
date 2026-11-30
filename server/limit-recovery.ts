export const LIMIT_WAIT_MS = 5 * 60 * 60 * 1000;
export const CONTINUE_PROMPT =
  'Continue the interrupted task from the last completed point in this conversation. Review the existing messages, tool results and current workspace state first. Do not restart the original task or repeat completed actions. Preserve pending approvals and ask for clarification if the exact next step is uncertain.';
export interface RecoveryCheckpoint {
  historyHash: string;
  sessionFile?: string;
}
export interface LimitRecovery {
  id: string;
  retryAt: string;
  automatic: boolean;
  resumeQueue: boolean;
  model?: string;
  actorId?: string;
  actorGrant?: string;
  checkpoint?: RecoveryCheckpoint;
}
export function isProviderLimit(error: string) {
  // Deliberately exclude context, billing/auth failures and local queue/tool errors.
  if (
    /context.{0,30}(?:limit|length|window)|insufficient_quota|billing|payment|required credits|invalid.{0,12}(?:key|token)|unauthori[sz]ed|queue limit|tool.*limit/i.test(
      error,
    )
  )
    return false;
  return /(?:\b429\b|rate[_ -]?limit|usage[_ -]?limit|(?:you(?:'|’)ve|you have) (?:hit|reached) (?:your|the) (?:usage )?limit|quota (?:exceeded|exhausted)|too many requests)/i.test(
    error,
  );
}
export function publicRecovery(recovery?: LimitRecovery) {
  return recovery ? { retryAt: recovery.retryAt, automatic: recovery.automatic } : undefined;
}
