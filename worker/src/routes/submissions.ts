import { Hono } from 'hono';
import { generateId } from '../lib/crypto';
import { checkEarlyAdvance, syncRoundDeadline } from '../lib/deadlines';
import { getAuthUser, requireAuth } from '../middleware/auth';
import type { AppVariables, Env, LeagueRow, RoundRow, SubmissionRow } from '../types';

const submissions = new Hono<{ Bindings: Env; Variables: AppVariables }>();

submissions.use('*', requireAuth);

submissions.put('/:roundId/submission', async (c) => {
  const user = getAuthUser(c);
  const roundId = c.req.param('roundId');

  let round = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
  if (!round) {
    return c.json({ error: 'Round not found.' }, 404);
  }

  const member = await c.env.DB.prepare(
    'SELECT role FROM league_members WHERE league_id = ? AND user_id = ?'
  )
    .bind(round.league_id, user.id)
    .first();
  if (!member) {
    return c.json({ error: 'You are not a member of this league.' }, 403);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(round.league_id)
    .first<LeagueRow>();
  if (!league) {
    return c.json({ error: 'League not found.' }, 404);
  }

  round = await syncRoundDeadline(c.env.DB, round, league);

  if (round.status !== 'SUBMITTING') {
    return c.json({ error: 'Submissions are closed for this round.' }, 400);
  }

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }
  const input = body as Record<string, unknown>;

  const slotIndex = Number.isInteger(Number(input.slotIndex)) ? Number(input.slotIndex) : 0;
  if (slotIndex < 0 || slotIndex >= league.songs_per_round) {
    return c.json(
      { error: `Invalid submission slot (this league allows ${league.songs_per_round} song(s) per round).` },
      400
    );
  }

  const spotifyTrackId =
    typeof input.spotifyTrackId === 'string' ? input.spotifyTrackId.trim() : '';
  const trackName = typeof input.trackName === 'string' ? input.trackName.trim().slice(0, 140) : '';
  const artistNames =
    typeof input.artistNames === 'string' ? input.artistNames.trim().slice(0, 160) : '';
  const albumName = typeof input.albumName === 'string' ? input.albumName.trim().slice(0, 140) : '';
  const albumArtUrl =
    typeof input.albumArtUrl === 'string' ? input.albumArtUrl.trim().slice(0, 300) : '';
  const durationMs = Number.isFinite(Number(input.durationMs))
    ? Math.max(0, Math.round(Number(input.durationMs)))
    : 0;
  const spotifyUrl =
    typeof input.spotifyUrl === 'string' && input.spotifyUrl.trim()
      ? input.spotifyUrl.trim().slice(0, 300)
      : `https://open.spotify.com/track/${spotifyTrackId}`;
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 280) : '';
  const hideNoteUntilResults = input.hideNoteUntilResults ? 1 : 0;

  if (!/^[A-Za-z0-9]{10,40}$/.test(spotifyTrackId) || !trackName || !artistNames) {
    return c.json({ error: 'Please select a valid Spotify track.' }, 400);
  }

  // Check duplicate track in this round (different user or different slot)
  const duplicate = await c.env.DB.prepare(
    'SELECT id, user_id, slot_index FROM submissions WHERE round_id = ? AND spotify_track_id = ?'
  )
    .bind(roundId, spotifyTrackId)
    .first<Pick<SubmissionRow, 'id' | 'user_id' | 'slot_index'>>();

  if (duplicate && (duplicate.user_id !== user.id || duplicate.slot_index !== slotIndex)) {
    return c.json(
      { error: 'Someone already picked that track for this round — choose another song!' },
      409
    );
  }

  const existingSlot = await c.env.DB.prepare(
    'SELECT id, created_at FROM submissions WHERE round_id = ? AND user_id = ? AND slot_index = ?'
  )
    .bind(roundId, user.id, slotIndex)
    .first<{ id: string; created_at: string }>();

  const now = new Date().toISOString();
  const id = existingSlot?.id ?? generateId();

  if (existingSlot) {
    await c.env.DB.prepare(
      `UPDATE submissions
       SET spotify_track_id = ?, track_name = ?, artist_names = ?, album_name = ?,
           album_art_url = ?, duration_ms = ?, spotify_url = ?, note = ?,
           hide_note_until_results = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        spotifyTrackId,
        trackName,
        artistNames,
        albumName,
        albumArtUrl,
        durationMs,
        spotifyUrl,
        note,
        hideNoteUntilResults,
        now,
        id
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO submissions (
        id, round_id, user_id, slot_index, spotify_track_id,
        track_name, artist_names, album_name, album_art_url,
        duration_ms, spotify_url, note, hide_note_until_results, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        roundId,
        user.id,
        slotIndex,
        spotifyTrackId,
        trackName,
        artistNames,
        albumName,
        albumArtUrl,
        durationMs,
        spotifyUrl,
        note,
        hideNoteUntilResults,
        now,
        now
      )
      .run();
  }

  const { autoAdvancedTo } = await checkEarlyAdvance(
    c.env.DB,
    round,
    league,
    'SUBMITTING'
  );

  return c.json({
    submission: {
      id,
      slotIndex,
      spotifyTrackId,
      trackName,
      artistNames,
      albumName,
      albumArtUrl,
      durationMs,
      spotifyUrl,
      note,
      hideNoteUntilResults: Boolean(hideNoteUntilResults),
      updatedAt: now,
    },
    autoAdvancedTo,
  });
});

submissions.delete('/:roundId/submission/:slotIndex', async (c) => {
  const user = getAuthUser(c);
  const roundId = c.req.param('roundId');
  const slotIndex = Number(c.req.param('slotIndex'));

  let round = await c.env.DB.prepare('SELECT * FROM rounds WHERE id = ?')
    .bind(roundId)
    .first<RoundRow>();
  if (!round) {
    return c.json({ error: 'Round not found.' }, 404);
  }

  const league = await c.env.DB.prepare('SELECT * FROM leagues WHERE id = ?')
    .bind(round.league_id)
    .first<LeagueRow>();
  if (league) {
    round = await syncRoundDeadline(c.env.DB, round, league);
  }

  if (round.status !== 'SUBMITTING') {
    return c.json({ error: 'Submissions are locked for this round.' }, 400);
  }

  await c.env.DB.prepare(
    'DELETE FROM submissions WHERE round_id = ? AND user_id = ? AND slot_index = ?'
  )
    .bind(roundId, user.id, Number.isInteger(slotIndex) ? slotIndex : 0)
    .run();

  return c.json({ ok: true });
});

export default submissions;
