import { Hono } from 'hono';
import { generateId } from '../lib/crypto';
import { checkEarlyAdvance, syncRoundDeadline } from '../lib/deadlines';
import { getSpotifyTrackById, isTrackMetadataIncomplete, PLACEHOLDER_ARTIST } from '../lib/spotifyApp';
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
  let trackName = typeof input.trackName === 'string' ? input.trackName.trim().slice(0, 140) : '';
  let artistNames =
    typeof input.artistNames === 'string' ? input.artistNames.trim().slice(0, 160) : '';
  let albumName = typeof input.albumName === 'string' ? input.albumName.trim().slice(0, 140) : '';
  let albumArtUrl =
    typeof input.albumArtUrl === 'string' ? input.albumArtUrl.trim().slice(0, 300) : '';
  let durationMs = Number.isFinite(Number(input.durationMs))
    ? Math.max(0, Math.round(Number(input.durationMs)))
    : 0;
  const spotifyUrl =
    typeof input.spotifyUrl === 'string' && input.spotifyUrl.trim()
      ? input.spotifyUrl.trim().slice(0, 300)
      : `https://open.spotify.com/track/${spotifyTrackId}`;
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 280) : '';
  // Comments are always hidden until final results are revealed.
  const hideNoteUntilResults = 1;

  if (!/^[A-Za-z0-9]{10,40}$/.test(spotifyTrackId) || !trackName || !artistNames) {
    return c.json({ error: 'Please select a valid Spotify track.' }, 400);
  }

  // Duplicate track guard (server-side, authoritative):
  // 1. The same Spotify track cannot appear twice in one round (any player, any slot).
  // 2. A track already submitted in an earlier round of this league cannot be reused.
  const duplicate = await c.env.DB.prepare(
    'SELECT id, user_id, slot_index FROM submissions WHERE round_id = ? AND spotify_track_id = ?'
  )
    .bind(roundId, spotifyTrackId)
    .all<Pick<SubmissionRow, 'id' | 'user_id' | 'slot_index'>>();

  const conflicting = (duplicate.results ?? []).find(
    (d) => !(d.user_id === user.id && d.slot_index === slotIndex)
  );
  if (conflicting) {
    const message =
      conflicting.user_id === user.id
        ? 'You already submitted this track in another slot this round. Choose a different song.'
        : 'This track has already been submitted this round. Choose a different song.';
    return c.json({ error: message, code: 'DUPLICATE_TRACK_ROUND' }, 409);
  }

  const earlierUse = await c.env.DB.prepare(
    `SELECT r.round_number
     FROM submissions s
     JOIN rounds r ON r.id = s.round_id
     WHERE r.league_id = ? AND s.round_id != ? AND s.spotify_track_id = ?
     ORDER BY r.round_number ASC
     LIMIT 1`
  )
    .bind(round.league_id, roundId, spotifyTrackId)
    .first<{ round_number: number }>();
  if (earlierUse) {
    return c.json(
      {
        error: `This track was already submitted in Round ${earlierUse.round_number} of this league. Choose a different song.`,
        code: 'DUPLICATE_TRACK_LEAGUE',
      },
      409
    );
  }

  // Pasted Spotify URLs/URIs can arrive with placeholder metadata ("Spotify Track",
  // no album/duration). Look the track up server-side and store the real values.
  if (
    !albumArtUrl ||
    isTrackMetadataIncomplete({ artists: artistNames, album: albumName, durationMs })
  ) {
    try {
      const resolved = await getSpotifyTrackById(c.env, spotifyTrackId);
      if (resolved) {
        const resolvedArtists = resolved.artists?.trim() ?? '';
        if (
          resolvedArtists &&
          resolvedArtists !== PLACEHOLDER_ARTIST &&
          (!artistNames || artistNames === PLACEHOLDER_ARTIST || artistNames === 'Unknown Artist')
        ) {
          artistNames = resolvedArtists.slice(0, 160);
        }
        if (!trackName && resolved.name) trackName = resolved.name.trim().slice(0, 140);
        if (!albumName && resolved.album) albumName = resolved.album.trim().slice(0, 140);
        if (!albumArtUrl && resolved.albumArtUrl) {
          albumArtUrl = resolved.albumArtUrl.trim().slice(0, 300);
        }
        if (!(durationMs > 0) && resolved.durationMs > 0) durationMs = resolved.durationMs;
      }
    } catch (err) {
      console.warn('Spotify metadata lookup during submission failed:', err);
    }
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
