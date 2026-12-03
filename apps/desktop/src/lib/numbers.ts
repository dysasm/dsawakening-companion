/**
 * Parse a typed number. A blank draft means "nothing to commit", not zero;
 * committing zero on blur would silently wipe a saved value.
 */
export function parseNumberDraft(draft: string): number | null {
  const trimmed = draft.replace(/[,\s\u00a0\u202f]/g, '');
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Object.is(parsed, -0) ? 0 : parsed;
}

/** The 64-bit-id equivalent of {@link parseNumberDraft}. */
export function parseBigNumberDraft(draft: string): bigint | null {
  const trimmed = draft.replace(/[,\s\u00a0\u202f]/g, '');
  if (!/^\d+$/.test(trimmed)) return null;
  return BigInt(trimmed);
}

/**
 * Clamp a number draft for commit. A reference limit is an observation, not a
 * game rule: when the saved value is already above it, the value itself is the
 * effective ceiling so a blur cannot pull it down. `null` means "nothing to
 * commit" (an unchanged value or an invalid draft).
 */
export function clampNumberDraft(parsed: number, current: number, min: number, max?: number): number | null {
  if (!Number.isFinite(parsed)) return null;
  let next = Math.trunc(parsed);
  if (Object.is(next, -0)) next = 0;
  if (next < min) next = min;
  const ceiling = max === undefined ? Number.MAX_SAFE_INTEGER : Math.max(max, current);
  if (next > ceiling) next = ceiling;
  return next === current ? null : next;
}

/** The 64-bit-id equivalent of {@link clampNumberDraft}. */
export function clampBigNumberDraft(parsed: bigint, current: bigint, min: bigint, max: bigint): bigint | null {
  let next = parsed;
  if (next < min) next = min;
  const ceiling = max > current ? max : current;
  if (next > ceiling) next = ceiling;
  return next === current ? null : next;
}
