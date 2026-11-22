export const AUTO_SYNC_PRESET_MINUTES = [5, 15, 30, 60, 360, 1440] as const;

/**
 * Normalizes custom or preset auto-sync interval minutes.
 * Returns 0 if auto-sync is explicitly disabled (<= 0), otherwise clamps to [1, 10080] minutes (max 7 days).
 */
export function resolveAutoSyncIntervalMinutes(
  intervalMinutes?: number | null,
  customMinutes?: number | null
): number {
  const raw = Number(intervalMinutes ?? 60);
  if (raw === -1) {
    const custom = Number(customMinutes ?? 0);
    if (!Number.isFinite(custom) || custom <= 0) return 0;
    return Math.min(10080, Math.max(1, Math.round(custom)));
  }
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(10080, Math.max(1, Math.round(raw)));
}

export function isPresetSyncInterval(minutes?: number | null): boolean {
  if (minutes == null) return true;
  return (AUTO_SYNC_PRESET_MINUTES as readonly number[]).includes(Number(minutes));
}

export function formatSyncIntervalLabel(minutes: number): string {
  if (!minutes || minutes <= 0) return 'Disabled (Manual Only)';
  if (minutes < 60) return `Every ${minutes} min`;
  if (minutes === 60) return 'Every 1 hour';
  if (minutes % 60 === 0 && minutes < 1440) return `Every ${minutes / 60} hours`;
  if (minutes === 1440) return 'Once daily (24h)';
  return `Every ${minutes} min`;
}
