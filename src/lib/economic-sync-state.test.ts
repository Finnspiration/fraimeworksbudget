import { describe, expect, it } from 'vitest';
import { economicSyncMode } from './economic-sync-state';

describe('e-conomic activation independent of recent sync history', () => {
  it('keeps an older applied transition in sync mode after subsequent nightly runs', () => {
    expect(economicSyncMode('success', {
      applied_at: '2026-11-27T14:00:00Z',
      undone_at: null,
    })).toBe('sync');
  });

  it('allows initial setup only after confirming there is no active transition', () => {
    expect(economicSyncMode('success', null)).toBe('setup');
  });

  it('does not allow setup while activation is loading or failed', () => {
    expect(economicSyncMode('pending', undefined)).toBe('loading');
    expect(economicSyncMode('error', undefined)).toBe('error');
  });

  it('does not treat a restored transition as active', () => {
    expect(economicSyncMode('success', {
      applied_at: '2026-11-27T14:00:00Z',
      undone_at: '2026-11-28T14:00:00Z',
    })).toBe('setup');
  });
});