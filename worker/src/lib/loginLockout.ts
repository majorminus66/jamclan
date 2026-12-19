/**
 * Per-username throttling for PIN/password sign-in.
 *
 * Policy: 5 failed attempts → locked for 1 hour; 5 more → locked for 24 hours (and every
 * further 5 → another 24 hours). A successful sign-in clears the record. Counters are forgiven
 * once 24 hours pass with no failures after the last failure or lockout ended.
 *
 * Attempts are *reserved* atomically before the PIN is checked, so a burst of parallel guesses
 * can't slip past the limit: the attempt that hits a threshold sets the lock in the same
 * statement, and every request after it is rejected without verifying anything.
 */

export const ATTEMPTS_PER_TIER = 5;
export const FIRST_LOCKOUT_MS = 60 * 60 * 1000;
export const REPEAT_LOCKOUT_MS = 24 * 60 * 60 * 1000;
export const FORGIVE_AFTER_MS = 24 * 60 * 60 * 1000;

export type AttemptReservation =
  | { allowed: true; failedCount: number; lockedUntil: number | null }
  | { allowed: false; lockedUntil: number };

export async function reserveLoginAttempt(
  db: D1Database,
  username: string,
  now: number = Date.now()
): Promise<AttemptReservation> {
  await db
    .prepare('INSERT OR IGNORE INTO login_attempts (username, failed_count) VALUES (?, 0)')
    .bind(username)
    .run();

  // Forgive stale history: nothing failed and no lock was active in the last 24 hours.
  await db
    .prepare(
      `UPDATE login_attempts SET failed_count = 0, locked_until = NULL
       WHERE username = ? AND failed_count > 0
         AND MAX(COALESCE(last_failed_at, 0), COALESCE(locked_until, 0)) <= ?`
    )
    .bind(username, now - FORGIVE_AFTER_MS)
    .run();

  // Count this attempt up front; the attempt that reaches a threshold also sets the lock.
  const reserved = await db
    .prepare(
      `UPDATE login_attempts SET
         failed_count = failed_count + 1,
         last_failed_at = ?1,
         locked_until = CASE
           WHEN (failed_count + 1) % ?2 = 0
             THEN ?1 + CASE WHEN failed_count + 1 > ?2 THEN ?3 ELSE ?4 END
           ELSE locked_until
         END
       WHERE username = ?5 AND (locked_until IS NULL OR locked_until <= ?1)
       RETURNING failed_count, locked_until`
    )
    .bind(now, ATTEMPTS_PER_TIER, REPEAT_LOCKOUT_MS, FIRST_LOCKOUT_MS, username)
    .first<{ failed_count: number; locked_until: number | null }>();

  if (reserved) {
    const lockedUntil =
      reserved.locked_until != null && reserved.locked_until > now ? reserved.locked_until : null;
    return { allowed: true, failedCount: reserved.failed_count, lockedUntil };
  }

  const row = await db
    .prepare('SELECT locked_until FROM login_attempts WHERE username = ?')
    .bind(username)
    .first<{ locked_until: number | null }>();
  return { allowed: false, lockedUntil: row?.locked_until ?? now + FIRST_LOCKOUT_MS };
}

export async function clearLoginAttempts(db: D1Database, username: string): Promise<void> {
  await db.prepare('DELETE FROM login_attempts WHERE username = ?').bind(username).run();
}

/** Failed attempts left before the next lockout, given the count after this attempt. */
export function attemptsRemaining(failedCount: number): number {
  const used = failedCount % ATTEMPTS_PER_TIER;
  return used === 0 ? 0 : ATTEMPTS_PER_TIER - used;
}

export function describeLockout(lockedUntil: number, now: number = Date.now()): string {
  const minutes = Math.max(1, Math.ceil((lockedUntil - now) / 60000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}
