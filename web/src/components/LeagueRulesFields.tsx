import { Clock, FastForward, Zap } from 'lucide-react';
import type { DeadlineMode, ScheduleApplyScope } from '../lib/types';

export interface LeagueRulesDraft {
  songsPerRound: number;
  pointsPerRound: number;
  maxPointsPerSong: number;
  downvotesPerRound: number;
  maxDownvotesPerSong: number;
  requireAllDownvotes: boolean;
  deadlineMode: DeadlineMode;
  submissionDurationHours: number;
  votingDurationHours: number;
  breakBetweenRoundsHours: number;
  firstRoundStartsAt?: string;
  scheduleApplyScope?: ScheduleApplyScope;
}

interface LeagueRulesFieldsProps {
  idPrefix: string;
  value: LeagueRulesDraft;
  onChange: (next: LeagueRulesDraft) => void;
  showKickoffPicker?: boolean;
  showApplyScope?: boolean;
}

const PHASE_DAY_CHOICES = Array.from({ length: 14 }, (_, idx) => (idx + 1) * 24);
const BREAK_CHOICES = [0, 2, 6, 12, 24, 48, 72];

function formatPhaseHours(hours: number): string {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  return `${hours} hours`;
}

function formatBreakHours(hours: number): string {
  if (hours <= 0) return 'No break';
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  return `${hours} hours`;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const PACING_OPTIONS: Array<{
  mode: DeadlineMode;
  title: string;
  summary: string;
  icon: typeof Zap;
}> = [
  {
    mode: 'steady',
    title: 'Steady',
    summary:
      'Relaxed pace with unmoving deadlines. Playlists and results stay locked until each deadline arrives.',
    icon: Clock,
  },
  {
    mode: 'accelerated',
    title: 'Accelerated',
    summary:
      'Playlists and results release early once everyone finishes, while round deadlines stay put.',
    icon: FastForward,
  },
  {
    mode: 'speedy',
    title: 'Speedy',
    summary:
      'Playlists and results release early once everyone finishes, shifting upcoming deadlines forward.',
    icon: Zap,
  },
];

export function LeagueRulesFields({
  idPrefix,
  value,
  onChange,
  showKickoffPicker = false,
  showApplyScope = false,
}: LeagueRulesFieldsProps) {
  const submissionChoices = PHASE_DAY_CHOICES.includes(value.submissionDurationHours)
    ? PHASE_DAY_CHOICES
    : [...PHASE_DAY_CHOICES, value.submissionDurationHours].sort((a, b) => a - b);

  const votingChoices = PHASE_DAY_CHOICES.includes(value.votingDurationHours)
    ? PHASE_DAY_CHOICES
    : [...PHASE_DAY_CHOICES, value.votingDurationHours].sort((a, b) => a - b);

  const breakChoices = BREAK_CHOICES.includes(value.breakBetweenRoundsHours)
    ? BREAK_CHOICES
    : [...BREAK_CHOICES, value.breakBetweenRoundsHours].sort((a, b) => a - b);

  const updateUpvotes = (nextPoints: number) => {
    const pointsPerRound = Math.max(1, Math.min(50, nextPoints));
    const maxPointsPerSong = Math.max(1, Math.min(pointsPerRound, value.maxPointsPerSong));
    onChange({ ...value, pointsPerRound, maxPointsPerSong });
  };

  const updateDownvotes = (nextDownvotes: number) => {
    const downvotesPerRound = Math.max(0, Math.min(20, nextDownvotes));
    if (downvotesPerRound === 0) {
      onChange({
        ...value,
        downvotesPerRound: 0,
        maxDownvotesPerSong: 1,
        requireAllDownvotes: false,
      });
      return;
    }
    const maxDownvotesPerSong = Math.max(1, Math.min(downvotesPerRound, value.maxDownvotesPerSong));
    onChange({
      ...value,
      downvotesPerRound,
      maxDownvotesPerSong,
    });
  };

  const kickoffScheduled = Boolean(value.firstRoundStartsAt && value.firstRoundStartsAt.trim());

  return (
    <div className="stack-md">
      <div className="grid-3">
        <div className="field-group">
          <label htmlFor={`${idPrefix}-songs`} className="field-label">
            Songs / Round
          </label>
          <select
            id={`${idPrefix}-songs`}
            className="neu-select"
            value={value.songsPerRound}
            onChange={(e) => onChange({ ...value, songsPerRound: Number(e.target.value) })}
          >
            <option value={1}>1 song</option>
            <option value={2}>2 songs</option>
            <option value={3}>3 songs</option>
          </select>
        </div>

        <div className="field-group">
          <label htmlFor={`${idPrefix}-points`} className="field-label">
            Upvote Points / Voter
          </label>
          <input
            id={`${idPrefix}-points`}
            className="neu-input"
            type="number"
            min={1}
            max={50}
            value={value.pointsPerRound}
            onChange={(e) => updateUpvotes(clampInt(e.target.value, 1, 50, value.pointsPerRound))}
          />
        </div>

        <div className="field-group">
          <label htmlFor={`${idPrefix}-max-pts`} className="field-label">
            Max Upvotes / Song
          </label>
          <input
            id={`${idPrefix}-max-pts`}
            className="neu-input"
            type="number"
            min={1}
            max={value.pointsPerRound}
            value={value.maxPointsPerSong}
            onChange={(e) =>
              onChange({
                ...value,
                maxPointsPerSong: clampInt(e.target.value, 1, value.pointsPerRound, 1),
              })
            }
          />
        </div>
      </div>

      <div className="grid-2">
        <div className="field-group">
          <label htmlFor={`${idPrefix}-downvotes`} className="field-label">
            Downvote Points / Round (0 = off)
          </label>
          <input
            id={`${idPrefix}-downvotes`}
            className="neu-input"
            type="number"
            min={0}
            max={20}
            value={value.downvotesPerRound}
            onChange={(e) => updateDownvotes(clampInt(e.target.value, 0, 20, 0))}
          />
        </div>

        <div className="field-group">
          <label htmlFor={`${idPrefix}-max-down`} className="field-label">
            Max Downvotes / Song
          </label>
          <input
            id={`${idPrefix}-max-down`}
            className="neu-input"
            type="number"
            min={1}
            max={Math.max(1, value.downvotesPerRound)}
            disabled={value.downvotesPerRound === 0}
            value={value.downvotesPerRound === 0 ? 1 : value.maxDownvotesPerSong}
            onChange={(e) =>
              onChange({
                ...value,
                maxDownvotesPerSong: clampInt(
                  e.target.value,
                  1,
                  Math.max(1, value.downvotesPerRound),
                  1
                ),
              })
            }
          />
        </div>
      </div>

      <label
        htmlFor={`${idPrefix}-require-downvotes`}
        className={`toggle-row ${value.downvotesPerRound === 0 ? 'toggle-row-disabled' : ''}`}
      >
        <input
          id={`${idPrefix}-require-downvotes`}
          type="checkbox"
          className="toggle-checkbox"
          disabled={value.downvotesPerRound === 0}
          checked={value.downvotesPerRound > 0 && value.requireAllDownvotes}
          onChange={(e) => onChange({ ...value, requireAllDownvotes: e.target.checked })}
        />
        <span className="toggle-copy">
          <span className="toggle-title">Require spending all downvotes</span>
          <span className="toggle-subtitle">
            {value.downvotesPerRound === 0
              ? 'Enable downvote points above to configure required vs optional penalties.'
              : value.requireAllDownvotes
                ? 'Voters must assign every available downvote point before submitting (safely capped for tiny rounds).'
                : 'Downvotes are optional — voters can apply 0 up to their full downvote budget.'}
          </span>
        </span>
      </label>

      <div className="field-group">
        <span className="field-label">League Pacing</span>
        <div className="mode-selector-grid" role="group" aria-label="League Pacing">
          {PACING_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = value.deadlineMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                id={`${idPrefix}-mode-${opt.mode}`}
                className={`mode-option ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => onChange({ ...value, deadlineMode: opt.mode })}
              >
                <div className="mode-option-head">
                  <Icon size={15} />
                  <span>{opt.title}</span>
                </div>
                <p className="mode-option-desc">{opt.summary}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid-3">
        <div className="field-group">
          <label htmlFor={`${idPrefix}-sub-hours`} className="field-label">
            Submission Phase
          </label>
          <select
            id={`${idPrefix}-sub-hours`}
            className="neu-select"
            value={value.submissionDurationHours}
            onChange={(e) =>
              onChange({ ...value, submissionDurationHours: Number(e.target.value) })
            }
          >
            {submissionChoices.map((hours) => (
              <option key={hours} value={hours}>
                {formatPhaseHours(hours)}
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor={`${idPrefix}-vote-hours`} className="field-label">
            Voting Phase
          </label>
          <select
            id={`${idPrefix}-vote-hours`}
            className="neu-select"
            value={value.votingDurationHours}
            onChange={(e) =>
              onChange({ ...value, votingDurationHours: Number(e.target.value) })
            }
          >
            {votingChoices.map((hours) => (
              <option key={hours} value={hours}>
                {formatPhaseHours(hours)}
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor={`${idPrefix}-break-hours`} className="field-label">
            Break Between Rounds
          </label>
          <select
            id={`${idPrefix}-break-hours`}
            className="neu-select"
            value={value.breakBetweenRoundsHours}
            onChange={(e) =>
              onChange({ ...value, breakBetweenRoundsHours: Number(e.target.value) })
            }
          >
            {breakChoices.map((hours) => (
              <option key={hours} value={hours}>
                {formatBreakHours(hours)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {showKickoffPicker && (
        <div className="neu-inset stack-sm" style={{ padding: 14 }}>
          <label htmlFor={`${idPrefix}-kickoff-toggle`} className="row-gap" style={{ cursor: 'pointer' }}>
            <input
              id={`${idPrefix}-kickoff-toggle`}
              type="checkbox"
              className="toggle-checkbox"
              style={{ marginTop: 0 }}
              checked={kickoffScheduled}
              onChange={(e) => {
                if (e.target.checked) {
                  const tomorrow = new Date(Date.now() + 24 * 3_600_000);
                  const local = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000)
                    .toISOString()
                    .slice(0, 16);
                  onChange({ ...value, firstRoundStartsAt: local });
                } else {
                  onChange({ ...value, firstRoundStartsAt: '' });
                }
              }}
            />
            <span className="toggle-title">Schedule future League Kickoff</span>
          </label>
          {kickoffScheduled ? (
            <div className="field-group">
              <label htmlFor={`${idPrefix}-kickoff-at`} className="field-label">
                Round 1 Opens At
              </label>
              <input
                id={`${idPrefix}-kickoff-at`}
                className="neu-input"
                type="datetime-local"
                value={value.firstRoundStartsAt ?? ''}
                onChange={(e) => onChange({ ...value, firstRoundStartsAt: e.target.value })}
              />
            </div>
          ) : (
            <span className="toggle-subtitle">
              Round 1 opens immediately for submissions when you launch the league.
            </span>
          )}
        </div>
      )}

      {showApplyScope && (
        <div className="field-group">
          <label htmlFor={`${idPrefix}-apply-scope`} className="field-label">
            Apply Schedule Changes To
          </label>
          <select
            id={`${idPrefix}-apply-scope`}
            className="neu-select"
            value={value.scheduleApplyScope ?? 'upcoming'}
            onChange={(e) =>
              onChange({ ...value, scheduleApplyScope: e.target.value as ScheduleApplyScope })
            }
          >
            <option value="upcoming">Apply to upcoming rounds only (current round unchanged)</option>
            <option value="current">Apply to the current round (recalculate active phase)</option>
            <option value="all">Apply to everything (recalculate current &amp; queued rounds)</option>
          </select>
        </div>
      )}
    </div>
  );
}
