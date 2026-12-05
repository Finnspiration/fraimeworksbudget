interface ActivationRun {
  applied_at: string | null;
  undone_at: string | null;
}

// Activation is resolved separately from the limited recent-run history.
export function economicSyncMode(
  status: 'pending' | 'error' | 'success',
  activation: ActivationRun | null | undefined,
): 'loading' | 'error' | 'setup' | 'sync' {
  if (status === 'pending') return 'loading';
  if (status === 'error') return 'error';
  return activation?.applied_at && !activation.undone_at ? 'sync' : 'setup';
}