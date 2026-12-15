import { describe, expect, it } from 'vitest';
import {
  computeEffectiveDownvoteBudget,
  computeEffectivePointBudget,
  computeLeagueLeaderboard,
  computeLiveRoundResults,
  computeRoundResults,
  validateBallot,
} from '../lib/scoring';
import type { LeagueMemberRow, RoundRow, SubmissionRow, VoteRow } from '../types';

describe('scoring & ballot validation', () => {
  const rules = {
    pointsPerRound: 10,
    maxPointsPerSong: 5,
    downvotesPerRound: 1,
    maxDownvotesPerSong: 1,
    requireAllDownvotes: false,
  };

  const submissions = [
    { id: 'sub-a', user_id: 'user-a' },
    { id: 'sub-b', user_id: 'user-b' },
    { id: 'sub-c', user_id: 'user-c' },
    { id: 'sub-d', user_id: 'user-d' },
  ];

  it('computes effective budget for small leagues', () => {
    expect(computeEffectivePointBudget(rules, 1)).toBe(5);
    expect(computeEffectivePointBudget(rules, 2)).toBe(10);
    expect(computeEffectivePointBudget(rules, 5)).toBe(10);
    expect(computeEffectivePointBudget(rules, 0)).toBe(0);
  });

  it('computes effective downvote budget safely for small leagues', () => {
    const requiredRules = {
      pointsPerRound: 10,
      maxPointsPerSong: 5,
      downvotesPerRound: 3,
      maxDownvotesPerSong: 2,
      requireAllDownvotes: true,
    };
    expect(computeEffectiveDownvoteBudget(requiredRules, 0)).toBe(0);
    expect(computeEffectiveDownvoteBudget(requiredRules, 1)).toBe(0);
    expect(computeEffectiveDownvoteBudget(requiredRules, 2)).toBe(0);
    expect(computeEffectiveDownvoteBudget(requiredRules, 3)).toBe(2);
    expect(computeEffectiveDownvoteBudget(requiredRules, 4)).toBe(3);

    const optionalRules = { ...requiredRules, requireAllDownvotes: false };
    expect(computeEffectiveDownvoteBudget(optionalRules, 1)).toBe(2);
    expect(computeEffectiveDownvoteBudget(optionalRules, 2)).toBe(3);
  });

  it('rejects self-voting', () => {
    const res = validateBallot({
      rules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-a', points: 5 },
        { submissionId: 'sub-b', points: 5 },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/own track/i);
  });

  it('rejects exceeding max points per song or underspending budget', () => {
    const tooHigh = validateBallot({
      rules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-b', points: 6 },
        { submissionId: 'sub-c', points: 4 },
      ],
    });
    expect(tooHigh.ok).toBe(false);
    expect(tooHigh.error).toMatch(/at most 5/i);

    const underspent = validateBallot({
      rules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-b', points: 4 },
        { submissionId: 'sub-c', points: 3 },
      ],
    });
    expect(underspent.ok).toBe(false);
    expect(underspent.error).toMatch(/Spend all 10 upvote points/);
  });

  it('enforces downvote rules and accepts valid full ballot', () => {
    const badDownvote = validateBallot({
      rules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-b', points: 5 },
        { submissionId: 'sub-c', points: 5 },
        { submissionId: 'sub-d', points: -2 },
      ],
    });
    expect(badDownvote.ok).toBe(false);

    const valid = validateBallot({
      rules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-b', points: 5, comment: 'Absolute banger' },
        { submissionId: 'sub-c', points: 5 },
        { submissionId: 'sub-d', points: -1, comment: 'Overplayed' },
      ],
    });
    expect(valid.ok).toBe(true);
    expect(valid.entries).toHaveLength(3);
  });

  it('supports multi-point downvotes, caps per song, and optional vs required spending', () => {
    const multiRules = {
      pointsPerRound: 10,
      maxPointsPerSong: 6,
      downvotesPerRound: 3,
      maxDownvotesPerSong: 2,
      requireAllDownvotes: true,
    };

    const tooManyOnOne = validateBallot({
      rules: multiRules,
      voterUserId: 'user-a',
      submissions,
      entries: [
        { submissionId: 'sub-b', points: 6 },
        { submissionId: 'sub-c', points: 4 },
        { submissionId: 'sub-d', points: -3 },
      ],
    });
    expect(tooManyOnOne.ok).toBe(false);

    const fiveSubs = [...submissions, { id: 'sub-e', user_id: 'user-e' }];

    const tooManyTotal = validateBallot({
      rules: multiRules,
      voterUserId: 'user-a',
      submissions: fiveSubs,
      entries: [
        { submissionId: 'sub-b', points: 6 },
        { submissionId: 'sub-c', points: 4 },
        { submissionId: 'sub-d', points: -2 },
        { submissionId: 'sub-e', points: -2 },
      ],
    });
    expect(tooManyTotal.ok).toBe(false);

    const underspentDownvotes = validateBallot({
      rules: multiRules,
      voterUserId: 'user-a',
      submissions: fiveSubs,
      entries: [
        { submissionId: 'sub-b', points: 6 },
        { submissionId: 'sub-c', points: 4 },
        { submissionId: 'sub-d', points: -2 },
      ],
    });
    expect(underspentDownvotes.ok).toBe(false);

    const requiredDownvotesMet = validateBallot({
      rules: multiRules,
      voterUserId: 'user-a',
      submissions: fiveSubs,
      entries: [
        { submissionId: 'sub-b', points: 6 },
        { submissionId: 'sub-c', points: 4 },
        { submissionId: 'sub-d', points: -2 },
        { submissionId: 'sub-e', points: -1 },
      ],
    });
    expect(requiredDownvotesMet.ok).toBe(true);
    expect(requiredDownvotesMet.effectiveDownvoteBudget).toBe(3);
  });

  it('computes round rankings and cumulative leaderboard with awards', () => {
    const members: LeagueMemberRow[] = [
      { league_id: 'l1', user_id: 'u1', role: 'host', joined_at: '', display_name: 'Maya', username: 'maya', avatar_hue: 330 },
      { league_id: 'l1', user_id: 'u2', role: 'member', joined_at: '', display_name: 'Leo', username: 'leo', avatar_hue: 205 },
      { league_id: 'l1', user_id: 'u3', role: 'member', joined_at: '', display_name: 'Sam', username: 'sam', avatar_hue: 272 },
    ];

    const rounds: RoundRow[] = [
      {
        id: 'r1',
        league_id: 'l1',
        round_number: 1,
        prompt: 'Midnight Drive',
        description: '',
        status: 'RESULTS',
        opens_at: null,
        submission_deadline: null,
        voting_deadline: null,
        spotify_playlist_id: null,
        spotify_playlist_url: null,
        created_at: '',
        updated_at: '',
      },
    ];

    const roundSubs: SubmissionRow[] = [
      {
        id: 's1', round_id: 'r1', user_id: 'u1', slot_index: 0, spotify_track_id: 't1',
        track_name: 'Nightcall', artist_names: 'Kavinsky', album_name: 'OutRun',
        album_art_url: '', duration_ms: 258000, spotify_url: 'https://open.spotify.com/track/t1',
        note: 'Classic', ballot_order: 0, created_at: '', updated_at: '',
      },
      {
        id: 's2', round_id: 'r1', user_id: 'u2', slot_index: 0, spotify_track_id: 't2',
        track_name: 'Midnight City', artist_names: 'M83', album_name: 'Hurry Up',
        album_art_url: '', duration_ms: 243000, spotify_url: 'https://open.spotify.com/track/t2',
        note: '', ballot_order: 1, created_at: '', updated_at: '',
      },
    ];

    const roundVotes: VoteRow[] = [
      { id: 'v1', round_id: 'r1', voter_user_id: 'u2', submission_id: 's1', points: 5, comment: 'Essential', updated_at: '' },
      { id: 'v2', round_id: 'r1', voter_user_id: 'u3', submission_id: 's1', points: 4, comment: '', updated_at: '' },
      { id: 'v3', round_id: 'r1', voter_user_id: 'u1', submission_id: 's2', points: 5, comment: 'Sax solo!', updated_at: '' },
      { id: 'v4', round_id: 'r1', voter_user_id: 'u3', submission_id: 's2', points: -2, comment: 'Too obvious', updated_at: '' },
    ];

    const ranked = computeRoundResults(roundSubs, roundVotes, members);
    expect(ranked[0].trackName).toBe('Nightcall');
    expect(ranked[0].totalPoints).toBe(9);
    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].totalPoints).toBe(3);
    expect(ranked[1].downvotes).toBe(2);

    const { standings, awards } = computeLeagueLeaderboard(rounds, roundSubs, roundVotes, members);
    expect(standings[0].displayName).toBe('Maya');
    expect(standings[0].roundWins).toBe(1);
    expect(awards.crowdPleaser?.trackName).toBe('Nightcall');
    expect(awards.polarizingPick?.trackName).toBe('Midnight City');
    expect(awards.biggestFan?.totalPointsGiven).toBe(5);
  });

  it('applies Music League round tie-breakers: total voters, then highest single vote, then true tie', () => {
    const members: LeagueMemberRow[] = [
      { league_id: 'l1', user_id: 'u1', role: 'host', joined_at: '', display_name: 'Alice', username: 'alice', avatar_hue: 10 },
      { league_id: 'l1', user_id: 'u2', role: 'member', joined_at: '', display_name: 'Bob', username: 'bob', avatar_hue: 60 },
      { league_id: 'l1', user_id: 'u3', role: 'member', joined_at: '', display_name: 'Cara', username: 'cara', avatar_hue: 120 },
      { league_id: 'l1', user_id: 'u4', role: 'member', joined_at: '', display_name: 'Dan', username: 'dan', avatar_hue: 180 },
      { league_id: 'l1', user_id: 'u5', role: 'member', joined_at: '', display_name: 'Eve', username: 'eve', avatar_hue: 240 },
    ];

    const subs: SubmissionRow[] = [
      {
        id: 's-many-voters', round_id: 'r1', user_id: 'u1', slot_index: 0, spotify_track_id: 't1',
        track_name: 'Alpha Crowd', artist_names: 'A', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t1', note: '', ballot_order: 0, created_at: '', updated_at: '',
      },
      {
        id: 's-high-single', round_id: 'r1', user_id: 'u2', slot_index: 0, spotify_track_id: 't2',
        track_name: 'Beta Bomb', artist_names: 'B', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t2', note: '', ballot_order: 1, created_at: '', updated_at: '',
      },
      {
        id: 's-tie-a', round_id: 'r1', user_id: 'u3', slot_index: 0, spotify_track_id: 't3',
        track_name: 'Gamma Same One', artist_names: 'C', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t3', note: '', ballot_order: 2, created_at: '', updated_at: '',
      },
      {
        id: 's-tie-b', round_id: 'r1', user_id: 'u4', slot_index: 0, spotify_track_id: 't4',
        track_name: 'Delta Same Two', artist_names: 'D', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t4', note: '', ballot_order: 3, created_at: '', updated_at: '',
      },
    ];

    // All 4 tracks total 6 points:
    // s-many-voters: 3 voters (+2, +2, +2), highest single = 2 -> #1 (more voters)
    // s-high-single: 2 voters (+5, +1), highest single = 5 -> #2 (same voters as #3/#4, beats on highest single vote)
    // s-tie-a: 2 voters (+4, +2), highest single = 4 -> tied #3
    // s-tie-b: 2 voters (+4, +2), highest single = 4 -> tied #3
    const votes: VoteRow[] = [
      { id: 'v1', round_id: 'r1', voter_user_id: 'u2', submission_id: 's-many-voters', points: 2, comment: '', updated_at: '' },
      { id: 'v2', round_id: 'r1', voter_user_id: 'u3', submission_id: 's-many-voters', points: 2, comment: '', updated_at: '' },
      { id: 'v3', round_id: 'r1', voter_user_id: 'u4', submission_id: 's-many-voters', points: 2, comment: '', updated_at: '' },

      { id: 'v4', round_id: 'r1', voter_user_id: 'u1', submission_id: 's-high-single', points: 5, comment: '', updated_at: '' },
      { id: 'v5', round_id: 'r1', voter_user_id: 'u5', submission_id: 's-high-single', points: 1, comment: '', updated_at: '' },

      { id: 'v6', round_id: 'r1', voter_user_id: 'u1', submission_id: 's-tie-a', points: 4, comment: 'Strong pick', updated_at: '' },
      { id: 'v7', round_id: 'r1', voter_user_id: 'u2', submission_id: 's-tie-a', points: 2, comment: '', updated_at: '' },

      { id: 'v8', round_id: 'r1', voter_user_id: 'u1', submission_id: 's-tie-b', points: 4, comment: '', updated_at: '' },
      { id: 'v9', round_id: 'r1', voter_user_id: 'u2', submission_id: 's-tie-b', points: 2, comment: '', updated_at: '' },
    ];

    const ranked = computeRoundResults(subs, votes, members);
    expect(ranked.map((r) => [r.submissionId, r.rank, r.isTied, r.tieBreakerReason])).toEqual([
      ['s-many-voters', 1, false, 'more_voters'],
      ['s-high-single', 2, false, 'highest_single_vote'],
      ['s-tie-b', 3, true, 'tied'],
      ['s-tie-a', 3, true, 'tied'],
    ]);

    // Season leaderboard tie-breaker: total points, then total voters
    const roundRow: RoundRow = {
      id: 'r1', league_id: 'l1', round_number: 1, prompt: 'Tie test', description: '',
      status: 'RESULTS', opens_at: null, submission_deadline: null, voting_deadline: null,
      spotify_playlist_id: null, spotify_playlist_url: null, created_at: '', updated_at: '',
    };
    const { standings } = computeLeagueLeaderboard([roundRow], subs, votes, members);
    // u1 (Alice) has 6 pts & 3 voters -> #1 ('more_voters')
    // u2 (Bob), u3 (Cara), u4 (Dan) have 6 pts & 2 voters -> all tied at rank #2 ('tied')
    expect(standings[0].userId).toBe('u1');
    expect(standings[0].rank).toBe(1);
    expect(standings[0].tieBreakerReason).toBe('more_voters');
    expect(standings[1].rank).toBe(2);
    expect(standings[2].rank).toBe(2);
    expect(standings[3].rank).toBe(2);
    expect(standings[1].isTied).toBe(true);
    expect(standings[4].userId).toBe('u5');
    expect(standings[4].rank).toBe(5);

    // Anonymized live results strips submitter and voter PII while keeping own pick & comments
    const live = computeLiveRoundResults(subs, votes, members, 'u1');
    expect(live).toHaveLength(4);
    expect('submitterUserId' in live[0]).toBe(false);
    expect('voters' in live[0]).toBe(false);
    expect(live[0].isOwnSubmission).toBe(true);
    expect(live[1].isOwnSubmission).toBe(false);
    expect(live[1].myPoints).toBe(5);
    expect(live[3].anonymousComments).toEqual([
      { points: 4, comment: 'Strong pick', isMyVote: true },
    ]);
  });

  it('hides submission comments during live voting when hide_note_until_results is set, and reveals them in final results', () => {
    const members: LeagueMemberRow[] = [
      { league_id: 'l1', user_id: 'u1', role: 'host', joined_at: '', display_name: 'Alice', username: 'alice', avatar_hue: 10 },
      { league_id: 'l1', user_id: 'u2', role: 'member', joined_at: '', display_name: 'Bob', username: 'bob', avatar_hue: 60 },
    ];
    const subs: SubmissionRow[] = [
      {
        id: 's-visible', round_id: 'r1', user_id: 'u1', slot_index: 0, spotify_track_id: 't1',
        track_name: 'Open Comment Track', artist_names: 'Artist 1', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t1', note: 'Visible now', hide_note_until_results: 0, ballot_order: 0, created_at: '', updated_at: '',
      },
      {
        id: 's-hidden', round_id: 'r1', user_id: 'u2', slot_index: 0, spotify_track_id: 't2',
        track_name: 'Deferred Comment Track', artist_names: 'Artist 2', album_name: '', album_art_url: '', duration_ms: 1000,
        spotify_url: 'https://open.spotify.com/track/t2', note: 'Reveal at end', hide_note_until_results: 1, ballot_order: 1, created_at: '', updated_at: '',
      },
    ];
    const votes: VoteRow[] = [
      { id: 'v1', round_id: 'r1', voter_user_id: 'u1', submission_id: 's-hidden', points: 5, comment: '', updated_at: '' },
      { id: 'v2', round_id: 'r1', voter_user_id: 'u2', submission_id: 's-visible', points: 3, comment: '', updated_at: '' },
    ];

    const liveForAlice = computeLiveRoundResults(subs, votes, members, 'u1');
    expect(liveForAlice.find((r) => r.submissionId === 's-visible')?.note).toBe('Visible now');
    expect(liveForAlice.find((r) => r.submissionId === 's-visible')?.noteHiddenUntilResults).toBe(false);
    expect(liveForAlice.find((r) => r.submissionId === 's-hidden')?.note).toBe('');
    expect(liveForAlice.find((r) => r.submissionId === 's-hidden')?.noteHiddenUntilResults).toBe(false);

    const liveForBob = computeLiveRoundResults(subs, votes, members, 'u2');
    expect(liveForBob.find((r) => r.submissionId === 's-hidden')?.note).toBe('');
    expect(liveForBob.find((r) => r.submissionId === 's-hidden')?.noteHiddenUntilResults).toBe(true);

    const finalResults = computeRoundResults(subs, votes, members);
    expect(finalResults.find((r) => r.submissionId === 's-visible')?.note).toBe('Visible now');
    expect(finalResults.find((r) => r.submissionId === 's-hidden')?.note).toBe('Reveal at end');
  });
});
