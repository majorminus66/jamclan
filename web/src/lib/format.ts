import type { DeadlineMode, RoundStatus } from './types';

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function avatarBackground(hue: number): string {
  const safeHue = Number.isFinite(hue) ? ((hue % 360) + 360) % 360 : 220;
  return `linear-gradient(135deg, hsl(${safeHue} 84% 88%), hsl(${(safeHue + 34) % 360} 78% 81%))`;
}

export function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return '';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatDeadline(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTimeRemaining(iso: string | null): string {
  if (!iso) return '';
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '';
  const diffMs = target - Date.now();
  if (diffMs <= 0) return 'Deadline reached';

  const totalMinutes = Math.max(1, Math.round(diffMs / 60000));
  if (totalMinutes < 60) {
    return `${totalMinutes}m left`;
  }

  const totalHours = Math.floor(diffMs / 3600000);
  if (totalHours < 48) {
    const mins = Math.floor((diffMs % 3600000) / 60000);
    if (totalHours < 6 && mins > 0) {
      return `${totalHours}h ${mins}m left`;
    }
    return `${Math.max(1, Math.round(diffMs / 3600000))}h left`;
  }

  const days = Math.floor(diffMs / 86400000);
  const remHours = Math.round((diffMs % 86400000) / 3600000);
  if (days >= 1 && remHours > 0 && remHours < 24) {
    return `${days}d ${remHours}h left`;
  }
  return `${days}d left`;
}

export function deadlineModeLabel(mode: DeadlineMode): string {
  switch (mode) {
    case 'steady':
      return 'Steady';
    case 'accelerated':
      return 'Accelerated';
    case 'speedy':
      return 'Speedy';
  }
}

export function formatDurationWindow(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'No break';
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  return `${hours} hr${hours === 1 ? '' : 's'}`;
}

export function phaseLabel(status: RoundStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'Upcoming';
    case 'SUBMITTING':
      return 'Submitting';
    case 'VOTING':
      return 'Voting';
    case 'RESULTS':
      return 'Results';
  }
}

/** "1 song", "2 songs" — simple English pluralization for counts in UI copy. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${Math.abs(count) === 1 ? singular : pluralForm}`;
}

/** Signed points label: "+4 pts", "-1 pt", "0 pts". */
export function signedPts(points: number): string {
  const sign = points > 0 ? '+' : '';
  return `${sign}${points} ${Math.abs(points) === 1 ? 'pt' : 'pts'}`;
}

/** Always one decimal place, e.g. 9 -> "9.0", 13.333 -> "13.3". */
export function oneDecimal(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(1);
}
