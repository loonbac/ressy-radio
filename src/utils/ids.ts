let fallbackCounter = 0;

/**
 * Create a unique identifier with an optional prefix.
 * Uses crypto.randomUUID() when available; falls back to a counter-based scheme.
 */
export function createId(prefix?: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${++fallbackCounter}-${Math.random().toString(36).slice(2, 9)}`;

  return prefix ? `${prefix}-${uuid}` : uuid;
}
