import { Hono } from 'hono';
import {
  getSpotifyTrackById,
  parseSpotifyTrackId,
  searchSpotifyTracks,
} from '../lib/spotifyApp';
import { requireAuth } from '../middleware/auth';
import type { AppVariables, Env } from '../types';

const spotify = new Hono<{ Bindings: Env; Variables: AppVariables }>();

spotify.use('*', requireAuth);

spotify.get('/search', async (c) => {
  const query = (c.req.query('q') ?? '').trim();
  if (query.length < 2) {
    return c.json({ configured: Boolean(c.env.SPOTIFY_CLIENT_SECRET?.trim()), tracks: [] });
  }

  try {
    const result = await searchSpotifyTracks(c.env, query.slice(0, 120));
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Spotify search failed.';
    return c.json({ error: message, configured: true, tracks: [] }, 502);
  }
});

spotify.get('/resolve', async (c) => {
  const input = (c.req.query('input') ?? c.req.query('url') ?? '').trim();
  const trackId = parseSpotifyTrackId(input);
  if (!trackId) {
    return c.json(
      { error: 'Enter a valid Spotify track link (open.spotify.com/track/...) or URI.' },
      400
    );
  }

  try {
    const track = await getSpotifyTrackById(c.env, trackId);
    if (!track) {
      return c.json({ error: 'Could not find that Spotify track.' }, 404);
    }
    return c.json({ track });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to resolve Spotify track.';
    return c.json({ error: message }, 502);
  }
});

export default spotify;
