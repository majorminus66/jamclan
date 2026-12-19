import { API_BASE_URL, normalizeInviteCodeInput } from './config';
import type {
  ClanDetailPayload,
  ClanListItem,
  DeadlineMode,
  LeagueDetailPayload,
  LeagueListItem,
  LeagueRules,
  RoundDetail,
  RoundStatus,
  RoundWorkspacePayload,
  ScheduleApplyScope,
  SpotifyTrackSummary,
  User,
  VoteEntry,
} from './types';

export type JoinInviteResult =
  | { type: 'league'; league: LeagueDetailPayload['league']; alreadyMember: boolean }
  | { type: 'clan'; clan: ClanDetailPayload['clan']; alreadyMember: boolean };

const TOKEN_STORAGE_KEY = 'jamclan_auth_token';

export class ApiError extends Error {
  status: number;
  /** The full JSON error body, for endpoints that return extra fields (e.g. lockout info). */
  details: Record<string, unknown>;
  constructor(message: string, status: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    // Live game state: always hit the network (never the HTTP cache), so a reload (F5)
    // or revisit shows current submission/vote counts.
    cache: 'no-store',
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }

  return data as T;
}

export const api = {
  health() {
    return request<{
      ok: boolean;
      service: string;
      spotifyClientId: string | null;
      spotifySearchConfigured: boolean;
      googleClientId: string | null;
      googleAuthConfigured: boolean;
    }>('/api/health');
  },

  // Auth
  loginWithGoogle(credential: string) {
    return request<{ token: string; user: User }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    });
  },
  register(input: { username: string; displayName: string; password: string }) {
    return request<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  login(input: { username: string; password: string }) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  me() {
    return request<{ user: User }>('/api/auth/me');
  },
  updateProfile(input: { displayName?: string; avatarHue?: number }) {
    return request<{ user: User }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  // Clans
  listClans() {
    return request<{ clans: ClanListItem[] }>('/api/clans');
  },
  createClan(input: {
    name: string;
    description?: string;
    accentTheme?: string;
    fromLeagueId?: string;
  }) {
    return request<{ clan: ClanDetailPayload['clan'] }>('/api/clans', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  joinClan(inviteCode: string) {
    return request<{ clan: ClanDetailPayload['clan']; alreadyMember: boolean }>(
      '/api/clans/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode }),
      }
    );
  },
  getClan(clanId: string) {
    return request<ClanDetailPayload>(`/api/clans/${encodeURIComponent(clanId)}`);
  },
  updateClan(clanId: string, input: { name?: string; description?: string }) {
    return request<{ clan: ClanDetailPayload['clan'] }>(
      `/api/clans/${encodeURIComponent(clanId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },

  // Leagues
  listLeagues() {
    return request<{ leagues: LeagueListItem[] }>('/api/leagues');
  },
  createLeague(
    input: {
      name: string;
      description?: string;
      accentTheme?: string;
      clanId?: string | null;
      deadlineMode?: DeadlineMode;
      submissionDurationHours?: number;
      votingDurationHours?: number;
      breakBetweenRoundsHours?: number;
      firstRoundStartsAt?: string | null;
      rounds?: Array<{ prompt: string; description?: string }>;
    } & Partial<LeagueRules>
  ) {
    return request<{ league: LeagueDetailPayload['league'] }>('/api/leagues', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  joinLeague(inviteCode: string) {
    return request<{ league: LeagueDetailPayload['league']; alreadyMember: boolean }>(
      '/api/leagues/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode }),
      }
    );
  },
  async joinByInviteCode(
    rawInviteCode: string,
    preferredType: 'league' | 'clan' = 'league'
  ): Promise<JoinInviteResult> {
    const inviteCode = normalizeInviteCodeInput(rawInviteCode);
    try {
      return await request<JoinInviteResult>('/api/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode, preferredType }),
      });
    } catch (err) {
      if (
        !(err instanceof ApiError && err.status === 404 && err.message === 'Endpoint not found.')
      ) {
        throw err;
      }

      if (preferredType === 'clan') {
        try {
          const res = await this.joinClan(inviteCode);
          return { type: 'clan', clan: res.clan, alreadyMember: res.alreadyMember };
        } catch (clanErr) {
          if (!(clanErr instanceof ApiError && clanErr.status === 404)) throw clanErr;
          try {
            const res = await this.joinLeague(inviteCode);
            return { type: 'league', league: res.league, alreadyMember: res.alreadyMember };
          } catch (leagueErr) {
            if (leagueErr instanceof ApiError && leagueErr.status === 404) {
              throw new ApiError('No league or clan matched that invite code.', 404);
            }
            throw leagueErr;
          }
        }
      }

      try {
        const res = await this.joinLeague(inviteCode);
        return { type: 'league', league: res.league, alreadyMember: res.alreadyMember };
      } catch (leagueErr) {
        if (!(leagueErr instanceof ApiError && leagueErr.status === 404)) throw leagueErr;
        try {
          const res = await this.joinClan(inviteCode);
          return { type: 'clan', clan: res.clan, alreadyMember: res.alreadyMember };
        } catch (clanErr) {
          if (clanErr instanceof ApiError && clanErr.status === 404) {
            throw new ApiError('No league or clan matched that invite code.', 404);
          }
          throw clanErr;
        }
      }
    }
  },
  getLeague(leagueId: string) {
    return request<LeagueDetailPayload>(`/api/leagues/${encodeURIComponent(leagueId)}`);
  },
  updateLeague(
    leagueId: string,
    input: Partial<
      {
        name: string;
        description: string;
        accentTheme: string;
        deadlineMode: DeadlineMode;
        submissionDurationHours: number;
        votingDurationHours: number;
        breakBetweenRoundsHours: number;
        scheduleApplyScope: ScheduleApplyScope;
      } & LeagueRules
    >
  ) {
    return request<{ league: LeagueDetailPayload['league'] }>(
      `/api/leagues/${encodeURIComponent(leagueId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },
  deleteLeague(leagueId: string) {
    return request<{ deleted: boolean; id: string }>(
      `/api/leagues/${encodeURIComponent(leagueId)}`,
      {
        method: 'DELETE',
      }
    );
  },
  leaveLeague(leagueId: string) {
    return request<{ left: boolean; id: string }>(
      `/api/leagues/${encodeURIComponent(leagueId)}/leave`,
      {
        method: 'POST',
      }
    );
  },

  // Rounds
  getRound(roundId: string) {
    return request<RoundWorkspacePayload>(`/api/rounds/${encodeURIComponent(roundId)}`);
  },
  updateRound(
    roundId: string,
    input: Partial<{
      prompt: string;
      description: string;
      status: RoundStatus;
      opensAt: string | null;
      submissionDeadline: string | null;
      votingDeadline: string | null;
      spotifyPlaylistId: string | null;
      spotifyPlaylistUrl: string | null;
    }>
  ) {
    return request<{ round: RoundDetail }>(`/api/rounds/${encodeURIComponent(roundId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  // Submissions
  upsertSubmission(
    roundId: string,
    input: {
      slotIndex: number;
      spotifyTrackId: string;
      trackName: string;
      artistNames: string;
      albumName: string;
      albumArtUrl: string;
      durationMs: number;
      spotifyUrl: string;
      note: string;
      hideNoteUntilResults?: boolean;
    }
  ) {
    return request<{ submission: unknown; autoAdvancedTo?: RoundStatus | null }>(
      `/api/rounds/${encodeURIComponent(roundId)}/submission`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      }
    );
  },
  deleteSubmission(roundId: string, slotIndex: number) {
    return request<{ ok: boolean }>(
      `/api/rounds/${encodeURIComponent(roundId)}/submission/${slotIndex}`,
      {
        method: 'DELETE',
      }
    );
  },

  // Votes
  submitVotes(roundId: string, votes: VoteEntry[]) {
    return request<{
      ok: boolean;
      effectivePointBudget: number;
      effectiveDownvoteBudget: number;
      votes: VoteEntry[];
      autoAdvancedTo?: RoundStatus | null;
      nextRoundOpenedId?: string | null;
    }>(
      `/api/rounds/${encodeURIComponent(roundId)}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({ votes }),
      }
    );
  },

  // Spotify proxy
  searchSpotify(query: string) {
    return request<{ configured: boolean; tracks: SpotifyTrackSummary[]; warning?: string }>(
      `/api/spotify/search?q=${encodeURIComponent(query)}`
    );
  },
  resolveSpotifyTrack(input: string) {
    return request<{ track: SpotifyTrackSummary }>(
      `/api/spotify/resolve?input=${encodeURIComponent(input)}`
    );
  },
};
