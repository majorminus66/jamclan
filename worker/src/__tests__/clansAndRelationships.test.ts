import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../index';
import type { Env } from '../types';
import { createSqliteD1 } from './sqliteD1';

describe('Live voting results, relationships persistence & clans', () => {
  let app: ReturnType<typeof createApp>;
  let env: Env;

  beforeEach(() => {
    app = createApp();
    env = {
      DB: createSqliteD1(),
      JWT_SECRET: 'test-jwt-secret',
      SPOTIFY_CLIENT_ID: '06d21013f8d24f409ce9a3d0236e2a15',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5173',
    };
  });

  async function api(path: string, init: RequestInit = {}, token?: string) {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const req = new Request(`http://127.0.0.1:8787${path}`, { ...init, headers });
    const res = await app.fetch(req, env);
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  async function registerUser(username: string, displayName: string) {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, displayName, password: 'password123' }),
    });
    expect(res.status).toBe(201);
    return {
      token: res.json.token as string,
      user: res.json.user as { id: string; displayName: string; username: string },
    };
  }

  function makeTrack(id: string, trackName: string) {
    return {
      slotIndex: 0,
      spotifyTrackId: id,
      trackName,
      artistNames: 'Artist ' + trackName,
      albumName: 'Album',
      albumArtUrl: '',
      durationMs: 210000,
      spotifyUrl: `https://open.spotify.com/track/${id}`,
      note: `Note for ${trackName}`,
    };
  }

  it('reveals anonymized live voting results after voting, tracks persistent fan/critic/ally/enemy across leagues, and powers clan stats', async () => {
    const u1 = await registerUser('maya', 'Maya');
    const u2 = await registerUser('leo', 'Leo');
    const u3 = await registerUser('sam', 'Sam');
    const u4 = await registerUser('noah', 'Noah');

    // Host creates League 1 with 1 round under steady pacing
    const l1Res = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Season One',
          songsPerRound: 1,
          pointsPerRound: 10,
          maxPointsPerSong: 6,
          downvotesPerRound: 2,
          maxDownvotesPerSong: 2,
          deadlineMode: 'steady',
          rounds: [{ prompt: 'Late Night Drive' }],
        }),
      },
      u1.token
    );
    expect(l1Res.status).toBe(201);
    const l1 = l1Res.json.league as { id: string; inviteCode: string };

    // Others join League 1
    for (const u of [u2, u3, u4]) {
      const joinRes = await api(
        '/api/leagues/join',
        { method: 'POST', body: JSON.stringify({ inviteCode: l1.inviteCode }) },
        u.token
      );
      expect(joinRes.status).toBe(200);
    }

    // Create a Clan from League 1 right away!
    const cCreateRes = await api(
      '/api/clans',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Turntable Clan',
          description: 'Friday night listeners',
          fromLeagueId: l1.id,
        }),
      },
      u1.token
    );
    expect(cCreateRes.status).toBe(201);
    const clan = cCreateRes.json.clan as { id: string; inviteCode: string };

    // Verify all 4 users are in the clan list
    const cListU2 = await api('/api/clans', {}, u2.token);
    expect((cListU2.json.clans as unknown[]).length).toBe(1);

    // Get League 1 Round 1
    const l1Detail = await api(`/api/leagues/${l1.id}`, {}, u1.token);
    const r1Id = (l1Detail.json.rounds as Array<{ id: string }>)[0].id;

    // Submit tracks
    const s1 = await api(`/api/rounds/${r1Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('trkMaya00001', 'Track Maya')) }, u1.token);
    const s2 = await api(`/api/rounds/${r1Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('trkLeo000002', 'Track Leo')) }, u2.token);
    const s3 = await api(`/api/rounds/${r1Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('trkSam000003', 'Track Sam')) }, u3.token);
    const s4 = await api(`/api/rounds/${r1Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('trkNoah00004', 'Track Noah')) }, u4.token);
    expect([s1.status, s2.status, s3.status, s4.status]).toEqual([200, 200, 200, 200]);

    // Move to VOTING
    const patchVote1 = await api(`/api/rounds/${r1Id}`, { method: 'PATCH', body: JSON.stringify({ status: 'VOTING' }) }, u1.token);
    expect(patchVote1.status).toBe(200);

    // Before voting, liveResults MUST be null!
    const preVoteView = await api(`/api/rounds/${r1Id}`, {}, u1.token);
    expect(preVoteView.json.hasVoted).toBe(false);
    expect(preVoteView.json.liveResults).toBeNull();

    const ballotTracks = preVoteView.json.ballotTracks as Array<{
      id: string;
      trackName: string;
      isOwnSubmission: boolean;
    }>;
    const byName = new Map(ballotTracks.map((t) => [t.trackName, t.id]));

    // Maya votes: loves Leo (+6), Sam (+4), downvotes Noah (-2) -> Maya's Biggest FanOf = Leo, Greatest CriticOf = Noah
    const v1 = await api(
      `/api/rounds/${r1Id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: byName.get('Track Leo')!, points: 6, comment: 'Fire!' },
            { submissionId: byName.get('Track Sam')!, points: 4 },
            { submissionId: byName.get('Track Noah')!, points: -2, comment: 'Too cheesy' },
          ],
        }),
      },
      u1.token
    );
    expect(v1.status).toBe(200);

    // Leo votes nearly identically on Sam (+5) & Noah (-2), plus Maya (+5) -> Leo is Maya's Ally AND Biggest Fan!
    const v2 = await api(
      `/api/rounds/${r1Id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: byName.get('Track Maya')!, points: 5 },
            { submissionId: byName.get('Track Sam')!, points: 5 },
            { submissionId: byName.get('Track Noah')!, points: -2 },
          ],
        }),
      },
      u2.token
    );
    expect(v2.status).toBe(200);

    // Noah votes opposite Maya on Maya (-2), loves Sam (+6), gives Leo (+4) -> Noah is Maya's Greatest Critic!
    const v4 = await api(
      `/api/rounds/${r1Id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: byName.get('Track Sam')!, points: 6 },
            { submissionId: byName.get('Track Leo')!, points: 4 },
            { submissionId: byName.get('Track Maya')!, points: -2 },
          ],
        }),
      },
      u4.token
    );
    expect(v4.status).toBe(200);

    // Check Maya's liveResults while still in VOTING!
    const postVoteMaya = await api(`/api/rounds/${r1Id}`, {}, u1.token);
    expect(postVoteMaya.json.hasVoted).toBe(true);
    const live = postVoteMaya.json.liveResults as Array<{
      trackName: string;
      totalPoints: number;
      submitterUserId?: string;
      voters?: unknown;
      isOwnSubmission: boolean;
      anonymousComments: Array<{ points: number; comment: string; isMyVote: boolean }>;
    }>;
    expect(Array.isArray(live)).toBe(true);
    expect(live.length).toBe(4);
    expect(live[0].submitterUserId).toBeUndefined();
    expect(live[0].voters).toBeUndefined();
    const trackLeoLive = live.find((r) => r.trackName === 'Track Leo')!;
    expect(trackLeoLive.totalPoints).toBe(10); // 6 from Maya + 4 from Noah
    expect(trackLeoLive.anonymousComments).toEqual([
      { points: 6, comment: 'Fire!', isMyVote: true },
    ]);

    // Sam hasn't voted yet -> liveResults MUST still be null for Sam!
    const preVoteSam = await api(`/api/rounds/${r1Id}`, {}, u3.token);
    expect(preVoteSam.json.hasVoted).toBe(false);
    expect(preVoteSam.json.liveResults).toBeNull();

    // Sam votes opposing Maya/Leo: gives Maya (+4), Leo (-2), Noah (+6)
    const v3 = await api(
      `/api/rounds/${r1Id}/votes`,
      {
        method: 'PUT',
        body: JSON.stringify({
          votes: [
            { submissionId: byName.get('Track Noah')!, points: 6 },
            { submissionId: byName.get('Track Maya')!, points: 4 },
            { submissionId: byName.get('Track Leo')!, points: -2 },
          ],
        }),
      },
      u3.token
    );
    expect(v3.status).toBe(200);

    // Host reveals results -> completes League 1 -> triggers relationship stats calculation!
    await env.DB.prepare('UPDATE rounds SET voting_deadline = ? WHERE id = ?').bind('2020-01-01T00:00:00.000Z', r1Id).run();
    await api(`/api/rounds/${r1Id}`, {}, u1.token);

    const l1Finished = await api(`/api/leagues/${l1.id}`, {}, u1.token);
    expect(l1Finished.json.isCompleted).toBe(true);
    const rels1 = l1Finished.json.myRelationships as {
      thisLeague: {
        biggestFan: { displayName: string; points: number } | null;
        greatestCritic: { displayName: string; points: number } | null;
        biggestFanOf: { displayName: string; points: number } | null;
        greatestCriticOf: { displayName: string; points: number } | null;
        topAlly: { displayName: string } | null;
        topEnemy: { displayName: string } | null;
      };
      allTime: {
        leaguesCount: number;
        biggestFan: { displayName: string; points: number } | null;
        greatestCritic: { displayName: string; points: number } | null;
      };
    };
    expect(rels1.thisLeague.biggestFan?.displayName).toBe('Leo');
    expect(rels1.thisLeague.biggestFan?.points).toBe(5);
    expect(rels1.thisLeague.greatestCritic?.displayName).toBe('Noah');
    expect(rels1.thisLeague.greatestCritic?.points).toBe(-2);
    expect(rels1.thisLeague.biggestFanOf?.displayName).toBe('Leo');
    expect(rels1.thisLeague.greatestCriticOf?.displayName).toBe('Noah');
    expect(rels1.allTime.leaguesCount).toBe(1);

    // Host launches League 2 directly from the Clan -> all 4 members auto-enrolled!
    const l2Res = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Season Two',
          clanId: clan.id,
          songsPerRound: 1,
          pointsPerRound: 10,
          maxPointsPerSong: 6,
          downvotesPerRound: 2,
          maxDownvotesPerSong: 2,
          deadlineMode: 'speedy',
          rounds: [{ prompt: 'Morning Coffee' }],
        }),
      },
      u1.token
    );
    expect(l2Res.status).toBe(201);
    const l2 = l2Res.json.league as { id: string; clanId: string };
    expect(l2.clanId).toBe(clan.id);

    const l2Detail = await api(`/api/leagues/${l2.id}`, {}, u2.token);
    expect(l2Detail.status).toBe(200);
    expect((l2Detail.json.members as unknown[]).length).toBe(4);
    const r2Id = (l2Detail.json.rounds as Array<{ id: string }>)[0].id;

    // Submit tracks in Season Two -> auto-advances to VOTING under speedy mode!
    await api(`/api/rounds/${r2Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('s2maya000001', 'M2')) }, u1.token);
    await api(`/api/rounds/${r2Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('s2leo0000002', 'L2')) }, u2.token);
    await api(`/api/rounds/${r2Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('s2sam0000003', 'S2')) }, u3.token);
    const lastSub = await api(`/api/rounds/${r2Id}/submission`, { method: 'PUT', body: JSON.stringify(makeTrack('s2noah000004', 'N2')) }, u4.token);
    expect(lastSub.json.autoAdvancedTo).toBe('VOTING');

    const r2MayaView = await api(`/api/rounds/${r2Id}`, {}, u1.token);
    const r2Tracks = r2MayaView.json.ballotTracks as Array<{ id: string; trackName: string }>;
    const r2Map = new Map(r2Tracks.map((t) => [t.trackName, t.id]));

    // Maya, Leo, Sam, Noah cast votes in Season Two
    await api(`/api/rounds/${r2Id}/votes`, { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: r2Map.get('L2')!, points: 6 }, { submissionId: r2Map.get('S2')!, points: 4 }, { submissionId: r2Map.get('N2')!, points: -2 }] }) }, u1.token);
    await api(`/api/rounds/${r2Id}/votes`, { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: r2Map.get('M2')!, points: 6 }, { submissionId: r2Map.get('S2')!, points: 4 }, { submissionId: r2Map.get('N2')!, points: -2 }] }) }, u2.token);
    await api(`/api/rounds/${r2Id}/votes`, { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: r2Map.get('M2')!, points: 5 }, { submissionId: r2Map.get('S2')!, points: 0 }, { submissionId: r2Map.get('N2')!, points: 5 }, { submissionId: r2Map.get('L2')!, points: -2 }] }) }, u3.token);
    const lastVote = await api(`/api/rounds/${r2Id}/votes`, { method: 'PUT', body: JSON.stringify({ votes: [{ submissionId: r2Map.get('S2')!, points: 6 }, { submissionId: r2Map.get('L2')!, points: 4 }, { submissionId: r2Map.get('M2')!, points: -2 }] }) }, u4.token);
    expect(lastVote.json.autoAdvancedTo).toBe('RESULTS');

    // Check League 2 cumulative relationships -> leaguesCount should now be 2, Leo points to Maya = 5 + 6 = 11!
    const l2Finished = await api(`/api/leagues/${l2.id}`, {}, u1.token);
    expect(l2Finished.json.isCompleted).toBe(true);
    const rels2 = l2Finished.json.myRelationships as {
      allTime: {
        leaguesCount: number;
        biggestFan: { displayName: string; points: number } | null;
        greatestCritic: { displayName: string; points: number } | null;
        topAlly: { displayName: string } | null;
        topEnemy: { displayName: string } | null;
      };
    };
    expect(rels2.allTime.leaguesCount).toBe(2);
    expect(rels2.allTime.biggestFan?.displayName).toBe('Leo');
    expect(rels2.allTime.biggestFan?.points).toBe(11);
    expect(rels2.allTime.greatestCritic?.displayName).toBe('Noah');
    expect(rels2.allTime.greatestCritic?.points).toBe(-4);
    expect(rels2.allTime.topAlly?.displayName).toBe('Leo');
    expect(rels2.allTime.topEnemy?.displayName).toBe('Noah');

    // Check Clan Detail stats across both Season One and Season Two
    const clanDetail = await api(`/api/clans/${clan.id}`, {}, u1.token);
    expect(clanDetail.status).toBe(200);
    const summary = clanDetail.json.summary as { totalLeagues: number; completedLeagues: number; completedRounds: number };
    expect(summary).toEqual({ totalLeagues: 2, completedLeagues: 2, completedRounds: 2 });

    const highlights = clanDetail.json.highlights as {
      mostPoints: { displayName: string; value: number };
      mostLeagueVictories: { displayName: string; value: number };
      mostRoundVictories: { displayName: string; value: number };
      mostDownvotesReceived: { displayName: string; value: number };
    };
    expect(highlights.mostPoints.displayName).toBe('Sam'); // Season 1 (15 pts) + Season 2 (14 pts) = 29 pts
    expect(highlights.mostPoints.value).toBe(29);
    expect(highlights.mostLeagueVictories.displayName).toBe('Sam');
    expect(highlights.mostLeagueVictories.value).toBe(2);
    expect(highlights.mostRoundVictories.value).toBe(2);
    expect(highlights.mostDownvotesReceived.displayName).toBe('Noah'); // -2 x 2 voters x 2 seasons = 8
    expect(highlights.mostDownvotesReceived.value).toBe(8);
  });

  it('joins either a clan or a league through POST /api/join and normalizes invite links, spaces, and invisible characters', async () => {
    const host = await registerUser('hostuser', 'Host User');
    const joinerA = await registerUser('joinera', 'Joiner A');
    const joinerB = await registerUser('joinerb', 'Joiner B');

    const clanRes = await api(
      '/api/clans',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Triple Alliance',
          description: 'Test clan',
        }),
      },
      host.token
    );
    expect(clanRes.status).toBe(201);
    const clan = clanRes.json.clan as { id: string; inviteCode: string };

    const leagueRes = await api(
      '/api/leagues',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Autumn Cuts',
        }),
      },
      host.token
    );
    expect(leagueRes.status).toBe(201);
    const league = leagueRes.json.league as { id: string; inviteCode: string };
    expect(clan.inviteCode).not.toBe(league.inviteCode);

    // User 2 joins the clan via /api/join even with preferredType: 'league', spaces, hyphens, lowercase, and zero-width char
    const messyClanCode = ` ${clan.inviteCode.slice(0, 3).toLowerCase()}-${clan.inviteCode.slice(3).toLowerCase()}\u200B `;
    const joinClanViaUniversal = await api(
      '/api/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode: messyClanCode, preferredType: 'league' }),
      },
      joinerA.token
    );
    expect(joinClanViaUniversal.status).toBe(200);
    expect(joinClanViaUniversal.json.type).toBe('clan');
    expect(joinClanViaUniversal.json.alreadyMember).toBe(false);
    expect((joinClanViaUniversal.json.clan as { id: string }).id).toBe(clan.id);

    // User 2 joins again with full invite URL
    const rejoinClanViaUrl = await api(
      '/api/join',
      {
        method: 'POST',
        body: JSON.stringify({
          inviteCode: `https://majorminus66.github.io/jamclan/#/?join=${clan.inviteCode}`,
        }),
      },
      joinerA.token
    );
    expect(rejoinClanViaUrl.status).toBe(200);
    expect(rejoinClanViaUrl.json.type).toBe('clan');
    expect(rejoinClanViaUrl.json.alreadyMember).toBe(true);

    // User 3 joins the league via /api/join even with preferredType: 'clan'
    const joinLeagueViaUniversal = await api(
      '/api/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode: league.inviteCode, preferredType: 'clan' }),
      },
      joinerB.token
    );
    expect(joinLeagueViaUniversal.status).toBe(200);
    expect(joinLeagueViaUniversal.json.type).toBe('league');
    expect(joinLeagueViaUniversal.json.alreadyMember).toBe(false);
    expect((joinLeagueViaUniversal.json.league as { id: string }).id).toBe(league.id);

    // User 3 joins again -> alreadyMember true
    const rejoinLeague = await api(
      '/api/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode: league.inviteCode }),
      },
      joinerB.token
    );
    expect(rejoinLeague.status).toBe(200);
    expect(rejoinLeague.json.type).toBe('league');
    expect(rejoinLeague.json.alreadyMember).toBe(true);

    // Invalid code returns 404
    const invalidRes = await api(
      '/api/join',
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode: 'ZZZZZZ' }),
      },
      joinerA.token
    );
    expect(invalidRes.status).toBe(404);
    expect(invalidRes.json.error).toBe('No league or clan matched that invite code.');

    // Direct /api/clans/join and /api/leagues/join also accept pasted invite URLs and spaces
    const directClanJoin = await api(
      '/api/clans/join',
      {
        method: 'POST',
        body: JSON.stringify({
          inviteCode: `https://majorminus66.github.io/jamclan/#/?join=${clan.inviteCode.toLowerCase()}`,
        }),
      },
      joinerB.token
    );
    expect(directClanJoin.status).toBe(200);
    expect(directClanJoin.json.alreadyMember).toBe(false);

    const directLeagueJoin = await api(
      '/api/leagues/join',
      {
        method: 'POST',
        body: JSON.stringify({
          inviteCode: ` ${league.inviteCode.slice(0, 2)} ${league.inviteCode.slice(2)} `,
        }),
      },
      joinerA.token
    );
    expect(directLeagueJoin.status).toBe(200);
    expect(directLeagueJoin.json.alreadyMember).toBe(false);
  });
});

