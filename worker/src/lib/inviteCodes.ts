import { generateInviteCode } from './crypto';

export function normalizeInviteCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let candidate = raw.trim();
  const match = /[?&#]join=([^&#\s]+)/i.exec(candidate);
  if (match) {
    try {
      candidate = decodeURIComponent(match[1]);
    } catch {
      candidate = match[1];
    }
  }
  return candidate.replace(/[\s\u200B-\u200D\uFEFF-]+/g, '').toUpperCase();
}

export async function generateUniqueInviteCode(db: D1Database, length = 6): Promise<string> {
  let inviteCode = generateInviteCode(length);
  for (let attempt = 0; attempt < 10; attempt++) {
    const clash = await db
      .prepare(
        `SELECT 1 AS hit FROM leagues WHERE invite_code = ?
         UNION ALL
         SELECT 1 AS hit FROM groups WHERE invite_code = ?
         LIMIT 1`
      )
      .bind(inviteCode, inviteCode)
      .first();
    if (!clash) break;
    inviteCode = generateInviteCode(length);
  }
  return inviteCode;
}
